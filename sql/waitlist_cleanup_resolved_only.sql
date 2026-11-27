-- Preserve the live waiting list. Only explicitly resolved entries qualify,
-- six calendar months after resolution, never six months after joining.
BEGIN;
ALTER TABLE public."WaitlistEntries" ADD COLUMN IF NOT EXISTS "resolvedAt" timestamptz;

CREATE OR REPLACE FUNCTION maintenance.waitlist_status_is_resolved(p_status text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(lower(btrim(p_status)) IN
    ('completed', 'fulfilled', 'cancelled', 'canceled', 'declined', 'removed'), false);
$$;

-- Existing resolved entries with no resolution date get a fresh retention
-- window. Never infer resolution time from the date they joined the list.
UPDATE public."WaitlistEntries" SET "resolvedAt" = statement_timestamp()
  WHERE maintenance.waitlist_status_is_resolved(status) AND "resolvedAt" IS NULL;

CREATE OR REPLACE FUNCTION maintenance.track_waitlist_resolution()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT maintenance.waitlist_status_is_resolved(NEW.status) THEN
    NEW."resolvedAt" := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW."resolvedAt" := statement_timestamp();
  ELSIF NOT maintenance.waitlist_status_is_resolved(OLD.status) THEN
    NEW."resolvedAt" := statement_timestamp();
  ELSE
    NEW."resolvedAt" := OLD."resolvedAt";
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER waitlist_resolution_timestamp
  BEFORE INSERT OR UPDATE ON public."WaitlistEntries"
  FOR EACH ROW EXECUTE FUNCTION maintenance.track_waitlist_resolution();

CREATE OR REPLACE FUNCTION maintenance.waitlist_ready_for_cleanup(
  p_status text, p_resolved_at timestamptz, p_as_of timestamptz
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(maintenance.waitlist_status_is_resolved(p_status)
    AND ((p_resolved_at AT TIME ZONE 'Europe/London') + interval '6 months')
      AT TIME ZONE 'Europe/London' <= p_as_of, false);
$$;

CREATE OR REPLACE FUNCTION maintenance.purge_waitlist_entries()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_deleted integer;
BEGIN
  DELETE FROM public."WaitlistEntries"
  WHERE maintenance.waitlist_ready_for_cleanup(status, "resolvedAt", statement_timestamp());
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  INSERT INTO maintenance.job_logs(job_name, deleted_completed, deleted_stale)
    VALUES ('purge_waitlist_entries', v_deleted, 0);
END;
$$;

REVOKE ALL ON FUNCTION maintenance.purge_waitlist_entries() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION maintenance.track_waitlist_resolution() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION maintenance.purge_waitlist_entries() TO service_role;
-- The existing monthly cron invokes this same function; other jobs and its
-- current 02:25 UTC schedule on the first of each month remain unchanged.
COMMIT;
