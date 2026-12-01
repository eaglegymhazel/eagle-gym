"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  UserRound,
  LogIn,
  LogOut,
  ChevronDown,
  ShieldCheck,
  LayoutPanelTop,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "./auth/AuthProvider";
import styles from "./loginBadge.module.css";

export default function LoginBadge() {
  const { user, isAdmin, role } = useAuth();
  const [open, setOpen] = useState(false),
    [logoutLoading, setLogoutLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null),
    triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();
  const menuId = useId();
  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };
  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => setOpen(false), 180);
  };
  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    },
    [],
  );
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  if (!user?.email)
    return (
      <Link href="/login" className={styles.login} aria-label="Go to login">
        <span className={styles.icon}>
          <LogIn size={17} aria-hidden="true" />
        </span>
        <span>Login</span>
      </Link>
    );
  const links = [
    { href: "/account", label: "Account", Icon: UserRound },
    ...(role === "coach"
      ? [{ href: "/manage-classes", label: "Manage classes", Icon: Users }]
      : []),
    ...(isAdmin
      ? [
          { href: "/admin", label: "Admin Portal", Icon: ShieldCheck },
          { href: "/studio", label: "Studio", Icon: LayoutPanelTop },
        ]
      : []),
  ];
  return (
    <div
      ref={containerRef}
      className={styles.root}
      onMouseEnter={() => {
        clearCloseTimer();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
      onFocus={clearCloseTimer}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          scheduleClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          clearCloseTimer();
          triggerRef.current?.focus();
          setOpen(false);
        }
        if (event.key === "ArrowDown" && event.target === triggerRef.current) {
          event.preventDefault();
          setOpen(true);
          requestAnimationFrame(() =>
            containerRef.current
              ?.querySelector<HTMLAnchorElement>('[role="menuitem"]')
              ?.focus(),
          );
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={styles.badge}
        data-open={open}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setOpen(true);
        }}
        onClick={() => {
          clearCloseTimer();
          setOpen((value) => !value);
        }}
      >
        <span className={styles.icon}>
          <UserRound size={17} aria-hidden="true" />
        </span>
        <span className={styles.identity}>
          <strong>My account</strong>
          <span>{user.email}</span>
        </span>
        <ChevronDown className={styles.chevron} size={14} aria-hidden="true" />
      </button>
      <div
        id={menuId}
        className={styles.dropdown}
        data-open={open}
        inert={!open}
        role="menu"
        aria-label="Your account"
      >
        <div className={styles.panel}>
          <Image
            src="/brand/ringdeco.png"
            alt=""
            width={128}
            height={128}
            aria-hidden="true"
            className={styles.rings}
          />
          <div className={styles.menuIdentity}>
            <span>Signed in as</span>
            <strong>{user.email}</strong>
          </div>
          <div className={styles.links}>
            {links.map(({ href, label, Icon }, index) => (
              <Link
                href={href}
                role="menuitem"
                key={href}
                className={styles.item}
                onClick={() => setOpen(false)}
                style={{
                  transitionDelay: open ? `${40 + index * 30}ms` : "0ms",
                }}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
          </div>
          <div className={styles.logoutRow}>
            <button
              type="button"
              role="menuitem"
              className={styles.logout}
              disabled={logoutLoading}
              onClick={async () => {
                if (logoutLoading) return;
                setLogoutLoading(true);
                try {
                  await supabase.auth.signOut();
                  setOpen(false);
                  router.replace("/login");
                } finally {
                  setLogoutLoading(false);
                }
              }}
            >
              <LogOut size={17} aria-hidden="true" />
              {logoutLoading ? "Logging out..." : "Log out"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
