// End-to-end check of the ResearchSync database workflow, run as real users.
// Usage: node --env-file=.env.local scripts/e2e-test.mjs
// Needs the test accounts (password Test1234!): run scripts/seed-test-accounts.mjs once first.
// Imports supabase/sample_titles.csv (existing titles are skipped) and needs migrations 001 + 002.
import { createClient } from "@supabase/supabase-js";
import { pipeline } from "@huggingface/transformers";
import Papa from "papaparse";
import { readFileSync } from "node:fs";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const PASS = "Test1234!";
let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? "  — " + extra : ""}`);
  if (!cond) failures++;
};

async function as(email) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: PASS });
  if (error) throw new Error(`${email}: ${error.message}`);
  return { c, id: data.user.id };
}

console.log("Loading Sentence-BERT (all-MiniLM-L6-v2)…");
const extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8" });
const embed = async (texts) => (await extractor(texts, { pooling: "mean", normalize: true })).tolist();
const vec = (v) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;

const ro = await as("research.office@researchsync.test");
const adv = await as("adviser@researchsync.test");
const adv2 = await as("adviser2@researchsync.test");
const coord = await as("coordinator@researchsync.test");
const staff = await as("staff@researchsync.test");
const stu = await as("student@researchsync.test");
const { data: stuProfile } = await stu.c.from("profiles").select("department_id").eq("id", stu.id).single();
const dept = stuProfile.department_id;
const activeAdviser = async () =>
  (await coord.c.from("advisements").select("id,adviser_id").eq("student_id", stu.id).eq("is_active", true).maybeSingle()).data;

// 0. Department staff makes Ana the BSIT program coordinator; reset state so the test can run again
const { data: bsit } = await staff.c.from("programs").select("id").eq("department_id", dept).eq("code", "BSIT").single();
const setCoord = (who, user, on) => who.c.rpc("set_program_coordinator", { p_program: bsit.id, p_user: user, p_on: on });
const { data: pcNow } = await staff.c.from("program_coordinators").select("user_id").eq("program_id", bsit.id);
// only the test accounts are reset; real coordinators of BSIT are left alone
for (const p of pcNow ?? []) if (p.user_id === adv.id || p.user_id === adv2.id) await setCoord(staff, p.user_id, false);
const appoint = await setCoord(staff, coord.id, true);
ok(!appoint.error, "Department staff makes an adviser the BSIT program coordinator", appoint.error?.message);
await staff.c.from("profiles").update({ class_coordinator: coord.id }).eq("id", stu.id); // the test group is in Ana's class
const roAppoint = await setCoord(ro, adv.id, true);
ok(!!roAppoint.error, "Research Office does not appoint coordinators (the staff does)");
const notCoord = await setCoord(coord, adv.id, true);
ok(!!notCoord.error, "A coordinator cannot appoint coordinators");
const { data: stuState } = await staff.c.from("profiles").select("completed_at").eq("id", stu.id).single();
if (stuState?.completed_at) await staff.c.rpc("reopen_group", { p_student: stu.id, p_reason: "Reset for automated test" });
const { data: openReqs } = await stu.c.from("adviser_requests").select("id").eq("status", "pending");
for (const r of openReqs ?? []) await stu.c.rpc("cancel_adviser_request", { p_request: r.id });
if (await activeAdviser()) await coord.c.rpc("remove_adviser", { p_student: stu.id, p_reason: "Reset for automated test" });
await staff.c.from("profiles").update({ advising_active: true, max_advisees: 5 }).eq("id", adv.id);
await staff.c.from("profiles").update({ advising_active: true, max_advisees: 1 }).eq("id", adv2.id);

// 1. Research Office imports the repository -------------------------------
const rows = Papa.parse(readFileSync("supabase/sample_titles.csv", "utf8"), { header: true, skipEmptyLines: true }).data;
const vectors = await embed(rows.map((r) => r.title));
const payload = rows.map((r, i) => ({
  ...r,
  keywords: r.keywords.split(",").map((k) => k.trim()).filter(Boolean),
  embedding: vec(vectors[i]),
}));
const imp = await staff.c.rpc("import_titles", { p_rows: payload });
ok(!imp.error, "Department staff imports titles (existing ones skipped)", imp.error?.message ?? `${imp.data} added`);
const roImp = await ro.c.rpc("import_titles", { p_rows: payload.slice(0, 1) });
ok(!!roImp.error, "Research Office does not encode titles (the staff does)");
const coordAdd = await coord.c.from("research_titles").insert({ title: "Coordinator test title", department_id: dept });
ok(!!coordAdd.error, "Coordinator oversees but does not encode titles");
const { count } = await ro.c.from("research_titles").select("id", { count: "exact", head: true });
ok(count >= 20, "Repository has the sample studies", `${count} studies`);

// 2. Security: students cannot write to the repository ----------------------
const bad = await stu.c.from("research_titles").insert({ title: "Hacked title" });
ok(!!bad.error, "Student is blocked from adding repository titles");
const badLog = await stu.c.from("activity_log").insert({ action: "x", entity_type: "x", summary: "fake" });
ok(!!badLog.error, "Student is blocked from writing the activity log directly");
const badSubmit = await stu.c.rpc("submit_proposal", { p_title: "A title before having an adviser assigned", p_rationale: "", p_top_score: 0, p_verdict: "Unique", p_check: [] });
ok(!!badSubmit.error, "Student without adviser cannot submit", badSubmit.error?.message);

// 3. Coordinator rules, student applies, adviser accepts ---------------------
const selfLimit = await adv.c.from("profiles").update({ max_advisees: 50 }).eq("id", adv.id);
const { data: advNow } = await adv.c.from("profiles").select("max_advisees").eq("id", adv.id).single();
ok(!selfLimit.error && advNow.max_advisees === 5, "Adviser cannot raise their own advisee limit (only the staff)", `limit ${advNow.max_advisees}`);
const roleHack = await stu.c.from("profiles").update({ role: "research_office" }).eq("id", stu.id);
const { data: stuRole } = await stu.c.from("profiles").select("role").eq("id", stu.id).single();
ok(!roleHack.error && stuRole.role === "student", "Student cannot change their own role");
const directInsert = await coord.c.from("advisements").insert({ student_id: stu.id, adviser_id: adv.id });
ok(!!directInsert.error, "Nobody can insert advisements directly (only through the workflow)");
await coord.c.from("profiles").update({ max_advisees: 40 }).eq("id", adv.id);
const { data: afterCoord } = await staff.c.from("profiles").select("max_advisees").eq("id", adv.id).single();
ok(afterCoord.max_advisees === 5, "Coordinator cannot change adviser limits (staff encodes them)");
const roEdit = await ro.c.from("profiles").update({ max_advisees: 40 }).eq("id", adv.id);
ok(!!roEdit.error, "Research Office cannot edit advisers (managed by department staff)");
const roChange = await ro.c.rpc("change_adviser", { p_student: stu.id, p_new_adviser: adv.id, p_reason: "Research Office test" });
ok(!!roChange.error, "Research Office cannot assign advisers");

await staff.c.from("profiles").update({ advising_active: false }).eq("id", adv2.id);
const closedApply = await stu.c.rpc("apply_to_adviser", { p_adviser: adv2.id, p_reason: "" });
ok(!!closedApply.error, "Student cannot apply to an adviser the staff marked not accepting", closedApply.error?.message);
await staff.c.from("profiles").update({ advising_active: true }).eq("id", adv2.id);

const group = ["Maria Clara Santos", "Jose Rizal Mercado", "Andres Bonifacio Cruz"];
const grp = await stu.c.from("profiles").update({ group_members: group }).eq("id", stu.id);
ok(!grp.error, "Project manager lists the group members", grp.error?.message);

const app = await stu.c.rpc("apply_to_adviser", { p_adviser: adv.id, p_reason: "Our group would like you to guide our IT capstone." });
ok(!app.error, "Student group applies to an adviser", app.error?.message);
const twice = await stu.c.rpc("apply_to_adviser", { p_adviser: adv2.id, p_reason: "" });
ok(!!twice.error, "Only one pending request at a time");
const { data: seenGroup } = await adv.c.from("profiles").select("group_members").eq("id", stu.id).single();
ok(seenGroup?.group_members?.length === 3, "Adviser sees the applicant's group members", seenGroup?.group_members?.join(", "));
const wrongAnswer = await adv2.c.rpc("respond_to_application", { p_request: app.data, p_accept: true, p_note: "" });
ok(!!wrongAnswer.error, "Another adviser cannot answer the application");
const accept = await adv.c.rpc("respond_to_application", { p_request: app.data, p_accept: true, p_note: "Welcome!" });
ok(!accept.error, "Adviser accepts the application", accept.error?.message);
const advisementId = (await activeAdviser())?.id;
ok(!!advisementId, "Student group now has an adviser");

// 4. AI title check -----------------------------------------------------------
async function check(client, title) {
  const [v] = await embed([title]);
  const { data, error } = await client.rpc("match_titles", { query_embedding: vec(v), query_text: title, match_count: 5 });
  if (error) throw error;
  return data;
}
const dup = await check(stu.c, "Web-Based Library Management System for Central Philippines State University");
ok(dup[0]?.score >= 0.85, "Near-copy of an existing title is flagged as possible duplicate", `${Math.round(dup[0].score * 100)}% vs "${dup[0].title}"`);
const para = await check(stu.c, "Online System for Monitoring Class Attendance of Students Through Scanning of QR Codes");
ok(para[0]?.title.includes("Attendance"), "Reworded title still finds the attendance study (meaning match)", `${Math.round(para[0].score * 100)}% sem=${para[0].semantic.toFixed(2)} lex=${para[0].lexical.toFixed(2)}`);
const uniq = await check(stu.c, "Effect of Coconut Coir Mulching on Soil Moisture of Sugarcane Fields in Kabankalan City");
ok(uniq[0]?.score < 0.7, "Unrelated title scores low", `${Math.round(uniq[0].score * 100)}% top match "${uniq[0].title}"`);

const title1 = "Mobile Application for Tracking Thesis Consultations Between Advisers and Students";
const m1 = await check(stu.c, title1);
const rec = await stu.c.rpc("record_title_check", { p_title: title1, p_top_score: m1[0].score, p_verdict: "Related", p_results: m1.slice(0, 3) });
ok(!rec.error, "Title check is recorded", rec.error?.message);

// 5. Submit → review → revise → approve ----------------------------------------
const sub = await stu.c.rpc("submit_proposal", { p_title: title1, p_rationale: "Advisers and students use Messenger today.", p_top_score: m1[0].score, p_verdict: "Related", p_check: m1.slice(0, 3) });
ok(!sub.error, "Student submits title to adviser", sub.error?.message);
const pid = sub.data;

const wrongReview = await ro.c.rpc("review_proposal", { p_proposal: pid, p_decision: "approved", p_comment: "" });
ok(!!wrongReview.error, "Research Office cannot approve (only the adviser can)");
const noComment = await adv.c.rpc("review_proposal", { p_proposal: pid, p_decision: "needs_revision", p_comment: "" });
ok(!!noComment.error, "Adviser must write feedback when asking for revision");
const rev1 = await adv.c.rpc("review_proposal", { p_proposal: pid, p_decision: "needs_revision", p_comment: "Specify the locale and use web-based instead of mobile." });
ok(!rev1.error, "Adviser requests revision with feedback", rev1.error?.message);

const title2 = "Web-Based Thesis Consultation Tracking System for Research Advisers and Students of CPSU Main Campus";
const m2 = await check(stu.c, title2);
const revise = await stu.c.rpc("revise_proposal", { p_proposal: pid, p_title: title2, p_rationale: "Added locale.", p_top_score: m2[0].score, p_verdict: "Related", p_check: m2.slice(0, 3) });
ok(!revise.error, "Student revises title (version 2)", revise.error?.message);
const approve = await adv.c.rpc("review_proposal", { p_proposal: pid, p_decision: "approved", p_comment: "Good. Proceed to Chapter 1." });
ok(!approve.error, "Adviser approves version 2", approve.error?.message);
const { data: prop } = await stu.c.from("proposals").select("status,version_count,current_title").eq("id", pid).single();
ok(prop?.status === "approved" && prop.version_count === 2, "Proposal is approved at version 2", JSON.stringify(prop));
const late = await stu.c.rpc("revise_proposal", { p_proposal: pid, p_title: title2 + " Again", p_rationale: "", p_top_score: 0, p_verdict: "", p_check: [] });
ok(!!late.error, "Approved title can no longer be changed");

// 6. Messages ----------------------------------------------------------------
const msg = await stu.c.from("messages").insert({ advisement_id: advisementId, sender_id: stu.id, body: "Good morning po, Ma'am! Thank you for approving." }).select().single();
ok(!msg.error, "Student sends message to adviser", msg.error?.message);
const reply = await adv.c.from("messages").insert({ advisement_id: advisementId, sender_id: adv.id, body: "You're welcome. Send your Chapter 1 draft next week." });
ok(!reply.error, "Adviser replies", reply.error?.message);
const forged = await stu.c.from("messages").insert({ advisement_id: advisementId, sender_id: adv.id, body: "fake" });
ok(!!forged.error, "Student cannot send a message pretending to be the adviser");
const edit = await adv.c.from("messages").update({ body: "edited" }).eq("id", msg.data.id);
ok(!!edit.error, "Messages cannot be edited after sending");
const read = await adv.c.from("messages").update({ read_at: new Date().toISOString() }).eq("id", msg.data.id).select();
ok(!read.error && read.data?.length === 1, "Adviser can mark the student's message as read");

// 7. Change of adviser with carry over ----------------------------------------
const shortReason = await stu.c.rpc("request_adviser_change", { p_reason: "pls", p_preferred: adv2.id });
ok(!!shortReason.error, "Change request needs a real reason");
const chg = await stu.c.rpc("request_adviser_change", { p_reason: "Our topic moved to networking, which is Engr. Garcia's field.", p_preferred: adv2.id });
ok(!chg.error, "Student requests a change of adviser", chg.error?.message);
const advDecides = await adv.c.rpc("decide_adviser_change", { p_request: chg.data, p_approve: true });
ok(!!advDecides.error, "A regular adviser cannot decide change requests");
const declineNoNote = await coord.c.rpc("decide_adviser_change", { p_request: chg.data, p_approve: false, p_note: "" });
ok(!!declineNoNote.error, "Coordinator must give a reason when declining");
const approveChg = await coord.c.rpc("decide_adviser_change", { p_request: chg.data, p_approve: true });
ok(!approveChg.error, "Coordinator approves the change of adviser", approveChg.error?.message);
const { data: moved } = await adv2.c.from("proposals").select("id,adviser_id").eq("student_id", stu.id);
ok(moved?.length > 0 && moved.every((p) => p.adviser_id === adv2.id), "Titles carried over to the new adviser", `${moved?.length} title(s)`);
const { data: oldView } = await adv.c.from("proposals").select("id").eq("id", pid);
ok(oldView?.length === 0, "Previous adviser no longer sees the group's titles");

await staff.c.from("profiles").update({ max_advisees: 0 }).eq("id", adv.id);
const overLimit = await coord.c.rpc("change_adviser", { p_student: stu.id, p_new_adviser: adv.id, p_reason: "Return to first adviser" });
ok(!!overLimit.error, "Advisee limit is enforced", overLimit.error?.message);
await staff.c.from("profiles").update({ max_advisees: 5 }).eq("id", adv.id);
const back = await coord.c.rpc("change_adviser", { p_student: stu.id, p_new_adviser: adv.id, p_reason: "Return to first adviser" });
ok(!back.error, "Coordinator changes the adviser directly (with carry over)", back.error?.message);
const { data: backProp } = await adv.c.from("proposals").select("adviser_id").eq("id", pid).single();
ok(backProp?.adviser_id === adv.id, "Approved title carried back to the first adviser");
const { data: dirList } = await stu.c.rpc("adviser_directory", {});
ok(dirList?.some((d) => d.id === adv.id && d.advisee_count >= 1), "Adviser directory shows loads and limits", `${dirList?.length} advisers`);
ok(dirList?.length > 0 && dirList.every((d) => d.department_id === dept), "Student sees only the advisers of their own college");
const badProg = await staff.c.from("profiles").update({ program: "NOT-A-PROGRAM" }).eq("id", stu.id).select("id");
ok(!!badProg.error, "A student group must stay under a program of its college", badProg.error ? "" : "update was allowed");

// 8. Program coordinators: two on one program, then hand-over ---------------------
const second = await setCoord(staff, adv2.id, true);
const { data: pcList } = await staff.c.from("program_coordinators").select("user_id").eq("program_id", bsit.id);
ok(!second.error && pcList?.some((p) => p.user_id === coord.id) && pcList.some((p) => p.user_id === adv2.id), "A program can have two coordinators", second.error?.message ?? `${pcList?.length} coordinators`);
const adv2Groups = new Set(((await adv2.c.rpc("my_coordinated_students")).data ?? []).map(String));
ok(!adv2Groups.has(stu.id), "A second coordinator of the program does not oversee another coordinator's class");
await staff.c.from("profiles").update({ class_coordinator: adv2.id }).eq("id", stu.id);
const { data: seesNow } = await adv2.c.from("adviser_requests").select("id").eq("student_id", stu.id);
ok(seesNow?.length >= 2, "Coordinator who receives a group sees its request history (carried over)", `${seesNow?.length} requests`);
await staff.c.from("profiles").update({ class_coordinator: coord.id }).eq("id", stu.id);
const drop = await setCoord(staff, coord.id, false);
const roleOf = async (id) => (await staff.c.from("profiles").select("role").eq("id", id).single()).data?.role;
ok(!drop.error && (await roleOf(coord.id)) === "adviser", "Removed coordinator goes back to being a regular adviser", drop.error?.message);
const { data: oldCoordSees } = await coord.c.from("adviser_requests").select("id").eq("student_id", stu.id).eq("kind", "change");
ok(oldCoordSees?.length === 0, "Removed coordinator no longer oversees the program's groups");
await setCoord(staff, coord.id, true); // restore: Ana coordinates BSIT
await staff.c.from("profiles").update({ class_coordinator: coord.id }).eq("id", stu.id);
await setCoord(staff, adv2.id, false);
ok((await roleOf(adv2.id)) === "adviser" && (await roleOf(coord.id)) === "coordinator", "Hand-over back: roles restored");

// 9. Research completed ------------------------------------------------------------
const finalAbstract = "This study developed a web-based system that records thesis consultations between research advisers and student groups of CPSU Main Campus, replacing scattered chat threads with one tracked history.";
const [finalVec] = await embed([title2]);
const completeArgs = { p_student: stu.id, p_proposal: pid, p_abstract: finalAbstract, p_keywords: ["consultation", "web-based"], p_embedding: vec(finalVec) };
const selfComplete = await stu.c.rpc("complete_group", completeArgs);
ok(!!selfComplete.error, "A group cannot mark itself completed");
const otherAdv = await adv2.c.rpc("complete_group", completeArgs);
ok(!!otherAdv.error, "Another adviser cannot complete someone else's group");
const shortAbs = await adv.c.rpc("complete_group", { ...completeArgs, p_abstract: "Too short." });
ok(!!shortAbs.error, "Completion needs the final abstract");
const loadBefore = (await stu.c.rpc("adviser_directory", {})).data?.find((d) => d.id === adv.id)?.advisee_count;
const complete = await adv.c.rpc("complete_group", completeArgs);
ok(!complete.error, "Adviser marks the group's research as completed", complete.error?.message);
const { data: repoRow } = await stu.c.from("research_titles").select("title,authors,abstract").eq("id", complete.data).single();
ok(repoRow?.title === title2 && repoRow.authors.includes("Maria Clara Santos"), "Finished study is added to the repository with the group as authors", repoRow?.authors);
const loadAfter = (await stu.c.rpc("adviser_directory", {})).data?.find((d) => d.id === adv.id)?.advisee_count;
ok(loadAfter === loadBefore - 1, "Adviser's slot is freed", `${loadBefore} → ${loadAfter}`);
const reapply = await stu.c.rpc("apply_to_adviser", { p_adviser: adv2.id, p_reason: "" });
ok(!!reapply.error, "Completed group is read-only (cannot apply again)", reapply.error?.message);
await stu.c.from("profiles").update({ group_members: ["Someone Else"] }).eq("id", stu.id);
const { data: frozen } = await stu.c.from("profiles").select("group_members").eq("id", stu.id).single();
ok(frozen?.group_members?.length === 3, "Completed group's record is frozen");
const lateMsg = await stu.c.from("messages").insert({ advisement_id: advisementId, sender_id: stu.id, body: "late" });
ok(!!lateMsg.error, "Conversation becomes read-only after completion");
const nextYear = await check(stu.c, "Web-Based Thesis Consultation Tracking System for Research Advisers of CPSU");
ok(nextYear[0]?.title === title2 && nextYear[0].score >= 0.85, "Next groups' AI check now finds the finished study", `${Math.round(nextYear[0].score * 100)}%`);
const reopen = await staff.c.rpc("reopen_group", { p_student: stu.id, p_reason: "Marked by mistake (test)" });
ok(!reopen.error, "Staff can reopen a group marked by mistake", reopen.error?.message);

// 9b. Class access codes (one per coordinator) ----------------------------------------------
const anon = createClient(URL, KEY, { auth: { persistSession: false } });
const admin = createClient(URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data: stuCodes } = await stu.c.from("access_codes").select("code");
ok((stuCodes ?? []).length === 0, "Student groups cannot see access codes");
const { data: advCodes } = await adv2.c.from("access_codes").select("code");
ok((advCodes ?? []).length === 0, "An adviser who is not a coordinator cannot see access codes");
const { data: coordCodes } = await coord.c.from("access_codes").select("id,code,coordinator_id").eq("program_id", bsit.id);
const classCode = coordCodes?.find((c) => c.coordinator_id === coord.id);
ok(coordCodes?.length === 1 && !!classCode, "Coordinator sees only the access code of their own class", `${coordCodes?.length} codes`);
const { data: staffCodes } = await staff.c.from("access_codes").select("id,code,coordinator_id").eq("program_id", bsit.id);
ok(staffCodes?.some((c) => c.coordinator_id === coord.id) && staffCodes.every((c) => !!c.coordinator_id), "Department staff sees the code of each coordinator (no general code)", `${staffCodes?.length} codes`);
ok(!!(await stu.c.rpc("regenerate_access_code", { p_code: classCode?.id })).error, "A student group cannot make a new access code");
ok(!!(await ro.c.rpc("regenerate_access_code", { p_code: classCode?.id })).error, "The RDEC does not hand out access codes (the college does)");
ok(!!(await adv2.c.rpc("regenerate_access_code", { p_code: classCode?.id })).error, "Another adviser cannot renew a coordinator's access code");
const regen = await coord.c.rpc("regenerate_access_code", { p_code: classCode?.id });
ok(!regen.error && regen.data && regen.data !== classCode?.code, "Coordinator makes a new access code for their class", regen.error?.message);
const code = regen.data;
ok(((await anon.rpc("check_access_code", { p_code: classCode?.code })).data ?? []).length === 0, "The old access code stops working");
const { data: info } = await anon.rpc("check_access_code", { p_code: `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}` });
ok(info?.[0]?.program_code === "BSIT" && !!info[0].coordinator_name, "Sign-up page shows the program and coordinator of a code (dash and lower case accepted)", `${info?.[0]?.program_code} · ${info?.[0]?.coordinator_name}`);


const { data: otherDept } = await admin.from("departments").select("id").neq("id", dept).limit(1).single();
const made = [];
const signUp = async (meta) => {
  const email = `e2e-code-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@researchsync.test`;
  const r = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { first_name: "Code", last_name: "Tester", group_members: [], ...meta } });
  if (r.data?.user) made.push(r.data.user.id);
  return { ...r, email };
};
const staffMade = async (role, program) => {
  const email = `e2e-made-${role}-${Date.now()}@researchsync.test`;
  await admin.from("pending_accounts").upsert({ email, role, department_id: dept, program });
  const r = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, app_metadata: { role }, user_metadata: { first_name: "Made", last_name: "ByStaff" } });
  if (r.data?.user) made.push(r.data.user.id);
  return r;
};
for (const [role, program] of [["adviser", "Instructor I"], ["student", "BSIT"], ["staff", null]]) {
  const r = await staffMade(role, program);
  const p = r.data?.user ? (await admin.from("profiles").select("role,department_id").eq("id", r.data.user.id).single()).data : null;
  ok(p?.role === role && p.department_id === dept, `Account made by the staff or RDEC gets its role without an access code (${role})`, r.error?.message ?? p?.role);
}
const profOf = async (id) => (await admin.from("profiles").select("role,department_id,program,class_coordinator").eq("id", id).single()).data;
const classGrp = await signUp({ access_code: code, department_id: otherDept.id, program: "BSCRIM" });
const cp = classGrp.data?.user ? await profOf(classGrp.data.user.id) : null;
ok(cp?.role === "student" && cp.department_id === dept && cp.program === "BSIT" && cp.class_coordinator === coord.id,
  "Sign-up with a coordinator's code places the group in that college, program, and class, whatever it claims", classGrp.error?.message ?? `${cp?.program}`);
ok(!!(await signUp({ department_id: dept, program: "BSIT" })).error, "Sign-up without an access code is refused");
ok(!!(await signUp({ access_code: "ZZZZZZZZ" })).error, "Sign-up with a wrong access code is refused");
const off = await coord.c.rpc("set_access_code_active", { p_code: classCode?.id, p_on: false });
ok(!off.error, "Coordinator closes sign-up for their class", off.error?.message);
ok(!!(await signUp({ access_code: code })).error, "A turned-off access code is refused");
await coord.c.rpc("set_access_code_active", { p_code: classCode?.id, p_on: true });

// per-class oversight with two coordinators on one program
const cg = classGrp.data?.user?.id;
await setCoord(staff, adv2.id, true);
const mine = async (who) => new Set(((await who.c.rpc("my_coordinated_students")).data ?? []).map(String));
let a1 = await mine(coord), a2 = await mine(adv2);
ok(a1.has(cg) && !a2.has(cg), "Only the class's coordinator oversees a group that used their code");
const free = await staffMade("student", "BSIT");
const fg = free.data?.user?.id;
ok(!a1.has(fg) && !a2.has(fg), "A group in no class is not seen by any coordinator (handled by the staff)");
const { data: adv2Code } = await adv2.c.from("access_codes").select("code").eq("program_id", bsit.id).eq("coordinator_id", adv2.id).maybeSingle();
ok(!!adv2Code?.code, "A newly assigned coordinator gets their own access code");
const codeGrp = await as(classGrp.email);
await codeGrp.c.from("profiles").update({ class_coordinator: adv2.id, program: "BSIS" }).eq("id", cg);
const self = await profOf(cg);
ok(self?.class_coordinator === coord.id && self.program === "BSIT", "A group cannot move itself to another class or program");
const moveCls = await staff.c.from("profiles").update({ class_coordinator: adv2.id }).eq("id", cg).select("class_coordinator").single();
a1 = await mine(coord); a2 = await mine(adv2);
ok(!moveCls.error && a2.has(cg) && !a1.has(cg), "Department staff moves a group to another coordinator's class", moveCls.error?.message);
ok(!!(await staff.c.from("profiles").update({ class_coordinator: stu.id }).eq("id", cg)).error, "A group's class must belong to a coordinator of its program");
await setCoord(staff, adv2.id, false);
a1 = await mine(coord);
ok(!a1.has(cg) && (await profOf(cg))?.class_coordinator === null, "When a coordinator is removed, their groups go back to the staff to be placed in another class");
for (const id of made) await admin.auth.admin.deleteUser(id);

// a temporary second program to move the group to
const other = "E2E-TMP";
await admin.from("programs").delete().eq("department_id", dept).eq("code", other);
await admin.from("programs").insert({ department_id: dept, code: other, name: "Temporary program (e2e test)" });
const move = await staff.c.from("profiles").update({ program: other }).eq("id", stu.id).select("program").single();
ok(!move.error && move.data?.program === other, "Department staff can move a group to another program of the college", move.error?.message);
await staff.c.from("profiles").update({ program: "BSIT" }).eq("id", stu.id);
await admin.from("programs").delete().eq("department_id", dept).eq("code", other);

// 10. Abstract view + activity log --------------------------------------------
await stu.c.rpc("log_abstract_view", { p_title: dup[0].id });
const { data: stuLog } = await stu.c.from("activity_log").select("action").order("created_at");
const actions = new Set(stuLog.map((l) => l.action));
for (const a of ["title_checked", "proposal_submitted", "proposal_needs_revision", "proposal_revised", "proposal_approved", "message_sent", "abstract_viewed",
  "adviser_application_sent", "adviser_application_accepted", "adviser_assigned", "adviser_change_requested", "adviser_change_approved", "adviser_changed", "group_completed", "group_reopened", "program_changed"])
  ok(actions.has(a), `Student's activity log contains "${a}"`);
const { data: advLog } = await adv.c.from("activity_log").select("id").eq("subject_id", stu.id);
ok(advLog.length > 0, "Adviser sees the advisee's activity", `${advLog.length} entries`);

console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
