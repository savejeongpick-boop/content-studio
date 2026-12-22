#!/usr/bin/env node
// C:\myungli-publisher\replace_dup_sc2.mjs
// myungli 중복 발행된 '처음 글'(logNo=224525805169)을 #2 크룹스 커피머신(SA4001K0)으로 수정하고,
// 더 예쁜 매거진 서식으로 정상 발행된 글(logNo=224525806477, #1 쿠쿠 음식물처리기)은 그대로 둔다.
// 수정 완료가 실제 공개 페이지에서 확인된 뒤에만 sc_state.json / sc_queue.json 을 갱신한다.
//
// 사용:
//   node replace_dup_sc2.mjs            (실제 수정 + 상태 갱신)
//   node replace_dup_sc2.mjs --dry-run  (수정 직전까지 점검만, 발행 버튼 클릭/상태 갱신 안 함)
//   node replace_dup_sc2.mjs --selftest (브라우저 없이 원고/소스 정적 점검)
//
// 종료 코드: 0 성공/드라이런/selftest, 1 일반 오류, 2 로그인 필요, 4 브라우저 실패, 5 수정 결과 미확인, 6 CAPTCHA, 7 수정 전 안전 중단

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ------------------------------------------------------------------ 설정

const BLOG_ID = "myungli";
const HOME_DIR = process.env.MYUNGLI_HOME || "C:\\myungli-publisher";
const PROFILE_DIR = process.env.MYUNGLI_PROFILE || "C:\\myungli-profile";
const LOG_DIR = path.join(HOME_DIR, "logs");
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function resolveQueueFile() {
  if (process.env.MYUNGLI_SC_QUEUE) return process.env.MYUNGLI_SC_QUEUE;
  const local = path.join(SCRIPT_DIR, "sc_queue.json");
  if (fs.existsSync(local)) return local;
  const tools = path.join(HOME_DIR, "tools", "sc_queue.json");
  if (fs.existsSync(tools)) return tools;
  return path.join(SCRIPT_DIR, "sc_queue.json");
}
const QUEUE_FILE = resolveQueueFile();
const STATE_FILE = process.env.MYUNGLI_SC_STATE || path.join(HOME_DIR, "sc_state.json");
const INFO_STATE_FILE = process.env.MYUNGLI_INFO_STATE || path.join(HOME_DIR, "state.json");

// 수정 대상: 00:18:21 에 올라간 밋밋한 첫 글. 00:19:55 의 매거진 서식 글(224525806477)은 건드리지 않는다.
const TARGET_LOG_NO = "224525805169";
const TARGET_URL = process.env.MYUNGLI_POST_URL || "https://blog.naver.com/" + BLOG_ID + "/" + TARGET_LOG_NO;
const EDIT_URL =
  process.env.MYUNGLI_EDIT_URL ||
  "https://blog.naver.com/PostUpdateForm.naver?blogId=" + BLOG_ID + "&logNo=" + TARGET_LOG_NO;
const KEEP_LOG_NO = "224525806477";
const KEEP_URL = "https://blog.naver.com/" + BLOG_ID + "/" + KEEP_LOG_NO;
const TARGET_ORIG_PUBLISHED_AT = "2026-12-22T00:18:21+09:00";
const KEEP_ORIG_PUBLISHED_AT = "2026-12-22T00:19:55+09:00";

const PUBLISHED_HOST = process.env.MYUNGLI_PUBLISHED_HOST || "blog.naver.com";
const DEFAULT_CATEGORY = "돈이되는 기사";
const DISCLOSURE_TEXT = "이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.";
const NAVER_ME_RE = /https?:\/\/naver\.me\/[A-Za-z0-9]+/i;

const RAW_SCALE = Number(process.env.MYUNGLI_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(120, Math.round(ms * SCALE));
}

const HEADLESS = process.env.MYUNGLI_HEADLESS === "1";
// 운영 기본값은 항상 true. 로컬 mock 테스트에서만 MYUNGLI_TEST_NO_SANDBOX=1 사용.
const TEST_NO_SANDBOX = process.env.MYUNGLI_TEST_NO_SANDBOX === "1";
const CHROMIUM_SANDBOX = !TEST_NO_SANDBOX;

const ARGS = process.argv.slice(2);
const SELFTEST = ARGS.includes("--selftest");
const DRY_RUN = ARGS.includes("--dry-run") || ARGS.includes("--dryrun");

const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  BROWSER: 4,
  UNCONFIRMED: 5,
  CAPTCHA: 6,
  SAFE_STOP: 7,
};

function flat(s) {
  return String(s == null ? "" : s).replace(/\s+/g, "");
}
function normTitle(s) {
  return String(s == null ? "" : s).replace(/["'“”‘’\s\u00a0]+/g, "").trim();
}

// ------------------------------------------------------------------ 셀렉터 (publish_sc_queue.mjs 실측값 재사용 + 수정 화면 보강)

const S = {
  editorFrame: ["#mainFrame", 'iframe[name="mainFrame"]', 'iframe[title*="에디터"]', "iframe#se2_iframe"],
  title: ["[data-a11y-title='제목']", ".se-documentTitle .se-text-paragraph", ".se-placeholder.__se_placeholder.se-fs32"],
  bodyModule: ["[data-a11y-title='본문']", ".se-component.se-text .se-text-paragraph", ".se-component-content .se-text-paragraph", ".se-module.se-module-text"],
  publishOpen: ["button[data-click-area='tpb.publish']", "button[class*='publish_btn']"],
  publishLayer: ["div[class*='layer_publish']", "[class*='layer_publish']", "[class*='publish_layer']"],
  categoryOpen: ["button[data-click-area='tpb*i.category']", "button[aria-label='카테고리 목록 버튼']", "button[class*='selectbox_button']"],
  categoryItems: [
    "div[class*='option_category'] li[class*='item__']",
    "div[class*='option_category'] label[class*='radio_label']",
    "li[class*='item__'] label[class*='radio_label']",
    "[class*='selectbox'] li",
    "[class*='selectbox'] label",
    "label[class*='radio_label']",
    "li[class*='item__']",
  ],
  tagInput: ["input#tag-input", "input[placeholder*='태그']"],
  publishConfirm: ["button[data-testid='seOnePublishBtn']", "button[data-click-area='tpb*i.publish']", "button[class*='confirm_btn']"],
  helpClose: ["button.se-help-panel-close-button", "[class*='se-help-panel'] button[class*='close']"],
  draftCancel: [".se-popup-button-cancel", ".se-popup-button.se-popup-button-cancel", ".se-popup-container button.se-popup-button-cancel"],
  ogLink: [".se-oglink", ".se-component.se-oglink", "[class*='se-oglink']"],
};

const BODY_EXACT_SELECTORS = [
  ".se-main-container .se-component.se-text .se-module.se-module-text .se-text-paragraph",
  ".se-main-container .se-module.se-module-text .se-text-paragraph",
  ".se-main-container .se-text-paragraph",
  ".se-main-container .se-module.se-module-text",
];
const BODY_FALLBACK_SELECTORS = (() => {
  const out = [];
  const add = (s) => {
    if (s && out.indexOf(s) < 0) out.push(s);
  };
  for (const s of S.bodyModule) if (s !== "[data-a11y-title='본문']") add(s);
  add(".se-content .se-text-paragraph");
  add("[data-a11y-title='본문']");
  add(".se-component.se-text .se-placeholder");
  add(".se-module.se-module-text .se-placeholder");
  add(".se-placeholder.__se_placeholder");
  add("[contenteditable='true']");
  return out;
})();
const BODY_CARET_SELECTORS = BODY_EXACT_SELECTORS.concat(BODY_FALLBACK_SELECTORS);

// ------------------------------------------------------------------ 로그 / 오류

function stampKst() {
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date());
  } catch (e) {
    return new Date().toISOString().slice(11, 19);
  }
}

function isoKst(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 19) + "+09:00";
}

function stampCompact(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 19).replace(/[-:T]/g, "");
}

let LOG_READY = false;
function ensureLogDir() {
  if (LOG_READY) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    LOG_READY = true;
  } catch (e) {}
}

function event(code, message) {
  const line = "[" + stampKst() + "] [" + code + "] " + String(message == null ? "" : message);
  try {
    console.log(line);
  } catch (e) {}
  try {
    ensureLogDir();
    fs.appendFileSync(path.join(LOG_DIR, "replace_dup_sc2.log"), line + "\n", "utf8");
  } catch (e) {}
}

function shortErr(e) {
  const s = String(e && e.message ? e.message : e);
  return s.split("\n")[0].slice(0, 280);
}

class StageError extends Error {
  constructor(stage, message, exitCode) {
    super(message);
    this.stage = stage;
    this.exitCode = exitCode == null ? EXIT.ERROR : exitCode;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(page, name) {
  try {
    ensureLogDir();
    const file = path.join(LOG_DIR, name.replace(/\.png$/, "") + ".png");
    await page.screenshot({ path: file });
    event("SHOT", file);
  } catch (e) {}
}

// ------------------------------------------------------------------ DOM 헬퍼

async function firstVisible(scope, selectors, timeoutMs) {
  const deadline = Date.now() + Math.max(0, timeoutMs || 0);
  for (;;) {
    for (const sel of selectors) {
      let loc;
      try {
        loc = scope.locator(sel);
      } catch (e) {
        continue;
      }
      let n = 0;
      try {
        n = await loc.count();
      } catch (e) {
        continue;
      }
      for (let i = 0; i < Math.min(n, 30); i++) {
        const cand = loc.nth(i);
        try {
          if (await cand.isVisible()) return { loc: cand, selector: sel };
        } catch (e) {}
      }
    }
    if (Date.now() >= deadline) return null;
    await sleep(250);
  }
}

async function locateAllFirst(scope, selectors) {
  for (const sel of selectors) {
    try {
      const loc = scope.locator(sel);
      const n = await loc.count();
      if (n > 0) return loc;
    } catch (e) {}
  }
  return null;
}

async function clickLoc(loc, timeout) {
  try {
    await loc.click({ timeout: timeout || T(8000) });
    return true;
  } catch (e) {
    try {
      await loc.scrollIntoViewIfNeeded({ timeout: T(3000) });
    } catch (e2) {}
    try {
      await loc.click({ timeout: T(4000), force: true });
      return true;
    } catch (e3) {
      try {
        await loc.evaluate((el) => el.click());
        return true;
      } catch (e4) {
        return false;
      }
    }
  }
}

async function frameText(frame) {
  try {
    return await frame.evaluate(() => (document.body ? document.body.innerText || "" : ""));
  } catch (e) {
    return "";
  }
}

async function frameFlat(frame) {
  return flat(await frameText(frame));
}

async function frameHasFlat(frame, probe) {
  if (!probe) return false;
  return (await frameFlat(frame)).indexOf(probe) >= 0;
}

async function frameHasNorm(frame, probe) {
  if (!probe) return false;
  return normTitle(await frameText(frame)).indexOf(normTitle(probe)) >= 0;
}

async function docState(frame) {
  try {
    return await frame.evaluate(() => {
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const texts = comps.map((c) => c.innerText || "");
      return {
        count: comps.length,
        len: texts.reduce((a, s) => a + s.length, 0),
        og: document.querySelectorAll(".se-oglink, [class*='se-oglink']").length,
      };
    });
  } catch (e) {
    return null;
  }
}

async function waitDocChange(frame, before, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    await sleep(250);
    last = await docState(frame);
    if (!last || !before) return last;
    if (last.count > before.count || last.len > before.len + 5) return last;
  }
  return last || (await docState(frame));
}

function docChanged(before, after) {
  if (!before || !after) return false;
  return after.count > before.count || after.len > before.len + 5;
}

// ------------------------------------------------------------------ 에디터 프레임 / 팝업 정리

async function frameLooksLikeEditor(frame) {
  try {
    return await frame.evaluate(() => {
      try {
        if (document.querySelector(".se-documentTitle, [data-a11y-title='제목'], .se-main-container, .se-component, .se-text-paragraph")) return true;
      } catch (e) {}
      return false;
    });
  } catch (e) {
    return false;
  }
}

async function getEditorFrame(page) {
  // 수정 화면(PostUpdateForm)은 최상위 문서에 에디터가 있고, 글쓰기 화면은 iframe#mainFrame 안에 있다.
  try {
    const main = page.mainFrame();
    if (await frameLooksLikeEditor(main)) return main;
  } catch (e) {}
  for (const sel of S.editorFrame) {
    let el = null;
    try {
      el = await page.$(sel);
    } catch (e) {
      el = null;
    }
    if (el) {
      try {
        const fr = await el.contentFrame();
        if (fr) return fr;
      } catch (e) {}
    }
  }
  try {
    for (const fr of page.frames()) {
      if (fr === page.mainFrame()) continue;
      if (await frameLooksLikeEditor(fr)) return fr;
    }
  } catch (e) {}
  try {
    const fr = page.frames().find((f) => f !== page.mainFrame() && /PostWrite|Redirect=Write|PostUpdate/i.test(f.url()));
    if (fr) return fr;
  } catch (e) {}
  return null;
}

async function detectCaptcha(page) {
  const scopes = [];
  try {
    scopes.push(page.mainFrame());
    for (const f of page.frames()) if (!scopes.includes(f)) scopes.push(f);
  } catch (e) {}
  for (const scope of scopes) {
    try {
      const hit = await scope.evaluate(() => {
        const sels = ["#captcha", ".captcha", "[class*='captcha' i]", "iframe[src*='captcha' i]", "img[src*='captcha' i]", "#captcha_image", "#captchaImg"];
        for (const s of sels) {
          let els = [];
          try {
            els = Array.from(document.querySelectorAll(s));
          } catch (e) {
            continue;
          }
          for (const el of els) {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            if (r.width > 30 && r.height > 20 && cs.display !== "none" && cs.visibility !== "hidden") return s;
          }
        }
        return null;
      });
      if (hit) return hit;
    } catch (e) {}
  }
  return null;
}

function isLoginUrl(u) {
  return /nidlogin|nid\.naver\.com\/nidlogin/i.test(String(u || ""));
}

async function dismissPopups(frame) {
  if (!frame) return;
  try {
    const help = await firstVisible(frame, S.helpClose, 0);
    if (help) {
      event("POPUP", "closing help panel (" + help.selector + ")");
      await clickLoc(help.loc, T(2500));
      await sleep(350);
    }
  } catch (e) {}
  try {
    const draft = await firstVisible(frame, S.draftCancel, 0);
    if (draft) {
      event("POPUP", "dismissing draft-restore popup via 취소 (" + draft.selector + ")");
      await clickLoc(draft.loc, T(2500));
      await sleep(450);
    }
  } catch (e) {}
  try {
    const res = await frame.evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      const clicked = [];
      const buttons = Array.from(document.querySelectorAll("button, a"));
      for (const b of buttons) {
        if (!vis(b)) continue;
        const t = String(b.innerText || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        const pop = b.closest("[class*='popup'], [class*='help-panel'], .se-flayer, [role='dialog']");
        if (!pop) continue;
        const popText = String(pop.innerText || "");
        if (t === "취소" && /작성\s*중인\s*글|임시\s*저장|복구|이어\s*쓰기/.test(popText)) {
          b.click();
          clicked.push("draft-cancel");
        } else if (/^(닫기|x|×)$/i.test(t) && /(도움말|help)/i.test(pop.className || "")) {
          b.click();
          clicked.push("help-close");
        }
      }
      return clicked;
    });
    if (res && res.length) {
      event("POPUP", "fallback closed: " + res.join(","));
      await sleep(350);
    }
  } catch (e) {}
}

async function waitForEditor(page, timeoutMs) {
  const deadline = Date.now() + (timeoutMs == null ? T(60000) : timeoutMs);
  while (Date.now() < deadline) {
    let u = "";
    try {
      u = page.url();
    } catch (e) {}
    if (isLoginUrl(u)) {
      throw new StageError(
        "login",
        "LOGIN_REQUIRED: 수정 화면이 네이버 로그인 페이지로 이동했습니다. 먼저 myungli 로그인을 확인해 주세요.",
        EXIT.LOGIN_REQUIRED
      );
    }
    if (await detectCaptcha(page)) {
      throw new StageError("captcha", "CAPTCHA_DETECTED: 보안문자가 감지되어 자동 수정을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
    }
    const fr = await getEditorFrame(page);
    if (fr) {
      await dismissPopups(fr);
      const t = await firstVisible(fr, S.title, 0);
      if (t) return fr;
      const b = await firstVisible(fr, S.bodyModule, 0);
      if (b) return fr;
    }
    await sleep(500);
  }
  return null;
}

// ------------------------------------------------------------------ 본문 셀렉터 / 커서

async function findBodyElement(frame, selectors, wantLast) {
  try {
    return await frame.evaluate(
      (arg) => {
        const sels = arg[0];
        const wantLast = arg[1];
        const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
        const vis = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        for (const sel of sels) {
          let els = [];
          try {
            els = Array.from(document.querySelectorAll(sel));
          } catch (e) {
            continue;
          }
          if (wantLast) {
            for (let i = els.length - 1; i >= 0; i--) {
              const el = els[i];
              if (inTitle(el) || !vis(el)) continue;
              return { selector: sel, index: i, count: els.length, text: String(el.innerText || "").trim() };
            }
          } else {
            for (let i = 0; i < els.length; i++) {
              const el = els[i];
              if (inTitle(el) || !vis(el)) continue;
              return { selector: sel, index: i, count: els.length, text: String(el.innerText || "").trim() };
            }
          }
        }
        return null;
      },
      [selectors, !!wantLast]
    );
  } catch (e) {
    return null;
  }
}

async function bodyInfoAt(frame, wantLast) {
  let hit = await findBodyElement(frame, BODY_EXACT_SELECTORS, wantLast);
  if (!hit) hit = await findBodyElement(frame, BODY_FALLBACK_SELECTORS, wantLast);
  if (!hit) return null;
  try {
    return { loc: frame.locator(hit.selector).nth(hit.index), selector: hit.selector, text: hit.text };
  } catch (e) {
    return null;
  }
}

async function lastBodyInfo(frame) {
  return bodyInfoAt(frame, true);
}
async function firstBodyInfo(frame) {
  return bodyInfoAt(frame, false);
}

async function placeCaretAtEndOfLastParagraph(frame) {
  try {
    return await frame.evaluate((sels) => {
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      let el = null;
      for (const s of sels) {
        let els = [];
        try {
          els = Array.from(document.querySelectorAll(s));
        } catch (e) {
          continue;
        }
        for (let i = els.length - 1; i >= 0; i--) {
          const cand = els[i];
          if (inTitle(cand) || !vis(cand)) continue;
          el = cand;
          break;
        }
        if (el) break;
      }
      if (!el) return false;
      const editable = (el.closest && el.closest("[contenteditable='true']")) || (el.isContentEditable ? el : null);
      try {
        if (editable && editable.focus) editable.focus({ preventScroll: true });
      } catch (e) {}
      el.scrollIntoView({ block: "center" });
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    }, BODY_CARET_SELECTORS);
  } catch (e) {
    return false;
  }
}

// ------------------------------------------------------------------ rich paste + 매거진 HTML 템플릿 (publish_sc_queue.mjs 동일)

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlightNums(html) {
  return html.replace(
    /(\d{1,3}(?:,\d{3})+원|\d+(?:\.\d+)?(?:%|L|kg|mm|cm|ml|bar|W|dB|g|점|개|명|분|시간|개월|㎡|℃|년|월|일)|무료배송)/g,
    '<strong style="color:#1b365d;font-weight:700;">$1</strong>'
  );
}

function linkLineText(b, ogUrls) {
  const text = String((b && b.text) || "").trim();
  const ref = b && b.urlRef != null ? b.urlRef : null;
  const url = ref != null ? (ogUrls && ogUrls[ref]) || "" : String((b && b.url) || "");
  if (!url) return text;
  if (text.indexOf(url) >= 0) return text;
  return text + " → " + url;
}

function buildSpecTableHtml(post) {
  const rows = post && Array.isArray(post.specRows) ? post.specRows : [];
  if (!rows.length) return "";
  const title = post.specTitle || "📋 한눈에 보는 " + (post.model || post.label || "") + " 핵심 스펙";
  const body = rows
    .map((r) => {
      const k = escHtml(String(r[0] || ""));
      const vEsc = escHtml(String(r[1] || ""));
      const v = vEsc
        .split(/(\[\[.+?\]\])/g)
        .map((seg) => {
          if (seg.startsWith("[[") && seg.endsWith("]]")) {
            return '<strong style="color:#b45309;font-weight:700;">' + seg.slice(2, -2) + "</strong>";
          }
          return highlightNums(seg);
        })
        .join("");
      return (
        '<tr><td style="background:#f5f7fa;font-weight:700;padding:9px 12px;width:36%;border:1px solid #dce2ea;color:#1f2937;">' +
        k +
        '</td><td style="padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">' +
        v +
        "</td></tr>"
      );
    })
    .join("");
  return (
    '<table style="width:100%;border-collapse:collapse;margin:14px 0 18px 0;font-size:15px;"><tbody>' +
    '<tr><th colspan="2" style="background:#1b365d;color:#ffffff;padding:10px 12px;text-align:left;font-size:15px;border:1px solid #1b365d;">' +
    escHtml(title) +
    "</th></tr>" +
    body +
    "</tbody></table>"
  );
}

function blocksToHtml(blocks, ctx) {
  const c = ctx || {};
  const ogUrls = c.ogUrls || [];
  const out = [];
  for (const b of blocks || []) {
    const raw = String((b && b.text) || "").trim();
    const type = (b && b.type) || "";
    if (type === "notice" || raw.startsWith("이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로")) {
      out.push(
        '<blockquote style="margin:0 0 18px 0;padding:13px 15px;background:#fff8e1;border-left:4px solid #e6b450;color:#9a4d00;font-size:15px;font-weight:700;line-height:1.6;">' +
          escHtml(raw) +
          "</blockquote>"
      );
      continue;
    }
    if (type === "card") continue;
    if (type === "quote") {
      const prefix = b.specTable ? buildSpecTableHtml(c.post) : "";
      out.push(
        prefix +
          '<blockquote style="margin:26px 0 12px 0;padding:11px 14px;background:#eef3f9;border-left:4px solid #1b365d;color:#1b365d;font-size:18px;font-weight:700;line-height:1.45;">' +
          escHtml(raw) +
          "</blockquote>"
      );
      continue;
    }
    if (type === "link") {
      out.push(
        '<p style="margin:22px 0;padding:12px 14px;background:#f0f6ff;border:1px solid #bfdbfe;border-radius:6px;font-size:15px;font-weight:700;color:#1b365d;line-height:1.6;">' +
          escHtml(linkLineText(b, ogUrls)) +
          "</p>"
      );
      continue;
    }
    if (type === "source" || raw.startsWith("■ 이 글의 기준과 출처")) {
      const slines = raw.split("\n").map(escHtml);
      out.push(
        '<blockquote style="margin:24px 0 8px 0;padding:12px 14px;background:#f6f7f9;border-left:3px solid #9ca3af;color:#6b7280;font-size:13px;line-height:1.65;">' +
          slines.join("<br>") +
          "</blockquote>"
      );
      continue;
    }
    if (/^(첫째|둘째|셋째),/.test(raw)) {
      const styled = highlightNums(escHtml(raw)).replace(
        /^(첫째,|둘째,|셋째,)/,
        '<strong style="color:#b45309;font-weight:700;">$1</strong>'
      );
      out.push(
        '<p style="margin:0 0 12px 0;padding:10px 12px;background:#fafbfc;border-left:3px solid #d97706;font-size:16px;line-height:1.85;color:#222222;">' +
          styled +
          "</p>"
      );
      continue;
    }
    const plines = raw.split("\n").map((ln) => highlightNums(escHtml(ln)));
    out.push('<p style="margin:0 0 15px 0;font-size:16px;line-height:1.85;color:#222222;">' + plines.join("<br>") + "</p>");
  }
  return out.join("");
}

function blocksToPlain(blocks, ctx) {
  const ogUrls = (ctx && ctx.ogUrls) || [];
  return (blocks || [])
    .filter((b) => b && b.type !== "card")
    .map((b) => (b.type === "link" ? linkLineText(b, ogUrls) : String(b.text || "")))
    .join("\n");
}

function probeOfBlocks(blocks, ctx) {
  const ogUrls = (ctx && ctx.ogUrls) || [];
  for (const b of blocks || []) {
    if (!b || b.type === "card") continue;
    const t = b.type === "link" ? linkLineText(b, ogUrls) : String(b.text || "");
    const f = flat(t);
    if (f.length >= 6) return f.slice(0, 12);
  }
  return "";
}

async function pasteViaEvent(frame, html, plain) {
  try {
    const handled = await frame.evaluate(
      (arg) => {
        const h = arg[0];
        const text = arg[1];
        let doc = document;
        let t = doc.activeElement;
        while (t && t.tagName === "IFRAME" && t.contentDocument) {
          doc = t.contentDocument;
          t = doc.activeElement;
        }
        t = t || doc.body;
        try {
          const sel = window.getSelection ? window.getSelection() : null;
          const node = sel && sel.rangeCount > 0 ? sel.anchorNode : null;
          if (node) {
            const el = node.nodeType === 1 ? node : node.parentElement;
            const ed = el && el.closest ? el.closest("[contenteditable='true']") : null;
            const tEd = t && t.closest ? t.closest("[contenteditable='true']") : null;
            if (ed && (!tEd || (!tEd.contains(ed) && !ed.contains(tEd)))) t = ed;
          }
        } catch (e) {}
        const dt = new DataTransfer();
        dt.setData("text/html", h);
        dt.setData("text/plain", text);
        const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
        t.dispatchEvent(ev);
        return ev.defaultPrevented;
      },
      [html, plain]
    );
    return handled === true;
  } catch (e) {
    return false;
  }
}

async function pasteViaClipboard(page, html, plain) {
  try {
    await page.bringToFront().catch(() => {});
    const p = page
      .evaluate(async (arg) => {
        const item = new ClipboardItem({
          "text/html": new Blob([arg[0]], { type: "text/html" }),
          "text/plain": new Blob([arg[1]], { type: "text/plain" }),
        });
        await navigator.clipboard.write([item]);
      }, [html, plain])
      .then(() => true)
      .catch(() => false);
    const ok = await Promise.race([p, sleep(T(5000)).then(() => false)]);
    if (!ok) return false;
    await page.keyboard.press("Control+V");
    await sleep(700);
    return true;
  } catch (e) {
    return false;
  }
}

async function pasteRich(page, frame, blocks, label, ctx) {
  const html = blocksToHtml(blocks, ctx);
  const plain = blocksToPlain(blocks, ctx);
  const probe = probeOfBlocks(blocks, ctx);
  const before = await docState(frame);

  const handled = await pasteViaEvent(frame, html, plain);
  if (handled) {
    await sleep(450);
    const after = await waitDocChange(frame, before, T(4000));
    if (docChanged(before, after)) {
      event("PASTE", label + ": paste-event OK (components " + (before ? before.count : "?") + "→" + (after ? after.count : "?") + ")");
      if (probe && !(await frameHasFlat(frame, probe))) event("WARN", label + ": 붙여넣은 뒤 본문에서 문구를 확인하지 못했습니다 (probe=" + probe + ")");
      return "paste-event";
    }
  }
  const ok = await pasteViaClipboard(page, html, plain);
  if (ok) {
    const after = await waitDocChange(frame, before, T(4000));
    if (docChanged(before, after)) {
      event("PASTE", label + ": clipboard Ctrl+V OK (components " + (before ? before.count : "?") + "→" + (after ? after.count : "?") + ")");
      if (probe && !(await frameHasFlat(frame, probe))) event("WARN", label + ": 붙여넣은 뒤 본문에서 문구를 확인하지 못했습니다 (probe=" + probe + ")");
      return "clipboard";
    }
  }
  throw new StageError(
    "body-paste",
    "본문 붙여넣기 실패 (" + label + "): 에디터가 붙여넣기를 받지 않았습니다. 화면 잠금/클립보드/에디터 변경 여부를 확인해 주세요.",
    EXIT.SAFE_STOP
  );
}

// ------------------------------------------------------------------ 제목 입력 / 기존 제목·본문 비우기

async function titleText(frame) {
  try {
    return await frame.evaluate(() => {
      const sels = [".se-documentTitle .se-text-paragraph", ".se-documentTitle", "[data-a11y-title='제목']"];
      for (const s of sels) {
        const el = document.querySelector(s);
        if (el) {
          const t = String(el.innerText || "").trim();
          if (t) return t;
        }
      }
      return "";
    });
  } catch (e) {
    return "";
  }
}

async function fillTitle(page, frame, title) {
  const t = await firstVisible(frame, S.title, T(30000));
  if (!t) throw new StageError("title", "제목 입력 영역을 찾지 못했습니다 ([data-a11y-title='제목'] / .se-documentTitle).", EXIT.SAFE_STOP);
  await clickLoc(t.loc);
  await sleep(300);
  await page.keyboard.type(title, { delay: 15 });
  await sleep(600);
  const probe = flat(title).slice(0, 12);
  let ok = (await frameHasFlat(frame, probe)) || flat(await titleText(frame)).indexOf(probe) >= 0;
  for (let i = 0; i < 8 && !ok; i++) {
    await sleep(400);
    ok = (await frameHasFlat(frame, probe)) || flat(await titleText(frame)).indexOf(probe) >= 0;
  }
  if (!ok) {
    event("WARN", "제목 입력이 확인되지 않아 insertText 로 재시도합니다.");
    await clickLoc(t.loc);
    await page.keyboard.press("Control+A").catch(() => {});
    await page.keyboard.press("Backspace").catch(() => {});
    await page.keyboard.insertText(title).catch(() => {});
    await sleep(600);
    ok = (await frameHasFlat(frame, probe)) || flat(await titleText(frame)).indexOf(probe) >= 0;
  }
  if (!ok) throw new StageError("title", "제목을 입력했지만 에디터에서 확인되지 않았습니다.", EXIT.SAFE_STOP);
  const got = flat(await titleText(frame));
  if (got.indexOf(probe) < 0) throw new StageError("title", "제목 영역 텍스트가 원고와 다릅니다: " + (await titleText(frame)).slice(0, 60), EXIT.SAFE_STOP);
  event("TITLE", "filled len=" + title.length);
}

async function isTitleEmpty(frame) {
  const t = normTitle(await titleText(frame));
  return !t || t === "제목";
}

async function selectTitleDomRange(frame) {
  try {
    return await frame.evaluate(() => {
      const el =
        document.querySelector(".se-documentTitle .se-text-paragraph") ||
        document.querySelector(".se-documentTitle") ||
        document.querySelector("[data-a11y-title='제목']");
      if (!el) return false;
      const ed = (el.closest && el.closest("[contenteditable='true']")) || (el.isContentEditable ? el : null);
      try {
        if (ed && ed.focus) ed.focus({ preventScroll: true });
      } catch (e) {}
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    });
  } catch (e) {
    return false;
  }
}

async function clearTitle(page, frame) {
  const t = await firstVisible(frame, S.title, T(10000));
  if (!t) throw new StageError("clear-title", "기존 제목 영역을 찾지 못했습니다.", EXIT.SAFE_STOP);
  await clickLoc(t.loc);
  await sleep(250);
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.keyboard.press("Control+A").catch(() => {});
    await sleep(150);
    await page.keyboard.press("Backspace").catch(() => {});
    await sleep(350);
    if (await isTitleEmpty(frame)) {
      event("CLEAR", "title cleared (attempt=" + (attempt + 1) + ")");
      return;
    }
    if (await selectTitleDomRange(frame)) {
      await page.keyboard.press("Backspace").catch(() => {});
      await sleep(300);
      if (await isTitleEmpty(frame)) {
        event("CLEAR", "title cleared via DOM range (attempt=" + (attempt + 1) + ")");
        return;
      }
    }
  }
  throw new StageError("clear-title", "기존 제목을 지우지 못했습니다. 수정을 중단합니다.", EXIT.SAFE_STOP);
}

async function bodyClearInfo(frame, oldProbes, allowedSlug, allowedKeysCsv) {
  try {
    return await frame.evaluate(
      (arg) => {
        const probes = arg[0] || [];
        const allowedSlug = String(arg[1] || "").toLowerCase();
        const f = (s) => String(s || "").replace(/\s+/g, "");
        const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
        const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
        const bodyFlat = f(comps.map((c) => c.innerText || "").join(" "));
        const ogSel = ".se-oglink, [class*='se-oglink']";
        let ogCount = 0;
        let oldOgCount = 0;
        const allowedKeys = String(arg[2] || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
        for (const c of comps) {
          const isOg = c.matches(ogSel) || !!c.querySelector(ogSel) || (!c.classList.contains("se-text") && !!c.querySelector("a[href*='naver.me']"));
          if (!isOg) continue;
          ogCount += 1;
          const hrefs = Array.from(c.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || "")).join(" ");
          const dataAttrs = Array.from(c.querySelectorAll("[data-linkdata],[data-url],[href]")).concat([c]).map((el) => String((el.getAttribute && (el.getAttribute("data-linkdata") || el.getAttribute("data-url") || "")) || "")).join(" ");
          const blob = (hrefs + " " + dataAttrs + " " + String(c.innerText || "")).toLowerCase();
          const blobFlat = f(blob);
          const hasOldProbe = probes.some((p) => p && blobFlat.indexOf(f(p)) >= 0);
          if (allowedSlug && blob.indexOf(allowedSlug) >= 0 && !hasOldProbe) continue;
          if (!hasOldProbe && allowedKeys.length > 0 && allowedKeys.some((k) => blobFlat.indexOf(f(k)) >= 0)) continue;
          oldOgCount += 1;
        }
        const hits = probes.filter((p) => p && bodyFlat.indexOf(f(p)) >= 0);
        return { count: comps.length, bodyLen: bodyFlat.length, ogCount: ogCount, oldOgCount: oldOgCount, oldHits: hits.slice(0, 5), hasOld: hits.length > 0 || oldOgCount > 0, sample: bodyFlat.slice(0, 80) };
      },
      [oldProbes || [], allowedSlug || "", allowedKeysCsv || ""]
    );
  } catch (e) {
    return { count: -1, bodyLen: -1, ogCount: -1, oldOgCount: -1, oldHits: [], hasOld: true, sample: "", error: shortErr(e) };
  }
}

async function selectAllBodyDom(frame) {
  try {
    return await frame.evaluate(() => {
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      if (!comps.length) return false;
      const first = comps[0];
      const last = comps[comps.length - 1];
      const ed = first.querySelector("[contenteditable='true']") || first.closest("[contenteditable='true']") || document.body;
      try {
        if (ed && ed.focus) ed.focus({ preventScroll: true });
      } catch (e) {}
      const range = document.createRange();
      range.setStartBefore(first);
      range.setEndAfter(last);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    });
  } catch (e) {
    return false;
  }
}

async function clearOneOldBodyPiece(page, frame, oldProbes) {
  // 마지막 남은 옛 본문 한 조각(문단 또는 OG 카드)을 키보드로 지운다.
  try {
    const hit = await frame.evaluate(
      (probes) => {
        const f = (s) => String(s || "").replace(/\s+/g, "");
        const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c) && vis(c));
        const ogSel = ".se-oglink, [class*='se-oglink']";
        document.querySelectorAll("[data-scq-oldbody]").forEach((e) => e.removeAttribute("data-scq-oldbody"));
        let target = null;
        for (let i = comps.length - 1; i >= 0; i--) {
          const c = comps[i];
          const t = f(c.innerText || "");
          const isOg = c.matches(ogSel) || !!c.querySelector(ogSel) || (!c.classList.contains("se-text") && !!c.querySelector("a[href*='naver.me']"));
          if (isOg || (probes || []).some((p) => p && t.indexOf(f(p)) >= 0)) {
            target = c;
            break;
          }
        }
        if (!target) return null;
        target.setAttribute("data-scq-oldbody", "1");
        const isOg = target.matches(ogSel) || !!target.querySelector(ogSel) || (!target.classList.contains("se-text") && !!target.querySelector("a[href*='naver.me']"));
        return { isOg: isOg };
      },
      oldProbes || []
    );
    if (!hit) return false;
    if (hit.isOg) {
      const selected = await frame.evaluate(() => {
        const c = document.querySelector("[data-scq-oldbody='1']");
        if (!c) return false;
        const ed = document.querySelector("[contenteditable='true']");
        try {
          if (ed && ed.focus) ed.focus({ preventScroll: true });
        } catch (e) {}
        const r = document.createRange();
        r.selectNode(c);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
        return true;
      });
      if (selected) {
        await page.keyboard.press("Backspace").catch(() => {});
        await sleep(300);
        await page.keyboard.press("Delete").catch(() => {});
        await sleep(300);
        try {
          await frame.evaluate(() => {
            try {
              return document.execCommand("delete");
            } catch (e) {
              return false;
            }
          });
        } catch (e) {}
        await sleep(300);
      }
      return true;
    }
    const p = frame.locator("[data-scq-oldbody='1'] .se-text-paragraph").first();
    await clickLoc(p, T(3000));
    await sleep(200);
    await page.keyboard.press("Control+A").catch(() => {});
    await sleep(120);
    await page.keyboard.press("Backspace").catch(() => {});
    await sleep(350);
    return true;
  } catch (e) {
    return false;
  }
}

async function clearBody(page, frame, oldProbes) {
  let info = await bodyClearInfo(frame, oldProbes);
  if (!info.hasOld) {
    event("CLEAR", "body already clear (components=" + info.count + ")");
    return info;
  }
  const first = await firstBodyInfo(frame);
  if (!first) throw new StageError("clear-body", "기존 본문 영역을 찾지 못했습니다.", EXIT.SAFE_STOP);

  // 1) 실측 성공 흐름: 본문 클릭 → Control+A → Backspace
  await clickLoc(first.loc);
  await sleep(250);
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.keyboard.press("Control+A").catch(() => {});
    if (attempt > 0) {
      await sleep(120);
      await page.keyboard.press("Control+A").catch(() => {});
    }
    await sleep(180);
    await page.keyboard.press("Backspace").catch(() => {});
    await sleep(550);
    info = await bodyClearInfo(frame, oldProbes);
    event("CLEAR", "body attempt=" + (attempt + 1) + " count=" + info.count + " len=" + info.bodyLen + " og=" + info.ogCount + " old=" + info.oldHits.length);
    if (!info.hasOld) break;
  }

  // 2) DOM Range 로 본문 전체 선택 후 Backspace/Delete
  for (let attempt = 0; attempt < 2 && info.hasOld; attempt++) {
    const selected = await selectAllBodyDom(frame);
    if (selected) {
      await page.keyboard.press("Backspace").catch(() => {});
      await sleep(400);
      await page.keyboard.press("Delete").catch(() => {});
      await sleep(400);
      try {
        await frame.evaluate(() => {
          try {
            return document.execCommand("delete");
          } catch (e) {
            return false;
          }
        });
      } catch (e) {}
      await sleep(300);
    }
    info = await bodyClearInfo(frame, oldProbes);
    event("CLEAR", "body range attempt=" + (attempt + 1) + " count=" + info.count + " len=" + info.bodyLen + " og=" + info.ogCount + " old=" + info.oldHits.length);
  }

  // 3) 남은 조각을 하나씩 클릭해서 지운다 (최대 40회)
  for (let i = 0; i < 40 && info.hasOld; i++) {
    const did = await clearOneOldBodyPiece(page, frame, oldProbes);
    if (!did) break;
    info = await bodyClearInfo(frame, oldProbes);
  }
  if (info.hasOld) {
    await shot(page, "replace_dup_sc2_clear_failed");
    throw new StageError(
      "clear-body",
      "기존 본문을 완전히 지우지 못했습니다 (count=" + info.count + ", og=" + info.ogCount + ", 남은 옛 문구=" + (info.oldHits || []).join(",") + "). 수정을 중단합니다.",
      EXIT.SAFE_STOP
    );
  }
  event("CLEAR", "body cleared (components=" + info.count + ")");
  return info;
}

async function ensureEmptyBodyReady(page, frame) {
  let fb = await firstBodyInfo(frame);
  if (fb) return fb;
  // 모두 지워져 컴포넌트가 없으면 본문 영역을 클릭해 빈 문단을 만든다.
  const area = await firstVisible(frame, [".se-main-container", ".se-content", ".se-placeholder.__se_placeholder", ".se-component.se-text"], T(1500));
  if (area) {
    await clickLoc(area.loc, T(3000));
    await sleep(250);
    await page.keyboard.press("Enter").catch(() => {});
    await sleep(450);
  }
  fb = await firstBodyInfo(frame);
  if (!fb) throw new StageError("clear-body", "본문을 비운 뒤 새 문단 입력 영역을 찾지 못했습니다.", EXIT.SAFE_STOP);
  return fb;
}

// ------------------------------------------------------------------ OG 카드 (naver.me 한 줄 + Enter)

async function ogCardsState(frame) {
  try {
    return await frame.evaluate(() => {
      const ogSel = ".se-oglink, [class*='se-oglink']";
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const cards = [];
      for (let i = 0; i < comps.length; i++) {
        const c = comps[i];
        const isOg = c.matches(ogSel) || !!c.querySelector(ogSel);
        const isLinkCard = !c.classList.contains("se-text") && !!c.querySelector("a[href*='naver.me']");
        if (!isOg && !isLinkCard) continue;
        const hrefs = Array.from(c.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || ""));
        const text = String(c.innerText || "").replace(/\s+/g, " ").trim();
        cards.push({
          compIndex: i,
          via: isOg ? "se-oglink" : "link-card",
          hrefs: hrefs.slice(0, 5),
          text: text.slice(0, 160),
          hasNaver: hrefs.some((h) => /naver\.me/i.test(h)) || /naver\.me/i.test(text),
        });
      }
      return cards;
    });
  } catch (e) {
    return [];
  }
}

function urlSlug(u) {
  if (!u) return "";
  const m = String(u).match(/naver\.me\/([A-Za-z0-9]+)/i);
  if (m) return m[1];
  try {
    return new URL(u).pathname.replace(/\//g, "");
  } catch (e) {
    return "";
  }
}

async function waitForNewOgCard(frame, prevCount, expectedUrl, timeoutMs) {
  const slug = urlSlug(expectedUrl).toLowerCase();
  const deadline = Date.now() + timeoutMs;
  let cards = await ogCardsState(frame);
  for (;;) {
    if (cards.length > prevCount) {
      const c = cards[cards.length - 1];
      const blob = (c.hrefs.join(" ") + " " + c.text).toLowerCase();
      const slugOk = !slug || blob.indexOf(slug) >= 0 || c.hrefs.length === 0;
      if (c.hasNaver) return { found: true, slugOk: slugOk, card: c, count: cards.length };
    }
    if (Date.now() >= deadline) return { found: false, card: cards.length ? cards[cards.length - 1] : null, count: cards.length };
    await sleep(250);
    cards = await ogCardsState(frame);
  }
}

async function caretInfo(frame) {
  try {
    return await frame.evaluate(() => {
      const sel = window.getSelection();
      let node = sel && sel.rangeCount > 0 ? sel.anchorNode : null;
      if (!node) node = document.activeElement;
      let el = node && node.nodeType === 1 ? node : node && node.parentElement ? node.parentElement : null;
      const comp = el && el.closest ? el.closest(".se-component") : null;
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const ogSel = ".se-oglink, [class*='se-oglink']";
      let ogIdx = -1;
      for (let i = comps.length - 1; i >= 0; i--) {
        const c = comps[i];
        if (c.matches(ogSel) || c.querySelector(ogSel) || (!c.classList.contains("se-text") && c.querySelector("a[href*='naver.me']"))) {
          ogIdx = i;
          break;
        }
      }
      return {
        compIdx: comp ? comps.indexOf(comp) : -1,
        ogIdx: ogIdx,
        compCount: comps.length,
        inTitle: !!(el && el.closest && el.closest(".se-documentTitle")),
        compText: comp ? String(comp.innerText || "").replace(/\s+/g, " ").slice(0, 40) : "",
      };
    });
  } catch (e) {
    return { compIdx: -1, ogIdx: -1, compCount: 0, inTitle: false, compText: "" };
  }
}

async function moveCaretBelowCard(page, frame) {
  const tagTrailing = async () =>
    await frame.evaluate(() => {
      document.querySelectorAll("[data-scq-below='1']").forEach((e) => e.removeAttribute("data-scq-below"));
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const ogSel = ".se-oglink, [class*='se-oglink']";
      let ogIdx = -1;
      for (let i = comps.length - 1; i >= 0; i--) {
        const c = comps[i];
        if (c.matches(ogSel) || c.querySelector(ogSel) || (!c.classList.contains("se-text") && c.querySelector("a[href*='naver.me']"))) {
          ogIdx = i;
          break;
        }
      }
      if (ogIdx < 0) return null;
      for (let i = comps.length - 1; i > ogIdx; i--) {
        const c = comps[i];
        if (!c.classList.contains("se-text") && !c.querySelector(".se-text-paragraph")) continue;
        const target = c.querySelector(".se-text-paragraph") || c;
        target.setAttribute("data-scq-below", "1");
        return { idx: i, text: String(c.innerText || "").trim().slice(0, 30) };
      }
      return null;
    });

  const belowOk = async () => {
    const ci = await caretInfo(frame);
    return ci.ogIdx >= 0 && ci.compIdx > ci.ogIdx && !ci.inTitle;
  };

  const clickTrailingIfAny = async () => {
    const hit = await tagTrailing();
    if (hit) {
      try {
        await frame.locator("[data-scq-below='1']").first().click({ timeout: T(3000) });
        await sleep(300);
      } catch (e) {}
    }
    return hit;
  };
  const press = async (key) => {
    await page.keyboard.press(key).catch(() => {});
    await sleep(220);
  };

  let hit = await tagTrailing();
  if (hit) {
    try {
      await frame.locator("[data-scq-below='1']").first().click({ timeout: T(4000) });
      await sleep(350);
    } catch (e) {}
    if (await belowOk()) return "click-trailing";
  }

  for (let round = 0; round < 3; round++) {
    await press("ArrowDown");
    if (await belowOk()) return "keyboard:ArrowDown(r" + round + ")";
    await press("End");
    if (await belowOk()) return "keyboard:ArrowDown+End(r" + round + ")";
    const before = await caretInfo(frame);
    if (before.inTitle) break;
    await press("Enter");
    await sleep(300);
    await clickTrailingIfAny();
    if (await belowOk()) return "keyboard:ArrowDown+End+Enter(r" + round + ")";
  }
  return "failed";
}

// ------------------------------------------------------------------ 수정 전 안전 점검

async function verifyEditorContent(frame, cfg) {
  try {
    return await frame.evaluate((c) => {
      const f = (s) => String(s || "").replace(/\s+/g, "");
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const ogSel = ".se-oglink, [class*='se-oglink']";
      const ogIdxs = [];
      for (let i = 0; i < comps.length; i++) {
        const x = comps[i];
        const isOg = x.matches(ogSel) || !!x.querySelector(ogSel);
        const isLinkCard = !x.classList.contains("se-text") && !!x.querySelector("a[href*='naver.me']");
        if (isOg || isLinkCard) ogIdxs.push(i);
      }
      const cardInfo = ogIdxs.map((i) => {
        const x = comps[i];
        const hrefs = Array.from(x.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || ""));
        const text = String(x.innerText || "").replace(/\s+/g, " ").slice(0, 160);
        return { hrefs: hrefs.slice(0, 5), text: text };
      });
      const firstOg = ogIdxs.length ? ogIdxs[0] : -1;
      const lastOg = ogIdxs.length ? ogIdxs[ogIdxs.length - 1] : -1;
      const segText = (arr) => f(arr.map((x) => x.innerText || "").join(" "));
      const beforeText = segText(comps.slice(0, firstOg >= 0 ? firstOg : comps.length));
      const afterText = lastOg >= 0 ? segText(comps.slice(lastOg + 1)) : "";
      const allText = segText(comps);
      const titleEl = document.querySelector(".se-documentTitle, [data-a11y-title='제목']");
      const titleText = titleEl ? String(titleEl.innerText || "").trim() : "";
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return (
          r.width > 1 &&
          r.height > 1 &&
          cs.display !== "none" &&
          cs.visibility !== "hidden" &&
          cs.opacity !== "0" &&
          r.bottom > 0 &&
          r.top < (window.innerHeight || 0) &&
          r.right > 0 &&
          r.left < (window.innerWidth || 0)
        );
      };
      const flayers = Array.from(document.querySelectorAll(".se-flayer"));
      const blockers = [];
      const isPanelLike = (el) => {
        const cls = String(el.className || "");
        return /layer_publish|publish_layer|se-publish/.test(cls) || !!el.querySelector("[class*='layer_publish'], #open_public, #tag-input");
      };
      for (const el of flayers) {
        if (!vis(el)) continue;
        if (!isPanelLike(el)) {
          blockers.push({ kind: "flayer", cls: String(el.className || "").slice(0, 100), text: String(el.innerText || "").replace(/\s+/g, " ").slice(0, 70) });
        }
      }
      const modalSel = ".se-popup, .se-popup-container, [role='dialog']";
      let modals = [];
      try {
        modals = Array.from(document.querySelectorAll(modalSel));
      } catch (e) {}
      const seenModal = new Set(blockers.map((b) => b.text + "|" + b.cls));
      for (const el of modals) {
        if (!vis(el) || isPanelLike(el)) continue;
        const btn = Array.from(el.querySelectorAll("button, [role='button']")).find(vis);
        if (!btn) continue;
        const key = String(el.innerText || "").replace(/\s+/g, " ").slice(0, 70) + "|" + String(el.className || "").slice(0, 100);
        if (seenModal.has(key)) continue;
        seenModal.add(key);
        blockers.push({ kind: "popup", cls: String(el.className || "").slice(0, 100), text: String(el.innerText || "").replace(/\s+/g, " ").slice(0, 70) });
      }
      let cardLinksOk = true;
      if (ogIdxs.length === c.cardCount) {
        for (let i = 0; i < ogIdxs.length; i++) {
          const blob = (cardInfo[i].hrefs.join(" ") + " " + cardInfo[i].text).toLowerCase();
          const hasNaver = /naver\.me/.test(blob);
          const slug = String((c.cardSlugs && c.cardSlugs[i]) || "").toLowerCase();
          const slugOk = !slug || blob.indexOf(slug) >= 0 || cardInfo[i].hrefs.length === 0;
          if (!hasNaver || !slugOk) cardLinksOk = false;
        }
      }
      return {
        componentCount: comps.length,
        cardCount: ogIdxs.length,
        cardInfo: cardInfo,
        cardLinksOk: cardLinksOk,
        beforeHead: beforeText.includes(c.beforeHead),
        beforeTail: beforeText.includes(c.beforeTail),
        afterHead: afterText.includes(c.afterHead),
        afterMid: afterText.includes(c.afterMid),
        afterTail: afterText.includes(c.afterTail) && afterText.includes(c.afterDate),
        allTextLen: allText.length,
        titleOk: f(titleText).includes(c.titleProbe),
        titleText: titleText.slice(0, 90),
        blockerCount: blockers.length,
        blockers: blockers,
        flayerCount: flayers.length,
      };
    }, cfg);
  } catch (e) {
    return { error: shortErr(e) };
  }
}

function contentProblems(v, probes) {
  const out = [];
  if (!v || v.error) return ["verify-failed(" + (v && v.error ? v.error : "null") + ")"];
  if (!v.titleOk) out.push("title(mismatch)");
  if (!v.beforeHead) out.push("BODY_BEFORE head missing");
  if (!v.beforeTail) out.push("BODY_BEFORE tail missing");
  if (v.cardCount !== probes.cardCount) out.push("OG card count " + v.cardCount + "/" + probes.cardCount);
  else if (!v.cardLinksOk) out.push("OG card naver.me link mismatch");
  if (!v.afterHead) out.push("BODY_AFTER head missing/before card");
  if (!v.afterMid) out.push("BODY_AFTER mid missing");
  if (!v.afterTail) out.push("BODY_AFTER tail/date missing");
  if (v.blockerCount > 0) out.push("blocking overlay open x" + v.blockerCount);
  return out;
}

async function clearBlockingOverlays(page, frame, cfg) {
  let v = await verifyEditorContent(frame, cfg);
  if (!v || v.error) return v;
  for (let i = 0; i < 3 && v.blockerCount > 0; i++) {
    event("OVERLAY", "차단 팝업 감지 -> Escape 로 닫기 시도 (" + JSON.stringify(v.blockers).slice(0, 160) + ")");
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(450);
    v = await verifyEditorContent(frame, cfg);
  }
  return v;
}

// ------------------------------------------------------------------ 발행/수정 패널

async function layerOpen(frame) {
  for (const sel of S.publishLayer) {
    try {
      const loc = frame.locator(sel);
      const n = await loc.count();
      for (let i = 0; i < Math.min(n, 10); i++) {
        if (await loc.nth(i).isVisible()) return true;
      }
    } catch (e) {}
  }
  return false;
}

async function clickByLabel(frame, src, flags, opts) {
  const o = opts || {};
  let found = null;
  try {
    found = await frame.evaluate(
      (arg) => {
        const rx = new RegExp(arg.src, arg.flags);
        const ex = arg.excludeSrc ? new RegExp(arg.excludeSrc, "i") : null;
        const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
        const nodes = Array.from(document.querySelectorAll("button, a, [role='button'], input[type='button'], input[type='submit'], label"));
        const hits = [];
        for (const el of nodes) {
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
          const lb = norm(el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || el.value || "");
          if (!lb || lb.length > arg.maxLen) continue;
          if (!rx.test(lb)) continue;
          if (ex && ex.test(lb)) continue;
          hits.push({ el: el, lb: lb, top: r.top });
        }
        if (!hits.length) return null;
        if (arg.preferBottom) hits.sort((a, b) => b.top - a.top);
        document.querySelectorAll("[data-sc1-click]").forEach((x) => x.removeAttribute("data-sc1-click"));
        hits[0].el.setAttribute("data-sc1-click", "1");
        return { label: hits[0].lb, count: hits.length };
      },
      { src: src, flags: flags || "i", maxLen: o.maxLen || 30, excludeSrc: o.excludeSrc || "", preferBottom: !!o.preferBottom }
    );
  } catch (e) {
    return null;
  }
  if (!found) return null;
  const loc = frame.locator("[data-sc1-click='1']").first();
  const ok = await clickLoc(loc, T(4000));
  return ok ? found : null;
}

async function openPublishPanel(page, frame) {
  if (await layerOpen(frame)) return true;
  let opener = await firstVisible(frame, S.publishOpen, T(8000));
  if (!opener) {
    for (const scope of [frame, page.mainFrame()]) {
      try {
        const tagged = await scope.evaluate(() => {
          document.querySelectorAll("[data-scq-pubopen]").forEach((e) => e.removeAttribute("data-scq-pubopen"));
          const btns = Array.from(document.querySelectorAll("button, [role='button']"));
          const hits = [];
          for (const b of btns) {
            const r = b.getBoundingClientRect();
            const cs = getComputedStyle(b);
            if (r.width < 10 || r.height < 10 || cs.display === "none" || cs.visibility === "hidden") continue;
            const t = String(b.innerText || "").replace(/\s+/g, " ").trim();
            if (/^(발행|발행하기|수정|수정하기|수정\s*완료)$/.test(t) && !b.disabled) hits.push({ b, top: r.top });
          }
          if (!hits.length) return false;
          hits.sort((a, b) => a.top - b.top);
          hits[0].b.setAttribute("data-scq-pubopen", "1");
          return true;
        });
        if (tagged) {
          const loc = scope.locator("[data-scq-pubopen='1']").first();
          await clickLoc(loc, T(6000));
          await sleep(1200);
          if (await layerOpen(frame)) return true;
        }
      } catch (e) {}
    }
    opener = await firstVisible(frame, S.publishOpen, 0);
  }
  if (opener && !(await layerOpen(frame))) {
    await clickLoc(opener.loc, T(6000));
    await sleep(900);
    if (!(await layerOpen(frame))) {
      const c = await clickByLabel(frame, "^(발행|발행하기|수정|수정하기)$", "i", { maxLen: 10, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정" });
      if (c) {
        event("PANEL", "opened via label fallback: " + c.label);
        await sleep(900);
      }
    }
  }
  const deadline = Date.now() + T(15000);
  while (Date.now() < deadline) {
    if (await layerOpen(frame)) {
      await sleep(600);
      return true;
    }
    const cat = await firstVisible(frame, S.categoryOpen, 0);
    if (cat) {
      await sleep(300);
      return true;
    }
    await sleep(250);
  }
  throw new StageError("publish-panel", "발행/수정 설정 패널(layer_publish)이 열리지 않았습니다.", EXIT.SAFE_STOP);
}

async function closePublishPanel(page, frame) {
  for (let i = 0; i < 4; i++) {
    if (!(await layerOpen(frame))) return true;
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(500);
  }
  return !(await layerOpen(frame));
}

async function selectCategory(page, frame, category) {
  if (!category) return "skipped";
  const norm = (s) => String(s || "").replace(/하위\s*카테고리/g, "").replace(/\s+/g, " ").trim();
  const canon = (s) => norm(s).replace(/[·ㆍ\/\s]/g, "").toLowerCase();
  try {
    const btn = await firstVisible(frame, S.categoryOpen, T(5000));
    if (!btn) {
      event("WARN", "카테고리 버튼을 찾지 못했습니다.");
      return "no-button";
    }
    const expanded = await btn.loc.getAttribute("aria-expanded").catch(() => null);
    if (expanded !== "true") {
      await clickLoc(btn.loc);
      await sleep(900);
    }
    const loc = await locateAllFirst(frame, S.categoryItems);
    if (!loc) {
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(300);
      event("WARN", "카테고리 목록 항목을 찾지 못했습니다.");
      return "no-items";
    }
    const n = Math.min(await loc.count(), 80);
    const names = [];
    for (let i = 0; i < n; i++) {
      const t = await loc.nth(i).innerText().catch(() => "");
      names.push(norm(t));
    }
    let idx = names.findIndex((x) => x === norm(category));
    if (idx < 0) {
      const c = canon(category);
      const hits = [];
      names.forEach((x, i) => {
        if (canon(x) === c) hits.push(i);
      });
      if (hits.length === 1) idx = hits[0];
    }
    if (idx < 0) {
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(300);
      event("WARN", "CATEGORY_NOT_FOUND target=" + category + " have=" + names.join(" | "));
      return "not-found";
    }
    try {
      await loc.nth(idx).click({ timeout: T(4000) });
    } catch (e) {
      await loc.nth(idx).evaluate((el) => el.click()).catch(() => {});
    }
    await sleep(800);
    event("CATEGORY", "selected " + names[idx]);
    return names[idx];
  } catch (e) {
    event("WARN", "카테고리 선택 중 오류: " + shortErr(e));
    try {
      await page.keyboard.press("Escape");
    } catch (e2) {}
    return "error";
  }
}

async function readSelectedCategory(frame) {
  try {
    return await frame.evaluate((sels) => {
      const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
      for (const sel of sels) {
        const els = Array.from(document.querySelectorAll(sel));
        for (const el of els) {
          const r = el.getBoundingClientRect();
          if (r.width > 2 && r.height > 2) {
            const t = norm(el.innerText || el.getAttribute("title") || "");
            if (t) return t;
          }
        }
      }
      return "";
    }, S.categoryOpen);
  } catch (e) {
    return "";
  }
}

async function ensurePublicVisibility(frame) {
  try {
    const first = await frame.evaluate(() => {
      const el = document.querySelector("#open_public");
      if (!el) return { found: false };
      const isChecked = () => el.checked === true || el.getAttribute("aria-checked") === "true";
      if (!isChecked()) {
        const lbl = document.querySelector("label[for='open_public']");
        (lbl || el).click();
      }
      return { found: true, wasChecked: isChecked() };
    });
    if (!first.found) {
      // 수정 화면 DOM 차이 폴백: 보이는 '전체공개' 라벨/버튼 클릭
      const fallback = await frame.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll("label, button, [role='radio'], span"));
        for (const el of nodes) {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width < 2 || r.height < 2 || cs.display === "none" || cs.visibility === "hidden") continue;
          const t = String(el.innerText || "").replace(/\s+/g, " ").trim();
          if (t === "전체공개") {
            el.click();
            return true;
          }
        }
        return false;
      });
      event("WARN", "open_public 없음 — 전체공개 텍스트 클릭 폴백=" + fallback);
      if (fallback) return true;
      return false;
    }
    await sleep(400);
    let checked = await frame.evaluate(() => {
      const el = document.querySelector("#open_public");
      return !!(el && (el.checked === true || el.getAttribute("aria-checked") === "true"));
    });
    if (!checked) {
      await frame
        .evaluate(() => {
          const el = document.querySelector("input#open_public");
          if (el) el.click();
        })
        .catch(() => {});
      await sleep(400);
      checked = await frame.evaluate(() => {
        const el = document.querySelector("#open_public");
        return !!(el && (el.checked === true || el.getAttribute("aria-checked") === "true"));
      });
    }
    event("VISIBILITY", "open_public found=true checked=" + checked);
    return checked === true;
  } catch (e) {
    event("WARN", "공개 설정 확인 중 오류: " + shortErr(e));
    return false;
  }
}

// ------------------------------------------------------------------ 태그 (기존 태그 정리 + 새 태그 입력, DOM 개수는 경고만)

async function tagState(frame, tags) {
  try {
    return await frame.evaluate((list) => {
      const txt = String(document.body ? document.body.innerText || "" : "");
      const vis = list.filter((t) => txt.indexOf(t) >= 0);
      const itemSels = [".se-tag-item", ".se-tag", "[class*='tag_item']", "[class*='tag-item']", "span[class*='tag']", "button[class*='tag']"];
      let itemCount = 0;
      for (const s of itemSels) {
        try {
          const els = Array.from(document.querySelectorAll(s)).filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 2 && r.height > 2;
          });
          const seen = new Set();
          for (const el of els) {
            const t = String(el.innerText || "").replace(/^#/, "").split(/\s+/)[0].trim();
            if (list.indexOf(t) >= 0) seen.add(t);
          }
          itemCount = Math.max(itemCount, seen.size);
        } catch (e) {}
      }
      const inp = document.querySelector("input#tag-input");
      return { visible: vis, visibleCount: vis.length, itemCount: itemCount, inputValue: inp ? String(inp.value || "") : "" };
    }, tags);
  } catch (e) {
    return { visible: [], visibleCount: 0, itemCount: 0, inputValue: "", error: shortErr(e) };
  }
}

async function tagChipsSnapshot(frame) {
  try {
    return await frame.evaluate(() => {
      const norm = (s) => String(s || "").replace(/^#/, "").replace(/\s+/g, " ").trim();
      const sels = [".se-tag-item", ".se-tag", "[class*='tag_item']", "[class*='tag-item']", "span[class*='tag']"];
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      const out = [];
      const seen = new Set();
      for (const s of sels) {
        let els = [];
        try {
          els = Array.from(document.querySelectorAll(s));
        } catch (e) {
          continue;
        }
        for (const el of els) {
          if (!vis(el)) continue;
          const raw = String(el.innerText || "").replace(/\s+/g, " ").trim();
          const t = norm(raw);
          if (!t || t.length > 30 || /\n/.test(raw)) continue;
          if (t.indexOf("#") >= 0) continue;
          const key = t;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ text: t, cls: String(el.className || "").slice(0, 60) });
        }
      }
      return out;
    });
  } catch (e) {
    return [];
  }
}

async function clearOldTags(page, frame, oldTags, newTags) {
  const before = await tagChipsSnapshot(frame);
  let oldSt0 = await tagState(frame, oldTags || []);
  // 칩 셀렉터가 실제 수정 화면과 달라 0개로 보여도, 수정 화면에는 기존 태그가 남아 있으므로
  // 태그 입력칸 Backspace 삭제를 항상 시도한다(입력칸이 비어 있으면 Backspace 는 무해).
  if (!before.length && oldSt0.visibleCount === 0) {
    event("TAGCLEAR", "chips=0 (DOM 미감지) — 태그 입력칸 Backspace 정리를 먼저 시도합니다.");
  } else {
    event("TAGCLEAR", "before chips=" + before.length + " oldVisible=" + oldSt0.visibleCount + " [" + before.map((x) => x.text).join(",") + "]");
  }
  let remaining = before.slice();

  // 0) 태그 입력칸에서 Backspace 연타 (입력칸이 비었을 때 마지막 태그 삭제)
  try {
    const ti = await firstVisible(frame, S.tagInput, T(2500));
    if (ti) {
      await clickLoc(ti.loc, T(2500));
      await sleep(150);
      await page.keyboard.press("Control+A").catch(() => {});
      await page.keyboard.press("Backspace").catch(() => {});
      const maxPress = Math.max(12, (oldTags || []).length + 6);
      for (let i = 0; i < maxPress; i++) {
        const stNow = await tagState(frame, oldTags || []);
        const chipNow = await tagChipsSnapshot(frame);
        const oldVisible = stNow.visibleCount;
        const hadKnown = before.length > 0 || oldSt0.visibleCount > 0;
        if (hadKnown && oldVisible === 0 && chipNow.length === 0) break;
        if (!hadKnown && i >= (oldTags || []).length) break;
        const focused = await frame
          .evaluate(() => {
            const ae = document.activeElement;
            if (!ae) return false;
            const ph = String(ae.getAttribute && ae.getAttribute("placeholder") || "");
            return ae.id === "tag-input" || ph.indexOf("태그") >= 0;
          })
          .catch(() => false);
        if (!focused) {
          await clickLoc(ti.loc, T(1500));
          await sleep(100);
        }
        await page.keyboard.press("Backspace").catch(() => {});
        await sleep(110);
      }
      oldSt0 = await tagState(frame, oldTags || []);
      remaining = await tagChipsSnapshot(frame);
      event("TAGCLEAR", "after Backspace loop chips=" + remaining.length + " oldVisible=" + oldSt0.visibleCount);
    }
  } catch (e) {}

  // 1) 태그 칩 안의 삭제 버튼 클릭
  for (let round = 0; round < 8 && (remaining.length || oldSt0.visibleCount > 0); round++) {
    let clicked = 0;
    try {
      clicked = await frame.evaluate(() => {
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 2 && r.height > 2 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        const norm = (s) => String(s || "").replace(/^#/, "").replace(/\s+/g, " ").trim();
        const sels = [".se-tag-item", ".se-tag", "[class*='tag_item']", "[class*='tag-item']", "span[class*='tag']"];
        const chips = [];
        for (const s of sels) {
          let els = [];
          try {
            els = Array.from(document.querySelectorAll(s));
          } catch (e) {
            continue;
          }
          for (const el of els) {
            if (!vis(el)) continue;
            const t = norm(el.innerText || "");
            if (t && t.length <= 30) chips.push(el);
          }
        }
        let count = 0;
        const seen = new Set();
        for (const chip of chips) {
          if (seen.has(chip)) continue;
          seen.add(chip);
          const btns = Array.from(chip.querySelectorAll("button, [role='button'], a, span, i, svg"));
          let del = null;
          for (const b of btns) {
            if (b === chip) continue;
            const lb = String(b.getAttribute("aria-label") || b.getAttribute("title") || b.innerText || "").trim();
            const cls = String(b.className && b.className.baseVal != null ? b.className.baseVal : b.className || "");
            if (/^(삭제|x|×|close)$/i.test(lb) || /delete|remove|del|close|ico_del|btn_del|tag_del/i.test(cls)) {
              if (vis(b)) {
                del = b;
                break;
              }
            }
          }
          if (del) {
            del.click();
            count += 1;
          }
        }
        return count;
      });
    } catch (e) {
      clicked = 0;
    }
    await sleep(320);
    const now = await tagChipsSnapshot(frame);
    oldSt0 = await tagState(frame, oldTags || []);
    event("TAGCLEAR", "round=" + (round + 1) + " deleteBtnsClicked=" + clicked + " chips=" + now.length + " oldVisible=" + oldSt0.visibleCount);
    if (!now.length || now.length >= remaining.length) {
      remaining = now;
      if (!clicked) break;
    } else {
      remaining = now;
    }
  }

  // 2) '태그 삭제/전체 삭제' 버튼이 있으면 클릭
  if (remaining.length || oldSt0.visibleCount > 0) {
    try {
      const hit = await frame.evaluate(() => {
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 2 && r.height > 2 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        const btns = Array.from(document.querySelectorAll("button, a, [role='button']"));
        for (const b of btns) {
          if (!vis(b)) continue;
          const t = String(b.innerText || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
          if (/^(태그\s*전체\s*삭제|전체\s*삭제|태그\s*삭제|모두\s*삭제)$/i.test(t)) {
            b.click();
            return t;
          }
        }
        return null;
      });
      if (hit) {
        await sleep(350);
        remaining = await tagChipsSnapshot(frame);
        event("TAGCLEAR", "delete-all button clicked: " + hit + " chips=" + remaining.length);
      }
    } catch (e) {}
  }

  const keepSet = new Set((newTags || []).map((t) => String(t).replace(/^#/, "")));
  const leftover = remaining.filter((x) => !keepSet.has(x.text));
  const oldLeft = (oldTags || []).filter((t) => !keepSet.has(String(t).replace(/^#/, "")) && (oldSt0.visibleCount > 0 || leftover.length > 0));
  if (leftover.length || (oldSt0.visibleCount > 0 && oldLeft.length)) {
    event("WARN", "기존 태그 일부가 남아 있을 수 있습니다(수정은 계속 진행): " + (leftover.length ? leftover.map((x) => x.text).join(", ") : oldLeft.join(", ")));
  }
  return remaining;
}

async function setTags(page, frame, tags) {
  const ti = await firstVisible(frame, S.tagInput, T(5000));
  if (!ti) {
    event("WARN", "태그 입력칸(input#tag-input)을 찾지 못해 태그 없이 계속 진행합니다.");
    return { visible: [], visibleCount: 0, itemCount: 0, inputValue: "" };
  }
  try {
    await ti.loc.fill("");
  } catch (e) {}
  const entered = [];
  for (const raw of tags) {
    const t = String(raw).trim().replace(/^#/, "");
    if (!t) continue;
    let done = false;
    for (let attempt = 0; attempt < 2 && !done; attempt++) {
      try {
        await ti.loc.click({ timeout: T(3000) });
        await ti.loc.pressSequentially(t, { delay: 20 });
        await page.keyboard.press("Enter");
        await sleep(320);
        entered.push(t);
        done = true;
      } catch (e) {
        event("WARN", "태그 입력 재시도 (" + t + ", attempt=" + (attempt + 1) + "): " + shortErr(e));
        await sleep(250);
      }
    }
  }
  let st = await tagState(frame, tags);
  const missing = tags.filter((t) => st.visible.indexOf(t) < 0);
  if (missing.length) {
    event("WARN", "누락 태그 재입력: " + missing.join(", "));
    await sleep(300);
    for (const t of missing) {
      try {
        await ti.loc.click({ timeout: T(3000) });
        await ti.loc.pressSequentially(t, { delay: 20 });
        await page.keyboard.press("Enter");
        await sleep(320);
      } catch (e) {}
    }
    st = await tagState(frame, tags);
  }
  event("TAGS", "attempted=" + entered.length + "/" + tags.length + " visible=" + st.visibleCount + "/" + tags.length + " items=" + st.itemCount);
  if (st.visibleCount < tags.length) {
    event("WARN", "일부 태그 DOM 미확인(수정은 계속 진행): visible=" + st.visibleCount + "/" + tags.length + " missing=" + tags.filter((t) => st.visible.indexOf(t) < 0).join(", "));
  }
  return st;
}

// ------------------------------------------------------------------ 수정 완료 클릭 & 실제 공개 페이지 확인

function looksPublished(u) {
  if (typeof u !== "string" || !u) return false;
  if (u.indexOf(PUBLISHED_HOST) < 0) return false;
  if (u.indexOf("Redirect=Write") >= 0) return false;
  if (/[?&]logNo=\d+/.test(u)) return true;
  try {
    const hostEsc = PUBLISHED_HOST.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(hostEsc + "(?::\\d+)?/" + BLOG_ID + "/\\d{6,}").test(u);
  } catch (e) {
    return false;
  }
}

function extractLogNo(u) {
  if (!u) return null;
  let m = String(u).match(/[?&]logNo=(\d+)/);
  if (m) return m[1];
  try {
    m = String(u).match(new RegExp("/" + BLOG_ID + "/(\\d{6,})"));
    if (m) return m[1];
  } catch (e) {}
  m = String(u).match(/\/(\d{9,})(?:[/?#]|$)/);
  if (m) return m[1];
  return null;
}

function isEditFormUrl(u) {
  return /PostUpdateForm|PostWriteForm|Redirect=Write|nidlogin/i.test(String(u || ""));
}

async function clickUpdateAndWait(page, frame, title) {
  const btn = await firstVisible(frame, S.publishConfirm, T(10000));
  let label = "";
  if (btn) {
    label = btn.selector;
    await clickLoc(btn.loc, T(6000));
  } else {
    const c = await clickByLabel(frame, "^(발행|발행하기|수정|수정하기|수정\\s*완료)$", "i", {
      maxLen: 12,
      preferBottom: true,
      excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정",
    });
    if (!c) throw new StageError("update", "최종 발행/수정 버튼을 찾지 못했습니다.", EXIT.SAFE_STOP);
    label = c.label;
  }
  event("UPDATE", "final update button clicked: " + label);
  const startUrl = page.url();
  const deadline = Date.now() + T(120000);
  let confirmClicks = 0;
  let completionSeen = false;

  while (Date.now() < deadline) {
    await sleep(1000);
    const urls = [];
    try {
      urls.push(page.url());
    } catch (e) {}
    let frames = [];
    try {
      frames = page.frames();
      for (const f of frames) {
        try {
          urls.push(f.url());
        } catch (e) {}
      }
    } catch (e) {}
    const hit = urls.find((u) => looksPublished(u) && !isEditFormUrl(u) && u !== startUrl);
    if (hit) {
      event("UPDATE", "result url detected: " + hit);
      return { url: hit, logNo: extractLogNo(hit) || TARGET_LOG_NO, via: "url" };
    }
    const scan = [];
    scan.push(frame);
    try {
      scan.push(page.mainFrame());
    } catch (e) {}
    for (const f of frames) if (!scan.includes(f)) scan.push(f);

    for (const f of scan) {
      let txt = "";
      try {
        txt = await f.evaluate(() => (document.body ? document.body.innerText || "" : ""));
      } catch (e) {
        continue;
      }
      if (!txt) continue;
      if (confirmClicks < 4 && /(수정|변경|발행|등록|저장)\s*하시겠|정말\s*(수정|발행|저장)/.test(txt)) {
        let c = await clickByLabel(f, "^(확인|예|네|계속)$", "i", { maxLen: 8, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기" });
        if (!c) c = await clickByLabel(f, "^(수정|발행|완료|저장|수정\\s*발행|발행하기)$", "i", { maxLen: 12, preferBottom: true, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기" });
        if (c) {
          confirmClicks += 1;
          event("UPDATE", "confirm dialog button clicked: " + c.label);
          await sleep(1200);
          break;
        }
      }
      if (/(수정|변경|발행|등록)\s*이?\s*완료|(수정|변경|발행|등록)되었습니다|블로그\s*보기|글\s*보기/.test(txt)) {
        completionSeen = true;
        let hrefs = [];
        try {
          hrefs = await f.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map((a) => a.href));
        } catch (e) {}
        const h = (hrefs || []).find((u) => looksPublished(u) && !isEditFormUrl(u) && u !== startUrl);
        if (h) {
          event("UPDATE", "completion link detected: " + h);
          return { url: h, logNo: extractLogNo(h) || TARGET_LOG_NO, via: "completion-link" };
        }
        const doneBtn = await clickByLabel(f, "블로그\\s*보기|글\\s*보기|^확인$", "i", { maxLen: 16, excludeSrc: "예약|취소|삭제" });
        if (doneBtn) {
          event("UPDATE", "completion button clicked: " + doneBtn.label);
          await sleep(1500);
        }
        break;
      }
    }
    if (completionSeen) break;
  }
  return { url: TARGET_URL, logNo: TARGET_LOG_NO, via: "assumed-after-click" };
}

function decodeHtmlEntities(s) {
  return String(s == null ? "" : s)
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&rarr;/gi, "→")
    .replace(/&larr;/gi, "←")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      try {
        return String.fromCodePoint(parseInt(h, 16));
      } catch (e) {
        return m;
      }
    })
    .replace(/&#(\d+);/g, (m, n) => {
      try {
        return String.fromCodePoint(parseInt(n, 10));
      } catch (e) {
        return m;
      }
    })
    .replace(/&amp;/g, "&");
}

function liveVerifyUrl(logNo) {
  const tmpl = process.env.MYUNGLI_LIVE_VERIFY_URL || "";
  const t = Date.now();
  if (tmpl) {
    const base = tmpl.includes("{logNo}") ? tmpl.replace(/\{logNo\}/g, logNo) : tmpl.replace(/\/+$/, "") + "/" + logNo;
    return base + (base.includes("?") ? "&" : "?") + "t=" + t;
  }
  return "https://m.blog.naver.com/" + BLOG_ID + "/" + logNo + "?t=" + t;
}

async function fetchLivePostMeta(logNo) {
  const url = liveVerifyUrl(logNo);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) myungli-publisher/1.0", "Cache-Control": "no-cache" },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error("HTTP " + res.status);
  const html = await res.text();
  let og = "";
  try {
    const metas = html.match(/<meta\b[^>]*>/gi) || [];
    for (const tag of metas) {
      if (/property\s*=\s*["']og:title["']/i.test(tag) || /name\s*=\s*["']og:title["']/i.test(tag)) {
        const cm = tag.match(/content\s*=\s*["']([\s\S]*?)["']/i);
        if (cm) {
          og = decodeHtmlEntities(cm[1]).trim();
          break;
        }
      }
    }
  } catch (e) {}
  const tm = html.match(/<title>([\s\S]*?)<\/title>/i);
  let titleTag = tm ? decodeHtmlEntities(tm[1]).trim() : "";
  titleTag = titleTag.replace(/\s*:\s*네이버\s*블로그\s*$/i, "").trim();
  const dm = html.match(/addDate\s*=\s*["'](\d{10,})["']/i);
  const publishedAt = dm ? isoKst(Number(dm[1])) : null;
  return { url: url, title: og || titleTag, ogTitle: og, titleTag: titleTag, publishedAt: publishedAt, html: html };
}

async function tryVerifyLivePost(logNo, expectedTitle, bodyMarkers, attempts) {
  const want = normTitle(expectedTitle);
  const maxTry = attempts == null ? 10 : attempts;
  let last = null;
  for (let i = 0; i < maxTry; i++) {
    try {
      const meta = await fetchLivePostMeta(logNo);
      last = meta;
      const gotOg = normTitle(meta.ogTitle);
      const gotTag = normTitle(meta.titleTag);
      const match = (got) => !!got && !!want && (got === want || got.indexOf(want) >= 0 || want.indexOf(got) >= 0);
      const titleOk = match(gotOg) || match(gotTag);
      const markers = bodyMarkers || [];
      const bodyOk = markers.every((m) => meta.html.indexOf(m) >= 0);
      event("LIVE", logNo + " try=" + (i + 1) + " titleOk=" + titleOk + " bodyOk=" + bodyOk + " title=" + String(meta.title || "").slice(0, 80));
      if (titleOk && bodyOk) return { ok: true, meta: meta };
    } catch (e) {
      event("WARN", "live verify " + logNo + " 오류: " + shortErr(e));
    }
    if (i + 1 < maxTry) await sleep(T(1800));
  }
  return { ok: false, meta: last };
}

// ------------------------------------------------------------------ 파일 / 상태 갱신

function readJsonFile(file) {
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw);
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

function backupFile(file, stamp) {
  if (!fs.existsSync(file)) return null;
  const bak = file + ".bak_replace_dup_sc2_" + stamp;
  fs.copyFileSync(file, bak);
  return bak;
}

function parseKstMs(s) {
  const str = String(s == null ? "" : s).trim();
  if (!str) return NaN;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(str);
  return Date.parse(hasTz ? str : str + "+09:00");
}

function loadScStateFile() {
  if (!fs.existsSync(STATE_FILE)) return { blogId: BLOG_ID, lastPublishedAt: null, published: [] };
  let st;
  try {
    st = readJsonFile(STATE_FILE);
  } catch (e) {
    throw new StageError("state", "sc_state.json JSON 오류: " + STATE_FILE + " — " + shortErr(e), EXIT.ERROR);
  }
  if (!st || typeof st !== "object") throw new StageError("state", "sc_state.json 형식이 잘못되었습니다: " + STATE_FILE, EXIT.ERROR);
  if (!Array.isArray(st.published)) st.published = [];
  if (!st.blogId) st.blogId = BLOG_ID;
  return st;
}

function updateStateAndQueue(queue, q1, q2, nowMs) {
  const nowIso = isoKst(nowMs);
  const stamp = stampCompact(nowMs);

  // ---- sc_queue.json (로컬 PC): #1/#2 완료 고정 + 오늘 18:00 이 #3 레깅스가 되도록 남은 일정 1일씩 앞당김
  let queueResult = { updated: false, backup: null };
  try {
    const q = readJsonFile(QUEUE_FILE);
    if (!q || !Array.isArray(q.posts)) throw new Error("posts 배열 없음");
    const p1 = q.posts.find((p) => p && (p.id === q1.id || Number(p.no) === 1));
    const p2 = q.posts.find((p) => p && (p.id === q2.id || Number(p.no) === 2));
    if (!p1 || !p2) throw new Error("#1/#2 항목을 찾지 못했습니다");
    p1.status = "published";
    p1.url = KEEP_URL;
    p1.logNo = KEEP_LOG_NO;
    p1.publishedAt = KEEP_ORIG_PUBLISHED_AT;
    p2.status = "published";
    p2.url = TARGET_URL;
    p2.logNo = TARGET_LOG_NO;
    p2.publishedAt = TARGET_ORIG_PUBLISHED_AT;
    p2.editedAt = nowIso;
    for (const p of q.posts) {
      if (!p || Number(p.no) < 3) continue;
      if (p.status === "published") continue;
      const day = 22 + (Number(p.no) - 3); // #3 -> 12-22, #4 -> 12-23, #5 -> 12-24, #6 -> 12-25
      if (Number.isFinite(day) && day >= 1 && day <= 31) {
        p.publishAfter = "2026-12-" + String(day).padStart(2, "0") + "T18:00:00+09:00";
      }
    }
    const bak = backupFile(QUEUE_FILE, stamp);
    writeJsonAtomic(QUEUE_FILE, q);
    queueResult = { updated: true, backup: bak };
    event("QUEUE", "updated: #1→" + KEEP_LOG_NO + " / #2→" + TARGET_LOG_NO + " / #3 publishAfter=2026-12-22T18:00:00+09:00 (backup=" + (bak || "none") + ")");
  } catch (e) {
    event("WARN", "sc_queue.json 갱신 실패(계속 진행): " + shortErr(e));
  }

  // ---- sc_state.json: #1=매거진 글(224525806477), #2=수정한 첫 글(224525805169)
  const st = loadScStateFile();
  const oldPub = Array.isArray(st.published) ? st.published : [];
  const keep = oldPub.filter((r) => r && r.id !== q1.id && r.id !== q2.id);
  keep.push({
    id: q1.id,
    title: q1.title || "",
    url: KEEP_URL,
    logNo: KEEP_LOG_NO,
    publishedAt: KEEP_ORIG_PUBLISHED_AT,
    via: "publish_sc1_final",
  });
  keep.push({
    id: q2.id,
    title: q2.title || "",
    url: TARGET_URL,
    logNo: TARGET_LOG_NO,
    publishedAt: TARGET_ORIG_PUBLISHED_AT,
    editedAt: nowIso,
    via: "replace_dup_sc2",
  });
  let maxMs = 0;
  const add = (v) => {
    const t = parseKstMs(v);
    if (Number.isFinite(t) && t > maxMs && t <= nowMs + 60000) maxMs = t;
  };
  add(st.lastPublishedAt);
  for (const r of oldPub) if (r && r.id !== q2.id) add(r.publishedAt);
  for (const r of keep) add(r.publishedAt);
  st.blogId = BLOG_ID;
  st.published = keep;
  if (maxMs > 0) st.lastPublishedAt = isoKst(maxMs);
  if (st.pending && (st.pending.id === q1.id || st.pending.id === q2.id)) delete st.pending;
  st.updatedAt = nowIso;
  const bakS = backupFile(STATE_FILE, stamp);
  writeJsonAtomic(STATE_FILE, st);
  event("STATE", "updated: #1=" + KEEP_LOG_NO + " #2=" + TARGET_LOG_NO + " lastPublishedAt=" + st.lastPublishedAt + " (backup=" + (bakS || "none") + ")");
  return { stateBackup: bakS, queue: queueResult };
}

// ------------------------------------------------------------------ 브라우저 실행

function channelList() {
  if (Object.prototype.hasOwnProperty.call(process.env, "MYUNGLI_CHANNEL")) {
    const ch = process.env.MYUNGLI_CHANNEL || "";
    return ch ? [ch] : [null];
  }
  return ["chrome", "msedge", null];
}

async function launchBrowser(chromium) {
  try {
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
  } catch (e) {}
  const args = ["--disable-blink-features=AutomationControlled", "--no-first-run", "--no-default-browser-check", "--lang=ko-KR"];
  if (!HEADLESS) args.push("--start-maximized");
  if (!CHROMIUM_SANDBOX) args.push("--no-sandbox", "--disable-setuid-sandbox");
  const ignoreDefaultArgs = ["--enable-automation"];
  if (CHROMIUM_SANDBOX) ignoreDefaultArgs.push("--no-sandbox", "--disable-setuid-sandbox");
  const base = {
    headless: HEADLESS,
    viewport: HEADLESS ? { width: 1400, height: 900 } : null,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    chromiumSandbox: CHROMIUM_SANDBOX,
    args: args,
    ignoreDefaultArgs: ignoreDefaultArgs,
  };
  if (CHROMIUM_SANDBOX && base.args.some((a) => /^--(no-sandbox|disable-setuid-sandbox)$/.test(a))) {
    throw new StageError("browser", "SANDBOX_FLAG: --no-sandbox 계열 플래그가 인자에 포함되어 있습니다.", EXIT.BROWSER);
  }
  let lastErr = null;
  const tried = [];
  for (const ch of channelList()) {
    tried.push(ch || "bundled-chromium");
    try {
      const opts = Object.assign({}, base);
      if (ch) opts.channel = ch;
      const context = await chromium.launchPersistentContext(PROFILE_DIR, opts);
      context.setDefaultTimeout(T(15000));
      try {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      } catch (e) {}
      event("BROWSER", "launched channel=" + (ch || "bundled-chromium") + " sandbox=" + CHROMIUM_SANDBOX);
      return context;
    } catch (e) {
      lastErr = e;
      const msg = String(e && e.message ? e.message : e);
      if (/ProcessSingleton|SingletonLock|already in use|existing browser session|user data directory is already in use/i.test(msg)) {
        throw new StageError(
          "browser",
          "PROFILE_BUSY: " + PROFILE_DIR + " 프로필이 이미 다른 창에서 열려 있습니다. 열려 있는 myungli Chrome 창을 모두 닫고 다시 실행해 주세요.",
          EXIT.BROWSER
        );
      }
    }
  }
  throw new StageError(
    "browser",
    "브라우저를 실행하지 못했습니다 (시도: " + tried.join(", ") + "). Google Chrome 설치 후 다시 실행해 주세요. 원인: " + shortErr(lastErr),
    EXIT.BROWSER
  );
}

// ------------------------------------------------------------------ 수정 화면 열기 / 대상 확인

async function gotoPage(page, url) {
  event("NAV", "opening " + url);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(35000) }).catch((e) => {
    event("WARN", "goto 오류(계속 진행): " + shortErr(e));
  });
  await sleep(T(1200));
}

async function findAndClickEditButton(context, page) {
  const scopes = [];
  try {
    scopes.push(page.mainFrame());
    for (const f of page.frames()) if (!scopes.includes(f)) scopes.push(f);
  } catch (e) {}
  for (const scope of scopes) {
    const hit = await clickByLabel(scope, "^(수정|수정하기|글\\s*수정)$", "i", {
      maxLen: 12,
      excludeSrc: "삭제|복사|이동|비공개|댓글|신고|취소",
    });
    if (hit) {
      event("FALLBACK", "clicked 수정 button: " + hit.label);
      await sleep(2500);
      const pages = context.pages();
      return pages[pages.length - 1] || page;
    }
  }
  return null;
}

async function openEditScreen(context, page) {
  // 1) PostUpdateForm 직접 열기 (수정 화면은 최상위 문서에 에디터가 있는 경우가 많음)
  await gotoPage(page, EDIT_URL);
  let fr = null;
  try {
    fr = await waitForEditor(page, T(22000));
  } catch (e) {
    throw e; // 로그인/CAPTCHA 는 그대로 처리
  }
  if (fr) {
    event("EDIT_OPEN", "direct edit URL editor found: " + page.url());
    return { page: page, frame: fr, via: "PostUpdateForm" };
  }

  // 2) 폴백: 공개 글로 이동해 '수정' 버튼 클릭
  event("FALLBACK", "직접 수정 URL 에서 에디터를 못 찾음 → 공개 글로 이동해 수정 버튼 클릭 시도");
  await gotoPage(page, TARGET_URL);
  let p2 = await findAndClickEditButton(context, page);
  if (!p2) p2 = page;
  try {
    fr = await waitForEditor(p2, T(60000));
  } catch (e) {
    throw e;
  }
  if (fr) {
    event("EDIT_OPEN", "fallback 수정 button editor found: " + p2.url());
    return { page: p2, frame: fr, via: "post-view-edit-button" };
  }
  await shot(page, "replace_dup_sc2_edit_not_opened");
  throw new StageError(
    "edit-open",
    "수정 화면을 열지 못했습니다. PostUpdateForm URL 과 공개 글의 수정 버튼 모두에서 에디터가 확인되지 않았습니다.",
    EXIT.SAFE_STOP
  );
}

async function waitForEditContent(page, frame, oldProbe, newProbe, oldBodyProbe, newBodyProbe) {
  const deadline = Date.now() + T(35000);
  while (Date.now() < deadline) {
    let u = "";
    try {
      u = page.url();
    } catch (e) {}
    if (isLoginUrl(u)) {
      throw new StageError("login", "LOGIN_REQUIRED: 수정 화면이 네이버 로그인 페이지로 이동했습니다.", EXIT.LOGIN_REQUIRED);
    }
    if (await detectCaptcha(page)) {
      throw new StageError("captcha", "CAPTCHA_DETECTED: 보안문자가 감지되어 자동 수정을 중단했습니다.", EXIT.CAPTCHA);
    }
    let fr = frame;
    try {
      if (!(await frameLooksLikeEditor(fr))) fr = (await getEditorFrame(page)) || fr;
    } catch (e) {}
    try {
      const titleNorm = normTitle(await titleText(fr));
      const bodyNorm = normTitle(await frameText(fr));
      const bodyFlat = await frameFlat(fr);
      if (titleNorm.indexOf(newProbe) >= 0) return { state: "already", frame: fr };
      if (titleNorm.indexOf(oldProbe) >= 0 || bodyNorm.indexOf(oldProbe) >= 0 || bodyFlat.indexOf(oldBodyProbe) >= 0) {
        return { state: "old", frame: fr };
      }
    } catch (e) {}
    await sleep(500);
  }
  await shot(page, "replace_dup_sc2_unknown_editor");
  const sample = String(await titleText(frame)).slice(0, 80);
  throw new StageError(
    "edit-target",
    "수정 화면에서 기존 #1 글 제목 또는 이미 바뀐 #2 제목을 확인하지 못했습니다(제목=" + sample + "). 다른 글이나 빈 화면을 잘못 수정하지 않기 위해 중단합니다.",
    EXIT.SAFE_STOP
  );
}

// ------------------------------------------------------------------ 정적 자체 점검 (--selftest)

function loadQueueRequired() {
  try {
    const q = readJsonFile(QUEUE_FILE);
    if (!q || typeof q !== "object" || !Array.isArray(q.posts)) throw new Error("posts 배열 없음");
    return q;
  } catch (e) {
    throw new StageError("queue", "sc_queue.json 을 읽지 못했습니다: " + QUEUE_FILE + " — " + shortErr(e), EXIT.ERROR);
  }
}

function getPostByNo(queue, no) {
  return (queue.posts || []).find((p) => p && Number(p.no) === Number(no)) || null;
}

function runSelftest() {
  const problems = [];
  const ok = (cond, msg) => {
    if (!cond) problems.push(msg);
  };
  let queue;
  try {
    queue = loadQueueRequired();
  } catch (e) {
    console.log("[SELFTEST FAIL] " + shortErr(e));
    return EXIT.ERROR;
  }
  ok(queue.blogId === "myungli", "queue.blogId !== myungli");
  const q1 = getPostByNo(queue, 1);
  const q2 = getPostByNo(queue, 2);
  ok(!!q1 && q1.id === "sc6-01-food-waste", "#1 missing/incorrect");
  ok(!!q2 && q2.id === "sc6-02-coffee-machine", "#2 missing/incorrect");
  if (q2) {
    ok(q2.title === '"699,000원 → 504,000원" 크룹스 초슬림 커피머신, 폭 15cm면 매일 원두 커피 될까?', "#2 title mismatch");
    ok((q2.category || queue.category) === DEFAULT_CATEGORY, "#2 category !== " + DEFAULT_CATEGORY);
    ok(Array.isArray(q2.tags) && q2.tags.length === 10 && new Set(q2.tags).size === 10, "#2 tags must be 10 unique");
    ok((q2.tags || []).indexOf("SA4001K0") >= 0 && (q2.tags || []).indexOf("크룹스커피머신") >= 0, "#2 key tags missing");
    ok(Array.isArray(q2.ogUrls) && q2.ogUrls.length === 1 && q2.ogUrls[0] === "https://naver.me/5p0pqi6Q", "#2 ogUrls must be naver.me/5p0pqi6Q");
    const blocks = Array.isArray(q2.blocks) ? q2.blocks : [];
    ok(blocks.length >= 8, "#2 blocks too short");
    ok(blocks[0] && blocks[0].type === "notice" && String(blocks[0].text || "").trim() === DISCLOSURE_TEXT, "#2 first block must be official disclosure");
    ok(blocks.filter((b) => b && b.type === "notice").length === 1, "#2 notice count !== 1");
    ok(blocks.filter((b) => b && b.type === "card").length === 1, "#2 card count must be 1");
    const html = blocksToHtml(blocks, { post: q2, ogUrls: q2.ogUrls });
    ok(html.indexOf("background:#fff8e1") >= 0 && html.indexOf("border-left:4px solid #e6b450") >= 0, "#2 amber disclosure box missing");
    ok(html.indexOf("background:#eef3f9") >= 0 && html.indexOf("border-left:4px solid #1b365d") >= 0, "#2 navy quote header missing");
    ok(html.indexOf("<table") >= 0 && html.indexOf("border:1px solid #1b365d") >= 0, "#2 spec table missing");
    ok(html.indexOf("background:#f6f7f9") >= 0, "#2 source box missing");
    const plain = blocksToPlain(blocks, { ogUrls: q2.ogUrls });
    ok(plain.indexOf("→ https://naver.me/5p0pqi6Q") >= 0, "#2 link line missing");
    for (const t of ["내돈내산", "✔", "①", "결론적으로", "다양한", "100%", "\uAE00\uAC10"]) {
      ok(JSON.stringify(q2).indexOf(t) < 0, "#2 banned token: " + t);
    }
    ok(plain.indexOf("직접 사용한 후기는 아닙니다.") >= 0, "#2 direct-experience disclaimer missing");
    const last = blocks[blocks.length - 1];
    ok(last && last.type === "source" && String(last.text || "").indexOf("■ 이 글의 기준과 출처") === 0, "#2 last block must be source box");
  }

  let src = "";
  try {
    src = fs.readFileSync(fileURLToPath(import.meta.url), "utf8");
  } catch (e) {
    problems.push("cannot read self source: " + shortErr(e));
  }
  const lowerSrc = src.toLowerCase();
  const bannedFragments = [
    ["se-flayer-unified", "search-input"].join("-"),
    ["shopping", "connect"].join("-"),
    "\uAE00\uAC10",
    ["throw new StageError(\"", "tags\""].join(""),
    ["224525806477", "?blogId"].join(""),
  ];
  for (const b of bannedFragments) {
    if (lowerSrc.indexOf(b.toLowerCase()) >= 0) problems.push("banned token present in source: " + b);
  }
  const required = [
    "224525805169",
    "224525806477",
    "PostUpdateForm.naver",
    ".se-oglink",
    "naver.me",
    "open_public",
    "tag-input",
    "layer_publish",
    "chromiumSandbox",
    "se-flayer",
    "specRows",
    "sc_state.json",
    "sc_queue.json",
    "#fff8e1",
    "#eef3f9",
    "#1b365d",
    "#b45309",
    "5p0pqi6Q",
  ];
  for (const r of required) {
    if (lowerSrc.indexOf(r.toLowerCase()) < 0) problems.push("required token missing in source: " + r);
  }
  ok(src.indexOf("chromiumSandbox: CHROMIUM_SANDBOX") >= 0, "chromiumSandbox: CHROMIUM_SANDBOX missing");
  ok(src.indexOf("태그 DOM 미확인") >= 0 || src.indexOf("수정은 계속 진행") >= 0, "tag DOM count must be WARN-only");
  ok(src.indexOf("throw new StageError(\"clear-title\"") >= 0 && src.indexOf("throw new StageError(\"clear-body\"") >= 0, "clear validation throws missing");
  // 수정 URL 이 logNo=224525805169 를 향하는지(다른 글로 오작동 금지)
  ok(EDIT_URL.indexOf("logNo=" + TARGET_LOG_NO) >= 0 || EDIT_URL.indexOf(TARGET_LOG_NO) >= 0, "EDIT_URL does not target 224525805169");

  if (problems.length) {
    console.log("[SELFTEST FAIL] " + problems.join(" | "));
    return EXIT.ERROR;
  }
  console.log(
    "[SELFTEST OK] target logNo=" +
      TARGET_LOG_NO +
      " (#2 " +
      (q2 ? q2.model || q2.id : "?") +
      ") · keep logNo=" +
      KEEP_LOG_NO +
      " (#1) · template/disclosure/URL/banned-token checks passed (" +
      Buffer.byteLength(src, "utf8") +
      " bytes)"
  );
  return EXIT.OK;
}

// ------------------------------------------------------------------ 메인

function buildOldProbes(q1, q2) {
  const newBlob = flat(
    [q2.title].concat((q2.blocks || []).map((b) => (b && b.text) || "")).join(" ")
  );
  const out = [];
  const add = (s) => {
    const f = flat(s);
    if (f.length < 8) return;
    if (newBlob.indexOf(f.slice(0, 12)) >= 0) return;
    if (out.indexOf(f.slice(0, 12)) < 0) out.push(f.slice(0, 12));
    if (f.length > 24 && out.indexOf(f.slice(-12)) < 0 && newBlob.indexOf(f.slice(-12)) < 0) out.push(f.slice(-12));
  };
  for (const b of q1.blocks || []) {
    if (!b || b.type === "card" || b.type === "notice") continue;
    add(b.text || "");
  }
  return out;
}

function buildProbes(post, ogUrls) {
  const blocks = Array.isArray(post.blocks) ? post.blocks : [];
  const cardIdxs = [];
  blocks.forEach((b, i) => {
    if (b && b.type === "card") cardIdxs.push(i);
  });
  const before = cardIdxs.length ? blocks.slice(0, cardIdxs[0]) : blocks.slice();
  const after = cardIdxs.length ? blocks.slice(cardIdxs[cardIdxs.length - 1] + 1) : [];
  const txt = (b) => (b && b.type === "link" ? linkLineText(b, ogUrls || []) : String((b && b.text) || ""));
  const firstText = before.find((b) => b && b.type === "paragraph") || before.find((b) => b && b.type !== "notice") || before[0] || { text: "" };
  const lastBefore = before[before.length - 1] || { text: "" };
  const firstAfter = after[0] || { text: "" };
  const midAfter = after[Math.floor(Math.max(0, after.length - 1) / 2)] || { text: "" };
  const lastAfter = after[after.length - 1] || { text: "" };
  return {
    titleProbe: flat(post.title).slice(0, 12),
    beforeHead: flat(txt(firstText)).slice(0, 20),
    beforeTail: flat(txt(lastBefore)).slice(-12),
    afterHead: flat(txt(firstAfter)).slice(0, 14),
    afterMid: flat(txt(midAfter)).slice(0, 14),
    afterTail: flat(txt(lastAfter)).slice(0, 14),
    afterDate: "확인일2026-12-21",
    cardCount: cardIdxs.length,
    cardSlugs: (ogUrls || []).map((u) => urlSlug(u)),
  };
}

function resolveOgUrls(post) {
  const blocks = Array.isArray(post.blocks) ? post.blocks : [];
  const slots = blocks.filter((b) => b && b.type === "card").length;
  const urls = Array.isArray(post.ogUrls) ? post.ogUrls.slice() : post.ogUrls ? [post.ogUrls] : [];
  const out = [];
  for (let i = 0; i < slots; i++) {
    const u = String(urls[i] == null ? "" : urls[i]).trim();
    out.push(u && NAVER_ME_RE.test(u) ? u : null);
  }
  return out;
}

async function main() {
  ensureLogDir();
  event("START", "replace_dup_sc2 dry-run=" + DRY_RUN + " target=" + TARGET_LOG_NO + " keep=" + KEEP_LOG_NO + " profile=" + PROFILE_DIR + " queue=" + QUEUE_FILE);

  const queue = loadQueueRequired();
  const q1 = getPostByNo(queue, 1);
  const q2 = getPostByNo(queue, 2);
  if (!q1 || !q2 || q2.id !== "sc6-02-coffee-machine") {
    throw new StageError("queue", "sc_queue.json 에서 #1/#2 항목을 확인하지 못했습니다.", EXIT.ERROR);
  }
  const ogUrls = resolveOgUrls(q2);
  if (ogUrls.length !== 1 || !ogUrls[0]) {
    throw new StageError("og-url", "#2 naver.me 링크가 sc_queue.json 에 없습니다.", EXIT.SAFE_STOP);
  }
  const blocks = Array.isArray(q2.blocks) ? q2.blocks : [];
  const cardIdxs = [];
  blocks.forEach((b, i) => {
    if (b && b.type === "card") cardIdxs.push(i);
  });
  const blocksBefore = cardIdxs.length ? blocks.slice(0, cardIdxs[0]) : blocks.slice();
  const blocksAfter = cardIdxs.length ? blocks.slice(cardIdxs[cardIdxs.length - 1] + 1) : [];
  const ctx = { post: q2, ogUrls: ogUrls };
  const probes = buildProbes(q2, ogUrls);
  const oldTitleProbe = normTitle(q1.title).slice(0, 12);
  const newTitleProbe = normTitle(q2.title).slice(0, 12);
  const oldFirstPara = (q1.blocks || []).find((b) => b && b.type === "paragraph") || { text: "" };
  const oldBodyProbe = flat(oldFirstPara.text).slice(0, 12);
  const oldProbes = buildOldProbes(q1, q2);
  const newBodyMarker = [String(q2.model || "").split(/\s+/).pop() || "SA4001K0", "크룹스"].filter(Boolean);

  event(
    "SELECT",
    "targetLogNo=" +
      TARGET_LOG_NO +
      " no=" +
      q2.no +
      " id=" +
      q2.id +
      " title=" +
      String(q2.title).slice(0, 60) +
      " cards=" +
      ogUrls.length +
      " tags=" +
      (q2.tags || []).length +
      " oldProbes=" +
      oldProbes.length
  );

  let chromium;
  try {
    const pw = await import("playwright-core");
    chromium = pw.chromium;
  } catch (e) {
    throw new StageError("browser", "playwright-core 를 불러오지 못했습니다. C:\\myungli-publisher 에서 setup_myungli.ps1 을 다시 실행해 주세요. (" + shortErr(e) + ")", EXIT.BROWSER);
  }

  const context = await launchBrowser(chromium);
  let page = context.pages()[0] || (await context.newPage());
  page.on("dialog", async (d) => {
    event("DIALOG", d.type() + ": " + d.message() + " -> ACCEPT");
    await d.accept().catch(() => {});
  });

  try {
    const opened = await openEditScreen(context, page);
    page = opened.page;
    let frame = opened.frame;

    const content = await waitForEditContent(page, frame, oldTitleProbe, newTitleProbe, oldBodyProbe, flat(q2.blocks.find((b) => b && b.type === "paragraph")?.text || "").slice(0, 12));
    frame = content.frame;
    event("EDIT_TARGET", "state=" + content.state + " url=" + page.url() + " via=" + opened.via);
    await shot(page, "replace_dup_sc2_00_loaded");

    let liveResult = null;
    if (content.state === "old") {
      // 1) 기존 제목/본문 깨끗이 비우기
      await clearTitle(page, frame);
      await clearBody(page, frame, oldProbes);
      let firstBody = await ensureEmptyBodyReady(page, frame);
      await shot(page, "replace_dup_sc2_01_cleared");

      // 2) 새 제목
      await fillTitle(page, frame, q2.title);

      // 3) 본문 Part 1 (대가성 고지 + 도입)
      firstBody = (await firstBodyInfo(frame)) || firstBody;
      await clickLoc(firstBody.loc);
      await sleep(350);
      await pasteRich(page, frame, blocksBefore, "part1", ctx);
      await sleep(400);
      if (!(await frameHasFlat(frame, probes.beforeHead))) {
        throw new StageError("body", "본문 Part 1 이 에디터에서 확인되지 않았습니다.", EXIT.SAFE_STOP);
      }
      event("BODY", "part1 OK");

      // 4) 공식 OG 카드: naver.me 한 줄 + Enter
      let cardCount = 0;
      for (let i = 0; i < ogUrls.length; i++) {
        if (i > 0) {
          const howPrev = await moveCaretBelowCard(page, frame);
          event("OG", "card#" + i + " caret-below-prev=" + howPrev);
          if (howPrev === "failed") {
            await shot(page, "replace_dup_sc2_caret_failed");
            throw new StageError("og-card", "이전 OG 카드 아래로 커서를 옮기지 못해 " + (i + 1) + "번째 카드 입력을 중단했습니다.", EXIT.SAFE_STOP);
          }
        }
        const placed = await placeCaretAtEndOfLastParagraph(frame);
        if (!placed) throw new StageError("og-card", "URL 을 입력할 문단 위치를 잡지 못했습니다.", EXIT.SAFE_STOP);
        await sleep(200);
        await page.keyboard.press("Enter");
        await sleep(300);
        await page.keyboard.type(ogUrls[i], { delay: 15 });
        await sleep(300);
        if (!(await frameHasFlat(frame, flat(ogUrls[i])))) {
          event("WARN", "URL 텍스트가 보이지 않아 insertText 로 보충합니다.");
          await page.keyboard.insertText(ogUrls[i]).catch(() => {});
          await sleep(300);
        }
        await page.keyboard.press("Enter");
        event("OG", "waiting for OG card#" + (i + 1) + " up to 8s... url=" + ogUrls[i]);
        const og = await waitForNewOgCard(frame, cardCount, ogUrls[i], T(8000));
        event("OG", JSON.stringify(og));
        if (!og.found) {
          await shot(page, "replace_dup_sc2_og_missing");
          throw new StageError("og-card", (i + 1) + "번째 naver.me 한 줄 + Enter 후 OG 카드(.se-oglink)가 8초 안에 나타나지 않았습니다.", EXIT.SAFE_STOP);
        }
        if (!og.card || !og.card.hasNaver) {
          await shot(page, "replace_dup_sc2_og_badlink");
          throw new StageError("og-card", (i + 1) + "번째 OG 카드에 naver.me 링크가 확인되지 않았습니다.", EXIT.SAFE_STOP);
        }
        cardCount = og.count;
      }

      // 5) 카드 아래로 커서 이동 확인 -> 본문 Part 2
      const how = await moveCaretBelowCard(page, frame);
      event("OG", "caret-below-card=" + how);
      if (how === "failed") {
        await shot(page, "replace_dup_sc2_caret_failed");
        throw new StageError("og-card", "OG 카드 아래로 커서를 옮기지 못해 본문 2부 입력을 중단했습니다.", EXIT.SAFE_STOP);
      }
      const grasped = await placeCaretAtEndOfLastParagraph(frame);
      await sleep(200);
      const ci2 = await caretInfo(frame);
      if (!grasped || !(ci2.ogIdx >= 0 && ci2.compIdx > ci2.ogIdx && !ci2.inTitle)) {
        await shot(page, "replace_dup_sc2_caret_lost");
        throw new StageError("og-card", "본문 2부 직전 커서가 OG 카드 아래에 있지 않아 입력을 중단했습니다.", EXIT.SAFE_STOP);
      }
      await pasteRich(page, frame, blocksAfter, "part2", ctx);
      await sleep(600);
      event("BODY", "part2 OK");

      // 6) 내용/차단 팝업/옛 글 잔존 안전 점검
      let checked = await clearBlockingOverlays(page, frame, probes);
      let probs = contentProblems(checked, probes);
      event(
        "CHECK",
        JSON.stringify({
          titleOk: checked.titleOk,
          cards: checked.cardCount,
          cardLinksOk: checked.cardLinksOk,
          beforeHead: checked.beforeHead,
          afterHead: checked.afterHead,
          afterTail: checked.afterTail,
          blockers: checked.blockerCount,
          components: checked.componentCount,
        })
      );
      const oldInfo = await bodyClearInfo(frame, oldProbes, urlSlug(ogUrls[0]), "크룹스,krups,sa4001k0,커피크러쉬,커피머신");
      if (oldInfo.hasOld) probs.push("old #1 text remains (" + (oldInfo.oldHits || []).join(",") + ", oldOg=" + oldInfo.oldOgCount + ")");
      if (probs.length) {
        await shot(page, "replace_dup_sc2_content_problem");
        throw new StageError("verify", "수정 전 본문 점검 실패: " + probs.join(" / "), EXIT.SAFE_STOP);
      }
      await shot(page, "replace_dup_sc2_02_body");

      // 7) 패널 -> 카테고리 -> 전체공개 -> 태그(기존 정리 + 새 10개)
      await openPublishPanel(page, frame);
      await sleep(400);
      const picked = await selectCategory(page, frame, q2.category || DEFAULT_CATEGORY);
      if (picked === "skipped") throw new StageError("category", "카테고리 값이 비어 있습니다.", EXIT.SAFE_STOP);
      await sleep(300);
      const catNow = await readSelectedCategory(frame);
      event("CATEGORY", "panel shows: " + catNow + " (picked=" + picked + ")");
      if (flat(catNow).indexOf(flat(q2.category || DEFAULT_CATEGORY)) < 0) {
        await shot(page, "replace_dup_sc2_category_problem");
        throw new StageError("category", "카테고리 '" + (q2.category || DEFAULT_CATEGORY) + "' 선택이 확인되지 않았습니다 (현재: " + catNow + ")", EXIT.SAFE_STOP);
      }
      const visOk = await ensurePublicVisibility(frame);
      if (!visOk) {
        await shot(page, "replace_dup_sc2_visibility_problem");
        throw new StageError("visibility", "전체공개(open_public) 설정을 확인하지 못했습니다.", EXIT.SAFE_STOP);
      }
      await clearOldTags(page, frame, q1.tags || [], q2.tags || []);
      const tagSt = await setTags(page, frame, q2.tags || []);

      // 8) 수정 직전 최종 점검
      await sleep(400);
      checked = await verifyEditorContent(frame, probes);
      probs = contentProblems(checked, probes);
      if (probs.length) {
        await shot(page, "replace_dup_sc2_prepublish_problem");
        throw new StageError("verify", "수정 직전 점검 실패: " + probs.join(" / "), EXIT.SAFE_STOP);
      }
      if (tagSt.visibleCount < (q2.tags || []).length) {
        event("WARN", "태그 DOM 일부 미확인(" + tagSt.visibleCount + "/" + (q2.tags || []).length + ") — 수정은 계속 진행");
      }
      await shot(page, "replace_dup_sc2_03_before_update");

      if (DRY_RUN) {
        event("DRY-RUN", "DRY-RUN OK — 수정 버튼을 누르지 않았고 상태 파일도 건드리지 않았습니다. 실제 반영은 --dry-run 없이 다시 실행하세요.");
        return EXIT.OK;
      }

      // 9) 수정 발행 클릭 + 실제 공개 페이지 확인 (초기 수정 URL 의 logNo= 를 성공으로 오인하지 않음)
      const res = await clickUpdateAndWait(page, frame, q2.title);
      event("UPDATE", "clicked; result=" + JSON.stringify(res));
      await sleep(1500);
      await shot(page, "replace_dup_sc2_04_after_update");

      const vr = await tryVerifyLivePost(TARGET_LOG_NO, q2.title, newBodyMarker, 18);
      if (!vr.ok) {
        await shot(page, "replace_dup_sc2_live_verify_failed");
        throw new StageError(
          "verify-live",
          "수정은 눌렀지만 공개 페이지(" + TARGET_URL + ")에서 #2 새 제목을 확인하지 못했습니다. 상태 파일은 건드리지 않았습니다. 수동 확인이 필요합니다.",
          EXIT.UNCONFIRMED
        );
      }
      liveResult = vr.meta;
      event("LIVE_OK", "target " + TARGET_LOG_NO + " title=" + String(liveResult.title).slice(0, 80) + " addDate=" + (liveResult.publishedAt || "-"));
    } else {
      // edit 화면에 이미 #2 가 들어가 있는 경우: 실제 공개 페이지부터 확인
      event("ALREADY", "수정 화면에 이미 #2 내용이 보여 수정 단계는 건너뜁니다. 공개 페이지를 확인합니다.");
      const vr = await tryVerifyLivePost(TARGET_LOG_NO, q2.title, newBodyMarker, 6);
      if (!vr.ok) {
        await shot(page, "replace_dup_sc2_already_not_live");
        throw new StageError(
          "verify-live",
          "수정 화면에는 #2 가 보이지만 공개 페이지에서 확인되지 않았습니다(저장 전 상태일 수 있음). 상태 파일은 건드리지 않았습니다.",
          EXIT.UNCONFIRMED
        );
      }
      liveResult = vr.meta;
    }

    // 10) 다른 글(224525806477)은 그대로 #1 인지 읽기만 해서 확인
    const keepCheck = await tryVerifyLivePost(KEEP_LOG_NO, q1.title, ["CFD-DNL301DCW", "쿠쿠"], 3);
    if (keepCheck.ok) event("LIVE_KEEP", KEEP_LOG_NO + " 그대로 #1 유지 확인: " + String(keepCheck.meta.title).slice(0, 80));
    else event("WARN", KEEP_LOG_NO + " (#1 유지 대상) 공개 페이지 확인 실패 — 이 스크립트는 해당 글을 수정하지 않았습니다.");

    // 11) 실제 공개 확인이 끝난 뒤에만 상태/큐 갱신
    updateStateAndQueue(queue, q1, q2, Date.now());

    event(
      "DONE",
      "REPLACED " +
        TARGET_LOG_NO +
        " → #2 " +
        q2.id +
        " (" +
        TARGET_URL +
        ") · #1 유지=" +
        KEEP_LOG_NO +
        " · 18:00 다음 대상=#3 sc6-03-leggings-combined"
    );
    return EXIT.OK;
  } catch (e) {
    await shot(page, "replace_dup_sc2_error");
    try {
      ensureLogDir();
      const html = await page.content();
      fs.writeFileSync(path.join(LOG_DIR, "replace_dup_sc2_error.html"), html, "utf8");
      event("DIAG", "saved error screenshot + replace_dup_sc2_error.html");
    } catch (e2) {}
    throw e;
  } finally {
    await context.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ 시작

if (SELFTEST) {
  process.exit(runSelftest());
}

main()
  .then((code) => process.exit(code == null ? EXIT.OK : code))
  .catch((e) => {
    const code = e instanceof StageError ? e.exitCode : EXIT.ERROR;
    event("ERROR", (e && e.stage ? "[" + e.stage + "] " : "") + String(e && e.message ? e.message : e));
    if (!(e instanceof StageError)) console.error(e);
    process.exit(code);
  });
