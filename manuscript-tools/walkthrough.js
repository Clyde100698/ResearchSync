// Builds RESEARCHSYNC_WALKTHROUGH.pdf (in the Lady folder) from the screenshots in walkthrough/shots.
// Usage: node walkthrough-shots.js   (app running on :3100, after scripts/seed-demo.mjs)
//        node walkthrough.js
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const path = require("path");

const codes = JSON.parse(fs.readFileSync(path.join(__dirname, "demo-codes.json"), "utf8"));
const fmt = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
const ANA = fmt(codes.find((c) => c.coordinator.startsWith("coordinator@")).code);
const RAMON = fmt(codes.find((c) => c.coordinator.startsWith("coordinator2@")).code);
const URL_ONLINE = "https://research-sync-lake.vercel.app";

const img = (name, cap) => `<figure><img src="shots/${name}.png"><figcaption>${cap}</figcaption></figure>`;
const steps = (...s) => `<ol class="steps">${s.map((x) => `<li>${x}</li>`).join("")}</ol>`;
const note = (t) => `<div class="note">${t}</div>`;
const tip = (t) => `<div class="tip">${t}</div>`;
const k = (t) => `<span class="k">${t}</span>`; // something to click / press
const t = (x) => `<code>${x}</code>`; // something to type
const login = (email) => `Sign in with ${t(email)} and password ${t("Test1234!")}, then press ${k("Sign in")}.`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 16mm 15mm 18mm; }
body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10.5pt; color: #1f2937; line-height: 1.5; }
h1 { font-size: 20pt; color: #065f46; margin: 0 0 6px; page-break-before: always; border-bottom: 3px solid #059669; padding-bottom: 4px; }
h2 { font-size: 13.5pt; color: #047857; margin: 18px 0 6px; }
h3 { font-size: 11.5pt; margin: 14px 0 4px; }
p { margin: 4px 0 8px; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.cover .logo { width: 70px; height: 70px; margin: 0 auto 18px; border-radius: 16px; background: #059669; color: white; font-size: 38pt; line-height: 70px; font-weight: 700; }
.cover h1 { page-break-before: avoid; border: 0; font-size: 30pt; }
.cover .sub { font-size: 14pt; color: #4b5563; }
.cover .meta { margin-top: 40px; color: #6b7280; }
figure { margin: 8px 0 14px; page-break-inside: avoid; text-align: center; }
figure img { width: 100%; max-height: 120mm; object-fit: cover; object-position: top; border: 1px solid #d1d5db; border-radius: 6px; }
figcaption { font-size: 8.5pt; color: #6b7280; margin-top: 3px; font-style: italic; }
table { width: 100%; border-collapse: collapse; margin: 6px 0 12px; font-size: 9.5pt; page-break-inside: avoid; }
th, td { border: 1px solid #d1d5db; padding: 4px 7px; text-align: left; vertical-align: top; }
th { background: #ecfdf5; color: #065f46; }
code { font-family: Consolas, monospace; background: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 4px; padding: 0 4px; font-size: 9.5pt; color: #111827; }
.k { display: inline-block; background: #059669; color: white; border-radius: 4px; padding: 0 6px; font-size: 9pt; font-weight: 600; }
.steps { padding-left: 22px; } .steps li { margin-bottom: 5px; }
.note { background: #fffbeb; border-left: 4px solid #f59e0b; padding: 6px 10px; margin: 8px 0; font-size: 9.5pt; page-break-inside: avoid; }
.tip { background: #ecfdf5; border-left: 4px solid #059669; padding: 6px 10px; margin: 8px 0; font-size: 9.5pt; page-break-inside: avoid; }
.toc li { margin: 2px 0; }
.code-big { font-family: Consolas, monospace; font-size: 15pt; font-weight: 700; color: #047857; letter-spacing: 2px; }
pre { background: #111827; color: #e5e7eb; padding: 8px 10px; border-radius: 6px; font-size: 9pt; white-space: pre-wrap; }
</style></head><body>

<div class="cover">
  <div class="logo">✓</div>
  <h1>ResearchSync</h1>
  <div class="sub">AI-Assisted Research Title Checking and Adviser Communication System</div>
  <div class="sub" style="margin-top:10px">Complete Step-by-Step Walkthrough</div>
  <div class="meta">Central Philippines State University – Main Campus<br>SUNN Graduate School · Master in Information Technology<br><br>Demo data: College of Computer Studies (CCS), BSIT program</div>
</div>

<h1>Contents</h1>
<ol class="toc">
<li>Before you start: opening the app</li>
<li>Demo accounts and class access codes</li>
<li>How the system works (the big picture)</li>
<li>RDEC (Research Office)</li>
<li>Department Staff</li>
<li>Student group: signing up with an access code</li>
<li>Student group: choosing an adviser</li>
<li>Student group: AI Title Check and submitting a title</li>
<li>Adviser: accepting a group and reviewing titles</li>
<li>Messages between the group and the adviser</li>
<li>Program Coordinator: overseeing a class</li>
<li>Finishing a study: marking research as completed</li>
<li>A 15-minute demo script for the defense</li>
<li>Resetting the demo data</li>
<li>Troubleshooting</li>
</ol>

<h1>1. Before you start: opening the app</h1>
<h2>Option A – Online (no installation)</h2>
${steps(`Open Google Chrome or Microsoft Edge.`, `Type ${t(URL_ONLINE)} in the address bar and press ${k("Enter")}.`, `The <b>Welcome back</b> sign-in page appears. Go to section 2 for the accounts.`)}
${note("The first AI Title Check in a browser downloads the Sentence-BERT model (about 25 MB). It takes 10–40 seconds once; after that it is saved by the browser and loads instantly.")}

<h2>Option B – On your own computer</h2>
${steps(
  `Open the folder ${t("Lady\\researchsync")} in VS Code (File → Open Folder).`,
  `Open a terminal: menu ${k("Terminal")} → ${k("New Terminal")}.`,
  `The first time only, type ${t("npm install")} and press ${k("Enter")}. Wait until it finishes.`,
  `Type ${t("npm run dev")} and press ${k("Enter")}. Wait for the line <b>✓ Ready</b>.`,
  `Open the browser and go to ${t("http://localhost:3000")}.`,
  `To stop the app later, click inside the terminal and press ${k("Ctrl")} + ${k("C")}.`
)}
${note(`The file ${t("researchsync\\.env.local")} must exist (it holds the Supabase keys). It is never uploaded to GitHub. If it is missing, the app shows a connection error.`)}
${img("01-login", "The sign-in page. Student groups without an account press “Create an account”.")}

<h1>2. Demo accounts and class access codes</h1>
<p>Every demo account uses the same password: <b>${t("Test1234!")}</b></p>
<table>
<tr><th>Role</th><th>Email</th><th>Name</th><th>What is already set up</th></tr>
<tr><td>RDEC (Research Office)</td><td>research.office@researchsync.test</td><td>Research Office Admin</td><td>Oversees all colleges</td></tr>
<tr><td>Department Staff (CCS)</td><td>staff@researchsync.test</td><td>Liza Mendoza</td><td>Encodes CCS accounts and records</td></tr>
<tr><td>Program Coordinator (BSIT)</td><td>coordinator@researchsync.test</td><td>Prof. Ana Reyes</td><td>Class code ${ANA}; 4 groups</td></tr>
<tr><td>Program Coordinator (BSIT)</td><td>coordinator2@researchsync.test</td><td>Prof. Ramon Villanueva</td><td>Class code ${RAMON}; 3 groups; also advises Group 4</td></tr>
<tr><td>Adviser</td><td>adviser@researchsync.test</td><td>Dr. Maria Santos</td><td>No advisees yet</td></tr>
<tr><td>Adviser</td><td>adviser2@researchsync.test</td><td>Engr. Paolo Garcia</td><td>No advisees yet</td></tr>
<tr><td>Adviser</td><td>adviser3@researchsync.test</td><td>Dr. Grace Lim</td><td>Advises Group 1 (title approved, has messages)</td></tr>
<tr><td>Adviser</td><td>adviser4@researchsync.test</td><td>Mark Dizon</td><td>Advises Group 2 (asked for revision)</td></tr>
<tr><td>Adviser</td><td>adviser5@researchsync.test</td><td>Joy Fernandez</td><td>Has Group 5’s application waiting</td></tr>
</table>
<table>
<tr><th>Student group (login)</th><th>Project manager</th><th>Class</th><th>Status</th></tr>
<tr><td>student@researchsync.test</td><td>Juan Dela Cruz</td><td>Ana Reyes</td><td>No adviser yet</td></tr>
<tr><td>group1@researchsync.test</td><td>Andrea Villareal</td><td>Ana Reyes</td><td>Adviser Dr. Grace Lim · title <b>approved</b></td></tr>
<tr><td>group2@researchsync.test</td><td>Bryan Lacson</td><td>Ana Reyes</td><td>Adviser Mark Dizon · title <b>needs revision</b></td></tr>
<tr><td>group3@researchsync.test</td><td>Camille Tan</td><td>Ana Reyes</td><td>No adviser yet</td></tr>
<tr><td>group4@researchsync.test</td><td>Daniel Ocampo</td><td>Ramon Villanueva</td><td>Adviser Prof. Ramon Villanueva · title <b>waiting for review</b></td></tr>
<tr><td>group5@researchsync.test</td><td>Erika Navarro</td><td>Ramon Villanueva</td><td>Applied to Joy Fernandez (waiting)</td></tr>
<tr><td>group6@researchsync.test</td><td>Francis Bautista</td><td>Ramon Villanueva</td><td>No adviser yet</td></tr>
</table>
<h2>Class access codes</h2>
<table><tr><th>Class</th><th>Code</th></tr>
<tr><td>Prof. Ana Reyes – BSIT</td><td class="code-big">${ANA}</td></tr>
<tr><td>Prof. Ramon Villanueva – BSIT</td><td class="code-big">${RAMON}</td></tr></table>
${note("These codes change whenever the staff or coordinator presses “New code”, or when the demo data is reset (section 14). The current code is always shown in My College → Access codes.")}
<p>The research repository has <b>50 sample studies</b> (39 from CCS/BSIT and 11 from other colleges). Every sample abstract starts with “SAMPLE DATA” so nobody mistakes it for a real CPSU study.</p>

<h1>3. How the system works (the big picture)</h1>
<table>
<tr><th>#</th><th>Who</th><th>Does what</th></tr>
<tr><td>1</td><td>RDEC</td><td>Creates one Department Staff account per college; sets the AI similarity levels and the list of colleges/programs.</td></tr>
<tr><td>2</td><td>Department Staff</td><td>Creates adviser accounts, appoints program coordinators, imports past research titles, sets adviser limits.</td></tr>
<tr><td>3</td><td>System</td><td>Gives every coordinator their own class access code automatically.</td></tr>
<tr><td>4</td><td>Coordinator</td><td>Gives the code to their class. Only they see the groups that use it.</td></tr>
<tr><td>5</td><td>Student group</td><td>The project manager signs up once for the whole group using the code (college, program and class are filled in by the code).</td></tr>
<tr><td>6</td><td>Student group</td><td>Applies to an adviser; the adviser accepts or declines.</td></tr>
<tr><td>7</td><td>Student group</td><td>Checks a title with the AI (Sentence-BERT) and submits it to the adviser.</td></tr>
<tr><td>8</td><td>Adviser</td><td>Approves, asks for revision, or does not approve; they talk in Messages.</td></tr>
<tr><td>9</td><td>Adviser</td><td>Marks the research as completed; the finished study joins the repository so next year’s AI checks find it.</td></tr>
<tr><td>10</td><td>Everyone</td><td>Sees their own part of the Activity Log; RDEC sees everything.</td></tr>
</table>

<h1>4. RDEC (Research Office)</h1>
${steps(login("research.office@researchsync.test"), `The Dashboard shows the totals for all colleges.`)}
${img("10-rdec-dashboard", "RDEC dashboard.")}
<h2>4.1 Creating a Department Staff account</h2>
${steps(
  `Click ${k("Department Staff")} in the left menu. Each college is a card. A yellow banner lists colleges with no staff yet.`,
  `On a college card (for example College of Engineering) press ${k("Add staff")}.`,
  `Type the staff’s first name, last name, email and a starting password, then save.`,
  `Give the email and password to the staff member. They can now sign in.`,
  `To deactivate, reactivate or reset the password of a staff account, press ${k("Manage")} on its card.`
)}
${img("11-rdec-staff", "Department Staff page: CCS already has Liza Mendoza.")}
<h2>4.2 Settings</h2>
${steps(
  `Click ${k("Settings")}.`,
  `<b>AI similarity levels</b>: change the percentages for “Possible duplicate” (85), “Highly similar” (70) and “Related” (50), then press ${k("Save levels")}.`,
  `<b>Colleges and Programs</b>: to add a program choose the college, type the code and the name, then press ${k("+")}. Press the × on a program or the trash icon on a college to remove it.`
)}
${img("12-rdec-settings", "Settings.")}
<h2>4.3 Activity Log</h2>
<p>Click ${k("Activity Log")} to see everything that happened in the system: sign-ups, applications, reviews, coordinator changes, code changes and account changes, newest first.</p>
${img("13-rdec-activity", "Activity Log (RDEC sees all colleges).")}
${note("A deactivated user who tries to sign in is sent back to the sign-in page with the message “This account is deactivated…”.")}

<h1>5. Department Staff</h1>
${steps(login("staff@researchsync.test"), `Click ${k("My College")}. It has five tabs: Advisers, Student groups, Requests, Program coordinators and Access codes.`)}
${img("20-staff-dashboard", "Staff dashboard.")}
<h2>5.1 Advisers tab</h2>
${steps(
  `Open the ${k("Advisers")} tab.`,
  `To add an adviser, press ${k("New adviser")}, type the name, position (for example “Instructor I”), email and starting password, then save.`,
  `To change how many groups an adviser may take, edit the number in the limit box and press the ✓ button.`,
  `Use the key button to reset an adviser’s password. The <b>Accepting / Not accepting</b> switch opens or closes their advising, and the <b>Active / Inactive</b> switch deactivates the account.`
)}
${img("21-staff-advisers", "Advisers of CCS with their advisee counts and limits.")}
<h2>5.2 Program coordinators tab</h2>
${steps(
  `Open ${k("Program coordinators")}.`,
  `Under BSIT choose an adviser from the list and press ${k("Add")}. That adviser becomes a coordinator and <b>gets their own access code automatically</b>.`,
  `Press the × beside a coordinator’s name to remove them. Their groups go back to the staff (“No class”).`
)}
${img("21-staff-coordinators", "BSIT has two coordinators: Prof. Ana Reyes and Prof. Ramon Villanueva.")}
<h2>5.3 Access codes tab</h2>
${steps(
  `Open ${k("Access codes")}. Each coordinator’s class has a card with its code.`,
  `Press the copy button to copy the code, then send it to that coordinator (or post it to the class).`,
  `Turn the ${k("Sign-up open")} switch off when the class is complete. The code stops accepting sign-ups.`,
  `If a code was shared outside the class, press ${k("New code")} and confirm. The old code stops working at once.`
)}
${img("21-staff-codes", "One code per coordinator.")}
<h2>5.4 Student groups tab</h2>
<p>Lists every group in the college. The <b>Program · Coordinator</b> column shows each group’s class.</p>
${steps(
  `Use the filters ${k("Active")}, ${k("Without adviser")}, ${k("Completed")}, ${k("All")} or type a name in <b>Search student</b>.`,
  `To move a group to another class, choose the coordinator in the group’s drop-down. Choose “No class (handled by staff)” to take it out of every class.`,
  `Press ${k("Assign adviser")} (or ${k("Change adviser")}) to place a group with an adviser directly.`,
  `Press ${k("New group")} to create a group account yourself (for groups that cannot sign up on their own).`
)}
${img("21-staff-students", "The staff see all 7 CCS groups and can move them between classes.")}
<h2>5.5 Requests tab</h2>
<p>Shows change-of-adviser requests from groups. Press ${k("Approve")} (the group’s titles and messages carry over to the new adviser) or ${k("Decline")}.</p>
<h2>5.6 Research Repository</h2>
${steps(
  `Click ${k("Research Repository")}. Staff can press ${k("Import Excel/CSV")} to upload past studies, or ${k("Add")} to type one in.`,
  `The CSV columns are: title, abstract, authors, year, department, program, keywords. Example files are in ${t("researchsync\\supabase\\sample_titles.csv")} and ${t("sample_titles_ccs.csv")}.`,
  `After importing, press ${k("Generate AI vectors")} if it appears, so the AI can search the new titles.`,
  `Anyone can search by keyword, or turn on the AI button to search by meaning.`
)}
${img("26-staff-repository", "Research Repository.")}

<h1>6. Student group: signing up with an access code</h1>
<p>Only the <b>project manager</b> signs up. One account is used by the whole group.</p>
${steps(
  `On the sign-in page press ${k("Create an account")}.`,
  `First name ${t("Liam")}, Last name ${t("Cortez")}, Student ID ${t("2022-01077")}.`,
  `Class access code: type ${t(ANA)} (Prof. Ana Reyes’s class). A green box appears with the program, college and “Class of Prof. Ana Reyes”. If it is red, the code is wrong or sign-up is closed.`,
  `Group members: type the second member’s first and last name. Press ${k("Add member")} for each additional member.`,
  `Email ${t("group7@researchsync.test")}, Password ${t("Test1234!")}, Confirm password ${t("Test1234!")}.`,
  `Press ${k("Create account")}. If asked to check your email, open the confirmation link; otherwise you are signed in.`
)}
${img("03-signup-code", "A valid code shows the program, college and class it belongs to.")}
${tip("The group cannot choose its college or program. The code decides both, so a group cannot pretend to belong somewhere else or pick the wrong one by accident.")}
${note("The button stays disabled until the code is valid and both passwords match.")}

<h1>7. Student group: choosing an adviser</h1>
${steps(
  login("group3@researchsync.test") + " (Camille Tan’s group has no adviser yet.)",
  `Click ${k("My Adviser")}. At the top, check your group members and press ${k("Save group")} if you changed them.`,
  `Under <b>Available advisers</b>, each card shows how many groups the adviser has and how many slots are open.`,
  `Press ${k("Apply as my adviser")} on the adviser you want, for example Dr. Maria Santos.`,
  `Type a reason of at least 10 characters (for example ${t("We would like your guidance on our attendance monitoring capstone.")}) and send.`,
  `The page now shows the application as waiting. You can press ${k("Cancel request")} while it waits.`
)}
${img("41-student-advisers", "Available advisers of CCS.")}

<h1>8. Student group: AI Title Check and submitting a title</h1>
${steps(
  `Click ${k("AI Title Check")}. Wait until the line under the box says <b>AI model ready (Sentence-BERT)</b>.`,
  `Type a title, for example ${t("QR Code-Based Attendance Monitoring System for CPSU Students")}.`,
  `Press ${k("Check with AI")}.`,
  `Read the result: the gauge shows the <b>highest similarity</b> and its label (Possible duplicate / Highly similar / Related / Unique). The <b>Suggestions</b> box gives tips. <b>Closest existing studies</b> lists matches with their meaning and wording scores; press ${k("View abstract")} to read one.`,
  `Change the title to make it more distinct (focus, method, respondents or locale), for example ${t("Geofenced QR Attendance System for On-the-Job Training Students of CPSU")}, and press ${k("Check again")}.`,
  `When you have an adviser, a box appears for a short note. Type a note and press ${k("Submit to my adviser")}.`
)}
${img("42-student-check", "An 87% match is flagged as a possible duplicate of an existing study.")}
${note("Titles can be submitted only after an adviser has accepted the group. Until then the check works but the submit button is not shown.")}
<h2>8.1 Following your titles</h2>
${steps(login("group1@researchsync.test"), `Click ${k("My Titles")}. Each title shows its status and AI similarity. Click a title to see the adviser’s review and every version.`)}
${img("44-student-titles", "Group 1’s approved title.")}
<h2>8.2 Revising a title</h2>
${steps(
  login("group2@researchsync.test"),
  `Click ${k("My Titles")} and open the title marked <b>Needs revision</b>. Read Mark Dizon’s comment.`,
  `Use the revise form: edit the title, run the AI check again, and submit the new version. The adviser sees version 2.`
)}
${img("46-student-revise", "Group 2’s title needs revision.")}

<h1>9. Adviser: accepting a group and reviewing titles</h1>
<h2>9.1 Accepting an application</h2>
${steps(
  login("adviser5@researchsync.test") + " (Joy Fernandez)",
  `Click ${k("Adviser Requests")}. Erika Navarro’s group is waiting, with its members and reason.`,
  `Press ${k("Accept")} (optionally type a welcome note) or ${k("Decline")}. The box at the top right shows how many advisees you have out of your limit.`
)}
${img("50-adviser-requests", "An application waiting for the adviser’s answer.")}
<h2>9.2 Reviewing a title</h2>
${steps(
  login("coordinator2@researchsync.test") + " (Prof. Ramon Villanueva, who also advises Group 4)",
  `Click ${k("Title Reviews")}. Daniel Ocampo’s title is under <b>Waiting</b>. Click it.`,
  `The page shows the title, the group’s note, and the AI check the group ran (similarity and closest studies).`,
  `Choose one: ${k("Approve")} (the title is ready), ${k("Needs revision")} (the group should improve it) or ${k("Not approved")} (the group should propose a new title).`,
  `Type a comment, for example ${t("Good topic. Proceed to Chapter 1.")}, and press ${k("Send review")}.`
)}
${img("51-adviser-reviews", "Title Reviews. Coordinators also have a “My programs” view of their class’s titles.")}
${img("52-adviser-dashboard", "Adviser dashboard (Dr. Grace Lim).")}

<h1>10. Messages between the group and the adviser</h1>
${steps(
  login("group1@researchsync.test"),
  `Click ${k("Messages")}. The conversation with Dr. Grace Lim opens.`,
  `Type in <b>Write a message…</b> and press the send button. Use the paperclip to attach a file (for example a chapter draft).`,
  `Sign out (bottom-left ${k("Sign Out")}), then ${login("adviser3@researchsync.test")} Open ${k("Messages")} to read and reply.`
)}
${img("45-student-messages", "Group 1’s conversation with their adviser.")}
${img("53-adviser-messages", "The same conversation seen by the adviser.")}

<h1>11. Program Coordinator: overseeing a class</h1>
${steps(
  login("coordinator@researchsync.test") + " (Prof. Ana Reyes)",
  `Click ${k("My Programs")} and open ${k("My programs’ groups")}. Only the 4 groups that signed up with Ana’s code are listed. Ramon’s groups are not visible.`,
  `Use ${k("Assign adviser")} / ${k("Change adviser")} for groups in your class, and the ${k("Requests")} tab for their change-of-adviser requests.`,
  `Open ${k("Access codes")} to see and copy your own class code, close sign-up, or make a new code.`,
  `In ${k("Title Reviews")} → ${k("My programs")} you can follow every title of your class. In ${k("Activity Log")} you see only your class’s activity.`
)}
${img("31-coord-groups", "Ana sees only her own class.")}
${img("32-coord-codes", "The coordinator’s Access codes tab.")}
${tip("Try it: sign in as coordinator2@researchsync.test (Ramon). His list shows only Daniel Ocampo, Erika Navarro and Francis Bautista.")}

<h1>12. Finishing a study: marking research as completed</h1>
${steps(
  login("adviser3@researchsync.test"),
  `Click ${k("Title Reviews")} and open Group 1’s approved title.`,
  `Press ${k("Mark research as completed")}. Paste the final abstract and keywords of the finished manuscript, then press ${k("Mark as completed")}.`,
  `The group’s account becomes read-only, and the study is added to the Research Repository with its AI vector.`,
  `Test it: sign in as another group, open AI Title Check and type the same title. The finished study now appears as the top match.`
)}
${note("If this was done by mistake, the staff can press “Reopen group” on that group.")}

<h1>13. A 15-minute demo script for the defense</h1>
<table>
<tr><th>Min</th><th>Account</th><th>What to show</th></tr>
<tr><td>0–2</td><td>research.office@</td><td>Department Staff page; Settings (AI levels).</td></tr>
<tr><td>2–5</td><td>staff@</td><td>My College → Program coordinators (two for BSIT) → Access codes (one per coordinator) → Student groups (classes).</td></tr>
<tr><td>5–7</td><td>(signed out)</td><td>Create an account with code ${ANA}: the code fills in BSIT, CCS and Ana’s class.</td></tr>
<tr><td>7–9</td><td>new group</td><td>My Adviser → apply to Dr. Maria Santos.</td></tr>
<tr><td>9–10</td><td>adviser@</td><td>Adviser Requests → Accept.</td></tr>
<tr><td>10–12</td><td>new group</td><td>AI Title Check: a near-copy title (red), then a distinct title (green) → Submit.</td></tr>
<tr><td>12–13</td><td>adviser@</td><td>Title Reviews → Approve with a comment; Messages.</td></tr>
<tr><td>13–14</td><td>coordinator@ / coordinator2@</td><td>Each coordinator sees only their own class.</td></tr>
<tr><td>14–15</td><td>research.office@</td><td>Activity Log showing every step just done.</td></tr>
</table>
${tip("Use two browser windows (one normal, one Incognito / InPrivate) so you can stay signed in as two accounts at once.")}

<h1>14. Resetting the demo data</h1>
<p>To return the database to exactly the state described in this guide (it deletes everything users did and recreates the demo accounts, classes and groups):</p>
${steps(
  `Open a terminal in ${t("Lady\\researchsync")}.`,
  `Type the command below and press ${k("Enter")}. It takes about one minute.`,
  `It first saves a backup of all data to ${t("C:\\Users\\<you>\\researchsync-backups")}, then prints the new access codes. Use those codes instead of the ones in section 2.`
)}
<pre>node --env-file=.env.local scripts/seed-demo.mjs</pre>
${note("The reset removes every account that is not a demo account (@researchsync.test). Do not run it on a system with real users.")}
${note("The automated test (scripts/e2e-test.mjs, 114 checks) also creates and changes data. Run the reset after running the test.")}

<h1>15. Troubleshooting</h1>
<table>
<tr><th>Problem</th><th>What to do</th></tr>
<tr><td>“Wrong email or password.”</td><td>Check the email spelling. All demo passwords are Test1234! (capital T, ends with !).</td></tr>
<tr><td>“This account is deactivated…”</td><td>Sign in as staff@ (for advisers and groups) or research.office@ (for staff) and reactivate the account.</td></tr>
<tr><td>Access code box turns red</td><td>The code is mistyped, was replaced by a “New code”, or sign-up for that class is closed. Get the current code from My College → Access codes.</td></tr>
<tr><td>AI Title Check stays on “Preparing / Loading AI model…”</td><td>The first load downloads about 25 MB. Wait, check the internet connection, and refresh the page if needed.</td></tr>
<tr><td>Cannot submit a title</td><td>The group needs an adviser first (My Adviser → Apply, and the adviser must accept).</td></tr>
<tr><td>“Apply as my adviser” says Not available</td><td>The adviser’s limit is full or their advising is closed. The staff can raise the limit in My College → Advisers.</td></tr>
<tr><td>A coordinator does not see a group</td><td>The group signed up with another coordinator’s code, or has no class. The staff can move it in My College → Student groups.</td></tr>
<tr><td>Local app: “port 3000 is in use”</td><td>Another copy is running. Close the other terminal, or press Ctrl + C there.</td></tr>
<tr><td>Online app shows an old version</td><td>Vercel rebuilds about 1–2 minutes after each push to GitHub. Refresh after that.</td></tr>
</table>
</body></html>`;

(async () => {
  const dir = path.join(__dirname, "walkthrough");
  fs.writeFileSync(path.join(dir, "index.html"), html);
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const page = await browser.newPage();
  await page.goto("file:///" + path.join(dir, "index.html").replace(/\\/g, "/"), { waitUntil: "load" });
  const out = path.join(__dirname, "..", "RESEARCHSYNC_WALKTHROUGH.pdf");
  await page.pdf({
    path: out, format: "A4", printBackground: true, displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="width:100%;font-size:8px;color:#9ca3af;padding:0 15mm;display:flex;justify-content:space-between"><span>ResearchSync – Walkthrough</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" },
  });
  await browser.close();
  console.log("written", out);
})();
