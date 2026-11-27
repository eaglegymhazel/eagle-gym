'use client';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

type Entry = { value?: unknown; pending?: Promise<unknown>; loadedAt?: number };
type BillingCache = {
  version: number;
  changeVersion: number;
  read: <T>(url: string) => Promise<T>;
  peek: <T>(url: string) => T | undefined;
  loadedAt: (url: string) => number;
  invalidate: () => void;
  recordChange: () => void;
};
const Context = createContext<BillingCache | null>(null);

// Kept only for this mounted account page; never shared between users or persisted.
export function AccountBillingCache({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>());
  const [version, setVersion] = useState(0);
  const [changeVersion, setChangeVersion] = useState(0);
  const read = useCallback(async <T,>(url: string): Promise<T> => {
    const existing = entries.current.get(url);
    if (existing?.value !== undefined) return existing.value as T;
    if (existing?.pending) return existing.pending as Promise<T>;
    const entry: Entry = {};
    const pending = (async () => {
      const response = await fetch(url, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to load billing details.');
      if (entries.current.get(url) === entry) { entry.value = data; entry.loadedAt = Date.now(); }
      return data;
    })();
    entry.pending = pending;
    entries.current.set(url, entry);
    try { return await pending as T; }
    catch (error) { if (entries.current.get(url) === entry) entries.current.delete(url); throw error; }
  }, []);
  const peek = useCallback(<T,>(url: string) => entries.current.get(url)?.value as T | undefined, []);
  const loadedAt = useCallback((url: string) => entries.current.get(url)?.loadedAt ?? 0, []);
  const invalidate = useCallback(() => { entries.current.clear(); setVersion(value => value + 1); }, []);
  const recordChange = useCallback(() => { invalidate(); setChangeVersion(value => value + 1); }, [invalidate]);
  const value = useMemo(() => ({ read, peek, loadedAt, invalidate, recordChange, version, changeVersion }), [read, peek, loadedAt, invalidate, recordChange, version, changeVersion]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAccountBillingCache() {
  const context = useContext(Context);
  if (!context) throw new Error('Account billing cache provider is required.');
  return context;
}
