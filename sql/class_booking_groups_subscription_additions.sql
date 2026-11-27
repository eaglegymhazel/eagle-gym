-- A subscription can have its initial checkout plus multiple later add-class
-- groups. Keep Checkout-session idempotency and initial-checkout uniqueness,
-- without rejecting paid additions to that same subscription.
BEGIN;
DROP INDEX IF EXISTS public.uniq_class_booking_groups_stripesubscriptionid;
DROP INDEX IF EXISTS public."uniq_class_booking_groups_stripeSubscriptionId";
CREATE INDEX IF NOT EXISTS idx_class_booking_groups_subscription
  ON public."ClassBookingGroups" ("stripeSubscriptionId")
  WHERE "stripeSubscriptionId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_class_booking_groups_initial_subscription
  ON public."ClassBookingGroups" ("stripeSubscriptionId")
  WHERE "stripeSubscriptionId" IS NOT NULL AND "stripeCheckoutSessionId" IS NOT NULL;
COMMIT;
