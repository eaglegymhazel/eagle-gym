-- Save the approved addition quote alongside its group. Only display it as a
-- paid receipt once the verified paid-invoice finalizer marks the group paid.
BEGIN;
ALTER TABLE public."ClassBookingGroups"
  ADD COLUMN IF NOT EXISTS "additionJoiningAmount" bigint,
  ADD COLUMN IF NOT EXISTS "additionMonthlyAmount" bigint,
  ADD COLUMN IF NOT EXISTS "additionCurrency" text,
  ADD COLUMN IF NOT EXISTS "additionRenewalAt" timestamptz;
COMMIT;
