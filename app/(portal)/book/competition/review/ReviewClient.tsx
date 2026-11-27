"use client";

import { formatClassTimeRange } from "@/lib/classDisplay";
import { nextBookedClass } from "@/lib/nextBookedClass";
import BookingReview from "../../components/BookingReview";
import { useEffect, useMemo, useState } from "react";
import { type CompetitionBookingSelection } from "@/lib/competitionBookingSelection";
import { getAvailabilityState } from "../../recreational/utils";
import { getReviewValidation } from "./validation";
import type { CompetitionBookingSnapshotItem } from "@/lib/server/competitionBookingSnapshot";

export type ReviewClassItem = {
  id: string;
  classId: string;
  name: string;
  weekday: string;
  startTime: string;
  endTime: string;
  durationMinutes: number | null;
  bookedDurationMinutes: number | null;
  spotsLeft: number | null;
  isCompetitionClass: boolean;
  isUnavailable: boolean;
  ageInvalid: boolean;
};

export type CompetitionPricingOption = {
  hoursPerWeek: number;
  hasStripePrice: true;
  monthlyPrice: number;
};

type ReviewClientProps = {
  reviewedAt: number;
  childId: string;
  childName: string;
  draftId: string | null;
  initialItems: ReviewClassItem[];
  pricingOptions: CompetitionPricingOption[];
  existingCompetitionBookings: CompetitionBookingSnapshotItem[];
  initialBackHref: string;
  hasDuplicateSelections: boolean;
};

function bookedClassEnd(start: string, minutes: number, fallback: string) {
  const match = start.match(/^(\d{1,2}):(\d{2})/);
  if (!match || minutes <= 0) return fallback;
  const end = (Number(match[1]) * 60 + Number(match[2]) + minutes) % 1440;
  return String(Math.floor(end / 60)).padStart(2, "0") + ":" + String(end % 60).padStart(2, "0");
}

export default function ReviewClient({
  reviewedAt,
  childId,
  childName,
  draftId,
  initialItems,
  pricingOptions,
  existingCompetitionBookings,
  initialBackHref,
  hasDuplicateSelections,
}: ReviewClientProps) {
  const [items, setItems] = useState<ReviewClassItem[]>(initialItems);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);
  const [addPricePreview, setAddPricePreview] = useState<{
    sessions: { classId: string; firstClassAt: number; remainingOccurrences: number; chargedOccurrences: number }[];
    previewToken: string;
    currentHours: number;
    newTotalHours: number;
    currentMonthlyAmount: number;
    newMonthlyAmount: number;
    proratedAmount: number;
    currency: string;
    currentPeriodEnd: number;
  } | null>(null);
  const [addPreviewError, setAddPreviewError] = useState<string | null>(null);
  const [previewRevision, setPreviewRevision] = useState(0);
  const isAddingCompetitionHours = existingCompetitionBookings.length > 0;

  useEffect(() => {
    if (!isAddingCompetitionHours || !draftId) return;
    const controller = new AbortController();
    fetch("/api/checkout/competition/preview-add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftId }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Could not preview this subscription change.");
        if (controller.signal.aborted) return;
        setAddPreviewError(null);
        setAddPricePreview(payload);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setAddPreviewError(error instanceof Error ? error.message : "Could not preview this subscription change.");
        setAddPricePreview(null);
      });
    return () => controller.abort();
  }, [draftId, isAddingCompetitionHours, previewRevision]);

  const validation = useMemo(
    () =>
      getReviewValidation({
        hasChildId: !!childId,
        hasDuplicateSelections,
        selectedItems: items.map((item) => ({
          id: item.id,
          isUnavailable: item.isUnavailable,
          isCompetitionClass: item.isCompetitionClass,
          ageInvalid: item.ageInvalid,
        })),
      }),
    [childId, hasDuplicateSelections, items]
  );

  const selectedCount = items.length;
  const selectedSelections = useMemo<CompetitionBookingSelection[]>(
    () =>
      items.map((item) => ({
        classId: item.classId,
        bookedDurationMinutes:
          item.bookedDurationMinutes ?? item.durationMinutes ?? 0,
      })),
    [items]
  );
  const pricingBreakdown = useMemo(() => {
    const totalMinutes = items.reduce((sum, item) => {
      const bookedDuration = item.bookedDurationMinutes ?? item.durationMinutes;
      if (typeof bookedDuration !== "number" || bookedDuration <= 0) return sum;
      return sum + bookedDuration;
    }, 0);
    const missingDurationCount = items.filter((item) => {
      const bookedDuration = item.bookedDurationMinutes ?? item.durationMinutes;
      return typeof bookedDuration !== "number" || bookedDuration <= 0;
    }).length;
    const existingMinutes = existingCompetitionBookings.reduce((sum, booking) => sum + booking.durationMinutes, 0);
    const totalHours = Number(((totalMinutes + existingMinutes) / 60).toFixed(2));
    const hasMatchingPrice = pricingOptions.some(
      (option) => Math.abs(option.hoursPerWeek - totalHours) < 0.001
    );

    return {
      totalHours,
      missingDurationCount,
      hasMatchingPrice,
    };
  }, [existingCompetitionBookings, items, pricingOptions]);
  const backHref = useMemo(() => {
    if (!childId || !draftId) return initialBackHref;
    return `/book/competition?childId=${encodeURIComponent(childId)}&draftId=${encodeURIComponent(
      draftId
    )}`;
  }, [childId, draftId, initialBackHref]);

  const handleRemove = async (selectionKey: string) => {
    if (isSubmitting) return;
    const nextItems = items.filter((item) => item.id !== selectionKey);
    if (!draftId) return;
    setIsSubmitting(true);
    setCheckoutError(null);
    try {
      const response = await fetch("/api/booking-drafts/competition", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          draftId,
          selections: nextItems.map((item) => ({
            classId: item.classId,
            bookedDurationMinutes:
              item.bookedDurationMinutes ?? item.durationMinutes ?? 0,
          })),
        }),
      });
      if (!response.ok) throw new Error('Your selection could not be saved. Please try again.');
      setItems(nextItems);
      setAddPricePreview(null);
      setAddPreviewError(null);
      setPreviewRevision(value => value + 1);
    } catch {
      setCheckoutError('Your selection could not be saved. Please try again.');
    } finally { setIsSubmitting(false); }
  };

  const handleContinue = async () => {
    if (!validation.canContinue || isSubmitting || !hasAcceptedTerms) return;
    if (isAddingCompetitionHours && !addPricePreview) return;
    setIsSubmitting(true);
    setCheckoutError(null);
    try {
      const previewToken = addPricePreview?.previewToken;
      const response = await fetch(
        isAddingCompetitionHours
          ? "/api/checkout/competition/update-add"
          : "/api/checkout/competition",
        {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ draftId, selections: selectedSelections, previewToken, acceptedTerms: hasAcceptedTerms }),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        if (isAddingCompetitionHours && data?.refreshPreview) { setAddPricePreview(null); setAddPreviewError(null); setPreviewRevision(value => value + 1); }
        else if (isAddingCompetitionHours && data?.paymentState !== 'not-started') { setAddPricePreview(null); setAddPreviewError("Please check the updated booking details and try again."); }
        setCheckoutError(
          (data && typeof data.error === "string" && data.error) || "Checkout failed"
        );
        setIsSubmitting(false);
        return;
      }

      const checkoutUrl = data && typeof data.url === "string" ? data.url : null;
      if (!checkoutUrl) {
        setCheckoutError("Checkout failed");
        setIsSubmitting(false);
        return;
      }

      window.location.href = checkoutUrl;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to confirm your booking. Please try again.";
      setCheckoutError(message);
      if (isAddingCompetitionHours) { setAddPricePreview(null); setAddPreviewError(message); }
      setIsSubmitting(false);
    }
  };

  {
    const newBookingTotal = selectedCount > 0 ? pricingOptions.find(option => Math.abs(option.hoursPerWeek - pricingBreakdown.totalHours) < 0.001)?.monthlyPrice ?? null : 0;
    const monthlyTotal = isAddingCompetitionHours ? addPricePreview ? addPricePreview.newMonthlyAmount / 100 : null : newBookingTotal;
    return <BookingReview
      programme="competition" childName={childName} backHref={backHref}
      items={items.map(item => { const availability = getAvailabilityState(item.spotsLeft); return {
        id: item.id, label: "Competition class", weekday: item.weekday, startTime: item.startTime, endTime: item.endTime,
        durationMinutes: item.bookedDurationMinutes ?? item.durationMinutes, firstClassAt: isAddingCompetitionHours ? addPricePreview?.sessions?.find(session => session.classId === item.classId)?.firstClassAt ?? (() => { const next = nextBookedClass([item], [], reviewedAt); return next ? next.startsAt / 1000 : undefined; })() : undefined, availability: item.isUnavailable || item.spotsLeft === 0 ? "No longer available" : availability.label,
        unavailable: item.isUnavailable || item.spotsLeft === 0, lowAvailability: availability.variant === "low" || availability.variant === "critical",
      }; })}
      monthlyTotal={monthlyTotal} priceLines={isAddingCompetitionHours ? [] : monthlyTotal == null || selectedCount === 0 ? [] : [{ label: "Weekly training", detail: pricingBreakdown.totalHours + " hours per week", amount: monthlyTotal }]}
      totalHours={items.reduce((sum,item) => sum + (item.bookedDurationMinutes ?? item.durationMinutes ?? 0), 0) / 60}
      errors={[...validation.errors, ...(!isAddingCompetitionHours && monthlyTotal == null ? ["We could not confirm the price of every class. Please return to class selection or contact the club."] : [])]} checkoutError={checkoutError}
      accepted={hasAcceptedTerms} onAccept={() => setHasAcceptedTerms(true)}
      addition={isAddingCompetitionHours ? { currentHours: existingCompetitionBookings.reduce((sum, booking) => sum + booking.durationMinutes, 0) / 60, newHours: pricingBreakdown.totalHours, existingClasses: existingCompetitionBookings.map(booking => ({ label: booking.weekday || "Weekly class", detail: formatClassTimeRange(booking.startTime, bookedClassEnd(booking.startTime, booking.durationMinutes, booking.endTime)) + " / " + Number((booking.durationMinutes / 60).toFixed(2)) + (booking.durationMinutes === 60 ? " hour" : " hours") })), currentMonthly: addPricePreview ? addPricePreview.currentMonthlyAmount / 100 : null, dueNow: addPricePreview ? addPricePreview.proratedAmount / 100 : null, renewalDate: addPricePreview ? new Date(addPricePreview.currentPeriodEnd * 1000).toLocaleDateString("en-GB", { timeZone: "Europe/London", dateStyle: "long" }) : null, currency: addPricePreview?.currency, error: addPreviewError ?? undefined, loading: !addPricePreview && !addPreviewError, requiresTerms: true, onRefresh: () => { setAddPricePreview(null); setAddPreviewError(null); setPreviewRevision(value => value + 1); } } : undefined}
      onRemove={handleRemove} onContinue={handleContinue} submitting={isSubmitting}
      canContinue={validation.canContinue && (isAddingCompetitionHours ? !!addPricePreview : pricingBreakdown.hasMatchingPrice)}
    />;
  }

}
