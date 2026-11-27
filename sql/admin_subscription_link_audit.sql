-- Atomic booking-link repair plus durable admin audit. No existing links change.
BEGIN;
CREATE TABLE IF NOT EXISTS public."BookingSubscriptionLinkAudit" (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "bookingId" uuid NOT NULL,
  "accountId" uuid NOT NULL,
  "childId" uuid NOT NULL,
  programme text NOT NULL CHECK (programme IN ('competition','recreational')),
  "stripeSubscriptionId" text NOT NULL,
  "stripeCustomerId" text NOT NULL,
  "adminAuthUserId" uuid NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT statement_timestamp()
);
-- No booking foreign key: audit history must survive moving a booking to its
-- archive after retention. Only the server can read/write this audit table.
ALTER TABLE public."BookingSubscriptionLinkAudit" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."BookingSubscriptionLinkAudit" FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public."BookingSubscriptionLinkAudit" TO service_role;

CREATE OR REPLACE FUNCTION public.link_booking_stripe_subscription(
  p_booking_id uuid, p_account_id uuid, p_child_id uuid, p_programme text,
  p_subscription_id text, p_customer_id text, p_admin_auth_user_id uuid,
  p_billing_reviewed boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE booking public."Bookings"%ROWTYPE;
BEGIN
  IF p_billing_reviewed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Billing review is required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.web_accounts WHERE auth_user_id=p_admin_auth_user_id AND lower(btrim(role))='admin') THEN
    RAISE EXCEPTION 'Admin access is required';
  END IF;
  IF p_subscription_id IS NULL OR p_subscription_id !~ '^sub_[A-Za-z0-9]+$'
    OR p_customer_id IS NULL OR p_customer_id !~ '^cus_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Invalid Stripe identity'; END IF;
  SELECT * INTO booking FROM public."Bookings" WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND OR booking."accountId" IS DISTINCT FROM p_account_id
    OR booking."childId" IS DISTINCT FROM p_child_id OR booking."bookingType" IS DISTINCT FROM p_programme
    OR booking.status NOT IN ('active','confirmed','current') OR booking.status IS NULL
    OR booking."stripeSubscriptionId" IS NOT NULL
    OR (booking."stripeCustomerId" IS NOT NULL AND booking."stripeCustomerId"<>p_customer_id) THEN
    RAISE EXCEPTION 'The booking changed; reload and review it again';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Bookings" b WHERE b."stripeSubscriptionId"=p_subscription_id
    AND b.status IN ('active','confirmed','current')
    AND (b."accountId" IS DISTINCT FROM p_account_id OR b."bookingType" IS DISTINCT FROM p_programme)) THEN
    RAISE EXCEPTION 'Subscription is linked to another account or programme';
  END IF;
  UPDATE public."Bookings" SET "stripeSubscriptionId"=p_subscription_id,"stripeCustomerId"=p_customer_id,
    "updatedAt"=statement_timestamp() WHERE id=p_booking_id;
  INSERT INTO public."BookingSubscriptionLinkAudit"("bookingId","accountId","childId",programme,
    "stripeSubscriptionId","stripeCustomerId","adminAuthUserId")
    VALUES(p_booking_id,p_account_id,p_child_id,p_programme,p_subscription_id,p_customer_id,p_admin_auth_user_id);
  RETURN p_booking_id;
END;
$$;
REVOKE ALL ON FUNCTION public.link_booking_stripe_subscription(uuid,uuid,uuid,text,text,text,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.link_booking_stripe_subscription(uuid,uuid,uuid,text,text,text,uuid,boolean) TO service_role;
COMMIT;
