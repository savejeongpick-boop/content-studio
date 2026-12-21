import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "C:\\myungli-publisher";
const PROFILE_DIR = "C:\\myungli-profile";
const LOG_DIR = path.join(BASE, "logs");
const BANNER_IMG = path.join(BASE, "brand", "myungli_banner_966x300.png");

fs.mkdirSync(LOG_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

async function main() {
  if (!fs.existsSync(BANNER_IMG)) {
    throw new Error("BANNER_IMG missing: " + BANNER_IMG);
  }
  const chromeExe = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].find((p) => fs.existsSync(p));
  if (!chromeExe) throw new Error("Chrome not found");

  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    executablePath: chromeExe,
    headless: false,
    chromiumSandbox: true,
    viewport: { width: 1400, height: 920 },
    args: ["--disable-blink-features=AutomationControlled", "--lang=ko-KR"],
  });

  const page = ctx.pages()[0] || (await ctx.newPage());
  page.on("dialog", async (d) => {
    log(`[DIALOG] ${d.type()}: ${d.message()} -> ACCEPT`);
    await d.accept().catch(() => {});
  });

  const clickByText = async (scope, regex, pickLast = false) => {
    return scope
      .evaluate(
        ({ re, last }) => {
          const rx = new RegExp(re);
          const els = Array.from(
            document.querySelectorAll("a, button, label, input[type='button'], input[type='submit'], span, li")
          ).filter((el) => {
            const r = el.getBoundingClientRect();
            const st = getComputedStyle(el);
            if (r.width < 8 || r.height < 8 || st.display === "none" || st.visibility === "hidden") return false;
            const t = (el.innerText || el.value || el.alt || "").replace(/\s+/g, " ").trim();
            return rx.test(t);
          });
          if (!els.length) return null;
          const t = last ? els[els.length - 1] : els[0];
          const label = (t.innerText || t.value || t.alt || t.tagName).replace(/\s+/g, " ").trim();
          t.click();
          return { tag: t.tagName, id: t.id || "", label, count: els.length };
        },
        { re: regex.source, last: pickLast }
      )
      .catch(() => null);
  };

  try {
    log("Opening Remocon...");
    await page.goto("https://admin.blog.naver.com/Remocon.naver?blogId=myungli&Redirect=Remocon", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleep(4500);

    // 1. Click '타이틀'
    const c1 = await clickByText(page, /^타이틀$/);
    log("click 타이틀: " + JSON.stringify(c1));
    await sleep(1800);

    // 2. Click '직접 등록' / '직접등록'
    const c2 = await clickByText(page, /^직접\s*등록$/);
    log("click 직접등록: " + JSON.stringify(c2));
    await sleep(1500);

    // 3. Find ALL file inputs AFTER clicking 직접등록 (both main page & frames)
    const frames = [page, ...page.frames().filter((f) => f !== page.mainFrame())];
    let chosenFrame = null;
    let chosenIdx = -1;
    let chosenMeta = null;

    for (const f of frames) {
      const inputs = await f
        .evaluate(() =>
          Array.from(document.querySelectorAll("input[type='file']")).map((el, idx) => {
            const r = el.getBoundingClientRect();
            const wrap = el.closest("div, li, tr, form, section");
            const ctx = wrap
              ? (wrap.id + " " + wrap.className + " " + (wrap.innerText || "").replace(/\s+/g, " ").trim()).slice(0, 80)
              : "";
            return { idx, id: el.id || "", name: el.name || "", w: Math.round(r.width), h: Math.round(r.height), ctx };
          })
        )
        .catch(() => []);
      if (!inputs.length) continue;
      log(`frame inputs (${inputs.length}): ` + JSON.stringify(inputs.filter((x) => /title|타이틀|header|banner/i.test(x.id + x.name + x.ctx) || x.w > 0)));
      let idx = inputs.findIndex((x) => /title|타이틀/i.test(x.id + " " + x.name + " " + x.ctx));
      if (idx < 0) idx = inputs.findIndex((x) => /header|banner|top/i.test(x.id + " " + x.name + " " + x.ctx));
      if (idx < 0) idx = inputs.findIndex((x) => x.w > 0 && x.h > 0);
      if (idx >= 0) {
        chosenFrame = f;
        chosenIdx = idx;
        chosenMeta = inputs[idx];
        break;
      }
    }

    if (chosenIdx < 0) throw new Error("No title file input found");
    log(`Uploading banner to idx=${chosenIdx} meta=${JSON.stringify(chosenMeta)}`);
    await chosenFrame.locator("input[type='file']").nth(chosenIdx).setInputFiles(BANNER_IMG);
    await sleep(3500);
    await page.screenshot({ path: path.join(LOG_DIR, "banner_v5_01_uploaded.png") }).catch(() => {});

    // 4. List & click ALL visible '적용' / '적용하기' / '저장' buttons (prefer top-right main Remocon apply)
    const btns = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("a, button, input[type='button'], input[type='submit'], span")).filter((el) => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        if (r.width < 12 || r.height < 12 || st.display === "none" || st.visibility === "hidden") return false;
        const t = (el.innerText || el.value || el.alt || "").replace(/\s+/g, " ").trim();
        return /^(적용|적용하기|저장|확인)$/.test(t);
      }).map((el, i) => {
        const r = el.getBoundingClientRect();
        return { i, tag: el.tagName, id: el.id || "", cls: (el.className || "").toString().slice(0, 40), txt: (el.innerText || el.value || el.alt || "").trim(), x: Math.round(r.x), y: Math.round(r.y) };
      });
    });
    log("visible action buttons: " + JSON.stringify(btns));

    // Click '적용' (prefer id/class containing apply/confirm/save or bottom/right-most '적용')
    const applyRes = await page.evaluate(() => {
      const cands = Array.from(document.querySelectorAll("a, button, input[type='button'], input[type='submit']")).filter((el) => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        if (r.width < 12 || r.height < 12 || st.display === "none" || st.visibility === "hidden") return false;
        const t = (el.innerText || el.value || el.alt || "").replace(/\s+/g, " ").trim();
        return /^적용(하기)?$/.test(t);
      });
      if (!cands.length) return null;
      const target = cands.find((b) => /apply|save|btn_apply/i.test((b.id || "") + " " + (b.className || ""))) || cands[cands.length - 1];
      target.click();
      return { tag: target.tagName, id: target.id || "", txt: (target.innerText || target.value || "").trim(), cls: (target.className || "").toString().slice(0, 40) };
    });
    log("click 적용: " + JSON.stringify(applyRes));
    await sleep(2500);

    // 5. Check for modal confirm button ('확인' / '적용')
    const confirmRes = await clickByText(page, /^(확인|예|적용)$/, true);
    log("modal confirm: " + JSON.stringify(confirmRes));
    await sleep(4000);
    await page.screenshot({ path: path.join(LOG_DIR, "banner_v5_02_after_apply.png") }).catch(() => {});

    // 6. Verify live blog home screenshot
    log("Verifying live https://blog.naver.com/myungli ...");
    await page.goto("https://blog.naver.com/myungli", { waitUntil: "domcontentloaded", timeout: 30000 });
    await sleep(3500);
    await page.screenshot({ path: path.join(LOG_DIR, "banner_v5_03_live.png") }).catch(() => {});
    log("DONE! Check C:\\myungli-publisher\\logs\\banner_v5_03_live.png");
  } finally {
    await ctx.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error("ERROR:", e.message || e);
  process.exit(1);
});
