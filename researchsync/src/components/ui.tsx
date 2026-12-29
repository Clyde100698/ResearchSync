"use client";

import { X } from "lucide-react";
import { useEffect } from "react";
import type { ProposalStatus, Role } from "@/lib/types";

export function PageHeader({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-gray-900">{title}</h1>
        {hint && <p className="mt-0.5 text-sm text-gray-500">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

const STATUS: Record<ProposalStatus, { label: string; cls: string }> = {
  pending: { label: "Waiting for adviser", cls: "bg-amber-100 text-amber-700" },
  needs_revision: { label: "Needs revision", cls: "bg-orange-100 text-orange-700" },
  approved: { label: "Approved", cls: "bg-green-100 text-green-700" },
  rejected: { label: "Not approved", cls: "bg-red-100 text-red-700" },
  withdrawn: { label: "Withdrawn", cls: "bg-gray-100 text-gray-600" },
};

export function StatusChip({ status }: { status: ProposalStatus }) {
  const s = STATUS[status];
  return <span className={`chip ${s.cls}`}>{s.label}</span>;
}

export const statusLabel = (s: ProposalStatus) => STATUS[s].label;

const ROLE: Record<Role, { label: string; cls: string }> = {
  student: { label: "Student", cls: "bg-teal-100 text-teal-700" },
  adviser: { label: "Adviser", cls: "bg-emerald-100 text-emerald-800" },
  coordinator: { label: "Program Coordinator", cls: "bg-green-200 text-green-900" },
  staff: { label: "Department Staff", cls: "bg-teal-100 text-teal-800" },
  research_office: { label: "RDEC", cls: "bg-lime-100 text-lime-800" },
};

export function RoleChip({ role }: { role: Role }) {
  return <span className={`chip ${ROLE[role].cls}`}>{ROLE[role].label}</span>;
}

export const roleLabel = (r: Role) => ROLE[r].label;

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-gray-900/40 p-4 pt-[8vh]" onClick={onClose}>
      <div className={`animate-scale-in w-full rounded-xl border border-gray-200 bg-white shadow-xl ${wide ? "max-w-3xl" : "max-w-lg"}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-5 py-3.5">
          <h2 className="text-base leading-tight font-bold text-gray-900">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-5">
        {children}
        </div>
      </div>
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center">
      <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary">{icon}</div>
      <p className="text-base font-bold text-gray-900">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-gray-500">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">{children}</p>;
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-gray-500">
      <span className="h-5 w-5 animate-spin rounded-full border border-primary border-t-transparent" />
      {label}
    </div>
  );
}

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join("") || "?"
  );
}

export function Avatar({ name, size = 32, tone = "bg-emerald-100 text-emerald-800" }: { name: string; size?: number; tone?: string }) {
  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-full font-semibold ${tone}`}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

export function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

const REQ: Record<string, { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "bg-amber-100 text-amber-700" },
  accepted: { label: "Accepted", cls: "bg-green-100 text-green-700" },
  declined: { label: "Declined", cls: "bg-red-100 text-red-700" },
  cancelled: { label: "Cancelled", cls: "bg-gray-100 text-gray-600" },
};

export function RequestChip({ status }: { status: string }) {
  const s = REQ[status] ?? REQ.cancelled;
  return <span className={`chip ${s.cls}`}>{s.label}</span>;
}

/** "3 of 5 advisees" load bar for an adviser. */
export function LoadBar({ count, max, accepting = true }: { count: number; max: number; accepting?: boolean }) {
  const full = count >= max;
  const pctUsed = max > 0 ? Math.min(100, (count / max) * 100) : 100;
  return (
    <div className="min-w-[120px]">
      <div className="flex items-center justify-between text-[11px] font-semibold">
        <span className="text-gray-700">{count} / {max} advisees</span>
        <span className={!accepting ? "text-gray-500" : full ? "text-red-600" : "text-primary"}>
          {!accepting ? "Not accepting" : full ? "Full" : `${max - count} open`}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div className={`h-full ${full ? "bg-red-500" : "bg-primary"}`} style={{ width: `${pctUsed}%` }} />
      </div>
    </div>
  );
}
