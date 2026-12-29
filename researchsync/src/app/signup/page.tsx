"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { AuthFrame } from "@/components/AuthFrame";
import { MembersInput, cleanMembers, type Member } from "@/components/Group";
import { NameFields } from "@/components/NameFields";
import type { Department, Program } from "@/lib/types";

export default function SignupPage() {
  const router = useRouter();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [form, setForm] = useState({ first_name: "", last_name: "", id_number: "", department_id: "", program: "", email: "", password: "" });
  const [members, setMembers] = useState<Member[]>([{ first: "", last: "" }]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sb = createClient();
    sb.from("departments").select("*").order("name").then(({ data }) => setDepartments(data ?? []));
    sb.from("programs").select("*").order("code").then(({ data }) => setPrograms(data ?? []));
  }, []);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.password.length < 8) return setError("Password must be at least 8 characters.");
    setBusy(true);
    setError("");
    const { data, error } = await createClient().auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: {
        data: {
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim(),
          id_number: form.id_number.trim(),
          department_id: form.department_id,
          program: form.program.trim(),
          group_members: cleanMembers(members),
        },
      },
    });
    setBusy(false);
    if (error) return setError(error.message);
    if (data.session) {
      router.replace("/dashboard");
      router.refresh();
    } else setDone(true);
  }

  if (done)
    return (
      <AuthFrame title="Check your email" subtitle="We sent a confirmation link. Open it, then sign in.">
        <Link href="/login" className="btn btn-primary w-full">Go to sign in</Link>
      </AuthFrame>
    );

  return (
    <AuthFrame title="Research group sign-up" subtitle="One account per group, made by the project manager. Advisers get their accounts from their department staff.">
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <p className="col-span-2 -mb-1 text-xs font-bold uppercase tracking-wide text-mute">Project manager (you)</p>
        <NameFields first={form.first_name} last={form.last_name}
          onFirst={(v) => setForm((f) => ({ ...f, first_name: v }))} onLast={(v) => setForm((f) => ({ ...f, last_name: v }))} />
        <div className="col-span-2">
          <label className="label">Student ID</label>
          <input required className="input" value={form.id_number} onChange={set("id_number")} placeholder="2023-00123" />
        </div>
        <div className="col-span-2">
          <label className="label">College</label>
          <select required className="input" value={form.department_id} onChange={(e) => setForm((f) => ({ ...f, department_id: e.target.value, program: "" }))}>
            <option value="">Choose your college…</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <div className="col-span-2">
          <label className="label">Program</label>
          <select required className="input" value={form.program} onChange={set("program")} disabled={!form.department_id}>
            <option value="">{form.department_id ? "Choose your program…" : "Choose a college first"}</option>
            {programs.filter((p) => p.department_id === form.department_id).map((p) => (
              <option key={p.id} value={p.code}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="col-span-2">
          <label className="label">Group members</label>
          <MembersInput value={members} onChange={setMembers} />
          <p className="mt-1 text-xs text-mute">You can edit this later on the My Adviser page.</p>
        </div>
        <div className="col-span-2">
          <label className="label">Email</label>
          <input required type="email" className="input" value={form.email} onChange={set("email")} autoComplete="email" />
        </div>
        <div className="col-span-2">
          <label className="label">Password</label>
          <input required type="password" className="input" value={form.password} onChange={set("password")} autoComplete="new-password" placeholder="At least 8 characters" />
        </div>
        {error && <p className="col-span-2 rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
        <button className="btn btn-primary col-span-2 py-2.5" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
        <p className="col-span-2 text-center text-sm text-ink-soft">
          Already registered? <Link href="/login" className="font-bold text-primary underline decoration-primary decoration-2 underline-offset-2">Sign in</Link>
        </p>
      </form>
    </AuthFrame>
  );
}
