// Resets the database to a clean demo state for CCS (College of Computer Studies).
// Usage: node --env-file=.env.local scripts/seed-demo.mjs
//
// 1. Saves a JSON backup of every table to <home>\researchsync-backups\backup-<time>.json (outside the repo)
// 2. Deletes all workflow data (titles submitted, messages, requests, logs, codes) and every
//    account that is not a demo account. Colleges, programs, settings and the SAMPLE DATA
//    research titles are kept.
// 3. Creates the CCS demo accounts, BSIT coordinators (each with their own access code),
//    imports supabase/sample_titles.csv + sample_titles_ccs.csv, and signs up demo groups
//    with the coordinators' codes, with some adviser work already done.
// All demo passwords: Test1234!
import { createClient } from "@supabase/supabase-js";
import { pipeline } from "@huggingface/transformers";
import Papa from "papaparse";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const PASS = "Test1234!";
const admin = createClient(URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
async function as(email) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: PASS });
  if (error) throw new Error(`${email}: ${error.message}`);
  return { c, id: data.user.id };
}

// ---------- 1. backup ----------
const TABLES = ["departments", "programs", "settings", "profiles", "research_titles", "program_coordinators", "access_codes", "advisements",
  "adviser_requests", "proposals", "proposal_versions", "reviews", "messages", "title_checks", "activity_log", "pending_accounts"];
const backup = { at: new Date().toISOString(), tables: {} };
for (const t of TABLES) backup.tables[t] = must(await admin.from(t).select("*"), `backup ${t}`);
backup.auth_users = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.map((u) => ({ id: u.id, email: u.email, created_at: u.created_at }));
mkdirSync(join(homedir(), "researchsync-backups"), { recursive: true });
const file = join(homedir(), "researchsync-backups", `backup-${backup.at.replace(/[:.]/g, "-")}.json`);
writeFileSync(file, JSON.stringify(backup, null, 1));
console.log("backup saved:", file);

// ---------- 2. wipe ----------
const all = (t, col = "id") => admin.from(t).delete().not(col, "is", null);
for (const t of ["messages", "reviews", "proposal_versions", "proposals", "title_checks", "adviser_requests", "advisements", "pending_accounts"])
  must(await all(t, t === "pending_accounts" ? "email" : "id"), `wipe ${t}`);
must(await admin.from("access_codes").delete().not("id", "is", null), "wipe access_codes");
must(await admin.from("program_coordinators").delete().not("program_id", "is", null), "wipe program_coordinators");
must(await admin.from("research_titles").delete().not("abstract", "like", "SAMPLE DATA%"), "wipe non-sample titles");

const { data: ccs } = await admin.from("departments").select("id").eq("code", "CCS").single();
const { data: bsit } = await admin.from("programs").select("id").eq("department_id", ccs.id).eq("code", "BSIT").single();

// demo accounts (email, first, last, role, position/program)
const PEOPLE = [
  ["research.office@researchsync.test", "Research Office", "Admin", "research_office", "Research Coordinator", ccs.id],
  ["staff@researchsync.test", "Liza", "Mendoza", "staff", "CCS Department Staff", ccs.id],
  ["coordinator@researchsync.test", "Prof. Ana", "Reyes", "adviser", "CCS Research Coordinator", ccs.id],
  ["coordinator2@researchsync.test", "Prof. Ramon", "Villanueva", "adviser", "Associate Professor I", ccs.id],
  ["adviser@researchsync.test", "Dr. Maria", "Santos", "adviser", "Faculty", ccs.id],
  ["adviser2@researchsync.test", "Engr. Paolo", "Garcia", "adviser", "Instructor I", ccs.id],
  ["adviser3@researchsync.test", "Dr. Grace", "Lim", "adviser", "Assistant Professor I", ccs.id],
  ["adviser4@researchsync.test", "Mark", "Dizon", "adviser", "Instructor II", ccs.id],
  ["adviser5@researchsync.test", "Joy", "Fernandez", "adviser", "Instructor I", ccs.id],
];
const keep = new Set([...PEOPLE.map((p) => p[0]), "student@researchsync.test"]);
const users = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users;
let removed = 0;
for (const u of users) if (!keep.has((u.email ?? "").toLowerCase())) { must(await admin.auth.admin.deleteUser(u.id), `delete ${u.email}`); removed++; }
console.log(`removed ${removed} accounts that were not demo accounts`);

// the test group starts clean (it is placed in Ana's class below)
await admin.from("profiles").update({ completed_at: null, completed_by: null, class_coordinator: null, program: "BSIT", department_id: ccs.id,
  group_members: ["Maria Clara Santos", "Pedro Penduko"], is_active: true }).eq("email", "student@researchsync.test");

// create or reset the staff-side accounts
const ids = {};
for (const [email, first, last, role, position, dept] of PEOPLE) {
  const { data: existing } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
  if (existing) {
    // existing demo accounts keep their names and roles; only their state is reset
    must(await admin.from("profiles").update({ is_active: true, advising_active: true, max_advisees: 5 }).eq("id", existing.id), `reset ${email}`);
    await admin.auth.admin.updateUserById(existing.id, { password: PASS });
    ids[email] = existing.id;
  } else {
    must(await admin.from("pending_accounts").upsert({ email, role, department_id: dept, program: position }), "pending");
    const u = must(await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { first_name: first, last_name: last } }), `create ${email}`);
    ids[email] = u.user.id;
    await admin.from("profiles").update({ advising_active: true, max_advisees: 5 }).eq("id", u.user.id);
  }
}
must(await admin.from("activity_log").delete().gte("id", 0), "wipe activity_log");
console.log("demo staff, coordinators and advisers ready");

// ---------- 3. coordinators, titles, groups ----------
const staff = await as("staff@researchsync.test");
for (const email of ["coordinator@researchsync.test", "coordinator2@researchsync.test"])
  must(await staff.c.rpc("set_program_coordinator", { p_program: bsit.id, p_user: ids[email], p_on: true }), `coordinator ${email}`);
const codes = must(await admin.from("access_codes").select("code,coordinator_id"), "codes");
const codeOf = (email) => codes.find((c) => c.coordinator_id === ids[email]).code;

console.log("loading Sentence-BERT…");
const extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8" });
const embed = async (texts) => (await extractor(texts, { pooling: "mean", normalize: true })).tolist();
const vec = (v) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;
for (const f of ["supabase/sample_titles.csv", "supabase/sample_titles_ccs.csv"]) {
  const rows = Papa.parse(readFileSync(f, "utf8"), { header: true, skipEmptyLines: true }).data.filter((r) => r.department === "CCS");
  const v = await embed(rows.map((r) => r.title));
  const payload = rows.map((r, i) => ({ ...r, keywords: r.keywords.split(",").map((k) => k.trim()).filter(Boolean), embedding: vec(v[i]) }));
  const n = must(await staff.c.rpc("import_titles", { p_rows: payload }), `import ${f}`);
  console.log(`imported ${n} new titles from ${f}`);
}

const stuId = (await admin.from("profiles").select("id").eq("email", "student@researchsync.test").single()).data.id;
must(await staff.c.from("profiles").update({ class_coordinator: ids["coordinator@researchsync.test"] }).eq("id", stuId), "student@ class");

const GROUPS = [
  ["group1@researchsync.test", "Andrea", "Villareal", "2022-01011", "coordinator@researchsync.test", ["Bea Santos", "Carlo Mendoza"]],
  ["group2@researchsync.test", "Bryan", "Lacson", "2022-01022", "coordinator@researchsync.test", ["Dana Cruz", "Elijah Ramos", "Faith Aquino"]],
  ["group3@researchsync.test", "Camille", "Tan", "2022-01033", "coordinator@researchsync.test", ["Gino Perez"]],
  ["group4@researchsync.test", "Daniel", "Ocampo", "2022-01044", "coordinator2@researchsync.test", ["Hannah Reyes", "Ivan Castro"]],
  ["group5@researchsync.test", "Erika", "Navarro", "2022-01055", "coordinator2@researchsync.test", ["Jared Uy", "Kim Salazar"]],
  ["group6@researchsync.test", "Francis", "Bautista", "2022-01066", "coordinator2@researchsync.test", ["Lara Gomez", "Miguel Flores"]],
];
for (const [email, first, last, idn, coord, members] of GROUPS) {
  const u = must(await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true,
    user_metadata: { first_name: first, last_name: last, id_number: idn, access_code: codeOf(coord), group_members: members } }), `sign up ${email}`);
  ids[email] = u.user.id;
}
console.log("6 demo groups signed up with the coordinators' access codes");

// ---------- 4. some adviser work already done ----------
async function checkTitle(client, title) {
  const [v] = await embed([title]);
  return must(await client.rpc("match_titles", { query_embedding: vec(v), query_text: title, match_count: 5 }), "match_titles");
}
async function applyAndAccept(groupEmail, adviserEmail, accept = true) {
  const g = await as(groupEmail);
  const req = must(await g.c.rpc("apply_to_adviser", { p_adviser: ids[adviserEmail], p_reason: "Our group would like you to guide our capstone project." }), "apply");
  if (accept) must(await (await as(adviserEmail)).c.rpc("respond_to_application", { p_request: req, p_accept: true, p_note: "Welcome to the group!" }), "accept");
  return g;
}
async function submit(g, title, rationale) {
  const m = await checkTitle(g.c, title);
  const top = m[0]?.score ?? 0;
  const verdict = top >= 0.85 ? "Possible duplicate" : top >= 0.5 ? "Related" : "Unique";
  return must(await g.c.rpc("submit_proposal", { p_title: title, p_rationale: rationale, p_top_score: top, p_verdict: verdict, p_check: m.slice(0, 3) }), "submit");
}
const advisementOf = async (gid) => (await admin.from("advisements").select("id").eq("student_id", gid).eq("is_active", true).single()).data.id;

// group1: adviser Grace Lim, title approved, a short conversation
const g1 = await applyAndAccept("group1@researchsync.test", "adviser3@researchsync.test");
const p1 = await submit(g1, "Web-Based Livestock Health Monitoring System for Small Farmers in Kabankalan City", "Farmers record livestock health on paper.");
const grace = await as("adviser3@researchsync.test");
must(await grace.c.rpc("review_proposal", { p_proposal: p1, p_decision: "approved", p_comment: "Good topic. Proceed to Chapter 1." }), "approve g1");
const a1 = await advisementOf(ids["group1@researchsync.test"]);
await g1.c.from("messages").insert({ advisement_id: a1, sender_id: g1.id, body: "Good morning po, Ma'am! Thank you for approving our title." });
await grace.c.from("messages").insert({ advisement_id: a1, sender_id: grace.id, body: "You're welcome. Please send your Chapter 1 draft by Friday." });

// group2: adviser Mark Dizon, revision requested
const g2 = await applyAndAccept("group2@researchsync.test", "adviser4@researchsync.test");
const p2 = await submit(g2, "Mobile Application for Monitoring Student Attendance", "Teachers check attendance manually.");
must(await (await as("adviser4@researchsync.test")).c.rpc("review_proposal", { p_proposal: p2, p_decision: "needs_revision",
  p_comment: "This is very close to existing attendance studies in the repository. Narrow the scope and state the locale." }), "revise g2");

// group4: adviser Ramon Villanueva (coordinator who also advises), title waiting for review
const g4 = await applyAndAccept("group4@researchsync.test", "coordinator2@researchsync.test");
await submit(g4, "Online Appointment System for the University Guidance Office", "Students line up to set guidance appointments.");

// group5: application waiting for Joy Fernandez
await applyAndAccept("group5@researchsync.test", "adviser5@researchsync.test", false);

// ---------- summary ----------
console.log("\nDEMO READY (password for every account: Test1234!)");
console.log("Access codes:");
for (const c of codes) console.log(`  ${c.code.slice(0, 4)}-${c.code.slice(4)}  ${PEOPLE.find((p) => ids[p[0]] === c.coordinator_id)?.slice(1, 3).join(" ")}'s BSIT class`);
writeFileSync("../manuscript-tools/demo-codes.json", JSON.stringify(codes.map((c) => ({ code: c.code, coordinator: PEOPLE.find((p) => ids[p[0]] === c.coordinator_id)?.[0] }))));
