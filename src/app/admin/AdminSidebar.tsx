"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoutButton } from "./LogoutButton";

export interface AdminBadgeCounts {
  pendingPlayers: number;
  pendingColleges: number;
  pendingSeed: number;
  podcastReview: number;
}

interface NavItem {
  href: string;
  label: string;
  badge?: keyof AdminBadgeCounts;
  /** Extra path prefixes that should also highlight this item. */
  matches?: string[];
}

// Grouped by task. Queues with badges sit together at the top so anything
// waiting on you is visible at a glance.
const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Needs attention",
    items: [
      { href: "/admin/pending-players", label: "Pending players", badge: "pendingPlayers" },
      { href: "/admin/college-review", label: "Colleges", badge: "pendingColleges" },
      { href: "/admin/pending-seed", label: "Seed conflicts", badge: "pendingSeed" },
      { href: "/admin/podcasts", label: "Podcasts", badge: "podcastReview" },
    ],
  },
  {
    title: "Import data",
    items: [
      { href: "/admin/upload", label: "Upload" },
      { href: "/admin/walter-football", label: "Walter Football" },
      { href: "/admin/cbs", label: "CBS Rankings" },
      { href: "/admin/pfsn", label: "PFSN Big Board" },
      { href: "/admin/bleacher-report", label: "Bleacher Report" },
      { href: "/admin/espn", label: "ESPN Best Available" },
      { href: "/admin/birth-dates", label: "Birth Dates (Wikidata)" },
      { href: "/admin/injuries", label: "Injury History (AI)" },
      { href: "/admin/draftbuzz", label: "DraftBuzz" },
      { href: "/admin/pff", label: "PFF Sync" },
      { href: "/admin/pff-board", label: "PFF Big Board" },
    ],
  },
  {
    title: "Players & boards",
    items: [
      { href: "/admin", label: "Players", matches: ["/admin/player"] },
      { href: "/admin/boards", label: "Boards" },
    ],
  },
  {
    title: "Data quality",
    items: [
      { href: "/admin/corrections", label: "Corrections" },
      { href: "/admin/positions", label: "Positions" },
      { href: "/admin/cleanup", label: "Cleanup" },
      { href: "/admin/dates", label: "Dates" },
      { href: "/admin/priorities", label: "Priorities" },
    ],
  },
  {
    title: "Site",
    items: [
      { href: "/admin/updates", label: "Updates" },
      { href: "/admin/colors", label: "Colors" },
    ],
  },
];

function isActive(pathname: string, item: NavItem): boolean {
  // "/admin" is a prefix of every admin route, so it only matches exactly.
  if (item.href === "/admin") {
    return pathname === "/admin" || (item.matches ?? []).some((m) => pathname === m || pathname.startsWith(m + "/"));
  }
  return pathname === item.href || pathname.startsWith(item.href + "/");
}

function NavLinks({ counts, onNavigate }: { counts: AdminBadgeCounts; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-5">
      {GROUPS.map((group) => (
        <div key={group.title}>
          <p className="label-caps mb-1 px-3 text-[11px] text-muted">{group.title}</p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item);
              const count = item.badge ? counts[item.badge] : 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 font-serif text-[15px] leading-snug transition-colors ${
                      active
                        ? "bg-paper-deep font-semibold text-accent"
                        : "text-ink hover:bg-paper-deep"
                    }`}
                  >
                    <span>{item.label}</span>
                    {count > 0 && (
                      <span className="label-caps flex h-5 min-w-5 items-center justify-center bg-accent px-1.5 text-[11px] leading-none text-paper">
                        {count > 99 ? "99+" : count}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="border-t border-rule pt-3">
        <Link
          href="/"
          onClick={onNavigate}
          className="label-caps block px-3 py-1.5 text-[12px] text-muted transition-colors hover:text-ink"
        >
          ← Back to site
        </Link>
      </div>
    </nav>
  );
}

function Account({ email }: { email: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="min-w-0 truncate font-serif text-[13px] italic text-muted" title={email}>{email}</p>
      <div className="shrink-0"><LogoutButton /></div>
    </div>
  );
}

/**
 * Admin navigation. Renders inside the root layout, which already provides the
 * public site nav (sticky, 64px) and a centered max-w-7xl column — so this is a
 * column beside the page content, not a full-height fixed panel.
 *   • xl (1280px) and up: sidebar that sticks below the site nav and scrolls on its own.
 *   • below xl: an "Admin menu" button that opens a slide-out drawer, so smaller
 *     laptops keep full-width content.
 */
export function AdminSidebar({ counts, email }: { counts: AdminBadgeCounts; email: string }) {
  const [open, setOpen] = useState(false);
  const waiting = counts.pendingPlayers + counts.pendingColleges + counts.pendingSeed + counts.podcastReview;

  // Links close the drawer themselves (onNavigate); Escape closes it too.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* Below xl: menu button above the page content */}
      <div className="xl:hidden mb-5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          className="label-caps flex items-center gap-2 border border-ink px-3 py-2 text-[12px] text-ink transition-colors hover:bg-paper-deep"
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          Admin menu
          {waiting > 0 && (
            <span className="label-caps flex h-5 min-w-5 items-center justify-center bg-accent px-1.5 text-[11px] leading-none text-paper">
              {waiting > 99 ? "99+" : waiting}
            </span>
          )}
        </button>
      </div>

      {/* xl and up: sticky sidebar column. The <aside> stretches to the page height
          (parent is a non-aligned flex row) so the inner panel can stick while scrolling. */}
      <aside className="hidden xl:block w-56 shrink-0" aria-label="Admin navigation">
        <div className="sticky top-[5.5rem] flex max-h-[calc(100vh-6rem)] flex-col border-t border-ink">
          <p className="label-caps shrink-0 border-b border-rule px-3 py-2.5 text-xs tracking-[0.14em] text-accent">Admin</p>
          <div className="min-h-0 flex-1 overflow-y-auto py-3">
            <NavLinks counts={counts} />
          </div>
          <div className="shrink-0 border-t border-rule px-3 py-3">
            <Account email={email} />
          </div>
        </div>
      </aside>

      {/* Drawer (below xl). z-[60] sits above the site nav (z-50). */}
      {open && (
        <div className="xl:hidden fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Admin menu">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-ink bg-paper">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-ink px-4">
              <span className="label-caps text-xs tracking-[0.14em] text-accent">Admin</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close admin menu"
                className="p-2 text-muted transition-colors hover:bg-paper-deep hover:text-ink"
              >
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
              <NavLinks counts={counts} onNavigate={() => setOpen(false)} />
            </div>
            <div className="shrink-0 border-t border-rule px-4 py-4">
              <Account email={email} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
