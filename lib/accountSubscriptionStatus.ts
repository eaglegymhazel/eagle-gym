import type { ClassCancellationDetails } from './classCancellationTypes';
export type AccountSubscriptionStatus = {
  subscriptionId: string;
  subscriptionStatus: string;
  cancellationScheduled: boolean;
  subscriptionEndsAt: number | null;
  currency: string;
  payments: { date: number; amount: number }[] | null;
  nextPayment: { date: number; amount: number } | null;
  classCancellation?: ClassCancellationDetails | null;
};
