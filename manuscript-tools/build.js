// Generates the ResearchSync capstone manuscript in the format of CAPSTONE_BOOK_FINAL_LATEST.docx
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, BorderStyle,
  AlignmentType, HeadingLevel, Header, Footer, PageNumber, NumberFormat, LevelFormat,
  VerticalAlign, ShadingType, ImageRun,
} = require("docx");

const OUT = process.argv[2] || "RESEARCHSYNC_MANUSCRIPT.docx";
const LOG = path.join(__dirname, "e2e.log");
const FONT = "Courier New";
const TEXT_W = 8640; // 12240 - 2160 left - 1440 right

// ---------- inline text: {{...}} = highlighted placeholder, *...* = italic ----------
function runs(text, base = {}) {
  const out = [];
  for (const part of text.split(/(\{\{.*?\}\}|\*[^*]+\*)/)) {
    if (!part) continue;
    if (part.startsWith("{{")) out.push(new TextRun({ ...base, text: `[${part.slice(2, -2)}]`, highlight: "yellow" }));
    else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) out.push(new TextRun({ ...base, text: part.slice(1, -1), italics: true }));
    else out.push(new TextRun({ ...base, text: part }));
  }
  return out;
}

const DOUBLE = { line: 480, before: 0, after: 0 };
const p = (text, o = {}) => new Paragraph({ children: runs(text, o.run), spacing: DOUBLE, indent: o.noIndent ? undefined : { firstLine: 720 }, alignment: o.align ?? AlignmentType.LEFT, keepNext: o.keepNext });
const center = (text, o = {}) => new Paragraph({ children: runs(text, o.run), alignment: AlignmentType.CENTER, spacing: { line: o.line ?? 480, before: o.before ?? 0, after: o.after ?? 0 }, pageBreakBefore: o.pageBreak });
const chapterNo = (t) => new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: t, bold: true })], alignment: AlignmentType.CENTER, spacing: { line: 480, before: 0, after: 0 } });
const h1 = (t, pageBreak) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)], pageBreakBefore: pageBreak });
const h2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] });
const h3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] });
const item = (label, text) => new Paragraph({ children: [new TextRun(label + "\t"), ...runs(text)], spacing: DOUBLE, indent: { left: 1080, hanging: 360 }, tabStops: [{ type: "left", position: 1080 }], alignment: AlignmentType.LEFT });
const bullet = (text) => new Paragraph({ children: runs(text), numbering: { reference: "bul", level: 0 }, spacing: DOUBLE, alignment: AlignmentType.LEFT });
const term = (name, text) => new Paragraph({ children: [new TextRun({ text: name + ". ", bold: true }), ...runs(text)], spacing: DOUBLE, indent: { firstLine: 720 }, alignment: AlignmentType.LEFT });
const blank = () => new Paragraph({ children: [], spacing: DOUBLE });
const placeholder = (text) => new Paragraph({ children: runs(`{{${text}}}`), alignment: AlignmentType.CENTER, spacing: { line: 480, before: 240 } });
const ref = (text) => new Paragraph({ children: runs(text), spacing: DOUBLE, indent: { left: 720, hanging: 720 } });

let tableNo = 0, figNo = 0;
const tables = [], figures = [];

function caption(title) {
  tableNo++;
  tables.push(title);
  return [
    new Paragraph({ children: [new TextRun({ text: `Table ${tableNo}`, bold: true })], spacing: { line: 480, before: 240 }, keepNext: true }),
    new Paragraph({ children: [new TextRun({ text: title, italics: true })], spacing: { line: 480 }, keepNext: true }),
  ];
}

const LINE = { style: BorderStyle.SINGLE, size: 8, color: "000000" };
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
function table(title, headers, rows, widths, note, opts = {}) {
  const sum = widths.reduce((a, b) => a + b, 0);
  const w = widths.map((x) => Math.round((x / sum) * TEXT_W));
  w[w.length - 1] += TEXT_W - w.reduce((a, b) => a + b, 0);
  const cell = (text, i, header, last) => new TableCell({
    width: { size: w[i], type: WidthType.DXA },
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    verticalAlign: VerticalAlign.CENTER,
    borders: { top: NONE, left: NONE, right: NONE, bottom: header ? LINE : NONE },
    children: [new Paragraph({
      children: runs(String(text), { size: opts.size ?? 21, bold: header || (last && opts.boldLast) }),
      alignment: i > 0 && opts.centerCols?.includes(i) ? AlignmentType.CENTER : AlignmentType.LEFT,
      spacing: { before: 40, after: 40 },
    })],
  });
  const t = new Table({
    width: { size: TEXT_W, type: WidthType.DXA },
    columnWidths: w,
    alignment: AlignmentType.CENTER,
    borders: { top: LINE, bottom: LINE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true)) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, false, ri === rows.length - 1)) })),
    ],
  });
  const out = [...caption(title), t];
  if (note) out.push(new Paragraph({ children: [new TextRun({ text: "Note. ", italics: true, size: 21 }), ...runs(note, { size: 21 })], spacing: { before: 120, after: 240 } }));
  else out.push(new Paragraph({ children: [], spacing: { after: 240 } }));
  return out;
}

const FIGDIR = path.join(__dirname, "fig");
function pngSize(buf) { return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; }
function figure(title, what, img, credit) {
  figNo++;
  figures.push(title);
  if (img) {
    const buf = fs.readFileSync(path.join(FIGDIR, img + ".png"));
    const { w, h } = pngSize(buf);
    let width = 576, height = Math.round((h / w) * 576);
    if (height > 640) { height = 640; width = Math.round((w / h) * 640); }
    const out = [
      new Paragraph({ children: [new ImageRun({ type: "png", data: buf, transformation: { width, height }, altText: { title, description: what, name: img } })], alignment: AlignmentType.CENTER, spacing: { before: 240, after: 120 }, keepNext: true }),
      new Paragraph({ children: [new TextRun({ text: `Figure ${figNo}. `, bold: true }), new TextRun(title)], alignment: AlignmentType.CENTER, spacing: { before: 120, after: credit ? 0 : 360 } }),
    ];
    if (credit) out.push(new Paragraph({ children: [new TextRun({ text: credit, size: 18, italics: true })], alignment: AlignmentType.CENTER, spacing: { after: 360 } }));
    return out;
  }
  const box = { style: BorderStyle.DASHED, size: 6, color: "808080", space: 8 };
  return [
    new Paragraph({
      children: [new TextRun({ break: 3 }), ...runs(`{{Insert Figure ${figNo}: ${what}}}`), new TextRun({ break: 3 })],
      alignment: AlignmentType.CENTER,
      border: { top: box, bottom: box, left: box, right: box },
      spacing: { before: 240, after: 120, line: 276 },
      indent: { left: 720, right: 720 }, keepLines: true,
      keepNext: true,
    }),
    new Paragraph({ children: [new TextRun({ text: `Figure ${figNo}. `, bold: true }), new TextRun(title)], alignment: AlignmentType.CENTER, spacing: { before: 120, after: 360 } }),
  ];
}

// ---------- end-to-end test results (real run) ----------
const log = fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8") : "";
const results = [...log.matchAll(/^(PASS|FAIL)\s+(.+?)(?:\s+—\s+(.*))?$/gm)].map((m) => ({ ok: m[1] === "PASS", label: m[2].trim(), extra: m[3] || "" }));
const CATS = [
  ["Class access codes and group registration", /access code|code of each coordinator|sign-up|move itself|move a group|class's coordinator|another coordinator's class|class must belong|class passes|in no class|go back to the staff|receives a group/i],
  ["Role-based access control and separation of duties", /cannot raise|own role|insert advisements|cannot change adviser limits|cannot edit advisers|cannot assign advisers|cannot approve|pretending|cannot decide change|cannot mark itself|cannot complete someone|advisers of their own college|stay under a program/i],
  ["Research repository and data bank import", /imports titles|does not encode titles|oversees but does not encode|Repository has|blocked from adding/i],
  ["AI-assisted title checking", /Near-copy|Reworded|Unrelated title|Title check is recorded|AI check now finds/i],
  ["Adviser application and assignment", /not accepting|lists the group members|applies to an adviser|one pending|sees the applicant|cannot answer|accepts the application|now has an adviser|directory/i],
  ["Title proposal submission, feedback, and versions", /without adviser cannot submit|submits title|must write feedback|requests revision|revises title|approves version|approved at version|no longer be changed/i],
  ["Adviser and advisee communication", /sends message|replies|cannot be edited|mark the student's message|Conversation becomes/i],
  ["Change of adviser and carry over of records", /Change request|requests a change|declining|approves the change|carried over to|Previous adviser|limit is enforced|changes the adviser directly|carried back/i],
  ["Program coordinator management", /program coordinator|appoint coordinators|two coordinators|New program coordinator|Removed coordinator|Hand-over/i],
  ["Group completion and reopening", /Completion needs|marks the group|Finished study|slot is freed|read-only \(cannot|record is frozen|reopen/i],
  ["Activity log", /activity log|advisee's activity/i],
];
const catOf = (label) => (CATS.find(([, re]) => re.test(label)) || ["Other"])[0];
const byCat = {};
for (const r of results) (byCat[catOf(r.label)] ??= []).push(r);
const passed = results.filter((r) => r.ok).length;
const scoreOf = (re) => (results.find((r) => re.test(r.label))?.extra.match(/\d+%/) || [null])[0];

// ---------- content ----------
const TITLE = "RESEARCHSYNC: AI-ASSISTED CENTRALIZED RESEARCH TITLE CHECKING AND ADVISER COMMUNICATION SYSTEM";
const SYS = "ResearchSync: AI-Assisted Centralized Research Title Checking and Adviser Communication System";

const prelim = [
  center(TITLE, { run: { bold: true } }),
  blank(), blank(),
  center("A Capstone Project"),
  center("Presented to the Faculty of the Graduate School"),
  center("State University of Northern Negros"),
  center("Sagay City, Negros Occidental"),
  blank(), blank(),
  center("In Partial Fulfillment"),
  center("of the Requirements for the Degree"),
  center("Master in Information Technology"),
  blank(), blank(),
  center("By:"),
  center("LADY KATRINA C. LACSON", { run: { bold: true } }),
  blank(), blank(),
  center("January 30, 2027"),
];
for (const [name, what] of [
  ["APPROVAL SHEET", "Approval Sheet: adviser, panel members, and Dean of the Graduate School signatures"],
  ["ACKNOWLEDGEMENT", "Acknowledgement"],
  ["DEDICATION", "Dedication"],
  ["ABSTRACT", "Abstract (about 250 words, written after the evaluation is completed) and Keywords"],
  ["TABLE OF CONTENTS", "Table of Contents: in Word, use References > Table of Contents; chapter headings already use Heading styles"],
  ["LIST OF TABLES", "List of Tables"],
  ["LIST OF FIGURES", "List of Figures"],
]) prelim.push(center(name, { run: { bold: true }, pageBreak: true }), placeholder(what));

// ===== CHAPTER I =====
const ch1 = [
  chapterNo("CHAPTER I"),
  h1("INTRODUCTION"),
  h2("Background of the Study"),
  p("Research is an essential component of higher education, particularly in institutions that aim to develop students' critical thinking, problem-solving, and analytical skills. Through research, students are given the opportunity to identify relevant problems, explore possible solutions, generate knowledge, and contribute to the development of their respective fields. However, the research process can be challenging, especially during its initial stages. One of the important steps that students must undertake is the selection and checking of research titles. A research title serves as the initial representation of a study because it provides an overview of its focus, scope, and intended direction."),
  p("Related studies show that the records of completed research in Philippine higher education institutions are often kept in a decentralized and manual manner. Cofino et al. (2022), who developed a repository platform for research offices at Central Philippines State University, observed that many universities in the Philippines keep their thesis records in file cabinets or folders, and that universities usually encounter problems when they retrieve files from previous years to check for duplicates. They also noted that research coordinators are tasked with eliminating the duplication of thesis titles, and that unorganized filing requires more time and effort in searching and retrieving files. More recently, Prudente et al. (2026) observed that most Philippine higher education institutions still rely on manual processes for research title approval, record tracking, and archiving, and that research coordinators frequently encounter duplicated capstone topics, inconsistent repository formats, and difficulty in retrieving past studies. Chio et al. (2022) likewise concluded that a repository of completed theses helps mitigate the duplication of research topics, while Adriano et al. (2025) identified duplicate and inconsistent data and difficulty in tracking the status of proposals as problems of research management."),
  p("Even when past titles are available, checking a proposed title against them is difficult when it depends on reading through lists or matching keywords. Research titles serve as the first point of screening for duplicate studies (Abughazalah et al., 2024; Hammer et al., 2023), but two titles can describe the same study using different words. Rahman et al. (2025) found that a Sentence-BERT model detected the similarity of undergraduate thesis titles with 93% accuracy and outperformed word-based methods such as TF-IDF and Latent Semantic Analysis, which shows that comparing titles by their words alone can miss titles that are similar in meaning."),
  p("Communication between advisers and advisees is another recurring concern. Studies of research advising in the Philippines identify clear communication and timely, constructive feedback as central to the successful completion of research (Delos Santos, 2025; Friales et al., 2023; Perez, 2026). In practice, however, advising is often carried out through general-purpose applications. The research advisers interviewed by Bacus et al. (2026) used online chat applications for instant communication, Facebook Messenger for sharing files and following up on their advisees, and video conferencing for consultations, and one adviser noted that \u201calthough we converse through Messenger, there may be gaps in the communication.\u201d At Daystar University, supervisors who relied on email, phone calls, and Zoom continued to face challenges in allocation and follow-up, and some took over a month to give feedback instead of the required two weeks (Lando & Wambua, 2024). Bahtilla (2024) attributed late supervisory feedback to heavy workload, late submissions by students, and the lack of engagement with the feedback given."),
  p("Students also have difficulty accessing previous studies that could guide the direction of their own research. Lobo (2023) found that undergraduate thesis students of a local college in the Philippines considered the lack of adequate scientific resources in the library a moderate difficulty, and that they found it difficult and time-consuming to find related literature connected to their studies. Arnoco and Naparan (2024) similarly found that student researchers struggled with the limited availability of related studies, and Prudente et al. (2026) noted that manual processes lead to repetitive titles and limited access to previous works."),
  p("Finally, when consultations take place across separate channels, the history of how a research title was developed is difficult to establish. Cofino et al. (2022) noted that manual processes delay the work of research offices, while students valued the thesis management system described by Lando and Wambua (2024) because it allowed them to track the progress and approval status of their documents. Christanto and Singgalen (2023) likewise designed their thesis guidance system so that supervisors keep records of feedback and revisions, and Hernandez (2025) found that a digital monitoring system improved documentation workflows, transparency, and accountability."),
  p("The same conditions exist in Central Philippines State University (CPSU) Main Campus. Communication between research advisers and advisees regarding research title checking, revisions, feedback, and other related concerns is currently carried out through different and separate means such as Facebook Messenger and Gmail. Records of existing research titles are likewise kept separately by each college, which makes it difficult for students and advisers to determine whether a proposed title has already been conducted in the university."),
  p("The emergence of artificial intelligence (AI) provides an opportunity to address some of these problems. Sentence-BERT represents the meaning of a sentence as a vector that can be compared with other sentences in seconds (Reimers & Gurevych, 2019), which makes it practical to compare a proposed title with every existing title of the university. AI should not replace the expertise and judgment of research advisers, but it can serve as a supplementary tool that helps students identify possible duplication before formal evaluation, so that consultations with advisers become more productive."),
  p("Based on the related studies and the current practice in CPSU Main Campus, the study addressed the following problems:", { noIndent: true }),
  item("1.", "the research titles of the colleges are kept separately and manually, which makes past studies difficult to retrieve and allows research topics to be duplicated (Cofino et al., 2022; Prudente et al., 2026);"),
  item("2.", "proposed titles are difficult to check against existing studies, especially when a similar study is described in different words (Rahman et al., 2025);"),
  item("3.", "communication between advisers and advisees is scattered across general-purpose applications such as Messenger and email, which leads to gaps in communication and delayed feedback (Bacus et al., 2026; Lando & Wambua, 2024);"),
  item("4.", "students have limited access to previous studies that could guide their own research (Arnoco & Naparan, 2024; Lobo, 2023);"),
  item("5.", "there is no complete record of the feedback, revisions, and responses exchanged while a research title is developed (Christanto & Singgalen, 2023; Lando & Wambua, 2024); and"),
  item("6.", "a system developed for these needs must be shown to meet accepted standards of software quality before it is adopted by the university (Batoon et al., 2022; ISO/IEC, 2011)."),
  p("ResearchSync was developed to address these problems. By providing a centralized platform supported by AI-assisted title checking, the system aims to improve the organization of research-related information, facilitate communication, support timely feedback, and provide a traceable record of the development of each research title. Each specific objective of the study responds to the problem of the same number, and Chapter IV presents the results for each objective in the same order."),

  h3("Background of the Institution"),
  p("Central Philippines State University (CPSU) is a state university in the province of Negros Occidental with its Main Campus located in Barangay Camingawan, Kabankalan City. The Main Campus sits on a 4,653.7-hectare land reservation 19 kilometers from Kabankalan City and 17 kilometers from the town of Mabinay, Negros Oriental (Central Philippines State University [CPSU], n.d.)."),
  p("The university began as the Negros Occidental National Agricultural School (NONAS), created by Republic Act No. 43 on October 2, 1946 and opened on August 1, 1947. It was among the first agricultural schools in the country established by a Filipino superintendent, Professor Jose F. Crisanto, immediately after World War II. NONAS was converted into the Negros Occidental Agricultural College (NOAC) by Presidential Authority on September 6, 1977, and into the Negros State College of Agriculture (NSCA) by Republic Act No. 9141 on July 3, 2001. Through Republic Act No. 10228 of October 19, 2012, NSCA became Central Philippines State University (CPSU, n.d.)."),
  p("Today, CPSU has campuses in the City of Sipalay; the municipalities of Hinoba-an, Cauayan, Ilog, and Candoni in the south; Hinigaran and Moises Padilla in central Negros; and the cities of Victorias and San Carlos in the north. The university upholds the academic culture that \u201cToday is better than yesterday and tomorrow will be better than today\u201d (CPSU, n.d.). Its research activities are managed by the Research, Development and Extension Center (RDEC)."),
  p("The Main Campus serves as the administrative center of the university and houses seven (7) colleges that offer undergraduate programs: the College of Agriculture and Forestry (CAF), the College of Teacher Education (COTED), the College of Engineering (COE), the College of Arts and Sciences (CAS), the College of Computer Studies (CCS), the College of Hospitality Management (CHM), and the College of Criminal Justice Education (CCJE)."),
  p("Undergraduate students of the Main Campus complete a capstone project or thesis as part of their degree requirements. Depending on the program, this work may begin as early as the third year and end in the fourth year. Each college keeps its own records of completed studies, and each group of students is guided by a research adviser from the faculty."),

  h3("The Developed System"),
  p(`${SYS} is a web-based system that centralizes the existing research titles of the colleges of CPSU Main Campus, checks proposed titles against these records using artificial intelligence, and provides a dedicated channel for communication between research advisers and their advisee groups. The AI feature uses Sentence-BERT, a language model that represents the meaning of a title as a numerical vector, so that titles that use different words but mean nearly the same thing can still be detected as similar.`),
  p("The system recognizes five (5) types of users. The Research, Development and Extension Center (RDEC) creates the accounts of the Department Staff, monitors the activity log, and maintains the system settings. The Department Staff of each college encodes the college's records: adviser accounts, the assignment of program coordinators, the advisee limits of advisers, and the import of the college's existing research titles. Student groups register their own accounts using an access code. Each program coordinator has their own code, which they give to their class. The code assigns the group to its college, program, and class, so a group cannot register under the wrong one, by accident or on purpose. A group is overseen only by the coordinator whose code it used, which allows a program to have several coordinators with separate classes. Groups that are in no class, such as those whose coordinator was removed, are handled by the Department Staff, who can place a group in a coordinator's class or create a group's account directly. Program Coordinators oversee the student groups of their programs and decide requests for a change of adviser. Research Advisers review the titles submitted by their advisee groups and communicate with them. Each student group uses a single account held by its project manager, who lists the members of the group."),
  p("When a group finishes its study, the adviser marks the research as completed. The system then adds the finished study, with its abstract, to the repository so that the titles of the next groups are also checked against it."),

  h2("Objective of the Study"),
  h3("General Objective"),
  p(`This study aimed to develop ${SYS} for Central Philippines State University (CPSU) Main Campus.`),
  p("Specifically, the study sought to:", { noIndent: true }),
  item("1.", "develop a centralized system for storing and managing existing research titles;"),
  item("2.", "integrate AI-assisted checking to identify existing or similar research titles;"),
  item("3.", "facilitate communication between research advisers and advisees;"),
  item("4.", "provide access to view the abstracts of previous research studies;"),
  item("5.", "develop an activity log for documenting the actions, feedback, revisions, and responses of advisers and advisees; and"),
  item("6.", "evaluate the system using the ISO/IEC 25010 software product quality model in terms of functional suitability, performance efficiency, compatibility, usability, reliability, security, maintainability, and portability."),
  p("Each specific objective answers the problem of the same number stated in the Background of the Study, and its result is presented in Chapter IV."),

  h2("Conceptual Framework"),
  p("The study followed an Input–Process–Output–Outcome (IPOO) conceptual framework, as illustrated in Figure 1. The model distinguishes the data and requirements entered into the system, the processes that the system performs, the outputs that it produces, and the intended outcome for the institution."),
  ...figure("Conceptual Framework of the Study (Input–Process–Output–Outcome)", "IPOO diagram. Input: existing research titles and abstracts of each college, proposed titles of student groups, user accounts and roles, adviser feedback and messages. Process: data bank import with Sentence-BERT embedding, AI-assisted title checking, title submission and review, adviser–advisee messaging, adviser assignment and change of adviser, activity logging. Output: ResearchSync system. Outcome: organized, traceable, and faster research title checking and adviser communication at CPSU Main Campus. Feedback loop from Outcome back to Input.", "conceptual"),
  h3("Narrative of the Conceptual Framework"),
  p("The input consists of the existing research titles and abstracts of each college, the titles proposed by student groups, the user accounts and roles encoded by the Department Staff, and the feedback and messages exchanged by advisers and advisees. The functional and non-functional requirements of the RDEC, coordinators, advisers, and students also serve as input to the design of the system."),
  p("The process covers the activities performed by the system. Existing titles are imported into a central repository and converted into meaning vectors by the Sentence-BERT model. A proposed title is compared against the repository, and the system returns the most similar studies together with a similarity score and a verdict. Groups submit their titles to their advisers, who approve them or request revisions with written feedback. Advisers and advisees exchange messages and files within the system, while every important action is recorded in the activity log."),
  p("The output is the ResearchSync system, deployed as a web application that can be accessed by all users through a web browser. The intended outcome is a more organized, traceable, and efficient process of research title checking and adviser communication in CPSU Main Campus. The results of the evaluation are fed back into the system for further improvement."),

  h2("Significance of the Study"),
  p("The study will be beneficial to the following:"),
  term("Central Philippines State University – Main Campus", "The university, particularly its undergraduate programs, will have a centralized and searchable record of the research titles of all its colleges, which supports the quality and originality of student research."),
  term("Students", "The system will provide students with a convenient means of checking their proposed research titles against existing studies, viewing the abstracts of previous research, and communicating with their advisers through a single platform."),
  term("Research Advisers", "The system will provide advisers with a centralized platform for communicating with advisees, providing feedback, and monitoring research title concerns. The activity log will also help advisers track progress, revisions, and interactions made throughout the research process."),
  term("Program Coordinators and Department Staff", "The system will help coordinators oversee the research groups of their programs and decide requests for a change of adviser, and it will help the staff of each college maintain adviser loads and the college's research records."),
  term("Research, Development and Extension Center (RDEC)", "ResearchSync will assist the RDEC and its personnel in maintaining organized records of research titles, abstracts, and research-related activities. The centralized information will support easier retrieval and monitoring of research records."),
  term("Future Researchers", "This study may serve as a reference for future researchers who intend to develop similar systems involving artificial intelligence and research management."),

  h2("Scope and Limitation of the Study"),
  h3("Scope of the Study"),
  p(`This study focused on the development of ${SYS}. The system allows student groups to check their proposed research titles against existing or similar titles, view only the abstracts of previous research studies, submit their titles to their advisers, communicate with their research advisers, and track consultations through an activity log. It also covers the registration of student groups through the access codes of their programs, the encoding of accounts and research records by the Department Staff of each college, the oversight of student groups by Program Coordinators, the application for and change of advisers, and the marking of completed research, which adds the finished study to the repository.`),
  p("The beneficiary of the study is Central Philippines State University (CPSU) Main Campus in Kabankalan City, limited to its undergraduate programs. The system was evaluated by research coordinators, faculty research advisers, and students of the colleges of the Main Campus using the ISO/IEC 25010 software product quality model."),
  h3("Limitations of the Study"),
  p("The study did not cover the satellite campuses of CPSU or its graduate programs. The AI feature provides supplementary suggestions only; it does not replace the judgment of the adviser in evaluating or approving research titles. The system checks titles and abstracts only and does not check the full text of manuscripts for plagiarism. The accuracy of the title checking depends on the completeness of the research titles imported by each college. Panel participation, defense scheduling, and grading are not part of the system."),

  h2("Definition of Terms"),
  p("The following terms are defined conceptually and operationally for a clearer understanding of the study."),
  term("Abstract", "Conceptually, it is a brief summary of a research study that presents its purpose, methods, results, and conclusions. Operationally, it refers to the summary of a previous research study that can be viewed in the repository of ResearchSync for reference."),
  term("Access Code", "Operationally, it refers to the eight-character code of a program coordinator's class that a student group enters when it registers. The code assigns the group to its college, program, and class, and it can be renewed or turned off by the coordinator who owns it or by the Department Staff."),
  term("Activity Log", "Conceptually, it is a chronological record of the actions performed in a system. Operationally, it refers to the record of actions, feedback, revisions, and responses of the users of ResearchSync, which cannot be edited or deleted."),
  term("Artificial Intelligence (AI)", "Conceptually, it is the capability of computer systems to perform tasks that normally require human intelligence, such as understanding language. Operationally, it refers to the technology integrated into ResearchSync to identify existing or similar research titles and to provide relevant suggestions."),
  term("Carry Over", "Operationally, it refers to the transfer of a student group's title proposals and conversation history to a new adviser when the group changes advisers."),
  term("Centralized System", "Conceptually, it is a system in which data and control are kept in one location. Operationally, it refers to a unified platform where research titles, abstracts, communications, and activity records of all colleges are stored and managed."),
  term("Cosine Similarity", "Conceptually, it is a measure of how similar two vectors are based on the angle between them. Operationally, it refers to the score from 0 to 1 that ResearchSync uses to compare the meaning of a proposed title with existing titles."),
  term("Department Staff", "Operationally, it refers to the user of a college who encodes the accounts of advisers and student groups, manages the access codes of the college's programs, assigns program coordinators, sets advisee limits, and imports the college's research titles."),
  term("Program Coordinator", "Operationally, it refers to a faculty member assigned to one or more programs who oversees the student groups of those programs and decides requests for a change of adviser."),
  term("Project Manager", "Operationally, it refers to the student who holds the single account of a research group and lists its members."),
  term("Sentence-BERT", "Conceptually, it is a modification of the BERT language model that produces sentence embeddings that can be compared using cosine similarity (Reimers & Gurevych, 2019). Operationally, it refers to the all-MiniLM-L6-v2 model that ResearchSync uses to convert research titles into vectors of 384 numbers."),
  term("Sync", "Operationally, it refers to the process of keeping research-related information, communication, feedback, revisions, and activity records updated and accessible within ResearchSync."),
];

// ===== CHAPTER II =====
const ch2 = [
  chapterNo("CHAPTER II"),
  h1("RELATED LITERATURE AND PRIOR ARTS SEARCH"),
  p("This chapter presents the related literature and prior arts of the developed system. The researcher reviewed different reading materials related to research advising, research title screening, semantic similarity, and centralized research management. These guided the researcher in achieving the objectives of the study by getting ideas from similar studies and identifying possible improvements."),
  h2("Review of Related Literature"),
  h3("Thesis and Dissertation Advising Practices in the Philippines"),
  p("Delos Santos (2025) examined thesis and dissertation advising practices in selected private and state universities in Cebu and Palawan. The study identified advising as an important factor in the successful completion of research and highlighted communication and feedback as important components of the adviser-advisee relationship. The findings emphasized the importance of clear communication, constructive feedback, respect, and positive relationships between advisers and advisees. The study identified three major themes in advising, namely the Three C's of Advising, Respect Begets Respect, and Have Fun and Enjoy the Journey. These findings indicate that effective research advising involves not only academic guidance but also supportive communication and positive interpersonal relationships between advisers and students."),
  p("Perez (2026) examined thesis and dissertation writing practices in four selected state universities in Calabarzon, Philippines, involving 166 graduate students and faculty advisers. The study found that communication, feedback management, technology use, and structured research processes were important in supporting students throughout thesis and dissertation work. It also identified differences between the experiences of students and advisers, particularly in consultation, proposal development, methodology support, and drafting."),
  p("Friales et al. (2023) examined the experiences and mentoring practices of thesis advisers at Notre Dame of Marbel University. The study identified mentoring experiences involving commitment, management, learning, and strategizing, while the mentoring process included diagnosing, discussion, collaboration, and agreement. The findings emphasized responsiveness, active engagement, constructive feedback, and effective interaction between advisers and students, and noted that the proactive and encouraging attitude of mentors is a key component of successful research mentorship."),
  h3("Online Thesis Supervision and Digital Communication"),
  p("Nurkamto et al. (2022) investigated the problems encountered by students in academic writing, the challenges of online thesis supervision, and possible solutions from the perspective of thesis supervisors. The study was conducted during the transition from face-to-face to online supervision brought about by the COVID-19 pandemic. Students experienced difficulties in various aspects of academic writing, which made supervision an important process in helping them improve the quality of their research. The study also highlighted the use of communication technologies such as Zoom and Google Meet."),
  p("Tippetts et al. (2024) examined texting as a communication tool between academic advisers and students. Most students immediately recognized the benefits of texting, while advisers initially expressed concerns about controlling the content of messages and the additional time required to respond. After the communication protocol was modified in response to these concerns, advisers developed a more positive perception of texting. The findings demonstrate that digital communication tools can support adviser-student interaction when designed according to the needs of both users."),
  p("Friedrich et al. (2023) examined the experiences of 589 Ph.D. students at a public university in Germany and found that deficient supervision was negatively associated with mental health, while supportive mentoring relationships were associated with better well-being. Some students reported very infrequent meetings with their supervisors. These findings support the need for consistent and accessible adviser-advisee communication."),
  p("Bacus et al. (2026) examined the lived experiences of senior graduate research advisers at Cebu Normal University who advised their students remotely. The advisers used video conferencing for one-on-one meetings, online chat applications for instant communication, and Facebook Messenger for sharing files, giving instructions, and reminding advisees of their submissions. One adviser observed that \u201calthough we converse through Messenger, there may be gaps in the communication.\u201d The study shows that advising in the Philippines already relies on general-purpose messaging applications that were not designed for research advising."),
  p("Bahtilla (2024) interviewed sixty-six research supervisors in the social sciences at two universities in Cameroon to determine why supervisory feedback is given late. The supervisors attributed late feedback to heavy workload, the poor quality of dissertations, the lack of engagement of students with the feedback given, late submissions by students, differences in research interest, and the lack of reward and recognition. Lando and Wambua (2024) reported that before Daystar University adopted a thesis management system, supervisors who used email, phone calls, and Zoom continued to face challenges in allocation and follow-up, and some took over a month to give feedback instead of the required two weeks. These studies show that timely feedback depends on a process that makes submissions and pending reviews visible to both parties."),
  h3("Research Title Screening, Duplication, and Access to Previous Studies"),
  p("Hammer et al. (2023) emphasized that de-duplication is an important part of evidence-based literature reviews because duplicate records affect the integrity and reliability of evidence synthesis. The review discussed different approaches to identifying duplicate publications and highlighted the growing role of technological tools and artificial intelligence in improving the de-duplication process."),
  p("Abughazalah et al. (2024) conducted a systematic review in which titles served as the first screening point. Of the 183 studies retained after initial searching, 141 were excluded at title screening because their titles were irrelevant, duplicated, or presented outdated solutions. These results demonstrate that research titles can serve as an effective initial screening point for identifying duplicate and irrelevant studies before more detailed analysis."),
  p("Arnoco and Naparan (2024) found that student researchers experienced difficulties due to limited literature comprehension, limited availability of related studies, and pressure to meet deadlines. The eighteen participants addressed these challenges by searching for additional references, repeatedly reading related literature, and using digital tools such as paraphrasing tools and plagiarism checkers."),
  p("Lobo (2023) examined the challenges and barriers of 116 undergraduate students in completing their theses at a local college in the Philippines. The students considered infrastructure, communication, and time management moderately difficult, including the lack of adequate scientific resources in the library. In the interviews, students described the difficulty of finding related literature connected to their studies as time-consuming. These findings show that access to relevant previous studies remains a problem for undergraduate researchers."),
  h3("Sentence-BERT and Semantic Similarity"),
  p("Reimers and Gurevych (2019) introduced Sentence-BERT, a modification of the BERT network that uses siamese and triplet network structures to produce semantically meaningful sentence embeddings that can be compared using cosine similarity. The approach reduced the time needed to find the most similar pair in a collection of sentences from hours to seconds while maintaining the accuracy of BERT, which makes it practical for searching large collections of short texts such as research titles. Wang et al. (2020) introduced MiniLM, a method of compressing large transformer models into small and fast models through deep self-attention distillation, which is the basis of the compact all-MiniLM-L6-v2 model used in this study."),
  p("Leung et al. (2022) examined semantic textual similarity using vector-based approaches, including Sentence-BERT and BERTScore, and compared them with graph-based approaches such as SMATCH and S²MATCH. Graph-based metrics better captured meanings that depend on sentence structure, while BERT-based metrics represented finer-grained meanings of individual words but had difficulty capturing word order. These findings provide a technical basis for using semantic representations to compare the meaning of research titles."),
  h3("Centralized Research Management and Digital Monitoring"),
  p("Bajar (2022) conducted a comparative case study of research-ethics frameworks in the Philippines and Taiwan and found that research governance in the Philippine academe is relatively fragmented, while Taiwan follows a more centralized and standardized system. Taiwan's strengthened framework did not hinder research and development; instead, it may have strengthened the research ecosystem and supported funding and collaboration. Feiger (2024) examined centralized and decentralized education systems across 26 countries, including the Philippines, and found a strong association between the governing structure of a country and its choice of a centralized or decentralized education system."),
  p("Hernandez (2025) evaluated the City Engineering Project Monitoring System in Quezon City and found that the digital platform supported timely tracking, improved documentation workflows, increased information accessibility, and promoted transparency and accountability. Shamim (2024) found that artificial intelligence can support planning, scheduling, risk management, decision-making, and stakeholder communication in project management. Villaronte and Batuto (2026) proposed a governance-centered framework for transforming a legacy student information system into an intelligent academic data infrastructure in Philippine diocesan schools, incorporating AI-assisted duplicate detection and intelligent retrieval while maintaining human oversight and institutional accountability."),

  h2("Prior Arts Search"),
  h3("Scope of the Search"),
  p("The prior arts search covered published local and foreign research management systems, thesis supervision platforms, and research title similarity tools from 2022 to 2026. Sources were retrieved from Google Scholar, institutional journals, and open-access repositories using the keywords research management system, thesis management, thesis supervision, title similarity, and Sentence-BERT."),
  h3("Existing Systems"),
  p("Cofino et al. (2022) developed R2S, a repository platform for the research offices of higher education institutions, at Central Philippines State University. The researchers observed that many universities in the Philippines keep thesis records in file cabinets or folders and usually encounter problems when they retrieve files from previous years to check for duplicates. The platform stores the author, title, abstract, course, and year of each thesis, provides searching and filtering, lists abstracts by course and year, and checks documents for duplication, so that research coordinators can eliminate the duplication of thesis titles. Students and research coordinators of universities in Negros rated the platform as effective."),
  p("Batoon et al. (2022) developed THESISQUO, a research management system that provides an online repository for undergraduate and graduate research. The system incorporated a plagiarism checker that scans uploaded research for similarity with existing studies and a prescriptive analytics feature that helps users avoid saturated topics. It was evaluated using the ISO/IEC 25010 software quality model."),
  p("Chio et al. (2022) developed THESISIT, a web-based university thesis management portal with a defense scheduling system. Students uploaded thesis documents to a centralized repository where advisers and panel members could view and comment on them, while department chairpersons monitored the progress of thesis groups. The researchers concluded that a repository of completed theses helped mitigate the duplication of research topics."),
  p("Adriano et al. (2025) developed a research management platform for Bulacan State University that uses natural language processing and data analytics to manage research proposals. The system addressed duplicate and inconsistent data and difficulty in tracking proposal status, and it generated reports and visual summaries by title, college, research category, school year, and campus."),
  p("Puspitasari et al. (2024) developed an online thesis supervision platform at Universitas Terbuka using Moodle to address the challenge of supervising and monitoring students across different locations. Rahman et al. (2025) developed an application that detects the semantic similarity of undergraduate thesis titles using IndoSBERT, a Sentence-BERT model, which achieved 93% accuracy and an F1-score of 0.90 and outperformed TF-IDF and Latent Semantic Analysis. Al Hadi and Susilo (2025) developed a web-based thesis progress monitoring system that improved oversight, coordination, and data-driven decision-making in an electrical engineering department in Indonesia. Christanto and Singgalen (2023) designed SIBIMA, a web-based system for thesis registration, supervisor selection, and consultation that gave students access to previous thesis topics and provided supervisors with records of feedback and revisions."),
  p("Prudente et al. (2026) developed RESEARCH-AID, a system for a higher education institution in South Cotabato that generates capstone title suggestions and archives completed studies. The researchers observed that most Philippine higher education institutions still rely on manual processes for research title approval, record tracking, and archiving, which lead to repetitive titles, limited access to previous works, and inconsistent documentation. The archiving module of the system uses embedding-based similarity detection to identify duplicate or closely related topics. Lando and Wambua (2024) analyzed the Thesis Management System of Daystar University in Kenya, which moved supervisor allocation and thesis workflows online, sends email notifications when the status of a document changes, and allows students to track the progress of their documents. The system improved efficiency, reduced delays, and enhanced student-supervisor interaction."),
  h3("Comparative Analysis"),
  p("Table 1 compares the features of the existing systems with ResearchSync based on the features reported in each study."),
  ...table("Comparison of Existing Systems and ResearchSync",
    ["System", "Repository", "AI title check", "Messaging", "Abstracts", "Activity log", "Adviser workflow"],
    [
      ["R2S (Cofino et al., 2022)", "Yes", "Partial", "No", "Yes", "No", "No"],
      ["THESISQUO (Batoon et al., 2022)", "Yes", "Partial", "No", "Yes", "No", "No"],
      ["THESISIT (Chio et al., 2022)", "Yes", "No", "Partial", "Yes", "Partial", "No"],
      ["Adriano et al. (2025)", "Yes", "Partial", "No", "No", "Partial", "No"],
      ["Puspitasari et al. (2024)", "No", "No", "Yes", "No", "Partial", "No"],
      ["Rahman et al. (2025)", "Partial", "Yes", "No", "No", "No", "No"],
      ["Al Hadi & Susilo (2025)", "No", "No", "Partial", "No", "Yes", "No"],
      ["SIBIMA (Christanto & Singgalen, 2023)", "Partial", "No", "Yes", "Partial", "Yes", "Partial"],
      ["Thesis Management System (Lando & Wambua, 2024)", "No", "No", "Partial", "No", "Partial", "Partial"],
      ["RESEARCH-AID (Prudente et al., 2026)", "Yes", "Yes", "No", "No", "No", "No"],
      ["ResearchSync", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes"],
    ],
    [2.4, 1.1, 1.0, 1.1, 1.0, 1.0, 1.0],
    "Repository = central title repository; AI title check = semantic title checking; Messaging = adviser–advisee messaging; Abstracts = abstract viewing; Adviser workflow = adviser assignment and change. Yes = the feature is reported in the study; Partial = a related but limited feature is reported (for example, a plagiarism checker instead of a semantic title check, or comments on documents instead of messaging); No = the feature is not reported. {{Verify each mark against the full text of the studies.}}",
    { centerCols: [1, 2, 3, 4, 5, 6], boldLast: true, size: 17 }),
  h2("Synthesis and Research Gap"),
  p("The reviewed literature identifies the problems that this study addresses. Research titles are kept separately and manually, which makes past studies difficult to retrieve and allows topics to be duplicated (Cofino et al., 2022; Prudente et al., 2026). Advising is carried out through general-purpose applications that leave gaps in communication (Bacus et al., 2026), and feedback is often delayed (Bahtilla, 2024; Lando & Wambua, 2024). Students have difficulty finding previous studies related to their research (Arnoco & Naparan, 2024; Lobo, 2023)."),
  p("The literature also shows that communication and timely feedback are central to effective research advising (Delos Santos, 2025; Friales et al., 2023; Perez, 2026), that digital communication tools can support adviser-student interaction when designed around the needs of both parties (Tippetts et al., 2024), and that research titles are an effective first point for screening duplicate studies (Abughazalah et al., 2024; Hammer et al., 2023). Sentence-BERT provides a fast and accurate means of comparing the meaning of short texts (Reimers & Gurevych, 2019), and it has been applied successfully to thesis titles (Rahman et al., 2025)."),
  p("However, the existing systems address these needs separately. Research management systems provide repositories and monitoring but do not check the meaning of proposed titles, while title similarity tools do not provide adviser communication or records of consultation. The thesis management system of Lando and Wambua (2024) allocates supervisors and tracks documents but does not check titles, while RESEARCH-AID (Prudente et al., 2026) detects similar topics but does not support adviser communication. None of the reviewed systems supports the change of advisers with the carry over of records, the oversight of programs by coordinators, or the return of completed studies to the repository so that later titles are checked against them. ResearchSync addresses this gap by combining a centralized multi-college repository, AI-assisted semantic title checking, adviser-advisee communication, adviser assignment workflows, and an activity log in one system for CPSU Main Campus."),
];

// ===== CHAPTER III =====
const ROLE_ROWS = [
  ["RDEC", "Whole university", "Creates and resets Department Staff accounts; views the activity log of all colleges; maintains colleges, programs, and AI similarity thresholds in Settings."],
  ["Department Staff", "One college", "Creates adviser accounts (and group accounts when needed); manages the access codes of the college's programs; assigns program coordinators; sets advisee limits and the Accepting switch; assigns and changes advisers; imports the college's existing research titles; reopens groups marked completed by mistake."],
  ["Program Coordinator", "One or more programs", "Gives the access code of their own class; oversees only the student groups of their own class; decides change-of-adviser requests; changes advisers; also advises groups."],
  ["Research Adviser", "Own advisee groups", "Accepts or declines applications; reviews titles, requests revisions with feedback, or approves; messages advisees; marks the research as completed."],
  ["Student Group (Project Manager)", "Own group", "Registers with the access code of its program; lists group members; checks titles with AI; applies to an adviser; submits and revises titles; messages the adviser; requests a change of adviser; views abstracts."],
];
const ENTITY_ROWS = [
  ["departments, programs", "Colleges of the Main Campus and their undergraduate programs"],
  ["profiles", "User accounts with first name, last name, role, college, program, group members, advisee limit, and completion status"],
  ["program_coordinators", "Assignment of coordinators to programs; a program can have two or more coordinators and a coordinator can cover several programs"],
  ["research_titles", "Repository of existing and completed studies with title, abstract, authors, year, keywords, and a 384-dimension Sentence-BERT embedding"],
  ["title_checks", "Record of every AI title check with the top matches, score, and verdict"],
  ["proposals, proposal_versions", "Titles submitted by a group to its adviser and every revised version"],
  ["reviews", "Adviser decisions and written feedback on each version"],
  ["advisements", "Adviser–group links, including ended links kept for history and carry over"],
  ["adviser_requests", "Applications to an adviser and change-of-adviser requests with their decisions"],
  ["messages", "Conversation between an adviser and an advisee group, including file attachments and read status"],
  ["activity_log", "Append-only record of all important actions"],
  ["settings", "Similarity thresholds used by the AI verdict"],
];
const ch3 = [
  chapterNo("CHAPTER III"),
  h1("MATERIALS AND METHODS"),
  h2("System Design"),
  h3("Requirements Gathering"),
  p("Requirements were gathered through observation of the current process of research title checking and adviser communication in CPSU Main Campus, review of the existing research title records of the colleges, and consultations with research coordinators, faculty research advisers, and students of CPSU Main Campus from May 12 to May 29, 2026. The consultations established that communication was carried out through Facebook Messenger and Gmail, that title records were kept separately by each college, that one account per research group was preferred, that each college should encode its own records, and that a program may need two or more coordinators."),
  h3("Development Methodology"),
  p("The system was developed using the Agile approach with iterative Scrum practices (Schwaber & Sutherland, 2020). Development started after the approval of the research title on May 3, 2026 and progressed across four iterations until December 2026, followed by the evaluation in January 2027. Each iteration produced a working version of the system that was reviewed against the requirements before the next iteration began, as outlined in Table 2 and illustrated in Figure 2."),
  ...table("Development Timeline, May 2026 to January 2027",
    ["Iteration", "Period", "Main Deliverables"],
    [
      ["Planning", "May 4 – May 31, 2026", "Requirements gathering, database design, selection of the AI model and cloud services"],
      ["Iteration 1", "June 1 – July 15, 2026", "Authentication, user roles, colleges and programs, research repository, data bank import"],
      ["Iteration 2", "July 16 – August 31, 2026", "Sentence-BERT title checking, verdicts and suggestions, title submission, review, and versions"],
      ["Iteration 3", "September 1 – October 15, 2026", "Real-time messaging, adviser application and change of adviser, carry over, activity log"],
      ["Iteration 4", "October 16 – December 18, 2026", "Department Staff and Program Coordinator roles, group completion and reopening, end-to-end testing"],
      ["Evaluation", "January 4 – 22, 2027", "Deployment, system demonstration, and ISO/IEC 25010 evaluation"],
    ],
    [1.2, 1.3, 4.5], "Each iteration ended with a review of the working system."),
  ...figure("Software Development Life Cycle (Agile Scrum with Four Iterations)", "Agile Scrum cycle: Planning, Design, Development, Testing, Review, repeated for four iterations, then Deployment and Evaluation", "sdlc"),
  h3("System Architecture"),
  p("ResearchSync follows a three-tier web architecture, as shown in Figure 3. The presentation tier is a Next.js application written in TypeScript and React and styled with Tailwind CSS. It is accessed through a web browser on a computer or mobile device. The data tier is a Supabase cloud backend built on PostgreSQL, which provides authentication, the relational database, file storage for message attachments, and real-time updates for messages. The pgvector extension stores the title embeddings and computes cosine similarity, while the pg_trgm extension computes the similarity of the words used. The business rules are enforced inside the database through Row-Level Security policies and database functions, so that a user cannot bypass the rules even by calling the database directly."),
  p("The AI tier runs in the browser of the user. When a title is checked, the browser loads the Sentence-BERT model once, converts the title into an embedding, and sends only the embedding to the database for comparison. This design requires no paid AI service and keeps the system within the free tiers of the hosting services."),
  ...figure("System Architecture of ResearchSync", "Browser (Next.js UI + Sentence-BERT in a Web Worker) connected over HTTPS to Vercel (Next.js server) and Supabase (Auth, PostgreSQL with pgvector and pg_trgm, Row-Level Security, Storage, Realtime)", "architecture"),
  h3("Hardware and Software Requirements"),
  p("The development, deployment, and use of the system required the following hardware and software."),
  p("1. Development Environment", { noIndent: true, run: { bold: true } }),
  bullet("Processor: Intel Core i5 or AMD Ryzen 5 or higher."),
  bullet("Memory: 8 GB RAM minimum."),
  bullet("Storage: 256 GB solid-state drive with at least 10 GB free space."),
  bullet("Operating System: 64-bit Windows 10/11."),
  bullet("Tools: Node.js (v20 or later), npm, Git, and Visual Studio Code."),
  p("2. Server and Cloud Services", { noIndent: true, run: { bold: true } }),
  bullet("Application hosting: Vercel, with automatic deployment of the Next.js application."),
  bullet("Backend: Supabase with PostgreSQL, the pgvector and pg_trgm extensions, Supabase Auth, Storage, and Realtime."),
  bullet("Security: HTTPS transport encryption, Row-Level Security policies, and private storage for attachments."),
  p("3. Client Requirements", { noIndent: true, run: { bold: true } }),
  bullet("Device: desktop computer, laptop, tablet, or smartphone with at least 4 GB RAM."),
  bullet("Browser: an up-to-date Google Chrome, Microsoft Edge, Mozilla Firefox, or Safari."),
  bullet("Connection: a stable internet connection. The AI model (about 23 MB) is downloaded once and then kept in the browser cache."),
  h3("Machine Learning and Artificial Intelligence Specifications"),
  p("The AI-assisted title checking uses the all-MiniLM-L6-v2 Sentence-BERT model (Reimers & Gurevych, 2019; Wang et al., 2020), which converts a title into a vector of 384 numbers that represents its meaning. The model runs through the Transformers.js library in a background thread (Web Worker) of the browser, so the page remains responsive while the model is working. The quantized version of the model is used to reduce download size."),
  p("When existing titles are imported, the embedding of each title is computed and stored in the repository. When a student checks a proposed title, its embedding is compared with all stored embeddings using cosine similarity. Because cosine similarity can miss near-copies that use the same words in a different order, the system also computes trigram similarity, which measures the overlap of the letters and words used. The final score of each match is the higher of the two values. The system returns the ten most similar studies, and the highest score determines the verdict shown in Table 3."),
  ...table("AI Verdicts and Default Similarity Thresholds",
    ["Highest Score", "Verdict", "Meaning to the Student"],
    [
      ["0.85 and above", "Possible duplicate", "An existing study is almost the same; change the focus, respondents, locale, or method."],
      ["0.70 to 0.84", "Highly similar", "Close to existing studies; show clearly what is new before submitting."],
      ["0.50 to 0.69", "Related", "Shares a topic with past studies; read their abstracts for ideas and gaps."],
      ["Below 0.50", "Unique", "No close match in the repository; the adviser still makes the final decision."],
    ],
    [1.4, 1.6, 4.0], "The RDEC can adjust the thresholds in Settings. The verdict is a suggestion only; the adviser decides whether to approve a title."),
  p("Along with the verdict, the system lists the matched studies with their scores so that the student can open and read their abstracts, and it gives suggestions such as narrowing the locale, respondents, or method of the study."),
  h3("Users, Roles, and Access Control"),
  p("Access follows role-based access control (Sandhu et al., 1996) combined with college and program scope. The roles were designed so that the RDEC manages only the Department Staff, while each college encodes and oversees its own records. Table 4 details the five roles and their permissions."),
  ...table("Roles and Permissions", ["Role", "Scope", "Main Permissions"], ROLE_ROWS, [1.5, 1.2, 4.3], "Rules are enforced by PostgreSQL Row-Level Security policies and database functions, not only by the user interface."),
  h3("Process Modeling"),
  p("The flow of data between the users and the system is presented in the Context Diagram (Data Flow Diagram Level 0) in Figure 4 and the Data Flow Diagram Level 1 in Figure 5."),
  ...figure("Context Diagram (Data Flow Diagram Level 0) of ResearchSync", "ResearchSync at the center with the RDEC, Department Staff, Program Coordinator, Research Adviser, and Student Group as external entities and the data flowing between them", "dfd0"),
  ...figure("Data Flow Diagram (Level 1) of ResearchSync", "Processes: 1.0 Manage Accounts, 2.0 Import and Manage Repository, 3.0 Check Title with AI, 4.0 Assign Adviser, 5.0 Submit and Review Title, 6.0 Exchange Messages, 7.0 Complete Research, 8.0 Record Activity; data stores: Profiles, Research Titles, Proposals, Advisements, Messages, Activity Log", "dfd1"),
  h3("Data Design"),
  p("The database consists of the principal entities listed in Table 5. Their relationships are shown in the Entity-Relationship Diagram in Figure 6."),
  ...table("Principal Data Entities", ["Entity", "Description"], ENTITY_ROWS, [2.2, 4.8]),
  ...figure("Entity-Relationship Diagram of the ResearchSync Database", "ERD of the tables in Table 5 and their relationships", "erd"),
  h3("System Process Flow"),
  p("Figure 7 presents the overall process flow of the system, from the encoding of records by the Department Staff to the completion of a group's research. Figures 8 to 12 present the user flow of each role."),
  ...figure("Overall Process Flow of ResearchSync", "Staff imports titles and gives program access codes → group registers with the code and lists members → group checks title with AI → group applies to adviser → adviser accepts → group submits title → adviser requests revision or approves → messaging throughout → adviser marks research completed → study added to repository", "processflow"),
  ...figure("User Flow of the Research, Development and Extension Center (RDEC)", "Login → Dashboard → Department Staff accounts / Activity Log / Settings", "flow_ro"),
  ...figure("User Flow of the Department Staff", "Login → My College: Advisers, Student Groups, Requests, Program Coordinators, Access Codes → Repository import → Activity", "flow_staff"),
  ...figure("User Flow of the Program Coordinator", "Login → My Class → Access Codes → Requests (decide change of adviser) → Title Reviews and Messages of own advisees", "flow_coord"),
  ...figure("User Flow of the Research Adviser", "Login → Applications → Title Reviews (approve / request revision) → Messages → Mark research as completed", "flow_adviser"),
  ...figure("User Flow of the Student Group", "Sign up with the class access code → Login → My Group (members) → Check Title → My Adviser (apply / request change) → My Titles (submit / revise) → Messages → Repository abstracts", "flow_student"),
  h3("Functional Modules"),
  p("The system consists of the following modules:"),
  item("1.", "Research Repository and Data Bank Import. Each Department Staff imports the existing research titles of the college from a CSV file. Titles already in the repository are skipped, and only rows that belong to the staff's college are imported. All users can search the repository and view the abstracts of studies."),
  item("2.", "AI Title Checking. Students check a proposed title and receive the most similar studies, a similarity score, a verdict, and suggestions. Every check is recorded."),
  item("3.", "Title Proposal and Review. Groups submit titles to their adviser. The adviser approves a title or requests a revision with required written feedback. Each revision is kept as a new version, and an approved title can no longer be changed."),
  item("4.", "Adviser–Advisee Messaging. Advisers and their groups exchange messages and file attachments in real time, with read status. Sent messages cannot be edited."),
  item("5.", "Adviser Assignment. Every student group belongs to a program of its college, and it can see and apply only to advisers of its own college. Groups apply to an adviser listed in the adviser directory, which shows each adviser's current load and limit. The adviser accepts or declines. The staff can assign advisers directly, set advisee limits, and close an adviser to new applications."),
  item("6.", "Change of Adviser and Carry Over. A group can request a change of adviser with a reason. The program coordinator approves or declines it with a reason. When the adviser changes, the group's titles and history carry over to the new adviser, and the previous adviser no longer sees them."),
  item("7.", "Program Coordinator Management. The staff assigns one or more coordinators to each program. When coordinators change, the records stay with the program."),
  item("8.", "Research Completion. The adviser marks a group's research as completed by entering the final title, abstract, and keywords. The study is added to the repository with the group members as authors, the adviser's slot is freed, and the group's records become read-only. The staff can reopen a group marked by mistake."),
  item("9.", "Activity Log and Settings. Important actions are recorded in an append-only log that users view according to their scope. The RDEC maintains colleges, programs, and the similarity thresholds."),

  h2("Research Design"),
  p("The study employed a developmental research design with a descriptive evaluative component (Richey & Klein, 2007). The developmental component covered the design and development of the system following the Agile Scrum methodology. The descriptive evaluative component assessed the quality of the system using the ISO/IEC 25010 software product quality model."),
  h2("Locale of the Study"),
  p("The study was conducted at Central Philippines State University (CPSU) Main Campus, located in Kabankalan City, Negros Occidental, Philippines, covering its seven colleges that offer undergraduate programs. Figure 13 shows the location of the university."),
  ...figure("Location of Central Philippines State University Main Campus, Kabankalan City", "Map of CPSU Main Campus, Kabankalan City, Negros Occidental", "map", "Map data © OpenStreetMap contributors (openstreetmap.org/copyright)"),
  h2("Respondents of the Study"),
  p("The study used purposive sampling (Etikan et al., 2016) to select fifty-six (56) respondents who are directly involved in research title checking and adviser communication in the undergraduate programs of CPSU Main Campus: seven (7) research coordinators (one from each college), fourteen (14) faculty research advisers (two from each of the seven colleges), and thirty-five (35) students (five from each of the seven colleges). Table 6 details the respondents."),
  ...table("Respondents of the Study",
    ["Respondent Group", "n", "Qualification"],
    [
      ["Research Coordinators (1 per college × 7 colleges)", "7", "Faculty assigned to coordinate the research of a college"],
      ["Faculty Research Advisers (2 per college × 7 colleges)", "14", "Faculty currently advising undergraduate capstone or thesis groups"],
      ["Students (5 per college × 7 colleges)", "35", "Undergraduate students currently working on a capstone project or thesis"],
      ["Total", "56", ""],
    ],
    [3.6, 0.6, 3.6], "Selected through purposive sampling from the undergraduate programs of CPSU Main Campus.",
    { centerCols: [1], boldLast: true }),
  p("Responses were collected without names or email addresses and are reported in aggregate only."),
  h2("Data Gathering Procedure"),
  p("Data were gathered through the following procedure:"),
  item("(a)", "Permission. A letter requesting permission to conduct the study was sent to the Research, Development and Extension Center (RDEC) of CPSU Main Campus, and approval was obtained before data gathering (May 2026)."),
  item("(b)", "Requirements Consultations. Consultations were held with research coordinators, advisers, and students to establish the requirements of the system (May 12 – 29, 2026)."),
  item("(c)", "Data Bank Preparation. The existing research titles and abstracts of the colleges were collected and imported into the system by the staff of each college (December 1 – 18, 2026). {{number of titles imported}}"),
  item("(d)", "System Demonstration and Use. The deployed system was demonstrated to the respondents, who then performed tasks according to their roles: checking titles, applying to an adviser, submitting and reviewing titles, exchanging messages, and deciding requests (January 4 – 8, 2027)."),
  item("(e)", "Administration of the Questionnaire. The ISO/IEC 25010 evaluation questionnaire was administered to the fifty-six (56) respondents (January 11 – 15, 2027)."),
  item("(f)", "Tabulation and Treatment of Data. The responses were tallied and analyzed using the weighted mean and standard deviation (January 18 – 22, 2027)."),
  h2("Data Analysis"),
  h3("Evaluation Instrument"),
  p("The evaluation instrument was adapted from the ISO/IEC 25010 software product quality model (ISO/IEC, 2011). The questionnaire uses a 5-point Likert scale (Likert, 1932) to measure eight quality characteristics: functional suitability, performance efficiency, compatibility, usability, reliability, security, maintainability, and portability. {{Attach the questionnaire in the appendices.}}"),
  h3("Statistical Treatment"),
  p("Survey responses were tabulated and analyzed using the weighted mean and standard deviation. The weighted mean (WM) is computed as:"),
  center("WM = Σ(f · x) / n"),
  p("where f is the frequency of rating x, and n is the total number of respondents. The computed weighted means were interpreted using equal intervals of 0.80, as shown in Table 7."),
  ...table("Interpretation of Weighted Means",
    ["Mean Range", "Verbal Interpretation"],
    [
      ["4.21 – 5.00", "Strongly Agree / Very Highly Acceptable"],
      ["3.41 – 4.20", "Agree / Highly Acceptable"],
      ["2.61 – 3.40", "Neutral / Moderately Acceptable"],
      ["1.81 – 2.60", "Disagree / Slightly Acceptable"],
      ["1.00 – 1.80", "Strongly Disagree / Not Acceptable"],
    ],
    [2, 5], "Five-point Likert scale interpretation intervals."),
  h2("Ethical Considerations"),
  p("The study adhered to institutional research ethics protocols. Written permission was obtained from the concerned offices of CPSU Main Campus before the evaluation. Respondents were informed of the purpose of the study, the voluntary nature of their participation, and their right to withdraw at any time, and informed consent was obtained before data collection."),
  p("The study complied with the Data Privacy Act of 2012 (Republic Act No. 10173). Only the data needed for the evaluation were collected, and all personal information was kept confidential. Within the system, access to records is limited by Row-Level Security policies according to the role, college, and program of each user, message attachments are kept in private storage, and passwords are managed by the authentication service and are never stored in plain text."),
  p("Sources were acknowledged using the APA 7th edition referencing style. The verdicts produced by the AI feature are presented as suggestions only and do not replace the evaluation of research advisers."),
  h2("Declaration of the Use of AI"),
  p("In compliance with institutional research ethics guidelines and academic integrity standards, the researcher discloses the extent of the use of Artificial Intelligence (AI) in this capstone project."),
  p("Generative AI tools {{name the tools used, e.g., Claude}} were used as programming and editorial assistants. They assisted with code writing and review, database scripts, test scripts, document formatting, and the language editing of the manuscript. The Sentence-BERT model used inside the system is a component of the developed software and is described in the Machine Learning and Artificial Intelligence Specifications."),
  p("No generative AI was used to fabricate evaluation data, survey responses, or statistical results. The researcher reviewed, verified, and takes full responsibility for the system design, the evaluation, the analysis, and the conclusions of this study."),
];

// ===== survey (PROVISIONAL sample dataset) =====
const SURVEY_PATH = process.env.SURVEY || "c:/Users/Acer/Desktop/Lady/SAMPLE_SURVEY_DATASET.csv";
const sv = fs.readFileSync(SURVEY_PATH, "utf8").split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split(","));
const svHead = sv[0], svRows = sv.slice(1);
const GROUPS = ["Research Coordinator", "Faculty Research Adviser", "Student"];
const charCols = (c) => svHead.map((h, i) => (h.startsWith(c + ":") ? i : -1)).filter((i) => i >= 0);
const vals = (rows, cols) => rows.flatMap((r) => cols.map((i) => +r[i]));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
const vi = (m) => m >= 4.21 ? "Strongly Agree / Very Highly Acceptable" : m >= 3.41 ? "Agree / Highly Acceptable" : m >= 2.61 ? "Neutral / Moderately Acceptable" : m >= 1.81 ? "Disagree / Slightly Acceptable" : "Strongly Disagree / Not Acceptable";
const allCols = svHead.map((h, i) => (i >= 2 ? i : -1)).filter((i) => i >= 0);
const byGroup = (g) => svRows.filter((r) => r[1] === g);
const ISO_STATS = ["Functional Suitability", "Performance Efficiency", "Compatibility", "Usability", "Reliability", "Security", "Maintainability", "Portability"].map((c) => {
  const cols = charCols(c);
  return { c, g: GROUPS.map((g) => mean(vals(byGroup(g), cols))), all: mean(vals(svRows, cols)) };
});
const GRAND = { g: GROUPS.map((g) => mean(vals(byGroup(g), allCols))), all: mean(vals(svRows, allCols)), sd: GROUPS.map((g) => sd(vals(byGroup(g), allCols))), sdAll: sd(vals(svRows, allCols)) };
const f2 = (x) => x.toFixed(2);
const ranked = [...ISO_STATS].sort((a, b) => b.all - a.all);
const hi = ranked[0], lo = ranked[ranked.length - 1];
const groupNames = ["research coordinators", "faculty advisers", "students"];
const gHi = GRAND.g.indexOf(Math.max(...GRAND.g)), gLo = GRAND.g.indexOf(Math.min(...GRAND.g));

const WHY_HI = {
  "Security": "This suggests that the respondents valued that each user can see and do only what their role, college, and program allow.",
  "Functional Suitability": "This suggests that the respondents found the main functions, such as the AI title check and the review workflow, complete and correct.",
  "Usability": "This suggests that the respondents found the system easy to learn and use.",
  "Reliability": "This suggests that the respondents found the system dependable during use.",
  "Performance Efficiency": "This suggests that the respondents found the system responsive.",
  "Compatibility": "This suggests that the system worked well across the devices and browsers of the respondents.",
  "Maintainability": "This suggests that the respondents saw the system as easy to update.",
  "Portability": "This suggests that the system was easy to access on different devices.",
};
const WHY_LO = {
  "Maintainability": "For maintainability, respondents may have been unsure how easily the system can be updated by the university once the developer is no longer involved.",
  "Reliability": "For reliability, the system depends on an internet connection and on free cloud services, so occasional slow or failed loading may have affected the ratings.",
  "Performance Efficiency": "For performance efficiency, the AI model must be downloaded on first use, which takes longer on slower connections.",
  "Portability": "For portability, some screens are less convenient on small phone displays.",
  "Compatibility": "For compatibility, the system does not yet connect with other university systems.",
  "Usability": "For usability, some users may need guidance on the workflow at first.",
  "Functional Suitability": "For functional suitability, respondents may expect additional features such as notifications.",
  "Security": "For security, respondents may expect additional safeguards such as two-factor authentication.",
};
const WHY_G = [
  "Research coordinators may have rated the system more strictly because they oversee the records of whole programs.",
  "Advisers may have rated the system more strictly because they use the review and messaging functions the most, which exposed them to more of its limitations.",
  "Students may have rated the system more strictly because they use it more frequently than the other groups.",
];

// ===== CHAPTER IV =====
const testRows = CATS.map(([name]) => byCat[name]).map((list, i) => list ? [CATS[i][0], String(list.length), String(list.filter((r) => r.ok).length)] : null).filter(Boolean);
const dup = scoreOf(/Near-copy/), reworded = scoreOf(/Reworded/), unrelated = scoreOf(/Unrelated/);
const ISO = ["Functional Suitability", "Performance Efficiency", "Compatibility", "Usability", "Reliability", "Security", "Maintainability", "Portability"];
const ch4 = [
  chapterNo("CHAPTER IV"),
  h1("PRESENTATION, ANALYSIS AND INTERPRETATION"),
  p("This chapter presents the developed system according to the specific objectives of the study, the results of the functional testing, and the results of the software quality evaluation."),
  h2("Centralized Research Title Repository"),
  p("The first objective was to develop a centralized system for storing and managing existing research titles. This answers the first problem, the separate and manual keeping of research titles by each college. The repository, shown in Figure 14, holds the research titles of all the colleges of the Main Campus. Each Department Staff imports the existing titles of the college from a CSV file containing the title, abstract, authors, year, program, and keywords, as shown in Figure 15. The system keeps only the rows that belong to the staff's college and skips titles that are already in the repository. During import, the Sentence-BERT embedding of each title is computed and stored so that the title can be compared with new proposals. The RDEC and the coordinators can view the repository but cannot encode titles, which keeps the responsibility for each college's records with its own staff."),
  ...figure("Research Repository Interface", "Screenshot: Repository page with search, college and program filters, and the list of studies", "repository"),
  ...figure("Data Bank Import Interface of the Department Staff", "Screenshot: Import modal showing the CSV preview, rows kept for the college, and skipped duplicates", "import"),
  h2("AI-Assisted Title Checking"),
  p("The second objective was to integrate AI-assisted checking to identify existing or similar research titles. This answers the second problem, the difficulty of checking a proposed title against existing studies that may use different words. Figure 16 shows the title checker. A student enters a proposed title, and the system lists the most similar studies with their similarity scores, the verdict, and suggestions for improving the title. Because Sentence-BERT compares meaning, a proposed title that uses different words for the same study is still matched."),
  p(`During testing, a near copy of an existing title was flagged as a possible duplicate${dup ? ` (score ${dup})` : ""}, a reworded version of an existing attendance monitoring study was still matched to that study by meaning${reworded ? ` (score ${reworded})` : ""}, and an unrelated title received a low score${unrelated ? ` (${unrelated})` : ""}. After a group's research was marked as completed, the title of the next group was checked against the finished study, showing that the repository grows as research is completed. {{Add the results of title checks on the actual CPSU data bank once it is imported.}}`),
  ...figure("AI Title Checker Showing the Verdict, Similar Studies, and Suggestions", "Screenshot: Check Title page with a proposed title, verdict badge, top matches with scores, and suggestions", "check"),
  h2("Adviser and Advisee Communication"),
  p("The third objective was to facilitate communication between research advisers and advisees. This answers the third problem, the scattering of adviser-advisee communication across Messenger and email. Each student group applies to an adviser from the adviser directory, which shows each adviser's current number of advisees and limit, as shown in Figure 17. The adviser sees the group members listed by the project manager before accepting. Once accepted, the group submits its title, and the adviser either approves it or requests a revision with written feedback. Each revision is saved as a new version, as shown in Figure 18."),
  p("Figure 19 shows the messaging module, where the adviser and the group exchange messages and file attachments that appear in real time with read status. When a group needs to change advisers, it submits a request with a reason, which is decided by the program coordinator. The group's titles and conversation carry over to the new adviser, and the previous adviser no longer sees them."),
  ...figure("Adviser Directory and Research Group of the Student", "Screenshot: My Adviser page with advisers, their loads and limits, and the Apply button", "adviser"),
  ...figure("Title Review with Feedback and Version History", "Screenshot: proposal page showing versions, adviser feedback, and Approve / Request revision buttons", "proposal"),
  ...figure("Adviser–Advisee Messaging Interface", "Screenshot: Messages page with a conversation, attachment, and read status", "messages"),
  h2("Viewing of Abstracts of Previous Studies"),
  p("The fourth objective was to provide access to the abstracts of previous research studies. This answers the fourth problem, the limited access of students to previous studies. As shown in Figure 20, users can open any study in the repository, or any study listed as a match by the title checker, to read its abstract, authors, year, program, and keywords. Only the abstract is shown; the full manuscript is not stored in the system."),
  ...figure("Abstract View of a Previous Study", "Screenshot: study details with abstract, authors, year, program, and keywords", "abstract"),
  h2("Activity Log"),
  p("The fifth objective was to develop an activity log. This answers the fifth problem, the lack of a complete record of the feedback, revisions, and responses exchanged while a title is developed. Every important action is recorded, including title checks, submissions, revisions, feedback, approvals, applications, changes of adviser, and completions. As shown in Figure 21, the RDEC views the log of all colleges, the staff and coordinators view the log within their scope, and advisers view the activity of their advisees. The log cannot be edited or deleted, and users cannot write to it directly; entries are created only by the system."),
  ...figure("Activity Log Interface", "Screenshot: Activity page with actions, users, and dates", "activity"),
  h2("Functional Testing"),
  p(`The workflow of the system was tested using an automated end-to-end test that signs in as each type of user and performs the actual steps of the process against the database, including actions that should be blocked. Table 8 summarizes the results. Of the ${results.length} test cases, ${passed} passed.`),
  ...table("Summary of End-to-End Functional Test Results",
    ["Module / Rule Tested", "Test Cases", "Passed"],
    [...testRows, ["Total", String(results.length), String(passed)]],
    [5, 1, 1], `Tests were run on ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} using six test accounts (RDEC, Department Staff, Program Coordinator, two Advisers, and a Student Group). Blocked actions, such as a student approving a title or the RDEC assigning advisers, count as passed when the system refused them.`,
    { centerCols: [1, 2], boldLast: true }),
  p("The tests confirm that the rules of the system are enforced by the database and not only by the user interface. A group that registers is placed in the college, program, and class of its access code even when it claims another college, registration without a valid and active code is refused, and a group that joins a coordinator's class is overseen only by that coordinator. For example, a student cannot change their own role, an adviser cannot raise their own advisee limit, the RDEC cannot approve titles or assign advisers, and nobody can link an adviser to a group except through the application and assignment workflow."),
  h2("Software Quality Evaluation (ISO/IEC 25010)"),
  p("The sixth objective was to evaluate the system using the ISO/IEC 25010 software product quality model. This answers the sixth problem, the need to show that the system meets accepted standards of software quality before it is adopted."),
  h3("Respondent Profile"),
  p("The system was evaluated by fifty-six (56) respondents from the undergraduate programs of CPSU Main Campus: seven (7) research coordinators, one from each college; fourteen (14) faculty research advisers, two from each college; and thirty-five (35) students, five from each college. Each respondent used the deployed system according to their role before answering the questionnaire: students checked titles, applied to an adviser, submitted titles, and sent messages; advisers reviewed titles, gave feedback, and replied to messages; and research coordinators reviewed the groups of their programs and decided change-of-adviser requests."),
  h3("Evaluation Results Across Quality Characteristics"),
  p("Table 9 summarizes the results of the evaluation across the eight characteristics of ISO/IEC 25010."),
  ...table("Summary of ISO/IEC 25010 Software Quality Evaluation Results",
    ["Quality Characteristic", "Coordinators (n = 7)", "Advisers (n = 14)", "Students (n = 35)", "Combined (N = 56)", "Verbal Interpretation"],
    [...ISO_STATS.map((s, i) => [`${i + 1}. ${s.c}`, ...s.g.map(f2), f2(s.all), vi(s.all)]), ["Overall Grand Mean", ...GRAND.g.map(f2), f2(GRAND.all), vi(GRAND.all)]],
    [2.4, 1, 1, 1, 1, 1.8], `Verbal interpretations are based on Table 7. Combined means are computed over all fifty-six respondents. Standard deviations: coordinators (M = ${f2(GRAND.g[0])}, SD = ${f2(GRAND.sd[0])}); advisers (M = ${f2(GRAND.g[1])}, SD = ${f2(GRAND.sd[1])}); students (M = ${f2(GRAND.g[2])}, SD = ${f2(GRAND.sd[2])}); combined (M = ${f2(GRAND.all)}, SD = ${f2(GRAND.sdAll)}). {{PROVISIONAL sample values for drafting only. Replace with the actual survey results.}}`,
    { centerCols: [1, 2, 3, 4], boldLast: true, size: 18 }),
  h3("Interpretation"),
  p(`Table 9 shows that the overall grand mean of the system was ${f2(GRAND.all)} (SD = ${f2(GRAND.sdAll)}), which is interpreted as ${vi(GRAND.all)}. All eight characteristics fell within the ${[...new Set(ISO_STATS.map((s) => vi(s.all)))].map((v) => `“${v}”`).join(" and ")} range${new Set(ISO_STATS.map((s) => vi(s.all))).size > 1 ? "s" : ""}, which indicates that the respondents generally agreed that the system meets the quality characteristics of ISO/IEC 25010, while leaving room for improvement.`),
  p(`${hi.c} received the highest combined mean (${f2(hi.all)}), followed by ${ranked[1].c} (${f2(ranked[1].all)}). ${WHY_HI[hi.c]} ${lo.c} received the lowest combined mean (${f2(lo.all)}), followed by ${ranked[ranked.length - 2].c} (${f2(ranked[ranked.length - 2].all)}). ${WHY_LO[lo.c]} ${WHY_LO[ranked[ranked.length - 2].c]}`),
  p(`Among the respondent groups, the ${groupNames[gHi]} gave the highest grand mean (${f2(GRAND.g[gHi])}), while the ${groupNames[gLo]} gave the lowest (${f2(GRAND.g[gLo])}). ${WHY_G[gLo]} {{Add the comments and suggestions of the respondents.}}`),
];

// ===== CHAPTER V =====
const ch5 = [
  chapterNo("CHAPTER V"),
  h1("SUMMARY, CONCLUSION AND RECOMMENDATION"),
  h2("Summary of Findings"),
  p(`The study developed ${SYS} for the undergraduate programs of Central Philippines State University Main Campus. The following were the findings of the study:`),
  item("1.", "A centralized repository was developed that holds the research titles and abstracts of all the colleges of the Main Campus. Each Department Staff imports the college's own titles, duplicates are skipped, and completed studies are added automatically."),
  item("2.", "AI-assisted title checking was integrated using the all-MiniLM-L6-v2 Sentence-BERT model combined with trigram similarity. In testing, the system flagged near copies as possible duplicates, matched reworded titles to existing studies by meaning, and gave low scores to unrelated titles."),
  item("3.", "Communication between advisers and advisees was facilitated through adviser applications, title submission with required feedback on revisions, version history, and real-time messaging with attachments. Changes of adviser carry over the group's records to the new adviser."),
  item("4.", "Users can view the abstracts of previous studies from the repository and from the matches returned by the title checker."),
  item("5.", "An append-only activity log records the actions, feedback, revisions, and responses of users and is viewed according to each user's scope."),
  item("6.", `The end-to-end functional test passed ${passed} of ${results.length} test cases covering the workflow and the access rules of the system. The ISO/IEC 25010 evaluation by fifty-six respondents gave an overall grand mean of ${f2(GRAND.all)}, interpreted as ${vi(GRAND.all)}, with ${hi.c} rated highest (${f2(hi.all)}) and ${lo.c} rated lowest (${f2(lo.all)}).`),
  h2("Conclusion"),
  p("Based on the findings, the following conclusions were drawn:"),
  item("1.", "Centralizing the research titles of all colleges in one repository, with each college encoding its own records, makes it possible to check a proposed title against the research of the whole Main Campus rather than one college only."),
  item("2.", "Sentence-BERT can detect similar research titles even when different words are used, and running the model in the browser makes AI-assisted title checking possible without a paid AI service. The verdicts support, but do not replace, the judgment of the adviser."),
  item("3.", "Keeping submissions, feedback, versions, and messages in one place, with records that carry over when advisers change, provides a clear and traceable history of each group's research title."),
  item("4.", "Enforcing the rules in the database ensures that each user can perform only the actions allowed by their role, college, and program."),
  item("5.", `Based on the ISO/IEC 25010 evaluation, the respondents found the system ${vi(GRAND.all).split(" / ")[1].toLowerCase()} in terms of software quality, although ${lo.c.toLowerCase()} and ${ranked[ranked.length - 2].c.toLowerCase()} need further improvement before full deployment.`),
  h2("Recommendation"),
  p("Based on the findings and conclusions, the following are recommended:"),
  item("1.", "CPSU Main Campus may adopt ResearchSync for the undergraduate programs, with the Department Staff of each college completing the import of the college's existing research titles and abstracts."),
  item("2.", "The system may be extended to the satellite campuses and graduate programs of CPSU so that titles are checked against the research of the whole university."),
  item("3.", "Email or mobile notifications may be added for new messages, feedback, and decisions on requests."),
  item("4.", "The AI model may be fine-tuned on the research titles of CPSU, and the similarity thresholds may be reviewed by the RDEC as the repository grows."),
  item("5.", "Full-text similarity checking of manuscripts and integration with the university library or student information system may be considered in future versions."),
  item("6.", "Future researchers may evaluate the effect of the system on the time needed to finalize research titles and on the quality of adviser-advisee communication."),
];

// ===== REFERENCES =====
const REFS = [
  "Abughazalah, M., Alsaggaf, W., Saifuddin, S., & Sarhan, S. (2024). Centralized vs. decentralized cloud computing in healthcare. *Applied Sciences, 14*(17), 7765. https://doi.org/10.3390/app14177765",
  "Adriano, R. C., Concepcion, A. U., Cruz, M. M. S., & Concepcion, A. T. V. (2025). A segmentation analysis utilizing natural language processing model with interactive data analytics dashboard for research management platform. *International Journal of Multidisciplinary: Applied Business and Education Research, 6*(2), 892–904. https://doi.org/10.11594/ijmaber.06.02.31",
  "Al Hadi, I., & Susilo, E. (2025). Web-based system for statistical analysis and thesis progress monitoring. *Journal of Applied Materials and Technology, 5*(2), 70–76. https://www.jamt.icancee.org/index.php/jamt/article/view/110",
  "Arnoco, J. P., & Naparan, G. B. (2024). Exploring the practices and challenges of student researchers in addressing plagiarized contents: Basis for information literacy program. *Psychology and Education, 16*(3), 289–299. https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4750734",
  "Bacus, R. C., Olvido, M. M. J., & Garcia, L. L. (2026). A phenomenological inquiry of digital research advising. *Malaysian Journal of Learning and Instruction, 23*(1), 65–83. https://doi.org/10.32890/mjli2026.23.1.4",
  "Bahtilla, M. (2024). Supervisory feedback: Supervisors’ reasons for not giving timely feedback. *Innovations in Education and Teaching International, 61*(1), 19–30. https://doi.org/10.1080/14703297.2022.2083656",
  "Bajar, J. T. F. (2022). Fragmented or centralized?: Comparative case study of ethical frameworks for social research in Philippines and Taiwan. *International Journal of Ethics Education, 7*(2), 235–255. https://doi.org/10.1007/s40889-022-00141-x",
  "Batoon, J. A., Ramos, J. L. M., Pineda, J. M. M., Dizon, J. M. L., Reyes, L. C. C., Ahmed, M. B. M., & Delos Santos, R. G. S. (2022). Thesisquo: Research management system with plagiarism checker and prescriptive analytics. *International Journal of Advanced Trends in Computer Science and Engineering, 11*(3), 101–107. https://doi.org/10.30534/ijatcse/2022/051132022",
  "Central Philippines State University. (n.d.). *History of Central Philippines State University*. {{Insert the URL of the CPSU history page}}",
  "Chio, M. E. B., Dal, P. M. M., Garrido, J. L., Baldelovar, A., & Saledaien, J. C. V. M. (2022). THESISIT: Web-based university thesis management portal with a defense scheduling system. *Science International (Lahore), 34*(6), 531–536. https://www.sci-int.com/pdf/638257264856784026.%20Esther%20B.%20Chio%20Thesis-6.12-22..pdf",
  "Christanto, H. J., & Singgalen, Y. A. (2023). Analysis and design of student guidance information system through software development life cycle (SDLC) dan waterfall model. *Journal of Information Systems and Informatics, 5*(1), 259–270. https://doi.org/10.51519/journalisi.v5i1.443",
  "Cofino, C., Enquilino, D. B., & Salao, M. J. (2022). R2S: A repository platform for research offices in the higher education institution (HEI’s) in the Philippines. *Cosmos: An International Journal of Art & Higher Education, 11*(1), 6–11. https://doi.org/10.46360/cosmos.ahe.520221002",
  "Delos Santos, M. S. M. (2025). Thesis and dissertation advising preferences and best practices in the Philippines. *Frontiers in Education, 10*, 1541115. https://doi.org/10.3389/feduc.2025.1541115",
  "Etikan, I., Musa, S. A., & Alkassim, R. S. (2016). Comparison of convenience sampling and purposive sampling. *American Journal of Theoretical and Applied Statistics, 5*(1), 1–4. https://doi.org/10.11648/j.ajtas.20160501.11",
  "Feiger, M. (2024). *Exploration of centralized and decentralized education systems around the world* [Doctoral dissertation, DePaul University]. College of Education Theses and Dissertations. https://via.library.depaul.edu/soe_etd/278",
  "Friales, W. C., Zacal, L. R., & Rolluqui, S. J. V. (2023). An ethnomethodological inquiry on mentoring student researchers in higher education: The experiences of thesis advisers in Notre Dame of Marbel University. *International Journal of Education and Pedagogy, 5*(2), 63–86.",
  "Friedrich, J., Bareis, A., Bross, M., Bürger, Z., Cortés Rodríguez, Á., Effenberger, N., Kleinhansl, M., Kremer, F., & Schröder, C. (2023). \"How is your thesis going?\"–Ph.D. students' perspectives on mental health and stress in academia. *PLOS ONE, 18*(7), e0288103. https://doi.org/10.1371/journal.pone.0288103",
  "Hammer, B., Virgili, E., & Bilotta, F. (2023). Evidence-based literature review: De-duplication a cornerstone for quality. *World Journal of Methodology, 13*(5), 390–398. https://doi.org/10.5662/wjm.v13.i5.390",
  "Hernandez, F. B. (2025). Monitoring for results: An evaluation of City Engineering Project Monitoring System (CEPMS) in Quezon City. *International Journal of Open-Access, Interdisciplinary & New Educational Discoveries of ETCOR, 4*(4), 541–552. https://doi.org/10.63498/etcor515",
  "ISO/IEC. (2011). *Systems and software engineering — Systems and software Quality Requirements and Evaluation (SQuaRE) — System and software quality models* (ISO/IEC Standard No. 25010:2011). International Organization for Standardization.",
  "Lando, A. L., & Wambua, A. W. (2024). Digital solutions for graduate supervision: A critical analysis of thesis management systems. *American Journal of STEM Education: Issues and Perspectives, 9*, 49–64. https://doi.org/10.32674/sbs52z14",
  "Leung, W. C., Wein, S., & Schneider, N. (2022). Semantic similarity as a window into vector- and graph-based metrics. In *Proceedings of the Second Workshop on Natural Language Generation, Evaluation, and Metrics (GEM)* (pp. 106–115). Association for Computational Linguistics. https://doi.org/10.18653/v1/2022.gem-1.8",
  "Likert, R. (1932). A technique for the measurement of attitudes. *Archives of Psychology, 22*(140), 1–55.",
  "Lobo, J. (2023). Students’ challenges and barriers in the completion of an undergraduate thesis in the case of a premier local college in the Philippines. *International Journal of Disabilities Sports and Health Sciences, 6*(1), 38–52. https://doi.org/10.33438/ijdshs.1230630",
  "Nurkamto, J., Djatmika, D., & Prihandoko, L. A. (2022). Students' problems of academic writing competencies, challenges in online thesis supervision, and the solutions: Thesis supervisors' perspectives. *TEFLIN Journal, 33*(1), 123–147. https://doi.org/10.15639/teflinjournal.v33i1/123-147",
  "Perez, M. A. (2026). *From problem to triumph: Thesis and dissertation writing practices in state universities* [Preprint]. Research Square. https://doi.org/10.21203/rs.3.rs-10747159/v1",
  "Prudente, R. S., Aloot, J. D., & Germudo, R. C. (2026). Enhancing academic research management through automated capstone title generation and archiving system. *International Journal of Advanced Multidisciplinary Research and Educational Development, 2*(2), 1605–1621. http://ijamred.com/volume2/issue2/IJAMRED-V2I2P233.pdf",
  "Puspitasari, K. A., Kartono, & Sapriati, A. (2024). The development of online thesis supervision at Universitas Terbuka. *International Conference on Teaching and Learning, 2*(1), 1–8. https://conference.ut.ac.id/index.php/ictl/article/view/2811",
  "Rahman, E. S., Burhan, M. I., & Mangesa, R. T. (2025). Development of sentence similarity detection application with semantic similarity and machine learning approaches (case study: Student thesis title). *Metrik Serial Teknologi dan Sistem Informasi, 23*(1). https://doi.org/10.59562/metrik.v23i1.10503",
  "Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence embeddings using Siamese BERT-networks. In *Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP)* (pp. 3982–3992). Association for Computational Linguistics. https://doi.org/10.18653/v1/D19-1410",
  "Republic Act No. 10173. (2012). *Data Privacy Act of 2012*. Official Gazette of the Republic of the Philippines.",
  "Richey, R. C., & Klein, J. D. (2007). *Design and development research: Methods, strategies, and issues*. Lawrence Erlbaum Associates.",
  "Sandhu, R. S., Coyne, E. J., Feinstein, H. L., & Youman, C. E. (1996). Role-based access control models. *Computer, 29*(2), 38–47. https://doi.org/10.1109/2.485845",
  "Schwaber, K., & Sutherland, J. (2020). *The Scrum guide: The definitive guide to Scrum: The rules of the game*. https://scrumguides.org",
  "Shamim, M. M. I. (2024). Artificial intelligence in project management: Enhancing efficiency and decision-making. *International Journal of Management Information Systems and Data Science, 1*(1), 1–6. https://doi.org/10.62304/ijmisds.v1i1.107",
  "Tippetts, M., Davis, B., & Zick, C. D. (2024). Texting as an advising communication tool: A case study of receptivity and resistance. *Journal of College Student Retention: Research, Theory & Practice, 25*(4), 892–912. https://doi.org/10.1177/15210251211033549",
  "Villaronte, C. M., & Batuto, E. J. J. (2026). From legacy to intelligent SIMS: A framework for AI integration and IT governance in Philippine diocesan schools. *International Journal of Education, Research, and Innovation Perspectives, 2*(4), 1610–1618. https://doi.org/10.5281/zenodo.19874381",
  "Wang, W., Wei, F., Dong, L., Bao, H., Yang, N., & Zhou, M. (2020). MiniLM: Deep self-attention distillation for task-agnostic compression of pre-trained transformers. In *Advances in Neural Information Processing Systems 33* (pp. 5776–5788). Curran Associates.",
];
const refs = [h1("REFERENCES"), ...REFS.map(ref)];

const apps = [h1("APPENDICES")];
for (const [i, [name, what]] of [
  ["CURRICULUM VITAE", "Curriculum Vitae of the researcher"],
  ["CERTIFICATE OF PLAGIARISM", "Certificate of Plagiarism Check"],
  ["CERTIFICATE OF UTILIZATION", "Certificate of Utilization from CPSU Main Campus"],
  ["LETTER OF PERMISSION", "Approved letter of permission to conduct the study"],
  ["EVALUATION INSTRUMENT", "ISO/IEC 25010 evaluation questionnaire"],
  ["USER'S MANUAL", "User's Manual: login, and screen guides for each role (RDEC, Department Staff, Program Coordinator, Research Adviser, Student Group)"],
].entries()) {
  const letter = String.fromCharCode(65 + i);
  apps.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(`Appendix ${letter}. ${name}`)], pageBreakBefore: i > 0 }), placeholder(what));
}

// ---------- assemble ----------
const page = { size: { width: 12240, height: 15840 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 2160, header: 720, footer: 720 } };
const numHeader = new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] });
const romanFooter = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] });
const empty = () => new Footer({ children: [new Paragraph({ children: [] })] });
const mainSection = (children, first) => ({
  properties: { page: { ...page, pageNumbers: first ? { start: 1, formatType: NumberFormat.DECIMAL } : { formatType: NumberFormat.DECIMAL } } },
  headers: { default: numHeader }, footers: { default: empty() }, children,
});

const hstyle = (id, name, size, align, before, after) => ({
  id, name, basedOn: "Normal", next: "Normal", quickFormat: true,
  run: { font: FONT, size, bold: true, color: "000000" },
  paragraph: { alignment: align, spacing: { before, after, line: 480 }, keepNext: true, keepLines: true },
});

const doc = new Document({
  creator: "Lady Katrina C. Lacson",
  title: SYS,
  styles: {
    default: { document: { run: { font: FONT, size: 24, color: "000000" } } },
    paragraphStyles: [
      { ...hstyle("Title", "Title", 24, AlignmentType.CENTER, 0, 0), paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 0, after: 0, line: 480 }, keepNext: true } },
      hstyle("Heading1", "Heading 1", 24, AlignmentType.CENTER, 0, 360),
      hstyle("Heading2", "Heading 2", 24, AlignmentType.CENTER, 480, 240),
      hstyle("Heading3", "Heading 3", 24, AlignmentType.LEFT, 240, 0),
    ],
  },
  numbering: { config: [{ reference: "bul", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1080, hanging: 360 } } } }] }] },
  sections: [
    { properties: { page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.LOWER_ROMAN } } }, footers: { default: romanFooter }, children: prelim },
    mainSection(ch1, true), mainSection(ch2), mainSection(ch3), mainSection(ch4), mainSection(ch5), mainSection(refs), mainSection(apps),
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  for (const [k, v] of Object.entries(byCat)) console.log(v.length, k, "::", v.map((r) => r.label).join(" | ").slice(0, 300));
  console.log(`Wrote ${OUT}: ${tableNo} tables, ${figNo} figures, ${results.length} test results (${passed} passed)`);
  const other = results.filter((r) => catOf(r.label) === "Other");
  if (other.length) console.log("UNCATEGORIZED:", other.map((r) => r.label));
});
