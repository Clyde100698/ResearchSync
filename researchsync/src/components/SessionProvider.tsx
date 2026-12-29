"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Department, Profile, Program } from "@/lib/types";

type SupabaseBrowser = ReturnType<typeof createClient>;

interface SessionValue {
  profile: Profile;
  departments: Department[];
  programs: Program[];
  supabase: SupabaseBrowser;
  /** Look up names of other users (cached). */
  people: Record<string, Profile>;
  loadPeople: (ids: (string | null | undefined)[]) => Promise<void>;
  deptName: (id: string | null) => string;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({
  profile,
  departments,
  programs,
  children,
}: {
  profile: Profile;
  departments: Department[];
  programs: Program[];
  children: React.ReactNode;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [people, setPeople] = useState<Record<string, Profile>>({ [profile.id]: profile });
  const known = useRef(new Set<string>([profile.id]));

  const loadPeople = useCallback(
    async (ids: (string | null | undefined)[]) => {
      const missing = [...new Set(ids.filter((x): x is string => !!x && !known.current.has(x)))];
      if (!missing.length) return;
      missing.forEach((id) => known.current.add(id));
      const { data } = await supabase.from("profiles").select("*").in("id", missing);
      if (data?.length)
        setPeople((p) => {
          const next = { ...p };
          data.forEach((d) => (next[d.id] = d as Profile));
          return next;
        });
    },
    [supabase],
  );

  const deptName = useCallback(
    (id: string | null) => departments.find((d) => d.id === id)?.name ?? "—",
    [departments],
  );

  return (
    <Ctx.Provider value={{ profile, departments, programs, supabase, people, loadPeople, deptName }}>{children}</Ctx.Provider>
  );
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession must be used inside SessionProvider");
  return v;
}
