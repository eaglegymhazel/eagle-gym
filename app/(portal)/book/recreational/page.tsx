import { bookingAge, eligibleBookingAge } from "@/lib/bookingAge";
import { redirect } from "next/navigation";
import Link from 'next/link';
import { ownedSubscription } from '@/lib/server/subscriptionManagement';
import { pendingClassCancellation } from '@/lib/server/classCancellation';
import { supabaseAdmin } from '@/lib/admin';
import { recreationalDisplayPrices } from '@/lib/server/recreationalStripePricing';
import { getBookingContext } from "@/lib/server/bookingContext";
import { getRecreationalClasses, type RecreationalClassRow } from "@/lib/server/classes";
import { getActiveBookingCountsForClassIds } from "@/lib/server/availability";
import RecreationalClassesClient, {
  type WeekdayGroup,
} from "./RecreationalClassesClient";

type SearchParams = {
  childId?: string;
  classIds?: string;
};

const WEEKDAY_ORDER = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

function parseTimeToMinutes(value: string | null): number {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const parts = value.split(":");
  const hours = Number.parseInt(parts[0] ?? "", 10);
  const minutes = Number.parseInt(parts[1] ?? "", 10);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return Number.MAX_SAFE_INTEGER;
  }
  return hours * 60 + minutes;
}

function normalizeWeekday(input: string | number | null): string | null {
  if (input == null) return null;

  if (typeof input === "number") {
    if (input >= 1 && input <= 7) return WEEKDAY_ORDER[input - 1];
    if (input >= 0 && input <= 6) {
      const sundayFirst = [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ] as const;
      return sundayFirst[input];
    }
    return null;
  }

  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    return normalizeWeekday(Number.parseInt(trimmed, 10));
  }

  const normalized = trimmed.toLowerCase();
  const lookup: Record<string, string> = {
    mon: "Monday",
    monday: "Monday",
    tue: "Tuesday",
    tues: "Tuesday",
    tuesday: "Tuesday",
    wed: "Wednesday",
    wednesday: "Wednesday",
    thu: "Thursday",
    thur: "Thursday",
    thurs: "Thursday",
    thursday: "Thursday",
    fri: "Friday",
    friday: "Friday",
    sat: "Saturday",
    saturday: "Saturday",
    sun: "Sunday",
    sunday: "Sunday",
  };

  return lookup[normalized] ?? null;
}

function toNullableNumber(value: number | string | null): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isEligibleForAge(item: RecreationalClassRow, childAge: number | null): boolean {
  if (childAge == null) return false;
  const min = toNullableNumber(item.minAge) ?? -Infinity;
  const max = toNullableNumber(item.maxAge) ?? Infinity;
  return eligibleBookingAge(childAge, min, max);
}

export default async function RecreationalBookingPage({
  searchParams,
}: {
  searchParams?: SearchParams | Promise<SearchParams>;
}) {
  const resolvedSearchParams = await searchParams;
  const childId = resolvedSearchParams?.childId;
  const initialSelectedClassIds = (resolvedSearchParams?.classIds ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (!childId) {
    redirect("/book");
  }

  const bookingContext = await getBookingContext();
  if (bookingContext.status !== "existing") {
    redirect("/book");
  }
  const rows = await getRecreationalClasses();
  const children = bookingContext.children;
  const child = children.find((item) => item.id === childId);
  if (!child?.id) {
    redirect("/book");
  }

  const childName = `${child.firstName ?? ""} ${child.lastName ?? ""}`.trim();
  const childAge = bookingAge(child.dateOfBirth);

  const { data: existing, error: existingError } = await supabaseAdmin.from('Bookings').select('id,classId,stripeSubscriptionId').eq('accountId', bookingContext.accountId).eq('childId', child.id).eq('bookingType', 'recreational').eq('status', 'active');
  if (existingError) throw new Error('Unable to check existing class bookings.');
  const checked = new Set<string>();
  for (const booking of existing ?? []) {
    if (!booking.stripeSubscriptionId || checked.has(booking.stripeSubscriptionId)) continue;
    checked.add(booking.stripeSubscriptionId);
    const { stripe, subscription } = await ownedSubscription(bookingContext.accountId, booking.id);
    if (await pendingClassCancellation(stripe, subscription)) return <section className="mx-auto my-8 w-[calc(100%-32px)] max-w-xl rounded-2xl border border-[#ded2eb] bg-white p-6 sm:p-8"><h1 className="text-xl font-semibold text-[#35263e]">A class cancellation is scheduled</h1><p className="mt-4 text-sm leading-7 text-[#655270]">Manage the scheduled change in Billing before adding another class. You can choose Keep this class to undo the cancellation.</p><Link className="mt-5 inline-flex min-h-11 items-center text-sm font-semibold text-[#6737a1] underline" href="/account?tab=bookings&view=billing">Go to Billing</Link></section>;
    if (subscription.cancel_at || subscription.cancel_at_period_end) return (
      <section className="mx-auto my-8 w-[calc(100%-32px)] max-w-xl rounded-2xl border border-[#ded2eb] border-t-[3px] border-t-[#7443a1] bg-white p-6 sm:p-8" style={{ fontFamily: 'system-ui, sans-serif' }}>
        <h1 className="text-xl font-semibold tracking-tight text-[#35263e]">Reactivate your subscription to add a class</h1>
        <p className="mt-4 text-sm leading-7 text-[#655270]">{childName || 'Your child'}’s recreational subscription is scheduled to end. To add another class, go to Billing and choose Reactivate subscription first.</p>
        <p className="mt-3 text-sm leading-7 text-[#655270]">Your cancellation will stay in place unless you confirm reactivation.</p>
        <Link className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#6737a1] px-5 py-3 text-sm font-semibold text-white hover:bg-[#542888] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#956bb7]" href="/account?tab=bookings&view=billing">Go to Billing</Link>
      </section>
    );
  }
  const bookedIds = new Set((existing ?? []).map(row => row.classId));
  const eligible = (rows as RecreationalClassRow[]).filter((item) =>
    isEligibleForAge(item, childAge) && !bookedIds.has(item.id)
  );
  const displayedPrices = await recreationalDisplayPrices(eligible);
  const eligibleClassIds = eligible.map((item) => item.id);
  const bookingCountsByClassId = await getActiveBookingCountsForClassIds(
    eligibleClassIds
  );

  const groupedMap = new Map<string, WeekdayGroup["classes"]>();
  WEEKDAY_ORDER.forEach((day) => {
    groupedMap.set(day, []);
  });

  eligible.forEach((item) => {
    const day = normalizeWeekday(item.weekday);
    if (!day) return;
    const bucket = groupedMap.get(day);
    if (!bucket) return;
    bucket.push({
      id: item.id,
      name: item.name ?? "Unnamed class",
      startTime: item.startTime ?? "",
      endTime: item.endTime ?? "",
      durationMinutes:
        typeof item.durationMinutes === "number" ? item.durationMinutes : null,
      minAge: toNullableNumber(item.minAge),
      maxAge: toNullableNumber(item.maxAge),
      price: displayedPrices.get(item.id) ?? null,
      capacity: typeof item.capacity === "number" ? item.capacity : null,
      spotsTaken: bookingCountsByClassId.get(item.id) ?? 0,
      spotsLeft:
        typeof item.capacity === "number"
          ? Math.max(0, item.capacity - (bookingCountsByClassId.get(item.id) ?? 0))
          : null,
      isFull:
        typeof item.capacity === "number"
          ? item.capacity - (bookingCountsByClassId.get(item.id) ?? 0) <= 0
          : false,
    });
  });

  const groups: WeekdayGroup[] = WEEKDAY_ORDER.map((day) => ({
    weekday: day,
    classes: (groupedMap.get(day) ?? []).sort(
      (a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime)
    ),
  })).filter((group) => group.classes.length > 0);

  return (
    <section className="relative w-full overflow-hidden bg-[#faf7fb] px-4 pb-8 pt-4 sm:px-6 sm:pb-10 sm:pt-6">
      <div className="pointer-events-none absolute inset-0 hidden lg:block">
        <div className="absolute inset-y-0 left-0 right-[calc(50%+32rem)]">
          <div className="absolute inset-y-[7%] left-2 w-px bg-[#6c35c3]/22" />
          <div className="absolute inset-y-[15%] left-6 w-px bg-[#6c35c3]/10" />
          <div className="absolute inset-y-[10%] left-12 w-[2px] bg-[#6c35c3]/18" />
          <div className="absolute inset-y-[20%] left-[74px] w-px bg-[#6c35c3]/8" />
        </div>
        <div className="absolute inset-y-0 left-[calc(50%+32rem)] right-0">
          <div className="absolute inset-y-[8%] right-2 w-px bg-[#6c35c3]/20" />
          <div className="absolute inset-y-[13%] right-7 w-[2px] bg-[#6c35c3]/26" />
          <div className="absolute inset-y-[22%] right-12 w-px bg-[#6c35c3]/9" />
        </div>
      </div>
      <div className="relative z-10 mx-auto w-full max-w-5xl">
        <RecreationalClassesClient
          childId={child.id}
          childName={childName || "selected child"}
          groups={groups}
          initialSelectedClassIds={initialSelectedClassIds.filter(id => !bookedIds.has(id))}
          isAddingClasses={bookedIds.size > 0}
        />
      </div>
    </section>
  );
}
