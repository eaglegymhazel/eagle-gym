import { bookingAge, eligibleBookingAge } from "@/lib/bookingAge";
import Stripe from "stripe";
import { claimInitialCheckout, releaseInitialCheckout } from "@/lib/server/initialCheckoutLock";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/admin";
import { getBookingContext } from "@/lib/server/bookingContext";
import { getOrCreateStripeCheckoutCustomer } from "@/lib/server/stripeCheckoutCustomer";
import {
  expireStaleClassCheckouts,
  findResumableClassCheckout,
} from "@/lib/server/resumableClassCheckout";
import {
  hasMixedDisplayClassSelection,
  isDisplayClass,
} from "@/lib/recreationalClassPricing";
import { recreationalStripe, recreationalPrice } from '@/lib/server/recreationalStripePricing';

export const runtime = "nodejs";

const HOLD_MINUTES = 31;
const PRESCHOOL_MIN_AGE = 1.5;
const PRESCHOOL_MAX_AGE = 3;

type ClassRow = {
  id: string;
  name: string | null;
  weekday: string | number | null;
  startTime: string | null;
  endTime: string | null;
  isCompetitionClass: boolean | null;
  minAge: number | string | null;
  maxAge: number | string | null;
  price: number | string | null;
};

function getAppUrl(req: Request): string {
  return process.env.APP_URL?.trim() || new URL(req.url).origin;
}

function toNullableNumber(value: number | string | null): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isPreschoolClass(row: ClassRow): boolean {
  const minAge = toNullableNumber(row.minAge);
  const maxAge = toNullableNumber(row.maxAge);
  if (minAge == null || maxAge == null) return false;
  return (
    Math.abs(minAge - PRESCHOOL_MIN_AGE) < 0.001 &&
    Math.abs(maxAge - PRESCHOOL_MAX_AGE) < 0.001
  );
}

export async function POST(req: Request) {
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  let bookingGroupId = "";
  let checkoutLock: { id: string; token: string } | null = null;
  let checkoutWriteStarted = false;
  let checkoutComplete = false;

  try {
    const stripe = recreationalStripe();

    const body = await req.json();
    const childId = typeof body?.childId === "string" ? body.childId.trim() : "";
    const classIds = body?.classIds;

    if (!childId || !Array.isArray(classIds) || classIds.length < 1) {
      return NextResponse.json({ error: "Invalid classIds" }, { status: 400 });
    }

    const normalizedClassIds = classIds
      .map((id) => (typeof id === "string" ? id.trim() : ""))
      .filter((id) => id.length > 0);

    if (normalizedClassIds.length !== classIds.length) {
      return NextResponse.json({ error: "Invalid classIds" }, { status: 400 });
    }

    const bookingContext = await getBookingContext();
    if (bookingContext.status === "unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (bookingContext.status !== "existing") {
      return NextResponse.json({ error: "Account details not found" }, { status: 400 });
    }

    if (body.acceptedTerms !== true) return NextResponse.json({ error: "Please read and accept the booking terms before continuing." }, { status: 400 });

    const child = bookingContext.children.find((item) => item.id === childId);
    if (!child?.id) {
      return NextResponse.json({ error: "Child not found" }, { status: 404 });
    }
    checkoutLock = await claimInitialCheckout(bookingContext.accountId, child.id, "recreational");
    const { data: activeRecreational, error: activeError } = await supabaseAdmin.from('Bookings').select('id,bookingType,Classes(isCompetitionClass)').eq('accountId', bookingContext.accountId).eq('childId', childId).eq('status', 'active');
    if (activeError) throw new Error('Unable to check existing bookings.');
    if (activeRecreational?.some(row => row.bookingType === 'recreational' || (row.bookingType !== 'competition' && (Array.isArray(row.Classes) ? row.Classes[0] : row.Classes)?.isCompetitionClass === false))) return NextResponse.json({ error: 'This child already has recreational classes. Refresh the review to add classes to their existing subscription.' }, { status: 409 });

    const uniqueClassIds = [...new Set(normalizedClassIds)];
    if (uniqueClassIds.length !== normalizedClassIds.length) return NextResponse.json({ error: 'Select each class only once.' }, { status: 400 });
    const { data: classes, error: classError } = await supabaseAdmin
      .from("Classes")
      .select(
        "id,name:className,weekday,startTime,endTime,isCompetitionClass,minAge:ageMin,maxAge:ageMax,price"
      )
      .in("id", uniqueClassIds);

    if (classError) {
      return NextResponse.json({ error: classError.message }, { status: 500 });
    }

    const classRows = (classes ?? []) as ClassRow[];
    const foundIds = new Set(classRows.map((row) => row.id));
    const missingClass = normalizedClassIds.some((id) => !foundIds.has(id));
    if (missingClass) {
      return NextResponse.json({ error: "One or more classes are invalid" }, { status: 400 });
    }

    const hasCompetitionClass = classRows.some((row) => row.isCompetitionClass === true);
    if (hasCompetitionClass) {
      return NextResponse.json(
        { error: "Competition classes are not allowed for recreational checkout" },
        { status: 400 }
      );
    }

    if (hasMixedDisplayClassSelection(classRows)) {
      return NextResponse.json(
        {
          error:
            "The Display Group class cannot be booked with another recreational class. Please complete these as two separate transactions.",
        },
        { status: 400 }
      );
    }

    const preschoolClassCount = classRows.filter(isPreschoolClass).length;
    const hasPreschoolClass = preschoolClassCount > 0;
    const hasStandardClass = preschoolClassCount < classRows.length;
    if (hasPreschoolClass && hasStandardClass) {
      return NextResponse.json(
        { error: "Preschool classes cannot be booked with other recreational classes" },
        { status: 400 }
      );
    }

    const hasDisplayClass = classRows.some(isDisplayClass);
    const pricingTier = hasDisplayClass
      ? "display"
      : hasPreschoolClass
        ? "preschool"
        : "standard";
    const quantity = uniqueClassIds.length;
    const price = await recreationalPrice(pricingTier, Number(classRows[0]?.price));
    if (!price) return NextResponse.json({ error: 'The monthly price for these classes is unavailable. Please contact the club.' }, { status: 409 });
    const priceId = price.id;
    if (typeof body.expectedMonthlyTotal !== 'number' || body.expectedMonthlyTotal !== (price.unit_amount ?? 0) * quantity) return NextResponse.json({ error: 'The monthly price has changed. Refresh your booking review before continuing.' }, { status: 409 });
    const age = bookingAge(child.dateOfBirth);
    if (classRows.some(row => !eligibleBookingAge(age, Number(row.minAge ?? 0), Number(row.maxAge ?? 100)))) return NextResponse.json({ error: "A selected class is not suitable for this child's age." }, { status: 409 });
    const { data: existingBookings, error: bookingError } = await supabaseAdmin.from('Bookings').select('classId').eq('accountId', bookingContext.accountId).eq('childId', childId).eq('status', 'active').in('classId', uniqueClassIds);
    if (bookingError) throw new Error('Unable to check existing bookings.');
    if (existingBookings?.length) return NextResponse.json({ error: 'This child is already booked into a selected class. Choose an additional class.' }, { status: 409 });
    const staleCheckoutStatus = await expireStaleClassCheckouts({
      stripe,
      accountId: bookingContext.accountId,
      childId,
      bookingType: "recreational",
    });
    if (staleCheckoutStatus === "processing") {
      return NextResponse.json(
        { error: "Your payment is being processed. Please wait a moment and check your bookings." },
        { status: 409 }
      );
    }
    const resumableCheckout = await findResumableClassCheckout({
      stripe,
      accountId: bookingContext.accountId,
      childId,
      bookingType: "recreational",
      selections: uniqueClassIds.map((classId) => ({
        classId,
        bookedDurationMinutes: null,
      })),
    });
    if (resumableCheckout.status === "open") {
      return NextResponse.json({ url: resumableCheckout.url, resumed: true });
    }
    if (resumableCheckout.status === "processing") {
      return NextResponse.json(
        { error: "Your payment is being processed. Please wait a moment and check your bookings." },
        { status: 409 }
      );
    }

    const { data: holdRows, error: holdError } = await supabaseAdmin.rpc(
      "create_recreational_class_booking_hold",
      {
        p_account_id: bookingContext.accountId,
        p_child_id: childId,
        p_class_ids: uniqueClassIds,
        p_hold_minutes: HOLD_MINUTES,
      }
    );

    if (holdError) {
      return NextResponse.json(
        { error: holdError.message },
        { status: 409 }
      );
    }

    const hold = Array.isArray(holdRows) ? holdRows[0] : null;
    bookingGroupId =
      hold && typeof hold.booking_group_id === "string"
        ? hold.booking_group_id
        : "";

    if (!bookingGroupId) {
      return NextResponse.json({ error: "Unable to create booking hold" }, { status: 500 });
    }
    const holdExpiresAt =
      hold && typeof hold.hold_expires_at === "string"
        ? Date.parse(hold.hold_expires_at)
        : Number.NaN;
    if (!Number.isFinite(holdExpiresAt)) {
      throw new Error("Booking hold expiry was not returned");
    }

    const checkoutEmail = bookingContext.email?.trim() || "";
    if (!checkoutEmail) {
      return NextResponse.json({ error: "Account email not found." }, { status: 400 });
    }

    const { data: existingCustomerRow } = await supabaseAdmin
      .from("Bookings")
      .select('"stripeCustomerId"')
      .eq("accountId", bookingContext.accountId)
      .eq("bookingType", "recreational")
      .not("stripeCustomerId", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const stripeCustomerId = await getOrCreateStripeCheckoutCustomer({
      stripe,
      email: checkoutEmail,
      accountId: bookingContext.accountId,
      existingCustomerId:
        existingCustomerRow &&
        typeof existingCustomerRow.stripeCustomerId === "string"
          ? existingCustomerRow.stripeCustomerId
          : null,
    });
    const appUrl = getAppUrl(req);

    const bookingMetadata = {
        termsAcceptedAt: new Date().toISOString(),
        cancellationNoticeDays: "30",
        childFirstName: (child.firstName ?? "").trim().slice(0, 500),
        childLastName: (child.lastName ?? "").trim().slice(0, 500),
        bookingType: "recreational",
        bookingGroupId,
        childId,
        accountId: bookingContext.accountId,
        classCount: String(quantity),
        classIds: uniqueClassIds.join(","),
        pricingTier,
    };

    checkoutWriteStarted = true;
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: stripeCustomerId,
      payment_method_types: ["card"],
      line_items: [{ price: priceId, quantity }],
      expires_at: Math.floor(holdExpiresAt / 1000),
      success_url: `${appUrl}/booking/success?type=recreational&bookingGroupId=${encodeURIComponent(bookingGroupId)}`,
      cancel_url: `${appUrl}/book/recreational/review?childId=${encodeURIComponent(childId)}&classIds=${encodeURIComponent(uniqueClassIds.join(","))}`,
      metadata: bookingMetadata,
      subscription_data: { metadata: bookingMetadata },
    }, { idempotencyKey: "initial-class-checkout-" + bookingGroupId });

    const { error: updateGroupError } = await supabaseAdmin
      .from("ClassBookingGroups")
      .update({
        stripeCheckoutSessionId: session.id,
        stripeCustomerId,
        holdExpiresAt: "infinity",
        updated_at: new Date().toISOString(),
      })
      .eq("id", bookingGroupId);

    if (updateGroupError) {
      return NextResponse.json({ error: updateGroupError.message }, { status: 500 });
    }

    checkoutComplete = true;
    return NextResponse.json({ url: session.url });
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError) checkoutWriteStarted = false;
    if (bookingGroupId && !checkoutWriteStarted) {
      await supabaseAdmin
        .from("ClassBookingGroupItems")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("bookingGroupId", bookingGroupId)
        .eq("status", "pending");

      await supabaseAdmin
        .from("ClassBookingGroups")
        .update({ status: "failed", updated_at: new Date().toISOString() })
        .eq("id", bookingGroupId)
        .eq("status", "pending");
    }

    return NextResponse.json(
      { error: checkoutWriteStarted ? "Your checkout is being checked. Please contact the club before starting another checkout." : error instanceof Error ? error.message : "Checkout failed" },
      { status: 500 }
    );
  } finally {
    if (checkoutLock && (!checkoutWriteStarted || checkoutComplete)) {
      await releaseInitialCheckout(checkoutLock).catch(() => {});
    } else if (checkoutLock && bookingGroupId) {
      await supabaseAdmin.from("ClassBookingGroups").update({ holdExpiresAt: "infinity" }).eq("id", bookingGroupId).eq("status", "pending");
    }
  }
}
