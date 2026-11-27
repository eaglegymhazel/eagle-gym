"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ClassBookingHeader from "../components/ClassBookingHeader";
import { ArrowRight } from "lucide-react";
import DaySection from "./components/DaySection";
import type { ClassCardItem, SelectedClassDetail, WeekdayGroup } from "./types";
import { parseTimeToMinutes, WEEKDAY_ORDER } from "./utils";

type RecreationalClassesClientProps = {
  childId: string;
  childName: string;
  groups: WeekdayGroup[];
  initialSelectedClassIds?: string[];
  isAddingClasses?: boolean;
};

export { type WeekdayGroup, type ClassCardItem } from "./types";

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(value);
}

export default function RecreationalClassesClient({
  childId,
  childName,
  groups,
  initialSelectedClassIds = [],
  isAddingClasses = false,
}: RecreationalClassesClientProps) {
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

  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(() =>
    Array.from(
      new Set(
        initialSelectedClassIds
          .map((id) => id.trim())
          .filter((id) => id && classById.has(id))
      )
    )
  );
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

  const selectedSet = useMemo(() => new Set(selectedClassIds), [selectedClassIds]);
  const selectedCount = selectedClassIds.length;

  const selectedItems = useMemo(() => {
    const weekdayOrderIndex = new Map<string, number>(
      WEEKDAY_ORDER.map((day, idx) => [day, idx])
    );
    const items: SelectedClassDetail[] = selectedClassIds.reduce<SelectedClassDetail[]>(
      (acc, id) => {
        const item = classById.get(id);
        if (!item) return acc;
        acc.push({
          id: item.id,
          name: item.name,
          weekday: item.weekday,
          startTime: item.startTime,
          durationMinutes: item.durationMinutes,
          price: item.price ?? null,
          isFull: item.isFull,
        });
        return acc;
      },
      []
    );

    return items.sort((a, b) => {
      const dayDiff = (weekdayOrderIndex.get(a.weekday) ?? 99) - (weekdayOrderIndex.get(b.weekday) ?? 99);
      if (dayDiff !== 0) return dayDiff;
      return parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime);
    });
  }, [classById, selectedClassIds]);
  const totalPrice = useMemo(
    () =>
      selectedItems.reduce((sum, item) => {
        if (typeof item.price !== "number" || !Number.isFinite(item.price)) return sum;
        return sum + item.price;
      }, 0),
    [selectedItems]
  );

  const toggleClass = (item: ClassCardItem) => {
    const isSelected = selectedSet.has(item.id);
    if (item.isFull && !isSelected) return;

    setSelectedClassIds((prev) => {
      if (prev.includes(item.id)) {
        return prev.filter((id) => id !== item.id);
      }
      return [...prev, item.id];
    });
  };

  const handleContinue = () => {
    if (selectedClassIds.length === 0) return;
    const classIds = selectedClassIds.join(",");
    router.push(
      `/book/recreational/review?childId=${encodeURIComponent(
        childId
      )}&classIds=${encodeURIComponent(classIds)}`
    );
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

  if (groups.length === 0 && !isAddingClasses) {
    return <div className="mx-auto w-full max-w-5xl pb-8">
      <ClassBookingHeader programme="recreational" childName={childName} adding={isAddingClasses} />
      <div className="mx-0 mt-6 rounded-xl border border-[#e4dbea] bg-white p-5 sm:mx-4">
        <p className="text-sm leading-7 text-[#655270]">{isAddingClasses ? 'There are no additional recreational classes available at the moment. Your current classes stay booked.' : 'No recreational classes are currently available for this child. Please contact the club for help.'}</p>
        <button type="button" onClick={() => router.push("/book?childId=" + encodeURIComponent(childId))} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#6737a1] underline underline-offset-4">Back to booking</button>
      </div>
    </div>;
  }

  return (
    <div className="pb-28 sm:pb-32">
      <div className="mx-auto w-full max-w-5xl space-y-4 sm:space-y-5">
        <ClassBookingHeader programme="recreational" childName={childName} adding={isAddingClasses} />
        {waitlistMessage && <p role="status" className="px-0 text-sm leading-6 text-[#594568] sm:px-4">{waitlistMessage}</p>}

        <div className="pt-3 space-y-5 sm:pt-5 sm:space-y-6">
          {groups.length === 0 && <p role="status" className="rounded-xl border border-[#e2d8ed] bg-white p-5 text-sm leading-6 text-[#473451]">{isAddingClasses ? 'There are no additional recreational classes available for this child’s age. Their existing bookings are unchanged. Please contact the club if you would like more class options.' : 'No recreational classes are currently available for this child’s age. Please contact the club for help.'}</p>}
          {groups.map((group) => (
            <DaySection
              key={group.weekday}
              weekday={group.weekday}
              classes={group.classes}
              selectedIds={selectedSet}
              onToggleClass={toggleClass}
              waitlistStateByClassId={waitlistStateByClassId}
              onAddToWaitlist={addToWaitlist}
            />
          ))}
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e7e1f1] bg-white/96 px-4 pb-[calc(0.85rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-16px_32px_-24px_rgba(34,24,56,0.42)] backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-black uppercase tracking-[0.12em] text-[#6c35c3]">
              Booking Total
            </p>
            <p className="text-lg font-black tracking-tight text-[#1f1a25]">
              {formatCurrency(totalPrice)}
            </p>
            {selectedCount === 0 ? (
              <p className="text-[11px] text-[#6a5a86]">Select at least one class to continue.</p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleContinue}
            disabled={selectedCount === 0}
            className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#6c35c3] px-5 text-sm font-semibold text-white !text-white shadow-[0_12px_24px_-12px_rgba(69,34,124,0.78)] transition hover:bg-[#5b2ca7] disabled:cursor-not-allowed disabled:bg-[#c5addf] disabled:!text-white"
          >
            Review Booking
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
