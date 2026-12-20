// C:\naver-publisher\collect_naver_morning.mjs
// Daily 09:00 read-only Naver collector via ego-browser v2.3.1+
// Collects: savejeong mobile stats, Creator Advisor summary, Naver Clip dashboard,
// myungli public stats, and AdPost home status.

const fs = await import("node:fs/promises");

const BASE = "C:/naver-publisher";
const LOGS_DIR = BASE + "/logs";
const SPACE_NAME = "naver-morning-audit";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openSpace() {
  let entry = null;
  try {
    const list = await listTaskSpaces();
    entry = (list || []).find((s) => s.name === SPACE_NAME) || null;
  } catch (e) {}
  if (!entry) return await createTaskSpace(SPACE_NAME);
  if (entry.ownership === "agentDelegatedToUser") return await takeOverTaskSpace(SPACE_NAME);
  return await useTaskSpace(SPACE_NAME);
}

async function readSnippet(page, url, waitMs = 2500, maxLen = 2200) {
  try {
    await page.goto(url);
    await sleep(waitMs);
    return await page.evaluate((limit) => ({
      url: location.href,
      title: document.title,
      text: ((document.body && document.body.innerText) || "")
        .replace(/\r/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, limit),
    }), maxLen);
  } catch (e) {
    return { url, error: String(e).slice(0, 160) };
  }
}

await fs.mkdir(LOGS_DIR, { recursive: true });
const task = await openSpace();
const page = task.page("p1");

const report = {
  checkedAt: new Date().toISOString(),
  savejeongMobile: await readSnippet(page, "https://m.blog.naver.com/savejeong", 2200, 700),
  myungliMobile: await readSnippet(page, "https://m.blog.naver.com/myungli", 2200, 700),
  creatorAdvisorInflow: await readSnippet(page, "https://creator-advisor.naver.com/naver_blog/savejeong/inflow", 3000, 2600),
  creatorAdvisorTrend: await readSnippet(page, "https://creator-advisor.naver.com/naver_blog/savejeong/integrated-data", 3000, 2600),
  naverClipDashboard: await readSnippet(page, "https://clipcreators.naver.com/web/dashboard", 3000, 1600),
  adpostHome: await readSnippet(page, "https://adpost.naver.com/", 2200, 1000),
};

const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const outPath = `${LOGS_DIR}/morning-${today}.json`;
const jsonText = JSON.stringify(report, null, 2);
await fs.writeFile(outPath, jsonText, "utf8");
console.log("===NAVER_MORNING_JSON_START===");
console.log(jsonText);
console.log("===NAVER_MORNING_JSON_END===");
