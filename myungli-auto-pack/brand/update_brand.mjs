// C:\myungli-publisher\update_brand.mjs (v3 - targets real visible iframe + exact Remocon title file input)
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
  blogInfoSaved: "pending",
  banner: "pending",
  notes: [],
  blogFrames: [],
  visibleInfoInputs: [],
  remoconFileInputs: [],
  remoconApplyBtns: [],
};

function log(m) { console.log(m); report.notes.push(m); }
function save() {
  report.finishedAt = new Date().toISOString();
  const out = path.join(LOG_DIR, "brand_diag.json");
  fs.writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
  console.log("[DIAG] saved -> " + out);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  for (const p of [PROFILE_IMG, BANNER_IMG]) {
    if (!fs.existsSync(p)) throw new Error("Missing image: " + p);
  }

  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: "chrome",
    headless: false,
    chromiumSandbox: true,
    viewport: { width: 1400, height: 920 },
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  page.on("dialog", async (d) => {
    log("[DIALOG] " + d.type() + ": " + d.message());
    try { await d.accept(); } catch {}
  });

  try {
    // 1. Admin basic info page
    log("[STEP 1] Opening AdminMain Basicinfo");
    await page.goto("https://admin.blog.naver.com/AdminMain.naver?blogId=myungli&Redirect=Basicinfo", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleep(3500);
    if (page.url().includes("nidlogin")) throw new Error("Session expired");
    report.blogIdOk = true;

    // Scan ALL frames and pick the one with visible text inputs/textarea
    let bestFrame = null;
    let bestVisCount = 0;
    for (const f of page.frames()) {
      const info = await f.evaluate(() => {
        const els = Array.from(document.querySelectorAll("input[type='text'], textarea"));
        const vis = els.filter((el) => {
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return r.width > 20 && r.height > 10 && st.display !== "none" && st.visibility !== "hidden";
        });
        return {
          url: location.href,
          total: els.length,
          visCount: vis.length,
          visMeta: vis.map((el) => {
            const tr = el.closest("tr, dl, li, div");
            const labelTxt = tr ? (tr.querySelector("th, dt, label")?.innerText || tr.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40) : "";
            return {
              tag: el.tagName,
              id: el.id || "",
              name: el.name || "",
              val: (el.value || "").slice(0, 30),
              label: labelTxt,
            };
          }),
        };
      }).catch(() => null);
      if (info) {
        report.blogFrames.push({ url: info.url, total: info.total, visCount: info.visCount });
        if (info.visCount > bestVisCount) {
          bestVisCount = info.visCount;
          bestFrame = f;
          report.visibleInfoInputs = info.visMeta;
        }
      }
    }

    if (bestFrame && bestVisCount > 0) {
      log("[INFO_FRAME] picked " + bestFrame.url() + " (visible=" + bestVisCount + ")");
      const filled = await bestFrame.evaluate(({ title, nick, intro }) => {
        const res = { title: "NOT_FOUND", nick: "NOT_FOUND", intro: "NOT_FOUND" };
        const visEls = Array.from(document.querySelectorAll("input[type='text'], textarea")).filter((el) => {
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return r.width > 20 && r.height > 10 && st.display !== "none" && st.visibility !== "hidden";
        });
        const setVal = (el, val) => {
          el.focus();
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        };
        for (const el of visEls) {
          const tr = el.closest("tr, dl, li");
          const lbl = ((tr ? (tr.querySelector("th, dt, label")?.innerText || "") : "") + " " + el.id + " " + el.name).toLowerCase();
          if (res.title === "NOT_FOUND" && (lbl.includes("블로그명") || lbl.includes("blogname") || lbl.includes("title"))) {
            setVal(el, title);
            res.title = "OK(" + (el.id || el.name || el.tagName) + ")";
          } else if (res.nick === "NOT_FOUND" && (lbl.includes("별명") || lbl.includes("nick"))) {
            setVal(el, nick);
            res.nick = "OK(" + (el.id || el.name || el.tagName) + ")";
          } else if (res.intro === "NOT_FOUND" && (el.tagName === "TEXTAREA" || lbl.includes("소개") || lbl.includes("intro"))) {
            setVal(el, intro);
            res.intro = "OK(" + (el.id || el.name || el.tagName) + ")";
          }
        }
        return res;
      }, { title: BLOG_TITLE, nick: NICKNAME, intro: INTRO });

      report.blogTitle = filled.title;
      report.nickname = filled.nick;
      report.intro = filled.intro;
      log("[FILL] " + JSON.stringify(filled));

      // Click visible submit/confirm button in bestFrame
      const clickedSave = await bestFrame.evaluate(() => {
        const btns = Array.from(document.querySelectorAll("button, input[type='submit'], input[type='image'], a")).filter((el) => {
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          if (r.width === 0 || r.height === 0 || st.display === "none" || st.visibility === "hidden") return false;
          const t = (el.innerText || el.value || el.alt || "").trim();
          return t === "확인" || t === "저장" || t === "적용";
        });
        const target = btns[btns.length - 1];
        if (target) {
          target.click();
          return "CLICKED:" + (target.innerText || target.value || target.alt || target.tagName).trim();
        }
        return "NO_SAVE_BTN";
      }).catch((e) => "ERR:" + e.message);

      report.blogInfoSaved = clickedSave;
      log("[SAVE_BLOGINFO] " + clickedSave);
      await sleep(3000);
    } else {
      log("[WARN] No frame had visible text inputs!");
    }

    await page.screenshot({ path: path.join(LOG_DIR, "brand_v3_01_bloginfo.png"), fullPage: true }).catch(() => {});

    // 2. Remocon banner upload (exact title file input + apply)
    log("[STEP 2] Opening Remocon");
    await page.goto("https://admin.blog.naver.com/Remocon.naver?blogId=myungli&Redirect=Remocon", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleep(4500);

    // Click '타이틀' menu (exact visible click)
    const clickedTitle = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("a, button, li, span, div")).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 10 && r.height > 10 && (el.innerText || "").trim() === "타이틀";
      });
      if (els.length > 0) { els[0].click(); return true; }
      return false;
    }).catch(() => false);
    log("[REMOCON] clicked 타이틀=" + clickedTitle);
    await sleep(1800);

    // Inspect all 19 file inputs with surrounding context
    const fiMeta = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("input[type='file']")).map((el, idx) => {
        const wrap = el.closest("div, li, tr, form, section");
        const ctx = wrap ? (wrap.id + " " + wrap.className + " " + (wrap.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60)) : "";
        return { idx, id: el.id || "", name: el.name || "", cls: (el.className || "").toString().slice(0, 40), ctx };
      });
    }).catch(() => []);
    report.remoconFileInputs = fiMeta;

    // Pick title-specific file input
    let targetIdx = fiMeta.findIndex((x) => /title|타이틀/i.test(x.id + " " + x.name + " " + x.ctx));
    if (targetIdx < 0) targetIdx = fiMeta.findIndex((x) => /header|banner|top/i.test(x.id + " " + x.name + " " + x.ctx));

    // Also try clicking '직접 등록' inside title section first
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("label, a, button, span")).filter((el) => {
        const r = el.getBoundingClientRect();
        const t = (el.innerText || "").trim();
        return r.width > 10 && r.height > 10 && (t === "직접 등록" || t === "직접등록");
      });
      if (els.length > 0) els[0].click();
    }).catch(() => {});
    await sleep(1200);

    if (targetIdx >= 0) {
      log("[BANNER] picking file input idx=" + targetIdx + " (" + JSON.stringify(fiMeta[targetIdx]) + ")");
      await page.locator("input[type='file']").nth(targetIdx).setInputFiles(BANNER_IMG);
      await sleep(3000);

      // Find all visible '적용' buttons
      const applyInfo = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll("a, button, input[type='button'], input[type='submit'], span")).filter((el) => {
          const r = el.getBoundingClientRect();
          const t = (el.innerText || el.value || "").trim();
          return r.width > 10 && r.height > 10 && (t === "적용" || t === "적용하기");
        });
        return btns.map((b, i) => ({ i, tag: b.tagName, id: b.id, cls: (b.className || "").toString(), txt: (b.innerText || b.value || "").trim() }));
      }).catch(() => []);
      report.remoconApplyBtns = applyInfo;

      if (applyInfo.length > 0) {
        await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll("a, button, input[type='button'], input[type='submit'], span")).filter((el) => {
            const r = el.getBoundingClientRect();
            const t = (el.innerText || el.value || "").trim();
            return r.width > 10 && r.height > 10 && (t === "적용" || t === "적용하기");
          });
          if (btns.length > 0) btns[btns.length - 1].click();
        }).catch(() => {});
        await sleep(3500);
        report.banner = "APPLIED_IDX_" + targetIdx;
        log("[BANNER] applied OK");
      } else {
        report.banner = "UPLOADED_NO_APPLY_BTN_IDX_" + targetIdx;
      }
    } else {
      report.banner = "NO_TITLE_FILE_INPUT";
      log("[WARN] could not identify title file input among " + fiMeta.length);
    }

    await page.screenshot({ path: path.join(LOG_DIR, "brand_v3_02_remocon.png"), fullPage: false }).catch(() => {});
    save();
    console.log("==== BRAND UPDATE V3 SUMMARY ====");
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
    save();
    process.exitCode = 1;
  } finally {
    await ctx.close().catch(() => {});
  }
}

main();
