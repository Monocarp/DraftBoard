import { requireAdmin } from "@/lib/supabase-server";
import { CleanupManager } from "./CleanupManager";
import { SchoolAuditTab } from "./SchoolAuditTab";

export default async function CleanupPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Data quality</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Player Cleanup</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Audit and fix player data quality issues.
        </p>
      </header>

      <CleanupTabs />
    </div>
  );
}

// Tabs are rendered client-side via a wrapper so we can keep the page as a server component
import { CleanupTabs } from "./CleanupTabs";
