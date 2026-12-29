"use client";

import { useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import Papa from "papaparse";
import { readSheet } from "read-excel-file/browser";
import { useSession } from "./SessionProvider";
import { ErrorNote, Modal } from "./ui";
import { embed, toPgVector } from "@/lib/ai/embedder";

type Row = { title: string; abstract: string; authors: string; year: string; department: string; program: string; keywords: string[] };

const ALIASES: Record<keyof Row, string[]> = {
  title: ["title", "research title", "study title", "thesis title"],
  abstract: ["abstract", "summary"],
  authors: ["authors", "author", "researchers", "researcher", "proponents", "proponent"],
  year: ["year", "school year", "sy", "year completed", "date"],
  department: ["department", "college", "dept", "department code", "college code"],
  program: ["program", "course", "degree"],
  keywords: ["keywords", "keyword", "tags"],
};

function normalize(records: Record<string, unknown>[]): Row[] {
  if (!records.length) return [];
  const headers = Object.keys(records[0]);
  const find = (k: keyof Row) => headers.find((h) => ALIASES[k].includes(h.trim().toLowerCase()));
  const col = Object.fromEntries((Object.keys(ALIASES) as (keyof Row)[]).map((k) => [k, find(k)])) as Record<keyof Row, string | undefined>;
  const val = (r: Record<string, unknown>, k: keyof Row) => (col[k] ? String(r[col[k]!] ?? "").trim() : "");
  return records
    .map((r) => ({
      title: val(r, "title").replace(/\s+/g, " "),
      abstract: val(r, "abstract"),
      authors: val(r, "authors"),
      year: (val(r, "year").match(/(19|20)\d{2}/) ?? [""])[0],
      department: val(r, "department"),
      program: val(r, "program"),
      keywords: val(r, "keywords").split(/[,;]/).map((s) => s.trim()).filter(Boolean),
    }))
    .filter((r) => r.title.length > 4);
}

async function parse(file: File): Promise<Row[]> {
  if (/\.xlsx$/i.test(file.name)) {
    const sheet = await readSheet(file);
    const [head = [], ...body] = sheet;
    const headers = head.map((h) => String(h ?? ""));
    return normalize(body.map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""]))));
  }
  const text = await file.text();
  const res = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: true });
  return normalize(res.data);
}

export function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { supabase, profile, departments } = useSession();
  const myCollege = departments.find((d) => d.id === profile.department_id);
  // rows of a whole-campus file that belong to the staff's college (rows without a college count as theirs)
  const isMine = (r: Row) =>
    !r.department || !myCollege ||
    r.department.trim().toUpperCase() === myCollege.code.toUpperCase() ||
    r.department.trim().toLowerCase() === myCollege.name.toLowerCase();
  const [allRows, setAllRows] = useState<Row[] | null>(null);
  const rows = allRows ? allRows.filter(isMine) : null;
  const otherColleges = (allRows?.length ?? 0) - (rows?.length ?? 0);
  const [fileName, setFileName] = useState("");
  const [progress, setProgress] = useState<{ done: number; added: number } | null>(null);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState<number | null>(null);

  async function pick(file?: File) {
    if (!file) return;
    setError("");
    setFileName(file.name);
    try {
      const r = await parse(file);
      if (!r.length) setError("No rows with a “Title” column were found. Download the template to see the expected columns.");
      else if (!r.some(isMine)) setError(`None of the rows belong to ${myCollege?.code ?? "your college"}. Check the department/college column.`);
      setAllRows(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the file");
    }
  }

  async function run() {
    if (!rows) return;
    setError("");
    setProgress({ done: 0, added: 0 });
    let added = 0;
    try {
      for (let i = 0; i < rows.length; i += 40) {
        const batch = rows.slice(i, i + 40);
        const vecs = await embed(batch.map((b) => b.title));
        const payload = batch.map((b, j) => ({ ...b, embedding: toPgVector(vecs[j]) }));
        const { data, error } = await supabase.rpc("import_titles", { p_rows: payload });
        if (error) throw error;
        added += Number(data ?? 0);
        setProgress({ done: Math.min(i + 40, rows.length), added });
      }
      setFinished(added);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
    }
  }

  function template() {
    const csv =
      "title,abstract,authors,year,department,program,keywords\r\n" +
      '"Web-Based Library Management System for CPSU Main Campus","This study developed…","Dela Cruz, J.; Santos, M.",2024,CCS,BSIT,"library, web-based"\r\n';
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "researchsync-import-template.csv";
    a.click();
  }

  return (
    <Modal open onClose={onClose} title="Import research data bank" wide>
      {finished != null ? (
        <div className="text-center">
          <p className="text-2xl font-bold text-primary">{finished} studies added</p>
          <p className="mt-1 text-sm text-ink-soft">{(rows?.length ?? 0) - finished} rows were skipped because the same title already exists.</p>
          <button className="btn btn-primary mt-5" onClick={onClose}>Done</button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">
            Upload an Excel (.xlsx) or CSV file. Required column: <b>title</b>. Optional: abstract, authors, year, department (code like CCS or full name), program, keywords.
            Studies are filed under <b>{myCollege?.code ?? "your college"}</b>. If the file has a department column, only {myCollege?.code ?? "your college"}&apos;s rows
            (and rows with no department) are imported, so the whole-campus data bank can be uploaded as is.
            The AI reads each title and stores its meaning so the title checker can find similar studies.
          </p>
          <div className="flex flex-wrap gap-2">
            <label className="btn btn-primary cursor-pointer">
              <FileSpreadsheet size={15} /> {fileName ? "Choose another file" : "Choose file"}
              <input type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            <button className="btn btn-ghost" onClick={template}><Download size={15} /> Template</button>
          </div>
          <ErrorNote>{error}</ErrorNote>
          {rows && rows.length > 0 && (
            <>
              <div className="overflow-hidden rounded-lg border border-gray-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-paper">
                    <tr><th className="p-2">Title</th><th className="p-2">Year</th><th className="p-2">College</th><th className="p-2">Abstract</th></tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((r, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className="p-2 font-semibold">{r.title}</td>
                        <td className="p-2">{r.year || "—"}</td>
                        <td className="p-2">{r.department || "—"}</td>
                        <td className="p-2">{r.abstract ? "✓" : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm font-semibold">
                {rows.length} {myCollege?.code} rows found in {fileName}{rows.length > 5 && " (first 5 shown)"}.
                {otherColleges > 0 && <span className="font-normal text-mute"> {otherColleges} rows of other colleges are left for their own staff.</span>}
              </p>
              {progress && (
                <div>
                  <div className="h-3 overflow-hidden rounded-full border border-gray-200 bg-paper">
                    <div className="h-full bg-primary transition-all" style={{ width: `${(progress.done / rows.length) * 100}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-mute">AI processed {progress.done} of {rows.length} · {progress.added} added</p>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
                <button className="btn btn-primary" onClick={run} disabled={!!progress && !error}>Import {rows.length} studies</button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
