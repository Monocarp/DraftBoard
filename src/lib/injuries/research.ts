import "server-only";
import Anthropic from "@anthropic-ai/sdk";

// Researches one prospect's injury history on the web with Claude (web search
// and web fetch run on Anthropic's side), and returns it in the site's
// injury_history shape with a source for every row. Used by Admin › Injuries.
// The same instructions are in .claude/agents/injury-history.md for spot checks
// from Claude Code.

/** "Lite": the cheapest current Claude model. About 10¢ a player, mostly web searches. */
export const INJURY_MODEL = "claude-haiku-5-5";
const MAX_SEARCHES = 8;
const MAX_FETCHES = 4;
const MAX_REQUESTS = 5; // the first request plus resumes after pause_turn
// Thinking, the search-filtering code the model writes and the final answer all
// count here: a test run used 17,842, and 8,000 ran out. The client below sets
// its own timeout, which lets this SDK send more than about 21,000 without
// streaming (Vercel ends the request at 300 seconds anyway).
const MAX_TOKENS = 32000;
// Haiku 5.5 list prices: $0.10 / $0.50 per million tokens (prompts up to 100K),
// web search $10 per 1,000. An estimate for the page, not a bill.
const RATE_IN = 0.1, RATE_OUT = 0.5, RATE_SEARCH = 0.01;

export interface InjuryRow {
  detail: string;
  recovery_time: string | null;
  year: string | null;
}

export interface ResearchedInjury extends InjuryRow {
  /** Games missed by opponent, or what he missed ("spring practice"). */
  missed: string;
  sources: string[];
  confidence: "High" | "Medium" | "Low";
}

export interface SiteCheck {
  detail: string;
  year: string;
  verdict: "confirmed" | "corrected" | "not found" | "not an injury";
  note: string;
}

export interface InjuryResearch {
  injuries: ResearchedInjury[];
  siteCheck: SiteCheck[];
  leftOut: string[];
  searches: number;
  costUsd: number;
}

export interface ResearchPlayer {
  name: string;
  position: string | null;
  college: string | null;
  classYear: string | null;
  draftYear: number;
}

const SYSTEM = `You research the injury history of one college football draft prospect for a draft board website. Use web search (and web fetch when a search summary doesn't settle a fact). When you're done, call save_injury_history exactly once. Don't write a reply in text.

Use the school and position to make sure every report is about this player and not someone with the same name.

WHAT TO LOOK FOR
Injuries from his college career, plus high-school injuries only if they were serious (a torn ligament, a broken bone, surgery). Include:
- injuries that cost him games, including bowl and playoff games;
- season-ending injuries and surgeries;
- injuries that cost him preseason camp, spring practice or offseason time;
- in-game exits that were reported as an injury, even if he missed no games.
Leave out speculation, "banged up" remarks with no injury named, and illness.
Leave out games he missed for other reasons (suspensions, discipline, personal reasons, opt-outs, redshirting); list them in left_out so nobody mistakes them for injuries. Use "Undisclosed" only when a source says he was out injured without naming the injury, never for an absence nobody explained.

HOW TO SEARCH
Keep it short: about 6 searches, and fetch a page only when a search summary doesn't settle a fact.
1. Search "<name> <school> injury" and "<name> injury <season>" for each college season. Try earlier schools too.
2. Good sources: team availability and injury reports (the SEC, Big Ten and ACC publish them), beat writers (On3, 247Sports, Rivals, The Athletic, school newspapers), ESPN, the AP, team sites.
3. Count games missed from the schedule and game logs, not from projections ("out 3-4 weeks" is a projection). Count the games he didn't play in from the injury until his return.
4. Name the side (Left/Right) only if a source says it.
5. Name every game he missed by opponent. If you can't, say so and lower the confidence.
6. Take the season from the article's date and the game, not from its wording ("last year"). Games and fall camp from August through the January bowls and playoff belong to the season that started that August. Spring practice and the summer offseason take that calendar year.

FORMAT: MATCH THE SITE EXACTLY
- detail: side, body part and injury, in Title Case, as specifically as the sources allow: "Right High Ankle Sprain", "Right Quad Strain", "Torn ACL", "Collarbone Fracture", "Concussion", "Shoulder Surgery". Only the body part if that's all that's known: "Back", "Foot", "Hamstring". "Undisclosed" as above.
- recovery_time, one of: "1 Game" or "N Games" (games missed); "Season Ending"; "Left Game" (left and didn't come back, missed no later games); "Returned to Game"; "Played Through"; "Pre-Season", "Spring Training" or "Offseason" (missed only practice or camp time); "Unclear" (missed time, but the sources don't say how much).
- year: the season, as "2025", or "High School".
One row per injury. If the same injury flared up in a later season and cost more time, give that season its own row. Order the rows oldest first.

YOUR injuries LIST IS WHAT THE SITE WILL SHOW
- If you're given the injuries the site already lists, check each one in site_check: "confirmed", "corrected" (say what changed and why), "not found" (no source either way) or "not an injury" (for example a suspension).
- Put in injuries: the site's rows you confirmed or couldn't check, the corrected versions of rows you corrected, and the injuries you found. Leave out rows that weren't injuries.
- Leave out a new find you'd rate Low confidence; mention it in left_out instead.
- An empty list is the right answer when you find no injuries. Never invent one.
- Every injury needs at least one source URL you actually saw.`;

const SAVE_TOOL = {
  name: "save_injury_history",
  description: "Save the player's researched injury history for the site. Call exactly once, when the research is done.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["injuries", "site_check", "left_out"],
    properties: {
      injuries: {
        type: "array",
        description: "The rows the site will show, oldest first.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["detail", "recovery_time", "year", "missed", "sources", "confidence"],
          properties: {
            detail: { type: "string" },
            recovery_time: { type: "string" },
            year: { type: "string" },
            missed: { type: "string", description: "Games missed by opponent, or what he missed (\"spring practice\"); empty if nothing." },
            sources: { type: "array", items: { type: "string" } },
            confidence: { type: "string", enum: ["High", "Medium", "Low"] },
          },
        },
      },
      site_check: {
        type: "array",
        description: "One entry per injury the site already lists; empty if it lists none.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["detail", "year", "verdict", "note"],
          properties: {
            detail: { type: "string" },
            year: { type: "string" },
            verdict: { type: "string", enum: ["confirmed", "corrected", "not found", "not an injury"] },
            note: { type: "string" },
          },
        },
      },
      left_out: { type: "array", description: "Reports seen but not used, each with the reason.", items: { type: "string" } },
    },
  },
};

const clip = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function cleanYear(v: unknown): string | null {
  const s = clip(v, 20);
  if (!s) return null;
  if (/high\s*school/i.test(s)) return "High School";
  const y = s.match(/\b(19|20)\d{2}\b/);
  return y ? y[0] : s;
}

function cleanUrl(v: unknown): string | null {
  const s = clip(v, 500);
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Validate the tool input; anything malformed is dropped rather than saved. */
function parseFindings(input: unknown): Omit<InjuryResearch, "searches" | "costUsd"> {
  const o = (input ?? {}) as Record<string, unknown>;
  const conf = (c: unknown): ResearchedInjury["confidence"] => (c === "High" || c === "Low" ? c : "Medium");
  const injuries = (Array.isArray(o.injuries) ? o.injuries : [])
    .map((r: Record<string, unknown>) => ({
      detail: clip(r?.detail, 120),
      recovery_time: clip(r?.recovery_time, 40) || null,
      year: cleanYear(r?.year),
      missed: clip(r?.missed, 300),
      sources: (Array.isArray(r?.sources) ? r.sources : []).map(cleanUrl).filter((u): u is string => !!u).slice(0, 5),
      confidence: conf(r?.confidence),
    }))
    .filter((r) => r.detail)
    .slice(0, 25);
  const verdicts = new Set(["confirmed", "corrected", "not found", "not an injury"]);
  const siteCheck = (Array.isArray(o.site_check) ? o.site_check : [])
    .map((r: Record<string, unknown>) => ({
      detail: clip(r?.detail, 120),
      year: clip(r?.year, 20),
      verdict: (verdicts.has(String(r?.verdict)) ? r.verdict : "not found") as SiteCheck["verdict"],
      note: clip(r?.note, 400),
    }))
    .slice(0, 25);
  const leftOut = (Array.isArray(o.left_out) ? o.left_out : []).map((s) => clip(s, 300)).filter(Boolean).slice(0, 10);
  return { injuries, siteCheck, leftOut };
}

/** Pull the JSON out of a text reply, in case the model answered in text instead of calling the tool. */
function findingsFromText(text: string): unknown | null {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/) ?? text.match(/(\{[\s\S]*\})/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    return Array.isArray(v) ? { injuries: v, site_check: [], left_out: [] } : v;
  } catch {
    return null;
  }
}

type Block = { type: string; name?: string; input?: unknown; text?: string };
type Usage = {
  input_tokens?: number; output_tokens?: number;
  cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number } | null;
};
type Reply = { content: Block[]; stop_reason: string | null; usage?: Usage; container?: { id?: string } | null };

export async function researchInjuries(
  player: ResearchPlayer,
  current: InjuryRow[],
  log?: (line: string) => void,
): Promise<InjuryResearch> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY isn't set on the server.");
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 5 * 60 * 1000 });

  const who = [
    `Player: ${player.name}`,
    `Position: ${player.position ?? "unknown"}`,
    `School: ${player.college ?? "unknown"}`,
    `Class: ${player.classYear ?? "unknown"}, ${player.draftYear} NFL Draft prospect`,
    `Today: ${new Date().toISOString().slice(0, 10)}`,
    current.length
      ? `The site already lists:\n${JSON.stringify(current)}`
      : "The site lists no injuries for him yet.",
  ].join("\n");

  // The SDK this project pins predates these request fields and block types,
  // so the request and reply are typed here rather than by the SDK.
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: who }];
  let container: string | undefined;
  let searches = 0, tokensIn = 0, tokensOut = 0;
  let findings: unknown = null;
  let nudged = false;

  for (let i = 0; i < MAX_REQUESTS && findings == null; i++) {
    const body = {
      model: INJURY_MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM,
      tools: [
        { type: "web_search_20260318", name: "web_search", max_uses: MAX_SEARCHES },
        { type: "web_fetch_20260318", name: "web_fetch", max_uses: MAX_FETCHES },
        SAVE_TOOL,
      ],
      messages,
      ...(container ? { container } : {}),
    };
    const reply = (await anthropic.messages.create(
      body as unknown as Parameters<typeof anthropic.messages.create>[0],
    )) as unknown as Reply;

    const u = reply.usage ?? {};
    tokensIn += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1;
    tokensOut += u.output_tokens ?? 0;
    searches += u.server_tool_use?.web_search_requests ?? 0;
    if (reply.container?.id) container = reply.container.id;
    log?.(`request ${i + 1}: ${reply.stop_reason}, in ${u.input_tokens ?? 0}, out ${u.output_tokens ?? 0}, searches ${u.server_tool_use?.web_search_requests ?? 0}, blocks ${reply.content.map((b) => b.type).join(",")}`);

    const call = reply.content.find((b) => b.type === "tool_use" && b.name === SAVE_TOOL.name);
    if (call) {
      findings = call.input ?? {};
      break;
    }
    if (reply.stop_reason === "pause_turn") {
      // The server-side search loop paused: send the reply back unchanged and it resumes.
      messages.push({ role: "assistant", content: reply.content });
      continue;
    }
    if (reply.stop_reason === "refusal") throw new Error("The model declined this request.");
    if (reply.stop_reason === "max_tokens") throw new Error("The model ran out of room before finishing.");

    const text = reply.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
    findings = findingsFromText(text);
    if (findings == null && !nudged) {
      nudged = true;
      messages.push({ role: "assistant", content: reply.content });
      messages.push({ role: "user", content: "Call save_injury_history with your findings now." });
    } else if (findings == null) {
      throw new Error("The model didn't return its findings.");
    }
  }
  if (findings == null) throw new Error("The research didn't finish.");

  return {
    ...parseFindings(findings),
    searches,
    costUsd: (tokensIn * RATE_IN + tokensOut * RATE_OUT) / 1_000_000 + searches * RATE_SEARCH,
  };
}
