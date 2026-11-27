"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ClassBookingHeader from "../components/ClassBookingHeader";
import { ArrowRight } from "lucide-react";
import {
  buildCompetitionSelectionKey,
  type CompetitionBookingSelection,
} from "@/lib/competitionBookingSelection";
import DaySection from "../recreational/components/DaySection";
import type { ClassCardItem, WeekdayGroup } from "../recreational/types";
import type { CompetitionBookingSnapshotItem } from "@/lib/server/competitionBookingSnapshot";

type CompetitionClassesClientProps = {
  childId: string;
  childName: string;
  isAddMode: boolean;
  existingCompetitionBookings: CompetitionBookingSnapshotItem[];
  groups: WeekdayGroup[];
  initialSelections?: CompetitionBookingSelection[];
};

export default function CompetitionClassesClient({
  childId,
  childName,
  isAddMode,
  existingCompetitionBookings,
  groups,
  initialSelections = [],
}: CompetitionClassesClientProps) {
  const router = useRouter();

  const allClasses = useMemo(
    () =>
      groups.flatMap((group) =>
        group.classes.map((item) => ({
          ...item,
          weekday: group.weekday,
        }))
      ),
    [groups]
  );

  const classById = useMemo(() => {
    const map = new Map<string, ClassCardItem & { weekday: string }>();
    allClasses.forEach((item) => map.set(item.id, item));
    return map;
  }, [allClasses]);
  const [selectedOptions, setSelectedOptions] = useState<CompetitionBookingSelection[]>(() =>
    initialSelections.filter((selection) => classById.has(selection.classId))
  );
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [waitlistStateByClassId, setWaitlistStateByClassId] = useState<
    Record<string, "idle" | "saving" | "added">
  >({});
  const [waitlistMessage, setWaitlistMessage] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;

    const hydrateWaitlistState = async () => {
      try {
        const response = await fetch(
          `/api/waitlist?childId=${encodeURIComponent(childId)}`,
          { method: "GET" }
        );
        const payload = (await response.json()) as {
          classIds?: string[];
          error?: string;
        };

        if (!response.ok) {
          throw new Error(payload.error ?? "Could not load waitlist.");
        }

        const nextState: Record<string, "idle" | "saving" | "added"> = {};
        (payload.classIds ?? []).forEach((classId) => {
          if (typeof classId === "string" && classId) {
            nextState[classId] = "added";
          }
        });

        if (isActive) {
          setWaitlistStateByClassId(nextState);
        }
      } catch {
        if (isActive) {
          setWaitlistStateByClassId({});
        }
      }
    };

    void hydrateWaitlistState();

    return () => {
      isActive = false;
    };
  }, [childId]);

  const selectedOptionKeys = useMemo(
    () => new Set(selectedOptions.map((option) => buildCompetitionSelectionKey(option))),
    [selectedOptions]
  );
  const selectedCount = selectedOptions.length;
  const existingHours = existingCompetitionBookings.reduce(
    (sum, booking) => sum + booking.durationMinutes,
    0
  ) / 60;
  const selectedHours = selectedOptions.reduce(
    (sum, selection) => sum + (selection.bookedDurationMinutes ?? 0),
    0
  ) / 60;
  const displayHours = (hours: number) => Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
  const selectedHoursLabel = useMemo(() => {
    const totalMinutes = selectedOptions.reduce((sum, selection) => {
      if (
        typeof selection.bookedDurationMinutes !== "number" ||
        selection.bookedDurationMinutes <= 0
      ) {
        return sum;
      }
      return sum + selection.bookedDurationMinutes;
    }, 0);
    if (totalMinutes <= 0) return null;
    const totalHours = Number((totalMinutes / 60).toFixed(2));
    return `Total selected hours: ${totalHours}h`;
  }, [selectedOptions]);

  const toggleClass = (item: ClassCardItem) => {
    const classId = item.classId ?? item.id;
    const bookedDurationMinutes =
      item.bookedDurationMinutes ?? item.durationMinutes ?? 0;
    const selectionKey = buildCompetitionSelectionKey({
      classId,
      bookedDurationMinutes,
    });
    const isSelected = selectedOptionKeys.has(selectionKey);
    if (item.isFull && !isSelected) return;

    setSelectedOptions((prev) => {
      if (isSelected) {
        return prev.filter(
          (selection) =>
            buildCompetitionSelectionKey(selection) !== selectionKey
        );
      }

      const next = prev.filter((selection) => selection.classId !== classId);
      next.push({ classId, bookedDurationMinutes });
      return next;
    });
  };

  const handleContinue = async () => {
    if (selectedOptions.length === 0 || isSavingDraft) return;

    setIsSavingDraft(true);
    try {
      const response = await fetch("/api/booking-drafts/competition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childId,
          selections: selectedOptions,
        }),
      });
      const payload = (await response.json()) as {
        draftId?: string;
        error?: string;
      };

      if (!response.ok || !payload.draftId) {
        throw new Error(payload.error ?? "Could not save selection.");
      }

      router.push(
        `/book/competition/review?childId=${encodeURIComponent(
          childId
        )}&draftId=${encodeURIComponent(payload.draftId)}`
      );
    } finally {
      setIsSavingDraft(false);
    }
  };

  const addToWaitlist = async (classId: string) => {
    const currentState = waitlistStateByClassId[classId] ?? "idle";
    if (currentState === "saving" || currentState === "added") return;

    setWaitlistStateByClassId((prev) => ({ ...prev, [classId]: "saving" }));
    setWaitlistMessage(null);

    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ childId, classId }),
      });
      const payload = (await response.json()) as { status?: string; error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Could not add to waitlist.");
      }

      if (payload.status === "already_exists") {
        setWaitlistStateByClassId((prev) => ({ ...prev, [classId]: "added" }));
        setWaitlistMessage("This child is already on the waitlist for that class.");
        return;
      }

      if (payload.status === "added") {
        setWaitlistStateByClassId((prev) => ({ ...prev, [classId]: "added" }));
        setWaitlistMessage("Added to waitlist.");
        return;
      }

      throw new Error("Could not add to waitlist.");
    } catch (error) {
      setWaitlistStateByClassId((prev) => ({ ...prev, [classId]: "idle" }));
      setWaitlistMessage(
        error instanceof Error ? error.message : "Could not add to waitlist."
      );
    }
  };

  if (groups.length === 0) {
    return <div className="mx-auto w-full max-w-5xl pb-8">
      <ClassBookingHeader programme="competition" childName={childName} adding={isAddMode} currentClasses={existingCompetitionBookings} />
      <div className="mx-0 mt-6 rounded-xl border border-[#e4dbea] bg-white p-5 sm:mx-4">
        <p className="text-sm leading-7 text-[#655270]">{isAddMode ? 'There are no additional competition classes available at the moment. Your current classes stay booked.' : 'No competition classes are currently available for this child. Please contact the club for help.'}</p>
        <button type="button" onClick={() => router.push("/book?childId=" + encodeURIComponent(childId))} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#6737a1] underline underline-offset-4">Back to booking</button>
      </div>
    </div>;
  }

  return (
    <div className="pb-28 sm:pb-32">
      <div className="mx-auto w-full max-w-5xl space-y-4 sm:space-y-5">
        <ClassBookingHeader programme="competition" childName={childName} adding={isAddMode} currentClasses={existingCompetitionBookings} />
        {waitlistMessage && <p role="status" className="px-0 text-sm leading-6 text-[#594568] sm:px-4">{waitlistMessage}</p>}

        <div className="space-y-5 pt-3 sm:space-y-6 sm:pt-5">
          {groups.map((group) => (
            <DaySection
              key={group.weekday}
              weekday={group.weekday}
              classes={group.classes}
              selectedIds={selectedOptionKeys}
              onToggleClass={toggleClass}
              waitlistStateByClassId={waitlistStateByClassId}
              onAddToWaitlist={addToWaitlist}
            />
          ))}
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e7e1f1] bg-white/96 px-4 pb-[calc(0.85rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-16px_32px_-24px_rgba(34,24,56,0.42)] backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          {isAddMode ? (
            <div className="grid min-w-0 flex-1 grid-cols-3 divide-x divide-[#e8def4]">
              <div className="pr-2 sm:pr-5">
                <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[#766b87] sm:text-[10px]">Existing</p>
                <p className="text-base font-black tracking-tight text-[#2a203c] sm:text-lg">{displayHours(existingHours)}</p>
              </div>
              <div className="px-2 sm:px-5">
                <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[#766b87] sm:text-[10px]">Adding</p>
                <p className="text-base font-black tracking-tight text-[#2a203c] sm:text-lg">{displayHours(selectedHours)}</p>
              </div>
              <div className="pl-2 sm:pl-5">
                <p className="text-[9px] font-black uppercase tracking-[0.1em] text-[#6c35c3] sm:text-[10px]">New total</p>
                <p className="text-base font-black tracking-tight text-[#5b2ca7] sm:text-lg">{displayHours(existingHours + selectedHours)}</p>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase tracking-[0.12em] text-[#6c35c3]">Total Hours</p>
              <p className="text-lg font-black tracking-tight text-[#1f1a25]">
                {selectedHoursLabel ? selectedHoursLabel.replace("Total selected hours: ", "") : "0h"}
              </p>
              {selectedCount === 0 ? (
                <p className="text-[11px] text-[#6a5a86]">Select at least one class to continue.</p>
              ) : null}
            </div>
          )}

          <button
            type="button"
            onClick={handleContinue}
            disabled={selectedCount === 0 || isSavingDraft}
            className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#6c35c3] px-5 text-sm font-semibold text-white !text-white shadow-[0_12px_24px_-12px_rgba(69,34,124,0.78)] transition hover:bg-[#5b2ca7] disabled:cursor-not-allowed disabled:bg-[#c5addf] disabled:!text-white"
          >
            {isSavingDraft ? "Saving..." : "Review Booking"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
