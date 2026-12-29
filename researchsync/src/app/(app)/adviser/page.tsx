"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, MessageSquareText, Search, Send, UserCheck, X } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { MyGroupCard } from "@/components/Group";
import { Avatar, Empty, ErrorNote, LoadBar, Modal, PageHeader, RequestChip, Spinner, fmtDate } from "@/components/ui";
import type { Advisement, AdviserRequest, DirectoryEntry } from "@/lib/types";

export default function MyAdviserPage() {
  const { profile, supabase, people, loadPeople, deptName } = useSession();
  const [current, setCurrent] = useState<Advisement | null | undefined>(undefined);
  const [requests, setRequests] = useState<AdviserRequest[]>([]);
  const [dir, setDir] = useState<DirectoryEntry[]>([]);
  const [applyTo, setApplyTo] = useState<DirectoryEntry | null>(null);
  const [changing, setChanging] = useState(false);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [{ data: a }, { data: r }, { data: d }] = await Promise.all([
      supabase.from("advisements").select("*").eq("student_id", profile.id).eq("is_active", true).maybeSingle(),
      supabase.from("adviser_requests").select("*").eq("student_id", profile.id).order("created_at", { ascending: false }),
      supabase.rpc("adviser_directory"),
    ]);
    setCurrent((a as Advisement) ?? null);
    setRequests((r ?? []) as AdviserRequest[]);
    setDir((d ?? []) as DirectoryEntry[]);
    loadPeople([a?.adviser_id, ...(r ?? []).flatMap((x) => [x.requested_adviser_id, x.current_adviser_id, x.new_adviser_id, x.decided_by])]);
  }, [supabase, profile.id, loadPeople]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request resolves
    load();
    const ch = supabase
      .channel("my-adviser")
      .on("postgres_changes", { event: "*", schema: "public", table: "adviser_requests", filter: `student_id=eq.${profile.id}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, supabase, profile.id]);

  if (profile.role !== "student") return <p>This page is for students.</p>;
  if (current === undefined) return <Spinner />;

  const pending = requests.find((r) => r.status === "pending");
  const adviser = current ? dir.find((d) => d.id === current.adviser_id) : undefined;
  const advName = (id: string | null) => (id ? people[id]?.full_name ?? dir.find((d) => d.id === id)?.full_name ?? "…" : "—");

  async function cancel(id: string) {
    setError("");
    const { error } = await supabase.rpc("cancel_adviser_request", { p_request: id });
    if (error) setError(error.message);
    load();
  }

  const shown = dir.filter((d) => d.id !== current?.adviser_id && (!q || d.full_name.toLowerCase().includes(q.toLowerCase())));

  return (
    <>
      <PageHeader title="My Adviser" hint={`Research advisers of ${deptName(profile.department_id)}.`} />
      <ErrorNote>{error}</ErrorNote>
      <div className="mb-4"><MyGroupCard /></div>

      {current ? (
        <div className="card mb-4 flex flex-wrap items-center gap-4 p-5">
          <Avatar name={advName(current.adviser_id)} size={48} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-gray-500">Your research adviser</p>
            <p className="text-lg font-bold text-gray-900">{advName(current.adviser_id)}</p>
            <p className="text-xs text-gray-500">Since {fmtDate(current.created_at)}</p>
          </div>
          {adviser && <LoadBar count={adviser.advisee_count} max={adviser.max_advisees} accepting={adviser.advising_active} />}
          <div className="flex gap-2">
            <Link href="/messages" className="btn btn-primary btn-sm"><MessageSquareText size={14} /> Message</Link>
            {!pending && (
              <button className="btn btn-ghost btn-sm" onClick={() => setChanging(true)}><ArrowRightLeft size={14} /> Request change</button>
            )}
          </div>
        </div>
      ) : (
        !pending && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <b>You don’t have an adviser yet.</b> Choose an adviser below and send an application. The adviser will accept or decline it.
            You can submit research titles once you have an adviser.
          </div>
        )
      )}

      {pending && (
        <div className="card mb-4 border-amber-200 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="mb-1 flex items-center gap-2">
                <RequestChip status="pending" />
                <span className="text-xs text-gray-500">sent {fmtDate(pending.created_at)}</span>
              </div>
              {pending.kind === "application" ? (
                <p className="text-sm">Waiting for <b>{advName(pending.requested_adviser_id)}</b> to accept your application.</p>
              ) : (
                <p className="text-sm">
                  Your change-of-adviser request is waiting for your program coordinator
                  {pending.requested_adviser_id && <> (preferred adviser: <b>{advName(pending.requested_adviser_id)}</b>)</>}.
                </p>
              )}
              {pending.reason && <p className="mt-1 text-xs text-gray-500">Your note: “{pending.reason}”</p>}
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => cancel(pending.id)}><X size={14} /> Cancel request</button>
          </div>
        </div>
      )}

      {!current && !pending && !profile.completed_at && (
        <section className="card mb-4 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold">Available advisers</h2>
            <div className="relative w-full sm:w-64">
              <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-gray-400" />
              <input className="input pl-9" placeholder="Search adviser" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          {shown.length === 0 ? (
            <Empty icon={<UserCheck size={20} />} title="No advisers listed" text="Your college has no advisers in the system yet. Please contact your department staff." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((d) => {
                const open = d.advising_active && d.is_active && d.advisee_count < d.max_advisees;
                return (
                  <div key={d.id} className={`rounded-xl border p-4 ${open ? "border-gray-200 bg-white" : "border-gray-100 bg-gray-50 opacity-70"}`}>
                    <div className="mb-3 flex items-center gap-3">
                      <Avatar name={d.full_name} size={38} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{d.full_name}</p>
                        <p className="truncate text-xs text-gray-500">{d.role === "coordinator" ? "Program Coordinator" : d.program || "Research Adviser"}</p>
                      </div>
                    </div>
                    <LoadBar count={d.advisee_count} max={d.max_advisees} accepting={d.advising_active} />
                    <button className="btn btn-primary btn-sm mt-3 w-full" disabled={!open} onClick={() => setApplyTo(d)}>
                      {open ? "Apply as my adviser" : "Not available"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {requests.filter((r) => r.status !== "pending").length > 0 && (
        <section className="card p-5">
          <h2 className="mb-3 text-base font-bold">Request history</h2>
          <ul className="divide-y divide-gray-100">
            {requests.filter((r) => r.status !== "pending").map((r) => (
              <li key={r.id} className="py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <RequestChip status={r.status} />
                  <span className="font-semibold">
                    {r.kind === "application" ? `Application to ${advName(r.requested_adviser_id)}` : `Change of adviser from ${advName(r.current_adviser_id)}`}
                  </span>
                  <span className="text-xs text-gray-500">{fmtDate(r.created_at)}</span>
                </div>
                {r.status === "accepted" && r.new_adviser_id && r.kind === "change" && (
                  <p className="mt-1 text-xs text-gray-600">New adviser: <b>{advName(r.new_adviser_id)}</b>. Your titles were carried over.</p>
                )}
                {r.decision_note && <p className="mt-1 border-l-2 border-primary/40 pl-2 text-xs text-gray-600">“{r.decision_note}” — {advName(r.decided_by)}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {applyTo && <ApplyModal adviser={applyTo} onClose={() => setApplyTo(null)} onDone={() => { setApplyTo(null); load(); }} />}
      {changing && (
        <ChangeModal
          options={dir.filter((d) => d.id !== current?.adviser_id && d.advising_active && d.advisee_count < d.max_advisees)}
          onClose={() => setChanging(false)}
          onDone={() => { setChanging(false); load(); }}
        />
      )}
    </>
  );
}

function ApplyModal({ adviser, onClose, onDone }: { adviser: DirectoryEntry; onClose: () => void; onDone: () => void }) {
  const { supabase } = useSession();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal open onClose={onClose} title={`Apply to ${adviser.full_name}`}>
      <label className="label">Message to the adviser</label>
      <textarea
        rows={4}
        className="input"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Introduce yourself and your research interest, e.g. “I plan to study a web-based system for…”"
      />
      <p className="mt-2 text-xs text-gray-500">You can only have one pending application at a time.</p>
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const { error } = await supabase.rpc("apply_to_adviser", { p_adviser: adviser.id, p_reason: note });
            setBusy(false);
            if (error) setError(error.message);
            else onDone();
          }}
        >
          <Send size={14} /> Send application
        </button>
      </div>
    </Modal>
  );
}

function ChangeModal({ options, onClose, onDone }: { options: DirectoryEntry[]; onClose: () => void; onDone: () => void }) {
  const { supabase } = useSession();
  const [reason, setReason] = useState("");
  const [preferred, setPreferred] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal open onClose={onClose} title="Request change of adviser">
      <p className="mb-3 text-sm text-gray-600">
        Your program coordinator (or the department staff) reviews this request. If approved, all your titles, revisions and feedback carry over to the new adviser.
      </p>
      <label className="label">Reason</label>
      <textarea rows={4} className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why you want to change adviser." />
      <label className="label mt-3">Preferred new adviser (optional)</label>
      <select className="input" value={preferred} onChange={(e) => setPreferred(e.target.value)}>
        <option value="">Let the coordinator decide</option>
        {options.map((d) => (
          <option key={d.id} value={d.id}>{d.full_name} ({d.max_advisees - d.advisee_count} open)</option>
        ))}
      </select>
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className="btn btn-primary"
          disabled={busy || reason.trim().length < 10}
          onClick={async () => {
            setBusy(true);
            const { error } = await supabase.rpc("request_adviser_change", { p_reason: reason, p_preferred: preferred || null });
            setBusy(false);
            if (error) setError(error.message);
            else onDone();
          }}
        >
          Send request
        </button>
      </div>
    </Modal>
  );
}
