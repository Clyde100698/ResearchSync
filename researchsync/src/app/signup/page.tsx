"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { AuthFrame } from "@/components/AuthFrame";
import { MembersInput, cleanMembers, type Member } from "@/components/Group";
import { NameFields } from "@/components/NameFields";

type CodeInfo = { program_code: string; program_name: string; college_code: string; college_name: string; coordinator_name: string | null };

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({ first_name: "", last_name: "", id_number: "", access_code: "", email: "", password: "", confirm: "" });
  const [codeInfo, setCodeInfo] = useState<CodeInfo | null>(null);
  const [codeError, setCodeError] = useState("");
  const [members, setMembers] = useState<Member[]>([{ first: "", last: "" }]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const cleanCode = form.access_code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  useEffect(() => {
    setCodeInfo(null);
    setCodeError("");
    if (cleanCode.length < 8) return;
    let live = true;
    createClient().rpc("check_access_code", { p_code: cleanCode }).then(({ data, error }) => {
      if (!live) return;
      const row = (data as CodeInfo[] | null)?.[0];
      if (row) setCodeInfo(row);
      else setCodeError(error ? error.message : "This code is not valid or sign-up for it is closed. Ask your program coordinator.");
    });
    return () => { live = false; };
  }, [cleanCode]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const mismatch = form.confirm.length > 0 && form.confirm !== form.password;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!codeInfo) return setError("Enter the access code of your class first.");
    if (form.password.length < 8) return setError("Password must be at least 8 characters.");
    if (form.password !== form.confirm) return setError("The passwords do not match.");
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
          access_code: cleanCode,
          group_members: cleanMembers(members),
        },
      },
    });
    setBusy(false);
    if (error) return setError(/database error/i.test(error.message) ? "Sign-up failed. Check that your access code is still valid." : error.message);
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
    <AuthFrame size="xl" title="Research group sign-up"
      subtitle="One account per group, made by the project manager. Advisers get their accounts from their department staff.">
      <form onSubmit={submit} className="grid gap-x-8 gap-y-3 md:grid-cols-2">
        {/* left: who you are and which class */}
        <div className="grid content-start grid-cols-2 gap-3">
          <p className="col-span-2 -mb-1 text-xs font-bold uppercase tracking-wide text-mute">Project manager (you)</p>
          <NameFields first={form.first_name} last={form.last_name}
            onFirst={(v) => setForm((f) => ({ ...f, first_name: v }))} onLast={(v) => setForm((f) => ({ ...f, last_name: v }))} />
          <div className="col-span-2">
            <label className="label">Student ID</label>
            <input required className="input" value={form.id_number} onChange={set("id_number")} placeholder="2023-00123" />
          </div>
          <div className="col-span-2">
            <label className="label">Class access code</label>
            <input required className="input font-mono uppercase tracking-widest" value={form.access_code} onChange={set("access_code")}
              placeholder="e.g. K7Q4-M9XT" maxLength={12} autoComplete="off" spellCheck={false} />
            {codeInfo ? (
              <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-primary/30 bg-primary-soft px-3 py-2 text-xs font-semibold text-primary">
                <CheckCircle2 size={14} className="mt-px shrink-0" />
                <span>
                  {codeInfo.program_name} ({codeInfo.program_code}) · {codeInfo.college_name}
                  <span className="block font-medium">{codeInfo.coordinator_name ? `Class of ${codeInfo.coordinator_name}` : "General code of the program"}</span>
                </span>
              </div>
            ) : codeError ? (
              <p className="mt-1 text-xs font-semibold text-danger">{codeError}</p>
            ) : (
              <p className="mt-1 text-xs text-mute">Get it from your program coordinator. It sets your college, program, and class.</p>
            )}
          </div>
        </div>

        {/* right: members and sign-in details */}
        <div className="grid content-start grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="label">Group members</label>
            <MembersInput value={members} onChange={setMembers} />
            <p className="mt-1 text-xs text-mute">You can edit this later on the My Adviser page.</p>
          </div>
          <div className="col-span-2">
            <label className="label">Email</label>
            <input required type="email" className="input" value={form.email} onChange={set("email")} autoComplete="email" />
          </div>
          <div>
            <label className="label">Password</label>
            <input required type="password" className="input" value={form.password} onChange={set("password")} autoComplete="new-password" placeholder="At least 8 characters" />
          </div>
          <div>
            <label className="label">Confirm password</label>
            <input required type="password" className={`input ${mismatch ? "border-red-400" : ""}`} value={form.confirm} onChange={set("confirm")}
              autoComplete="new-password" aria-invalid={mismatch} />
            {mismatch && <p className="mt-1 text-xs font-semibold text-danger">Passwords do not match.</p>}
          </div>
        </div>

        <div className="md:col-span-2">
          {error && <p className="mb-2 rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
            <p className="text-sm text-ink-soft">
              Already registered? <Link href="/login" className="font-bold text-primary underline decoration-primary decoration-2 underline-offset-2">Sign in</Link>
            </p>
            <button className="btn btn-primary w-full py-2.5 sm:w-64" disabled={busy || !codeInfo || mismatch}>{busy ? "Creating account…" : "Create account"}</button>
          </div>
        </div>
      </form>
    </AuthFrame>
  );
}
