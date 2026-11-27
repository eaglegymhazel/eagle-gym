-- Replaces the immediate cancelled-booking archive job with four calendar
-- months' retention after the actual end. Applying this migration schedules
-- future runs; it does not archive existing bookings immediately.
BEGIN;

ALTER TABLE public."BookingsArchive"
  ADD COLUMN IF NOT EXISTS "bookedDurationMinutes" integer;
CREATE UNIQUE INDEX IF NOT EXISTS bookings_archive_booking_id_key
  ON public."BookingsArchive" (id) WHERE id IS NOT NULL;

CREATE OR REPLACE FUNCTION maintenance.booking_ready_for_archive(
  p_status text, p_cancelled_at timestamptz, p_end_date date, p_as_of timestamptz
) RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(
    lower(btrim(p_status)) IN ('cancelled', 'canceled')
    AND (
      -- endDate is an inclusive local date. Retain through that entire day.
      -- When both dates exist, use the later one. Never guess from created_at
      -- or updatedAt, which can precede the actual subscription end.
      (greatest(p_cancelled_at,
        (p_end_date + 1)::timestamp AT TIME ZONE 'Europe/London'
      ) AT TIME ZONE 'Europe/London') + interval '4 months'
    ) AT TIME ZONE 'Europe/London' <= p_as_of,
    false
  );
$$;

CREATE OR REPLACE FUNCTION maintenance.archive_ended_bookings(p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_as_of timestamptz := statement_timestamp();
  v_eligible integer;
  v_archived integer := 0;
BEGIN
  IF p_dry_run IS NULL THEN RAISE EXCEPTION 'Explicit dry-run choice required'; END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('maintenance.archive_ended_bookings', 0)) THEN
    RETURN jsonb_build_object('skipped', 'another archive run is in progress', 'archived', 0);
  END IF;

  -- Fail safely on future schema changes rather than silently losing fields.
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public."Bookings"'::regclass
      AND attnum > 0 AND NOT attisdropped) <> 21 OR EXISTS (
    SELECT 1 FROM pg_attribute b
    LEFT JOIN pg_attribute a ON a.attrelid = 'public."BookingsArchive"'::regclass
      AND a.attname = b.attname AND a.attnum > 0 AND NOT a.attisdropped
    WHERE b.attrelid = 'public."Bookings"'::regclass AND b.attnum > 0 AND NOT b.attisdropped
      AND (a.attname IS NULL OR a.atttypid <> b.atttypid OR a.atttypmod <> b.atttypmod)
  ) THEN RAISE EXCEPTION 'Booking/archive columns differ; no bookings archived'; END IF;

  SELECT count(*) INTO v_eligible FROM public."Bookings" b
  WHERE maintenance.booking_ready_for_archive(b.status, b."cancelledAt", b."endDate", v_as_of)
    AND NOT EXISTS (SELECT 1 FROM public."WaitlistEntries" w WHERE w."bookingId" = b.id)
    AND NOT EXISTS (SELECT 1 FROM public."BookingsArchive" a WHERE a.id = b.id);

  IF p_dry_run THEN
    RETURN jsonb_build_object('dryRun', true, 'eligible', v_eligible, 'archived', 0, 'asOf', v_as_of);
  END IF;

  -- Lock a bounded batch. Deletion and archive insertion are one atomic SQL
  -- statement: an archive failure rolls back the source deletion as well.
  WITH candidates AS MATERIALIZED (
    SELECT b.id FROM public."Bookings" b
    WHERE maintenance.booking_ready_for_archive(b.status, b."cancelledAt", b."endDate", v_as_of)
      AND NOT EXISTS (SELECT 1 FROM public."WaitlistEntries" w WHERE w."bookingId" = b.id)
      AND NOT EXISTS (SELECT 1 FROM public."BookingsArchive" a WHERE a.id = b.id)
    ORDER BY b.id LIMIT 1000 FOR UPDATE OF b SKIP LOCKED
  ), moved AS (
    DELETE FROM public."Bookings" b USING candidates c WHERE b.id = c.id RETURNING b.*
  )
  INSERT INTO public."BookingsArchive" (
    "childId", "classId", "startDate", "endDate", status, "waitlistPosition",
    "autoRenew", "cancelledAt", "cancelReason", "notifiedOfRenewal",
    "stripeSubscriptionId", "stripeCustomerId", "billingGroupId", "priceAtbooking",
    id, "accountId", "bookingType", "autoRenewConsent", "updatedAt", created_at,
    "bookedDurationMinutes", "archivedAt"
  ) SELECT
    "childId", "classId", "startDate", "endDate", status, "waitlistPosition",
    "autoRenew", "cancelledAt", "cancelReason", "notifiedOfRenewal",
    "stripeSubscriptionId", "stripeCustomerId", "billingGroupId", "priceAtbooking",
    id, "accountId", "bookingType", "autoRenewConsent", "updatedAt", created_at,
    "bookedDurationMinutes", v_as_of
  FROM moved;
  GET DIAGNOSTICS v_archived = ROW_COUNT;

  INSERT INTO maintenance.job_logs(job_name, deleted_completed, deleted_stale)
    VALUES ('archive_ended_bookings_after_four_months', v_archived, 0);
  RETURN jsonb_build_object('dryRun', false, 'eligible', v_eligible, 'archived', v_archived, 'asOf', v_as_of);
END;
$$;

-- Older callers of the previous function receive the same safe retention rule.
CREATE OR REPLACE FUNCTION maintenance.archive_cancelled_bookings()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM maintenance.archive_ended_bookings(false);
END;
$$;

REVOKE ALL ON FUNCTION maintenance.booking_ready_for_archive(text,timestamptz,date,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION maintenance.archive_ended_bookings(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION maintenance.archive_cancelled_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION maintenance.booking_ready_for_archive(text,timestamptz,date,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION maintenance.archive_ended_bookings(boolean) TO service_role;
GRANT EXECUTE ON FUNCTION maintenance.archive_cancelled_bookings() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'archive_cancelled_bookings_daily' AND username = current_user) THEN
    PERFORM cron.unschedule('archive_cancelled_bookings_daily');
  END IF;
  PERFORM cron.schedule('archive_ended_bookings_after_four_months_daily', '35 2 * * *',
    'SELECT maintenance.archive_ended_bookings(false);');
END;
$$;
COMMIT;
