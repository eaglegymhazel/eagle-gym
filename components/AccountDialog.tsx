'use client';
import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import styles from './subscriptionManagement.module.css';
export default function AccountDialog({ open, onOpenChange, title, description, children, destructive = false, busy = false, className }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; children: ReactNode; destructive?: boolean; busy?: boolean; className?: string;
}) {
  return <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal><Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={`${styles.dialog} ${className ?? ''}`}>
        <Dialog.Close disabled={busy} className={styles.closeButton} aria-label="Close dialog"><X size={20} aria-hidden="true" /></Dialog.Close>
        {destructive && <div className={styles.dangerIcon}><AlertTriangle size={24} aria-hidden="true" /></div>}
        <Dialog.Title className={styles.title}>{title}</Dialog.Title>
        <Dialog.Description>{description}</Dialog.Description>{children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
