"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, MessageSquareText, ScanSearch, UserX } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { ActivityList } from "@/components/ActivityList";
import { Avatar, Spinner, StatusChip, timeAgo } from "@/components/ui";
import { useMyPrograms } from "@/lib/useMyPrograms";
import { useMyGroups } from "@/lib/useMyGroups";
import type { ActivityEntry, Advisement, Profile, Proposal, Review } from "@/lib/types";

export default function Dashboard() {
  const { profile } = useSession();
  const first = (profile.full_name || "there").split(" ")[0];
  return (
    <>
      <div className="mb-6">
        <p className="text-sm font-bold uppercase tracking-wider text-mute">
          {new Date().toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Hello, {first}.</h1>
      </div>
      {profile.role === "student" ? (
        <StudentHome />
      ) : profile.role === "adviser" ? (
        <AdviserHome />
      ) : profile.role === "staff" ? (
        <div className="space-y-6">
          <CoordinatorHome />
          <section className="card p-5">
            <h2 className="h-display mb-3 text-lg">Recent activity in your college</h2>
            <StaffActivity />
          </section>
        </div>
      ) : profile.role === "coordinator" ? (
        <div className="space-y-6">
          <CoordinatorHome />
          <AdviserHome />
        </div>
      ) : (
        <OfficeHome />
      )}
    </>
  );
}

function useRecentActivity(limit = 8) {
  const { supabase } = useSession();
  const [log, setLog] = useState<ActivityEntry[] | null>(null);
  useEffect(() => {
    supabase
      .from("activity_log")
      .select("*")
      .neq("action", "abstract_viewed")
      .order("created_at", { ascending: false })
      .limit(limit)
      .then(({ data }) => setLog((data ?? []) as ActivityEntry[]));
  }, [supabase, limit]);
  return log;
}

function Stat({ label, value, tone = "bg-card", href }: { label: string; value: number | string; tone?: string; href?: string }) {
  const inner = (
    <div className={`card h-full p-4 ${tone} ${href ? "transition hover:-translate-y-0.5" : ""}`}>
      <p className="text-2xl font-bold leading-none">{value}</p>
      <p className="mt-1.5 text-xs font-bold uppercase tracking-wide opacity-75">{label}</p>
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

function RecentPanel() {
  const log = useRecentActivity();
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="h-display text-lg">Recent activity</h2>
        <Link href="/activity" className="text-xs font-bold text-primary hover:underline">See all</Link>
      </div>
      {log ? <ActivityList entries={log} compact /> : <Spinner />}
    </section>
  );
}

// ------------------------------------------------------------------ student
function StudentHome() {
  const { profile, supabase, people, loadPeople } = useSession();
  const [adv, setAdv] = useState<Advisement | null | undefined>(undefined);
  const [latest, setLatest] = useState<Proposal | null | undefined>(undefined);
  const [review, setReview] = useState<Review | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data: a }, { data: p }] = await Promise.all([
        supabase.from("advisements").select("*").eq("student_id", profile.id).eq("is_active", true).maybeSingle(),
        supabase.from("proposals").select("*").eq("student_id", profile.id).order("updated_at", { ascending: false }).limit(1),
      ]);
      setAdv((a as Advisement) ?? null);
      const prop = (p?.[0] as Proposal) ?? null;
      setLatest(prop);
      if (a) loadPeople([a.adviser_id]);
      if (prop) {
        const { data: r } = await supabase.from("reviews").select("*").eq("proposal_id", prop.id).order("created_at", { ascending: false }).limit(1);
        setReview((r?.[0] as Review) ?? null);
      }
    })();
  }, [supabase, profile.id, loadPeople]);

  const adviser = adv ? people[adv.adviser_id] : null;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <Link href="/check" className="card group flex items-center gap-5 overflow-hidden bg-primary-100 p-5">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-gray-200 bg-card"><ScanSearch size={26} /></span>
          <div className="flex-1">
            <p className="h-display text-2xl leading-tight">Check a research title</p>
            <p className="text-sm">See if your idea already exists before you submit it.</p>
          </div>
          <ArrowRight className="transition group-hover:translate-x-1" />
        </Link>

        <section className="card p-5">
          <h2 className="h-display mb-3 text-lg">Your latest title</h2>
          {latest === undefined ? (
            <Spinner />
          ) : !latest ? (
            <p className="text-sm text-ink-soft">You have not submitted a title yet.</p>
          ) : (
            <Link href={`/proposals/${latest.id}`} className="block rounded-lg border border-gray-200 bg-paper p-4 hover:bg-primary-soft">
              <div className="mb-2 flex items-center gap-2"><StatusChip status={latest.status} /><span className="text-xs text-mute">Version {latest.version_count} · {timeAgo(latest.updated_at)}</span></div>
              <p className="text-xl font-bold leading-snug">{latest.current_title}</p>
              {review?.comment && (
                <p className="mt-3 border-l-4 border-primary/40 pl-3 text-sm italic">“{review.comment}” <span className="not-italic text-mute">— your adviser</span></p>
              )}
            </Link>
          )}
        </section>
      </div>

      <div className="space-y-5">
        <section className="card p-5">
          <h2 className="h-display mb-3 text-lg">Your adviser</h2>
          {adv === undefined ? (
            <Spinner />
          ) : !adv ? (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <p className="flex items-start gap-2"><UserX size={18} className="mt-0.5 shrink-0" /> You don’t have an adviser yet.</p>
              <Link href="/adviser" className="btn btn-primary btn-sm mt-2 w-full">Choose an adviser</Link>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <Avatar name={adviser?.full_name ?? "?"} size={44} />
              <div className="min-w-0 flex-1">
                <p className="font-bold">{adviser?.full_name ?? "…"}</p>
                <p className="truncate text-xs text-mute">{adviser?.email}</p>
              </div>
              <Link href="/messages" className="btn btn-primary btn-sm"><MessageSquareText size={14} /> Chat</Link>
            </div>
          )}
        </section>
        <RecentPanel />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ adviser
function AdviserHome() {
  const { profile, supabase, loadPeople, people } = useSession();
  const [props, setProps] = useState<Proposal[] | null>(null);
  const [advisees, setAdvisees] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      const [{ data: p }, { data: a }] = await Promise.all([
        supabase.from("proposals").select("*").eq("adviser_id", profile.id).order("updated_at", { ascending: false }),
        supabase.from("advisements").select("student_id").eq("adviser_id", profile.id).eq("is_active", true),
      ]);
      const ids = (a ?? []).map((x) => x.student_id);
      setAdvisees(ids);
      setProps((p ?? []) as Proposal[]);
      loadPeople([...ids, ...(p ?? []).map((x) => x.student_id)]);
    })();
  }, [supabase, profile.id, loadPeople]);

  if (!props) return <Spinner />;
  const waiting = props.filter((p) => p.status === "pending");
  const count = (s: Proposal["status"]) => props.filter((p) => p.status === s).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Advisees" value={advisees.length} />
        <Stat label="Waiting for you" value={waiting.length} tone="bg-primary-100" href="/proposals" />
        <Stat label="Needs revision" value={count("needs_revision")} tone="bg-primary-soft" />
        <Stat label="Approved" value={count("approved")} tone="bg-mint" />
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className="card p-5">
          <h2 className="h-display mb-3 text-lg">Titles waiting for your review</h2>
          {waiting.length === 0 ? (
            <p className="text-sm text-ink-soft">All caught up. 🎉</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {waiting.map((p) => (
                <li key={p.id}>
                  <Link href={`/proposals/${p.id}`} className="flex items-center gap-3 py-3 hover:bg-primary-soft">
                    <Avatar name={people[p.student_id]?.full_name ?? "?"} size={32} tone="bg-sky" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold leading-snug">{p.current_title}</p>
                      <p className="text-xs text-mute">{people[p.student_id]?.full_name} · v{p.version_count} · {timeAgo(p.updated_at)}</p>
                    </div>
                    <span className="btn btn-primary btn-sm">Review</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {advisees.length > 0 && (
            <>
              <h3 className="mt-6 mb-2 text-xs font-bold uppercase tracking-wide text-mute">Your advisees</h3>
              <div className="flex flex-wrap gap-2">
                {advisees.map((id) => (
                  <Link key={id} href={`/messages?with=${id}`} className="flex items-center gap-2 rounded-full border border-gray-200 bg-card py-1 pr-3 pl-1 text-sm font-semibold hover:bg-primary-soft">
                    <Avatar name={people[id]?.full_name ?? "?"} size={24} tone="bg-sky" /> {people[id]?.full_name ?? "…"}
                  </Link>
                ))}
              </div>
            </>
          )}
        </section>
        <RecentPanel />
      </div>
    </div>
  );
}

// ------------------------------------------------------------ coordinator
function CoordinatorHome() {
  const { profile, supabase, deptName } = useSession();
  const myPrograms = useMyPrograms();
  const myGroups = useMyGroups();
  const [s, setS] = useState<null | {
    advisers: number; accepting: number; openSlots: number; students: number; without: number;
    changes: number; applications: number; status: Record<string, number>;
  }>(null);

  useEffect(() => {
    (async () => {
      const dept = profile.department_id;
      if (!dept || !myPrograms || (profile.role === "coordinator" && !myGroups)) return;
      let studQ = supabase.from("profiles").select("id").eq("role", "student").eq("department_id", dept).eq("is_active", true).is("completed_at", null);
      if (profile.role === "coordinator") studQ = studQ.in("id", [...(myGroups ?? [])]);
      const [{ data: dir }, { data: studs }, { data: reqs }] = await Promise.all([
        supabase.rpc("adviser_directory", { p_dept: dept }),
        studQ,
        supabase.from("adviser_requests").select("kind").eq("department_id", dept).eq("status", "pending"),
      ]);
      const ids = (studs ?? []).map((x) => x.id);
      const [{ data: advs }, { data: props }] = ids.length
        ? await Promise.all([
            supabase.from("advisements").select("student_id").in("student_id", ids).eq("is_active", true),
            supabase.from("proposals").select("status").in("student_id", ids),
          ])
        : [{ data: [] }, { data: [] }];
      const d = (dir ?? []) as { is_active: boolean; advising_active: boolean; max_advisees: number; advisee_count: number }[];
      const active = d.filter((x) => x.is_active);
      const status: Record<string, number> = {};
      (props ?? []).forEach((p: { status: string }) => (status[p.status] = (status[p.status] ?? 0) + 1));
      setS({
        advisers: active.length,
        accepting: active.filter((x) => x.advising_active).length,
        openSlots: active.filter((x) => x.advising_active).reduce((n, x) => n + Math.max(0, x.max_advisees - x.advisee_count), 0),
        students: ids.length,
        without: ids.length - new Set((advs ?? []).map((a: { student_id: string }) => a.student_id)).size,
        changes: (reqs ?? []).filter((r) => r.kind === "change").length,
        applications: (reqs ?? []).filter((r) => r.kind === "application").length,
        status,
      });
    })();
  }, [supabase, profile.department_id, profile.role, myPrograms, myGroups]);

  if (!s) return <Spinner />;
  return (
    <section>
      <h2 className="mb-2 text-sm font-bold text-gray-700">
        {deptName(profile.department_id)}
        {profile.role === "coordinator" && <span className="font-normal text-mute"> · your programs: {myPrograms?.length ? myPrograms.join(", ") : "none assigned yet"}</span>}
      </h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label="Advisers" value={s.advisers} href="/college?tab=advisers" />
        <Stat label="Open adviser slots" value={s.openSlots} tone="bg-primary-soft" href="/college?tab=advisers" />
        <Stat label="Student groups" value={s.students} href="/college?tab=students" />
        <Stat label="Without adviser" value={s.without} tone={s.without ? "bg-amber-50" : "bg-card"} href="/college?tab=students" />
        <Stat label="Change requests" value={s.changes} tone={s.changes ? "bg-amber-50" : "bg-card"} href="/college?tab=requests" />
        <Stat label="Approved titles" value={s.status.approved ?? 0} tone="bg-green-50" href={profile.role === "coordinator" ? "/proposals" : undefined} />
      </div>
    </section>
  );
}

// ------------------------------------------------------------ research office
function OfficeHome() {
  const { supabase } = useSession();
  const [s, setS] = useState<null | {
    studies: number; students: number; advisers: number; unassigned: number; checks: number;
    status: Record<string, number>; verdicts: Record<string, number>;
  }>(null);

  useEffect(() => {
    (async () => {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
      const [studies, profiles, advs, checks, props, recentChecks] = await Promise.all([
        supabase.from("research_titles").select("id", { count: "exact", head: true }),
        supabase.from("profiles").select("id,role,is_active,completed_at"),
        supabase.from("advisements").select("student_id").eq("is_active", true),
        supabase.from("title_checks").select("id", { count: "exact", head: true }).gte("created_at", monthStart),
        supabase.from("proposals").select("status"),
        supabase.from("title_checks").select("verdict").order("created_at", { ascending: false }).limit(500),
      ]);
      const ps = ((profiles.data ?? []) as Pick<Profile, "id" | "role" | "is_active" | "completed_at">[]).filter((p) => !p.completed_at);
      const assigned = new Set((advs.data ?? []).map((a) => a.student_id));
      const tally = (arr: { [k: string]: string }[], key: string) =>
        arr.reduce<Record<string, number>>((m, x) => ((m[x[key]] = (m[x[key]] ?? 0) + 1), m), {});
      setS({
        studies: studies.count ?? 0,
        students: ps.filter((p) => p.role === "student").length,
        advisers: ps.filter((p) => (p.role === "adviser" || p.role === "coordinator") && p.is_active).length,
        unassigned: ps.filter((p) => p.role === "student" && p.is_active && !assigned.has(p.id)).length,
        checks: checks.count ?? 0,
        status: tally((props.data ?? []) as { status: string }[], "status"),
        verdicts: tally((recentChecks.data ?? []) as { verdict: string }[], "verdict"),
      });
    })();
  }, [supabase]);

  if (!s) return <Spinner />;
  const vTotal = Object.values(s.verdicts).reduce((a, b) => a + b, 0) || 1;
  const VERDICTS: [string, string][] = [["Possible duplicate", "bg-danger"], ["Highly similar", "bg-warn"], ["Related", "bg-sky-deep"], ["Unique", "bg-primary"]];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Studies in repository" value={s.studies.toLocaleString()} tone="bg-primary-100" />
        <Stat label="Student groups" value={s.students} />
        <Stat label="Advisers" value={s.advisers} />
        <Stat label="Groups without adviser" value={s.unassigned} tone={s.unassigned ? "bg-danger-soft" : "bg-card"} />
        <Stat label="AI checks this month" value={s.checks} tone="bg-sky" />
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="h-display mb-1 text-lg">What the AI is finding</h2>
            <p className="mb-4 text-xs text-mute">Results of the last {vTotal === 1 && !Object.keys(s.verdicts).length ? 0 : vTotal} title checks</p>
            <div className="flex h-8 overflow-hidden rounded-lg border border-gray-200">
              {VERDICTS.map(([v, cls]) => s.verdicts[v] ? <div key={v} className={cls} style={{ width: `${(s.verdicts[v] / vTotal) * 100}%` }} title={`${v}: ${s.verdicts[v]}`} /> : null)}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
              {VERDICTS.map(([v, cls]) => (
                <span key={v} className="flex items-center gap-1.5 text-sm"><span className={`h-3 w-3 rounded-sm border border-gray-200 ${cls}`} />{v} <b>{s.verdicts[v] ?? 0}</b></span>
              ))}
            </div>
          </section>
          <section className="card p-5">
            <h2 className="h-display mb-3 text-lg">Submitted titles</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(["pending", "needs_revision", "approved", "rejected"] as const).map((k) => (
                <div key={k} className="rounded-lg border border-gray-200 p-3">
                  <p className="text-3xl font-bold">{s.status[k] ?? 0}</p>
                  <StatusChip status={k} />
                </div>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <Link href="/admin/users" className="btn btn-ghost btn-sm">Department staff</Link>
              <Link href="/activity" className="btn btn-ghost btn-sm">Activity log</Link>
            </div>
          </section>
        </div>
        <RecentPanel />
      </div>
    </div>
  );
}

function StaffActivity() {
  const log = useRecentActivity(10);
  return log ? <ActivityList entries={log} compact /> : <Spinner />;
}
