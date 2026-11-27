type Booking = { classId?: string | null; weekday: string | null; startTime: string | null; endTime: string | null; stripeSubscriptionId?: string | null };
type Subscription = { subscriptionId: string; subscriptionEndsAt: number | null; classCancellation?: { classId: string; effectiveAt: number } | null };
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const london = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function parts(at: number) {
  const values = Object.fromEntries(london.formatToParts(at).map(part => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day), hour: Number(values.hour), minute: Number(values.minute) };
}
function londonTimestamp(year: number, month: number, day: number, hour: number, minute: number) {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let result = target;
  for (let i = 0; i < 3; i++) {
    const local = parts(result);
    const difference = target - Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
    result += difference;
    if (!difference) break;
  }
  const local = parts(result);
  return local.year === year && local.month === month && local.day === day && local.hour === hour && local.minute === minute ? result : null;
}

// Calculate from the club's weekly timetable, independent of the customer's time zone.
export function nextBookedClass<T extends Booking>(bookings: T[], subscriptions: Subscription[], now = Date.now()): { booking: T; startsAt: number } | null {
  const today = parts(now);
  const calendarDay = Date.UTC(today.year, today.month - 1, today.day);
  let next: { booking: T; startsAt: number } | null = null;
  for (const booking of bookings) {
    const day = weekdays.indexOf(booking.weekday?.trim().toLowerCase() ?? '');
    const time = booking.startTime?.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
    if (day < 0 || !time) continue;
    const offset = (day - new Date(calendarDay).getUTCDay() + 7) % 7;
    // A second week also handles a same-day class that has already started.
    for (const extra of [0, 7]) {
      const candidateDay = new Date(calendarDay + (offset + extra) * 86400000);
      const startsAt = londonTimestamp(candidateDay.getUTCFullYear(), candidateDay.getUTCMonth() + 1, candidateDay.getUTCDate(), Number(time[1]), Number(time[2]));
      if (startsAt === null || startsAt <= now) continue;
      const subscription = subscriptions.find(item => item.subscriptionId === booking.stripeSubscriptionId);
      if (subscription?.subscriptionEndsAt && startsAt >= subscription.subscriptionEndsAt * 1000) break;
      const classChange = subscription?.classCancellation;
      if (classChange && classChange.classId === booking.classId && startsAt >= classChange.effectiveAt * 1000) break;
      if (!next || startsAt < next.startsAt) next = { booking, startsAt };
      break;
    }
  }
  return next;
}
