"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { logoutUser } from "@/app/(auth)/actions";
import type { DraftYear } from "@/lib/draft-year";
import SealMark from "@/components/SealMark";

const NAV_ITEMS = [
  { href: "/", label: "Big Board" },
  { href: "/boards", label: "Position Boards" },
  { href: "/rankings", label: "Rankings" },
  { href: "/mocks", label: "Mock Drafts" },
  { href: "/players", label: "All Players" },
  { href: "/updates", label: "Updates" },
];

const YEARS: DraftYear[] = [2026, 2027];

function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** A small red dot after "Updates" when something was posted in the last day. */
function NewDot() {
  return (
    <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" aria-label="new" />
  );
}

export default function Navigation({
  userEmail, isAdmin, hasRecentUpdate, activeDraftYear, setActiveDraftYear, hidePositionBoards,
}: {
  userEmail?: string | null;
  isAdmin?: boolean;
  hasRecentUpdate?: boolean;
  activeDraftYear?: DraftYear;
  setActiveDraftYear?: (year: DraftYear) => Promise<void>;
  /** True when the admin has hidden this class's Position Boards from visitors. */
  hidePositionBoards?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [yearPending, setYearPending] = useState(false);
  const navItems = hidePositionBoards ? NAV_ITEMS.filter((item) => item.href !== "/boards") : NAV_ITEMS;

  // While the menu is open the page behind it doesn't scroll; Escape closes it, and so
  // does widening the window to desktop size (where the menu isn't shown).
  useEffect(() => {
    if (!mobileOpen) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileOpen(false); };
    const desktop = window.matchMedia("(min-width: 1280px)");
    const onResize = () => { if (desktop.matches) setMobileOpen(false); };
    window.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onResize);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onResize);
    };
  }, [mobileOpen]);

  const handleYearSwitch = async (year: DraftYear) => {
    if (!setActiveDraftYear || year === activeDraftYear) return;
    setYearPending(true);
    await setActiveDraftYear(year);
    router.refresh();
    setYearPending(false);
  };

  const yearSwitch = setActiveDraftYear && (
    <div role="group" aria-label="Draft class" className="flex gap-0.5">
      {YEARS.map((y) => (
        <button
          key={y}
          type="button"
          disabled={yearPending}
          aria-pressed={activeDraftYear === y}
          onClick={() => handleYearSwitch(y)}
          className={`label-caps px-2.5 py-2 text-[13px] transition-colors disabled:opacity-60 ${
            activeDraftYear === y ? "bg-ink text-paper" : "text-muted hover:text-ink"
          }`}
        >
          {y}
        </button>
      ))}
    </div>
  );

  return (
    <nav className="sticky top-0 z-50 border-b border-ink bg-paper">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex min-h-16 items-center justify-between gap-6">
          <Link href="/" className="flex items-center gap-2.5 font-serif text-[22px] sm:text-2xl font-semibold tracking-[-0.01em] text-ink hover:text-ink">
            <SealMark className="h-8 w-8 shrink-0" />
            The Draft Board
          </Link>

          {/* Desktop nav */}
          <div className="hidden xl:flex items-center gap-6">
            {navItems.map((item) => {
              const active = isActivePath(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`label-caps py-1.5 text-[13px] border-b-2 transition-colors ${
                    active ? "border-accent text-accent" : "border-transparent text-ink hover:text-accent"
                  }`}
                >
                  {item.label}
                  {item.href === "/updates" && hasRecentUpdate && !active && <NewDot />}
                </Link>
              );
            })}
          </div>

          <div className="hidden xl:flex items-center gap-5">
            {isAdmin && (
              <Link
                href="/admin"
                className={`label-caps text-[13px] transition-colors ${
                  pathname.startsWith("/admin") ? "text-accent" : "text-muted hover:text-ink"
                }`}
              >
                Admin
              </Link>
            )}
            {yearSwitch}
            {userEmail ? (
              <button
                type="button"
                onClick={() => logoutUser()}
                title={`Signed in as ${userEmail}`}
                className="label-caps text-[13px] text-ink hover:text-accent transition-colors"
              >
                Sign out
              </button>
            ) : (
              <Link href="/login" className="label-caps text-[13px] text-ink hover:text-accent transition-colors">
                Sign in
              </Link>
            )}
          </div>

          {/* Menu button (below desktop width) */}
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-expanded={mobileOpen}
            aria-controls="site-menu"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            className="xl:hidden -mr-2 p-2 text-ink hover:text-accent"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              {mobileOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Menu (below desktop width): fills the screen under the header */}
      {mobileOpen && (
        <div
          id="site-menu"
          className="xl:hidden absolute inset-x-0 top-[calc(100%+1px)] h-[calc(100dvh-4rem-1px)] overflow-y-auto overscroll-contain bg-paper"
        >
          <div className="mx-auto flex min-h-full max-w-7xl flex-col px-4 pb-10 sm:px-6 lg:px-8">
            <ul>
              {navItems.map((item) => {
                const active = isActivePath(pathname, item.href);
                return (
                  <li key={item.href} className="border-b border-rule">
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`block py-4 font-serif text-2xl ${active ? "text-accent" : "text-ink"}`}
                    >
                      {item.label}
                      {item.href === "/updates" && hasRecentUpdate && !active && <NewDot />}
                    </Link>
                  </li>
                );
              })}
            </ul>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
              {yearSwitch}
              <div className="flex items-center gap-6">
                {isAdmin && (
                  <Link
                    href="/admin"
                    onClick={() => setMobileOpen(false)}
                    className={`label-caps py-2 text-[13px] ${pathname.startsWith("/admin") ? "text-accent" : "text-muted"}`}
                  >
                    Admin
                  </Link>
                )}
                {userEmail ? (
                  <button
                    type="button"
                    onClick={() => { setMobileOpen(false); logoutUser(); }}
                    title={`Signed in as ${userEmail}`}
                    className="label-caps py-2 text-[13px] text-ink"
                  >
                    Sign out
                  </button>
                ) : (
                  <Link href="/login" onClick={() => setMobileOpen(false)} className="label-caps py-2 text-[13px] text-ink">
                    Sign in
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
