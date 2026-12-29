"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Inbox, X } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { GroupMembers } from "@/components/Group";
import { Avatar, Empty, LoadBar, PageHeader, RequestChip, Spinner, fmtDate, timeAgo } from "@/components/ui";
import { AnswerModal } from "@/components/RequestModals";
import type { AdviserRequest, DirectoryEntry } from "@/lib/types";

/** Applications sent to me as an adviser (advisers and coordinators who advise). */
export default function AdviserRequestsPage() {
  const { profile, supabase, people, loadPeople } = useSession();
  const [rows, setRows] = useState<AdviserRequest[] | null>(null);
  const [me, setMe] = useState<DirectoryEntry | null>(null);
  const [answer, setAnswer] = useState<{ r: AdviserRequest; accept: boolean } | null>(null);

  const load = useCallback(async () => {
    const [{ data }, { data: d }] = await Promise.all([
      supabase.from("adviser_requests").select("*").eq("kind", "application").eq("requested_adviser_id", profile.id).order("created_at", { ascending: false }),
      supabase.rpc("adviser_directory"),
    ]);
    const list = (data ?? []) as AdviserRequest[];
    setRows(list);
    setMe(((d ?? []) as DirectoryEntry[]).find((x) => x.id === profile.id) ?? null);
    loadPeople(list.map((r) => r.student_id));
  }, [supabase, profile.id, loadPeople]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request resolves
    load();
    const ch = supabase
      .channel("adviser-requests")
      .on("postgres_changes", { event: "*", schema: "public", table: "adviser_requests" }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, supabase]);

  if (!rows) return <Spinner />;
  const pending = rows.filter((r) => r.status === "pending");
  const full = !!me && me.advisee_count >= me.max_advisees;

  return (
    <>
      <PageHeader
        title="Adviser Requests"
        hint="Students who applied for you to be their research adviser."
        action={me && <div className="card px-4 py-2.5"><LoadBar count={me.advisee_count} max={me.max_advisees} accepting={me.advising_active} /></div>}
      />
      {full && pending.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          You have reached your limit of {me!.max_advisees} advisees. Ask your department staff to raise your limit before accepting more.
        </div>
      )}

      <section className="mb-5">
        <h2 className="mb-2 text-sm font-bold text-gray-700">Waiting for your answer ({pending.length})</h2>
        {pending.length === 0 ? (
          <Empty icon={<Inbox size={20} />} title="No pending applications" text="When a student applies to you, it will appear here." />
        ) : (
          <div className="grid gap-3">
            {pending.map((r) => {
              const s = people[r.student_id];
              return (
                <div key={r.id} className="card flex flex-wrap items-start gap-4 p-4">
                  <Avatar name={s?.full_name ?? "?"} size={40} tone="bg-teal-100 text-teal-700" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{s?.full_name ?? "…"} <span className="text-xs font-normal text-mute">· group of {1 + (s?.group_members?.length ?? 0)}</span></p>
                    <p className="text-xs text-gray-500">{[s?.id_number, s?.program].filter(Boolean).join(" · ")} · applied {timeAgo(r.created_at)}</p>
                    {s && <GroupMembers className="mt-1" leader={s.full_name} members={s.group_members} />}
                    {r.reason && <p className="mt-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">“{r.reason}”</p>}
                  </div>
                  <div className="flex gap-2">
                    <button className="btn btn-ghost btn-sm" onClick={() => setAnswer({ r, accept: false })}><X size={14} /> Decline</button>
                    <button className="btn btn-primary btn-sm" disabled={full} onClick={() => setAnswer({ r, accept: true })}><Check size={14} /> Accept</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {rows.some((r) => r.status !== "pending") && (
        <section className="card p-5">
          <h2 className="mb-2 text-sm font-bold text-gray-700">Answered</h2>
          <ul className="divide-y divide-gray-100">
            {rows.filter((r) => r.status !== "pending").map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <RequestChip status={r.status} />
                <span className="font-semibold">{people[r.student_id]?.full_name ?? "…"}</span>
                <span className="text-xs text-gray-500">{fmtDate(r.decided_at ?? r.created_at)}</span>
                {r.decision_note && <span className="text-xs text-gray-500">· “{r.decision_note}”</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {answer && <AnswerModal {...answer} name={people[answer.r.student_id]?.full_name ?? "student"} onClose={() => setAnswer(null)} onDone={() => { setAnswer(null); load(); window.dispatchEvent(new Event("rs:refresh-badges")); }} />}
    </>
  );
}
