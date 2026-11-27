// Customer-facing labels use schedule fields; stored class names are untouched.
function timeParts(value: string | null | undefined) {
  const match = value?.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { text: `${hour % 12 || 12}:${match[2]}`, period: hour < 12 ? 'am' : 'pm' };
}

export function formatClassTimeRange(startTime: string | null, endTime: string | null) {
  const start = timeParts(startTime);
  const end = timeParts(endTime);
  if (start && end) return start.period === end.period
    ? `${start.text}–${end.text} ${end.period}`
    : `${start.text} ${start.period}–${end.text} ${end.period}`;
  if (start) return `${start.text} ${start.period}`;
  if (end) return `${end.text} ${end.period}`;
  return 'Time to be confirmed';
}

export function customerClassLabel({ weekday, startTime, endTime, className, bookedDurationMinutes }: {
  weekday: string | null; startTime: string | null; endTime: string | null; className: string | null; bookedDurationMinutes?: number | null;
}) {
  return `${weekday?.trim() || className?.trim() || 'Class'} · ${formatClassTimeRange(startTime, bookedClassEndTime(startTime, bookedDurationMinutes, endTime))}`;
}

// A 2-hour booking in a 3-hour class ends at the booked time, not the
// full class end. Keep that distinction consistent in customer/admin summaries.
export function bookedClassEndTime(startTime: string | null | undefined, minutes: number | null | undefined, fallback: string | null | undefined): string | null {
  const match = startTime?.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || minutes == null || !Number.isInteger(minutes) || minutes <= 0) return fallback ?? null;
  const end = (Number(match[1]) * 60 + Number(match[2]) + minutes) % 1440;
  return String(Math.floor(end / 60)).padStart(2, "0") + ":" + String(end % 60).padStart(2, "0");
}
