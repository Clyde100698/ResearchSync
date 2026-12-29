"use client";

import { useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/SessionProvider";
import { ErrorNote, PageHeader } from "@/components/ui";
import { useThresholds } from "@/lib/useThresholds";

export default function SettingsPage() {
  const { profile, supabase, departments, programs } = useSession();
  const router = useRouter();
  const t = useThresholds();
  const [edited, setVals] = useState<{ duplicate: number; similar: number; related: number } | null>(null);
  const vals = edited ?? {
    duplicate: Math.round(t.duplicate_threshold * 100),
    similar: Math.round(t.similar_threshold * 100),
    related: Math.round(t.related_threshold * 100),
  };
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [dept, setDept] = useState({ code: "", name: "" });
  const [prog, setProg] = useState({ department_id: "", code: "", name: "" });

  if (profile.role !== "research_office") return <p>Not allowed.</p>;

  async function saveThresholds() {
    setError("");
    setMsg("");
    if (!(vals.duplicate > vals.similar && vals.similar > vals.related && vals.related > 0 && vals.duplicate <= 100))
      return setError("Levels must go down in order: Possible duplicate > Highly similar > Related > 0.");
    const { error } = await supabase
      .from("settings")
      .update({ duplicate_threshold: vals.duplicate / 100, similar_threshold: vals.similar / 100, related_threshold: vals.related / 100 })
      .eq("id", 1);
    if (error) setError(error.message);
    else setMsg("Saved. New checks will use these levels.");
  }

  async function addDept() {
    if (!dept.code.trim() || !dept.name.trim()) return;
    const { error } = await supabase.from("departments").insert({ code: dept.code.trim().toUpperCase(), name: dept.name.trim() });
    if (error) return setError(error.message);
    setDept({ code: "", name: "" });
    router.refresh();
  }

  async function addProgram() {
    if (!prog.department_id || !prog.code.trim() || !prog.name.trim()) return;
    const { error } = await supabase.from("programs").insert({ department_id: prog.department_id, code: prog.code.trim(), name: prog.name.trim() });
    if (error) return setError(error.message);
    setProg({ ...prog, code: "", name: "" });
    router.refresh();
  }

  async function removeProgram(id: string) {
    const { error } = await supabase.from("programs").delete().eq("id", id);
    if (error) return setError(error.message);
    router.refresh();
  }

  async function removeDept(id: string) {
    const { error } = await supabase.from("departments").delete().eq("id", id);
    if (error) return setError(error.message);
    router.refresh();
  }

  const row = (key: keyof typeof vals, label: string, chip: string, text: string) => (
    <div className="flex items-center gap-3">
      <span className={`chip w-40 justify-center ${chip}`}>{label}</span>
      <span className="text-sm text-ink-soft">at</span>
      <input type="number" min={1} max={100} className="input w-24 text-center font-mono" value={vals[key]} onChange={(e) => setVals({ ...vals, [key]: Number(e.target.value) })} />
      <span className="text-sm text-ink-soft">% and above · {text}</span>
    </div>
  );

  return (
    <>
      <PageHeader title="Settings" hint="Fine-tune how the AI labels similarity, and manage the list of colleges and programs." />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="h-display text-lg">AI similarity levels</h2>
          <p className="mb-4 text-sm text-ink-soft">The highest match score decides the label shown to students and advisers.</p>
          <div className="space-y-3">
            {row("duplicate", "Possible duplicate", "bg-red-100 text-red-700", "almost the same study")}
            {row("similar", "Highly similar", "bg-warn", "very close topic")}
            {row("related", "Related", "bg-sky", "same general topic")}
            <p className="text-sm text-ink-soft">Below {vals.related}% → <span className="chip bg-mint">Unique</span></p>
          </div>
          <div className="mt-4 space-y-2">
            <ErrorNote>{error}</ErrorNote>
            {msg && <p className="text-sm font-semibold text-primary">{msg}</p>}
            <button className="btn btn-primary" onClick={saveThresholds}><Save size={15} /> Save levels</button>
          </div>
        </section>
        <section className="card p-5">
          <h2 className="h-display text-lg">Colleges and Programs</h2>
          <p className="mb-4 text-sm text-ink-soft">Used for sign-up, adviser matching, and repository filters.</p>
          <ul className="mb-4 divide-y divide-gray-100">
            {departments.map((d) => (
              <li key={d.id} className="py-2.5">
                <div className="flex items-center gap-3">
                  <span className="chip w-16 justify-center bg-primary-soft text-primary">{d.code}</span>
                  <span className="flex-1 text-sm font-semibold">{d.name}</span>
                  <button className="text-mute hover:text-danger" onClick={() => removeDept(d.id)} aria-label={`Remove ${d.name}`}><Trash2 size={15} /></button>
                </div>
                <div className="mt-1.5 ml-[76px] flex flex-wrap gap-1.5">
                  {programs.filter((p) => p.department_id === d.id).map((p) => (
                    <span key={p.id} title={p.name} className="group inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                      {p.code}
                      <button onClick={() => removeProgram(p.id)} className="text-gray-400 hover:text-red-600" aria-label={`Remove ${p.name}`}>×</button>
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <div className="mb-3 grid grid-cols-[110px_90px_1fr_auto] gap-2">
            <select className="input" value={prog.department_id} onChange={(e) => setProg({ ...prog, department_id: e.target.value })}>
              <option value="">College</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
            </select>
            <input className="input" placeholder="Code" value={prog.code} onChange={(e) => setProg({ ...prog, code: e.target.value })} />
            <input className="input" placeholder="Program name" value={prog.name} onChange={(e) => setProg({ ...prog, name: e.target.value })} />
            <button className="btn btn-primary" onClick={addProgram} aria-label="Add program"><Plus size={15} /></button>
          </div>
          <div className="flex gap-2">
            <input className="input w-24" placeholder="Code" value={dept.code} onChange={(e) => setDept({ ...dept, code: e.target.value })} />
            <input className="input" placeholder="College name" value={dept.name} onChange={(e) => setDept({ ...dept, name: e.target.value })} />
            <button className="btn btn-primary" onClick={addDept}><Plus size={15} /></button>
          </div>
        </section>
      </div>
    </>
  );
}

