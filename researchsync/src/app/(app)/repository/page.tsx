"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, Cpu, Database, FileUp, Pencil, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { useSession } from "@/components/SessionProvider";
import { AbstractModal } from "@/components/AbstractModal";
import { ImportModal } from "@/components/ImportModal";
import { Empty, ErrorNote, Modal, PageHeader, Spinner } from "@/components/ui";
import { embed, toPgVector } from "@/lib/ai/embedder";
import type { Match, ResearchTitle } from "@/lib/types";

const PAGE = 20;
type Row = ResearchTitle & { score?: number };

export default function RepositoryPage() {
  const { profile, supabase, departments, deptName } = useSession();
  const isStaff = profile.role === "staff";
  const canManage = isStaff;
  const canEdit = (r: { department_id: string | null }) => isStaff && r.department_id === profile.department_id;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [smart, setSmart] = useState(false);
  const [dept, setDept] = useState("");
  const [year, setYear] = useState("");
  const [abstractId, setAbstractId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partial<ResearchTitle> | null>(null);
  const [importing, setImporting] = useState(false);
  const [missingVectors, setMissingVectors] = useState(0);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRows(null);
    setError("");
    if (smart && applied) {
      try {
        const [vec] = await embed([applied]);
        const { data, error } = await supabase.rpc("match_titles", { query_embedding: toPgVector(vec), query_text: applied, match_count: 30 });
        if (error) throw error;
        const list = ((data ?? []) as Match[]).map((m) => ({
          id: m.id, title: m.title, abstract: m.abstract, authors: m.authors, year: m.year, program: m.program,
          department_id: departments.find((d) => d.name === m.department)?.id ?? null, keywords: [], created_at: "", score: Number(m.score),
        }));
        setRows(list.filter((r) => (!dept || r.department_id === dept) && (!year || String(r.year) === year)));
        setTotal(list.length);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Search failed");
        setRows([]);
      }
      return;
    }
    let query = supabase
      .from("research_titles")
      .select("id,title,abstract,authors,year,department_id,program,keywords,created_at", { count: "exact" })
      .order("year", { ascending: false, nullsFirst: false })
      .order("title")
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (applied) {
      const like = `%${applied.replace(/[%,()]/g, " ")}%`;
      query = query.or(`title.ilike.${like},authors.ilike.${like},abstract.ilike.${like}`);
    }
    if (dept) query = query.eq("department_id", dept);
    if (year) query = query.eq("year", Number(year));
    const { data, count, error } = await query;
    if (error) setError(error.message);
    setRows((data ?? []) as Row[]);
    setTotal(count ?? 0);
  }, [supabase, applied, smart, dept, year, page, departments]);

  useEffect(() => {
    // fetch on mount / filter change; state is set after the request resolves
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const countMissing = useCallback(() => {
    if (!canManage) return;
    let qy = supabase
      .from("research_titles")
      .select("id", { count: "exact", head: true })
      .is("embedding", null);
    if (isStaff) qy = qy.eq("department_id", profile.department_id!);
    qy.then(({ count }) => setMissingVectors(count ?? 0));
  }, [supabase, canManage, isStaff, profile.department_id]);
  useEffect(countMissing, [countMissing]);

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <>
      <PageHeader
        title="Research Repository"
        hint="Previous research studies of CPSU Main Campus. Only abstracts can be viewed."
        action={
          canManage && (
            <div className="flex gap-2">
              <button className="btn btn-ghost" onClick={() => setImporting(true)}><FileUp size={15} /> Import Excel/CSV</button>
              <button className="btn btn-primary" onClick={() => setEditing({ title: "", abstract: "", authors: "", keywords: [] })}><Plus size={15} /> Add study</button>
            </div>
          )
        }
      />

      {canManage && missingVectors > 0 && (
        <VectorBackfill count={missingVectors} onDone={() => { countMissing(); load(); }} />
      )}

      <form
        className="card mb-5 grid gap-3 p-4 md:grid-cols-[1fr_200px_110px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setApplied(q.trim());
        }}
      >
        <div className="relative">
          <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-mute" />
          <input className="input pl-9" placeholder={smart ? "Describe a topic, e.g. “monitoring of student attendance”" : "Search title, author, or abstract"} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input" value={dept} onChange={(e) => { setDept(e.target.value); setPage(0); }}>
          <option value="">All colleges</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}
        </select>
        <input className="input" placeholder="Year" inputMode="numeric" value={year} onChange={(e) => { setYear(e.target.value.replace(/\D/g, "").slice(0, 4)); setPage(0); }} />
        <div className="flex gap-2">
          <button type="button" onClick={() => setSmart((s) => !s)} className={`btn ${smart ? "btn-primary" : "btn-ghost"}`} title="Search by meaning using the AI">
            <Sparkles size={15} /> AI search
          </button>
          <button className="btn btn-primary">Search</button>
        </div>
      </form>

      <ErrorNote>{error}</ErrorNote>

      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Empty icon={<Database size={20} />} title="No studies found" text={canManage ? "Add studies one by one or import your data bank from Excel/CSV." : "Try other words, or switch on AI search."} />
      ) : (
        <>
          <p className="mb-2 text-xs font-semibold text-mute">{smart && applied ? `${rows.length} closest by meaning` : `${total.toLocaleString()} studies`}</p>
          <div className="grid gap-3">
            {rows.map((r) => (
              <article key={r.id} className="card flex gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap gap-1.5">
                    {r.year && <span className="chip bg-primary-soft">{r.year}</span>}
                    {r.program && <span className="chip bg-sky">{r.program}</span>}
                    {r.department_id && <span className="chip bg-card">{departments.find((d) => d.id === r.department_id)?.code ?? deptName(r.department_id)}</span>}
                  </div>
                  <h3 className="text-[17px] font-bold leading-snug">{r.title}</h3>
                  {r.authors && <p className="mt-0.5 text-xs text-mute">{r.authors}</p>}
                  <p className="mt-1.5 line-clamp-2 text-sm text-ink-soft">{r.abstract || "No abstract on file."}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className="btn btn-ghost btn-sm" onClick={() => setAbstractId(r.id)}><BookOpen size={13} /> Read abstract</button>
                    {canEdit(r) && (
                      <button className="btn btn-ghost btn-sm" onClick={async () => {
                        const { data } = await supabase.from("research_titles").select("id,title,abstract,authors,year,department_id,program,keywords,created_at").eq("id", r.id).single();
                        setEditing(data as ResearchTitle);
                      }}><Pencil size={13} /> Edit</button>
                    )}
                  </div>
                </div>
                {r.score != null && (
                  <div className="text-right">
                    <p className="text-2xl font-bold text-primary">{Math.round(r.score * 100)}%</p>
                    <p className="text-[10px] font-bold uppercase text-mute">match</p>
                  </div>
                )}
              </article>
            ))}
          </div>
          {!(smart && applied) && pages > 1 && (
            <div className="mt-5 flex items-center justify-center gap-3">
              <button className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span className="text-sm font-semibold">Page {page + 1} of {pages}</span>
              <button className="btn btn-ghost btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      <AbstractModal id={abstractId} onClose={() => setAbstractId(null)} />
      {editing && <EditStudy item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); countMissing(); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={() => { load(); countMissing(); }} />}
    </>
  );
}

function EditStudy({ item, onClose, onSaved }: { item: Partial<ResearchTitle>; onClose: () => void; onSaved: () => void }) {
  const { supabase, departments, programs, profile } = useSession();
  const [f, setF] = useState({
    title: item.title ?? "",
    abstract: item.abstract ?? "",
    authors: item.authors ?? "",
    year: item.year ? String(item.year) : "",
    department_id: item.department_id ?? (profile.role === "staff" ? profile.department_id ?? "" : ""),
    program: item.program ?? "",
    keywords: (item.keywords ?? []).join(", "),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function save() {
    if (f.title.trim().length < 5) return setError("Title is required.");
    setBusy(true);
    setError("");
    try {
      const titleChanged = f.title.trim() !== (item.title ?? "");
      const payload: Record<string, unknown> = {
        title: f.title.trim(),
        abstract: f.abstract.trim(),
        authors: f.authors.trim(),
        year: f.year ? Number(f.year) : null,
        department_id: f.department_id || null,
        program: f.program.trim() || null,
        keywords: f.keywords.split(/[,;]/).map((k) => k.trim()).filter(Boolean),
      };
      if (!item.id || titleChanged) {
        const [vec] = await embed([f.title.trim()]);
        payload.embedding = toPgVector(vec);
      }
      const res = item.id
        ? await supabase.from("research_titles").update(payload).eq("id", item.id)
        : await supabase.from("research_titles").insert({ ...payload, created_by: profile.id });
      if (res.error) throw res.error;
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    const { error } = await supabase.from("research_titles").delete().eq("id", item.id!);
    setBusy(false);
    if (error) return setError(error.message);
    onSaved();
  }

  return (
    <Modal open onClose={onClose} title={item.id ? "Edit study" : "Add a study"} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label">Title</label><textarea rows={2} className="input resize-none" value={f.title} onChange={set("title")} /></div>
        <div className="sm:col-span-2"><label className="label">Researchers</label><input className="input" value={f.authors} onChange={set("authors")} placeholder="Dela Cruz, J.; Santos, M." /></div>
        <div><label className="label">College</label>
          <select className="input" disabled={profile.role === "staff"} value={f.department_id} onChange={set("department_id")}>
            <option value="">—</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Program</label>
            <select className="input" value={f.program} onChange={set("program")}>
              <option value="">—</option>
              {f.program && !programs.some((p) => p.code === f.program) && <option value={f.program}>{f.program}</option>}
              {programs.filter((p) => !f.department_id || p.department_id === f.department_id).map((p) => <option key={p.id} value={p.code}>{p.code}</option>)}
            </select>
          </div>
          <div><label className="label">Year</label><input className="input" inputMode="numeric" value={f.year} onChange={(e) => setF((x) => ({ ...x, year: e.target.value.replace(/\D/g, "").slice(0, 4) }))} /></div>
        </div>
        <div className="sm:col-span-2"><label className="label">Abstract</label><textarea rows={8} className="input" value={f.abstract} onChange={set("abstract")} /></div>
        <div className="sm:col-span-2"><label className="label">Keywords (comma separated)</label><input className="input" value={f.keywords} onChange={set("keywords")} /></div>
      </div>
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex items-center justify-between gap-2">
        {item.id ? (
          confirmDel ? (
            <span className="flex items-center gap-2 text-sm font-semibold">Delete permanently?
              <button className="btn btn-danger btn-sm" onClick={remove} disabled={busy}>Yes, delete</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmDel(false)}>No</button>
            </span>
          ) : (
            <button className="btn btn-ghost btn-sm text-danger" onClick={() => setConfirmDel(true)}><Trash2 size={13} /> Delete</button>
          )
        ) : <span />}
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </Modal>
  );
}

function VectorBackfill({ count, onDone }: { count: number; onDone: () => void }) {
  const { supabase, profile } = useSession();
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setDone(0);
    setError("");
    try {
      let processed = 0;
      for (;;) {
        const { data } = await supabase.from("research_titles").select("id,title").is("embedding", null).eq("department_id", profile.department_id!).limit(32);
        if (!data?.length) break;
        const vecs = await embed(data.map((d) => d.title));
        for (let i = 0; i < data.length; i++) {
          const { error } = await supabase.from("research_titles").update({ embedding: toPgVector(vecs[i]) }).eq("id", data[i].id);
          if (error) throw error;
        }
        processed += data.length;
        setDone(processed);
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <div className="card mb-5 flex flex-wrap items-center gap-3 border-amber-300 bg-primary-soft p-4">
      <Cpu size={20} />
      <p className="flex-1 text-sm">
        <b>{count} studies</b> have no AI vector yet, so the title checker cannot match them.
        {done != null && <span className="ml-1 font-semibold">Processed {done}…</span>}
      </p>
      {error && <span className="text-sm font-semibold text-danger">{error}</span>}
      <button className="btn btn-primary btn-sm" onClick={run} disabled={done != null && !error}>Generate AI vectors</button>
    </div>
  );
}
