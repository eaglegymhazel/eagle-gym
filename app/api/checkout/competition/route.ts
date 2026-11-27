import { claimInitialCheckout, releaseInitialCheckout } from "@/lib/server/initialCheckoutLock";
import Stripe from "stripe";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/admin";
import { getBookingContext } from "@/lib/server/bookingContext";
import { getCompetitionBookingDraftById } from "@/lib/server/competitionBookingDrafts";
import { getOrCreateStripeCheckoutCustomer } from "@/lib/server/stripeCheckoutCustomer";
import { getCompetitionPricing } from "@/lib/server/classes";
import {
  expireStaleClassCheckouts,
  findResumableClassCheckout,
} from "@/lib/server/resumableClassCheckout";
import {
  type CompetitionBookingSelection,
} from "@/lib/competitionBookingSelection";
import { getCompetitionStripePriceId, getCompetitionStripeSecretKey } from "@/lib/server/competitionStripePricing";

export const runtime = "nodejs";

const stripeSecretKey = getCompetitionStripeSecretKey();
const HOLD_MINUTES = 31;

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

export async function POST(req: Request) {
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  let bookingGroupId = "";
  let checkoutLock: { id: string; token: string } | null = null;
  let checkoutWriteStarted = false;
  let checkoutComplete = false;

  try {
    if (!stripeSecretKey) {
      return NextResponse.json(
        { error: "Competition Stripe secret key is not configured" },
        { status: 500 }
      );
    }

    const body = await req.json();
    const stripe = new Stripe(stripeSecretKey, { apiVersion: "2026-01-28.clover" });
    const draftId =
      typeof body?.draftId === "string" ? body.draftId.trim() : "";
    const rawSelections = Array.isArray(body?.selections)
      ? (body.selections as CompetitionBookingSelection[])
      : [];

    const bookingContext = await getBookingContext();
    if (bookingContext.status === "unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (bookingContext.status !== "existing") {
      return NextResponse.json({ error: "Account details not found" }, { status: 400 });
    }

    if (body.acceptedTerms !== true) return NextResponse.json({ error: "Please read and accept the booking terms before continuing." }, { status: 400 });

    let selections: CompetitionBookingSelection[] = rawSelections;
    let draftRecord:
      | Awaited<ReturnType<typeof getCompetitionBookingDraftById>>
      | null = null;

    if (draftId) {
      draftRecord = await getCompetitionBookingDraftById({
        draftId,
        accountId: bookingContext.accountId,
      });

      if (!draftRecord) {
        return NextResponse.json({ error: "Draft not found" }, { status: 404 });
      }

      selections = draftRecord.selections;
    }

    if (!Array.isArray(selections) || selections.length < 1) {
      return NextResponse.json({ error: "Invalid selections" }, { status: 400 });
    }

    if (
      draftRecord &&
      !bookingContext.children.some((child) => child.id === draftRecord?.childId)
    ) {
      return NextResponse.json({ error: "Child not found" }, { status: 404 });
    }

    if (!draftRecord?.childId) {
      return NextResponse.json(
        { error: "Competition checkout requires a saved booking draft" },
        { status: 400 }
      );
    }

    const child = bookingContext.children.find((item) => item.id === draftRecord.childId);
    if (!child?.id) {
      return NextResponse.json({ error: "Child not found" }, { status: 404 });
    }

    if (child.competitionEligible !== true) {
      return NextResponse.json(
        { error: "This child is not eligible for competition bookings." },
        { status: 403 }
      );
    }

    checkoutLock = await claimInitialCheckout(bookingContext.accountId, child.id, "competition");
    const { data: existingCompetitionBookings, error: existingCompetitionError } = await supabaseAdmin
      .from("Bookings")
      .select("id,bookingType,Classes(isCompetitionClass)")
      .eq("accountId", bookingContext.accountId)
      .eq("childId", child.id)
      .eq("status", "active");
    if (existingCompetitionError) {
      return NextResponse.json({ error: existingCompetitionError.message }, { status: 500 });
    }
    if ((existingCompetitionBookings ?? []).some(row => row.bookingType === "competition" || (Array.isArray(row.Classes) ? row.Classes[0] : row.Classes)?.isCompetitionClass === true)) {
      return NextResponse.json(
        { error: "This student already has competition classes. Use the add competition class flow to update their existing subscription." },
        { status: 409 }
      );
    }

    const normalizedClassIds = selections
      .map((selection) => (typeof selection.classId === "string" ? selection.classId.trim() : ""))
      .filter((id) => id.length > 0);

    const uniqueClassIds = [...new Set(normalizedClassIds)];
    const { data: classes, error: classError } = await supabaseAdmin
      .from("Classes")
      .select("id,isCompetitionClass,durationMinutes")
      .in("id", uniqueClassIds);

    if (classError) {
      return NextResponse.json({ error: classError.message }, { status: 500 });
    }

    const foundIds = new Set((classes ?? []).map((row) => row.id));
    const missingClass = normalizedClassIds.some((id) => !foundIds.has(id));
    if (missingClass) {
      return NextResponse.json({ error: "One or more classes are invalid" }, { status: 400 });
    }

    const hasRecreationalClass = (classes ?? []).some((row) => row.isCompetitionClass !== true);
    if (hasRecreationalClass) {
      return NextResponse.json(
        { error: "Only competition classes are allowed for competition checkout" },
        { status: 400 }
      );
    }

    const classById = new Map((classes ?? []).map((row) => [row.id, row]));
    let invalidSelectionCount = 0;
    const totalMinutes = selections.reduce((sum, selection) => {
      const row = classById.get(selection.classId);
      if (!row) {
        invalidSelectionCount += 1;
        return sum;
      }
      const classDuration =
        typeof row.durationMinutes === "number" && row.durationMinutes > 0
          ? row.durationMinutes
          : null;
      const bookedDuration =
        typeof selection.bookedDurationMinutes === "number" &&
        selection.bookedDurationMinutes > 0
          ? selection.bookedDurationMinutes
          : null;

      if (classDuration == null || bookedDuration == null) {
        invalidSelectionCount += 1;
        return sum;
      }
      const allowedDurations =
        classDuration === 180 ? [120, 180] : [classDuration];
      if (!allowedDurations.includes(bookedDuration)) {
        invalidSelectionCount += 1;
        return sum;
      }
      return sum + bookedDuration;
    }, 0);

    if (invalidSelectionCount > 0 || totalMinutes <= 0) {
      return NextResponse.json(
        { error: "One or more competition selections are invalid" },
        { status: 400 }
      );
    }

    const totalHours = Number((totalMinutes / 60).toFixed(2));
    const competitionPricing = await getCompetitionPricing();
    const priceRow = competitionPricing.find((row) => {
      const hoursPerWeek = toNullableNumber(row.hoursPerWeek);
      return hoursPerWeek != null && Math.abs(hoursPerWeek - totalHours) < 0.001;
    });
    const priceId = priceRow ? await getCompetitionStripePriceId({ stripe, pricingRow: priceRow }) : null;

    if (!priceId) {
      return NextResponse.json(
        { error: `No competition subscription price is configured for ${totalHours} hours per week` },
        { status: 400 }
      );
    }

    const staleCheckoutStatus = await expireStaleClassCheckouts({
      stripe,
      accountId: bookingContext.accountId,
      childId: draftRecord.childId,
      bookingType: "competition",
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
      childId: draftRecord.childId,
      bookingType: "competition",
      selections: selections.map((selection) => ({
        classId: selection.classId,
        bookedDurationMinutes: selection.bookedDurationMinutes,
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
      "create_competition_class_booking_hold",
      {
        p_account_id: bookingContext.accountId,
        p_child_id: draftRecord.childId,
        p_selections: selections,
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
      .eq("bookingType", "competition")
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
        bookingType: "competition",
        bookingGroupId,
        childId: draftRecord.childId,
        accountId: bookingContext.accountId,
        classCount: String(selections.length),
        totalHours: String(totalHours),
        stripePriceId: priceId,
        draftId: draftId || "",
    };

    checkoutWriteStarted = true;
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: stripeCustomerId,
      payment_method_types: ["card"],
      line_items: [{ price: priceId, quantity: 1 }],
      expires_at: Math.floor(holdExpiresAt / 1000),
      success_url: `${appUrl}/booking/success?type=competition&bookingGroupId=${encodeURIComponent(bookingGroupId)}`,
      cancel_url: `${appUrl}/book/competition/review?childId=${encodeURIComponent(draftRecord.childId)}&draftId=${encodeURIComponent(draftId)}`,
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
