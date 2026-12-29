"use client";

import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { useSession } from "@/components/SessionProvider";
import { TitleChecker } from "@/components/TitleChecker";

export default function CheckPage() {
  const { profile, supabase } = useSession();
  const router = useRouter();
  const isStudent = profile.role === "student" && !profile.completed_at;

  return (
    <>
      <PageHeader
        title="Check a Title"
        hint="The AI compares your title with every study in the CPSU research repository, by meaning and by wording."
      />
      <TitleChecker
        onSubmit={
          isStudent
            ? async (o, rationale) => {
                const { data, error } = await supabase.rpc("submit_proposal", {
                  p_title: o.title,
                  p_rationale: rationale,
                  p_top_score: o.topScore,
                  p_verdict: o.verdict,
                  p_check: o.stored,
                });
                if (error) return error.message;
                router.push(`/proposals/${data}`);
              }
            : undefined
        }
      />
    </>
  );
}
