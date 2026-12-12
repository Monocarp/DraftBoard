import { requireAdmin } from "@/lib/supabase-server";
import { getSiteUpdates } from "@/lib/data";
import UpdatesManager from "./UpdatesManager";

export default async function AdminUpdatesPage() {
  await requireAdmin();
  const updates = await getSiteUpdates();

  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Site</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Site Updates</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">Posts for the public Draft Wire page.</p>
      </header>
      <UpdatesManager updates={updates} />
    </div>
  );
}
