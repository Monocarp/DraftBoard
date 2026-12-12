// Pro Football Network player draft profiles
// (https://www.profootballnetwork.com/players/<slug>/draft). Server-rendered;
// the parts read here live in two <section>s:
//   #draft-overview  height, weight, projected round, prospect score, ranks,
//                    "NFL Comparison", and the written scouting report (#draft-report)
//   #draft-traits    trait groups: <h3>Route Running</h3> with a tier and score,
//                    then sub-traits with their own scores
// Every board player has a profile, but only some have a written report, a
// comparison or trait grades. No Next.js imports here.

export const PFSN_PLAYER_URL = (slug: string) => `https://www.profootballnetwork.com/players/${slug}/draft`;

export interface PFSNTraitGroup {
  name: string;
  /** "Blue Chip", "Elite", "Above Average"... */
  tier: string;
  score: string;
  subs: { name: string; score: string }[];
}

export interface PFSNProfile {
  /** The name in the page heading. */
  name: string;
  /** "1st Round", "5th Round", or PFN's wording when it isn't "Round N". */
  projectedRound: string | null;
  /** "96.10"; null when PFN shows "N/A". */
  prospectScore: string | null;
  comp: string | null;
  /** The written scouting report, paragraphs separated by blank lines. */
  report: string;
  traits: PFSNTraitGroup[];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function text(html: string): string {
  return decodeEntities(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** The inside of <section id="...">, or "" when the page has none. */
function section(html: string, id: string): string {
  const start = html.search(new RegExp(`<section[^>]*\\sid="${id}"`));
  if (start < 0) return "";
  const end = html.indexOf("</section>", start);
  return html.slice(start, end < 0 ? undefined : end);
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s}`;
}

/** "Round 1" → "1st Round" (the form other sources' rounds use); other wording kept. */
function roundLabel(raw: string): string | null {
  const v = raw.trim();
  if (!v || /^(n\/?a|tbd|-|—)$/i.test(v)) return null;
  const m = v.match(/^round\s*(\d)$/i);
  return m ? `${ordinal(Number(m[1]))} Round` : v;
}

/** Parse a profile page; throws when the page doesn't look like a PFN draft profile. */
export function parsePFSNProfile(html: string): PFSNProfile {
  const overview = section(html, "draft-overview");
  if (!overview) throw new Error("No scouting report section on the page (the layout may have changed).");
  const name = text(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "");

  // Label / value pairs: <p>Projected</p><p>Round 1</p>
  const facts = new Map<string, string>();
  const head = overview.split('id="draft-report"')[0];
  for (const m of head.matchAll(/<p[^>]*>([^<]*)<\/p>\s*<p[^>]*>([^<]*)<\/p>/g)) {
    const label = text(m[1]).toLowerCase();
    if (label && !facts.has(label)) facts.set(label, text(m[2]));
  }
  if (!facts.has("projected") && !facts.has("height")) {
    throw new Error("Couldn't read the profile's measurables (the layout may have changed).");
  }
  const score = facts.get("prospect score") ?? "";

  const compMatch = overview.match(/NFL Comparison:\s*<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/);
  const comp = compMatch ? text(compMatch[1]) : "";

  let report = "";
  const at = overview.indexOf('id="draft-report"');
  if (at >= 0) {
    const stop = overview.indexOf("<button", at);
    report = [...overview.slice(at, stop < 0 ? undefined : stop).matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
      .map((m) => text(m[1])).filter(Boolean).join("\n\n");
  }

  const traits: PFSNTraitGroup[] = [];
  const traitHtml = section(html, "draft-traits");
  const heads = [...traitHtml.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)];
  heads.forEach((h, i) => {
    const groupName = text(h[1]);
    if (!groupName || /scoring scale/i.test(groupName)) return;
    const block = traitHtml.slice(h.index! + h[0].length, heads[i + 1]?.index ?? traitHtml.length);
    const spans = [...block.matchAll(/<span[^>]*>([^<]+)<\/span>/g)].map((m) => text(m[1])).filter(Boolean);
    if (spans.length < 2 || !/^\d+(\.\d+)?$/.test(spans[1])) return;
    const subs: { name: string; score: string }[] = [];
    for (let j = 2; j + 1 < spans.length; j += 2) {
      if (!/^\d+(\.\d+)?$/.test(spans[j + 1])) break;
      subs.push({ name: spans[j], score: spans[j + 1] });
    }
    traits.push({ name: groupName, tier: spans[0], score: spans[1], subs });
  });

  return {
    name,
    projectedRound: roundLabel(facts.get("projected") ?? ""),
    prospectScore: /^\d+(\.\d+)?$/.test(score) ? score : null,
    comp: comp && !/^(n\/?a|tbd|-|—)$/i.test(comp) ? comp : null,
    report,
    traits,
  };
}

/** Trait grades as commentary text, one group per line. */
export function traitGradesText(p: PFSNProfile): string {
  if (!p.traits.length) return "";
  const lines = p.traits.map((g) =>
    `${g.name}: ${g.tier} ${g.score}${g.subs.length ? ` (${g.subs.map((s) => `${s.name} ${s.score}`).join("; ")})` : ""}`);
  return [...(p.prospectScore ? [`Prospect score: ${p.prospectScore}`] : []), ...lines].join("\n");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Load and parse one profile. A timeout, network error, 429 or 5xx is retried
 * twice (after 2s, then 5s, or PFN's Retry-After up to 10s); a 404 or a page
 * that doesn't parse is not.
 */
export async function fetchPFSNProfile(slug: string): Promise<PFSNProfile> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`Bad PFN player slug "${slug}".`);
  const waits = [2_000, 5_000];
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(PFSN_PLAYER_URL(slug), {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
          Accept: "text/html",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      if (attempt < waits.length) { await sleep(waits[attempt]); continue; }
      throw new Error(`Couldn't reach PFN (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (res.ok) return parsePFSNProfile(await res.text());
    if (res.status === 404) throw new Error(`PFN has no draft profile at /players/${slug}/draft (404).`);
    if ((res.status === 429 || res.status >= 500) && attempt < waits.length) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 10_000) : waits[attempt]);
      continue;
    }
    throw new Error(`PFN returned ${res.status} for the profile.`);
  }
}
