import { requireAdmin } from "@/lib/supabase-server";
import { PodcastsManager } from "./PodcastsManager";

// Server actions invoked from this page inherit these settings. Each processing
// step is designed to finish well inside the limit (measured: ≤ ~70 s for three
// 23 MB audio pieces); 300 s is the Vercel Hobby maximum.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export default async function PodcastsPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Needs attention</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Podcasts</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Transcribe First Draft, NFL Stock Exchange and McShay Show episodes, review the
          player commentary extracted from them, and publish it to player profiles.
        </p>
      </header>
      <PodcastsManager />
    </div>
  );
}
