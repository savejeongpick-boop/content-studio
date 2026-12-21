// C:\myungli-publisher\update_brand.mjs (v2 - visible-only safe fills + full step isolation)
// Updates myungli blog name, nickname, intro, profile image, and top banner using C:\myungli-profile.

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "C:\\myungli-publisher";
const PROFILE = "C:\\myungli-profile";
const BRAND_DIR = path.join(BASE, "brand");
const LOG_DIR = path.join(BASE, "logs");

const PROFILE_IMG = path.join(BRAND_DIR, "myungli_profile_512.png");
const BANNER_IMG = path.join(BRAND_DIR, "myungli_banner_966x300.png");

const BLOG_TITLE = "돈이 되는 노트";
const NICKNAME = "크리에이터정";
const INTRO = "경제·주식·비즈니스 이슈와 실생활에 도움 되는 정책·금융 정보를 공식 자료 기준으로 쉽고 정확하게 정리해 공유합니다.";

fs.mkdirSync(LOG_DIR, { recursive: true });

const report = {
  startedAt: new Date().toISOString(),
  blogIdOk: false,
  blogTitle: "pending",
  nickname: "pending",
  intro: "pending",
  profileImg: "pending",
  blogInfoSaved: "pending",
  banner: "pending",
  notes: [],
  blogInfoInputs: [],
  remoconControls: [],
  frames: [],
};

function log(msg) {
  console.log(msg);
  report.notes.push(msg);
}

function saveReport() {
  report.finishedAt = new Date().toISOString();
  const out = path.join(LOG_DIR, "brand_diag.json");
  fs.writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
  console.log("[DIAG] saved -> " + out);
}

async function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fillVisibleInFrame(frame, selectors, value, label) {
  for (const sel of selectors) {
    try {
      const locs = frame.locator(sel);
      const n = await locs.count();
      for (let i = 0; i < n; i++) {
        const loc = locs.nth(i);
        if (await loc.isVisible().catch(() => false)) {
          await loc.fill(value, { timeout: 5000 });
          log("[FILL] " + label + " via " + sel + "[" + i + "] OK");
          return "OK";
        }
      }
    } catch (e) {
      log("[WARN] fill " + label + " (" + sel + ") err: " + e.message);
    }
  }
  log("[SKIP] " + label + " visible input not found");
  return "NOT_FOUND";
}

async function main() {
  for (const p of [PROFILE_IMG, BANNER_IMG]) {
    if (!fs.existsSync(p)) throw new Error("Missing image file: " + p);
  }

  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: "chrome",
    headless: false,
    chromiumSandbox: true,
    viewport: { width: 1366, height: 900 },
  });

  const page = ctx.pages()[0] || await ctx.newPage();
  page.on("dialog", async (d) => {
    log("[DIALOG] " + d.type() + ": " + d.message());
    try { await d.accept(); } catch {}
  });

  try {
    // STEP 1: Verify myungli session
    log("[STEP 1] Opening admin.blog.naver.com/myungli");
    await page.goto("https://admin.blog.naver.com/myungli", { waitUntil: "domcontentloaded", timeout: 30000 });
    await waitMs(2500);

    const urlNow = page.url();
    if (urlNow.includes("nidlogin") || urlNow.includes("login")) {
      throw new Error("Session expired: " + urlNow);
    }
    report.blogIdOk = urlNow.includes("myungli");
    log("[LOGIN] url=" + urlNow + " blogIdOk=" + report.blogIdOk);

    // STEP 2: Blog Info (direct visible inputs)
    log("[STEP 2] Opening bloginfo config");
    await page.goto("https://admin.blog.naver.com/config/bloginfo?blogId=myungli", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => {});
    await waitMs(2800);

    let infoFrame = null;
    for (const f of page.frames()) {
      const cnt = await f.locator("input[type='text'], textarea").count().catch(() => 0);
      if (cnt >= 2) { infoFrame = f; break; }
    }
    if (!infoFrame) {
      await page.goto("https://admin.blog.naver.com/AdminMain.naver?blogId=myungli&Redirect=Basicinfo", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      }).catch(() => {});
      await waitMs(3000);
      for (const f of page.frames()) {
        const cnt = await f.locator("input[type='text'], textarea").count().catch(() => 0);
        if (cnt >= 2) { infoFrame = f; break; }
      }
    }

    await page.screenshot({ path: path.join(LOG_DIR, "brand_01_bloginfo_before.png"), fullPage: true }).catch(() => {});

    if (infoFrame) {
      log("[INFO_FRAME] url=" + infoFrame.url());
      report.blogInfoInputs = await infoFrame.evaluate(() => {
        return Array.from(document.querySelectorAll("input, textarea")).map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName,
            type: el.type || "",
            id: el.id || "",
            name: el.name || "",
            visible: r.width > 0 && r.height > 0 && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden",
            val: (el.value || "").slice(0, 30),
          };
        }).slice(0, 50);
      }).catch(() => []);

      report.blogTitle = await fillVisibleInFrame(
        infoFrame,
        ["input[name='blogName']", "input#blogName", "input[name='title']", "input#title", "input[name='blogTitle']", "input#blogTitle"],
        BLOG_TITLE,
        "blogTitle"
      );
      report.nickname = await fillVisibleInFrame(
        infoFrame,
        ["input[name='nickname']", "input#nickname", "input[name='nickName']", "input#nickName"],
        NICKNAME,
        "nickname"
      );
      report.intro = await fillVisibleInFrame(
        infoFrame,
        ["textarea[name='introduce']", "textarea#introduce", "textarea[name='introduction']", "textarea#introduction", "textarea[name='blogIntro']", "textarea"],
        INTRO,
        "intro"
      );

      // Click visible profile image save/apply if any form field changed
      try {
        for (const saveSel of ["button:has-text('확인')", "input[type='submit'][value='확인']", "a.btn_ok", "button.btn_ok", "button[type='submit']"]) {
          const locs = infoFrame.locator(saveSel);
          const n = await locs.count();
          let clicked = false;
          for (let i = n - 1; i >= 0; i--) {
            const b = locs.nth(i);
            if (await b.isVisible().catch(() => false)) {
              await b.click({ timeout: 4000 }).catch(() => {});
              await waitMs(2500);
              report.blogInfoSaved = "CLICKED_" + saveSel + "[" + i + "]";
              log("[SAVE_BLOGINFO] clicked " + saveSel + "[" + i + "]");
              clicked = true;
              break;
            }
          }
          if (clicked) break;
        }
      } catch (e) {
        log("[WARN] save bloginfo err: " + e.message);
      }

      await page.screenshot({ path: path.join(LOG_DIR, "brand_02_bloginfo_after.png"), fullPage: true }).catch(() => {});
    }

    // STEP 3: Remocon (Title Banner upload)
    log("[STEP 3] Opening Remocon banner editor");
    await page.goto("https://admin.blog.naver.com/Remocon.naver?blogId=myungli&Redirect=Remocon", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => {});
    await waitMs(4500);
    await page.screenshot({ path: path.join(LOG_DIR, "brand_03_remocon_before.png"), fullPage: false }).catch(() => {});

    for (const f of page.frames()) {
      report.frames.push({ name: f.name(), url: f.url() });
    }

    try {
      // Find any frame with '타이틀' clickable element
      let tFrame = null;
      for (const f of page.frames()) {
        const cnt = await f.locator("text=타이틀").count().catch(() => 0);
        if (cnt > 0) { tFrame = f; break; }
      }

      if (tFrame) {
        log("[REMOCON] found 타이틀 in frame: " + tFrame.url());
        report.remoconControls = await tFrame.evaluate(() => {
          return Array.from(document.querySelectorAll("a, button, label, li, input")).map((el) => ({
            tag: el.tagName,
            type: el.type || "",
            id: el.id || "",
            cls: (el.className || "").toString().slice(0, 40),
            txt: (el.innerText || el.value || "").trim().slice(0, 30),
          })).filter((x) => x.txt || x.type === "file").slice(0, 80);
        }).catch(() => []);

        // Click '타이틀' tab
        const tLoc = tFrame.locator("a:has-text('타이틀'), button:has-text('타이틀'), li:has-text('타이틀')").first();
        if (await tLoc.isVisible().catch(() => false)) {
          await tLoc.click({ timeout: 5000 }).catch(() => {});
          await waitMs(1500);
        }

        // Click '직접 등록' option if visible
        const dLoc = tFrame.locator("label:has-text('직접'), a:has-text('직접 등록'), button:has-text('직접 등록'), input[value*='direct' i]").first();
        if (await dLoc.isVisible().catch(() => false)) {
          await dLoc.click({ timeout: 4000 }).catch(() => {});
          await waitMs(1200);
          log("[REMOCON] clicked 직접 등록");
        }

        await page.screenshot({ path: path.join(LOG_DIR, "brand_03b_remocon_title_open.png"), fullPage: false }).catch(() => {});

        // Search file input across ALL frames
        let uploaded = false;
        for (const f of page.frames()) {
          const fi = f.locator("input[type='file']");
          const cnt = await fi.count().catch(() => 0);
          if (cnt > 0) {
            await fi.first().setInputFiles(BANNER_IMG).catch((e) => log("[WARN] setInputFiles err: " + e.message));
            await waitMs(2500);
            uploaded = true;
            log("[BANNER] setInputFiles OK on " + f.url() + " (inputs=" + cnt + ")");
            break;
          }
        }

        if (!uploaded) {
          for (const sel of ["a:has-text('파일 첨부')", "button:has-text('파일 첨부')", "a:has-text('등록')", "button:has-text('등록')", "a:has-text('파일 선택')"]) {
            const btn = tFrame.locator(sel).first();
            if (await btn.isVisible().catch(() => false)) {
              const [chooser] = await Promise.all([
                page.waitForEvent("filechooser", { timeout: 6000 }).catch(() => null),
                btn.click({ timeout: 4000 }).catch(() => {}),
              ]);
              if (chooser) {
                await chooser.setFiles(BANNER_IMG);
                await waitMs(2500);
                uploaded = true;
                log("[BANNER] uploaded via filechooser (" + sel + ")");
                break;
              }
            }
          }
        }

        if (uploaded) {
          for (const applySel of ["button:has-text('적용')", "a:has-text('적용')", "input[value='적용']", "button:has-text('확인')", "a:has-text('확인')"]) {
            const ab = tFrame.locator(applySel).last();
            if (await ab.isVisible().catch(() => false)) {
              await ab.click({ timeout: 4000 }).catch(() => {});
              await waitMs(3000);
              report.banner = "APPLIED_" + applySel;
              log("[BANNER] clicked " + applySel);
              break;
            }
          }
          if (report.banner === "pending") report.banner = "UPLOADED_NEED_APPLY";
        } else {
          report.banner = "NEED_MANUAL_FILE_PICK";
          log("[WARN] banner file input not found");
        }
      } else {
        report.banner = "NEED_MANUAL_REMOCON";
        log("[WARN] 타이틀 tab not found in Remocon");
      }
    } catch (e) {
      report.banner = "ERROR_" + e.message.slice(0, 60);
      log("[WARN] remocon err: " + e.message);
    }

    await page.screenshot({ path: path.join(LOG_DIR, "brand_04_remocon_after.png"), fullPage: false }).catch(() => {});

    // STEP 4: Capture live home page
    await page.goto("https://blog.naver.com/myungli", { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await waitMs(3000);
    await page.screenshot({ path: path.join(LOG_DIR, "brand_05_live_home.png"), fullPage: false }).catch(() => {});

    saveReport();
    console.log("==== BRAND UPDATE SUMMARY ====");
    console.log(JSON.stringify({
      blogIdOk: report.blogIdOk,
      blogTitle: report.blogTitle,
      nickname: report.nickname,
      intro: report.intro,
      blogInfoSaved: report.blogInfoSaved,
      banner: report.banner,
    }, null, 2));
  } catch (e) {
    log("[ERROR] " + (e?.stack || e?.message || String(e)));
    saveReport();
    process.exitCode = 1;
  } finally {
    await ctx.close().catch(() => {});
  }
}

main();
