"use client";

import { useState } from "react";
import { Plus, Users, X } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { ErrorNote } from "@/components/ui";

export const MAX_MEMBERS = 10;

export type Member = { first: string; last: string };

/** Stored member text ("First Last") → editable pair. The last word is taken as the last name. */
export const toMembers = (list: string[] | null | undefined): Member[] =>
  (list ?? []).map((m) => {
    const t = m.trim();
    const i = t.lastIndexOf(" ");
    return i < 0 ? { first: t, last: "" } : { first: t.slice(0, i), last: t.slice(i + 1) };
  });

/** Editable pairs → stored text: "First Last", blanks dropped. */
export const cleanMembers = (list: Member[]) =>
  list.map((m) => `${m.first.trim()} ${m.last.trim()}`.trim()).filter(Boolean);

/** Editable list of the other group members (the account holder is the project manager). */
export function MembersInput({ value, onChange }: { value: Member[]; onChange: (v: Member[]) => void }) {
  const rows = value.length ? value : [{ first: "", last: "" }];
  const setAt = (i: number, k: keyof Member, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="space-y-2">
      {rows.map((m, i) => (
        <div key={i} className="flex gap-2">
          <span className="flex w-7 shrink-0 items-center justify-center text-xs font-bold text-mute">{i + 2}.</span>
          <input className="input" value={m.first} onChange={(e) => setAt(i, "first", e.target.value)} placeholder="First name" aria-label={`Member ${i + 2} first name`} />
          <input className="input" value={m.last} onChange={(e) => setAt(i, "last", e.target.value)} placeholder="Last name" aria-label={`Member ${i + 2} last name`} />
          {rows.length > 1 && (
            <button type="button" className="text-mute hover:text-danger" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remove member">
              <X size={16} />
            </button>
          )}
        </div>
      ))}
      {rows.length < MAX_MEMBERS && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange([...rows, { first: "", last: "" }])}>
          <Plus size={14} /> Add member
        </button>
      )}
    </div>
  );
}

/** Compact read-only group listing for advisers, coordinators and the Research Office. */
export function GroupMembers({ leader, members, className = "" }: { leader: string; members?: string[] | null; className?: string }) {
  const list = members ?? [];
  return (
    <div className={`text-xs text-ink-soft ${className}`}>
      <span className="font-semibold text-ink">{leader}</span> <span className="chip bg-primary-soft text-primary">Project Manager</span>
      {list.length > 0 ? <span> · {list.join(", ")}</span> : <span className="text-mute"> · no members listed</span>}
    </div>
  );
}

/** Card where the student (project manager) keeps the group list up to date. */
export function MyGroupCard() {
  const { profile, supabase } = useSession();
  const [members, setMembers] = useState<Member[]>(toMembers(profile.group_members));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  if (profile.completed_at)
    return (
      <section className="card p-5">
        <h2 className="h-display mb-2 flex items-center gap-2 text-lg"><Users size={18} /> My research group</h2>
        <GroupMembers leader={profile.full_name} members={profile.group_members} />
      </section>
    );

  async function save() {
    setBusy(true);
    setError("");
    setMsg("");
    const clean = cleanMembers(members);
    const { error } = await supabase.from("profiles").update({ group_members: clean }).eq("id", profile.id);
    setBusy(false);
    if (error) return setError(error.message);
    setMembers(toMembers(clean));
    setMsg("Group saved. Your adviser sees this list.");
  }

  return (
    <section className="card p-5">
      <h2 className="h-display mb-1 flex items-center gap-2 text-lg"><Users size={18} /> My research group</h2>
      <p className="mb-3 text-sm text-ink-soft">
        One account per group. You (<b>{profile.full_name}</b>) are the project manager. List your groupmates so your adviser knows who is in the group.
      </p>
      <MembersInput value={members} onChange={setMembers} />
      <div className="mt-3 space-y-2">
        <ErrorNote>{error}</ErrorNote>
        {msg && <p className="text-sm font-semibold text-primary">{msg}</p>}
        <button className="btn btn-primary btn-sm" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save group"}</button>
      </div>
    </section>
  );
}
