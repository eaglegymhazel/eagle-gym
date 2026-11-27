export type UnlinkedBooking = {
  id: string; childId: string | null; student: string; parent: string; email: string;
  programme: 'competition' | 'recreational'; className: string; weekday: string;
  startTime: string | null; endTime: string | null; minutes: number | null; createdAt: string | null;
  existingClasses: { name: string; programme: string | null }[];
};
export type LinkSubscriptionItem = { name?: string; amount: number | null; currency: string; quantity: number; interval?: string; intervalCount?: number };
export type LinkSubscriptionPreview = {
  subscriptionId: string; customerId: string; customerName: string | null; customerEmail: string | null;
  status: string; cancelAtPeriodEnd: boolean; description: string | null; studentName?: string;
  items: LinkSubscriptionItem[]; linkedBookings: string[]; warnings?: string[];
};
export type LinkSubscriptionOption = Omit<LinkSubscriptionPreview, 'subscriptionId' | 'customerId'> & { id: string; studentMatch?: 'verified' | 'review' | 'conflict' };
