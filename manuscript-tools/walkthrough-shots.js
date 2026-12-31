// Takes the screenshots used by the walkthrough PDF from a running app (default http://localhost:3100).
// Usage: node walkthrough-shots.js [baseUrl]
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const path = require("path");

const BASE = process.argv[2] || "http://localhost:3100";
const OUT = path.join(__dirname, "walkthrough", "shots");
fs.mkdirSync(OUT, { recursive: true });
const PASS = "Test1234!";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  async function page() {
    const ctx = await browser.createBrowserContext();
    const p = await ctx.newPage();
    await p.setViewport({ width: 1440, height: 860, deviceScaleFactor: 1 });
    return p;
  }
  const shot = async (p, name, full = false) => { await sleep(1500); await p.screenshot({ path: path.join(OUT, name + ".png"), fullPage: full }); console.log("shot", name); };
  async function login(email) {
    const p = await page();
    await p.goto(BASE + "/login", { waitUntil: "networkidle2" });
    await p.type("#email", email);
    await p.type("#password", PASS);
    await p.click("form button");
    await p.waitForFunction(() => location.pathname.startsWith("/dashboard"), { timeout: 30000 });
    await p.waitForNetworkIdle({ idleTime: 800 }).catch(() => {});
    return p;
  }
  const go = async (p, url) => p.goto(BASE + url, { waitUntil: "networkidle2" });

  // public pages
  let p = await page();
  await go(p, "/login"); await shot(p, "01-login");
  await go(p, "/signup"); await shot(p, "02-signup-empty");
  const code = JSON.parse(fs.readFileSync(path.join(__dirname, "demo-codes.json"), "utf8"))[0].code;
  await p.type("input[placeholder='e.g. K7Q4-M9XT']", code); await sleep(2500); await shot(p, "03-signup-code");

  // RDEC
  p = await login("research.office@researchsync.test");
  await shot(p, "10-rdec-dashboard");
  await go(p, "/admin/users"); await shot(p, "11-rdec-staff");
  await go(p, "/admin/settings"); await shot(p, "12-rdec-settings");
  await go(p, "/activity"); await shot(p, "13-rdec-activity");

  // Department staff
  p = await login("staff@researchsync.test");
  await shot(p, "20-staff-dashboard");
  for (const t of ["advisers", "students", "requests", "coordinators", "codes"]) { await go(p, "/college?tab=" + t); await shot(p, "21-staff-" + t); }
  await go(p, "/repository"); await shot(p, "26-staff-repository");

  // Coordinator
  p = await login("coordinator@researchsync.test");
  await shot(p, "30-coord-dashboard");
  await go(p, "/college?tab=students"); await shot(p, "31-coord-groups");
  await go(p, "/college?tab=codes"); await shot(p, "32-coord-codes");

  // Student group with no adviser yet: choose an adviser, AI check
  p = await login("group3@researchsync.test");
  await shot(p, "40-student-dashboard");
  await go(p, "/adviser"); await shot(p, "41-student-advisers");
  await go(p, "/check");
  await p.type("#title", "QR Code-Based Attendance Monitoring System for CPSU Students");
  await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Check with AI")).click());
  await p.waitForFunction(() => document.body.innerText.includes("Check again"), { timeout: 180000 });
  await shot(p, "42-student-check", true);

  // Group with an adviser and an approved title; messages
  p = await login("group1@researchsync.test");
  await go(p, "/adviser"); await shot(p, "43-student-myadviser");
  await go(p, "/proposals"); await shot(p, "44-student-titles");
  await go(p, "/messages"); await shot(p, "45-student-messages");
  p = await login("group2@researchsync.test");
  await go(p, "/proposals"); await shot(p, "46-student-revise");

  // Advisers
  p = await login("adviser5@researchsync.test");
  await go(p, "/requests"); await shot(p, "50-adviser-requests");
  p = await login("coordinator2@researchsync.test");
  await go(p, "/proposals"); await shot(p, "51-adviser-reviews");
  p = await login("adviser3@researchsync.test");
  await shot(p, "52-adviser-dashboard");
  await go(p, "/messages"); await shot(p, "53-adviser-messages");

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
