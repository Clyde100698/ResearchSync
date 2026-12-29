"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, History } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { ACTIONS, ActivityList, actionMeta } from "@/components/ActivityList";
import { Empty, PageHeader, Spinner } from "@/components/ui";
import { useMyPrograms } from "@/lib/useMyPrograms";
import type { ActivityEntry, Profile } from "@/lib/types";

const PAGE = 50;

export default function ActivityPage() {
  const { profile, supabase, people, loadPeople } = useSession();
  const myPrograms = useMyPrograms();
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [action, setAction] = useState("");
  const [person, setPerson] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [students, setStudents] = useState<Profile[]>([]);

  // people the user may filter by
  useEffect(() => {
    if (profile.role === "student") return;
    (async () => {
      if (profile.role === "adviser") {
        const { data: adv } = await supabase.from("advisements").select("student_id").eq("adviser_id", profile.id);
        const ids = (adv ?? []).map((a) => a.student_id);
        if (!ids.length) return;
        const { data } = await supabase.from("profiles").select("*").in("id", ids).order("last_name");
        setStudents((data ?? []) as Profile[]);
      } else {
        let qy = supabase.from("profiles").select("*").eq("role", "student").order("last_name");
        if (profile.role === "coordinator" || profile.role === "staff") qy = qy.eq("department_id", profile.department_id!);
        if (profile.role === "coordinator") qy = qy.in("program", myPrograms ?? []);
        const { data } = await qy;
        setStudents((data ?? []) as Profile[]);
      }
    })();
  }, [supabase, profile.id, profile.role, profile.department_id, myPrograms]);

  const query = useCallback(
    (offset: number) => {
      let q = supabase.from("activity_log").select("*").order("created_at", { ascending: false }).range(offset, offset + PAGE - 1);
      if (action) q = q.eq("action", action);
      if (person) q = q.or(`subject_id.eq.${person},actor_id.eq.${person}`);
      if (from) q = q.gte("created_at", new Date(from).toISOString());
      if (to) q = q.lt("created_at", new Date(new Date(to).getTime() + 86400000).toISOString());
      return q;
    },
    [supabase, action, person, from, to],
  );

  useEffect(() => {
    query(0).then(({ data }) => {
      setEntries((data ?? []) as ActivityEntry[]);
      setHasMore((data ?? []).length === PAGE);
    });
  }, [query]);

  async function more() {
    const { data } = await query(entries?.length ?? 0);
    setEntries((e) => [...(e ?? []), ...((data ?? []) as ActivityEntry[])]);
    setHasMore((data ?? []).length === PAGE);
  }

  async function exportCsv() {
    const all: ActivityEntry[] = [];
    for (let off = 0; ; off += 1000) {
      let q = supabase.from("activity_log").select("*").order("created_at", { ascending: false }).range(off, off + 999);
      if (action) q = q.eq("action", action);
      if (person) q = q.or(`subject_id.eq.${person},actor_id.eq.${person}`);
      if (from) q = q.gte("created_at", new Date(from).toISOString());
      if (to) q = q.lt("created_at", new Date(new Date(to).getTime() + 86400000).toISOString());
      const { data } = await q;
      all.push(...((data ?? []) as ActivityEntry[]));
      if (!data || data.length < 1000) break;
    }
    await loadPeople(all.flatMap((e) => [e.actor_id, e.subject_id]));
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = [
      ["Date and time", "Done by", "Concerning", "Activity", "Details", "Comment"],
      ...all.map((e) => [
        new Date(e.created_at).toLocaleString("en-PH"),
        (e.actor_id && people[e.actor_id]?.full_name) || "",
        (e.subject_id && people[e.subject_id]?.full_name) || "",
        actionMeta(e.action).label,
        e.summary,
        typeof e.meta?.comment === "string" ? (e.meta.comment as string) : "",
      ]),
    ];
    const blob = new Blob(["\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\r\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `researchsync-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  return (
    <>
      <PageHeader
        title="Activity Log"
        hint={
          profile.role === "student"
            ? "Everything done on your titles: checks, submissions, feedback, revisions and messages."
            : profile.role === "adviser"
              ? "A record of your advisees’ titles, your feedback, and your conversations."
              : profile.role === "coordinator" || profile.role === "staff"
                ? "Every recorded action in your college: groups, advisers, adviser changes and titles."
                : "Every recorded action across ResearchSync."
        }
        action={<button className="btn btn-ghost" onClick={exportCsv}><Download size={15} /> Export CSV</button>}
      />
      <div className="card mb-5 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label">Activity</label>
          <select className="input" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All activities</option>
            {Object.entries(ACTIONS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
        </div>
        {profile.role !== "student" && (
          <div>
            <label className="label">Student</label>
            <select className="input" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Everyone</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.full_name}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="label">From</label>
          <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      {!entries ? (
        <Spinner />
      ) : entries.length === 0 ? (
        <Empty icon={<History size={20} />} title="No activity found" text="Try a different filter or date range." />
      ) : (
        <div className="card p-5">
          <ActivityList entries={entries} />
          {hasMore && (
            <div className="mt-5 text-center">
              <button className="btn btn-ghost" onClick={more}>Load more</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
