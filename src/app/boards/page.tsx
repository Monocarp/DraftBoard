import Link from "next/link";
import { getPositionBoards, getUserPositionRanks } from "@/lib/data";
import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { getActiveDraftYear, siteTitle } from "@/lib/draft-year";
import { arePositionBoardsHidden } from "@/lib/site-settings";
import PositionBoardsView from "./PositionBoardsView";

export const revalidate = 3600;

export async function generateMetadata() {
  return {
    title: await siteTitle("Position Boards"),
    description: "Positional scouting boards with grades, PFF scores, and analysis.",
  };
}

export default async function PositionBoardsPage() {
  const supabase = await createSupabaseServer();
  const [{ data: { user } }, year] = await Promise.all([
    supabase.auth.getUser(),
    getActiveDraftYear(),
  ]);
  const isAdmin = isAdminUser(user);
  // The admin can hide a class's boards from visitors until they're filled in.
  const hidden = await arePositionBoardsHidden(year);

  if (hidden && !isAdmin) {
    return (
      <div className="mx-auto max-w-2xl py-16 text-center">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Position Boards · {year} class</p>
        <h1 className="mt-3 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">
          Coming soon
        </h1>
        <p className="mt-3 font-serif text-lg italic text-muted">
          The {year} position boards are still being built. In the meantime, the{" "}
          <Link href="/" className="not-italic text-ink underline decoration-rule underline-offset-2 hover:text-accent hover:decoration-accent">
            Big Board
          </Link>{" "}
          and{" "}
          <Link href="/rankings" className="not-italic text-ink underline decoration-rule underline-offset-2 hover:text-accent hover:decoration-accent">
            Rankings
          </Link>{" "}
          cover the whole class.
        </p>
      </div>
    );
  }

  const [boards, userRanks] = await Promise.all([
    getPositionBoards(),
    user ? getUserPositionRanks(user.id) : Promise.resolve(null),
  ]);

  return (
    <>
      {hidden && (
        <p role="status" className="mb-6 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-poor">Hidden</span>
          Visitors can&apos;t see the {year} position boards yet; only you can.{" "}
          <Link href="/admin/boards/positions" className="underline decoration-rule underline-offset-2 hover:text-accent hover:decoration-accent">
            Change in Admin
          </Link>
        </p>
      )}
      <PositionBoardsView
        boards={boards}
        userRanks={userRanks}
        isLoggedIn={!!user}
      />
    </>
  );
}
