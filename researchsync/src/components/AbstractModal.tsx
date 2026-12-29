"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { Modal, Spinner } from "./ui";
import { useSession } from "./SessionProvider";
import type { ResearchTitle } from "@/lib/types";

/** Shows the abstract ONLY (never the full paper) and records the view in the activity log. */
export function AbstractModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { supabase, deptName } = useSession();
  const [loaded, setItem] = useState<ResearchTitle | null>(null);
  const item = loaded?.id === id ? loaded : null;

  useEffect(() => {
    if (!id) return;
    supabase
      .from("research_titles")
      .select("id,title,abstract,authors,year,department_id,program,keywords,created_at")
      .eq("id", id)
      .single()
      .then(({ data }) => setItem(data as ResearchTitle));
    supabase.rpc("log_abstract_view", { p_title: id }).then(() => {});
  }, [id, supabase]);

  return (
    <Modal open={!!id} onClose={onClose} title={item?.title ?? "Abstract"} wide>
      {!item ? (
        <Spinner />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-xs">
            {item.year && <span className="chip bg-primary-soft">{item.year}</span>}
            {item.program && <span className="chip bg-sky">{item.program}</span>}
            {item.department_id && <span className="chip bg-card">{deptName(item.department_id)}</span>}
          </div>
          {item.authors && (
            <p className="text-sm">
              <span className="font-bold">Researchers:</span> {item.authors}
            </p>
          )}
          <div>
            <p className="label">Abstract</p>
            <p className="whitespace-pre-line rounded-lg border border-gray-200 bg-paper p-4 text-sm leading-relaxed">
              {item.abstract || "No abstract on file."}
            </p>
          </div>
          {item.keywords?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {item.keywords.map((k) => (
                <span key={k} className="rounded-md bg-line/60 px-2 py-0.5 text-xs font-semibold">{k}</span>
              ))}
            </div>
          )}
          <p className="flex items-center gap-1.5 text-xs text-mute">
            <Lock size={12} /> Only the abstract is available. For the full paper, visit the Research, Development and Extension Center (RDEC).
          </p>
        </div>
      )}
    </Modal>
  );
}
