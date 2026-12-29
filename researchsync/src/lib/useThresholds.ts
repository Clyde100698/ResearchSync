"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/SessionProvider";
import { DEFAULT_THRESHOLDS } from "@/lib/ai/analyze";
import type { Thresholds } from "@/lib/types";

export function useThresholds() {
  const { supabase } = useSession();
  const [t, setT] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  useEffect(() => {
    supabase
      .from("settings")
      .select("duplicate_threshold,similar_threshold,related_threshold")
      .eq("id", 1)
      .single()
      .then(({ data }) => {
        if (data)
          setT({
            duplicate_threshold: Number(data.duplicate_threshold),
            similar_threshold: Number(data.similar_threshold),
            related_threshold: Number(data.related_threshold),
          });
      });
  }, [supabase]);
  return t;
}
