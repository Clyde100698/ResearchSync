import type { Match, StoredMatch, Thresholds, Verdict } from "@/lib/types";

export const DEFAULT_THRESHOLDS: Thresholds = {
  duplicate_threshold: 0.85,
  similar_threshold: 0.7,
  related_threshold: 0.5,
};

export function verdictFor(score: number, t: Thresholds = DEFAULT_THRESHOLDS): Verdict {
  if (score >= t.duplicate_threshold) return "Possible duplicate";
  if (score >= t.similar_threshold) return "Highly similar";
  if (score >= t.related_threshold) return "Related";
  return "Unique";
}

export const VERDICT_STYLE: Record<Verdict, { tone: string; text: string; blurb: string }> = {
  "Possible duplicate": {
    tone: "bg-red-100 text-red-700",
    text: "text-danger",
    blurb: "An existing study is almost the same as your title. Change the focus, respondents, locale, or method.",
  },
  "Highly similar": {
    tone: "bg-amber-100 text-amber-800",
    text: "text-warn-deep",
    blurb: "Close to existing studies. Show clearly what is new in your study before submitting.",
  },
  Related: {
    tone: "bg-teal-100 text-teal-800",
    text: "text-sky-deep",
    blurb: "Shares a topic with past studies, which is normal. Read their abstracts for ideas and gaps.",
  },
  Unique: {
    tone: "bg-green-100 text-green-800",
    text: "text-primary",
    blurb: "No close match in the repository. Your adviser still makes the final decision.",
  },
};

export function verdictTone(verdict: string) {
  return VERDICT_STYLE[verdict as Verdict] ?? VERDICT_STYLE.Unique;
}

export function toStored(matches: Match[]): StoredMatch[] {
  return matches.map((m) => ({
    id: m.id,
    title: m.title,
    year: m.year,
    score: round(m.score),
    semantic: round(m.semantic),
    lexical: round(m.lexical),
  }));
}

function round(n: number) {
  return Math.round(n * 10000) / 10000;
}

export const pct = (n: number) => `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`;

// ---------------------------------------------------------------------------
// Rule-based title guidance. Deterministic and explainable: it never approves
// or rejects; it only points out things the student can improve.
// ---------------------------------------------------------------------------
const STOP = new Set(
  "a an the of in on at for to and or with by from into among using use based its their this that as is are be toward towards via through between within level".split(
    " ",
  ),
);

const VAGUE_OPENERS = [
  /^a study (on|of)\b/i,
  /^the study (on|of)\b/i,
  /^an? (analysis|investigation|research) (on|of)\b/i,
  /^research (on|about)\b/i,
  /^about\b/i,
];

export interface Suggestion {
  kind: "good" | "tip" | "warn";
  text: string;
}

export function keywordsOf(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

export function titleSuggestions(title: string, matches: Match[], verdict: Verdict): Suggestion[] {
  const out: Suggestion[] = [];
  const clean = title.trim();
  const words = clean.split(/\s+/).filter(Boolean);

  if (words.length < 8)
    out.push({ kind: "warn", text: `Only ${words.length} words. Titles this short are usually too broad; add the variable, respondents, or setting.` });
  else if (words.length > 25)
    out.push({ kind: "tip", text: `${words.length} words is long. Try to keep it within 10–20 words by removing filler phrases.` });
  else out.push({ kind: "good", text: `Good length (${words.length} words).` });

  if (VAGUE_OPENERS.some((r) => r.test(clean)))
    out.push({ kind: "tip", text: 'Avoid openers like "A study on…". Start with the main subject or system instead.' });

  const hasSetting = /\b(in|at|among|for|of)\b\s+(the\s+)?([A-Z][\w-]*|selected|public|private|senior|junior|elementary|secondary|grade)/.test(
    clean,
  );
  if (!hasSetting)
    out.push({ kind: "tip", text: "Consider naming the setting or respondents (e.g., “…among Grade 11 Students of CPSU Main Campus”)." });

  const acronyms = clean.match(/\b[A-Z]{2,6}\b/g)?.filter((a) => !["AI", "IT", "ICT", "CPSU", "STEM", "HUMSS", "ABM"].includes(a)) ?? [];
  if (acronyms.length)
    out.push({ kind: "tip", text: `Spell out acronyms at least once: ${[...new Set(acronyms)].join(", ")}.` });

  if (/[.!]$/.test(clean)) out.push({ kind: "tip", text: "Titles should not end with a period or exclamation mark." });

  if (matches.length && verdict !== "Unique") {
    const mine = new Set(keywordsOf(clean));
    const shared = [...new Set(keywordsOf(matches[0].title))].filter((w) => mine.has(w));
    if (shared.length)
      out.push({
        kind: verdict === "Related" ? "tip" : "warn",
        text: `Shares the words “${shared.slice(0, 6).join(", ")}” with “${matches[0].title}”. Make the difference (focus, method, respondents, or locale) visible in your title.`,
      });
  }
  if (verdict === "Unique") out.push({ kind: "good", text: "No closely matching study found in the repository." });
  return out;
}
