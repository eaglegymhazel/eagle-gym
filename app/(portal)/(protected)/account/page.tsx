import { Suspense } from "react";
import AccountShell from "./AccountShell";
import { AccountBillingCache } from '@/components/AccountBillingCache';

export default function AccountPage() {
  return (
    <Suspense fallback={null}>
      <AccountBillingCache><AccountShell /></AccountBillingCache>
    </Suspense>
  );
}
