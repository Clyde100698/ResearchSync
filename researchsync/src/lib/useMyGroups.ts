"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/SessionProvider";

/**
 * IDs of the student groups the signed-in coordinator oversees: the groups of their own class
 * (signed up with their access code) plus groups of their programs that are in no coordinator's class.
 * null while loading; always null for other roles.
 */
export function useMyGroups(): Set<string> | null {
  const { profile, supabase } = useSession();
  const [ids, setIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (profile.role !== "coordinator") return;
    supabase.rpc("my_coordinated_students").then(({ data }) => setIds(new Set(((data ?? []) as string[]).map(String))));
  }, [supabase, profile.id, profile.role]);
  return ids;
}
