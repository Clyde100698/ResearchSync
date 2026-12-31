// Renders the manuscript diagrams (SVG) to PNG with headless Chrome.
const puppeteer = require("puppeteer-core");
const path = require("path");
const fs = require("fs");
const OUT = path.join(__dirname, "fig");
fs.mkdirSync(OUT, { recursive: true });

const G = "#166534", GL = "#dcfce7", GM = "#bbf7d0", INK = "#111827", MUTE = "#4b5563";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

// ---------- SVG primitives ----------
function lines(text, x, y, size, lh, anchor = "middle", weight = 400, color = INK) {
  const arr = Array.isArray(text) ? text : [text];
  const y0 = y - ((arr.length - 1) * lh) / 2;
  return arr.map((t, i) => `<text x="${x}" y="${y0 + i * lh}" font-size="${size}" text-anchor="${anchor}" dominant-baseline="middle" font-weight="${weight}" fill="${color}">${esc(t)}</text>`).join("");
}
const box = (x, y, w, h, text, o = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx ?? 8}" fill="${o.fill ?? "#fff"}" stroke="${o.stroke ?? G}" stroke-width="${o.sw ?? 2}"${o.dash ? ' stroke-dasharray="6 4"' : ""}/>` +
  lines(text, x + w / 2, y + h / 2, o.size ?? 15, (o.size ?? 15) * 1.3, "middle", o.weight ?? 400);
const oval = (x, y, w, h, text, o = {}) => box(x, y, w, h, text, { rx: h / 2, fill: o.fill ?? G, ...o }).replace(/fill="#111827"/g, `fill="${o.textColor ?? "#fff"}"`);
const circle = (cx, cy, r, text, o = {}) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${o.fill ?? GL}" stroke="${G}" stroke-width="2"/>` + lines(text, cx, cy, o.size ?? 14, (o.size ?? 14) * 1.25, "middle", o.weight ?? 400);
const store = (x, y, w, h, id, text) =>
  `<path d="M${x + w} ${y} H${x} V${y + h} H${x + w}" fill="none" stroke="${G}" stroke-width="2"/><line x1="${x + 44}" y1="${y}" x2="${x + 44}" y2="${y + h}" stroke="${G}" stroke-width="2"/>` +
  lines(id, x + 22, y + h / 2, 13, 16, "middle", 700) + lines(text, x + 52, y + h / 2, 13, 16, "start");
function arrow(x1, y1, x2, y2, label, o = {}) {
  const mx = (x1 + x2) / 2 + (o.dx ?? 0), my = (y1 + y2) / 2 + (o.dy ?? 0);
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.color ?? MUTE}" stroke-width="${o.sw ?? 1.8}" marker-end="url(#ah)"${o.dash ? ' stroke-dasharray="6 4"' : ""}/>` +
    (label ? `<g>${lines(label, mx, my, o.size ?? 11.5, 14, "middle", 400, MUTE).replace(/<text/g, '<text paint-order="stroke" stroke="#fff" stroke-width="5"')}</g>` : "");
}
const poly = (pts, label, o = {}) =>
  `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${o.color ?? MUTE}" stroke-width="1.8" marker-end="url(#ah)"${o.dash ? ' stroke-dasharray="6 4"' : ""}/>` +
  (label ? lines(label, o.lx, o.ly, 11.5, 14, "middle", 400, MUTE).replace(/<text/g, '<text paint-order="stroke" stroke="#fff" stroke-width="5"') : "");
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Segoe UI, Arial, sans-serif">
<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${MUTE}"/></marker></defs>
<rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
const header = (x, y, w, text) => `<rect x="${x}" y="${y}" width="${w}" height="40" rx="8" fill="${G}"/>` + lines(text, x + w / 2, y + 20, 17, 20, "middle", 700, "#fff");
const list = (x, y, w, h, items, size = 13.5) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${GL}" stroke="${G}" stroke-width="1.5"/>` +
  items.map((t, i) => {
    const parts = Array.isArray(t) ? t : [t];
    return parts.map((s, j) => `<text x="${x + 14}" y="${y + 26 + i * 0 + j * 18}" font-size="${size}" fill="${INK}">${j === 0 ? "• " : "   "}${esc(s)}</text>`).join("");
  }).join("");
function stack(x, y, w, items, size = 13.5) { // bulleted list with auto line spacing
  let cy = y + 24, out = "";
  for (const it of items) {
    const parts = Array.isArray(it) ? it : [it];
    parts.forEach((s, j) => { out += `<text x="${x + 14}" y="${cy}" font-size="${size}" fill="${INK}">${j === 0 ? "• " : "   "}${esc(s)}</text>`; cy += 18; });
    cy += 6;
  }
  return { body: out, h: cy - y };
}

const figs = {};

// 1. Conceptual framework (IPOO)
{
  const cols = [
    ["INPUT", ["Existing research titles", "and abstracts per college", "", ""], [["Existing research titles", "and abstracts of each college"], ["Proposed titles of", "student groups"], ["User accounts, roles,", "colleges and programs"], ["Adviser feedback", "and messages"], ["User requirements of RDEC,", "coordinators, advisers, students"]]],
    ["PROCESS", null, [["Data bank import with", "Sentence-BERT embedding"], ["AI-assisted title checking", "(cosine + trigram similarity)"], ["Adviser application", "and assignment"], ["Title submission, review,", "and revision"], ["Adviser–advisee messaging"], ["Change of adviser", "with carry over"], ["Activity logging"]]],
    ["OUTPUT", null, [["ResearchSync: AI-Assisted", "Centralized Research Title", "Checking and Adviser", "Communication System"]]],
    ["OUTCOME", null, [["Organized, traceable,", "and faster research title", "checking and adviser", "communication at", "CPSU Main Campus"]]],
  ];
  const W = 1180, cw = 250, gap = 50, top = 20;
  let body = "";
  cols.forEach(([name, , items], i) => {
    const x = 20 + i * (cw + gap);
    body += header(x, top, cw, name);
    const s = stack(x, top + 52, cw, items, 13.5);
    body += `<rect x="${x}" y="${top + 52}" width="${cw}" height="300" rx="8" fill="${GL}" stroke="${G}" stroke-width="1.5"/>` + s.body;
    if (i < 3) body += arrow(x + cw + 6, top + 202, x + cw + gap - 6, top + 202, "", { sw: 3, color: G });
  });
  body += poly([[20 + 3 * (cw + gap) + cw / 2, top + 352], [20 + 3 * (cw + gap) + cw / 2, top + 400], [20 + cw / 2, top + 400], [20 + cw / 2, top + 356]], "Feedback (evaluation results and user comments)", { lx: W / 2, ly: top + 400, dash: true });
  figs.conceptual = svg(W, 440, body);
}

// 2. SDLC Agile Scrum
{
  let b = "";
  b += oval(20, 160, 150, 60, "Planning", { size: 16 });
  b += arrow(172, 190, 222, 190);
  b += `<rect x="225" y="20" width="520" height="340" rx="16" fill="#f9fafb" stroke="${G}" stroke-width="2" stroke-dasharray="7 5"/>` + lines("Sprint (repeated for 4 iterations)", 485, 46, 15, 18, "middle", 700, G);
  const ph = [["Design", 485, 110], ["Development", 655, 210], ["Testing", 485, 310], ["Review", 315, 210]];
  ph.forEach(([t, cx, cy]) => (b += circle(cx, cy, 48, t, { size: 14, weight: 600 })));
  b += arrow(530, 130, 615, 175) + arrow(615, 245, 530, 290) + arrow(440, 290, 355, 245) + arrow(355, 175, 440, 130);
  b += lines(["Product backlog", "→ sprint backlog", "→ working increment"], 485, 210, 12.5, 16, "middle", 400, MUTE);
  b += arrow(747, 190, 797, 190);
  b += oval(800, 160, 150, 60, "Deployment", { size: 16 });
  b += arrow(952, 190, 1002, 190);
  b += oval(1005, 160, 150, 60, "Evaluation", { size: 16 });
  b += lines(["Iteration 1: accounts, roles, repository, import", "Iteration 2: AI title check, submission, review, versions", "Iteration 3: messaging, adviser assignment, change of adviser, activity log", "Iteration 4: staff and coordinator roles, completion, end-to-end testing"], 590, 425, 13, 19, "middle", 400, INK);
  figs.sdlc = svg(1180, 480, b);
}

// 3. Architecture
{
  let b = "";
  const tier = (x, title, items, h = 330) => {
    b += header(x, 20, 330, title);
    b += `<rect x="${x}" y="70" width="330" height="${h}" rx="10" fill="${GL}" stroke="${G}" stroke-width="1.5"/>`;
    items.forEach((it, i) => (b += box(x + 20, 88 + i * 62, 290, 50, it, { size: 13.5 })));
  };
  tier(20, "CLIENT (Web Browser)", [["Next.js / React user interface", "(Tailwind CSS)"], ["Sentence-BERT all-MiniLM-L6-v2", "in a Web Worker (Transformers.js)"], ["Supabase client library", "(signed-in session)"], ["Desktop, laptop, tablet, phone"]]);
  tier(425, "APPLICATION (Vercel)", [["Next.js App Router", "(server rendering)"], ["Server actions: account", "creation by staff / RDEC"], ["Session check (proxy)"], ["HTTPS / TLS"]]);
  tier(830, "DATA (Supabase Cloud)", [["Supabase Auth", "(email and password)"], ["PostgreSQL + pgvector + pg_trgm", "(match_titles similarity search)"], ["Row-Level Security policies", "and workflow functions"], ["Storage (attachments)", "and Realtime (messages)"]]);
  b += arrow(352, 200, 423, 200, "HTTPS") + arrow(423, 230, 352, 230);
  b += arrow(757, 200, 828, 200, "API") + arrow(828, 230, 757, 230);
  b += poly([[185, 402], [185, 440], [995, 440], [995, 406]], "Direct database calls with the user's session (title embeddings, queries, messages)", { lx: 590, ly: 440 });
  figs.architecture = svg(1180, 470, b);
}

// 4. Context diagram (DFD 0)
{
  let b = "";
  const C = [590, 330], R = 115;
  b += circle(C[0], C[1], R, ["0", "ResearchSync"], { size: 19, weight: 700, fill: GM });
  const edgeL = (y) => C[0] - Math.sqrt(R * R - (y - C[1]) ** 2), edgeR = (y) => C[0] + Math.sqrt(R * R - (y - C[1]) ** 2);
  const ent = (x, y, t) => (b += box(x, y, 200, 64, t, { rx: 2, size: 15, weight: 600 }));
  const lab = (x, y, t) => (b += lines(t, x, y, 12, 14, "middle", 400, MUTE));
  ent(20, 218, "RDEC"); ent(20, 378, "Department Staff"); ent(960, 218, "Program Coordinator"); ent(960, 378, "Research Adviser"); ent(490, 600, "Student Group");
  // left
  b += arrow(220, 236, edgeL(236) - 3, 236); lab(370, 214, ["Staff accounts, thresholds,", "colleges and programs"]);
  b += arrow(edgeL(264) - 3, 264, 222, 264); lab(370, 282, "Activity log, reports");
  b += arrow(220, 396, edgeL(396) - 3, 396); lab(370, 374, ["Adviser and group accounts, limits,", "coordinators, titles (CSV)"]);
  b += arrow(edgeL(424) - 3, 424, 222, 424); lab(370, 446, ["Groups, requests,", "college activity"]);
  // right
  b += arrow(960, 236, edgeR(236) + 3, 236); lab(810, 214, ["Change-of-adviser", "decisions"]);
  b += arrow(edgeR(264) + 3, 264, 958, 264); lab(810, 282, ["Program groups,", "pending requests"]);
  b += arrow(960, 396, edgeR(396) + 3, 396); lab(810, 374, ["Accept/decline, feedback, approval,", "messages, completion"]);
  b += arrow(edgeR(424) + 3, 424, 958, 424); lab(810, 446, ["Applications, titles,", "messages, group members"]);
  // bottom
  b += arrow(560, 600, 560, C[1] + Math.sqrt(R * R - 30 * 30) + 3); lab(470, 520, ["Members, proposed titles,", "applications, messages"]);
  b += arrow(620, C[1] + Math.sqrt(R * R - 30 * 30) + 3, 620, 598); lab(712, 520, ["AI verdicts, similar", "studies, abstracts, feedback"]);
  figs.dfd0 = svg(1180, 500, `<g transform="translate(0,-180)">${b}</g>`);
}

// 5. DFD level 1
{
  let b = "";
  const pr = (x, y, t) => (b += circle(x, y, 62, t, { size: 13.5 }));
  pr(300, 150, ["1.0", "Manage", "Accounts"]); pr(300, 420, ["2.0", "Import and", "Manage Repository"]);
  pr(590, 150, ["3.0", "Check Title", "with AI"]); pr(590, 420, ["6.0", "Exchange", "Messages"]);
  pr(880, 150, ["5.0", "Submit and", "Review Title"]); pr(880, 420, ["4.0", "Assign", "Adviser"]);
  pr(440, 650, ["7.0", "Complete", "Research"]); pr(740, 650, ["8.0", "Record", "Activity"]);
  const st = (x, y, id, t, w = 165) => (b += store(x, y, w, 34, id, t));
  st(222, 240, "D1", "Profiles"); st(222, 510, "D2", "Research Titles"); st(640, 236, "D3", "Title Checks", 150);
  st(800, 240, "D5", "Proposals"); st(510, 510, "D7", "Messages"); st(800, 510, "D4", "Advisements / Requests", 200); st(840, 633, "D6", "Activity Log");
  const en = (x, y, w, t) => (b += box(x, y, w, 46, t, { rx: 2, size: 13, weight: 600 }));
  const lab = (x, y, t) => (b += lines(t, x, y, 11.5, 14, "middle", 400, MUTE).replace(/<text/g, '<text paint-order="stroke" stroke="#fff" stroke-width="5"'));
  en(20, 40, 150, "RDEC"); en(20, 262, 150, "Department Staff"); en(515, 10, 150, "Student Group"); en(805, 10, 150, "Research Adviser");
  en(1015, 330, 155, "Program Coordinator"); en(1015, 470, 155, "Student Group"); en(20, 620, 160, "Research Adviser"); en(660, 300, 150, ["Student Group /", "Research Adviser"]);
  b += arrow(170, 70, 245, 118); lab(200, 110, "staff accounts");
  b += arrow(120, 262, 248, 185); lab(150, 215, ["adviser and", "group accounts"]);
  b += arrow(120, 308, 250, 385); lab(150, 360, "titles (CSV)");
  b += arrow(300, 212, 300, 238) + arrow(300, 482, 300, 508);
  b += poly([[387, 527], [462, 527], [462, 150], [526, 150]], "existing titles", { lx: 462, ly: 330 });
  b += arrow(590, 56, 590, 86); lab(640, 74, "proposed title");
  b += arrow(632, 196, 676, 234);
  b += arrow(880, 56, 880, 86); lab(950, 74, "review, feedback");
  b += poly([[665, 40], [770, 40], [826, 112]], "submitted title", { lx: 735, ly: 40 });
  b += arrow(880, 212, 880, 238);
  b += arrow(1015, 355, 944, 400); lab(985, 330, "decisions");
  b += arrow(1015, 492, 944, 445); lab(1092, 532, "applications");
  b += arrow(880, 482, 880, 508);
  b += arrow(700, 346, 636, 376); lab(740, 362, "messages, files");
  b += arrow(590, 482, 590, 508);
  b += arrow(180, 643, 376, 650); lab(275, 630, "final abstract");
  b += poly([[400, 602], [400, 575], [330, 575], [330, 546]], "finished study", { lx: 365, ly: 590 });
  b += arrow(502, 650, 676, 650, "events from all processes", { dash: true });
  b += arrow(802, 650, 838, 650);
  figs.dfd1 = svg(1180, 730, b);
}

// 6. ERD
{
  let b = "";
  const ent = (x, y, name, attrs, w = 230) => {
    const h = 34 + attrs.length * 19 + 8;
    b += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="${G}" stroke-width="1.8"/><rect x="${x}" y="${y}" width="${w}" height="30" fill="${G}"/>` + lines(name, x + w / 2, y + 15, 14, 16, "middle", 700, "#fff");
    attrs.forEach((a, i) => (b += `<text x="${x + 10}" y="${y + 48 + i * 19}" font-size="12.5" fill="${INK}" font-family="Consolas, monospace">${esc(a)}</text>`));
  };
  ent(20, 20, "departments", ["PK id", "   code", "   name"], 200);
  ent(20, 180, "programs", ["PK id", "FK department_id", "   code", "   name"], 200);
  ent(20, 380, "program_coordinators", ["PK,FK program_id", "PK,FK user_id"], 200);
  ent(310, 20, "profiles", ["PK id", "   first_name, last_name", "   role", "FK department_id", "   program", "   group_members[]", "   max_advisees", "   advising_active", "   completed_at"], 240);
  ent(310, 330, "research_titles", ["PK id", "   title, abstract", "   authors, year", "FK department_id", "   keywords[]", "   embedding vector(384)", "FK source_proposal_id"], 240);
  ent(310, 580, "activity_log", ["PK id", "FK actor_id", "   action, details", "   created_at"], 240);
  ent(630, 20, "advisements", ["PK id", "FK student_id", "FK adviser_id", "   is_active", "   ended_at, end_reason"]);
  ent(630, 210, "adviser_requests", ["PK id", "   kind, status", "FK student_id", "FK requested_adviser_id", "   reason, decided_by"]);
  ent(630, 420, "title_checks", ["PK id", "FK student_id", "   title, top_score", "   verdict, results"]);
  ent(940, 20, "messages", ["PK id", "FK advisement_id", "FK sender_id", "   body, attachment", "   read_at"], 220);
  ent(940, 210, "proposals", ["PK id", "FK student_id", "FK adviser_id", "FK advisement_id", "   current_title, status"], 220);
  ent(940, 400, "proposal_versions", ["PK id", "FK proposal_id", "   version_no, title", "   top_score, verdict"], 220);
  ent(940, 570, "reviews", ["PK id", "FK proposal_id", "FK reviewer_id", "   decision, comment"], 220);
  const rel = (pts, a, ap, c, cp) => {
    b += `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${MUTE}" stroke-width="1.6"/>`;
    b += lines(a, ap[0], ap[1], 12.5, 14, "middle", 700, G) + lines(c, cp[0], cp[1], 12.5, 14, "middle", 700, G);
  };
  rel([[120, 119], [120, 180]], "1", [130, 130], "N", [130, 170]);
  rel([[120, 299], [120, 380]], "1", [130, 310], "N", [130, 370]);
  rel([[220, 60], [310, 60]], "1", [230, 50], "N", [300, 50]);
  rel([[310, 200], [260, 200], [260, 420], [220, 420]], "1", [300, 190], "N", [230, 410]);
  rel([[310, 215], [285, 215], [285, 620], [310, 620]], "1", [300, 228], "N", [300, 610]);
  rel([[550, 60], [630, 60]], "1", [560, 50], "N", [620, 50]);
  rel([[550, 222], [630, 222]], "1", [560, 212], "N", [620, 212]);
  rel([[550, 180], [595, 180], [595, 470], [630, 470]], "1", [560, 170], "N", [620, 460]);
  rel([[860, 60], [940, 60]], "1", [870, 50], "N", [930, 50]);
  rel([[860, 120], [900, 120], [900, 260], [940, 260]], "1", [870, 110], "N", [930, 250]);
  rel([[1050, 347], [1050, 400]], "1", [1060, 358], "N", [1060, 390]);
  rel([[1160, 300], [1175, 300], [1175, 620], [1160, 620]], "1", [1168, 290], "N", [1168, 632]);
  rel([[940, 320], [910, 320], [910, 560], [572, 560], [572, 480], [550, 480]], "1", [930, 310], "0..1", [575, 468]);
  figs.erd = svg(1190, 700, b);
}

// 7. Overall process flow (vertical with decision)
{
  let b = "";
  const cx = 420, w = 380;
  const steps = [
    ["Department Staff imports the college's titles,", "creates advisers, and assigns coordinators"],
    ["Project manager registers the group with the", "coordinator's access code (college, program, class)"],
    ["Project manager lists the group members"],
    ["Group checks the proposed title with AI", "(verdict, similar studies, abstracts)"],
    ["Group applies to an adviser of its college"],
  ];
  let y = 20;
  b += oval(cx - 70, y, 140, 44, "Start", { size: 15 }); y += 44;
  for (const s of steps) { b += arrow(cx, y + 2, cx, y + 26); y += 28; b += box(cx - w / 2, y, w, 56, s, { size: 13.5 }); y += 56; }
  b += arrow(cx, y + 2, cx, y + 26); y += 28;
  const dy1 = y; b += `<polygon points="${cx},${y} ${cx + 120},${y + 45} ${cx},${y + 90} ${cx - 120},${y + 45}" fill="${GL}" stroke="${G}" stroke-width="2"/>` + lines(["Adviser", "accepts?"], cx, y + 45, 13.5, 17);
  b += poly([[cx + 120, y + 45], [cx + 300, y + 45], [cx + 300, dy1 - 56], [cx + w / 2 + 4, dy1 - 56]], "No: apply to another adviser", { lx: cx + 300, ly: y + 15 });
  y += 90; b += arrow(cx, y + 2, cx, y + 26); b += lines("Yes", cx + 22, y + 13, 12.5, 14, "middle", 700, G); y += 28;
  const sub = y; b += box(cx - w / 2, y, w, 56, ["Group submits the title to the adviser"], { size: 13.5 }); y += 56;
  b += arrow(cx, y + 2, cx, y + 26); y += 28;
  b += `<polygon points="${cx},${y} ${cx + 120},${y + 45} ${cx},${y + 90} ${cx - 120},${y + 45}" fill="${GL}" stroke="${G}" stroke-width="2"/>` + lines(["Adviser", "approves?"], cx, y + 45, 13.5, 17);
  b += poly([[cx - 120, y + 45], [cx - 300, y + 45], [cx - 300, sub + 28], [cx - w / 2 - 4, sub + 28]], "No: revise with feedback", { lx: cx - 300, ly: y + 15 });
  y += 90; b += arrow(cx, y + 2, cx, y + 26); b += lines("Yes", cx + 22, y + 13, 12.5, 14, "middle", 700, G); y += 28;
  for (const s of [["Group conducts the study, consulting the", "adviser through messages"], ["Adviser marks the research as completed", "(final title, abstract, keywords)"], ["Study is added to the repository and", "checked against by the next groups"]]) {
    b += box(cx - w / 2, y, w, 56, s, { size: 13.5 }); y += 56; b += arrow(cx, y + 2, cx, y + 26); y += 28;
  }
  b += oval(cx - 70, y, 140, 44, "End", { size: 15 }); y += 44;
  b += box(cx + 225, sub + 120, 230, 96, ["Change of adviser (any time):", "request → coordinator decides →", "records carry over"], { size: 12.5, dash: true, fill: "#f9fafb" });
  figs.processflow = svg(900, y + 20, b);
}

// 8-12. User flows
function userFlow(role, branches, pre) {
  const W = 1180, bw = Math.min(260, (W - 40) / branches.length - 16);
  let b = "", y = 20;
  b += oval(W / 2 - 70, y, 140, 44, "Start", { size: 15 }); y += 44;
  b += arrow(W / 2, y + 2, W / 2, y + 26); y += 28;
  if (pre) { b += box(W / 2 - 170, y, 340, 62, pre, { size: 13.5 }); y += 62; b += arrow(W / 2, y + 2, W / 2, y + 26); y += 28; }
  b += box(W / 2 - 130, y, 260, 48, "Log in (email and password)", { size: 13.5 }); y += 48;
  b += arrow(W / 2, y + 2, W / 2, y + 26); y += 28;
  b += box(W / 2 - 130, y, 260, 48, `${role} Dashboard`, { size: 14, weight: 700, fill: GL }); y += 48;
  const top = y + 40;
  const total = branches.length * (bw + 16) - 16, x0 = (W - total) / 2;
  b += `<line x1="${x0 + bw / 2}" y1="${y + 20}" x2="${x0 + total - bw / 2}" y2="${y + 20}" stroke="${MUTE}" stroke-width="1.8"/><line x1="${W / 2}" y1="${y}" x2="${W / 2}" y2="${y + 20}" stroke="${MUTE}" stroke-width="1.8"/>`;
  let maxH = 0;
  branches.forEach(([title, items], i) => {
    const x = x0 + i * (bw + 16);
    b += arrow(x + bw / 2, y + 20, x + bw / 2, top - 2);
    b += box(x, top, bw, 44, title, { size: 13.5, weight: 700, fill: G }).replace(/fill="#111827"/g, 'fill="#fff"');
    const s = stack(x, top + 50, bw, items, 12.5);
    b += `<rect x="${x}" y="${top + 50}" width="${bw}" height="${s.h}" rx="6" fill="#f9fafb" stroke="#d1d5db"/>` + s.body;
    maxH = Math.max(maxH, s.h + 50);
  });
  y = top + maxH + 20;
  b += arrow(W / 2, y, W / 2, y + 24); y += 26;
  b += oval(W / 2 - 70, y, 140, 44, "Log out", { size: 15 }); y += 44;
  return svg(W, y + 20, b);
}
figs.flow_ro = userFlow("RDEC", [
  ["Department Staff", [["Create staff account", "for each college"], "Reset staff password", ["Activate or deactivate", "staff accounts"]]],
  ["Activity Log", [["View the activity of", "all colleges"], "Filter by college or action"]],
  ["Settings", [["Manage colleges and", "programs"], ["Adjust AI similarity", "thresholds"]]],
  ["Repository", [["Search studies and", "read abstracts"]]],
]);
figs.flow_staff = userFlow("Department Staff", [
  ["Advisers", [["Create adviser accounts"], ["Set advisee limit and", "Accepting switch"]]],
  ["Access Codes", [["View the codes of each", "program and coordinator"], ["Renew or close a code"]]],
  ["Student Groups", [["Create group accounts", "when needed"], ["Assign or change", "adviser"], ["Reopen a completed", "group"]]],
  ["Program Coordinators", [["Assign one or more", "coordinators per program"], "Remove a coordinator"]],
  ["Requests", [["Decide change-of-adviser", "requests (programs", "without coordinator)"]]],
  ["Repository", [["Import the college's", "titles (Excel/CSV)"], ["Add or edit studies"]]],
]);
figs.flow_coord = userFlow("Program Coordinator", [
  ["My Class", [["View the groups of", "own class and advisers"], ["Change a group's", "adviser"]]],
  ["Access Codes", [["Give own code to", "the class"], ["Renew or close", "sign-up"]]],
  ["Requests", [["Approve or decline", "change-of-adviser", "requests with reason"]]],
  ["Advising", [["Same functions as a", "Research Adviser for", "own advisee groups"]]],
  ["Activity", [["View activity of", "own programs"]]],
]);
figs.flow_adviser = userFlow("Research Adviser", [
  ["Applications", [["View applicant group", "and members"], "Accept or decline"]],
  ["Title Reviews", [["Read title and AI", "check result"], ["Approve, or request", "revision with feedback"]]],
  ["Messages", [["Chat with advisee", "groups"], "Send attachments"]],
  ["Completion", [["Mark research as", "completed (final", "abstract, keywords)"]]],
  ["Repository", [["Search studies and", "read abstracts"]]],
]);
figs.flow_student = userFlow("Student Group", [
  ["My Group", [["List group members", "(project manager)"]]],
  ["Check Title", [["Enter proposed title"], ["View verdict, similar", "studies, suggestions"]]],
  ["My Adviser", [["Apply to an adviser", "of own college"], ["Request change of", "adviser with reason"]]],
  ["My Titles", [["Submit title to", "adviser"], ["Revise after", "feedback"]]],
  ["Messages", [["Chat with adviser"], "Send attachments"]],
], ["Sign up with the coordinator's access code", "(sets the college, program, and class)"]);

(async () => {
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, userDataDir: path.join(__dirname, "chrome-prof2"), args: ["--no-first-run"] });
  const page = await browser.newPage();
  for (const [name, s] of Object.entries(figs)) {
    const w = +s.match(/width="(\d+)"/)[1], h = +s.match(/height="(\d+(?:\.\d+)?)"/)[1];
    await page.setViewport({ width: w, height: Math.ceil(h), deviceScaleFactor: 2 });
    await page.setContent(`<html><body style="margin:0">${s}</body></html>`);
    await page.screenshot({ path: path.join(OUT, name + ".png"), clip: { x: 0, y: 0, width: w, height: Math.ceil(h) } });
    console.log("saved", name, w, h);
  }
  await browser.close();
})();
