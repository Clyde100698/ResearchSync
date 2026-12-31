import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SessionProvider } from "@/components/SessionProvider";
import { AppShell } from "@/components/AppShell";
import type { Department, Profile, Program } from "@/lib/types";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: departments }, { data: programs }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("departments").select("*").order("name"),
    supabase.from("programs").select("*").order("code"),
  ]);

  if (!profile) redirect("/login?e=profile");
  // the login page signs a deactivated account out and explains why
  if (!profile.is_active) redirect("/login?e=deactivated");

  return (
    <SessionProvider profile={profile as Profile} departments={(departments ?? []) as Department[]} programs={(programs ?? []) as Program[]}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
