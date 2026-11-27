"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, UserRound } from "lucide-react";
import styles from "./bookingPortal.module.css";

type ChildItem = { id: string; firstName?: string | null; lastName?: string | null };
type Props = { childId: string; childOptions: ChildItem[]; onSelectChild: (id: string) => void; disabled?: boolean };

export default function BookingChildPicker({ childId, childOptions, onSelectChild, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // One picker per booking page: the selected child provides a stable ID on
  // both server and client, independent of React's generated tree path.
  const dropdownId = `booking-child-options-${childId}`;
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  const active = childOptions.find(child => child.id === childId) ?? childOptions[0];
  const name = (child?: ChildItem) => ((child?.firstName ?? "") + " " + (child?.lastName ?? "")).trim() || "Selected child";
  const content = <><span className={styles.childIcon}><UserRound size={21} aria-hidden="true" /></span><span className={styles.childName}><small>Booking for</small><strong>{name(active)}</strong></span></>;
  return (
    <div className={styles.picker} ref={container} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
      {childOptions.length > 1 ? <button ref={trigger} type="button" className={styles.pickerButton} aria-expanded={open} aria-controls={dropdownId} disabled={disabled} onClick={() => setOpen(!open)}>{content}<ChevronDown size={18} aria-hidden="true" className={open ? styles.rotated : undefined} /></button> : <div className={styles.pickerButton}>{content}</div>}
      {open && <div id={dropdownId} className={styles.dropdown}><p>Choose who you’re booking for</p>{childOptions.map(child => <button type="button" key={child.id} aria-pressed={child.id === childId} onClick={() => { setOpen(false); trigger.current?.focus(); if (child.id !== childId) onSelectChild(child.id); }}><span>{name(child)}</span>{child.id === childId && <Check size={17} aria-hidden="true" />}</button>)}</div>}
    </div>
  );
}
