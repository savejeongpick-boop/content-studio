// C:\myungli-publisher\tools\sync_brandconnect_links.mjs
// Brand Connect '발급 링크 관리' -> C:\myungli-publisher\brandconnect_links.json 자동 동기화
// C:\myungli-profile 전용 (savejeong / ego-browser 절대 건드리지 않음)

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "C:\\myungli-publisher";
const PROFILE_DIR = "C:\\myungli-profile";
const OUT_JSON = path.join(BASE, "brandconnect_links.json");
const LOG_DIR = path.join(BASE, "logs");
const TARGET_URL = "https://brandconnect.naver.com/1030199089540000/affiliate/products-link?persist=true";

fs.mkdirSync(LOG_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

async function main() {
  const chromeExe = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].find((p) => fs.existsSync(p));
  if (!chromeExe) throw new Error("Chrome not found");

  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    executablePath: chromeExe,
    headless: false,
    chromiumSandbox: true,
    viewport: { width: 1440, height: 920 },
    args: ["--disable-blink-features=AutomationControlled", "--lang=ko-KR"],
  });

  const page = ctx.pages()[0] || (await ctx.newPage());
  try {
    log("Opening Brand Connect 발급 링크 관리...");
    await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 35000 });
    await sleep(4500);

    const urlNow = page.url();
    if (/nidlogin|login/i.test(urlNow)) {
      throw new Error("Login required in C:\\myungli-profile: " + urlNow);
    }

    const items = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("table tbody tr, li[class*='row'], div[class*='row']"));
      const parsed = [];
      for (const row of rows) {
        const txt = (row.innerText || "").replace(/\s+/g, " ").trim();
        if (!txt || txt.length < 10) continue;
        // Require a won price + percent rate to be a valid product row
        if (!/[0-9,]+원/.test(txt) || !/[0-9.]+%/.test(txt)) continue;
        const tds = Array.from(row.querySelectorAll("td"));
        if (tds.length >= 6) {
          const title = (tds[0].innerText || "").replace(/\s+/g, " ").trim();
          const store = (tds[1].innerText || "").replace(/\s+/g, " ").trim();
          const priceRaw = (tds[2].innerText || "").replace(/\s+/g, " ").trim();
          const rate = (tds[3].innerText || "").replace(/\s+/g, " ").trim();
          const estProfit = (tds[4].innerText || "").replace(/\s+/g, " ").trim();
          const status = (tds[5].innerText || "").replace(/\s+/g, " ").trim();
          const issuedAt = tds[6] ? (tds[6].innerText || "").replace(/\s+/g, " ").trim() : "";
          const img = row.querySelector("img");
          parsed.push({
            title,
            store,
            priceRaw,
            rate,
            estProfit,
            status,
            issuedAt,
            hasCopyBtn: Boolean(row.querySelector("button")),
            thumbHint: img ? img.getAttribute("alt") || "" : "",
          });
        } else {
          parsed.push({ raw: txt.slice(0, 220) });
        }
      }
      return parsed;
    });

    await page.screenshot({ path: path.join(LOG_DIR, "brandconnect_sync.png") }).catch(() => {});

    const payload = {
      schema: 1,
      syncedAt: new Date().toISOString(),
      sourceUrl: TARGET_URL,
      count: items.length,
      items,
    };
    fs.writeFileSync(OUT_JSON, JSON.stringify(payload, null, 2), "utf8");
    log(`SYNCED count=${items.length} -> ${OUT_JSON}`);
    console.log(JSON.stringify(items.map((x, i) => ({ i: i + 1, title: (x.title || x.raw || "").slice(0, 42), rate: x.rate || "", estProfit: x.estProfit || "", status: x.status || "" })), null, 2));
  } finally {
    await ctx.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error("ERROR:", e.message || e);
  process.exit(1);
});
