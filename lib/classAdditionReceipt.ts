export type ClassAdditionReceipt = {
  state: 'complete' | 'processing' | 'failed'; programme: 'competition' | 'recreational';
  childName: string; classes: string[]; currency: string;
  joiningAmount: number | null; monthlyAmount: number | null; renewalAt: string | null;
};
