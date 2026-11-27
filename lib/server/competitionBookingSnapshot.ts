import { supabaseAdmin } from "@/lib/admin";

export type CompetitionBookingSnapshotItem = {
  classId: string;
  className: string;
  weekday: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  stripeSubscriptionId: string | null;
};

export async function getCompetitionBookingSnapshot({
  accountId,
  childId,
}: {
  accountId: string;
  childId: string;
}): Promise<CompetitionBookingSnapshotItem[]> {
  const { data, error } = await supabaseAdmin
    .from("Bookings")
    .select('classId,bookingType,bookedDurationMinutes,stripeSubscriptionId,Classes(className,weekday,startTime,endTime,durationMinutes,isCompetitionClass)')
    .eq("accountId", accountId)
    .eq("childId", childId)
    .eq("status", "active");

  if (error) throw new Error(error.message);

  return (data ?? []).filter(row => {
    const cls = Array.isArray(row.Classes) ? row.Classes[0] : row.Classes;
    return row.bookingType === "competition" || cls?.isCompetitionClass === true;
  }).map((row) => {
    const cls = Array.isArray(row.Classes) ? row.Classes[0] : row.Classes;
    const duration = Number(row.bookedDurationMinutes ?? cls?.durationMinutes ?? 0);
    return {
      classId: row.classId,
      className: cls?.className?.trim() || "Competition class",
      weekday: cls?.weekday?.trim() || "",
      startTime: cls?.startTime?.trim() || "",
      endTime: cls?.endTime?.trim() || "",
      durationMinutes: Number.isFinite(duration) ? duration : 0,
      stripeSubscriptionId: row.stripeSubscriptionId?.trim() || null,
    };
  });
}
