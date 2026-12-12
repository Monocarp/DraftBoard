"use client";

import { useState } from "react";
import Link from "next/link";
import BoardTable from "@/components/BoardTable";
import ExpandedBoardTable from "@/components/ExpandedBoardTable";
import UserBoardEditor from "@/components/UserBoardEditor";
import type { BigBoard, BoardPlayer } from "@/lib/types";
import BigBoardSubheading from "./BigBoardSubheading";

type TabKey = "consensus" | "bengals" | "expanded" | "myboard";

const TAB_LABELS: Record<Exclude<TabKey, "myboard">, string> = {
  consensus: "Consensus",
  bengals: "Bengals",
  expanded: "Expanded",
};

const SOURCE_NAMES: Record<string, string> = { CBS: "CBS Sports" };

/** "PFF, ESPN and CBS Sports" */
function listSources(sources: string[]): string {
  const names = sources.map((s) => SOURCE_NAMES[s] ?? s);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export default function BigBoardPage({
  board,
  userBoard,
  isLoggedIn,
  draftYear,
  subheading = null,
  isAdmin = false,
}: {
  board: BigBoard;
  profileCount?: number;
  userBoard?: BoardPlayer[] | null;
  isLoggedIn?: boolean;
  draftYear?: number;
  /** The admin's sub-heading for this class, or null for the automatic one. */
  subheading?: string | null;
  isAdmin?: boolean;
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("consensus");

  const showMyBoard = isLoggedIn && userBoard != null;
  const year = draftYear ?? 2027;
  // Boards with nobody on them for this class are left out.
  const boardTabs = (["consensus", "bengals", "expanded"] as const).filter(
    (key) => key === "consensus" || board[key].length > 0,
  );
  const sources = board.sources ?? [];

  const tabClass = (active: boolean) =>
    `-mb-px border-b-2 py-2.5 font-serif text-lg transition-colors ${
      active ? "border-ink font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
    }`;

  return (
    <div>
      <header className="mb-8 sm:mb-10">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">{year} NFL Draft · Consensus</p>
        <h1 className="mt-2.5 font-serif text-[44px] sm:text-[64px] font-normal leading-none tracking-[-0.02em] text-ink">
          The Big Board
        </h1>
        <BigBoardSubheading
          template={subheading}
          count={board.consensus.length}
          sourcesText={listSources(sources)}
          year={year}
          isAdmin={isAdmin}
        />
      </header>

      <nav aria-label="Boards" className="flex flex-wrap gap-x-7 border-b border-rule">
        {boardTabs.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={activeTab === key}
            onClick={() => setActiveTab(key)}
            className={tabClass(activeTab === key)}
          >
            {TAB_LABELS[key]}
          </button>
        ))}
        {showMyBoard && (
          <button
            type="button"
            aria-pressed={activeTab === "myboard"}
            onClick={() => setActiveTab("myboard")}
            className={tabClass(activeTab === "myboard")}
          >
            My board <span className="text-base font-normal text-muted">({userBoard?.length ?? 0})</span>
          </button>
        )}
        {!isLoggedIn && (
          <Link href="/login" className={tabClass(false)}>
            My board <span className="text-base italic">(sign in)</span>
          </Link>
        )}
      </nav>

      {activeTab === "consensus" ? (
        <BoardTable players={board.consensus} title="Consensus big board" />
      ) : activeTab === "bengals" ? (
        <BoardTable players={board.bengals} title="Bengals big board" />
      ) : activeTab === "expanded" ? (
        <div className="mt-6">
          <ExpandedBoardTable players={board.expanded} title="Expanded big board" />
        </div>
      ) : activeTab === "myboard" && userBoard ? (
        <div className="mt-6">
          <UserBoardEditor initialPlayers={userBoard} consensusBoard={board.consensus} />
        </div>
      ) : null}
    </div>
  );
}
