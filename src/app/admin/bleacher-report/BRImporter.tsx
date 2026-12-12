"use client";

import { useRef, useState } from "react";
import { RankingImportPanel } from "../RankingImportPanel";
import { fetchBRBoardPreview, finishBRBoardImport, importBRBoardStep } from "./actions";
import { BRReportsPanel } from "./BRReportsPanel";

/** B/R publishes each big board update as a new article, so the import starts from its link. */
export function BRImporter({ initialUrl }: { initialUrl: string }) {
  const [url, setUrl] = useState(initialUrl);
  // The article the current preview came from, for remembering it once imported.
  const fetchedUrl = useRef(initialUrl);

  return (
    <div className="space-y-10">
      <section className="space-y-2">
        <label htmlFor="br-url" className="label-caps block text-[13px] text-ink">Big board article</label>
        <input
          id="br-url"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://bleacherreport.com/articles/…"
          className="w-full max-w-3xl border border-rule bg-paper-light px-3 py-2 font-mono text-[13px] text-ink focus:border-ink focus:outline-none"
        />
        <p className="max-w-3xl font-serif text-sm italic text-muted">
          Paste the link to B/R&apos;s latest big board article. Each update is a new article; the last one you
          imported is filled in here.
        </p>
      </section>

      <RankingImportPanel
        label="B/R"
        description={
          "Reads the big board in the article (the embedded board, or a plain ranked list as in 2026) and matches each "
          + "player to your board for its class. Saves B/R's rank as the Bleacher Report overall rank, the position rank "
          + "within B/R's own position labels (such as DL or IOL), B/R's grade as the Bleacher Report rating, the comps "
          + "the board lists as the Bleacher Report comp, and height, weight and class year as Bleacher Report bio data, "
          + "which the usual priority rules weigh against other sources. "
          + "The date is the board's own \"updated\" date. Players not on your board are listed, not added. A new import "
          + "replaces the last one: players B/R no longer ranks lose their Bleacher Report ranks."
        }
        fetchPreview={() => {
          fetchedUrl.current = url;
          return fetchBRBoardPreview(url);
        }}
        importStep={importBRBoardStep}
        finish={(draftYear, ids, clearStale, updated) => finishBRBoardImport(draftYear, ids, clearStale, updated, fetchedUrl.current)}
      />

      <BRReportsPanel url={url} />
    </div>
  );
}
