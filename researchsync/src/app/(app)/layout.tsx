import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SessionProvider } from "@/components/SessionProvider";
import { AppShell } from "@/components/AppShell";
import { SignOutButton } from "@/components/SignOutButton";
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
  if (!profile.is_active)
    return (
      <main className="grid min-h-screen place-items-center p-6">
        <div className="card max-w-md p-6 text-center">
          <h1 className="h-display text-2xl">Account deactivated</h1>
          <p className="mt-2 text-sm text-ink-soft">
            {profile.role === "staff" ? "Please contact the RDEC to reactivate your account." : "Please contact your department staff to reactivate your account."}
          </p>
          <SignOutButton />
        </div>
      </main>
    );

  return (
    <SessionProvider profile={profile as Profile} departments={(departments ?? []) as Department[]} programs={(programs ?? []) as Program[]}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
