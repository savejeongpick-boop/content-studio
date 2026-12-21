// C:\myungli-publisher\save_bloginfo_v4.mjs
// Saves exact myungli blog info fields (#papername, #frmNickname, #frmIntroduce) and verifies live blog home.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const PROFILE = "C:\\myungli-profile";
const LOG_DIR = "C:\\myungli-publisher\\logs";
const BLOG_TITLE = "돈이 되는 노트";
const NICKNAME = "크리에이터정";
const INTRO = "경제·주식·비즈니스 이슈와 실생활에 도움 되는 정책·금융 정보를 공식 자료 기준으로 쉽고 정확하게 정리해 공유합니다.";

fs.mkdirSync(LOG_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: "chrome",
    headless: false,
    chromiumSandbox: true,
    viewport: { width: 1400, height: 920 },
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  page.on("dialog", async (d) => {
    console.log("[DIALOG]", d.type(), d.message());
    try { await d.accept(); } catch {}
  });

  try {
    await page.goto("https://admin.blog.naver.com/AdminMain.naver?blogId=myungli&Redirect=Basicinfo", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleep(3500);

    let f = null;
    for (const fr of page.frames()) {
      const c = await fr.locator("#papername, #frmNickname, #frmIntroduce").count().catch(() => 0);
      if (c > 0) { f = fr; break; }
    }
    if (!f) throw new Error("Basicinfo frame (#papername) not found");
    console.log("[FRAME]", f.url());

    const res = await f.evaluate(({ title, nick, intro }) => {
      const setVal = (sel, val) => {
        const el = document.querySelector(sel);
        if (!el) return "MISS";
        el.focus();
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(el, val); else el.value = val;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return "OK";
      };
      const out = {
        papername: setVal("#papername", title),
        frmNickname: setVal("#frmNickname", nick),
        frmIntroduce: setVal("#frmIntroduce", intro),
      };
      const el = document.querySelector("#papername") || document.querySelector("#frmIntroduce");
      const form = el ? el.form : document.forms[0];
      const submitCandidates = Array.from(document.querySelectorAll("input[type='submit'], input[type='image'], button, a")).filter((b) => {
        const t = (b.innerText || b.value || b.alt || b.id || b.className || "").toString();
        return /확인|저장|적용|submit|confirm|btn_ok|btn_confirm/i.test(t);
      });
      out.candidateCount = submitCandidates.length;
      out.candidates = submitCandidates.slice(0, 12).map((b) => ({
        tag: b.tagName, id: b.id, cls: (b.className || "").toString().slice(0, 30),
        txt: (b.innerText || b.value || b.alt || "").trim().slice(0, 20),
      }));
      // Click explicit save button (prefer #submitBtn / 확인 / btn_submit inside same form)
      let clicked = null;
      if (form) {
        const inner = Array.from(form.querySelectorAll("input[type='submit'], input[type='image'], button, a")).filter((b) => {
          const r = b.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return false;
          const t = (b.innerText || b.value || b.alt || b.id || b.className || "").toString();
          return /확인|저장|submit|confirm|btn_ok/i.test(t);
        });
        if (inner.length > 0) {
          clicked = inner[inner.length - 1];
          clicked.click();
          out.savedVia = "CLICK_FORM:" + (clicked.innerText || clicked.value || clicked.alt || clicked.id || clicked.tagName);
        } else {
          // Try global visible confirm
          const vis = submitCandidates.filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          if (vis.length > 0) {
            clicked = vis[vis.length - 1];
            clicked.click();
            out.savedVia = "CLICK_GLOBAL:" + (clicked.innerText || clicked.value || clicked.alt || clicked.id || clicked.tagName);
          } else {
            if (typeof form.requestSubmit === "function") form.requestSubmit();
            else form.submit();
            out.savedVia = "FORM_SUBMIT";
          }
        }
      }
      return out;
    }, { title: BLOG_TITLE, nick: NICKNAME, intro: INTRO });

    console.log("==== SAVE V4 RESULT ====");
    console.log(JSON.stringify(res, null, 2));
    await sleep(3500);

    // Reload live blog home to verify all changes stuck
    await page.goto("https://blog.naver.com/myungli", { waitUntil: "domcontentloaded", timeout: 30000 });
    await sleep(3000);
    await page.screenshot({ path: path.join(LOG_DIR, "brand_v4_live_home.png"), fullPage: false }).catch(() => {});
    console.log("[VERIFY] screenshot saved -> " + path.join(LOG_DIR, "brand_v4_live_home.png"));
  } finally {
    await ctx.close().catch(() => {});
  }
}

main().catch((e) => { console.error("[ERROR]", e); process.exit(1); });
