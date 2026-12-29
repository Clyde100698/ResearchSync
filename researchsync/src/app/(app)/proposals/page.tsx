"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, FileCheck2, Plus, Search } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { Avatar, Empty, PageHeader, Spinner, StatusChip, timeAgo } from "@/components/ui";
import { verdictTone } from "@/lib/ai/analyze";
import type { Proposal, ProposalStatus } from "@/lib/types";

type Row = Proposal & { proposal_versions: { version_no: number; top_score: number; verdict: string }[] };

const TABS: { key: "all" | ProposalStatus; label: string }[] = [
  { key: "all", label: "All" },
  { key: "pending", label: "Waiting" },
  { key: "needs_revision", label: "Needs revision" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Not approved" },
];

export default function ProposalsPage() {
  const { profile, supabase, people, loadPeople } = useSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>(profile.role === "adviser" || profile.role === "coordinator" ? "pending" : "all");
  const [q, setQ] = useState("");
  const isCoord = profile.role === "coordinator";
  const [scope, setScope] = useState<"mine" | "college">("mine");

  useEffect(() => {
    supabase
      .from("proposals")
      .select("*, proposal_versions(version_no, top_score, verdict)")
      .order("updated_at", { ascending: false })
      .then(({ data }) => {
        const list = (data ?? []) as Row[];
        setRows(list);
        loadPeople(list.flatMap((r) => [r.student_id, r.adviser_id]));
      });
  }, [supabase, loadPeople]);

  const scoped = useMemo(
    () => (rows && isCoord && scope === "mine" ? rows.filter((r) => r.adviser_id === profile.id) : rows),
    [rows, isCoord, scope, profile.id],
  );

  const shown = useMemo(() => {
    if (!scoped) return [];
    const needle = q.trim().toLowerCase();
    return scoped.filter(
      (r) =>
        (tab === "all" || r.status === tab) &&
        (!needle ||
          r.current_title.toLowerCase().includes(needle) ||
          people[r.student_id]?.full_name.toLowerCase().includes(needle) ||
          people[r.student_id]?.group_members?.some((m) => m.toLowerCase().includes(needle))),
    );
  }, [scoped, tab, q, people]);

  const isStudent = profile.role === "student";
  const counts = (k: (typeof TABS)[number]["key"]) => scoped?.filter((r) => k === "all" || r.status === k).length ?? 0;

  return (
    <>
      <PageHeader
        title={isStudent ? "My Titles" : profile.role === "adviser" || isCoord ? "Title Reviews" : "All Proposals"}
        hint={
          isStudent
            ? "Titles you submitted to your adviser, with every revision."
            : profile.role === "adviser" || (isCoord && scope === "mine")
              ? "Titles your advisee groups submitted. Review them and leave feedback."
              : isCoord
                ? "Every title of the groups in your programs (view only unless you are the adviser)."
              : "Every title submitted across the campus."
        }
        action={
          isStudent && (
            <Link href="/check" className="btn btn-primary"><Plus size={16} /> New title</Link>
          )
        }
      />

      {isCoord && (
        <div className="mb-3 inline-flex rounded-lg border border-gray-200 bg-card p-1">
          {(["mine", "college"] as const).map((s) => (
            <button key={s} onClick={() => setScope(s)} className={`btn btn-sm ${scope === s ? "btn-primary" : "border-0 bg-transparent"}`}>
              {s === "mine" ? "My advisees" : "My programs"}
            </button>
          ))}
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`btn btn-sm ${tab === t.key ? "btn-primary" : "btn-ghost"}`}
          >
            {t.label} <span className="font-mono opacity-70">{counts(t.key)}</span>
          </button>
        ))}
        {!isStudent && (
          <div className="relative ml-auto w-full sm:w-64">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-mute" />
            <input className="input pl-9" placeholder="Search title or student" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        )}
      </div>

      {!rows ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <Empty
          icon={<FileCheck2 size={20} />}
          title="Nothing here yet"
          text={isStudent ? "Check a title with the AI, then submit it to your adviser." : "No titles match this filter."}
          action={isStudent && <Link href="/check" className="btn btn-primary">Check a title</Link>}
        />
      ) : (
        <div className="card divide-y divide-gray-100 overflow-hidden">
          {shown.map((r) => {
            const latest = [...r.proposal_versions].sort((a, b) => b.version_no - a.version_no)[0];
            const student = people[r.student_id];
            return (
              <Link key={r.id} href={`/proposals/${r.id}`} className="group flex items-center gap-4 px-4 py-3.5 hover:bg-primary-soft">
                {!isStudent && <Avatar name={student?.full_name ?? "?"} size={36} tone="bg-sky" />}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold leading-snug group-hover:underline">{r.current_title}</p>
                  <p className="mt-0.5 text-xs text-mute">
                    {!isStudent && <>{student?.full_name ?? "…"} · </>}
                    {isStudent && <>Adviser: {people[r.adviser_id]?.full_name ?? "…"} · </>}
                    Version {r.version_count} · updated {timeAgo(r.updated_at)}
                  </p>
                </div>
                {latest && (
                  <span className={`hidden text-right sm:block`}>
                    <span className={`block text-lg font-bold leading-none ${verdictTone(latest.verdict).text}`}>
                      {Math.round(Number(latest.top_score) * 100)}%
                    </span>
                    <span className="text-[10px] font-bold uppercase text-mute">AI similarity</span>
                  </span>
                )}
                <StatusChip status={r.status} />
                <ArrowRight size={16} className="text-mute group-hover:text-ink" />
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
