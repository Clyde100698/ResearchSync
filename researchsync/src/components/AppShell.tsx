"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BookOpen,
  FileCheck2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  ScanSearch,
  Settings,
  Building2,
  Inbox,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { Logo } from "./Logo";
import { useSession } from "./SessionProvider";
import { RoleChip } from "./ui";
import type { Role } from "@/lib/types";

type NavItem = {
  href: string;
  label: string;
  icon: React.ElementType;
  roles: Role[];
  badge?: "messages" | "reviews" | "applications" | "college";
  flagship?: boolean;
};

const ALL: Role[] = ["student", "adviser", "coordinator", "staff", "research_office"];
const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL },
  { href: "/check", label: "AI Title Check", icon: ScanSearch, roles: ["student", "adviser", "coordinator"], flagship: true },
  { href: "/adviser", label: "My Adviser", icon: UserCheck, roles: ["student"] },
  { href: "/proposals", label: "My Titles", icon: FileCheck2, roles: ["student"] },
  { href: "/proposals", label: "Title Reviews", icon: FileCheck2, roles: ["adviser", "coordinator"], badge: "reviews" },
  { href: "/requests", label: "Adviser Requests", icon: Inbox, roles: ["adviser", "coordinator"], badge: "applications" },
  { href: "/messages", label: "Messages", icon: MessagesSquare, roles: ["student", "adviser", "coordinator"], badge: "messages" },
  { href: "/college", label: "My College", icon: Building2, roles: ["staff"], badge: "college" },
  { href: "/college", label: "My Programs", icon: Building2, roles: ["coordinator"], badge: "college" },
  { href: "/repository", label: "Research Repository", icon: BookOpen, roles: ["student", "adviser", "coordinator", "staff"] },
  { href: "/activity", label: "Activity Log", icon: History, roles: ALL },
  { href: "/admin/users", label: "Department Staff", icon: Users, roles: ["research_office"] },
  { href: "/admin/settings", label: "Settings", icon: Settings, roles: ["research_office"] },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { profile, supabase } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [pendingReviews, setPendingReviews] = useState(0);
  const [applications, setApplications] = useState(0);
  const [collegeReqs, setCollegeReqs] = useState(0);

  // live badges
  useEffect(() => {
    let alive = true;
    async function refresh() {
      if (profile.role !== "research_office" && profile.role !== "staff") {
        const { count } = await supabase
          .from("messages")
          .select("id", { count: "exact", head: true })
          .is("read_at", null)
          .neq("sender_id", profile.id);
        if (alive) setUnread(count ?? 0);
      }
      if (profile.role === "adviser" || profile.role === "coordinator") {
        const [{ count: reviews }, { count: apps }] = await Promise.all([
          supabase.from("proposals").select("id", { count: "exact", head: true }).eq("adviser_id", profile.id).eq("status", "pending"),
          supabase
            .from("adviser_requests")
            .select("id", { count: "exact", head: true })
            .eq("requested_adviser_id", profile.id)
            .eq("kind", "application")
            .eq("status", "pending"),
        ]);
        if (alive) {
          setPendingReviews(reviews ?? 0);
          setApplications(apps ?? 0);
        }
      }
      if ((profile.role === "coordinator" || profile.role === "staff") && profile.department_id) {
        const { count } = await supabase
          .from("adviser_requests")
          .select("id", { count: "exact", head: true })
          .eq("department_id", profile.department_id)
          .eq("kind", "change")
          .eq("status", "pending");
        if (alive) setCollegeReqs(count ?? 0);
      }
    }
    refresh();
    const ch = supabase
      .channel("shell-badges")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "proposals" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "adviser_requests" }, refresh)
      .subscribe();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("rs:refresh-badges", onFocus);
    return () => {
      alive = false;
      supabase.removeChannel(ch);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("rs:refresh-badges", onFocus);
    };
  }, [supabase, profile.id, profile.role, profile.department_id]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const items = NAV.filter((n) => n.roles.includes(profile.role));
  const isActive = (n: NavItem) => pathname === n.href || (n.href !== "/dashboard" && pathname.startsWith(n.href));
  const current = items.find(isActive);
  const counts = { messages: unread, reviews: pendingReviews, applications, college: collegeReqs };
  const badgeFor = (b?: NavItem["badge"]) => (b ? counts[b] : 0);

  const sidebar = (
    <aside className="flex h-full w-[230px] shrink-0 flex-col border-r border-gray-200 bg-white select-none">
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
        <Logo />
        <button className="text-gray-400 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
          <X className="h-4 w-4" />
        </button>
      </div>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 py-2.5">
        {items.map((n) => {
          const active = isActive(n);
          const count = badgeFor(n.badge);
          return (
            <Link
              key={n.label}
              href={n.href}
              onClick={() => setOpen(false)}
              className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-all duration-150 ${
                active
                  ? "bg-primary/10 font-semibold text-primary"
                  : n.flagship
                    ? "border border-dashed border-primary/30 bg-primary/5 font-semibold text-primary hover:bg-primary/10"
                    : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <n.icon className={`h-4 w-4 shrink-0 ${active || n.flagship ? "text-primary" : "text-gray-400"}`} />
                <span className="truncate">{n.label}</span>
              </span>
              {count > 0 ? (
                <span className="min-w-5 shrink-0 rounded-full bg-primary px-1.5 text-center text-[10px] font-bold text-white">{count}</span>
              ) : (
                n.flagship &&
                !active && (
                  <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-primary uppercase">AI</span>
                )
              )}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-gray-200 px-2.5 py-2.5">
        <button
          onClick={signOut}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-gray-600 transition-all duration-150 hover:bg-red-50 hover:text-red-600"
        >
          <LogOut className="h-4 w-4 text-gray-400" /> Sign Out
        </button>
      </div>
    </aside>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-paper">
      <div className="hidden h-full lg:block">{sidebar}</div>
      {open && (
        <div className="fixed inset-0 z-40 bg-gray-900/40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="h-full w-fit" onClick={(e) => e.stopPropagation()}>{sidebar}</div>
        </div>
      )}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button onClick={() => setOpen(true)} className="rounded-md p-1 text-gray-500 hover:bg-gray-100 lg:hidden" aria-label="Open menu">
              <Menu className="h-4 w-4" />
            </button>
            <h2 className="truncate text-sm font-bold text-gray-900 sm:text-base">{current?.label ?? "ResearchSync"}</h2>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden text-xs font-medium text-gray-700 sm:inline">{profile.full_name || profile.email}</span>
            <RoleChip role={profile.role} />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          <div className="mx-auto max-w-6xl">
            {profile.role === "student" && profile.completed_at && (
              <div className="card mb-4 border-primary bg-primary-soft p-3 text-sm">
                <b>Research completed</b> on {new Date(profile.completed_at).toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric" })}.
                Your study is now in the Research Repository. This account is read-only; your titles, feedback and messages stay available.
              </div>
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
