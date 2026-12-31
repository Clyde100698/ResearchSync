"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Check, Copy, KeyRound, RotateCcw, Search, ShieldCheck, UserMinus, UserPlus, X } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { AnswerModal, AssignAdviserModal, DecideChangeModal } from "@/components/RequestModals";
import { MembersInput, cleanMembers, type Member } from "@/components/Group";
import { NameFields } from "@/components/NameFields";
import { Avatar, Empty, ErrorNote, LoadBar, Modal, PageHeader, RequestChip, Spinner, fmtDate, timeAgo } from "@/components/ui";
import { createAccount, resetPassword } from "@/app/actions/admin";
import { useMyPrograms } from "@/lib/useMyPrograms";
import { useMyGroups } from "@/lib/useMyGroups";
import type { Advisement, AdviserRequest, DirectoryEntry, Profile, ProgramCoordinator } from "@/lib/types";

type Tab = "advisers" | "students" | "requests" | "coordinators" | "codes";

export default function CollegePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <College />
    </Suspense>
  );
}

function College() {
  const { profile, supabase, departments, programs, people, loadPeople } = useSession();
  const myPrograms = useMyPrograms();
  const myGroups = useMyGroups();
  const params = useSearchParams();
  const router = useRouter();
  const isStaff = profile.role === "staff";
  const dept = profile.department_id ?? "";
  const tab = (params.get("tab") as Tab) || "advisers";
  const college = departments.find((d) => d.id === dept);

  const [dir, setDir] = useState<DirectoryEntry[] | null>(null);
  const [students, setStudents] = useState<Profile[]>([]);
  const [advs, setAdvs] = useState<Advisement[]>([]);
  const [reqs, setReqs] = useState<AdviserRequest[]>([]);
  const [titleCounts, setTitleCounts] = useState<Record<string, number>>({});
  const [pcs, setPcs] = useState<ProgramCoordinator[]>([]);
  const deptPrograms = useMemo(() => programs.filter((p) => p.department_id === dept), [programs, dept]);

  const load = useCallback(async () => {
    if (!dept) return;
    const [{ data: d }, { data: s }, { data: r }, { data: pc }] = await Promise.all([
      supabase.rpc("adviser_directory", { p_dept: dept }),
      supabase.from("profiles").select("*").eq("role", "student").eq("department_id", dept).order("last_name"),
      supabase.from("adviser_requests").select("*").eq("department_id", dept).order("created_at", { ascending: false }).limit(200),
      supabase.from("program_coordinators").select("*").in("program_id", deptPrograms.map((p) => p.id)),
    ]);
    const studs = (s ?? []) as Profile[];
    const ids = studs.map((x) => x.id);
    const [{ data: a }, { data: p }] = ids.length
      ? await Promise.all([
          supabase.from("advisements").select("*").in("student_id", ids).eq("is_active", true),
          supabase.from("proposals").select("student_id,status").in("student_id", ids).neq("status", "withdrawn"),
        ])
      : [{ data: [] }, { data: [] }];
    const counts: Record<string, number> = {};
    (p ?? []).forEach((x: { student_id: string }) => (counts[x.student_id] = (counts[x.student_id] ?? 0) + 1));
    setDir((d ?? []) as DirectoryEntry[]);
    setStudents(studs);
    setAdvs((a ?? []) as Advisement[]);
    setReqs((r ?? []) as AdviserRequest[]);
    setTitleCounts(counts);
    setPcs((pc ?? []) as ProgramCoordinator[]);
    loadPeople((r ?? []).flatMap((x) => [x.student_id, x.requested_adviser_id, x.current_adviser_id, x.new_adviser_id, x.decided_by]));
  }, [dept, supabase, loadPeople, deptPrograms]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request resolves
    load();
    const ch = supabase
      .channel(`college-${dept}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "adviser_requests" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "program_coordinators" }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, supabase, dept]);

  if (profile.role !== "coordinator" && !isStaff) return <p>Not allowed.</p>;

  const setParam = (k: string, v: string) => {
    const sp = new URLSearchParams(params.toString());
    sp.set(k, v);
    router.replace(`/college?${sp.toString()}`);
  };
  const pendingCount = reqs.filter((r) => r.status === "pending").length;
  // a coordinator oversees the groups of their own class (and groups of their programs in no coordinator's class)
  const visibleStudents = isStaff ? students : students.filter((s) => myGroups?.has(s.id));
  const TABS: { key: Tab; label: string; count?: number }[] = [
    { key: "advisers", label: "Advisers", count: dir?.length },
    { key: "students", label: isStaff ? "Student groups" : "My programs' groups", count: visibleStudents.filter((s) => !s.completed_at).length },
    { key: "requests", label: "Requests", count: pendingCount },
    { key: "coordinators", label: "Program coordinators", count: deptPrograms.filter((p) => !pcs.some((c) => c.program_id === p.id)).length || undefined },
    { key: "codes", label: "Access codes" },
  ];
  const ctx = { dept, isStaff, dir: dir ?? [], students: visibleStudents, advs, reqs, titleCounts, reload: load, people, pcs, deptPrograms };

  return (
    <>
      <PageHeader
        title={college ? college.name : "College"}
        hint={
          isStaff
            ? "Encode and keep your college’s records: adviser and group accounts, program coordinators, adviser limits and assignments."
            : `Oversee the groups of your programs (${myPrograms?.join(", ") || "none assigned yet"}): their advisers and change-of-adviser requests.`
        }
      />
      <div className="mb-4 flex gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setParam("tab", t.key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab === t.key ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-800"}`}
          >
            {t.label}
            {t.count != null && (
              <span className={`ml-1.5 rounded-full px-1.5 text-[11px] ${t.key === "requests" && t.count ? "bg-primary text-white" : "bg-gray-100 text-gray-600"}`}>{t.count}</span>
            )}
          </button>
        ))}
      </div>
      {!dir ? <Spinner /> : tab === "advisers" ? <AdvisersTab {...ctx} /> : tab === "students" ? <StudentsTab {...ctx} /> : tab === "coordinators" ? <CoordinatorsTab {...ctx} /> : tab === "codes" ? <AccessCodesTab {...ctx} /> : <RequestsTab {...ctx} />}
    </>
  );
}

type Ctx = {
  dept: string;
  isStaff: boolean;
  dir: DirectoryEntry[];
  students: Profile[];
  advs: Advisement[];
  reqs: AdviserRequest[];
  titleCounts: Record<string, number>;
  reload: () => void;
  people: Record<string, Profile>;
  pcs: ProgramCoordinator[];
  deptPrograms: { id: string; code: string; name: string }[];
};

// ------------------------------------------------------------------ advisers
function AdvisersTab({ isStaff, dir, students, advs, reload, pcs, deptPrograms }: Ctx) {
  const { supabase, profile } = useSession();
  const coordOf = (id: string) => pcs.filter((c) => c.user_id === id).map((c) => deptPrograms.find((p) => p.id === c.program_id)?.code).filter(Boolean);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [pw, setPw] = useState<DirectoryEntry | null>(null);

  async function update(id: string, patch: Partial<Profile>) {
    setError("");
    const { error } = await supabase.from("profiles").update(patch).eq("id", id);
    if (error) setError(error.message);
    reload();
  }

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          {isStaff
            ? <>Turn off <b>Accepting</b> to hide an adviser from groups. The limit is the most groups an adviser can handle.</>
            : "Loads and limits are encoded by the department staff."}
        </p>
        {isStaff && <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}><UserPlus size={14} /> New adviser</button>}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {dir.length === 0 ? (
        <Empty icon={<UserPlus size={20} />} title="No advisers yet" text={isStaff ? "Create adviser accounts for your college." : "The department staff has not added advisers yet."} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="p-3 font-semibold">Adviser</th>
                <th className="p-3 font-semibold">Load</th>
                <th className="p-3 font-semibold">Limit</th>
                <th className="p-3 font-semibold">Accepting</th>
                <th className="p-3 font-semibold">Account</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {dir.map((d) => {
                const mine = advs.filter((a) => a.adviser_id === d.id);
                const limit = limits[d.id] ?? d.max_advisees;
                const self = d.id === profile.id;
                return (
                  <FragmentRow key={d.id}>
                    <tr className={d.is_active ? "" : "opacity-50"}>
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={d.full_name} size={30} />
                          <div>
                            <p className="font-semibold">{d.full_name} {coordOf(d.id).length > 0 && <span className="chip ml-1 bg-green-200 text-green-900">Coordinator · {coordOf(d.id).join(", ")}</span>}</p>
                            <p className="text-xs text-gray-500">{d.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="p-3"><LoadBar count={d.advisee_count} max={d.max_advisees} accepting={d.advising_active} /></td>
                      <td className="p-3">
                        {!isStaff ? <span className="text-sm font-semibold">{d.max_advisees}</span> : <div className="flex items-center gap-1.5">
                          <input type="number" min={0} max={50} className="input w-16 px-2 py-1 text-center" value={limit}
                            onChange={(e) => setLimits({ ...limits, [d.id]: Number(e.target.value) })} />
                          {limit !== d.max_advisees && (
                            <button className="btn btn-primary btn-sm px-2" onClick={() => update(d.id, { max_advisees: limit })} aria-label="Save limit"><Check size={13} /></button>
                          )}
                        </div>}
                      </td>
                      <td className="p-3">
                        {isStaff ? <Toggle on={d.advising_active} onChange={(v) => update(d.id, { advising_active: v })} /> : (
                          <span className={`chip ${d.advising_active ? "bg-mint" : "bg-line"}`}>{d.advising_active ? "Accepting" : "Not accepting"}</span>
                        )}
                      </td>
                      <td className="p-3">
                        {self ? <span className="text-xs text-gray-400">You</span> : isStaff ? (
                          <Toggle on={d.is_active} onChange={(v) => update(d.id, { is_active: v })} labels={["Active", "Inactive"]} />
                        ) : <span className="text-xs">{d.is_active ? "Active" : "Inactive"}</span>}
                        {!d.is_active && d.advisee_count > 0 && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-red-600"><AlertTriangle size={11} /> Reassign {d.advisee_count} advisee(s)</p>
                        )}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button className="btn btn-ghost btn-sm mr-1" onClick={() => setOpen(open === d.id ? null : d.id)}>{open === d.id ? "Hide" : "Advisees"}</button>
                        {isStaff && <button className="btn btn-ghost btn-sm px-2" onClick={() => setPw(d)} aria-label="Reset password"><KeyRound size={13} /></button>}
                      </td>
                    </tr>
                    {open === d.id && (
                      <tr>
                        <td colSpan={6} className="bg-gray-50 px-6 py-3">
                          {mine.length === 0 ? <p className="text-xs text-gray-500">No advisees.</p> : (
                            <div className="flex flex-wrap gap-2">
                              {mine.map((a) => {
                                const s = students.find((x) => x.id === a.student_id);
                                return <span key={a.id} className="rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium">{s?.full_name ?? "…"}{s?.group_members?.length ? ` +${s.group_members.length}` : ""} · {s?.program}</span>;
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewAccount role="adviser" onClose={() => setCreating(false)} onDone={() => { setCreating(false); reload(); }} />}
      {pw && <PasswordModal user={pw} onClose={() => setPw(null)} />}
    </>
  );
}

// ------------------------------------------------------------ coordinators
function CoordinatorsTab({ isStaff, dir, pcs, deptPrograms, students, reload }: Ctx) {
  const { supabase } = useSession();
  const [adding, setAdding] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const name = (id: string) => dir.find((d) => d.id === id)?.full_name ?? "…";

  async function setCoord(program: string, user: string, on: boolean) {
    setError("");
    const { error } = await supabase.rpc("set_program_coordinator", { p_program: program, p_user: user, p_on: on });
    if (error) return setError(error.message);
    setAdding((a) => ({ ...a, [program]: "" }));
    reload();
  }

  return (
    <>
      <p className="mb-3 text-sm text-gray-500">
        Each program can have one or more coordinators, and one coordinator can cover several programs. A coordinator oversees the groups of
        their programs and decides their change-of-adviser requests. Programs without a coordinator are handled by the department staff.
      </p>
      <ErrorNote>{error}</ErrorNote>
      <div className="grid gap-3 md:grid-cols-2">
        {deptPrograms.map((p) => {
          const list = pcs.filter((c) => c.program_id === p.id);
          const groups = students.filter((s) => s.program === p.code).length;
          const options = dir.filter((d) => d.is_active && !list.some((c) => c.user_id === d.id));
          return (
            <div key={p.id} className="card p-4">
              <div className="mb-2 flex items-center gap-2">
                <span className="chip bg-primary-soft text-primary">{p.code}</span>
                <span className="flex-1 truncate text-sm font-semibold" title={p.name}>{p.name}</span>
                {isStaff && <span className="text-xs text-mute">{groups} group{groups !== 1 && "s"}</span>}
              </div>
              {list.length === 0 ? (
                <p className="text-sm font-semibold text-amber-700">No coordinator · handled by the department staff</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {list.map((c) => (
                    <span key={c.user_id} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold">
                      <ShieldCheck size={12} className="text-primary" /> {name(c.user_id)}
                      {isStaff && (
                        <button className="text-gray-400 hover:text-red-600" onClick={() => setCoord(p.id, c.user_id, false)} aria-label={`Remove ${name(c.user_id)} as coordinator of ${p.code}`}>
                          <X size={12} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
              {isStaff && (
                <div className="mt-3 flex gap-2">
                  <select className="input py-1.5 text-sm" value={adding[p.id] ?? ""} onChange={(e) => setAdding((a) => ({ ...a, [p.id]: e.target.value }))}>
                    <option value="">Add a coordinator…</option>
                    {options.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                  </select>
                  <button className="btn btn-primary btn-sm" disabled={!adding[p.id]} onClick={() => setCoord(p.id, adding[p.id], true)}>Add</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ access codes
type AccessCode = { id: string; program_id: string; coordinator_id: string | null; code: string; active: boolean; updated_at: string };

function AccessCodesTab({ isStaff, deptPrograms, dir, pcs }: Ctx) {
  const { supabase, profile } = useSession();
  const [codes, setCodes] = useState<AccessCode[] | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [confirm, setConfirm] = useState<{ id: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const name = (id: string) => dir.find((d) => d.id === id)?.full_name ?? "Coordinator";

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("access_codes").select("id,program_id,coordinator_id,code,active,updated_at");
    if (error) setError(error.message);
    setCodes((data ?? []) as AccessCode[]);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setError("");
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) setError(error.message);
    load();
  }
  const copy = (code: string) => navigator.clipboard.writeText(code).then(() => { setCopied(code); setTimeout(() => setCopied(""), 1500); });
  const pretty = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;
  // staff: every program of the college; coordinator: only programs where they have a code
  const programsShown = deptPrograms.filter((p) => isStaff || codes?.some((c) => c.program_id === p.id));
  const label = (c: AccessCode) => (c.coordinator_id ? (c.coordinator_id === profile.id ? "Your class" : `${name(c.coordinator_id)}’s class`) : "General code");
  const hint = (c: AccessCode) =>
    c.coordinator_id ? "Groups that use it are overseen only by this coordinator."
      : pcs.some((x) => x.program_id === c.program_id) ? "Groups that use it are overseen by all coordinators of the program."
      : "The program has no coordinator yet: groups that use it are handled by the department staff.";

  return (
    <>
      <p className="mb-3 text-sm text-gray-500">
        {isStaff
          ? "Each coordinator has a code for their own class, and each program has a general code. Student groups enter a code when they sign up; it places them in the right college, program, and class, so they cannot pick the wrong one."
          : "Give your code to your class. Groups that sign up with it join your class: you oversee them and decide their requests."}{" "}
        Make a new code if a code is shared outside the class (the old code stops working), or close sign-up when the class is complete.
      </p>
      <ErrorNote>{error}</ErrorNote>
      {!codes ? <Spinner /> : programsShown.length === 0 ? (
        <Empty icon={<KeyRound size={22} />} title="No access codes" text="You get a code when the department staff makes you a coordinator of a program." />
      ) : (
        <div className="space-y-4">
          {programsShown.map((p) => (
            <div key={p.id} className="card p-4">
              <div className="mb-3 flex items-center gap-2">
                <span className="chip bg-primary-soft text-primary">{p.code}</span>
                <span className="flex-1 truncate text-sm font-semibold" title={p.name}>{p.name}</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {codes
                  .filter((c) => c.program_id === p.id)
                  .sort((x, y) => (x.coordinator_id ? 1 : 0) - (y.coordinator_id ? 1 : 0) || label(x).localeCompare(label(y)))
                  .map((c) => (
                    <div key={c.id} className="rounded-lg border border-gray-200 p-3">
                      <p className="mb-1.5 text-xs font-bold text-gray-700">{label(c)}</p>
                      <div className="flex items-center gap-2">
                        <code className={`flex-1 rounded-lg border px-2 py-1.5 text-center font-mono text-lg font-bold tracking-[0.18em] ${c.active ? "border-primary/30 bg-primary-soft text-primary" : "border-gray-200 bg-gray-50 text-gray-400 line-through"}`}>
                          {pretty(c.code)}
                        </code>
                        <button className="btn btn-ghost btn-sm" onClick={() => copy(c.code)} aria-label={`Copy ${label(c)} code of ${p.code}`}>
                          {copied === c.code ? <Check size={14} /> : <Copy size={14} />}
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <Toggle on={c.active} labels={["Sign-up open", "Sign-up closed"]}
                          onChange={(v) => run(() => supabase.rpc("set_access_code_active", { p_code: c.id, p_on: v }))} />
                        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConfirm({ id: c.id, label: `${p.code}, ${label(c).toLowerCase()}` })}>
                          <RotateCcw size={13} /> New code
                        </button>
                      </div>
                      <p className="mt-1.5 text-[11px] text-mute">{hint(c)} Changed {timeAgo(c.updated_at)}.</p>
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={`Make a new code (${confirm?.label ?? ""})?`}>
        <p className="text-sm text-gray-600">The current code stops working right away. Groups that already signed up are not affected.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => { const id = confirm!.id; setConfirm(null); run(() => supabase.rpc("regenerate_access_code", { p_code: id })); }}>
            Make new code
          </button>
        </div>
      </Modal>
    </>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Toggle({ on, onChange, labels = ["Accepting", "Not accepting"] }: { on: boolean; onChange: (v: boolean) => void; labels?: [string, string] }) {
  return (
    <button onClick={() => onChange(!on)} className="flex items-center gap-2 text-xs font-semibold" aria-pressed={on}>
      <span className={`relative h-5 w-9 rounded-full transition ${on ? "bg-primary" : "bg-gray-300"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
      <span className={on ? "text-primary" : "text-gray-500"}>{on ? labels[0] : labels[1]}</span>
    </button>
  );
}

// ------------------------------------------------------------------ students
function StudentsTab({ isStaff, dir, students, advs, reqs, titleCounts, reload, pcs, deptPrograms }: Ctx) {
  const { supabase } = useSession();
  const [moveError, setMoveError] = useState("");
  const coordsOf = (code: string | null) => {
    const prog = deptPrograms.find((p) => p.code === code);
    return prog ? pcs.filter((c) => c.program_id === prog.id).map((c) => c.user_id) : [];
  };
  async function moveClass(s: Profile, coordinator: string) {
    setMoveError("");
    const { error } = await supabase.from("profiles").update({ class_coordinator: coordinator || null }).eq("id", s.id);
    if (error) setMoveError(error.message);
    reload();
  }
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"active" | "none" | "completed" | "all">("active");
  const [reopen, setReopen] = useState<Profile | null>(null);
  const [assign, setAssign] = useState<Profile | null>(null);
  const [remove, setRemove] = useState<Profile | null>(null);
  const [creating, setCreating] = useState(false);
  const advOf = (id: string) => advs.find((a) => a.student_id === id);
  const name = (id: string | null) => dir.find((d) => d.id === id)?.full_name ?? "…";

  const shown = useMemo(
    () =>
      students.filter((s) => {
        const has = !!advOf(s.id);
        const done = !!s.completed_at;
        const keep = filter === "all" || (filter === "completed" ? done : !done && (filter === "active" || !has));
        return keep &&
          (!q || `${s.full_name} ${(s.group_members ?? []).join(" ")} ${s.id_number ?? ""} ${s.program ?? ""}`.toLowerCase().includes(q.toLowerCase()));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [students, advs, filter, q],
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(["active", "none", "completed", "all"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`btn btn-sm ${filter === f ? "btn-primary" : "btn-ghost"}`}>
            {f === "active" ? `Active (${students.filter((s) => !s.completed_at).length})`
              : f === "none" ? `Without adviser (${students.filter((s) => !s.completed_at && !advOf(s.id)).length})`
              : f === "completed" ? `Completed (${students.filter((s) => s.completed_at).length})` : "All"}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-60">
          <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-gray-400" />
          <input className="input pl-9" placeholder="Search student" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {isStaff && <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}><UserPlus size={14} /> New group</button>}
      </div>
      <ErrorNote>{moveError}</ErrorNote>
      {shown.length === 0 ? (
        <Empty icon={<Search size={20} />} title="No groups found" text="Groups appear here after their project manager signs up with an access code of your college." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="p-3 font-semibold">Group</th>
                <th className="p-3 font-semibold">Program · Coordinator</th>
                <th className="p-3 font-semibold">Adviser</th>
                <th className="p-3 font-semibold">Titles</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((s) => {
                const a = advOf(s.id);
                const pend = reqs.find((r) => r.student_id === s.id && r.status === "pending");
                return (
                  <tr key={s.id} className={s.is_active ? "" : "opacity-50"}>
                    <td className="p-3">
                      <p className="font-semibold">{s.full_name} <span className="text-xs font-normal text-mute">· PM, group of {1 + (s.group_members?.length ?? 0)}</span></p>
                      <p className="text-xs text-gray-500">{s.id_number} · {s.email} · started {fmtDate(s.created_at)}</p>
                      {s.group_members?.length > 0 && <p className="text-xs text-ink-soft">{s.group_members.join(", ")}</p>}
                    </td>
                    <td className="p-3 text-xs">
                      <p className="font-semibold">{s.program ?? "—"}</p>
                      {isStaff && !s.completed_at ? (
                        <select className="input mt-1 py-1 text-xs" value={s.class_coordinator ?? ""} onChange={(e) => moveClass(s, e.target.value)} aria-label={`Coordinator of ${s.full_name}`}>
                          <option value="">All coordinators of {s.program}</option>
                          {coordsOf(s.program).map((id) => <option key={id} value={id}>{name(id)}&rsquo;s class</option>)}
                        </select>
                      ) : (
                        <p className="text-mute">{s.class_coordinator && coordsOf(s.program).includes(s.class_coordinator) ? `${name(s.class_coordinator)}’s class` : "All coordinators"}</p>
                      )}
                    </td>
                    <td className="p-3 text-xs">
                      {s.completed_at ? <span className="chip bg-mint">Completed {fmtDate(s.completed_at)}</span>
                        : a ? <b>{name(a.adviser_id)}</b> : <span className="font-semibold text-red-600">None</span>}
                      {pend && (
                        <p className="mt-0.5 text-[11px] text-amber-700">
                          {pend.kind === "application" ? `Applied to ${name(pend.requested_adviser_id)}` : "Requested a change"}
                        </p>
                      )}
                    </td>
                    <td className="p-3 text-xs">{titleCounts[s.id] ?? 0}</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      {s.completed_at ? (
                        <button className="btn btn-ghost btn-sm" onClick={() => setReopen(s)}><RotateCcw size={13} /> Reopen</button>
                      ) : (
                        <>
                          <button className="btn btn-ghost btn-sm mr-1" onClick={() => setAssign(s)}>
                            <ArrowRightLeft size={13} /> {a ? "Change adviser" : "Assign adviser"}
                          </button>
                          {a && <button className="btn btn-ghost btn-sm px-2" onClick={() => setRemove(s)} aria-label="Remove adviser"><UserMinus size={13} /></button>}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {assign && (
        <AssignAdviserModal
          studentId={assign.id}
          studentName={assign.full_name}
          currentAdviserId={advOf(assign.id)?.adviser_id ?? null}
          titleCount={titleCounts[assign.id] ?? 0}
          options={dir}
          onClose={() => setAssign(null)}
          onDone={() => { setAssign(null); reload(); }}
        />
      )}
      {remove && <RemoveModal student={remove} adviser={name(advOf(remove.id)?.adviser_id ?? null)} onClose={() => setRemove(null)} onDone={() => { setRemove(null); reload(); }} supabase={supabase} />}
      {creating && <NewAccount role="student" onClose={() => setCreating(false)} onDone={() => { setCreating(false); reload(); }} />}
      {reopen && <ReopenModal student={reopen} onClose={() => setReopen(null)} onDone={() => { setReopen(null); reload(); }} />}
    </>
  );
}

function ReopenModal({ student, onClose, onDone }: { student: Profile; onClose: () => void; onDone: () => void }) {
  const { supabase } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return (
    <Modal open onClose={onClose} title={`Reopen ${student.full_name}?`}>
      <p className="mb-3 text-sm text-gray-600">
        Use this only if the group was marked completed by mistake. The group can use the system again and must apply to an adviser again.
        Their study stays in the Research Repository.
      </p>
      <label className="label">Reason</label>
      <textarea rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={reason.trim().length < 5} onClick={async () => {
          const { error } = await supabase.rpc("reopen_group", { p_student: student.id, p_reason: reason.trim() });
          if (error) setError(error.message); else onDone();
        }}>Reopen group</button>
      </div>
    </Modal>
  );
}

function RemoveModal({ student, adviser, onClose, onDone, supabase }: {
  student: Profile; adviser: string; onClose: () => void; onDone: () => void; supabase: ReturnType<typeof useSession>["supabase"];
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return (
    <Modal open onClose={onClose} title={`Remove adviser of ${student.full_name}?`}>
      <p className="mb-3 text-sm text-gray-600">{adviser} will no longer advise this student. The student can then apply to another adviser. Their titles stay and carry over to the next adviser.</p>
      <label className="label">Reason</label>
      <textarea rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-danger" disabled={reason.trim().length < 5} onClick={async () => {
          const { error } = await supabase.rpc("remove_adviser", { p_student: student.id, p_reason: reason.trim() });
          if (error) setError(error.message); else onDone();
        }}>Remove adviser</button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ requests
function RequestsTab({ dir, reqs, titleCounts, reload, people }: Ctx) {
  const [decide, setDecide] = useState<{ r: AdviserRequest; approve: boolean } | null>(null);
  const [answer, setAnswer] = useState<{ r: AdviserRequest; accept: boolean } | null>(null);
  const name = (id: string | null) => (id ? people[id]?.full_name ?? dir.find((d) => d.id === id)?.full_name ?? "…" : "—");
  const changes = reqs.filter((r) => r.status === "pending" && r.kind === "change");
  const apps = reqs.filter((r) => r.status === "pending" && r.kind === "application");
  const done = reqs.filter((r) => r.status !== "pending").slice(0, 40);
  const close = () => { setDecide(null); setAnswer(null); reload(); window.dispatchEvent(new Event("rs:refresh-badges")); };

  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-2 text-sm font-bold text-gray-700">Change-of-adviser requests ({changes.length})</h2>
        {changes.length === 0 ? <p className="card p-4 text-sm text-gray-500">No pending change requests.</p> : (
          <div className="grid gap-3">
            {changes.map((r) => (
              <div key={r.id} className="card flex flex-wrap items-start gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{name(r.student_id)}</p>
                  <p className="text-xs text-gray-500">
                    Current: <b>{name(r.current_adviser_id)}</b>
                    {r.requested_adviser_id && <> · Prefers: <b>{name(r.requested_adviser_id)}</b></>} · {titleCounts[r.student_id] ?? 0} title(s) · {timeAgo(r.created_at)}
                  </p>
                  <p className="mt-2 rounded-lg bg-gray-50 p-3 text-sm">“{r.reason}”</p>
                </div>
                <div className="flex gap-2">
                  <button className="btn btn-ghost btn-sm" onClick={() => setDecide({ r, approve: false })}><X size={14} /> Decline</button>
                  <button className="btn btn-primary btn-sm" onClick={() => setDecide({ r, approve: true })}><Check size={14} /> Approve</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-sm font-bold text-gray-700">Applications waiting for advisers ({apps.length})</h2>
        <p className="mb-2 text-xs text-gray-500">Advisers answer these themselves; you can answer on their behalf if needed.</p>
        {apps.length === 0 ? <p className="card p-4 text-sm text-gray-500">No pending applications.</p> : (
          <div className="card divide-y divide-gray-100">
            {apps.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <span className="flex-1"><b>{name(r.student_id)}</b> → {name(r.requested_adviser_id)} <span className="text-xs text-gray-500">· {timeAgo(r.created_at)}</span></span>
                <button className="btn btn-ghost btn-sm" onClick={() => setAnswer({ r, accept: false })}>Decline</button>
                <button className="btn btn-primary btn-sm" onClick={() => setAnswer({ r, accept: true })}>Accept</button>
              </div>
            ))}
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-bold text-gray-700">Recent decisions</h2>
          <ul className="divide-y divide-gray-100">
            {done.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
                <RequestChip status={r.status} />
                <span className="text-sm font-semibold">{name(r.student_id)}</span>
                <span>{r.kind === "application" ? `applied to ${name(r.requested_adviser_id)}` : `change from ${name(r.current_adviser_id)}${r.new_adviser_id ? ` to ${name(r.new_adviser_id)}` : ""}`}</span>
                <span className="text-gray-500">· by {name(r.decided_by)} · {fmtDate(r.decided_at ?? r.created_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {decide && (
        <DecideChangeModal r={decide.r} approve={decide.approve} studentName={name(decide.r.student_id)}
          titleCount={titleCounts[decide.r.student_id] ?? 0} options={dir} onClose={() => setDecide(null)} onDone={close} />
      )}
      {answer && <AnswerModal r={answer.r} accept={answer.accept} name={name(answer.r.student_id)} onClose={() => setAnswer(null)} onDone={close} />}
    </div>
  );
}

// ------------------------------------------------------------------ shared
function NewAccount({ role, onClose, onDone }: { role: "adviser" | "student"; onClose: () => void; onDone: () => void }) {
  const { programs, profile } = useSession();
  const dept = profile.department_id;
  const [f, setF] = useState({ first_name: "", last_name: "", email: "", password: "", id_number: "", program: "" });
  const [members, setMembers] = useState<Member[]>([{ first: "", last: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} title={role === "adviser" ? "New adviser account" : "New group account"}>
      <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await createAccount({ ...f, role, department_id: dept ?? null, group_members: role === "student" ? cleanMembers(members) : [] });
        setBusy(false);
        if (res.error) setError(res.error); else onDone();
      }}>
        {role === "student" && <p className="col-span-2 -mb-1 text-xs font-bold uppercase tracking-wide text-mute">Project manager</p>}
        <NameFields first={f.first_name} last={f.last_name} onFirst={(v) => setF((x) => ({ ...x, first_name: v }))} onLast={(v) => setF((x) => ({ ...x, last_name: v }))} />
        {role === "student" && <div className="col-span-2"><label className="label">Group members</label><MembersInput value={members} onChange={setMembers} /></div>}
        <div className="col-span-2"><label className="label">Email</label><input required type="email" className="input" value={f.email} onChange={set("email")} /></div>
        <div className="col-span-2"><label className="label">Temporary password</label><input required minLength={8} className="input font-mono" value={f.password} onChange={set("password")} placeholder="At least 8 characters" /></div>
        <div><label className="label">{role === "student" ? "Student ID" : "Employee ID"}</label><input className="input" value={f.id_number} onChange={set("id_number")} /></div>
        <div>
          <label className="label">{role === "student" ? "Program" : "Position"}</label>
          {role === "student" ? (
            <select className="input" required value={f.program} onChange={set("program")}>
              <option value="">—</option>
              {programs.filter((p) => p.department_id === dept).map((p) => <option key={p.id} value={p.code}>{p.code}</option>)}
            </select>
          ) : <input className="input" value={f.program} onChange={set("program")} placeholder="e.g. Instructor I" />}
        </div>
        <div className="col-span-2"><ErrorNote>{error}</ErrorNote></div>
        <div className="col-span-2 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
        </div>
      </form>
    </Modal>
  );
}

function PasswordModal({ user, onClose }: { user: DirectoryEntry; onClose: () => void }) {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  return (
    <Modal open onClose={onClose} title={`Reset password — ${user.full_name}`}>
      <input className="input font-mono" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (8+ characters)" />
      {msg && <p className="mt-2 text-sm font-semibold text-primary">{msg}</p>}
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
        <button className="btn btn-primary" disabled={pw.length < 8} onClick={async () => {
          const r = await resetPassword(user.id, pw);
          if (r.error) setError(r.error); else { setMsg("Password changed."); setPw(""); }
        }}>Set password</button>
      </div>
    </Modal>
  );
}
