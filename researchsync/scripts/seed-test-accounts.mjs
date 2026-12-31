// Creates the extra test accounts used by e2e-test.mjs (safe to run again).
// Usage: node --env-file=.env.local scripts/seed-test-accounts.mjs
// Needs SUPABASE_SECRET_KEY. All test passwords are Test1234!
import { createClient } from "@supabase/supabase-js";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});

const { data: ccs } = await admin.from("departments").select("id").eq("code", "CCS").single();
if (!ccs) throw new Error("College CCS not found");

const accounts = [
  { email: "staff@researchsync.test", first_name: "Liza", last_name: "Mendoza", program: "CCS Department Staff", role: "staff" },
  { email: "coordinator@researchsync.test", first_name: "Ana", last_name: "Reyes", program: "CCS Research Coordinator", role: "adviser" },
  { email: "adviser2@researchsync.test", first_name: "Paolo", last_name: "Garcia", program: "Instructor I", role: "adviser" },
];

for (const a of accounts) {
  const { data: existing } = await admin.from("profiles").select("id,role").eq("email", a.email).maybeSingle();
  if (existing) {
    console.log(`exists   ${a.email} (${existing.role})`);
    continue;
  }
  await admin.from("pending_accounts").upsert({ email: a.email, role: a.role, department_id: ccs.id, program: a.program });
  const { data, error } = await admin.auth.admin.createUser({
    email: a.email,
    password: "Test1234!",
    email_confirm: true,
    app_metadata: { role: a.role },
    user_metadata: { first_name: a.first_name, last_name: a.last_name, department_id: ccs.id, program: a.program },
  });
  if (error) throw new Error(`${a.email}: ${error.message}`);
  // the coordinator is created as adviser; the e2e test makes them BSIT program coordinator (set_program_coordinator, by staff)
  const { error: roleError } = await admin.from("profiles").update({ role: a.role }).eq("id", data.user.id);
  if (roleError) throw new Error(roleError.message);
  console.log(`created  ${a.email} (${a.role}, CCS)`);
}
