"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, BookOpen, GraduationCap, MessageSquareText, PencilLine, ScanSearch, Undo2 } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { AbstractModal } from "@/components/AbstractModal";
import { TitleChecker } from "@/components/TitleChecker";
import { ActivityList } from "@/components/ActivityList";
import { Avatar, ErrorNote, Modal, Spinner, StatusChip, fmtDate, statusLabel } from "@/components/ui";
import { verdictTone } from "@/lib/ai/analyze";
import { embed, toPgVector } from "@/lib/ai/embedder";
import type { ActivityEntry, Proposal, ProposalStatus, ProposalVersion, Review } from "@/lib/types";

export default function ProposalDetail() {
  const { id } = useParams<{ id: string }>();
  const { profile, supabase, people, loadPeople } = useSession();
  const [p, setP] = useState<Proposal | null>(null);
  const [versions, setVersions] = useState<ProposalVersion[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [log, setLog] = useState<ActivityEntry[]>([]);
  const [missing, setMissing] = useState(false);
  const [revising, setRevising] = useState(false);
  const [abstractId, setAbstractId] = useState<string | null>(null);
  const [doneAt, setDoneAt] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);

  const load = useCallback(async () => {
    const [{ data: prop }, { data: vers }, { data: revs }, { data: acts }] = await Promise.all([
      supabase.from("proposals").select("*").eq("id", id).maybeSingle(),
      supabase.from("proposal_versions").select("*").eq("proposal_id", id).order("version_no", { ascending: false }),
      supabase.from("reviews").select("*").eq("proposal_id", id).order("created_at", { ascending: false }),
      supabase.from("activity_log").select("*").eq("entity_id", id).order("created_at", { ascending: false }).limit(50),
    ]);
    if (!prop) return setMissing(true);
    const { data: grp } = await supabase.from("profiles").select("completed_at").eq("id", prop.student_id).maybeSingle();
    setDoneAt(grp?.completed_at ?? null);
    setP(prop as Proposal);
    setVersions((vers ?? []) as ProposalVersion[]);
    setReviews((revs ?? []) as Review[]);
    setLog((acts ?? []) as ActivityEntry[]);
    loadPeople([prop.student_id, prop.adviser_id, ...(acts ?? []).map((a) => a.actor_id)]);
  }, [id, supabase, loadPeople]);

  useEffect(() => {
    // fetch on mount / filter change; state is set after the request resolves
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const ch = supabase
      .channel(`proposal-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "proposals", filter: `id=eq.${id}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, load, supabase]);

  if (missing)
    return (
      <div className="card p-6">
        <p className="h-display text-xl">Title not found</p>
        <p className="mt-1 text-sm text-ink-soft">It may have been removed or you don’t have access.</p>
        <Link href="/proposals" className="btn btn-ghost mt-4"><ArrowLeft size={15} /> Back</Link>
      </div>
    );
  if (!p) return <Spinner />;

  const isOwner = profile.id === p.student_id;
  const isAdviser = profile.id === p.adviser_id;
  const open = p.status === "pending" || p.status === "needs_revision";
  const student = people[p.student_id];
  const adviser = people[p.adviser_id];
  // the adviser finishes the group; staff / program coordinator can too (the database checks the details)
  const canComplete = p.status === "approved" && !doneAt && (isAdviser || profile.role === "staff" || profile.role === "coordinator");

  return (
    <>
      <Link href="/proposals" className="mb-4 inline-flex items-center gap-1 text-sm font-bold text-ink-soft hover:text-ink">
        <ArrowLeft size={15} /> All titles
      </Link>

      <div className="card mb-5 overflow-hidden">
        <div className="border-b border-gray-200 bg-primary-soft p-5">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusChip status={p.status} />
            <span className="chip border border-gray-200 bg-white text-gray-600">Version {p.version_count}</span>
          </div>
          <h1 className="h-display text-xl leading-snug sm:text-2xl">{p.current_title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
          <Person
            label="Research group"
            name={student?.full_name}
            sub={[student?.program, student?.group_members?.length ? `Members: ${student.group_members.join(", ")}` : "Project Manager"].filter(Boolean).join(" · ")}
            tone="bg-sky"
          />
          <Person label="Adviser" name={adviser?.full_name} sub={adviser?.email} tone="bg-primary-100" />
          <div className="ml-auto flex flex-wrap gap-2">
            {(isOwner || isAdviser) && (
              <Link href={`/messages?with=${isOwner ? p.adviser_id : p.student_id}`} className="btn btn-ghost btn-sm">
                <MessageSquareText size={14} /> Message {isOwner ? "adviser" : "student"}
              </Link>
            )}
            {isOwner && open && (
              <>
                <button className="btn btn-primary btn-sm" onClick={() => setRevising(true)}><PencilLine size={14} /> Revise title</button>
                <WithdrawButton id={p.id} onDone={load} />
              </>
            )}
          </div>
        </div>
      </div>

      {doneAt && (
        <div className="card mb-5 flex items-center gap-3 border-primary bg-primary-soft p-4 text-sm">
          <GraduationCap size={20} className="text-primary" />
          <span><b>Research completed</b> on {fmtDate(doneAt)}. The study is in the Research Repository and this group&apos;s account is read-only.</span>
        </div>
      )}
      {canComplete && (
        <div className="card mb-5 flex flex-wrap items-center gap-3 p-4 text-sm">
          <GraduationCap size={20} className="text-primary" />
          <span className="flex-1">When this group has finished and defended its study, mark the research as completed.</span>
          <button className="btn btn-primary btn-sm" onClick={() => setCompleting(true)}><GraduationCap size={14} /> Mark research as completed</button>
        </div>
      )}
      {completing && <CompleteModal proposal={p} groupName={student?.full_name ?? "this group"} onClose={() => setCompleting(false)} onDone={() => { setCompleting(false); load(); }} />}

      {isAdviser && open && <ReviewBox proposal={p} onDone={load} />}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <section>
          <h2 className="h-display mb-3 text-xl">Revision history</h2>
          <ol className="relative space-y-4 border-l-2 border-gray-200 pl-5">
            {versions.map((v) => {
              const vReviews = reviews.filter((r) => r.version_id === v.id);
              const tone = verdictTone(v.verdict);
              return (
                <li key={v.id} className="relative">
                  <span className="absolute top-4 -left-[30px] grid h-6 w-6 place-items-center rounded-full border border-gray-200 bg-primary-100 font-mono text-[11px] font-bold">
                    {v.version_no}
                  </span>
                  <div className="card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold uppercase text-mute">Version {v.version_no} · {fmtDate(v.created_at)}</p>
                        <p className="mt-1 text-lg font-bold leading-snug">{v.title}</p>
                      </div>
                      <div className="text-right">
                        <span className={`text-2xl font-bold ${tone.text}`}>{Math.round(Number(v.top_score) * 100)}%</span>
                        <div><span className={`chip ${tone.tone}`}>{v.verdict || "—"}</span></div>
                      </div>
                    </div>
                    {v.rationale && (
                      <p className="mt-3 rounded-lg bg-paper px-3 py-2 text-sm"><b>Student note:</b> {v.rationale}</p>
                    )}
                    {v.check_result?.length > 0 && (
                      <details className="mt-3 group">
                        <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-primary">
                          <ScanSearch size={13} /> AI found {v.check_result.length} similar studies
                        </summary>
                        <ul className="mt-2 space-y-1.5">
                          {v.check_result.slice(0, 5).map((m) => (
                            <li key={m.id} className="flex items-center gap-2 text-sm">
                              <span className={`w-11 shrink-0 font-mono font-bold ${verdictTone(v.verdict).text}`}>{Math.round(m.score * 100)}%</span>
                              <span className="min-w-0 flex-1 truncate">{m.title}{m.year ? ` (${m.year})` : ""}</span>
                              <button onClick={() => setAbstractId(m.id)} className="shrink-0 text-xs font-bold text-primary hover:underline">
                                <BookOpen size={13} className="inline" /> Abstract
                              </button>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {vReviews.map((r) => (
                      <div key={r.id} className={`mt-3 rounded-lg border p-3 ${r.decision === "approved" ? "border-primary/30 bg-mint/50" : r.decision === "rejected" ? "border-red-200 bg-danger-soft" : "border-amber-300 bg-primary-soft"}`}>
                        <div className="mb-1 flex items-center gap-2">
                          <Avatar name={people[r.adviser_id]?.full_name ?? "A"} size={22} />
                          <span className="text-sm font-bold">{people[r.adviser_id]?.full_name ?? "Adviser"}</span>
                          <span className="text-xs text-mute">marked as <b>{statusLabel(r.decision as ProposalStatus)}</b> · {fmtDate(r.created_at)}</span>
                        </div>
                        {r.comment && <p className="whitespace-pre-line text-sm">{r.comment}</p>}
                      </div>
                    ))}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
        <aside>
          <h2 className="h-display mb-3 text-xl">Activity</h2>
          <div className="card p-4">
            <ActivityList entries={log} compact />
          </div>
        </aside>
      </div>

      <Modal open={revising} onClose={() => setRevising(false)} title="Revise your title" wide>
        <p className="mb-4 text-sm text-ink-soft">Write your improved title, check it with the AI, then save it as a new version. Your adviser will be notified.</p>
        <TitleChecker
          initialTitle={p.current_title}
          submitLabel={`Save as version ${p.version_count + 1}`}
          onSubmit={async (o, rationale) => {
            const { error } = await supabase.rpc("revise_proposal", {
              p_proposal: p.id,
              p_title: o.title,
              p_rationale: rationale,
              p_top_score: o.topScore,
              p_verdict: o.verdict,
              p_check: o.stored,
            });
            if (error) return error.message;
            setRevising(false);
            load();
          }}
        />
      </Modal>
      <AbstractModal id={abstractId} onClose={() => setAbstractId(null)} />
    </>
  );
}

function Person({ label, name, sub, tone }: { label: string; name?: string; sub?: string | null; tone: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <Avatar name={name ?? "?"} tone={tone} size={36} />
      <div className="leading-tight">
        <p className="text-[10px] font-bold uppercase tracking-wide text-mute">{label}</p>
        <p className="text-sm font-bold">{name ?? "…"}</p>
        {sub && <p className="text-xs text-mute">{sub}</p>}
      </div>
    </div>
  );
}

function WithdrawButton({ id, onDone }: { id: string; onDone: () => void }) {
  const { supabase } = useSession();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)}><Undo2 size={14} /> Withdraw</button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Withdraw this title?">
        <p className="text-sm text-ink-soft">Your adviser will no longer review it. The history stays in the activity log.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
          <button
            className="btn btn-danger"
            onClick={async () => {
              await supabase.rpc("withdraw_proposal", { p_proposal: id });
              setConfirm(false);
              onDone();
            }}
          >
            Withdraw
          </button>
        </div>
      </Modal>
    </>
  );
}

const DECISIONS: { key: ProposalStatus; label: string; cls: string; hint: string }[] = [
  { key: "approved", label: "Approve", cls: "bg-mint", hint: "The title is ready." },
  { key: "needs_revision", label: "Needs revision", cls: "bg-warn", hint: "Student should improve it." },
  { key: "rejected", label: "Not approved", cls: "bg-red-100 text-red-700", hint: "Student should propose a new title." },
];

function ReviewBox({ proposal, onDone }: { proposal: Proposal; onDone: () => void }) {
  const { supabase } = useSession();
  const [decision, setDecision] = useState<ProposalStatus>("needs_revision");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    setBusy(true);
    setError("");
    const { error } = await supabase.rpc("review_proposal", { p_proposal: proposal.id, p_decision: decision, p_comment: comment.trim() });
    setBusy(false);
    if (error) return setError(error.message);
    setComment("");
    window.dispatchEvent(new Event("rs:refresh-badges"));
    onDone();
  }

  return (
    <div className="card mb-5 border-primary/30 p-5">
      <p className="h-display text-lg">Your review</p>
      <p className="mb-3 text-sm text-ink-soft">Read the AI result below, then choose a decision and write feedback for the student.</p>
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        {DECISIONS.map((d) => (
          <button
            key={d.key}
            onClick={() => setDecision(d.key)}
            className={`rounded-lg border border-gray-200 p-3 text-left transition ${decision === d.key ? `${d.cls} shadow-sm` : "bg-card opacity-70 hover:opacity-100"}`}
          >
            <p className="font-bold">{d.label}</p>
            <p className="text-xs opacity-80">{d.hint}</p>
          </button>
        ))}
      </div>
      <textarea
        rows={3}
        className="input resize-y"
        placeholder={decision === "approved" ? "Optional message to the student" : "Explain what the student should change…"}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex-1"><ErrorNote>{error}</ErrorNote></div>
        <button className="btn btn-primary" disabled={busy} onClick={send}>{busy ? "Saving…" : "Send review"}</button>
      </div>
    </div>
  );
}

function CompleteModal({ proposal, groupName, onClose, onDone }: { proposal: Proposal; groupName: string; onClose: () => void; onDone: () => void }) {
  const { supabase } = useSession();
  const [abstract, setAbstract] = useState("");
  const [keywords, setKeywords] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      const [vec] = await embed([proposal.current_title]);
      const { error } = await supabase.rpc("complete_group", {
        p_student: proposal.student_id,
        p_proposal: proposal.id,
        p_abstract: abstract.trim(),
        p_keywords: keywords.split(/[,;]/).map((k) => k.trim()).filter(Boolean),
        p_embedding: toPgVector(vec),
      });
      if (error) throw error;
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not complete the group");
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Mark research as completed" wide>
      <p className="mb-3 text-sm text-ink-soft">
        <b>{groupName}</b> · &ldquo;{proposal.current_title}&rdquo;
      </p>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-ink-soft">
        <li>The title and final abstract are added to the <b>Research Repository</b>, so future groups are checked against this study.</li>
        <li>The adviser&apos;s slot is freed and the conversation becomes read-only.</li>
        <li>The group&apos;s account becomes read-only. Their history stays visible.</li>
      </ul>
      <label className="label">Final abstract</label>
      <textarea rows={7} className="input" value={abstract} onChange={(e) => setAbstract(e.target.value)} placeholder="Paste the abstract of the final manuscript" />
      <p className="mt-1 text-xs text-mute">{abstract.trim().length} characters (at least 50)</p>
      <label className="label mt-3">Keywords (optional, separated by commas)</label>
      <input className="input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="e.g. web-based, monitoring, QR code" />
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || abstract.trim().length < 50} onClick={save}>
          {busy ? "Saving…" : "Mark as completed"}
        </button>
      </div>
    </Modal>
  );
}
