"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import BookingProgress from "./components/BookingProgress";
import BookingGateway from "./BookingGateway";
import BookingChildPicker from "./BookingChildPicker";
import styles from "./bookingPortal.module.css";

type ChildItem = { id: string; firstName?: string | null; lastName?: string | null; dateOfBirth?: string | null };
type Props = { childId: string; childName: string; children: ChildItem[]; competitionEligible: boolean };

export default function BookingClientShell({ childId, childName, children, competitionEligible }: Props) {
  const [pendingChildId, setPendingChildId] = useState<string | null>(null);
  const isSwitchingChild = pendingChildId !== null && pendingChildId !== childId;
  const handleSelectChild = (id: string) => {
    setPendingChildId(id);
    window.location.replace("/book?childId=" + encodeURIComponent(id));
  };
  return (
    <div className={styles.portal} aria-busy={isSwitchingChild}>
      <Link href="/account?tab=bookings" className={styles.back}><ArrowLeft size={16} aria-hidden="true" />Back to account</Link>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Eagle Gymnastics Academy</p>
          <h1>Book classes</h1>
          <p className={styles.intro}>Build confidence, learn new skills and find a class they’ll love.</p>
        </div>
        <BookingChildPicker childId={childId} childOptions={children} onSelectChild={handleSelectChild} disabled={isSwitchingChild} />
      </header>
      <BookingProgress step={1} />
      <div className={styles.sectionHeading}><h2>Choose a programme</h2><p>Showing booking options for <strong>{childName}</strong>.</p></div>
      <BookingGateway childId={childId} competitionEligible={competitionEligible} isSwitchingChild={isSwitchingChild} />
      {isSwitchingChild && <p role="status" className={styles.loading}>Loading booking options…</p>}
    </div>
  );
}
