"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, BookOpen, CheckCircle2, Cpu, Lightbulb, ScanSearch, Send } from "lucide-react";
import { useSession } from "./SessionProvider";
import { AbstractModal } from "./AbstractModal";
import { Gauge, ScoreBars } from "./Gauge";
import { ErrorNote } from "./ui";
import { embed, onModelProgress, toPgVector, warmUp } from "@/lib/ai/embedder";
import { titleSuggestions, toStored, verdictFor, verdictTone, type Suggestion } from "@/lib/ai/analyze";
import { useThresholds } from "@/lib/useThresholds";
import type { Match, StoredMatch, Verdict } from "@/lib/types";

export interface CheckOutcome {
  title: string;
  matches: Match[];
  stored: StoredMatch[];
  topScore: number;
  verdict: Verdict;
}

const GAUGE_COLOR: Record<Verdict, string> = {
  "Possible duplicate": "#dc2626",
  "Highly similar": "#d97706",
  Related: "#0d9488",
  Unique: "#059669",
};

export function TitleChecker({
  initialTitle = "",
  submitLabel,
  onSubmit,
  askRationale = true,
}: {
  initialTitle?: string;
  submitLabel?: string;
  onSubmit?: (outcome: CheckOutcome, rationale: string) => Promise<string | void>;
  askRationale?: boolean;
}) {
  const { supabase } = useSession();
  const thresholds = useThresholds();
  const [title, setTitle] = useState(initialTitle);
  const [rationale, setRationale] = useState("");
  const [busy, setBusy] = useState<"" | "check" | "submit">("");
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<CheckOutcome | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [model, setModel] = useState<{ pct: number | null; ready: boolean }>({ pct: null, ready: false });
  const [abstractId, setAbstractId] = useState<string | null>(null);

  useEffect(() => {
    const off = onModelProgress((pct, ready) => setModel({ pct, ready }));
    warmUp();
    return off;
  }, []);

  const stale = !!outcome && outcome.title !== title.trim();

  async function runCheck() {
    const t = title.trim().replace(/\s+/g, " ");
    if (t.split(" ").length < 3) return setError("Type a full research title (at least 3 words).");
    setError("");
    setBusy("check");
    try {
      const [vec] = await embed([t]);
      const { data, error } = await supabase.rpc("match_titles", {
        query_embedding: toPgVector(vec),
        query_text: t,
        match_count: 8,
      });
      if (error) throw error;
      const matches = ((data ?? []) as Match[]).map((m) => ({
        ...m,
        semantic: Number(m.semantic),
        lexical: Number(m.lexical),
        score: Number(m.score),
      }));
      const topScore = matches[0]?.score ?? 0;
      const verdict = verdictFor(topScore, thresholds);
      const stored = toStored(matches);
      const result = { title: t, matches, stored, topScore, verdict };
      setTitle(t);
      setOutcome(result);
      setSuggestions(titleSuggestions(t, matches, verdict));
      await supabase.rpc("record_title_check", {
        p_title: t,
        p_top_score: topScore,
        p_verdict: verdict,
        p_results: stored,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check the title. Please try again.");
    } finally {
      setBusy("");
    }
  }

  async function submit() {
    if (!outcome || !onSubmit) return;
    setBusy("submit");
    setError("");
    try {
      const err = await onSubmit(outcome, rationale.trim());
      if (err) setError(err);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  const tone = outcome ? verdictTone(outcome.verdict) : null;

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <label className="label" htmlFor="title">Proposed research title</label>
        <textarea
          id="title"
          rows={3}
          className="input resize-none text-lg font-semibold leading-snug"
          placeholder="e.g., Mobile-Based Attendance Monitoring System Using QR Code for CPSU Main Campus"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) runCheck();
          }}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <ModelStatus pct={model.pct} ready={model.ready} />
          <button onClick={runCheck} disabled={busy !== "" || !title.trim()} className="btn btn-primary px-5">
            <ScanSearch size={16} /> {busy === "check" ? "Checking…" : outcome ? "Check again" : "Check with AI"}
          </button>
        </div>
        {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      </div>

      {outcome && tone && (
        <div className={`space-y-5 transition ${stale ? "opacity-50" : ""}`}>
          {stale && (
            <p className="rounded-lg border border-gray-200 bg-primary-soft px-3 py-2 text-sm font-semibold">
              You edited the title. Press <b>Check again</b> to update the results.
            </p>
          )}
          <div className="grid gap-5 md:grid-cols-[280px_1fr]">
            <div className="card flex flex-col items-center p-5 text-center">
              <p className="label">Highest similarity</p>
              <Gauge value={outcome.topScore} color={GAUGE_COLOR[outcome.verdict]} />
              <span className={`chip mt-2 ${tone.tone}`}>{outcome.verdict}</span>
              <p className="mt-3 text-sm text-ink-soft">{tone.blurb}</p>
            </div>
            <div className="card p-5">
              <p className="label flex items-center gap-1.5"><Lightbulb size={13} /> Suggestions</p>
              <ul className="mt-2 space-y-2">
                {suggestions.map((s, i) => (
                  <li key={i} className="flex gap-2 text-sm">
                    {s.kind === "good" ? (
                      <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-primary" />
                    ) : s.kind === "warn" ? (
                      <AlertTriangle size={17} className="mt-0.5 shrink-0 text-danger" />
                    ) : (
                      <Lightbulb size={17} className="mt-0.5 shrink-0 text-warn-deep" />
                    )}
                    <span>{s.text}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-dashed border-gray-200 pt-3 text-xs text-mute">
                AI results are a guide only. Your research adviser makes the final decision on your title.
              </p>
            </div>
          </div>

          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="h-display text-lg">Closest existing studies</p>
              <span className="text-xs text-mute">{outcome.matches.length} shown</span>
            </div>
            {outcome.matches.length === 0 ? (
              <p className="text-sm text-ink-soft">The repository has no studies yet, or none resemble this title.</p>
            ) : (
              <ol className="divide-y divide-gray-100">
                {outcome.matches.map((m, i) => (
                  <li key={m.id} className="grid gap-3 py-3 sm:grid-cols-[1fr_220px] sm:items-center">
                    <div className="flex gap-3">
                      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-gray-200 bg-paper font-mono text-xs font-bold">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold leading-snug">{m.title}</p>
                        <p className="mt-0.5 text-xs text-mute">
                          {[m.authors, m.program, m.year].filter(Boolean).join(" · ") || "—"}
                        </p>
                        <button onClick={() => setAbstractId(m.id)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
                          <BookOpen size={13} /> View abstract
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-2xl font-bold ${verdictTone(verdictFor(m.score, thresholds)).text}`}>
                        {Math.round(m.score * 100)}%
                      </span>
                      <div className="flex-1"><ScoreBars semantic={m.semantic} lexical={m.lexical} /></div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {onSubmit && (
            <div className="card border-primary/30 bg-mint/40 p-5">
              {askRationale && (
                <div className="mb-3">
                  <label className="label" htmlFor="rationale">Short note to your adviser (optional)</label>
                  <textarea
                    id="rationale"
                    rows={2}
                    className="input resize-none"
                    placeholder="What problem does your study solve? How is it different from the studies above?"
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-soft">The AI result is attached so your adviser can see it.</p>
                <button onClick={submit} disabled={busy !== "" || stale} className="btn btn-primary px-5">
                  <Send size={15} /> {busy === "submit" ? "Sending…" : submitLabel ?? "Submit to my adviser"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      <AbstractModal id={abstractId} onClose={() => setAbstractId(null)} />
    </div>
  );
}

function ModelStatus({ pct, ready }: { pct: number | null; ready: boolean }) {
  return (
    <span className="flex items-center gap-1.5 text-xs font-semibold text-mute">
      <Cpu size={14} className={ready ? "text-primary" : "animate-pulse"} />
      {ready ? "AI model ready (Sentence-BERT)" : pct != null ? `Loading AI model… ${pct}%` : "Preparing AI model…"}
    </span>
  );
}
