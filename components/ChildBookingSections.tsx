"use client";

import { Fragment, useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import styles from "./childBookingSections.module.css";

type Entry = { key: string; childId: string; childName: string; count: number; programme: string; content: ReactNode };

function ChildGroup({ name, count, programmes, unit, children }: {
  name: string; count: number; programmes: string; unit: 'class' | 'subscription'; children: ReactNode;
}) {
  const animation = useRef<Animation | null>(null);
  const expanded = useRef(false);
  useEffect(() => () => animation.current?.cancel(), []);
  const toggle = (event: MouseEvent<HTMLElement>) => {
    const header = event.currentTarget;
    const details = header.parentElement as HTMLDetailsElement;
    event.preventDefault();
    const start = details.getBoundingClientRect().height;
    const opening = animation.current ? !expanded.current : !details.open;
    expanded.current = opening;
    animation.current?.cancel();
    animation.current = null;
    details.dataset.expanded = String(opening);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !details.animate) {
      details.open = opening;
      return;
    }
    // Keep native details open during collapse so the browser does not hide
    // its contents before the animation. Return to natural height afterwards.
    details.open = true;
    const end = opening ? details.getBoundingClientRect().height : header.getBoundingClientRect().height + 2;
    const current = details.animate({ height: [`${start}px`, `${end}px`] }, {
      duration: opening ? 320 : 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both',
    });
    animation.current = current;
    current.onfinish = () => {
      if (animation.current !== current) return;
      details.open = opening;
      animation.current = null;
      current.cancel();
    };
  };
  const names = name.trim().split(/\s+/);
  const initials = (names[0]?.[0] ?? '') + (names.length > 1 ? names[names.length - 1][0] : '');
  return <details className={styles.group} onToggle={event => {
    if (!animation.current) {
      expanded.current = event.currentTarget.open;
      event.currentTarget.dataset.expanded = String(expanded.current);
    }
  }}>
    <summary className={styles.header} onClick={toggle}>
      <span className={styles.avatar} aria-hidden="true">{initials.toUpperCase()}</span>
      <span className={styles.identity}><strong>{name}</strong><span>{count} {count === 1 ? unit : unit === 'class' ? 'classes' : 'subscriptions'}<span aria-hidden="true"> · </span>{programmes}</span></span>
      <ChevronDown className={styles.chevron} size={20} aria-hidden="true" />
    </summary>
    <div className={styles.contents}>{children}</div>
  </details>;
}

export default function ChildBookingSections({ entries, enabled, unit }: { entries: Entry[]; enabled: boolean; unit: "class" | "subscription" }) {
  if (!enabled) return <>{entries.map(entry => <Fragment key={entry.key}>{entry.content}</Fragment>)}</>;
  const groups = new Map<string, { name: string; entries: Entry[] }>();
  for (const entry of entries) {
    const group = groups.get(entry.childId) ?? { name: entry.childName, entries: [] };
    group.entries.push(entry);
    groups.set(entry.childId, group);
  }
  return <>{[...groups].sort((a,b) => a[1].name.localeCompare(b[1].name)).map(([id,group]) => {
    const count = group.entries.reduce((sum,entry) => sum + entry.count, 0);
    const programmes = [...new Set(group.entries.map(entry => entry.programme === "competition" ? "Competition" : "Recreational"))].join(" & ");
    return <ChildGroup key={id} name={group.name} count={count} programmes={programmes} unit={unit}>
      {group.entries.map(entry => <Fragment key={entry.key}>{entry.content}</Fragment>)}
    </ChildGroup>;
  })}</>;
}
