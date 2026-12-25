#!/usr/bin/env node
// C:\myungli-publisher\tools\publish_sc_queue.mjs
// myungli 쇼핑커넥트(제휴) 통합 자동발행 엔진 — sc_queue.json 의 글을 예약대로 1편씩 자동 발행한다.
//
//  근거: 2026-12-22 00:18 KST 실발행에 성공한 publish_sc1_final.mjs(1736ee0)의 안전장치·발행 흐름을 그대로 재사용.
//  바뀐 점: 제목/태그/원고/링크를 코드에 박지 않고 sc_queue.json 에서 읽는다.
//    - 카드마다 "naver.me 한 줄 + Enter" → 공식 OG 카드(.se-oglink) 생성 (카드 2장 연속도 지원: #3 레깅스)
//    - 공식 링크 박스의 naver.me 주소 텍스트도 클릭 가능한 <a href>(se-link)로 붙여넣는다 (2026-12-25 — 이전에는 평문이라 이미지만 링크됐음)
//    - 매거진 서식: 앰버 대가성 고지 박스 · 딥네이비 소제목 인용구 · '한눈에 보는 스펙' 표(specRows)
//                  · 핵심 숫자 컬러 강조 · 첫째/둘째/셋째 체크 포인트 · 출처 안내 문단(인용구 아님, <p>)
//    - sc_state.json 에 발행 기록(id/url/logNo/publishedAt) → 재발행 방지 + state.json(10:00 정보글)과 minGapHours 6h 준수
//
// 사용:
//   node publish_sc_queue.mjs --selftest          (브라우저 없이 큐 6편 + 소스 정적 점검)
//   node publish_sc_queue.mjs --plan              (브라우저 없이 전체 일정 + 다음 발행 대상 출력)
//   node publish_sc_queue.mjs                     (다음 미발행 글 1편 드라이런: 발행 직전 점검까지)
//   node publish_sc_queue.mjs --publish           (지금 발행 가능한 1편만 실제 발행 — 예약 시각/6h 간격 준수)
//   node publish_sc_queue.mjs --id <postId>           (특정 글 드라이런)
//   node publish_sc_queue.mjs --id <postId> --publish (수동 지정 발행 — 예약 시각 무시, 6h 간격은 유지)
//   node publish_sc_queue.mjs --id <postId> --publish --force (예약 시각·6h 간격까지 무시, 이미 발행된 글은 절대 재발행 안 함)
//
// 종료 코드: 0 정상(발행 성공 / 드라이런 OK / selftest OK / plan OK / 지금은 발행할 때 아님), 1 일반 오류, 2 로그인 필요,
//            4 브라우저 실행 실패, 5 발행 결과 미확인(수동 확인 필요), 6 CAPTCHA 감지, 7 발행 전 안전 중단

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ------------------------------------------------------------------ 설정

const BLOG_ID = "myungli";
const HOME_DIR = process.env.MYUNGLI_HOME || "C:\\myungli-publisher";
const PROFILE_DIR = process.env.MYUNGLI_PROFILE || "C:\\myungli-profile";
const LOG_DIR = path.join(HOME_DIR, "logs");
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const QUEUE_FILE = process.env.MYUNGLI_SC_QUEUE || path.join(SCRIPT_DIR, "sc_queue.json");
const STATE_FILE = process.env.MYUNGLI_SC_STATE || path.join(HOME_DIR, "sc_state.json");
const INFO_STATE_FILE = process.env.MYUNGLI_INFO_STATE || path.join(HOME_DIR, "state.json");
const BRANDCONNECT_FILE = process.env.MYUNGLI_BRANDCONNECT_JSON || path.join(HOME_DIR, "brandconnect_links.json");
const WRITE_URL = process.env.MYUNGLI_WRITE_URL || "https://blog.naver.com/" + BLOG_ID + "?Redirect=Write";
const RSS_URL = process.env.MYUNGLI_RSS_URL || "https://rss.blog.naver.com/" + BLOG_ID + ".xml";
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
const PLAN = ARGS.includes("--plan");
const DRY_RUN_FLAG = ARGS.includes("--dry-run") || ARGS.includes("--dryrun");
const DO_PUBLISH = ARGS.includes("--publish") && !DRY_RUN_FLAG;
const FORCE = ARGS.includes("--force");
function argValue(flag) {
  const i = ARGS.indexOf(flag);
  if (i >= 0 && ARGS[i + 1] && !ARGS[i + 1].startsWith("--")) return ARGS[i + 1];
  const eq = ARGS.find((a) => a.startsWith(flag + "="));
  return eq ? eq.slice(flag.length + 1) : "";
}
const ONLY_ID = argValue("--id");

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

function probeHead(text, len) {
  return flat(text).slice(0, len);
}

// ------------------------------------------------------------------ 셀렉터 (publish_myungli.mjs 실측값 이식)

const S = {
  editorFrame: ["#mainFrame", 'iframe[name="mainFrame"]', 'iframe[title*="에디터"]', "iframe#se2_iframe"],
  title: ["[data-a11y-title='제목']", ".se-documentTitle .se-text-paragraph", ".se-placeholder.__se_placeholder.se-fs32"],
  bodyModule: ["[data-a11y-title='본문']", ".se-component.se-text .se-text-paragraph", ".se-component-content .se-text-paragraph", ".se-module.se-module-text"],
  publishOpen: ["button[data-click-area='tpb.publish']", "button[class*='publish_btn']"],
  publishLayer: ["div[class*='layer_publish']"],
  categoryOpen: ["button[data-click-area='tpb*i.category']", "button[aria-label='카테고리 목록 버튼']", "button[class*='selectbox_button']"],
  categoryItems: ["div[class*='option_category'] li[class*='item__']", "div[class*='option_category'] label[class*='radio_label']", "li[class*='item__'] label[class*='radio_label']"],
  tagInput: ["input#tag-input", "input[placeholder*='태그']"],
  publishConfirm: ["button[data-testid='seOnePublishBtn']", "button[data-click-area='tpb*i.publish']", "button[class*='confirm_btn']"],
  helpClose: ["button.se-help-panel-close-button", "[class*='se-help-panel'] button[class*='close']"],
  draftCancel: [".se-popup-button-cancel", ".se-popup-button.se-popup-button-cancel", ".se-popup-container button.se-popup-button-cancel"],
  ogLink: [".se-oglink", ".se-component.se-oglink", "[class*='se-oglink']"],
};

// 본문 셀렉터 (2026-12-21 Windows SmartEditor ONE 실측 수리본 이식)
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
    fs.appendFileSync(path.join(LOG_DIR, "sc_queue.log"), line + "\n", "utf8");
  } catch (e) {}
}

function shortErr(e) {
  const s = String(e && e.message ? e.message : e);
  return s.split("\n")[0].slice(0, 240);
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

async function docState(frame) {
  try {
    return await frame.evaluate(() => {
      const comps = Array.from(document.querySelectorAll(".se-component"));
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

async function getEditorFrame(page) {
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
    const fr = page.frames().find((f) => f !== page.mainFrame() && /PostWrite|Redirect=Write|PostUpdate/i.test(f.url()));
    if (fr) return fr;
  } catch (e) {}
  return null;
}

async function detectCaptcha(page) {
  try {
    const hit = await page.evaluate(() => {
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
    return hit;
  } catch (e) {
    return null;
  }
}

async function dismissPopups(frame) {
  if (!frame) return;
  // 1) 도움말 패널 닫기
  try {
    const help = await firstVisible(frame, S.helpClose, 0);
    if (help) {
      event("POPUP", "closing help panel (" + help.selector + ")");
      await clickLoc(help.loc, T(2500));
      await sleep(350);
    }
  } catch (e) {}
  // 2) '작성 중인 글이 있습니다' 팝업 -> 취소 (복구하지 않고 새로 씀)
  try {
    const draft = await firstVisible(frame, S.draftCancel, 0);
    if (draft) {
      event("POPUP", "dismissing draft-restore popup via 취소 (" + draft.selector + ")");
      await clickLoc(draft.loc, T(2500));
      await sleep(450);
    }
  } catch (e) {}
  // 3) 셀렉터가 바뀐 경우 대비: 보이는 팝업 안의 '취소'/'닫기' 버튼 직접 찾기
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

async function waitForEditor(page) {
  const deadline = Date.now() + T(60000);
  while (Date.now() < deadline) {
    let u = "";
    try {
      u = page.url();
    } catch (e) {}
    if (/nidlogin|nid\.naver\.com\/nidlogin/i.test(u)) {
      throw new StageError(
        "login",
        "LOGIN_REQUIRED: 글쓰기 화면이 네이버 로그인 페이지로 이동했습니다. 먼저 powershell -ExecutionPolicy Bypass -File C:\\myungli-publisher\\run_myungli.ps1 -Login 으로 myungli 로그인을 확인해 주세요.",
        EXIT.LOGIN_REQUIRED
      );
    }
    if (await detectCaptcha(page)) {
      throw new StageError("captcha", "CAPTCHA_DETECTED: 보안문자가 감지되어 자동 발행을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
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
  throw new StageError("editor", "스마트에디터 화면이 열리지 않았습니다 (60초 초과). 로그인/네트워크/팝업 상태를 확인해 주세요.", EXIT.ERROR);
}

// ------------------------------------------------------------------ 본문 셀렉터 / 커서

async function findLastBodyElement(frame, selectors) {
  try {
    return await frame.evaluate((sels) => {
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
        for (let i = els.length - 1; i >= 0; i--) {
          const el = els[i];
          if (inTitle(el) || !vis(el)) continue;
          return { selector: sel, index: i, count: els.length, text: String(el.innerText || "").trim() };
        }
      }
      return null;
    }, selectors);
  } catch (e) {
    return null;
  }
}

async function lastBodyInfo(frame) {
  let hit = await findLastBodyElement(frame, BODY_EXACT_SELECTORS);
  if (!hit) hit = await findLastBodyElement(frame, BODY_FALLBACK_SELECTORS);
  if (!hit) return null;
  try {
    return { loc: frame.locator(hit.selector).nth(hit.index), selector: hit.selector, text: hit.text };
  } catch (e) {
    return null;
  }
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
// ------------------------------------------------------------------ rich paste + 매거진 HTML 템플릿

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
  const url = ref != null ? ((ogUrls && ogUrls[ref]) || "") : String((b && b.url) || "");
  if (!url) return text;
  if (text.indexOf(url) >= 0) return text;
  return text + " → " + url;
}

// 2026-12-25 수정 — 링크 박스의 주소 텍스트가 평문으로만 나가던 문제.
//   기존: escHtml(linkLineText(...)) 그대로 붙여넣어 발행 글에서 "제품명 → https://naver.me/..." 의
//         주소가 링크 없이 글자로만 보였다(OG 카드 이미지만 클릭 가능).
//   수정: savejeong 여행커넥트 글에서 실측 성공한 방식과 동일하게 URL 을 <a href> 로 감싸 붙여넣는다.
//         SE ONE 은 붙여넣은 <a href> 를 se-link 텍스트 링크로 유지한다(같은 paste 이벤트 경로).
//         URL 문자열은 절대 변형하지 않는다(발급된 naver.me 링크 그대로).
const LINK_BOX_URL_RE = /(https?:\/\/naver\.me\/[A-Za-z0-9]+)/g;
function linkAnchorHtml(url) {
  const safe = escHtml(url);
  return (
    '<a href="' +
    safe +
    '" target="_blank" rel="noopener noreferrer" style="color:#1b365d;font-weight:700;text-decoration:underline;">' +
    safe +
    "</a>"
  );
}
function linkLineHtml(b, ogUrls) {
  return linkLineText(b, ogUrls)
    .split(LINK_BOX_URL_RE)
    .map((seg, i) => (i % 2 === 1 ? linkAnchorHtml(seg) : escHtml(seg)))
    .join("");
}

function buildSpecTableHtml(post) {
  const rows = post && Array.isArray(post.specRows) ? post.specRows : [];
  if (!rows.length) return "";
  const title = post.specTitle || ("📋 한눈에 보는 " + (post.model || post.label || "") + " 핵심 스펙");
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

// '이 글의 기준과 출처' 안내 문단.
// 인용구(<blockquote>)로 내보내면 Naver SmartEditor ONE 이 통째로 se-quotation 컴포넌트로 감싸버린다.
// 그래서 차분한 회색 글씨의 일반 문단(<p>)으로 출력한다 — 첫 줄의 '■ ' 기호는 화면에서만 떼고
// 큐 원문(sc_queue.json)의 문자열은 그대로 둔다.
// 주의: 배경색·테두리(border/background)가 있는 <p> 는 SE ONE 이 한칸짜리 표(se-table) 박스로 바꿔버리므로
//       border 를 넣지 않고 글자색·크기·행간만으로 차분하게 만든다.
function sourceParagraphHtml(raw) {
  const lines = String(raw == null ? "" : raw)
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter((ln) => ln.length > 0);
  if (!lines.length) return "";
  const head = lines[0].replace(/^■\s*/, "");
  const rest = lines.slice(1).map(escHtml);
  return (
    '<p style="margin:26px 0 8px 0;color:#6b7280;font-size:13px;line-height:1.65;">' +
    '<strong style="color:#4b5563;">' +
    escHtml(head) +
    "</strong>" +
    (rest.length ? "<br>" + rest.join("<br>") : "") +
    "</p>"
  );
}

function blocksToHtml(blocks, ctx) {
  const c = ctx || {};
  const ogUrls = c.ogUrls || [];
  const out = [];
  for (const b of blocks || []) {
    const raw = String((b && b.text) || "").trim();
    const type = (b && b.type) || "";
    // 1) 최상단 공식 대가성 고지 강조 박스 (공정위 예규 제499호 가시성 강조)
    if (type === "notice" || raw.startsWith("이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로")) {
      out.push(
        '<blockquote style="margin:0 0 18px 0;padding:13px 15px;background:#fff8e1;border-left:4px solid #e6b450;color:#9a4d00;font-size:15px;font-weight:700;line-height:1.6;">' +
          escHtml(raw) +
          "</blockquote>"
      );
      continue;
    }
    // 2) OG 카드 자리는 HTML 로 붙여넣지 않는다 (별도로 naver.me 한 줄 + Enter 로 생성)
    if (type === "card") continue;
    // 3) 소제목 인용구 헤더 (딥네이비) + specTable 이면 '한눈에 보는 스펙' 표를 바로 앞에 붙인다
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
    // 4) 공식 링크 강조 박스 — 주소 텍스트도 클릭 가능한 <a href> 로 (2026-12-25)
    if (type === "link") {
      out.push(
        '<p style="margin:22px 0;padding:12px 14px;background:#f0f6ff;border:1px solid #bfdbfe;border-radius:6px;font-size:15px;font-weight:700;color:#1b365d;line-height:1.6;">' +
          linkLineHtml(b, ogUrls) +
          "</p>"
      );
      continue;
    }
    // 5) 기준과 출처 안내 문단 — 인용구(<blockquote>) 아님, <p> 로만 출력
    if (type === "source" || raw.startsWith("■ 이 글의 기준과 출처")) {
      out.push(sourceParagraphHtml(raw));
      continue;
    }
    // 6) 체크 포인트 문단 (첫째/둘째/셋째)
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
    // 7) 일반 본문 (핵심 숫자 굵게 + 넉넉한 행간)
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
        // activeElement 가 body 이거나 다른 편집영역(제목 등)을 가리키면 현재 선택(selection)이 있는 편집영역으로 보정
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

// ------------------------------------------------------------------ 제목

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
// ------------------------------------------------------------------ OG 카드 (naver.me 한 줄 + Enter · 여러 장 지원)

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

  // 키보드 폴백: ArrowDown/End 로 카드를 벗어나는지 단계별로 확인하고,
  // 빈 문단이 없을 때만 Enter 로 새 문단을 만든다(위쪽 문단에 불필요한 Enter 를 치지 않도록).
  // 주의: 카드 앵커를 직접 클릭하면 링크로 이동할 수 있으므로 카드 클릭은 하지 않는다.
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

// ------------------------------------------------------------------ 발행 전 안전 점검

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
        return (
          /layer_publish|publish_layer|se-publish/.test(cls) ||
          !!el.querySelector("[class*='layer_publish'], #open_public, #tag-input")
        );
      };
      for (const el of flayers) {
        if (!vis(el)) continue;
        if (!isPanelLike(el)) {
          blockers.push({ kind: "flayer", cls: String(el.className || "").slice(0, 100), text: String(el.innerText || "").replace(/\s+/g, " ").slice(0, 70) });
        }
      }
      // se-flayer 외에 버튼이 있는 모달형 팝업(.se-popup/[role=dialog])이 떠 있으면 그것도 차단 팝업으로 본다.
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
      // 링크 박스의 naver.me 주소가 평문이 아니라 클릭 가능한 <a href> 로 들어갔는지 확인
      // (OG 카드 컴포넌트는 제외 — 카드 안 링크는 따로 cardLinksOk 로 검사한다)
      const linkBoxes = Array.isArray(c.linkBoxes) ? c.linkBoxes : [];
      const linkBoxMissing = [];
      for (const lb of linkBoxes) {
        const slug = String(lb.slug || "").toLowerCase();
        const probe = String(lb.probe || "").toLowerCase();
        const found = comps.some((x) => {
          const isOg = x.matches(ogSel) || !!x.querySelector(ogSel);
          if (isOg) return false;
          const tt = f(x.innerText || "").toLowerCase();
          if (!probe || tt.indexOf(probe) < 0 || tt.indexOf(slug) < 0) return false;
          const hs = Array.from(x.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || "").toLowerCase());
          return hs.some((h) => h.indexOf(slug) >= 0);
        });
        if (!found) linkBoxMissing.push(lb.slug);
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
        linkBoxCount: linkBoxes.length,
        linkBoxOk: linkBoxMissing.length === 0,
        linkBoxMissing: linkBoxMissing,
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
  if (!v.linkBoxOk) out.push("링크 박스 주소가 클릭 가능한 링크(<a>) 아님: " + (v.linkBoxMissing || []).join(","));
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


// ------------------------------------------------------------------ 발행 패널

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

async function openPublishPanel(page, frame) {
  if (await layerOpen(frame)) return true;
  let opener = await firstVisible(frame, S.publishOpen, T(8000));
  if (!opener) {
    // 폴백: 에디터 프레임/메인 페이지에서 보이는 '발행' 버튼(textContent 정확히 '발행')
    for (const scope of [frame, page.mainFrame()]) {
      try {
        const tagged = await scope.evaluate(() => {
          document.querySelectorAll("[data-sc1-pubopen]").forEach((e) => e.removeAttribute("data-sc1-pubopen"));
          const btns = Array.from(document.querySelectorAll("button, [role='button']"));
          const hits = [];
          for (const b of btns) {
            const r = b.getBoundingClientRect();
            const cs = getComputedStyle(b);
            if (r.width < 10 || r.height < 10 || cs.display === "none" || cs.visibility === "hidden") continue;
            const t = String(b.innerText || "").replace(/\s+/g, " ").trim();
            if (t === "발행" && !b.disabled) hits.push({ b, top: r.top });
          }
          if (!hits.length) return false;
          hits.sort((a, b) => a.top - b.top);
          hits[0].b.setAttribute("data-sc1-pubopen", "1");
          return true;
        });
        if (tagged) {
          const loc = scope.locator("[data-sc1-pubopen='1']").first();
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
  throw new StageError("publish-panel", "발행 설정 패널(layer_publish)이 열리지 않았습니다.", EXIT.SAFE_STOP);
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
    const n = Math.min(await loc.count(), 40);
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
    await sleep(400);
    let checked = await frame.evaluate(() => {
      const el = document.querySelector("#open_public");
      return !!(el && (el.checked === true || el.getAttribute("aria-checked") === "true"));
    });
    if (!checked) {
      // 재시도: 라디오 input 직접 클릭
      await frame.evaluate(() => {
        const el = document.querySelector("input#open_public");
        if (el) el.click();
      }).catch(() => {});
      await sleep(400);
      checked = await frame.evaluate(() => {
        const el = document.querySelector("#open_public");
        return !!(el && (el.checked === true || el.getAttribute("aria-checked") === "true"));
      });
    }
    event("VISIBILITY", "open_public found=" + !!first.found + " checked=" + checked);
    return checked === true;
  } catch (e) {
    event("WARN", "공개 설정 확인 중 오류: " + shortErr(e));
    return false;
  }
}

async function tagState(frame, tags) {
  try {
    return await frame.evaluate((list) => {
      const txt = String(document.body ? document.body.innerText || "" : "");
      const vis = list.filter((t) => txt.indexOf(t) >= 0);
      const itemSels = [".se-tag-item", ".se-tag", "[class*='tag_item']", "[class*='tag-item']", "span[class*='tag']"];
      let itemCount = 0;
      for (const s of itemSels) {
        try {
          const els = Array.from(document.querySelectorAll(s)).filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 2 && r.height > 2;
          });
          const seen = new Set();
          for (const el of els) {
            const t = String(el.innerText || "").replace(/^#/, "").trim();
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

async function setTags(page, frame, tags) {
  const ti = await firstVisible(frame, S.tagInput, T(5000));
  if (!ti) {
    event("WARN", "태그 입력칸(input#tag-input)을 찾지 못해 태그 없이 계속 진행합니다.");
    return { visible: [], visibleCount: 0, itemCount: 0, inputValue: "" };
  }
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
  // 누락 태그가 있으면 한 번 더 보충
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
    event("WARN", "일부 태그 DOM 미확인(발행은 계속 진행): visible=" + st.visibleCount + "/" + tags.length + " missing=" + tags.filter((t) => st.visible.indexOf(t) < 0).join(", "));
  }
  return st;
}
// ------------------------------------------------------------------ 발행 확인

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

function decodeXml(s) {
  return String(s)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function normalizeTitle(s) {
  return String(s || "")
    .replace(/["'“”‘’\s\u00a0]+/g, "")
    .trim();
}

async function findTitleInRss(title) {
  const want = normalizeTitle(title);
  if (!want) return null;
  let xml = "";
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(RSS_URL, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) myungli-publisher/1.0" },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    xml = await res.text();
  } catch (e) {
    return null;
  }
  const items = String(xml).split(/<item[\s>]/i).slice(1);
  for (const it of items) {
    const tm = it.match(/<title>([\s\S]*?)<\/title>/i);
    if (!tm) continue;
    const raw = tm[1].replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "");
    const t = normalizeTitle(decodeXml(raw));
    if (!t) continue;
    if (t === want || t.indexOf(want) >= 0 || want.indexOf(t) >= 0) {
      const lm = it.match(/<link>([\s\S]*?)<\/link>/i) || it.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i);
      const rawLink = lm ? lm[1].replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "").trim() : "";
      const link = decodeXml(rawLink);
      const logNo = extractLogNo(link);
      const url = looksPublished(link) ? link : logNo ? "https://blog.naver.com/" + BLOG_ID + "/" + logNo : link;
      return { title: t, url: url, logNo: logNo };
    }
  }
  return null;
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

async function clickPublishAndWait(page, frame, title) {
  const btn = await firstVisible(frame, S.publishConfirm, T(10000));
  if (!btn) throw new StageError("publish", "최종 발행 버튼(seOnePublishBtn / confirm_btn)을 찾지 못했습니다.", EXIT.SAFE_STOP);
  event("PUBLISH", "clicking final publish button (" + btn.selector + ")");
  await clickLoc(btn.loc, T(6000));
  const deadline = Date.now() + T(120000);
  let confirmClicks = 0;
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
    const hit = urls.find(looksPublished);
    if (hit) {
      event("PUBLISH", "result url detected: " + hit);
      return { url: hit, logNo: extractLogNo(hit), via: "url" };
    }
    const scan = [];
    scan.push(frame);
    for (const f of frames) if (f !== frame && scan.indexOf(f) < 0) scan.push(f);
    for (const f of scan) {
      let txt = "";
      try {
        txt = await f.evaluate(() => (document.body ? document.body.innerText || "" : ""));
      } catch (e) {
        continue;
      }
      if (!txt) continue;
      if (confirmClicks < 3 && /발행\s*하시겠|등록\s*하시겠|정말\s*발행/.test(txt)) {
        // 확인/예/네 를 먼저, 없을 때만 '발행' 버튼을 찾는다(패널의 '발행' 버튼을 잘못 누르지 않도록).
        let c = await clickByLabel(f, "^(확인|예|네)$", "i", { maxLen: 6, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기" });
        if (!c) c = await clickByLabel(f, "^발행$", "i", { maxLen: 6, preferBottom: true, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기" });
        if (c) {
          confirmClicks += 1;
          event("PUBLISH", "confirm dialog button clicked: " + c.label);
          await sleep(1200);
          break;
        }
      }
      if (/발행이?\s*완료|발행되었습니다|등록이\s*완료|등록되었습니다|블로그\s*보기|글\s*보기/.test(txt)) {
        let hrefs = [];
        try {
          hrefs = await f.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map((a) => a.href));
        } catch (e) {}
        const h = (hrefs || []).find(looksPublished);
        if (h) return { url: h, logNo: extractLogNo(h), via: "completion-link" };
        const c = await clickByLabel(f, "블로그\\s*보기|글\\s*보기|^확인$", "i", { maxLen: 14, excludeSrc: "예약|취소|삭제" });
        if (c) {
          event("PUBLISH", "completion button clicked: " + c.label);
          await sleep(1500);
          break;
        }
      }
    }
  }
  const rss = await findTitleInRss(title);
  if (rss) {
    event("PUBLISH", "RSS 에서 발행 확인: " + rss.url);
    return { url: rss.url, logNo: rss.logNo, via: "rss-after-timeout" };
  }
  throw new StageError("publish-wait", "발행 버튼을 눌렀지만 발행 완료(글 주소)를 확인하지 못했습니다. logs 폴더의 스크린샷과 sc_queue.log 를 확인해 주세요.", EXIT.UNCONFIRMED);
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
// ------------------------------------------------------------------ 큐 / 상태 / 예약 선택

function isoKst(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 19) + "+09:00";
}

// publishAfter / publishedAt 문자열이 오프셋 없이 들어오면 KST(+09:00)로 해석한다.
function parseKstMs(s) {
  const str = String(s == null ? "" : s).trim();
  if (!str) return NaN;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(str);
  return Date.parse(hasTz ? str : str + "+09:00");
}

function fmtKst(ms) {
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
  } catch (e) {
    return new Date(ms).toISOString();
  }
}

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

function loadQueue() {
  let q;
  try {
    q = readJsonFile(QUEUE_FILE);
  } catch (e) {
    throw new StageError("queue", "sc_queue.json 을 읽지 못했습니다: " + QUEUE_FILE + " — " + shortErr(e), EXIT.ERROR);
  }
  if (!q || typeof q !== "object" || !Array.isArray(q.posts)) {
    throw new StageError("queue", "sc_queue.json 형식이 잘못되었습니다(posts 배열 없음): " + QUEUE_FILE, EXIT.ERROR);
  }
  return q;
}

function loadScState() {
  let raw = null;
  try {
    raw = fs.readFileSync(STATE_FILE, "utf8");
  } catch (e) {
    raw = null;
  }
  if (raw == null) return { blogId: BLOG_ID, lastPublishedAt: null, published: [] };
  let st;
  try {
    st = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new StageError("state", "sc_state.json JSON 오류: " + STATE_FILE + " — " + shortErr(e), EXIT.ERROR);
  }
  if (!st || typeof st !== "object") throw new StageError("state", "sc_state.json 형식이 잘못되었습니다: " + STATE_FILE, EXIT.ERROR);
  if (!Array.isArray(st.published)) st.published = [];
  if (!st.blogId) st.blogId = BLOG_ID;
  return st;
}

function saveScState(st) {
  st.updatedAt = isoKst(Date.now());
  writeJsonAtomic(STATE_FILE, st);
}

function loadInfoState() {
  // 10:00 정보글 발행기(publish_myungli.mjs)의 state.json — 간격(minGapHours) 계산에만 참고한다.
  try {
    const st = JSON.parse(fs.readFileSync(INFO_STATE_FILE, "utf8").replace(/^\uFEFF/, ""));
    return st && typeof st === "object" ? st : null;
  } catch (e) {
    return null;
  }
}

function collectPublished(queue, scState) {
  const map = new Map();
  for (const p of (queue && queue.posts) || []) {
    if (p && p.status === "published") {
      map.set(p.id, {
        id: p.id,
        title: p.title || "",
        url: p.url || null,
        logNo: p.logNo != null ? String(p.logNo) : null,
        publishedAt: p.publishedAt || null,
        via: "queue",
      });
    }
  }
  for (const r of (scState && Array.isArray(scState.published) ? scState.published : [])) {
    if (!r || !r.id) continue;
    const prev = map.get(r.id) || {};
    map.set(r.id, {
      id: r.id,
      title: r.title || prev.title || "",
      url: r.url || prev.url || null,
      logNo: r.logNo != null ? String(r.logNo) : prev.logNo || null,
      publishedAt: r.publishedAt || prev.publishedAt || null,
      via: r.via || prev.via || "state",
    });
  }
  // queue 에 url/logNo 만 있고 상태가 ready 로 남아 있어도, 이미 발행 기록과 같은 글이면 발행 완료로 본다 (중복 발행 금지).
  for (const p of (queue && queue.posts) || []) {
    if (!p || map.has(p.id)) continue;
    for (const r of map.values()) {
      const sameLog = r.logNo && p.logNo && String(r.logNo) === String(p.logNo);
      const sameUrl = r.url && p.url && String(r.url) === String(p.url);
      if (sameLog || sameUrl) {
        map.set(p.id, Object.assign({}, r, { id: p.id }));
        break;
      }
    }
  }
  return map;
}

function collectLastPublishedMs(scState, infoState) {
  let max = 0;
  const add = (v) => {
    const t = parseKstMs(v);
    if (Number.isFinite(t) && t > max) max = t;
  };
  if (scState) {
    add(scState.lastPublishedAt);
    for (const r of scState.published || []) if (r) add(r.publishedAt);
    if (scState.pending && scState.pending.startedAt) add(scState.pending.startedAt);
  }
  if (infoState) {
    add(infoState.lastPublishedAt);
    for (const r of infoState.published || []) if (r) add(r.publishedAt);
  }
  return max;
}

function hardGapHoursFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.minGapHardMinHours != null ? queue.defaults.minGapHardMinHours : 6;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(1, Math.min(24 * 7, Math.round(n))) : 6;
}

function gapHoursFor(queue, post) {
  const hard = hardGapHoursFor(queue);
  const raw = post && post.minGapHours != null ? post.minGapHours : queue && queue.defaults && queue.defaults.minGapHours != null ? queue.defaults.minGapHours : hard;
  const n = Number(raw);
  if (!Number.isFinite(n)) return hard;
  return Math.max(hard, Math.min(24 * 7, Math.round(n)));
}

function isPostReady(p) {
  return !!(
    p &&
    p.status !== "published" &&
    p.status !== "pending_draft" &&
    p.title &&
    String(p.title).trim() &&
    Array.isArray(p.blocks) &&
    p.blocks.length > 0 &&
    Number.isFinite(parseKstMs(p.publishAfter))
  );
}

// 예약 시각·간격 평가 (--plan 과 main 이 함께 쓴다)
function evaluateQueue(queue, scState, infoState, nowMs, opts) {
  const o = opts || {};
  const pubMap = collectPublished(queue, scState);
  const lastMs = collectLastPublishedMs(scState, infoState);
  const posts = Array.isArray(queue.posts) ? queue.posts : [];
  const rows = posts.map((p, idx) => {
    const pub = pubMap.get(p.id) || null;
    const afterMs = parseKstMs(p.publishAfter);
    const ready = isPostReady(p) && !pub;
    return {
      idx: idx,
      post: p,
      published: pub,
      ready: ready,
      pendingDraft: !pub && !ready,
      afterMs: Number.isFinite(afterMs) ? afterMs : null,
    };
  });

  const result = {
    pubMap: pubMap,
    lastMs: lastMs,
    rows: rows,
    next: null,
    target: null,
    reason: null,
    message: "",
    gapHours: gapHoursFor(queue, null),
    hardHours: hardGapHoursFor(queue),
  };

  if (o.onlyId) {
    const r = rows.find((x) => x.post.id === o.onlyId) || null;
    if (!r) {
      result.reason = "POST_NOT_FOUND";
      result.message = "큐에 없는 글 id 입니다: " + o.onlyId;
      return result;
    }
    if (r.published) {
      result.reason = "ALREADY_PUBLISHED";
      result.message = "이미 발행된 글입니다(재발행 금지): " + o.onlyId + (r.published.url ? " → " + r.published.url : "");
      return result;
    }
    if (r.pendingDraft) {
      result.reason = "NOT_READY";
      result.message = "아직 원고가 없는 대기 글이거나 pending_draft 상태입니다: " + o.onlyId;
      return result;
    }
    const needMs = Math.max(gapHoursFor(queue, r.post), hardGapHoursFor(queue)) * 3600000;
    const gapOk = !lastMs || nowMs - lastMs >= needMs;
    r.gapOk = gapOk;
    r.needMs = needMs;
    r.earliestMs = Math.max(lastMs ? lastMs + needMs : 0, 0);
    r.afterOk = true; // 수동 지정(--id)은 예약 시각(publishAfter)을 무시한다.
    r.eligible = gapOk || !!o.force;
    if (o.enforceSchedule && !gapOk && !o.force) {
      result.reason = "WAIT_MIN_GAP";
      result.next = r;
      result.nextEligibleAt = isoKst(lastMs + needMs);
      result.message =
        "SKIP: 지난 발행(" +
        fmtKst(lastMs) +
        " KST) 이후 " +
        needMs / 3600000 +
        "시간 간격이 차지 않았습니다. 다음 가능 시각 " +
        fmtKst(lastMs + needMs) +
        " KST (또는 --force)";
      return result;
    }
    result.target = r;
    result.next = r;
    return result;
  }

  const candidates = rows
    .filter((r) => r.ready)
    .sort((a, b) => (a.afterMs || 0) - (b.afterMs || 0) || a.idx - b.idx);
  result.candidates = candidates;
  if (!candidates.length) {
    result.reason = "ALL_PUBLISHED";
    result.message = "발행할 미발행 글이 없습니다(모든 큐 글 발행 완료 또는 원고 대기만 있음).";
    return result;
  }
  for (const cand of candidates) {
    const needMs = Math.max(gapHoursFor(queue, cand.post), hardGapHoursFor(queue)) * 3600000;
    const gapOk = !lastMs || nowMs - lastMs >= needMs;
    const afterOk = cand.afterMs != null && nowMs >= cand.afterMs;
    cand.gapOk = gapOk;
    cand.afterOk = afterOk;
    cand.needMs = needMs;
    cand.earliestMs = Math.max(cand.afterMs || 0, lastMs ? lastMs + needMs : 0);
    cand.eligible = (afterOk && gapOk) || !!o.force;
  }
  result.next = candidates[0];
  if (o.forPlan || o.rehearse) {
    result.target = candidates[0];
    return result;
  }

  const first = candidates[0];
  if (first.eligible) {
    result.target = first;
    return result;
  }
  result.reason = !first.afterOk ? "WAIT_PUBLISH_AFTER" : "WAIT_MIN_GAP";
  result.nextEligibleAt = isoKst(first.earliestMs);
  result.message = "SKIP: 아직 발행 시각이 아닙니다. next=" + first.post.id + " → " + fmtKst(first.earliestMs) + " KST (" + result.reason + ")";
  return result;
}

// ------------------------------------------------------------------ naver.me 링크 해석 (#5 처럼 ogUrls 가 비어 있을 때)

function extractNaverMe(obj) {
  if (obj == null) return null;
  if (typeof obj === "string") {
    const m = String(obj).match(NAVER_ME_RE);
    return m ? m[0] : null;
  }
  if (Array.isArray(obj)) {
    for (const x of obj) {
      const u = extractNaverMe(x);
      if (u) return u;
    }
    return null;
  }
  if (typeof obj === "object") {
    const pref = ["url", "shortUrl", "shortLink", "link", "affiliateUrl", "naverMe", "issuedUrl", "issuedLink", "href", "linkUrl", "copyUrl"];
    for (const k of pref) {
      if (typeof obj[k] === "string") {
        const m = obj[k].match(NAVER_ME_RE);
        if (m) return m[0];
      }
    }
    for (const k of Object.keys(obj)) {
      if (typeof obj[k] === "string") {
        const m = obj[k].match(NAVER_ME_RE);
        if (m) return m[0];
      }
    }
  }
  return null;
}

function lookupUrlFromBrandconnect(keywords) {
  let doc;
  try {
    doc = readJsonFile(BRANDCONNECT_FILE);
  } catch (e) {
    return { url: null, title: "", error: "brandconnect_links.json 없음/오류 (" + shortErr(e) + ")" };
  }
  const items = Array.isArray(doc) ? doc : Array.isArray(doc.items) ? doc.items : Array.isArray(doc.links) ? doc.links : [];
  const kws = (keywords || []).map((k) => String(k).toLowerCase()).filter(Boolean);
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");
  let hit = null;
  for (const it of items) {
    const blob = norm(typeof it === "string" ? it : JSON.stringify(it));
    if (kws.some((k) => blob.indexOf(norm(k)) >= 0)) {
      hit = it;
      break;
    }
  }
  if (!hit) return { url: null, title: "", error: "일치하는 상품 없음(" + kws.join("/") + ")" };
  const url = extractNaverMe(hit);
  const title = (hit && (hit.title || hit.name || hit.productName)) || "";
  return { url: url, title: title, error: url ? null : "상품은 찾았지만 naver.me 링크 필드가 없음" };
}

function resolveOgUrls(post) {
  const blocks = Array.isArray(post.blocks) ? post.blocks : [];
  const slots = blocks.filter((b) => b && b.type === "card").length;
  const urls = Array.isArray(post.ogUrls) ? post.ogUrls.slice() : post.ogUrls ? [post.ogUrls] : [];
  const out = [];
  const notes = [];
  for (let i = 0; i < Math.max(slots, urls.length); i++) {
    let u = String(urls[i] == null ? "" : urls[i]).trim();
    if (!u && Array.isArray(post.urlLookup) && post.urlLookup.length) {
      const hit = lookupUrlFromBrandconnect(post.urlLookup);
      if (hit.url) {
        u = hit.url;
        notes.push("slot" + i + ": brandconnect_links.json → " + hit.url + " (" + hit.title + ")");
      } else {
        notes.push("slot" + i + ": brandconnect_links.json 조회 실패 — " + hit.error);
      }
    }
    out.push(u && NAVER_ME_RE.test(u) ? u : null);
  }
  return { urls: out, slots: slots, notes: notes };
}

function buildProbes(post, ogUrls) {
  const blocks = Array.isArray(post.blocks) ? post.blocks : [];
  const cardIdxs = [];
  blocks.forEach((b, i) => {
    if (b && b.type === "card") cardIdxs.push(i);
  });
  const before = cardIdxs.length ? blocks.slice(0, cardIdxs[0]) : blocks.slice();
  const after = cardIdxs.length ? blocks.slice(cardIdxs[cardIdxs.length - 1] + 1) : [];
  // '기준과 출처' 블록은 화면에 맨 앞 '■ ' 를 떼고 출력하므로(sourceParagraphHtml, 2026-12-24 80453ac)
  // probe 에서도 같은 모양으로 맞춘다 — 안 그러면 발행 전 verify 의 afterTail 검사가 어긋난다 (2026-12-25).
  const txt = (b) => (b && b.type === "link" ? linkLineText(b, ogUrls || []) : String((b && b.text) || "").replace(/^\s*■\s*/, ""));
  const firstText = before.find((b) => b && b.type === "paragraph") || before.find((b) => b && b.type !== "notice") || before[0] || { text: "" };
  const lastBefore = before[before.length - 1] || { text: "" };
  const firstAfter = after[0] || { text: "" };
  const midAfter = after[Math.floor(Math.max(0, after.length - 1) / 2)] || { text: "" };
  const lastAfter = after[after.length - 1] || { text: "" };
  // 링크 박스(공식 링크 한 줄)마다 그 주소가 본문에서 실제 <a href> 로 걸려 있는지 확인용
  const linkBoxes = blocks
    .filter((b) => b && b.type === "link")
    .map((b) => {
      const line = linkLineText(b, ogUrls || []);
      const m = line.match(/https?:\/\/naver\.me\/[A-Za-z0-9]+/i);
      const name = String((b && b.text) || "").trim().split(/\r?\n/)[0];
      return { probe: flat(name).slice(0, 14), slug: m ? urlSlug(m[0]).toLowerCase() : "" };
    })
    .filter((x) => x.slug && x.probe);
  // 확인일은 출처 블록에 적힌 날짜를 그대로 probe 로 쓴다(하드코딩 '확인일2026-12-21' 은 확인일이 바뀌면 어긋남).
  const dateM = flat(txt(lastAfter)).match(/확인일[0-9.\-]+/);
  return {
    titleProbe: flat(post.title).slice(0, 12),
    beforeHead: flat(txt(firstText)).slice(0, 20),
    beforeTail: flat(txt(lastBefore)).slice(-12),
    afterHead: flat(txt(firstAfter)).slice(0, 14),
    afterMid: flat(txt(midAfter)).slice(0, 14),
    afterTail: flat(txt(lastAfter)).slice(0, 14),
    afterDate: dateM ? dateM[0] : "확인일2026-12-21",
    cardCount: cardIdxs.length,
    cardSlugs: (ogUrls || []).map((u) => urlSlug(u)),
    linkBoxes: linkBoxes,
  };
}

// ------------------------------------------------------------------ 이전 실행이 발행 클릭 직후 끊겼을 때 복구 (중복 발행 방지)

async function recoverPending(queue, scState) {
  const p = scState && scState.pending ? scState.pending : null;
  if (!p || !p.id) return false;
  const pub = collectPublished(queue, scState);
  if (pub.has(p.id)) {
    delete scState.pending;
    saveScState(scState);
    return false;
  }
  const title = p.title || (((queue.posts || []).find((x) => x.id === p.id) || {}).title || "");
  const found = await findTitleInRss(title);
  if (found) {
    const nowIso = isoKst(Date.now());
    const url = found.url || (found.logNo ? "https://blog.naver.com/" + BLOG_ID + "/" + found.logNo : "");
    scState.published = scState.published || [];
    scState.published.push({
      id: p.id,
      title: title,
      url: url,
      logNo: found.logNo || null,
      publishedAt: p.startedAt || nowIso,
      recoveredAt: nowIso,
      via: "rss-recovery",
    });
    scState.lastPublishedAt = p.startedAt || nowIso;
    delete scState.pending;
    saveScState(scState);
    event("PENDING", "RECOVERED via RSS: id=" + p.id + " → " + url);
    return true;
  }
  throw new StageError(
    "pending",
    "MANUAL_CHECK: 이전 실행이 '" +
      p.id +
      "' 발행을 시도한 기록(sc_state.json pending)이 있지만 RSS 에서 확인되지 않았습니다. 중복 발행을 막기 위해 자동 발행을 멈춥니다. 네이버 myungli 블로그에 직접 로그인해 글이 올라갔는지 확인한 뒤 sc_state.json 의 pending 을 정리해 주세요.",
    EXIT.UNCONFIRMED
  );
}

// ------------------------------------------------------------------ 메인

async function main() {
  ensureLogDir();
  event("START", "publish=" + DO_PUBLISH + " (dry-run=" + !DO_PUBLISH + ") id=" + (ONLY_ID || "-") + " force=" + FORCE + " profile=" + PROFILE_DIR);

  const queue = loadQueue();
  const scState = loadScState();
  const infoState = loadInfoState();

  if (DO_PUBLISH) await recoverPending(queue, scState);

  const nowMs = Date.now();
  const ev = evaluateQueue(queue, scState, infoState, nowMs, {
    onlyId: ONLY_ID,
    force: DO_PUBLISH && FORCE,
    rehearse: !DO_PUBLISH,
    enforceSchedule: DO_PUBLISH,
  });

  if (!ev.target) {
    const hardFail = !!ONLY_ID && (ev.reason === "POST_NOT_FOUND" || ev.reason === "NOT_READY");
    if (hardFail) throw new StageError("select", ev.message, EXIT.ERROR);
    event("SKIP", (ev.reason ? "[" + ev.reason + "] " : "") + (ev.message || "NO_TARGET"));
    return EXIT.OK;
  }

  const row = ev.target;
  const post = row.post;
  const tag = post.id;
  const category = post.category || queue.category || DEFAULT_CATEGORY;
  const tags = Array.isArray(post.tags) ? post.tags : [];

  const resolved = resolveOgUrls(post);
  for (const n of resolved.notes) event("OGURL", n);
  if (resolved.slots > 0) {
    for (let i = 0; i < resolved.slots; i++) {
      if (!resolved.urls[i]) {
        throw new StageError(
          "og-url",
          "naver.me 링크를 찾지 못했습니다: " +
            post.id +
            " card#" +
            (i + 1) +
            (Array.isArray(post.urlLookup) ? " (brandconnect_links.json 에서 '" + post.urlLookup.join("' / '") + "' 검색 실패)" : "") +
            " — sc_queue.json 의 ogUrls 에 링크를 넣거나 " +
            BRANDCONNECT_FILE +
            " 를 갱신해 주세요.",
          EXIT.SAFE_STOP
        );
      }
    }
  }
  const ogUrls = resolved.urls.slice(0, resolved.slots);
  const blocks = Array.isArray(post.blocks) ? post.blocks : [];
  const cardIdxs = [];
  blocks.forEach((b, i) => {
    if (b && b.type === "card") cardIdxs.push(i);
  });
  const blocksBefore = cardIdxs.length ? blocks.slice(0, cardIdxs[0]) : blocks.slice();
  const blocksAfter = cardIdxs.length ? blocks.slice(cardIdxs[cardIdxs.length - 1] + 1) : [];
  const ctx = { post: post, ogUrls: ogUrls };
  const probes = buildProbes(post, ogUrls);
  event(
    "SELECT",
    "id=" +
      post.id +
      " no=" +
      post.no +
      " publishAfter=" +
      (post.publishAfter || "-") +
      " cards=" +
      ogUrls.length +
      " tags=" +
      tags.length +
      " expectedChars=" +
      (post.expected && post.expected.charsNoSpace ? post.expected.charsNoSpace : "?")
  );

  let chromium;
  try {
    const pw = await import("playwright-core");
    chromium = pw.chromium;
  } catch (e) {
    throw new StageError("browser", "playwright-core 를 불러오지 못했습니다. C:\\myungli-publisher 에서 setup_myungli.ps1 을 다시 실행해 주세요. (" + shortErr(e) + ")", EXIT.BROWSER);
  }

  const context = await launchBrowser(chromium);
  const page = context.pages()[0] || (await context.newPage());
  page.on("dialog", async (d) => {
    event("DIALOG", d.type() + ": " + d.message() + " -> ACCEPT");
    await d.accept().catch(() => {});
  });

  try {
    event("NAV", "opening " + WRITE_URL);
    await page.goto(WRITE_URL, { waitUntil: "domcontentloaded", timeout: T(35000) }).catch((e) => {
      event("WARN", "goto 오류(계속 진행): " + shortErr(e));
    });
    await sleep(T(1200));

    const frame = await waitForEditor(page);
    await dismissPopups(frame);
    await sleep(300);

    // 1) 제목
    await fillTitle(page, frame, post.title);

    // 2) 본문 Part 1 (첫 카드 앞: 대가성 고지 + 도입 문단)
    const firstBody = await lastBodyInfo(frame);
    if (!firstBody) throw new StageError("body", "본문 입력 영역을 찾지 못했습니다.", EXIT.SAFE_STOP);
    await clickLoc(firstBody.loc);
    await sleep(350);
    await pasteRich(page, frame, blocksBefore, "part1", ctx);
    await sleep(400);
    if (!(await frameHasFlat(frame, probes.beforeHead))) {
      throw new StageError("body", "본문 Part 1 이 에디터에서 확인되지 않았습니다.", EXIT.SAFE_STOP);
    }
    event("BODY", "part1 OK");

    // 3) OG 카드: 카드 개수만큼 "naver.me 한 줄 + Enter" 반복
    let cardCount = 0;
    for (let i = 0; i < ogUrls.length; i++) {
      if (i > 0) {
        const howPrev = await moveCaretBelowCard(page, frame);
        event("OG", "card#" + i + " caret-below-prev=" + howPrev);
        if (howPrev === "failed") {
          await shot(page, "scq_" + tag + "_caret_failed");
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
        await shot(page, "scq_" + tag + "_og_missing");
        throw new StageError("og-card", (i + 1) + "번째 naver.me 한 줄 + Enter 후 OG 카드(.se-oglink)가 8초 안에 나타나지 않았습니다.", EXIT.SAFE_STOP);
      }
      if (!og.card || !og.card.hasNaver) {
        await shot(page, "scq_" + tag + "_og_badlink");
        throw new StageError("og-card", (i + 1) + "번째 OG 카드에 naver.me 링크가 확인되지 않았습니다.", EXIT.SAFE_STOP);
      }
      cardCount = og.count;
    }

    // 4) 카드 아래로 커서 이동 확인 -> 본문 Part 2
    const how = await moveCaretBelowCard(page, frame);
    event("OG", "caret-below-card=" + how);
    if (how === "failed") {
      await shot(page, "scq_" + tag + "_caret_failed");
      throw new StageError("og-card", "OG 카드 아래로 커서를 옮기지 못해 본문 2부 입력을 중단했습니다.", EXIT.SAFE_STOP);
    }
    const grasped = await placeCaretAtEndOfLastParagraph(frame);
    await sleep(200);
    const ci2 = await caretInfo(frame);
    if (!grasped || !(ci2.ogIdx >= 0 && ci2.compIdx > ci2.ogIdx && !ci2.inTitle)) {
      await shot(page, "scq_" + tag + "_caret_lost");
      throw new StageError("og-card", "본문 2부 직전 커서가 OG 카드 아래에 있지 않아 입력을 중단했습니다.", EXIT.SAFE_STOP);
    }
    await pasteRich(page, frame, blocksAfter, "part2", ctx);
    await sleep(600);
    event("BODY", "part2 OK");

    // 5) 발행 전 내용/차단 팝업 안전 점검
    let content = await clearBlockingOverlays(page, frame, probes);
    let probs = contentProblems(content, probes);
    event(
      "CHECK",
      JSON.stringify({
        titleOk: content.titleOk,
        cards: content.cardCount,
        cardLinksOk: content.cardLinksOk,
        beforeHead: content.beforeHead,
        afterHead: content.afterHead,
        afterTail: content.afterTail,
        blockers: content.blockerCount,
        components: content.componentCount,
      })
    );
    if (probs.length) {
      await shot(page, "scq_" + tag + "_content_problem");
      throw new StageError("verify", "발행 전 본문 점검 실패: " + probs.join(" / "), EXIT.SAFE_STOP);
    }
    await shot(page, "scq_" + tag + "_01_body");

    // 6) 발행 패널 열기
    await openPublishPanel(page, frame);
    await sleep(400);

    // 7) 카테고리
    const picked = await selectCategory(page, frame, category);
    if (picked === "skipped") throw new StageError("category", "카테고리 값이 비어 있습니다.", EXIT.SAFE_STOP);
    await sleep(300);
    const catNow = await readSelectedCategory(frame);
    event("CATEGORY", "panel shows: " + catNow + " (picked=" + picked + ")");
    if (flat(catNow).indexOf(flat(category)) < 0) {
      await shot(page, "scq_" + tag + "_category_problem");
      throw new StageError("category", "카테고리 '" + category + "' 선택이 확인되지 않았습니다 (현재: " + catNow + ")", EXIT.SAFE_STOP);
    }

    // 8) 전체공개
    const visOk = await ensurePublicVisibility(frame);
    if (!visOk) {
      await shot(page, "scq_" + tag + "_visibility_problem");
      throw new StageError("visibility", "전체공개(open_public) 설정을 확인하지 못했습니다.", EXIT.SAFE_STOP);
    }

    // 9) 태그 10개 (DOM 개수는 경고만 — 중단하지 않는다)
    const tagSt = await setTags(page, frame, tags);

    // 10) 발행 직전 최종 점검
    await sleep(400);
    content = await verifyEditorContent(frame, probes);
    probs = contentProblems(content, probes);
    if (probs.length) {
      await shot(page, "scq_" + tag + "_prepublish_problem");
      throw new StageError("verify", "발행 직전 점검 실패: " + probs.join(" / "), EXIT.SAFE_STOP);
    }
    if (tagSt.visibleCount < tags.length) {
      event("WARN", "태그 DOM 일부 미확인(" + tagSt.visibleCount + "/" + tags.length + ") — 발행은 계속 진행");
    }
    await shot(page, "scq_" + tag + "_02_before_publish");

    if (!DO_PUBLISH) {
      event("DRY-RUN", "DRY-RUN OK [" + post.id + "] — 발행 직전까지 모든 점검 통과. 실제 발행은 --publish 를 붙여 실행하세요.");
      return EXIT.OK;
    }

    // 11) 최종 발행 (pending 잠금 기록 → 클릭 → sc_state.json 기록)
    scState.pending = { id: post.id, title: post.title, startedAt: isoKst(Date.now()) };
    saveScState(scState);

    const res = await clickPublishAndWait(page, frame, post.title);
    await sleep(1500);
    await shot(page, "scq_" + tag + "_03_published");
    const nowIso = isoKst(Date.now());
    const url = res.url && /^https?:/i.test(res.url) ? res.url : "https://blog.naver.com/" + BLOG_ID + "/" + (res.logNo || "");
    scState.published = (scState.published || []).filter((p) => p && p.id !== post.id);
    scState.published.push({ id: post.id, title: post.title, url: url, logNo: res.logNo || extractLogNo(url) || null, publishedAt: nowIso, via: res.via || "ui" });
    scState.lastPublishedAt = nowIso;
    delete scState.pending;
    saveScState(scState);
    event("DONE", "PUBLISHED id=" + post.id + " url=" + url + " logNo=" + (res.logNo || "?") + " via=" + res.via);
    return EXIT.OK;
  } catch (e) {
    await shot(page, "scq_" + tag + "_error");
    try {
      ensureLogDir();
      const html = await page.content();
      fs.writeFileSync(path.join(LOG_DIR, "scq_error.html"), html, "utf8");
      event("DIAG", "saved error screenshot + scq_error.html");
    } catch (e2) {}
    throw e;
  } finally {
    await context.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ 정적 자체 점검 (--selftest)

const CONTENT_BANNED_TOKENS = ["내돈내산", "✔", "①", "결론적으로", "다양한", "100%", "\uAE00\uAC10", ["se", "flayer"].join("-"), ["shopping", "connect"].join("-")];
const DETOUR_BANNED_TOKENS = ["CFD-FNL301DCGW", "큐브 메가", "SA4028K0", "하토 레인 2L", "2L 모델", "CHM-CA10S", "더 낮게", "더 싸게", "다른 옵션", "함께 비교", "둘 다 확인"];

function postTextBlob(p) {
  const parts = [String(p.title || ""), (p.tags || []).join(" "), (p.products || []).map((x) => (x && x.name) || "").join(" ")];
  for (const b of p.blocks || []) if (b && b.text) parts.push(String(b.text));
  for (const row of p.specRows || []) parts.push(String((row && row[0]) || "") + " " + String((row && row[1]) || ""));
  return parts.join("\n");
}

function runSelftest() {
  const problems = [];
  const ok = (cond, msg) => {
    if (!cond) problems.push(msg);
  };

  let queue;
  try {
    queue = loadQueue();
  } catch (e) {
    console.log("[SELFTEST FAIL] " + shortErr(e));
    return EXIT.ERROR;
  }

  ok(queue.schema === 1, "queue.schema !== 1");
  ok(queue.blogId === "myungli", "queue.blogId !== myungli");
  ok(queue.defaults && Number(queue.defaults.minGapHours) === 6, "defaults.minGapHours !== 6");
  ok(queue.defaults && Number(queue.defaults.minGapHardMinHours) === 6, "defaults.minGapHardMinHours !== 6");

  const allPosts = Array.isArray(queue.posts) ? queue.posts : [];
  const posts = allPosts.filter((p) => p && p.status !== "pending_draft");
  const stubPosts = allPosts.filter((p) => p && p.status === "pending_draft");
  ok(posts.length === 6, "non-stub posts.length !== 6 (" + posts.length + ")");
  ok(new Set(allPosts.map((p) => p.id)).size === allPosts.length, "duplicate post id");
  ok(JSON.stringify(posts.map((p) => p.no)) === JSON.stringify([1, 2, 3, 4, 5, 6]), "post order no !== 1..6");
  for (const s of stubPosts) ok(!isPostReady(s) && !!s.id, "pending_draft stub must never be publishable: " + (s && s.id));

  // 2026-12-25: PC 라이브 큐처럼 실제 발행이 진행된 뒤에는 발행 완료 항목 수·url·logNo·남은 일정 날짜가
  // repo 사본과 달라진다. 상태를 고정값으로 가정하지 않고 "published 면 형식이 유효한지",
  // "ready 면 publishAfter 가 유효한 날짜이고 앞선 ready 글보다 뒤인지"를 일반 검사한다.
  const PUBLISHED_URL_RE = /^https:\/\/blog\.naver\.com\/myungli\/\d+\/?$/;
  const LOG_NO_RE = /^\d+$/;
  let prevReadyAfterMs = 0;
  for (const p of posts) {
    const id = p.id || "?";
    ok(!!p.title && String(p.title).trim().length >= 15, id + ": title missing/short");
    ok(Array.isArray(p.tags) && p.tags.length === 10, id + ": tags length !== 10 (" + (p.tags ? p.tags.length : "?") + ")");
    ok(Array.isArray(p.tags) && new Set(p.tags).size === (p.tags || []).length, id + ": duplicated tags");
    ok((p.tags || []).every((t) => typeof t === "string" && t.length > 0 && t.indexOf("#") < 0 && t.indexOf(" ") < 0), id + ": bad tag token");
    ok((p.category || queue.category) === DEFAULT_CATEGORY, id + ": category !== " + DEFAULT_CATEGORY);

    const blocks = Array.isArray(p.blocks) ? p.blocks : [];
    ok(blocks.length >= 8, id + ": blocks too short");
    ok(blocks[0] && blocks[0].type === "notice" && String(blocks[0].text || "").trim() === DISCLOSURE_TEXT, id + ": first block must be official disclosure notice");
    ok(blocks.filter((b) => b && b.type === "notice").length === 1, id + ": notice block count !== 1");

    const cards = blocks.filter((b) => b && b.type === "card").length;
    const quotes = blocks.filter((b) => b && b.type === "quote").length;
    const specQuotes = blocks.filter((b) => b && b.type === "quote" && b.specTable).length;
    ok(cards >= 1, id + ": no card slot");
    ok(quotes >= 3, id + ": quote count < 3");
    ok(specQuotes === 1, id + ": specTable quote must be exactly 1");
    ok(Array.isArray(p.specRows) && p.specRows.length >= 4, id + ": specRows < 4");
    ok(!!p.specTitle, id + ": specTitle missing");

    const cardsIdx = [];
    blocks.forEach((b, i) => {
      if (b && b.type === "card") cardsIdx.push(i);
    });
    ok(cardsIdx.length > 0 && cardsIdx[0] >= 2, id + ": card must come after notice + intro");

    ok(p.status === "published" || p.status === "ready" || p.status === "pending_draft", id + ": unknown status " + p.status);
    if (p.status === "published") {
      const pubUrl = String(p.url || "");
      const pubLogNo = p.logNo != null ? String(p.logNo) : "";
      ok(PUBLISHED_URL_RE.test(pubUrl), id + ": published url must be https://blog.naver.com/myungli/<digits> (got " + pubUrl + ")");
      ok(LOG_NO_RE.test(pubLogNo), id + ": published logNo must be digits (got " + p.logNo + ")");
      const urlLog = (pubUrl.match(/\/(\d+)\/?$/) || [])[1] || "";
      ok(!PUBLISHED_URL_RE.test(pubUrl) || !LOG_NO_RE.test(pubLogNo) || urlLog === pubLogNo, id + ": published url logNo !== logNo (" + urlLog + " vs " + pubLogNo + ")");
      ok(Number.isFinite(Date.parse(p.publishedAt || "")), id + ": publishedAt invalid");
    } else {
      const afterMs = Date.parse(p.publishAfter || "");
      ok(Number.isFinite(afterMs), id + ": publishAfter invalid");
      if (Number.isFinite(afterMs)) {
        ok(afterMs > prevReadyAfterMs, id + ": publishAfter must be later than the previous ready post (got " + p.publishAfter + ")");
        prevReadyAfterMs = afterMs;
      }
    }

    if (p.status === "ready") {
      const urls = Array.isArray(p.ogUrls) ? p.ogUrls : [];
      const hasLookup = Array.isArray(p.urlLookup) && p.urlLookup.length > 0;
      if (hasLookup) {
        ok(urls.length === 0 || urls.length === cards, id + ": ogUrls length must be 0 or card count when urlLookup is set");
      } else {
        ok(urls.length === cards, id + ": ogUrls length (" + urls.length + ") !== card count (" + cards + ")");
        for (const u of urls) ok(NAVER_ME_RE.test(String(u || "")), id + ": bad naver.me url " + u);
      }
      for (const b of blocks) {
        if (b && b.type === "link" && b.urlRef != null) {
          ok(Number.isInteger(b.urlRef) && b.urlRef >= 0 && b.urlRef < Math.max(cards, urls.length), id + ": link urlRef out of range (" + b.urlRef + ")");
        }
      }
    }

    const blob = postTextBlob(p);
    for (const t of CONTENT_BANNED_TOKENS) ok(blob.indexOf(t) < 0, id + ": banned token in content: " + t);
    for (const t of DETOUR_BANNED_TOKENS) ok(blob.indexOf(t) < 0, id + ": detour token still present: " + t);
    ok(blob.indexOf("직접 사용한 후기는 아닙니다.") >= 0, id + ": 'direct experience' disclaimer missing");
    const last = blocks[blocks.length - 1];
    ok(last && last.type === "source" && String(last.text || "").indexOf("■ 이 글의 기준과 출처") === 0, id + ": last block must be source box");
    ok(last && String(last.text || "").indexOf("확인일 2026-12-21") >= 0, id + ": source date missing");

    // 매거진 HTML 템플릿이 실제로 만들어지는지 (브라우저 없이)
    const ogUrls = (Array.isArray(p.ogUrls) ? p.ogUrls : []).slice();
    while (ogUrls.length < cards) ogUrls.push("https://naver.me/SELFTEST" + ogUrls.length);
    const html = blocksToHtml(blocks, { post: p, ogUrls: ogUrls });
    ok(html.indexOf("background:#fff8e1") >= 0 && html.indexOf("border-left:4px solid #e6b450") >= 0, id + ": amber disclosure box missing in HTML");
    ok(html.indexOf("background:#eef3f9") >= 0 && html.indexOf("border-left:4px solid #1b365d") >= 0, id + ": deep-navy quote header missing in HTML");
    ok(html.indexOf("<table") >= 0 && html.indexOf("border:1px solid #1b365d") >= 0, id + ": spec table missing in HTML");
    ok(html.indexOf("color:#b45309;font-weight:700;") >= 0, id + ": amber accent missing in HTML");
    if (p.no === 1 || p.no === 2 || p.no === 5 || p.no === 6) {
      ok(html.indexOf("border-left:3px solid #d97706") >= 0, id + ": check-point (첫째/둘째/셋째) box missing in HTML");
    }
    ok(
      html.indexOf('<p style="margin:26px 0 8px 0;color:#6b7280;font-size:13px;line-height:1.65;">') >= 0,
      id + ": source paragraph (<p>) missing in HTML"
    );
    ok(
      (html.match(/<blockquote[^>]*>[^]*?<\/blockquote>/g) || []).every((seg) => !/기준과\s*출처/.test(seg)),
      id + ": source must NOT be inside <blockquote>"
    );
    ok(html.indexOf("■") < 0, id + ": source heading must be stripped of ■ in HTML");
    ok(html.indexOf('<strong style="color:#4b5563;">') >= 0, id + ": source heading <strong> missing in HTML");
    ok(html.indexOf('style="color:#1b365d;font-weight:700;"') >= 0, id + ": number highlight missing in HTML");
    const plain = blocksToPlain(blocks, { ogUrls: ogUrls });
    ok(plain.indexOf("→ https://naver.me/") >= 0, id + ": link line missing in plain text");
    // 2026-12-25: 링크 박스의 주소 텍스트가 클릭 가능한 <a href> 로 감싸져야 한다(평문 주소 금지)
    const linkBoxCount = blocks.filter((b) => b && b.type === "link").length;
    ok(linkBoxCount >= 1, id + ": link box missing");
    const linkBoxHtmls = html.match(/<p style="margin:22px 0;padding:12px 14px;background:#f0f6ff;[^"]*">[\s\S]*?<\/p>/g) || [];
    ok(linkBoxHtmls.length === linkBoxCount, id + ": link box html count " + linkBoxHtmls.length + " !== " + linkBoxCount);
    for (const seg of linkBoxHtmls) {
      ok(/<a href="https:\/\/naver\.me\/[A-Za-z0-9]+" target="_blank" rel="noopener noreferrer"[^>]*>https:\/\/naver\.me\/[A-Za-z0-9]+<\/a>/.test(seg), id + ": link box URL is not a clickable anchor");
    }
    ok((html.match(/<a href="https:\/\/naver\.me\//g) || []).length >= linkBoxCount, id + ": link box anchor count too low");
    const htmlNoAnchors = html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, "");
    ok(htmlNoAnchors.indexOf("naver.me/") < 0, id + ": plain (non-clickable) naver.me URL left in HTML");
    const expectChars = p.expected && p.expected.charsNoSpace ? p.expected.charsNoSpace : 0;
    const gotChars = flat(plain).length;
    if (expectChars) ok(Math.abs(gotChars - expectChars) <= 2, id + ": charsNoSpace expected " + expectChars + " got " + gotChars);
  }

  // 소스 자체 점검: 금지 토큰 0 (문자열은 조각으로 조립해 검사), 태그 중단 0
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
  ];
  for (const b of bannedFragments) {
    if (lowerSrc.indexOf(b.toLowerCase()) >= 0) problems.push("banned token present in source: " + b);
  }
  const required = [".se-oglink", "naver.me", "open_public", "tag-input", "layer_publish", "chromiumSandbox", "se-flayer", "specRows", "pending_draft", "#fff8e1", "#eef3f9", "#1b365d", "#b45309", "#6b7280", "#4b5563", "linkLineHtml", "linkBoxOk"];
  for (const r of required) {
    if (lowerSrc.indexOf(r.toLowerCase()) < 0) problems.push("required token missing in source: " + r);
  }
  ok(src.indexOf("chromiumSandbox: CHROMIUM_SANDBOX") >= 0, "chromiumSandbox: CHROMIUM_SANDBOX missing");
  ok(src.indexOf("태그 DOM 일부 미확인") >= 0, "tag DOM count must be WARN-only");

  if (problems.length) {
    console.log("[SELFTEST FAIL] " + problems.join(" | "));
    return EXIT.ERROR;
  }
  console.log("[SELFTEST OK] " + posts.length + " posts · titles/tags/disclosure/template/URLs/detour/banned-token checks passed (" + Buffer.byteLength(src, "utf8") + " bytes)");
  return EXIT.OK;
}

// ------------------------------------------------------------------ 계획 출력 (--plan, 브라우저 없음)

function printPlan(queue, scState, infoState) {
  const nowMs = Date.now();
  const ev = evaluateQueue(queue, scState, infoState, nowMs, { forPlan: true });
  const out = [];
  out.push("[PLAN] myungli 쇼핑커넥트 자동발행 계획 — now=" + fmtKst(nowMs) + " KST");
  out.push("  queue: " + QUEUE_FILE);
  out.push(
    "  state: " +
      STATE_FILE +
      " + " +
      INFO_STATE_FILE +
      " · minGap " +
      ev.gapHours +
      "h (hard " +
      ev.hardHours +
      "h) · 직전 발행: " +
      (ev.lastMs ? fmtKst(ev.lastMs) + " KST" : "기록 없음")
  );
  for (const r of ev.rows) {
    const p = r.post;
    let st;
    if (r.published) st = "PUBLISHED";
    else if (r.pendingDraft) st = "PENDING_DRAFT";
    else st = "READY";
    let extra;
    if (r.published) {
      extra = "url=" + (r.published.url || "-") + (r.published.logNo ? " logNo=" + r.published.logNo : "");
    } else if (r.ready) {
      const when = fmtKst(r.afterMs != null ? r.afterMs : nowMs);
      extra = "publishAfter=" + when + " KST" + (r.eligible ? "  ← 지금 발행 가능" : "");
    } else {
      extra = "원고 없음(발행하지 않음) — 원고 작성 후 sc_queue.json 에 추가";
    }
    out.push("  #" + p.no + " [" + st + "] " + p.id + " · " + (p.title ? String(p.title).slice(0, 50) : "(제목 없음)"));
    out.push("       " + extra + (p.expected && p.expected.charsNoSpace ? " · " + p.expected.charsNoSpace + "자 · quote " + p.expected.quoteCount + " · card " + p.expected.cardCount : ""));
  }
  const next = ev.next;
  if (!next) {
    out.push("  NEXT: 없음 — " + (ev.message || "발행할 미발행 글이 없습니다."));
  } else {
    out.push(
      "  NEXT: #" +
        next.post.no +
        " " +
        next.post.id +
        " — 예약 " +
        fmtKst(next.afterMs != null ? next.afterMs : nowMs) +
        " KST · 가장 이른 발행 가능 " +
        fmtKst(next.earliestMs) +
        " KST" +
        (next.eligible ? " (지금 가능)" : " (대기)")
    );
    if (next.earliestMs > nowMs) out.push("  WAIT: " + Math.ceil((next.earliestMs - nowMs) / 60000) + "분 후 발행 가능");
  }
  out.push("  실행: 18:00 Task Scheduler 'MyungliShoppingAuto' → node publish_sc_queue.mjs --publish (하루 최대 1편)");
  console.log(out.join("\n"));
  return EXIT.OK;
}

// ------------------------------------------------------------------ 시작

if (SELFTEST) {
  process.exit(runSelftest());
}

if (PLAN) {
  try {
    process.exit(printPlan(loadQueue(), loadScState(), loadInfoState()));
  } catch (e) {
    console.error("[PLAN FAIL] " + shortErr(e));
    process.exit(e instanceof StageError ? e.exitCode : EXIT.ERROR);
  }
}

main()
  .then((code) => process.exit(code == null ? EXIT.OK : code))
  .catch((e) => {
    const code = e instanceof StageError ? e.exitCode : EXIT.ERROR;
    event("ERROR", (e && e.stage ? "[" + e.stage + "] " : "") + String(e && e.message ? e.message : e));
    if (!(e instanceof StageError)) console.error(e);
    process.exit(code);
  });
