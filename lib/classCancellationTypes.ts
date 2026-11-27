export type ClassCancellationDetails = {
  bookingId: string; classId: string; requestedAt: number; effectiveAt: number;
  currentMonthlyAmount: number; newMonthlyAmount: number; remainingHours: number;
  currency: string; payments: { date: number; amount: number }[];
};
export type ClassCancellationPreview = ClassCancellationDetails & {
  classLabel: string; remainingClasses: string[]; programme: 'competition' | 'recreational';
  previewToken: string;
};
