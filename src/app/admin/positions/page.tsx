import { requireAdmin } from "@/lib/supabase-server";
import { PositionAudit } from "./PositionAudit";

export const dynamic = "force-dynamic";
export const metadata = { title: "Position Audit — Admin" };

export default async function PositionsPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Data quality</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Position Audit</h1>
      </header>
      <PositionAudit />
    </div>
  );
}
