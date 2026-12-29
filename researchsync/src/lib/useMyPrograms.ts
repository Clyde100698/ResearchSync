"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/SessionProvider";

/**
 * Program codes the signed-in coordinator covers (e.g. ["BSIT"]).
 * null while loading; always [] for other roles.
 */
export function useMyPrograms(): string[] | null {
  const { profile, supabase, programs } = useSession();
  const [codes, setCodes] = useState<string[] | null>(profile.role === "coordinator" ? null : []);
  useEffect(() => {
    if (profile.role !== "coordinator") return;
    supabase
      .from("program_coordinators")
      .select("program_id")
      .eq("user_id", profile.id)
      .then(({ data }) => {
        const ids = new Set((data ?? []).map((r) => r.program_id as string));
        setCodes(programs.filter((p) => ids.has(p.id)).map((p) => p.code));
      });
  }, [supabase, profile.id, profile.role, programs]);
  return codes;
}
