"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, ShieldCheck, UserPlus } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { Avatar, ErrorNote, Modal, PageHeader, Spinner } from "@/components/ui";
import { createAccount, resetPassword } from "@/app/actions/admin";
import { NameFields } from "@/components/NameFields";
import type { Department, Profile } from "@/lib/types";

/**
 * Research Office: creates the Department Staff of each college.
 * The staff then encode everything else for their college (advisers, coordinator, groups, titles).
 */
export default function DepartmentStaffPage() {
  const { profile, supabase, departments } = useSession();
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [creating, setCreating] = useState<Department | null>(null);
  const [managing, setManaging] = useState<Profile | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("profiles").select("*").neq("role", "research_office").order("last_name");
    setPeople((data ?? []) as Profile[]);
  }, [supabase]);
  useEffect(() => {
    // fetch on mount; state is set after the request resolves
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  if (profile.role !== "research_office") return <p>Not allowed.</p>;
  const of = (d: string) => (people ?? []).filter((p) => p.department_id === d);
  const missing = departments.filter((d) => !of(d.id).some((p) => p.role === "staff" && p.is_active)).length;

  return (
    <>
      <PageHeader
        title="Department Staff"
        hint="Create the staff account of each college. The staff encode everything for their college: advisers, program coordinators, student groups and research titles."
      />
      {people && missing > 0 && (
        <div className="card mb-4 flex items-center gap-3 border-amber-300 bg-warn p-3 text-sm">
          <ShieldCheck size={18} /> <span><b>{missing} college{missing > 1 && "s"}</b> {missing > 1 ? "have" : "has"} no active staff yet. Nothing can be encoded for {missing > 1 ? "them" : "it"} until one is added.</span>
        </div>
      )}
      {!people ? (
        <Spinner />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {departments.map((d) => {
            const list = of(d.id);
            const staff = list.filter((p) => p.role === "staff");
            const coords = list.filter((p) => p.role === "coordinator" && p.is_active).length;
            const advisers = list.filter((p) => (p.role === "adviser" || p.role === "coordinator") && p.is_active).length;
            const groups = list.filter((p) => p.role === "student" && p.is_active && !p.completed_at).length;
            return (
              <div key={d.id} className="card p-4">
                <div className="mb-3 flex items-center gap-2">
                  <span className="chip bg-primary-soft text-primary">{d.code}</span>
                  <span className="flex-1 truncate text-sm font-semibold">{d.name}</span>
                  <button className="btn btn-sm btn-primary" onClick={() => setCreating(d)}><UserPlus size={14} /> Add staff</button>
                </div>
                {staff.length === 0 ? (
                  <p className="text-sm font-semibold text-danger">No staff yet</p>
                ) : (
                  <ul className="space-y-2">
                    {staff.map((s) => (
                      <li key={s.id} className={`flex items-center gap-3 ${s.is_active ? "" : "opacity-50"}`}>
                        <Avatar name={s.full_name} size={32} tone="bg-teal-100" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold">{s.full_name}{!s.is_active && <span className="chip ml-1 bg-line">Inactive</span>}</p>
                          <p className="truncate text-xs text-mute">{s.email}</p>
                        </div>
                        <button className="btn btn-sm btn-ghost" onClick={() => setManaging(s)}><KeyRound size={13} /> Manage</button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 border-t border-gray-100 pt-2 text-xs text-ink-soft">
                  <b>{coords}</b> program coordinator{coords !== 1 && "s"} · {advisers} adviser{advisers !== 1 && "s"} · {groups} active group{groups !== 1 && "s"}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {creating && <CreateStaff dept={creating} onClose={() => setCreating(null)} onDone={() => { setCreating(null); load(); }} />}
      {managing && <ManageStaff user={managing} onClose={() => setManaging(null)} onDone={() => { setManaging(null); load(); }} />}
    </>
  );
}

function CreateStaff({ dept, onClose, onDone }: { dept: Department; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ first_name: "", last_name: "", email: "", password: "", id_number: "", program: "Department Staff" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} title={`New staff for ${dept.code}`}>
      <form
        className="grid grid-cols-2 gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const res = await createAccount({ ...f, role: "staff", department_id: dept.id });
          setBusy(false);
          if (res.error) setError(res.error);
          else onDone();
        }}
      >
        <NameFields first={f.first_name} last={f.last_name} onFirst={(v) => setF((x) => ({ ...x, first_name: v }))} onLast={(v) => setF((x) => ({ ...x, last_name: v }))} />
        <div className="col-span-2"><label className="label">Email</label><input required type="email" className="input" value={f.email} onChange={set("email")} /></div>
        <div className="col-span-2"><label className="label">Temporary password</label><input required minLength={8} className="input font-mono" value={f.password} onChange={set("password")} placeholder="At least 8 characters" /></div>
        <div><label className="label">Employee ID</label><input className="input" value={f.id_number} onChange={set("id_number")} /></div>
        <div><label className="label">Position</label><input className="input" value={f.program} onChange={set("program")} /></div>
        <div className="col-span-2"><ErrorNote>{error}</ErrorNote></div>
        <div className="col-span-2 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create staff account"}</button>
        </div>
      </form>
    </Modal>
  );
}

function ManageStaff({ user, onClose, onDone }: { user: Profile; onClose: () => void; onDone: () => void }) {
  const { supabase } = useSession();
  const [f, setF] = useState({ first_name: user.first_name, last_name: user.last_name, id_number: user.id_number ?? "", program: user.program ?? "", is_active: user.is_active });
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError("");
    const { error } = await supabase
      .from("profiles")
      .update({ ...f, id_number: f.id_number || null, program: f.program || null })
      .eq("id", user.id);
    setBusy(false);
    if (error) setError(error.message);
    else onDone();
  }

  return (
    <Modal open onClose={onClose} title="Manage staff account">
      <p className="mb-3 text-sm text-mute">{user.email}</p>
      <div className="grid grid-cols-2 gap-3">
        <NameFields first={f.first_name} last={f.last_name} onFirst={(v) => setF({ ...f, first_name: v })} onLast={(v) => setF({ ...f, last_name: v })} />
        <div><label className="label">Employee ID</label><input className="input" value={f.id_number} onChange={(e) => setF({ ...f, id_number: e.target.value })} /></div>
        <div><label className="label">Position</label><input className="input" value={f.program} onChange={(e) => setF({ ...f, program: e.target.value })} /></div>
        <label className="col-span-2 flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />
          Account is active (unchecked = cannot sign in to the system)
        </label>
      </div>
      <div className="mt-4 rounded-lg border border-dashed border-gray-300 p-3">
        <label className="label flex items-center gap-1"><KeyRound size={12} /> Set a new password</label>
        <div className="flex gap-2">
          <input className="input font-mono" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password" />
          <button
            className="btn btn-ghost"
            disabled={pw.length < 8}
            onClick={async () => {
              const r = await resetPassword(user.id, pw);
              if (r.error) setError(r.error);
              else { setMsg("Password changed."); setPw(""); }
            }}
          >
            Set
          </button>
        </div>
        {msg && <p className="mt-1 text-xs font-semibold text-primary">{msg}</p>}
      </div>
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>Save</button>
      </div>
    </Modal>
  );
}
