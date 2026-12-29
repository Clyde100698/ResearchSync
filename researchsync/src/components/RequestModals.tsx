"use client";

import { useState } from "react";
import { useSession } from "./SessionProvider";
import { ErrorNote, LoadBar, Modal } from "./ui";
import type { AdviserRequest, DirectoryEntry } from "@/lib/types";

export function AnswerModal({ r, accept, name, onClose, onDone }: { r: AdviserRequest; accept: boolean; name: string; onClose: () => void; onDone: () => void }) {
  const { supabase } = useSession();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal open onClose={onClose} title={accept ? `Accept ${name}?` : `Decline ${name}?`}>
      <p className="mb-3 text-sm text-gray-600">
        {accept ? "The student becomes your advisee and can start submitting titles to you." : "The student can then apply to another adviser."}
      </p>
      <label className="label">{accept ? "Welcome message (optional)" : "Reason (shown to the student)"}</label>
      <textarea rows={3} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className={`btn ${accept ? "btn-primary" : "btn-danger"}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const { error } = await supabase.rpc("respond_to_application", { p_request: r.id, p_accept: accept, p_note: note.trim() });
            setBusy(false);
            if (error) setError(error.message);
            else onDone();
          }}
        >
          {accept ? "Accept advisee" : "Decline"}
        </button>
      </div>
    </Modal>
  );
}

/** Choose an adviser with open slots. */
function AdviserPicker({ options, value, onChange, exclude }: { options: DirectoryEntry[]; value: string; onChange: (id: string) => void; exclude?: string | null }) {
  const list = options.filter((d) => d.id !== exclude && d.is_active);
  if (!list.length) return <p className="text-sm text-gray-500">No advisers in this college yet.</p>;
  return (
    <div className="max-h-72 space-y-2 overflow-y-auto">
      {list.map((d) => {
        const open = d.advising_active && d.advisee_count < d.max_advisees;
        return (
          <button
            key={d.id}
            type="button"
            disabled={!open}
            onClick={() => onChange(d.id)}
            className={`flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition ${
              value === d.id ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "border-gray-200 bg-white hover:bg-gray-50"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{d.full_name}{d.role === "coordinator" && <span className="ml-1 text-xs text-gray-500">(Coordinator)</span>}</p>
            </div>
            <LoadBar count={d.advisee_count} max={d.max_advisees} accepting={d.advising_active} />
          </button>
        );
      })}
    </div>
  );
}

/** Coordinator sets or changes a student's adviser directly. Titles carry over. */
export function AssignAdviserModal({
  studentId, studentName, currentAdviserId, titleCount, options, onClose, onDone,
}: {
  studentId: string; studentName: string; currentAdviserId: string | null; titleCount: number;
  options: DirectoryEntry[]; onClose: () => void; onDone: () => void;
}) {
  const { supabase } = useSession();
  const [pick, setPick] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changing = !!currentAdviserId;
  return (
    <Modal open onClose={onClose} title={`${changing ? "Change" : "Assign"} adviser — ${studentName}`}>
      <AdviserPicker options={options} value={pick} onChange={setPick} exclude={currentAdviserId} />
      {changing && (
        <>
          <label className="label mt-4">Reason for the change</label>
          <textarea rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Adviser on study leave" />
          <p className="mt-2 rounded-lg bg-primary/5 p-2.5 text-xs text-gray-700">
            <b>Carry over:</b> {titleCount} title{titleCount === 1 ? "" : "s"} with all versions and feedback will move to the new adviser.
            The old conversation becomes read-only.
          </p>
        </>
      )}
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className="btn btn-primary"
          disabled={busy || !pick || (changing && reason.trim().length < 5)}
          onClick={async () => {
            setBusy(true);
            const { error } = await supabase.rpc("change_adviser", { p_student: studentId, p_new_adviser: pick, p_reason: reason.trim() });
            setBusy(false);
            if (error) setError(error.message);
            else onDone();
          }}
        >
          {changing ? "Change and carry over" : "Assign adviser"}
        </button>
      </div>
    </Modal>
  );
}

/** Coordinator approves or declines a student's change-of-adviser request. */
export function DecideChangeModal({
  r, approve, studentName, titleCount, options, onClose, onDone,
}: {
  r: AdviserRequest; approve: boolean; studentName: string; titleCount: number;
  options: DirectoryEntry[]; onClose: () => void; onDone: () => void;
}) {
  const { supabase } = useSession();
  const [pick, setPick] = useState(r.requested_adviser_id ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal open onClose={onClose} title={`${approve ? "Approve" : "Decline"} change of adviser — ${studentName}`}>
      <p className="mb-3 rounded-lg bg-gray-50 p-3 text-sm">“{r.reason}”</p>
      {approve && (
        <>
          <p className="label">New adviser {r.requested_adviser_id && <span className="font-normal text-gray-500">(student’s preference is pre-selected)</span>}</p>
          <AdviserPicker options={options} value={pick} onChange={setPick} exclude={r.current_adviser_id} />
          <p className="mt-2 rounded-lg bg-primary/5 p-2.5 text-xs text-gray-700">
            <b>Carry over:</b> {titleCount} title{titleCount === 1 ? "" : "s"} with all versions and feedback will move to the new adviser.
          </p>
        </>
      )}
      <label className="label mt-3">{approve ? "Note (optional)" : "Reason (shown to the student)"}</label>
      <textarea rows={2} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className={`btn ${approve ? "btn-primary" : "btn-danger"}`}
          disabled={busy || (approve ? !pick : !note.trim())}
          onClick={async () => {
            setBusy(true);
            const { error } = await supabase.rpc("decide_adviser_change", {
              p_request: r.id, p_approve: approve, p_new_adviser: approve ? pick : null, p_note: note.trim(),
            });
            setBusy(false);
            if (error) setError(error.message);
            else onDone();
          }}
        >
          {approve ? "Approve and carry over" : "Decline request"}
        </button>
      </div>
    </Modal>
  );
}
