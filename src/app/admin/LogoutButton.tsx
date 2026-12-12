"use client";

import { logout } from "./actions";

export function LogoutButton() {
  return (
    <form action={logout}>
      <button
        type="submit"
        className="label-caps whitespace-nowrap border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep"
      >
        Sign Out
      </button>
    </form>
  );
}
