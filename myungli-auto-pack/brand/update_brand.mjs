// C:\myungli-publisher\update_brand.mjs
// Updates myungli blog name, nickname, intro, profile image, and top banner using C:\myungli-profile.
// Never touches savejeong or ego lite.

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
  frames: [],
};

function saveReport() {
  report.finishedAt = new Date().toISOString();
  const out = path.join(LOG_DIR, "brand_diag.json");
  fs.writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
  console.log("[DIAG] saved -> " + out);
}

function log(msg) {
  console.log(msg);
  report.notes.push(msg);
}

async function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getTargetFrame(page, matchFn, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    for (const f of page.frames()) {
      try {
        if (await matchFn(f)) return f;
      } catch {}
    }
    await waitMs(400);
  }
  return null;
}

async function main() {
  for (const p of [PROFILE_IMG, BANNER_IMG]) {
    if (!fs.existsSync(p)) {
      throw new Error("Missing image file: " + p);
    }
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
    // 1. Open admin & verify myungli session
    log("[STEP 1] Opening admin.blog.naver.com/myungli");
    await page.goto("https://admin.blog.naver.com/myungli", { waitUntil: "domcontentloaded", timeout: 30000 });
    await waitMs(2500);

    const urlNow = page.url();
    if (urlNow.includes("nidlogin") || urlNow.includes("login")) {
      report.notes.push("NEED_LOGIN: " + urlNow);
      throw new Error("Session expired. Run run_myungli.ps1 -Login first.");
    }
    report.blogIdOk = urlNow.includes("myungli");
    log("[LOGIN] url=" + urlNow + " blogIdOk=" + report.blogIdOk);

    // 2. Open bloginfo directly (or inside admin iframe)
    log("[STEP 2] Opening bloginfo config");
    await page.goto("https://admin.blog.naver.com/AdminMain.naver?blogId=myungli&Redirect=Basicinfo", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => {});
    await waitMs(3000);
    await page.screenshot({ path: path.join(LOG_DIR, "brand_01_bloginfo_before.png"), fullPage: true });

    let infoFrame = await getTargetFrame(page, async (f) => {
      const c = await f.locator("input[name='blogName'], input#blogName, input[name='title'], input#title, textarea[name='introduce'], textarea#introduce, input[name='nickname'], input#nickname").count();
      return c > 0;
    }, 10000);

    if (!infoFrame) {
      await page.goto("https://admin.blog.naver.com/config/bloginfo?blogId=myungli", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      }).catch(() => {});
      await waitMs(2500);
      infoFrame = await getTargetFrame(page, async (f) => {
        const c = await f.locator("input[name='blogName'], input#blogName, input[name='title'], input#title, textarea[name='introduce'], textarea#introduce").count();
        return c > 0;
      }, 8000);
    }

    if (infoFrame) {
      log("[INFO_FRAME] url=" + infoFrame.url());

      // Dump inputs for diagnostics
      const inputsMeta = await infoFrame.evaluate(() => {
        return Array.from(document.querySelectorAll("input, textarea")).map((el) => ({
          tag: el.tagName,
          type: el.type || "",
          id: el.id || "",
          name: el.name || "",
          placeholder: el.placeholder || "",
          valLen: (el.value || "").length,
        })).slice(0, 60);
      });
      report.blogInfoInputs = inputsMeta;

      const tryFill = async (selectors, value, label) => {
        for (const sel of selectors) {
          const loc = infoFrame.locator(sel).first();
          if (await loc.count().catch(() => 0)) {
            await loc.fill(value, { timeout: 5000 });
            log("[FILL] " + label + " via " + sel + " OK");
            return "OK";
          }
        }
        log("[WARN] " + label + " selector not found");
        return "NOT_FOUND";
      };

      report.blogTitle = await tryFill(
        ["input[name='blogName']", "input#blogName", "input[name='title']", "input#title"],
        BLOG_TITLE,
        "blogTitle"
      );
      report.nickname = await tryFill(
        ["input[name='nickname']", "input#nickname", "input[name='nickName']", "input#nickName"],
        NICKNAME,
        "nickname"
      );
      report.intro = await tryFill(
        ["textarea[name='introduce']", "textarea#introduce", "textarea[name='introduction']", "textarea#introduction", "textarea"],
        INTRO,
        "intro"
      );

      // Profile image upload
      const fileInputs = infoFrame.locator("input[type='file']");
      const fiCount = await fileInputs.count().catch(() => 0);
      if (fiCount > 0) {
        await fileInputs.first().setInputFiles(PROFILE_IMG);
        await waitMs(2500);
        // Click any confirm button inside upload modal if shown
        for (const btnSel of ["button:has-text('확인')", "a:has-text('확인')", "input[type='submit'][value='확인']", "button:has-text('적용')", "a:has-text('적용')"]) {
          const b = infoFrame.locator(btnSel).first();
          if (await b.isVisible().catch(() => false)) {
            await b.click({ timeout: 3000 }).catch(() => {});
            await waitMs(1200);
            break;
          }
        }
        report.profileImg = "UPLOADED_CHECK_SCREEN";
        log("[PROFILE_IMG] setInputFiles done (count=" + fiCount + ")");
      } else {
        // Click '등록' button near profile image if a popup/input opens dynamically
        const regBtn = infoFrame.locator("a:has-text('등록'), button:has-text('등록')").first();
        if (await regBtn.isVisible().catch(() => false)) {
          const [chooser] = await Promise.all([
            page.waitForEvent("filechooser", { timeout: 6000 }).catch(() => null),
            regBtn.click().catch(() => {}),
          ]);
          if (chooser) {
            await chooser.setFiles(PROFILE_IMG);
            await waitMs(2000);
            report.profileImg = "UPLOADED_VIA_CHOOSER";
            log("[PROFILE_IMG] uploaded via filechooser");
          } else {
            report.profileImg = "NOT_FOUND_POPUP";
            log("[WARN] profile file input not found after click");
          }
        } else {
          report.profileImg = "NOT_FOUND";
          log("[WARN] no profile file input or regBtn found");
        }
      }

      // Click save button on bloginfo page
      for (const saveSel of [
        "button.btn_submit", "input.btn_submit", "button:has-text('확인')",
        "input[type='submit']", "button[type='submit']", "a:has-text('확인')"
      ]) {
        const sb = infoFrame.locator(saveSel).last();
        if (await sb.isVisible().catch(() => false)) {
          await sb.click({ timeout: 4000 }).catch(() => {});
          await waitMs(2500);
          report.blogInfoSaved = "CLICKED_" + saveSel;
          log("[SAVE_BLOGINFO] clicked " + saveSel);
          break;
        }
      }
      await page.screenshot({ path: path.join(LOG_DIR, "brand_02_bloginfo_after.png"), fullPage: true });
    } else {
      log("[WARN] bloginfo iframe/inputs not found");
      await page.screenshot({ path: path.join(LOG_DIR, "brand_02_bloginfo_miss.png"), fullPage: true });
    }

    // 3. Open Remocon (Title Banner editor)
    log("[STEP 3] Opening Remocon banner editor");
    await page.goto("https://admin.blog.naver.com/Remocon.naver?blogId=myungli&Redirect=Remocon", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    }).catch(() => {});
    await waitMs(4000);
    await page.screenshot({ path: path.join(LOG_DIR, "brand_03_remocon_before.png"), fullPage: false });

    for (const f of page.frames()) {
      report.frames.push({ name: f.name(), url: f.url() });
    }

    // Look for Title menu button in Remocon
    const titleFrame = await getTargetFrame(page, async (f) => {
      return (await f.locator("a:has-text('타이틀'), button:has-text('타이틀'), li:has-text('타이틀')").count()) > 0;
    }, 8000);

    if (titleFrame) {
      log("[REMOCON] found titleFrame=" + titleFrame.url());
      await titleFrame.locator("a:has-text('타이틀'), button:has-text('타이틀'), li:has-text('타이틀')").first().click({ timeout: 5000 }).catch(() => {});
      await waitMs(1500);

      // Select '직접 등록' if present
      const directBtn = titleFrame.locator("label:has-text('직접'), a:has-text('직접 등록'), button:has-text('직접 등록'), input[value*='direct'], input[value*='DIRECT']").first();
      if (await directBtn.isVisible().catch(() => false)) {
        await directBtn.click({ timeout: 4000 }).catch(() => {});
        await waitMs(1200);
      }

      // Check file input across all frames (Remocon often opens inner iframe or popup)
      const allFrames = page.frames();
      let uploaded = false;
      for (const f of allFrames) {
        const fi = f.locator("input[type='file']").first();
        if (await fi.count().catch(() => 0)) {
          await fi.setInputFiles(BANNER_IMG).catch((e) => log("[WARN] setInputFiles err: " + e.message));
          await waitMs(2500);
          uploaded = true;
          log("[BANNER] setInputFiles OK on " + f.url());
          break;
        }
      }

      if (!uploaded) {
        const pickBtn = titleFrame.locator("a:has-text('파일'), button:has-text('파일'), a:has-text('등록'), button:has-text('등록')").first();
        if (await pickBtn.isVisible().catch(() => false)) {
          const [chooser] = await Promise.all([
            page.waitForEvent("filechooser", { timeout: 6000 }).catch(() => null),
            pickBtn.click().catch(() => {}),
          ]);
          if (chooser) {
            await chooser.setFiles(BANNER_IMG);
            await waitMs(2500);
            uploaded = true;
            log("[BANNER] uploaded via filechooser");
          }
        }
      }

      if (uploaded) {
        for (const applySel of ["a:has-text('적용')", "button:has-text('적용')", "input[value='적용']"]) {
          const ab = titleFrame.locator(applySel).last();
          if (await ab.isVisible().catch(() => false)) {
            await ab.click({ timeout: 4000 }).catch(() => {});
            await waitMs(3000);
            report.banner = "APPLIED_CHECK_SCREEN";
            log("[BANNER] clicked " + applySel);
            break;
          }
        }
        if (report.banner === "pending") report.banner = "UPLOADED_NEED_APPLY";
      } else {
        report.banner = "NEED_MANUAL_FILE_PICK";
        log("[WARN] banner file input not found; check brand_03_remocon_before.png");
      }
    } else {
      report.banner = "NEED_MANUAL_REMOCON";
      log("[WARN] remocon title menu not found");
    }

    await page.screenshot({ path: path.join(LOG_DIR, "brand_04_remocon_after.png"), fullPage: false });

    // 4. Verify live home page
    await page.goto("https://blog.naver.com/myungli", { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await waitMs(3000);
    await page.screenshot({ path: path.join(LOG_DIR, "brand_05_live_home.png"), fullPage: false });

    saveReport();
    console.log("==== BRAND UPDATE SUMMARY ====");
    console.log(JSON.stringify({
      blogIdOk: report.blogIdOk,
      blogTitle: report.blogTitle,
      nickname: report.nickname,
      intro: report.intro,
      profileImg: report.profileImg,
      blogInfoSaved: report.blogInfoSaved,
      banner: report.banner,
    }, null, 2));
  } catch (e) {
    log("[ERROR] " + (e?.stack || e?.message || String(e)));
    await page.screenshot({ path: path.join(LOG_DIR, "brand_error.png"), fullPage: false }).catch(() => {});
    saveReport();
    process.exitCode = 1;
  } finally {
    await ctx.close().catch(() => {});
  }
}

main();
