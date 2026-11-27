import { nextBookedClass } from "@/lib/nextBookedClass";

type WeeklyClass = { classId: string; weekday: string | null; startTime: string | null; endTime?: string | null; weight: number };
export type AdditionSession = { classId: string; firstClassAt: number; remainingOccurrences: number; chargedOccurrences: number };

// Fixed four-week basis. Holidays are deliberately counted as normal timetable
// occurrences; start instants use Europe/London, independent of server TZ.
export function classAdditionProration(classes: WeeklyClass[], monthlyIncrease: number, periodStart: number, periodEnd: number, at: number) {
  if (!classes.length || !Number.isSafeInteger(monthlyIncrease) || monthlyIncrease < 0 ||
      ![periodStart, periodEnd, at].every(Number.isSafeInteger) || at < periodStart || at >= periodEnd ||
      periodEnd - periodStart > 35 * 86400 || new Set(classes.map(cls => cls.classId)).size !== classes.length) {
    throw new Error("The billing period or selected classes have changed. Please review your booking again.");
  }
  const sessions: AdditionSession[] = [];
  let weightedOccurrences = 0;
  let totalWeight = 0;
  for (const cls of classes) {
    if (!Number.isSafeInteger(cls.weight) || cls.weight <= 0) throw new Error("The class duration is unavailable.");
    const booking = { weekday: cls.weekday, startTime: cls.startTime, endTime: cls.endTime ?? null };
    let next = nextBookedClass([booking], [], at * 1000);
    if (!next) throw new Error("The class timetable is unavailable. Please contact the club.");
    const firstClassAt = next.startsAt / 1000;
    let remainingOccurrences = 0;
    // The end instant belongs to the next billing period, never both.
    while (next && next.startsAt < periodEnd * 1000) {
      remainingOccurrences++;
      next = nextBookedClass([booking], [], next.startsAt);
    }
    const chargedOccurrences = Math.min(4, remainingOccurrences);
    sessions.push({ classId: cls.classId, firstClassAt, remainingOccurrences, chargedOccurrences });
    totalWeight += cls.weight;
    weightedOccurrences += cls.weight * chargedOccurrences;
  }
  const amount = Math.min(monthlyIncrease, Math.round(monthlyIncrease * weightedOccurrences / (4 * totalWeight)));
  return { amount, sessions };
}
