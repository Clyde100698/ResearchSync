// Captures app screenshots for the manuscript figures from the local dev server.
const puppeteer = require("puppeteer-core");
const path = require("path");
const OUT = path.join(__dirname, "fig");
require("fs").mkdirSync(OUT, { recursive: true });
const BASE = "http://localhost:3100";
const PID = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function session(browser, email) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1366, height: 820, deviceScaleFactor: 1.5 });
  await page.goto(BASE + "/login", { waitUntil: "networkidle2" });
  await page.type("#email", email);
  await page.type("#password", "Test1234!");
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2" }).catch(() => {}), page.click("button.btn-primary")]);
  await sleep(1500);
  return page;
}
async function shot(page, url, name, after) {
  if (url) await page.goto(BASE + url, { waitUntil: "networkidle2" });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  await sleep(2500);
  if (after) await after(page);
  await page.screenshot({ path: path.join(OUT, name + ".png") });
  console.log("saved", name);
}
const clickText = (page, text) => page.evaluate((t) => {
  const el = [...document.querySelectorAll("button")].find((b) => b.textContent.includes(t));
  if (!el) throw new Error("no button " + t);
  el.click();
}, text);

(async () => {
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 300000, userDataDir: require("path").join(__dirname, "chrome-prof"), args: ["--no-first-run"] });
  try {
    const stu = await session(browser, "student@researchsync.test");
    await shot(stu, "/repository", "repository");
    await shot(stu, "/repository", "abstract", async (p) => { await clickText(p, "Read abstract"); await sleep(2000); });
    await shot(stu, "/check", "check", async (p) => {
      await p.type("textarea", "Online System for Monitoring Class Attendance of Students Through Scanning of QR Codes");
      await clickText(p, "Check");
      await p.waitForFunction(() => /Possible duplicate|Highly similar|Related|Unique/.test(document.body.innerText) && !/Loading|Checking/.test(document.body.innerText), { timeout: 180000 }).catch(() => {});
      await sleep(2500);
    });
    await shot(stu, "/messages", "messages", async (p) => { const b = await p.$("main button"); if (b) { await b.click(); await sleep(2500); } });
    await shot(stu, "/adviser", "adviser");
    await shot(stu, "/dashboard", "dash_student");

    const adv = await session(browser, "adviser@researchsync.test");
    if (PID) await shot(adv, "/proposals/" + PID, "proposal");
    await shot(adv, "/dashboard", "dash_adviser");

    const staff = await session(browser, "staff@researchsync.test");
    await shot(staff, "/repository", "import", async (p) => { await clickText(p, "Import Excel/CSV"); await sleep(1500); });
    await shot(staff, "/college", "college");
    await shot(staff, "/activity", "activity");

    const ro = await session(browser, "research.office@researchsync.test");
    await shot(ro, "/admin/users", "ro_staff");

    const map = await (await browser.createBrowserContext()).newPage();
    await map.setViewport({ width: 1100, height: 720, deviceScaleFactor: 1.5 });
    await map.goto("https://www.openstreetmap.org/?mlat=9.8508&mlon=122.8898#map=13/9.8700/122.8700", { waitUntil: "networkidle2", timeout: 60000 });
    await sleep(4000);
    await map.evaluate(() => { for (const s of ["header", "#sidebar", ".leaflet-control-container .leaflet-top.leaflet-right"]) document.querySelectorAll(s).forEach((e) => (e.style.display = "none")); });
    await sleep(1500);
    await map.screenshot({ path: path.join(OUT, "map.png") });
    console.log("saved map");
  } finally {
    await browser.close();
  }
})();
