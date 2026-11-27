"use client";

import { nextBookedClass } from "@/lib/nextBookedClass";
import BookingReview from "../../components/BookingReview";
import { useEffect, useMemo, useState } from "react";
import { getAvailabilityState } from "../utils";
import { getReviewValidation } from "./validation";

export type ReviewClassItem = {
  id: string;
  name: string;
  weekday: string;
  startTime: string;
  endTime: string;
  durationMinutes: number | null;
  minAge: number | null;
  maxAge: number | null;
  monthlyPrice: number | null;
  spotsLeft: number | null;
  isCompetitionClass: boolean;
  isDisplayClass: boolean;
  isUnavailable: boolean;
  ageInvalid: boolean;
};

type ReviewClientProps = {
  reviewedAt: number;
  childId: string;
  childName: string;
  initialItems: ReviewClassItem[];
  initialBackHref: string;
  hasDuplicateSelections: boolean;
  hasExistingBookings?: boolean;
};

function isPreschoolClass(item: ReviewClassItem): boolean {
  if (item.minAge == null || item.maxAge == null) return false;
  return Math.abs(item.minAge - 1.5) < 0.001 && Math.abs(item.maxAge - 3) < 0.001;
}

function getRecreationalClassLabel(item: ReviewClassItem): string {
  if (item.isDisplayClass) return "Display Group Class";
  if (isPreschoolClass(item)) return "Preschool Class";
  return "Recreational Class";
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(value);
}

export default function ReviewClient({
  reviewedAt,
  childId,
  childName,
  initialItems,
  initialBackHref,
  hasDuplicateSelections,
  hasExistingBookings = false,
}: ReviewClientProps) {
  const [items, setItems] = useState<ReviewClassItem[]>(initialItems);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [addition, setAddition] = useState<{ key: string; error?: string; data?: { sessions: { classId: string; firstClassAt: number; remainingOccurrences: number; chargedOccurrences: number }[]; previewToken: string; existingClasses: string[]; currentMonthlyAmount: number; newMonthlyAmount: number; proratedAmount: number; currentPeriodEnd: number; currency: string } }>({ key: '' });
  const selectionKey = JSON.stringify(items.map(item => item.id).sort());
  const addPreview = addition.key === selectionKey ? addition.data : undefined;
  const addError = addition.key === selectionKey ? addition.error : undefined;
  useEffect(() => {
    if (!hasExistingBookings || selectionKey === '[]') return;
    const controller = new AbortController();
    fetch('/api/checkout/recreational/preview-add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ childId, classIds: JSON.parse(selectionKey) }), signal: controller.signal })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Unable to calculate this change.'); if (!controller.signal.aborted) setAddition({ key: selectionKey, data }); })
      .catch(error => { if (!controller.signal.aborted) setAddition({ key: selectionKey, error: error instanceof Error ? error.message : 'Unable to calculate this change.' }); });
    return () => controller.abort();
  }, [childId, hasExistingBookings, selectionKey, previewRevision]);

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
          isDisplayClass: item.isDisplayClass,
        })),
      }),
    [childId, hasDuplicateSelections, items]
  );

  const selectedClassIds = items.map((item) => item.id);
  const pricingBreakdown = useMemo(() => {
    const grouped = new Map<
      string,
      {
        key: string;
        label: string;
        count: number;
        unitPrice: number;
        lineTotal: number;
      }
    >();
    let missingPriceCount = 0;

    items.forEach((item) => {
      if (typeof item.monthlyPrice !== "number" || !Number.isFinite(item.monthlyPrice)) {
        missingPriceCount += 1;
        return;
      }

      const label = getRecreationalClassLabel(item);
      const key = `${label}:${item.monthlyPrice}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.count += 1;
        existing.lineTotal += item.monthlyPrice;
        return;
      }

      grouped.set(key, {
        key,
        label,
        count: 1,
        unitPrice: item.monthlyPrice,
        lineTotal: item.monthlyPrice,
      });
    });

    const lines: Array<{
      key: string;
      label: string;
      count: number;
      unitPrice: number;
      lineTotal: number;
    }> = Array.from(grouped.values());

    const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
    return { lines, total, missingPriceCount };
  }, [items]);

  const backHref = useMemo(() => {
    if (!childId) return initialBackHref;
    const classIdsPart =
      selectedClassIds.length > 0
        ? `&classIds=${encodeURIComponent(selectedClassIds.join(","))}`
        : "";
    return `/book/recreational?childId=${encodeURIComponent(childId)}${classIdsPart}`;
  }, [childId, initialBackHref, selectedClassIds]);

  const handleRemove = (classId: string) => {
    setItems((prev) => prev.filter((item) => item.id !== classId));
  };

  const handleContinue = async () => {
    if (!validation.canContinue || isSubmitting || !hasAcceptedTerms) return;
    if (hasExistingBookings && !addPreview) return;
    setIsSubmitting(true);
    setCheckoutError(null);
    try {
      const previewToken = addPreview?.previewToken;
      const response = await fetch(hasExistingBookings ? '/api/checkout/recreational/update-add' : '/api/checkout/recreational', {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ childId, classIds: selectedClassIds, acceptedTerms: hasAcceptedTerms, expectedMonthlyTotal: Math.round(pricingBreakdown.total * 100), previewToken }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        if (hasExistingBookings && data?.refreshPreview) { setAddition({ key: '' }); setPreviewRevision(value => value + 1); }
        else if (hasExistingBookings && data?.paymentState !== 'not-started') setAddition({ key: selectionKey, error: 'Please check the updated booking details and try again.' });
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
      if (hasExistingBookings) setAddition({ key: selectionKey, error: message });
      setIsSubmitting(false);
    }
  };

  {
    const newBookingTotal = pricingBreakdown.missingPriceCount === 0 ? pricingBreakdown.total : null;
    const monthlyTotal = hasExistingBookings ? addPreview ? addPreview.newMonthlyAmount / 100 : null : newBookingTotal;
    return <BookingReview
      programme="recreational" childName={childName} backHref={backHref}
      items={items.map(item => { const availability = getAvailabilityState(item.spotsLeft); return {
        id: item.id, label: getRecreationalClassLabel(item), weekday: item.weekday, startTime: item.startTime, endTime: item.endTime,
        durationMinutes: item.durationMinutes, firstClassAt: hasExistingBookings ? addPreview?.sessions?.find(session => session.classId === item.id)?.firstClassAt ?? (() => { const next = nextBookedClass([item], [], reviewedAt); return next ? next.startsAt / 1000 : undefined; })() : undefined, availability: item.isUnavailable || item.spotsLeft === 0 ? "No longer available" : availability.label,
        unavailable: item.isUnavailable || item.spotsLeft === 0, lowAvailability: availability.variant === "low" || availability.variant === "critical",
      }; })}
      monthlyTotal={monthlyTotal} priceLines={hasExistingBookings ? [] : pricingBreakdown.lines.map(line => ({ label: line.label, detail: line.count + " x " + formatCurrency(line.unitPrice) + " per month", amount: line.lineTotal }))}
      totalHours={items.reduce((sum,item) => sum + (item.durationMinutes ?? 0), 0) / 60}
      errors={[...validation.errors, ...(!hasExistingBookings && monthlyTotal == null ? ["We could not confirm the price of every class. Please return to class selection or contact the club."] : [])]} checkoutError={checkoutError}
      accepted={hasAcceptedTerms} onAccept={() => setHasAcceptedTerms(true)}
      addition={hasExistingBookings ? { existingClasses: (addPreview?.existingClasses ?? []).map(label => ({ label })), currentMonthly: addPreview ? addPreview.currentMonthlyAmount / 100 : null, dueNow: addPreview ? addPreview.proratedAmount / 100 : null, renewalDate: addPreview ? new Date(addPreview.currentPeriodEnd * 1000).toLocaleDateString("en-GB", { timeZone: "Europe/London", dateStyle: "long" }) : null, currency: addPreview?.currency, error: addError, loading: items.length > 0 && !addPreview && !addError, requiresTerms: true, onRefresh: () => { setAddition({ key: "" }); setPreviewRevision(value => value + 1); } } : undefined}
      onRemove={handleRemove} onContinue={handleContinue} submitting={isSubmitting}
      canContinue={validation.canContinue && pricingBreakdown.missingPriceCount === 0 && (!hasExistingBookings || !!addPreview)}
    />;
  }

}
