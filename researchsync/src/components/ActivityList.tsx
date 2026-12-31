"use client";

import { useEffect } from "react";
import {
  KeyRound,
  ArrowLeftRight,
  GraduationCap,
  BookOpen,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  UserMinus,
  UserX,
  CheckCircle2,
  Database,
  FilePlus2,
  FileX2,
  MessageSquareText,
  PencilLine,
  RotateCcw,
  ScanSearch,
  UserCog,
  UserPlus,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useSession } from "./SessionProvider";
import { fmtDate, timeAgo } from "./ui";
import type { ActivityEntry } from "@/lib/types";

export const ACTIONS: Record<string, { label: string; icon: LucideIcon; cls: string }> = {
  title_checked: { label: "AI title check", icon: ScanSearch, cls: "bg-sky" },
  proposal_submitted: { label: "Title submitted", icon: FilePlus2, cls: "bg-primary-100" },
  proposal_revised: { label: "Title revised", icon: PencilLine, cls: "bg-primary-soft" },
  proposal_approved: { label: "Approved", icon: CheckCircle2, cls: "bg-mint" },
  proposal_needs_revision: { label: "Revision requested", icon: RotateCcw, cls: "bg-warn" },
  proposal_rejected: { label: "Not approved", icon: FileX2, cls: "bg-red-100 text-red-700" },
  proposal_withdrawn: { label: "Withdrawn", icon: Undo2, cls: "bg-line" },
  message_sent: { label: "Message", icon: MessageSquareText, cls: "bg-card" },
  abstract_viewed: { label: "Abstract viewed", icon: BookOpen, cls: "bg-card" },
  adviser_assigned: { label: "Adviser assigned", icon: UserPlus, cls: "bg-sky" },
  adviser_updated: { label: "Adviser changed", icon: UserCog, cls: "bg-sky" },
  account_updated: { label: "Account updated", icon: UserCog, cls: "bg-line" },
  adviser_application_sent: { label: "Applied to adviser", icon: Send, cls: "bg-sky" },
  adviser_application_accepted: { label: "Application accepted", icon: UserPlus, cls: "bg-mint" },
  adviser_application_declined: { label: "Application declined", icon: UserX, cls: "bg-warn" },
  adviser_request_cancelled: { label: "Request cancelled", icon: Undo2, cls: "bg-line" },
  adviser_change_requested: { label: "Adviser change requested", icon: ArrowLeftRight, cls: "bg-warn" },
  adviser_change_approved: { label: "Adviser change approved", icon: ArrowLeftRight, cls: "bg-mint" },
  adviser_change_declined: { label: "Adviser change declined", icon: ArrowLeftRight, cls: "bg-danger-soft" },
  adviser_changed: { label: "Adviser changed (titles carried over)", icon: ArrowLeftRight, cls: "bg-sky" },
  adviser_removed: { label: "Adviser removed", icon: UserMinus, cls: "bg-danger-soft" },
  access_code_changed: { label: "Access code changed", icon: KeyRound, cls: "bg-line" },
  program_changed: { label: "Group moved to another program", icon: ArrowLeftRight, cls: "bg-sky" },
  class_changed: { label: "Group moved to another class", icon: ArrowLeftRight, cls: "bg-sky" },
  coordinator_assigned: { label: "Program coordinator added", icon: ShieldCheck, cls: "bg-primary-100" },
  group_completed: { label: "Research completed", icon: GraduationCap, cls: "bg-mint" },
  group_reopened: { label: "Group reopened", icon: RotateCcw, cls: "bg-warn" },
  coordinator_removed: { label: "Program coordinator removed", icon: ShieldCheck, cls: "bg-line" },
  advising_updated: { label: "Advising settings", icon: SlidersHorizontal, cls: "bg-line" },
  repository_added: { label: "Study added", icon: Database, cls: "bg-mint" },
  repository_updated: { label: "Study updated", icon: Database, cls: "bg-mint" },
  repository_deleted: { label: "Study removed", icon: Database, cls: "bg-danger-soft" },
  repository_imported: { label: "Studies imported", icon: Database, cls: "bg-mint" },
};

export const actionMeta = (a: string) => ACTIONS[a] ?? { label: a.replace(/_/g, " "), icon: ScanSearch, cls: "bg-card" };

export function ActivityList({ entries, compact = false }: { entries: ActivityEntry[]; compact?: boolean }) {
  const { people, loadPeople } = useSession();
  useEffect(() => {
    loadPeople(entries.flatMap((e) => [e.actor_id, e.subject_id]));
  }, [entries, loadPeople]);

  if (!entries.length) return <p className="text-sm text-mute">No activity yet.</p>;

  return (
    <ol className="space-y-3">
      {entries.map((e) => {
        const m = actionMeta(e.action);
        const actor = e.actor_id ? people[e.actor_id]?.full_name : "System";
        const comment = typeof e.meta?.comment === "string" && e.meta.comment ? (e.meta.comment as string) : null;
        return (
          <li key={e.id} className="flex gap-3">
            <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-gray-200 ${m.cls}`}>
              <m.icon size={13} strokeWidth={2.6} />
            </span>
            <div className="min-w-0 flex-1">
              <p className={`leading-snug ${compact ? "text-[13px]" : "text-sm"}`}>
                <b>{actor ?? "…"}</b> <span className="text-ink-soft">· {m.label}</span>
              </p>
              <p className={`text-ink-soft ${compact ? "text-xs" : "text-[13px]"}`}>{e.summary}</p>
              {comment && !compact && <p className="mt-1 border-l-4 border-primary/40 pl-2 text-[13px] italic">“{comment}”</p>}
              <p className="text-[11px] text-mute" title={fmtDate(e.created_at)}>{compact ? timeAgo(e.created_at) : fmtDate(e.created_at)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
