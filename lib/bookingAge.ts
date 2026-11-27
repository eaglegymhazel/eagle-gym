const london = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
// Completed calendar months support 18-month eligibility; whole-year upper
// limits retain the existing inclusive age behavior (e.g. a 7-year-old).
export function bookingAge(dateOfBirth: string | null | undefined, at = Date.now()): number | null {
  const match = dateOfBirth?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match || !Number.isFinite(at)) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) return null;
  const today = Object.fromEntries(london.formatToParts(at).map(part => [part.type, Number(part.value)]));
  const months = (today.year - year) * 12 + today.month - month - (today.day < day ? 1 : 0);
  return months >= 0 ? months / 12 : null;
}
export function eligibleBookingAge(age: number | null, minimum: number, maximum: number) {
  return age != null && Number.isFinite(minimum) && Number.isFinite(maximum) && age >= minimum &&
    (Number.isInteger(maximum) ? Math.floor(age) <= maximum : age <= maximum);
}
