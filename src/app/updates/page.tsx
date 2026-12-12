import { getSiteUpdates } from "@/lib/data";
import type { SiteUpdate } from "@/lib/data";

const CATEGORY_LABELS: Record<string, string> = {
  feature: "Feature",
  content: "Content",
  data: "Data",
  announcement: "Announcement",
};

function getCategoryLabel(category: string) {
  return CATEGORY_LABELS[category] ?? CATEGORY_LABELS.announcement;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function dateKey(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return null; // use full date instead
}

/** One post: label-caps dateline, serif headline, serif body. */
function Post({ update, pinned, headingLevel }: { update: SiteUpdate; pinned?: boolean; headingLevel: "h2" | "h3" }) {
  const Heading = headingLevel;
  return (
    <article className="py-6 first:pt-5">
      <div className="flex items-baseline justify-between gap-4">
        <p className="label-caps text-[11px] tracking-[0.12em] text-muted">
          <span className="text-accent">{getCategoryLabel(update.category)}</span>
          <span aria-hidden="true"> · </span>
          <time dateTime={update.created_at}>{timeAgo(update.created_at) ?? formatDate(update.created_at)}</time>
        </p>
        {pinned && <p className="label-caps text-[11px] tracking-[0.12em] text-accent">Pinned</p>}
      </div>
      <Heading className="mt-2 font-serif text-2xl font-semibold leading-snug tracking-[-0.01em] text-ink">
        {update.title}
      </Heading>
      <p className="mt-2.5 font-serif text-[17px] leading-relaxed text-ink whitespace-pre-line">{update.body}</p>
    </article>
  );
}

export default async function UpdatesPage() {
  const allUpdates = await getSiteUpdates();

  // Separate pinned from the rest
  const pinned = allUpdates.filter((u) => u.pinned);
  const updates = allUpdates.filter((u) => !u.pinned);

  // Group unpinned by date
  const grouped: { date: string; items: typeof updates }[] = [];
  for (const u of updates) {
    const dk = dateKey(u.created_at);
    const last = grouped[grouped.length - 1];
    if (last?.date === dk) {
      last.items.push(u);
    } else {
      grouped.push({ date: dk, items: [u] });
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-8 sm:mb-10">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Updates</p>
        <h1 className="mt-2.5 font-serif text-[40px] sm:text-[56px] font-normal leading-none tracking-[-0.02em] text-ink">
          Draft Wire
        </h1>
        <p className="mt-3 max-w-2xl font-serif text-lg italic leading-relaxed text-muted">
          Latest updates, features, and data changes throughout the draft cycle.
        </p>
      </header>

      {allUpdates.length === 0 ? (
        <p className="border-t border-ink py-12 text-center font-serif text-lg italic text-muted">
          No updates yet. Check back soon!
        </p>
      ) : (
        <>
          {/* Pinned updates */}
          {pinned.length > 0 && (
            <section aria-label="Pinned" className="mb-8 divide-y divide-rule border-t border-ink">
              {pinned.map((u) => (
                <Post key={u.id} update={u} pinned headingLevel="h2" />
              ))}
            </section>
          )}

          {/* Dated posts */}
          {grouped.map((group) => (
            <section key={group.date} className="mb-8">
              <h2 className="label-caps border-t border-ink pt-3 text-[13px] text-ink">{group.date}</h2>
              <div className="divide-y divide-rule">
                {group.items.map((u) => (
                  <Post key={u.id} update={u} headingLevel="h3" />
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
