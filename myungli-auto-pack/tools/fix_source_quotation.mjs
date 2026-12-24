#!/usr/bin/env node
// C:\myungli-publisher\tools\fix_source_quotation.mjs
// myungli / savejeong 블로그의 이미 발행된 글에서 Naver SmartEditor ONE 이 '이 글의 기준과 출처' 블록을
// se-quotation(인용구) 컴포넌트로 감싸버린 것을 차분한 회색 안내 문단(<p>)으로 바꾼다.
//
//  대상 (2026-12-24 10:02 KST m.blog.naver.com/{blog}/{logNo} 실측):
//    --blog=myungli (기본, 7편)
//      224525806477  #1 쿠쿠 음식물처리기 (쇼핑커넥트)
//      224525805169  #2 크룹스 커피머신 (쇼핑커넥트)
//      224526816478  #3 스파오 웜테크 레깅스·타이즈 (쇼핑커넥트)
//      224528235348  #4 올지 논슬립 옷걸이 (쇼핑커넥트)
//      224526131420  프리랜서 원천징수 (정보글)
//      224527563676  2027년 청년 버팀목 전세대출 (정보글)
//      224528952980  2027년 공모주 청약 (정보글, 2026-12-24 10:00 발행)
//    --blog=savejeong (2편 · blogId=savejeong · 프로필 C:\savejeong-profile)
//      224527917825  크리스마스 25일 이마트·백화점 문 열까요?
//      224526033585  버거킹 2개 6,000원
//
//  원칙
//    - 제목·OG 쇼핑커넥트 카드·태그·카테고리·이미지·대가성 고지·다른 소제목은 건드리지 않는다.
//    - '기준과 출처'를 담은 se-quotation 이 정확히 1개일 때만 수정한다. 없으면 이미 고친 글(SKIP).
//    - 저장(수정) 버튼을 누르기 전에 같은 화면에서 [제목][OG 카드 수·링크][다른 컴포넌트 전체 텍스트]를
//      수정 전 스냅샷과 대조한다. 하나라도 다르면 저장하지 않고 안전 중단(exit 7).
//    - 저장 후에는 모바일 공개 페이지(m.blog.naver.com/{blog}/{logNo})에서 '기준과 출처'가
//      se-quotation 밖으로 나왔는지 확인한다.
//
//  교체 경로 (2026-12-24 실제 SE ONE 실측 덤프 반영)
//    0) 대상 인용구 표식 → 실제 클릭으로 활성화 (실제 SE ONE 은 클릭해야 편집 커서가 들어간다)
//       포커스는 <iframe id="input_buffer…"> 로 가고 .se-section-quotation 에 se-is-selected 가 붙는다.
//       클릭 직후 비교는 "구조적 내용"(제목·컴포넌트 수/종류/글자·인용구 수·OG)만 한다 — 제목 편집 버튼·툴바·
//       플레이스홀더·공백 같은 UI 변화는 무시한다. 실제 글자가 바뀌었으면 정확한 diff 를 로그로 남기고 exit 7.
//    1) contenteditable 편집 호스트가 있으면 기존 경로: A) 전체 선택 위 붙여넣기, B) 비우기→블록 제거→재입력
//    2) 실제 PostUpdateForm.naver 의 SE ONE 은 인용구 안팎에 contenteditable="true" 가 없다 → C) 경로:
//       C0) 상단 문단 서식 툴바 "인용구 문단 서식 변경" → 드롭다운 "본문" 으로 인용구 → 일반 문단 변환
//           (첫 줄에 '■' 가 남으면 그 한 글자만 Home→Delete 로 제거) — 실패하면 Ctrl+Z 후 다음 단계
//       C1) 컴포넌트 툴바 '삭제' 클릭 → 컴포넌트 선택 후 Delete/Backspace(noop이면 fatal 아님) →
//           .se-component-edge-button 클릭 후 Delete/Backspace →
//           안쪽 글자(마지막 줄 span/i 클릭 → End → Backspace 탐침) 소거 후 빈 인용구 Backspace 붕괴
//           → 빈 문단 슬롯에 새 <p> 붙여넣기(또는 키보드 입력)
//       각 단계는 직후 스냅샷으로 확인하고, 어긋나면 Ctrl+Z 복원을 확인한 뒤 저장 없이 exit 7 +
//       진단 덤프(대상 outerHTML·조상 contenteditable 사슬·보이는 툴바 버튼)를 logs/ 에 남긴다.
//    - 컴포넌트 툴바 글자(위치이동·삭제 등)와 문서 제목 편집 버튼(위치이동·제목 배경·사진 삭제·취소·확인)은
//      스냅샷 텍스트에서 제외한다 (UI_SEL · TITLE_UI_SEL).
//
//  사용 (C:\myungli-publisher 에서):
//    node tools\fix_source_quotation.mjs --selftest            브라우저 없이 정적 점검 (기본 myungli 7편)
//    node tools\fix_source_quotation.mjs --selftest --blog=savejeong   savejeong 2편 점검
//    node tools\fix_source_quotation.mjs --dry-run             수정 화면만 열어 대상 점검 (편집·저장 안 함)
//    node tools\fix_source_quotation.mjs --dry-run --limit=1   첫 대상 1편만 점검
//    node tools\fix_source_quotation.mjs --rehearse --limit=1  편집·검증까지 해 보고 저장은 안 함
//    node tools\fix_source_quotation.mjs --limit=1             첫 대상 1편 실제 수정
//    node tools\fix_source_quotation.mjs                        myungli 7편 실제 수정 (이미 고친 글은 SKIP)
//    node tools\fix_source_quotation.mjs --blog=savejeong       savejeong 2편 실제 수정 (프로필 C:\savejeong-profile)
//    node tools\fix_source_quotation.mjs --logno=224525806477  특정 logNo 만
//
//  종료 코드: 0 성공/SKIP/dry-run/rehearse/selftest, 1 일반 오류, 2 로그인 필요, 4 브라우저 실패,
//             5 수정 결과 미확인, 6 CAPTCHA, 7 수정 전 안전 중단

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ------------------------------------------------------------------ 설정

const ARGS = process.argv.slice(2);
const SELFTEST = ARGS.includes("--selftest");
const DRY_RUN = ARGS.includes("--dry-run") || ARGS.includes("--dryrun");
const REHEARSE = ARGS.includes("--rehearse");
const HELP = ARGS.includes("--help") || ARGS.includes("-h");

const MODE = SELFTEST ? "selftest" : DRY_RUN ? "dry-run" : REHEARSE ? "rehearse" : "live";

function argValue(flag) {
  const i = ARGS.indexOf(flag);
  if (i >= 0 && ARGS[i + 1] && !ARGS[i + 1].startsWith("--")) return ARGS[i + 1];
  const eq = ARGS.find((a) => a.startsWith(flag + "="));
  return eq ? eq.slice(flag.length + 1) : "";
}
const LIMIT_RAW = argValue("--limit");
const LIMIT = LIMIT_RAW && Number.isFinite(Number(LIMIT_RAW)) && Number(LIMIT_RAW) > 0 ? Math.floor(Number(LIMIT_RAW)) : 0;
const LOGNO_RAW = argValue("--logno");

const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  BROWSER: 4,
  UNCONFIRMED: 5,
  CAPTCHA: 6,
  SAFE_STOP: 7,
};

// 블로그별 설정 — --blog=myungli(기본) | savejeong
//   대상: logNo / 구분 / 수정 화면 제목에 반드시 있어야 하는 키워드(다른 글 오수정 방지)
const BLOG_DEFS = {
  myungli: {
    blogId: "myungli",
    home: "C:\\myungli-publisher",
    profile: "C:\\myungli-profile",
    homeEnv: "MYUNGLI_HOME",
    profileEnv: "MYUNGLI_PROFILE",
    targets: [
      { logNo: "224525806477", kind: "SC #1", expect: "쿠쿠 음식물처리기" },
      { logNo: "224525805169", kind: "SC #2", expect: "크룹스 초슬림 커피머신" },
      { logNo: "224526816478", kind: "SC #3", expect: "스파오 웜테크 레깅스" },
      { logNo: "224528235348", kind: "SC #4", expect: "올지 논슬립 옷걸이" },
      { logNo: "224526131420", kind: "INFO", expect: "프리랜서 원천징수" },
      { logNo: "224527563676", kind: "INFO", expect: "청년 버팀목 전세대출" },
      { logNo: "224528952980", kind: "INFO", expect: "2027년 공모주 청약" },
    ],
  },
  savejeong: {
    blogId: "savejeong",
    home: "C:\\savejeong-publisher",
    profile: "C:\\savejeong-profile",
    homeEnv: "SAVEJEONG_HOME",
    profileEnv: "SAVEJEONG_PROFILE",
    targets: [
      { logNo: "224527917825", kind: "INFO", expect: "크리스마스 25일 이마트" },
      { logNo: "224526033585", kind: "INFO", expect: "버거킹 2개" },
    ],
  },
};

const BLOG_KEY = String(argValue("--blog") || process.env.FIX_SOURCE_BLOG || "myungli").trim().toLowerCase();
const BLOG_DEF = Object.prototype.hasOwnProperty.call(BLOG_DEFS, BLOG_KEY) ? BLOG_DEFS[BLOG_KEY] : null;
if (!BLOG_DEF) {
  console.log("[ERROR] 알 수 없는 --blog 값: " + BLOG_KEY + " (가능: " + Object.keys(BLOG_DEFS).join(" | ") + ")");
  process.exit(EXIT.ERROR);
}
const BLOG_ID = BLOG_DEF.blogId;
const TARGETS = BLOG_DEF.targets.slice();

function envPick(names) {
  for (const n of names) {
    if (n && Object.prototype.hasOwnProperty.call(process.env, n) && process.env[n] !== "") return process.env[n];
  }
  return "";
}

const HOME_DIR = envPick([BLOG_DEF.homeEnv, "FIX_SOURCE_HOME"]) || BLOG_DEF.home;
const PROFILE_DIR = envPick([BLOG_DEF.profileEnv, "FIX_SOURCE_PROFILE"]) || BLOG_DEF.profile;
const LOG_DIR = path.join(HOME_DIR, "logs");
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

const PUBLISHED_HOST = envPick(["FIX_SOURCE_PUBLISHED_HOST", "MYUNGLI_PUBLISHED_HOST"]) || "blog.naver.com";

const RAW_SCALE = Number(process.env.MYUNGLI_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(120, Math.round(ms * SCALE));
}

const HEADLESS = process.env.MYUNGLI_HEADLESS === "1";
// 운영 기본값은 항상 true. 로컬 mock 테스트에서만 MYUNGLI_TEST_NO_SANDBOX=1 사용.
const TEST_NO_SANDBOX = process.env.MYUNGLI_TEST_NO_SANDBOX === "1";
const CHROMIUM_SANDBOX = !TEST_NO_SANDBOX;

function editUrlFor(logNo) {
  const tmpl = process.env.MYUNGLI_EDIT_URL || "https://blog.naver.com/PostUpdateForm.naver?blogId=" + BLOG_ID + "&logNo={logNo}";
  return tmpl.split("{logNo}").join(logNo);
}

function postUrlFor(logNo) {
  return "https://" + PUBLISHED_HOST + "/" + BLOG_ID + "/" + logNo;
}

function liveVerifyUrl(logNo) {
  const tmpl = process.env.MYUNGLI_LIVE_VERIFY_URL || "";
  const t = Date.now();
  if (tmpl) {
    const base = tmpl.includes("{logNo}") ? tmpl.split("{logNo}").join(logNo) : tmpl.replace(/\/+$/, "") + "/" + logNo;
    return base + (base.includes("?") ? "&" : "?") + "t=" + t;
  }
  return "https://m.blog.naver.com/" + BLOG_ID + "/" + logNo + "?t=" + t;
}

// ------------------------------------------------------------------ 공용 유틸

function flat(s) {
  return String(s == null ? "" : s).replace(/\s+/g, "");
}

function normTitle(s) {
  return String(s == null ? "" : s).replace(/["'“”‘’\s\u00a0]+/g, "").trim();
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
    fs.appendFileSync(path.join(LOG_DIR, "fix_source_quotation.log"), line + "\n", "utf8");
  } catch (e) {}
}

async function shot(page, name) {
  try {
    ensureLogDir();
    const file = path.join(LOG_DIR, name.replace(/\.png$/, "") + ".png");
    await page.screenshot({ path: file });
    event("SHOT", file);
  } catch (e) {}
}

// ------------------------------------------------------------------ 셀렉터 (replace_dup_sc2.mjs / publish_sc_queue.mjs 실측값)

const S = {
  editorFrame: ["#mainFrame", 'iframe[name="mainFrame"]', 'iframe[title*="에디터"]', "iframe#se2_iframe"],
  title: ["[data-a11y-title='제목']", ".se-documentTitle .se-text-paragraph", ".se-placeholder.__se_placeholder.se-fs32"],
  bodyModule: ["[data-a11y-title='본문']", ".se-component.se-text .se-text-paragraph", ".se-component-content .se-text-paragraph", ".se-module.se-module-text"],
  publishOpen: ["button[data-click-area='tpb.publish']", "button[class*='publish_btn']"],
  publishLayer: ["div[class*='layer_publish']", "[class*='layer_publish']", "[class*='publish_layer']"],
  categoryOpen: ["button[data-click-area='tpb*i.category']", "button[aria-label='카테고리 목록 버튼']", "button[class*='selectbox_button']"],
  publishConfirm: ["button[data-testid='seOnePublishBtn']", "button[data-click-area='tpb*i.publish']", "button[class*='confirm_btn']"],
  helpClose: ["button.se-help-panel-close-button", "[class*='se-help-panel'] button[class*='close']"],
  draftCancel: [".se-popup-button-cancel", ".se-popup-button.se-popup-button-cancel", ".se-popup-container button.se-popup-button-cancel"],
  ogLink: [".se-oglink", ".se-component.se-oglink", "[class*='se-oglink']"],
};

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
  const deadline = Date.now() + (timeoutMs == null ? T(25000) : timeoutMs);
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

async function gotoPage(page, url) {
  event("NAV", "opening " + url);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(35000) }).catch((e) => {
    event("WARN", "goto 오류(계속 진행): " + shortErr(e));
  });
  await sleep(T(1200));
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
        document.querySelectorAll("[data-fsq-click]").forEach((x) => x.removeAttribute("data-fsq-click"));
        hits[0].el.setAttribute("data-fsq-click", "1");
        return { label: hits[0].lb, count: hits.length };
      },
      { src: src, flags: flags || "i", maxLen: o.maxLen || 30, excludeSrc: o.excludeSrc || "", preferBottom: !!o.preferBottom }
    );
  } catch (e) {
    return null;
  }
  if (!found) return null;
  const loc = frame.locator("[data-fsq-click='1']").first();
  const ok = await clickLoc(loc, T(4000));
  return ok ? found : null;
}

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

// 발행/수정 패널은 에디터 프레임 안에 열릴 수도, 같은 페이지의 최상위 문서에 열릴 수도 있다
// (PostUpdateForm.naver 는 최상위 문서가 에디터, 폴백 경로는 iframe#mainFrame).
// 저장 단계 전체를 '패널이 실제로 열린 프레임' 기준으로 처리하도록 후보를 순서대로 본다.
function scopeFrames(page, frame) {
  const out = [];
  try {
    if (frame) out.push(frame);
  } catch (e) {}
  try {
    const mf = page.mainFrame();
    if (mf && out.indexOf(mf) < 0) out.push(mf);
  } catch (e) {}
  try {
    for (const f of page.frames()) if (out.indexOf(f) < 0) out.push(f);
  } catch (e) {}
  return out;
}

async function panelOpenIn(page, frame) {
  for (const f of scopeFrames(page, frame)) {
    try {
      if (await layerOpen(f)) return f;
    } catch (e) {}
  }
  return null;
}

async function panelReadyIn(page, frame) {
  for (const f of scopeFrames(page, frame)) {
    try {
      if (await layerOpen(f)) return f;
    } catch (e) {}
    try {
      const cat = await firstVisible(f, S.categoryOpen, 0);
      if (cat) return f;
    } catch (e) {}
  }
  return null;
}

async function openPublishPanel(page, frame) {
  let pf0 = await panelOpenIn(page, frame);
  if (pf0) return pf0;
  const scopes = scopeFrames(page, frame);
  // 1) 실측 셀렉터(tpb.publish / publish_btn) 우선
  for (const scope of scopes) {
    let opener = null;
    try {
      opener = await firstVisible(scope, S.publishOpen, 0);
    } catch (e) {
      opener = null;
    }
    if (opener) {
      await clickLoc(opener.loc, T(6000));
      await sleep(1000);
      const pf = await panelOpenIn(page, frame);
      if (pf) return pf;
    }
  }
  // 2) 화면 글자가 '발행/수정' 인 보이는 버튼 클릭 (여러 프레임·여러 후보 순서대로)
  for (const scope of scopes) {
    try {
      const tagged = await scope.evaluate(() => {
        document.querySelectorAll("[data-fsq-pubopen]").forEach((e) => e.removeAttribute("data-fsq-pubopen"));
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
        hits[0].b.setAttribute("data-fsq-pubopen", "1");
        return true;
      });
      if (tagged) {
        const loc = scope.locator("[data-fsq-pubopen='1']").first();
        await clickLoc(loc, T(6000));
        await sleep(1200);
        const pf = await panelOpenIn(page, frame);
        if (pf) return pf;
      }
    } catch (e) {}
  }
  // 3) 라벨 폴백
  for (const scope of scopes) {
    try {
      const c = await clickByLabel(scope, "^(발행|발행하기|수정|수정하기)$", "i", { maxLen: 10, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정" });
      if (c) {
        event("PANEL", "opened via label fallback: " + c.label);
        await sleep(900);
        const pf = await panelOpenIn(page, frame);
        if (pf) return pf;
      }
    } catch (e) {}
  }
  const deadline = Date.now() + T(15000);
  while (Date.now() < deadline) {
    const pf = await panelReadyIn(page, frame);
    if (pf) {
      await sleep(600);
      return pf;
    }
    await sleep(250);
  }
  try {
    await shot(page, "fix_source_quotation_panel_not_opened");
  } catch (e) {}
  throw new StageError("publish-panel", "발행/수정 설정 패널(layer_publish)이 열리지 않았습니다.", EXIT.SAFE_STOP);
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

// 전체공개 설정 — 바꾸지 않고 읽기만 한다. 해제(false)가 확인되면 저장을 중단한다.
async function readPublicVisibility(frame) {
  try {
    return await frame.evaluate(() => {
      const el = document.querySelector("#open_public");
      if (el) {
        const checked = el.checked === true || el.getAttribute("aria-checked") === "true";
        return { found: true, checked: checked, via: "#open_public" };
      }
      const nodes = Array.from(document.querySelectorAll("label, button, [role='radio'], span"));
      for (const n of nodes) {
        const r = n.getBoundingClientRect();
        const cs = getComputedStyle(n);
        if (r.width < 2 || r.height < 2 || cs.display === "none" || cs.visibility === "hidden") continue;
        const t = String(n.innerText || "").replace(/\s+/g, " ").trim();
        if (t !== "전체공개") continue;
        const aria = n.getAttribute("aria-checked");
        const inp = n.querySelector ? n.querySelector("input[type='radio'], input[type='checkbox']") : null;
        const cls = String(n.className || "");
        let checked = null;
        if (aria === "true") checked = true;
        else if (aria === "false") checked = false;
        else if (inp) checked = inp.checked === true;
        else if (/(^|\s)(is-)?(active|selected|checked|on)(\s|$)/i.test(cls)) checked = true;
        return { found: true, checked: checked, via: "전체공개 label" };
      }
      return { found: false, checked: null, via: "" };
    });
  } catch (e) {
    return { found: false, checked: null, via: "", error: shortErr(e) };
  }
}

// ------------------------------------------------------------------ '기준과 출처' 문단 HTML (발행기와 동일한 스타일)

function quoteLinesFromText(text) {
  const ZW = /[\u200b-\u200d\ufeff]/g;
  return String(text == null ? "" : text)
    .replace(ZW, "")
    .replace(/\u00a0/g, " ")
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter((ln) => ln.length > 0);
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// 인용구로 내보내면 SmartEditor ONE 이 se-quotation 컴포넌트로 감싸버린다 → 일반 문단(<p>)으로 만든다.
// 주의: 배경색·테두리(border/background)가 있는 <p> 는 SE ONE 이 한칸짜리 표(se-table) 박스로 바꿔버리므로
//       border 를 넣지 않고 글자색·크기·행간만으로 차분하게 만든다 (새 발행 글의 sourceParagraphHtml 과 동일).
function sourceParagraphHtmlFromLines(lines) {
  const list = (lines || []).map((s) => String(s).trim()).filter((s) => s.length > 0);
  if (!list.length) return "";
  return (
    '<p style="margin:26px 0 8px 0;color:#6b7280;font-size:13px;line-height:1.65;">' +
    '<strong style="color:#4b5563;">' +
    escHtml(list[0]) +
    "</strong>" +
    (list.length > 1 ? "<br>" + list.slice(1).map(escHtml).join("<br>") : "") +
    "</p>"
  );
}

function cleanSourceLine(s) {
  let out = String(s == null ? "" : s);
  // 긴 URL(참고 링크)은 화면에서 뺀다 — 기관·문서 이름과 확인일은 원문 그대로 남겨 추적 가능하게 둔다.
  out = out.replace(/[(<]?\s*(?:https?:\/\/|www\.)[^\s)>]+\)?/gi, " ");
  out = out.replace(/\s+/g, " ");
  out = out.replace(/\s+,/g, ",").replace(/,\s*,+/g, ",");
  out = out.replace(/^[\s,·|-]+|[\s,·|-]+$/g, "");
  return out.trim();
}

// SmartEditor ONE 편집 화면에만 있는 빈 입력 안내 문구(플레이스홀더).
// 인용구 출처 칸(.se-cite)의 "출처 입력" 이 편집 화면 innerText 에 섞여 들어와
// 공개(m.blog.naver.com) 페이지와 정확히 +5자(출처입력 4자 + join 쉼표 1자)가 어긋났다 (2026-12-24 실측 9편 전부 +5).
// 빈 안내 문구 "그 자체"인 줄만 버리고, "출처: OO" 처럼 실제 출처를 담은 줄은 절대 건드리지 않는다.
const PLACEHOLDER_LINE_RE = /^출처를?\s*입력(?:하세요|해\s*주세요|해주세요)?[.…]?$/;
function isPlaceholderLine(s) {
  const t = String(s == null ? "" : s).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  return !!t && PLACEHOLDER_LINE_RE.test(t);
}

// 화면에는 차분하고 짧은 블록 하나로: 헤더(■ 제거) + 출처 1줄 + 확인일 1줄 (최대 3줄, 긴 URL 없음).
function buildExpectedFromLines(lines) {
  const cleaned = (lines || [])
    .map((s) => String(s).trim())
    .filter((s) => s.length > 0 && !isPlaceholderLine(s));
  if (!cleaned.length) return null;
  const head = cleanSourceLine(cleaned[0]).replace(/^■\s*/, "").trim();
  const rest = cleaned
    .slice(1)
    .map(cleanSourceLine)
    .filter((s) => s.length > 0);
  const isDate = (s) => /^(확인일|기준일|조회일)/.test(s) || s.indexOf("확인일") >= 0;
  const dateLines = rest.filter(isDate);
  const srcLines = rest.filter((s) => !isDate(s));
  const outLines = [head];
  if (srcLines.length) outLines.push(srcLines.join(", "));
  if (dateLines.length) outLines.push(dateLines.join(" · "));
  return {
    lines: outLines,
    head: head,
    flat: flat(outLines.join("")),
    html: sourceParagraphHtmlFromLines(outLines),
    plain: outLines.join("\n"),
  };
}

// ------------------------------------------------------------------ 에디터 스냅샷 / 검증

function sigOf(c) {
  return String(c.type) + "|" + String(c.flat) + "|" + ((c.hrefs || []).slice().sort().join(","));
}

function listSig(snap, skipIdx) {
  return snap.comps
    .filter((c, i) => i !== skipIdx)
    .map(sigOf)
    .join("\u0001");
}

function makeSnapshot(titleText, compsRaw) {
  const comps = (compsRaw || []).map((c, i) => ({
    i: i,
    type: c.type,
    isOg: !!c.isOg,
    flat: String(c.flat || ""),
    text: String(c.text != null ? c.text : String(c.flat || "").slice(0, 120)),
    hrefs: c.hrefs || [],
    lines: c.lines || [],
    hasSource: String(c.flat || "").indexOf("기준과출처") >= 0,
  }));
  return {
    ok: true,
    titleText: String(titleText || ""),
    compCount: comps.length,
    comps: comps,
    quotationCount: comps.filter((x) => x.type === "quotation").length,
    ogIdxs: comps.filter((x) => x.isOg).map((x) => x.i),
    ogHrefs: comps.filter((x) => x.isOg).map((x) => x.hrefs),
    sourceIdxs: comps.filter((x) => x.hasSource).map((x) => x.i),
    sourceQuotIdxs: comps.filter((x) => x.hasSource && x.type === "quotation").map((x) => x.i),
    bodyLen: comps.reduce((a, x) => a + x.flat.length, 0),
  };
}

// 에디터 화면에는 공개 페이지에 없는 안내 문구(플레이스홀더)가 섞여 있다.
//   예: 인용구 출처 칸(.se-cite)의 "출처 입력" (span.se-placeholder 등) → 공개 페이지에는 없음
//   → 스냅샷 텍스트는 복제본(cloneNode)에서 플레이스홀더·빈 출처 칸을 걷어낸 뒤 읽는다.
//   rawText·flatText·lines·titleText 모두 같은 기준(정리된 텍스트)이라 sigOf/verifyConverted 도 일관된다.
async function editorSnapshot(frame) {
  try {
    const raw = await frame.evaluate(() => {
      const ZW = /[\u200b-\u200d\ufeff]/g;
      const PH_SEL = ".se-placeholder, .__se_placeholder, .se-blind, [aria-hidden=\"true\"]";
      const CITE_SEL = ".se-cite, .se-quotation-cite";
      const PH_LINE_RE = /^출처를?\s*입력(?:하세요|해\s*주세요|해주세요)?[.…]?$/;
      const BLOCK_TAG = /^(P|DIV|BLOCKQUOTE|LI|UL|OL|H[1-6]|TR|TD|TH|TABLE|SECTION|ARTICLE|FIGURE|FIGCAPTION|CITE|PRE)$/;
      // 실제 SE ONE 편집 화면에는 컴포넌트마다 컨텍스트 툴바(위치이동·삭제 등 버튼 글자)와
      // 문서 제목 편집 컨트롤(위치이동·제목 배경·사진 삭제·취소·확인)이 DOM 안에 함께 들어 있다.
      // (2026-12-24 실측 [EDITOR] 로그: 제목 텍스트에 '위치이동제목 배경 사진 삭제 취소확인' 이 섞여 들어옴 · 실제 덤프의
      //  title 도구 버튼은 .se-documentTitle 바깥/안의 여러 래퍼(se-title-toolbar 등)에 흩어져 있어 class 에 toolbar 가 없는 것도 있다)
      // 툴바·제목 UI 컨트롤은 본문 내용이 아니므로 스냅샷 텍스트에서 통째로 뺀다 — 편집 전후 비교·줄 추출이 UI 글자에 흔들리지 않게.
      const UI_SEL =
        ".se-component-toolbar, [class*='context-toolbar'], [class*='component-toolbar'], .__se-toolbar-slot, [class*='toolbar-slot'], [class*='se-toolbar'], [class*='toolbar'], [class*='property-toolbar']";
      // 문서 제목(.se-documentTitle / .se-title-text) 안의 편집 UI 컨트롤 — 버튼·툴바·알려진 라벨
      const TITLE_UI_SEL = "button, [role='button'], [class*='button'], [class*='toolbar'], [class*='control'], .__edge-area";
      const TITLE_UI_LABEL_RE = /^(위치이동|제목\s*배경|사진\s*삭제|취소|확인|삭제)$/;
      // 플레이스홀더(.se-placeholder 등)와, 내용이 플레이스홀더뿐이라 비어 버린 출처 칸(.se-cite), 컴포넌트 툴바를 뺀 복제본.
      const cleanClone = (el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll(PH_SEL).forEach((n) => n.remove());
        clone.querySelectorAll(UI_SEL).forEach((n) => n.remove());
        clone.querySelectorAll(CITE_SEL).forEach((n) => {
          const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          if (t.length === 0 || PH_LINE_RE.test(t)) n.remove();
        });
        return clone;
      };
      // 문서 제목 전용 정리: 제목 편집 UI 컨트롤(버튼·툴바·'취소/확인' 같은 라벨 잎 노드)을 제거한 복제본.
      // 실제 덤프에서 제목 텍스트가 "...제목\n위치이동제목 배경 사진 삭제\n취소확인" 으로 오염돼 클릭 직후 비교가 거짓 양성으로 실패했다.
      const cleanTitleClone = (el) => {
        const clone = cleanClone(el);
        clone.querySelectorAll(TITLE_UI_SEL).forEach((n) => n.remove());
        Array.from(clone.querySelectorAll("*")).forEach((n) => {
          if (n.children && n.children.length > 0) return;
          const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          if (t.length > 0 && TITLE_UI_LABEL_RE.test(t)) n.remove();
        });
        return clone;
      };
      // 문서에 붙어 있지 않은 복제본은 innerText 가 textContent 처럼 동작하므로,
      // 문단·<br> 경계를 줄바꿈으로 살려 원래 innerText 와 같은 텍스트를 만든다.
      const nodeText = (root) => {
        let out = "";
        const walk = (n) => {
          if (n.nodeType === 3) {
            out += String(n.nodeValue || "");
            return;
          }
          if (n.nodeType !== 1) return;
          const tag = String(n.tagName || "").toUpperCase();
          if (tag === "BR") {
            out += "\n";
            return;
          }
          if (tag === "SCRIPT" || tag === "STYLE") return;
          const block = BLOCK_TAG.test(tag);
          if (block && out && !/\n$/.test(out)) out += "\n";
          for (let ch = n.firstChild; ch; ch = ch.nextSibling) walk(ch);
          if (block && out && !/\n$/.test(out)) out += "\n";
        };
        walk(root);
        return out.replace(/\n{2,}/g, "\n").replace(/^\n+|\n+$/g, "");
      };
      const cleanText = (el) => String(nodeText(cleanClone(el)) || "").replace(ZW, "");
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const ogSel = ".se-oglink, [class*='se-oglink']";
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const list = comps.map((c, i) => {
        let type = "other";
        if (c.classList.contains("se-quotation")) type = "quotation";
        else if (c.classList.contains("se-text")) type = "text";
        else if (c.matches && c.matches(ogSel)) type = "oglink";
        else if (c.classList.contains("se-table")) type = "table";
        else if (c.classList.contains("se-image")) type = "image";
        else if (c.classList.contains("se-video")) type = "video";
        else if (c.classList.contains("se-document")) type = "document";
        const isOg = (c.matches && c.matches(ogSel)) || !!c.querySelector(ogSel) || (!c.classList.contains("se-text") && !!c.querySelector("a[href*='naver.me']"));
        const rawText = cleanText(c);
        const flatText = rawText.replace(/\s+/g, "");
        const hrefs = Array.from(c.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || ""));
        const pEls = Array.from(c.querySelectorAll(".se-text-paragraph"));
        const lines = [];
        if (pEls.length) {
          pEls.forEach((p) => {
            String(cleanText(p))
              .split(/\r?\n/)
              .forEach((ln) => {
                const v = ln.replace(/\u00a0/g, " ").trim();
                if (v.length > 0 && !PH_LINE_RE.test(v)) lines.push(v);
              });
          });
        } else {
          rawText
            .split(/\n+/)
            .map((s) => s.trim())
            .filter((s) => s.length > 0 && !PH_LINE_RE.test(s))
            .forEach((s) => lines.push(s));
        }
        return {
          type: type,
          isOg: !!isOg,
          flat: flatText,
          text: String(rawText).replace(/\s+/g, " ").trim().slice(0, 120),
          hrefs: hrefs.slice(0, 8),
          lines: lines.slice(0, 30),
        };
      });
      const titleEl = document.querySelector(".se-documentTitle, [data-a11y-title='제목']");
      const titleText = titleEl ? String(nodeText(cleanTitleClone(titleEl)) || "").replace(ZW, "").trim() : "";
      return { titleText: titleText, comps: list };
    });
    return makeSnapshot(raw.titleText, raw.comps);
  } catch (e) {
    return { ok: false, error: shortErr(e) };
  }
}

// 교체 후 '기준과 출처' 가 대상 자리(i0)에 일반 문단으로 들어왔는지 길이(한 줄=1, 줄이 나뉘면 2~3)
function describeLandedGroup(after, i0, expectedFlat) {
  if (i0 == null || i0 < 0 || i0 >= after.compCount) return { ok: false, why: "대상 위치에 컴포넌트 없음" };
  let acc = "";
  for (let k = 0; k < 6 && i0 + k < after.compCount; k++) {
    const c = after.comps[i0 + k];
    if (c.type !== "text") break;
    acc += c.flat;
    if (acc === expectedFlat) return { ok: true, len: k + 1 };
    if (acc.length > expectedFlat.length) break;
  }
  return { ok: false, why: "대상 위치(i0=" + i0 + ")에 기준과 출처 문단이 확인되지 않음 (type=" + (after.comps[i0] ? after.comps[i0].type : "?") + ")" };
}

// 비교용 시퀀스: 대상 자리(skipStart..skipStart+skipLen-1)를 뺀 컴포넌트 서명.
// SmartEditor 는 문서 끝에 빈 문단 컴포넌트를 하나 두는 경우가 있고, 새 문단을 넣을 때 그 빈 문단을
// 그대로 쓰면 끝의 빈 문단 하나가 사라진다(8→7). 그래서 끝쪽의 빈 'text' 컴포넌트는 비교에서 뺀다.
function coreSeq(snap, skipStart, skipLen) {
  const arr = [];
  for (let i = 0; i < snap.compCount; i++) {
    if (i >= skipStart && i < skipStart + skipLen) continue;
    arr.push(snap.comps[i]);
  }
  while (arr.length && arr[arr.length - 1].type === "text" && arr[arr.length - 1].flat.length === 0) arr.pop();
  return arr.map(sigOf).join("\u0001");
}

function verifyConverted(before, after, expected, opts) {
  const probs = [];
  if (!before || !before.ok || !after || !after.ok) return ["스냅샷 실패"];
  if (normTitle(before.titleText) !== normTitle(after.titleText)) probs.push("제목이 바뀜");
  if (after.quotationCount !== before.quotationCount - 1) probs.push("인용구 수가 " + after.quotationCount + " (기대 " + (before.quotationCount - 1) + ")");
  if ((after.ogIdxs || []).length !== (before.ogIdxs || []).length) probs.push("OG 카드 수 " + (after.ogIdxs || []).length + "/" + (before.ogIdxs || []).length);
  const ogSig = (s) => (s.ogHrefs || []).map((h) => h.slice().sort().join(",")).join("||");
  if (ogSig(after) !== ogSig(before)) probs.push("OG 카드 링크가 바뀜");
  if (after.sourceQuotIdxs.length) probs.push("아직 인용구 안에 기준과 출처가 남음 x" + after.sourceQuotIdxs.length);
  const i0 = before.sourceQuotIdxs[0];
  // 형식 변환(인용구 → 본문)은 원문 첫 줄의 '■ ' 를 그대로 남길 수 있다 → 허용 변형에 추가한다.
  const variants = [expected.flat];
  if (opts && opts.allowConvertedMark) variants.push("■" + expected.flat);
  const g = describeLandedGroupAny(after, i0, variants);
  if (!g.ok) return probs.concat([g.why]);
  const seqBefore = coreSeq(before, i0, 1);
  const seqAfter = coreSeq(after, i0, g.len);
  if (seqBefore !== seqAfter) probs.push("다른 컴포넌트 내용이 바뀜");
  return probs;
}

// i0 자리부터 연속된 text 컴포넌트의 flat 합이 허용 변형 중 하나와 같은지 (인용구→본문 변환 결과 검증용)
function describeLandedGroupAny(after, i0, variants) {
  const wanted = (variants || []).filter((s) => typeof s === "string" && s.length > 0);
  if (!wanted.length) return { ok: false, why: "허용 텍스트 없음" };
  if (i0 == null || i0 < 0 || i0 >= after.compCount) return { ok: false, why: "대상 위치에 컴포넌트 없음" };
  const maxLen = Math.max.apply(null, wanted.map((s) => s.length));
  let acc = "";
  for (let k = 0; k < 6 && i0 + k < after.compCount; k++) {
    const c = after.comps[i0 + k];
    if (c.type !== "text") break;
    acc += c.flat;
    if (wanted.indexOf(acc) >= 0) return { ok: true, len: k + 1, flat: acc };
    if (acc.length > maxLen) break;
  }
  return { ok: false, why: "대상 위치(i0=" + i0 + ")에 기준과 출처 문단이 확인되지 않음 (type=" + (after.comps[i0] ? after.comps[i0].type : "?") + ")" };
}

function sameSnapshot(a, b) {
  if (!a || !b || !a.ok || !b.ok) return false;
  if (normTitle(a.titleText) !== normTitle(b.titleText)) return false;
  if (a.compCount !== b.compCount) return false;
  for (let i = 0; i < a.compCount; i++) {
    if (a.comps[i].type !== b.comps[i].type) return false;
    if (a.comps[i].flat !== b.comps[i].flat) return false;
    if (String(a.comps[i].hrefs.slice().sort().join(",")) !== String(b.comps[i].hrefs.slice().sort().join(","))) return false;
  }
  return true;
}

// 제로폭 문자·공백만 다른 평문을 "같은 글"로 보기 위한 정규화
function normFlatText(s) {
  return String(s == null ? "" : s)
    .replace(/[\u200b-\u200d\ufeff\u00a0]/g, "")
    .replace(/\s+/g, "");
}

// 두 스냅샷의 "구조적 내용" 차이 (제목 · 컴포넌트 수/종류/글자/링크 · 인용구 수 · OG 카드).
// 클릭·키 입력 직후에는 SE ONE 이 선택 표시·툴바·제목 편집 컨트롤 같은 UI만 바꾸는 일이 잦다.
// 그런 UI/공백/제로폭 문자 변화는 여기서 걸리지 않으므로 "실제 내용이 바뀐 경우"만 잡아낸다.
function structuralDiff(a, b) {
  const out = [];
  if (!a || !b || !a.ok || !b.ok) return ["스냅샷 실패"];
  if (normTitle(a.titleText) !== normTitle(b.titleText)) {
    out.push(
      "제목 변화: \"" + String(a.titleText || "").replace(/\s+/g, " ").slice(0, 40) + "\" → \"" + String(b.titleText || "").replace(/\s+/g, " ").slice(0, 40) + "\""
    );
  }
  if (a.compCount !== b.compCount) out.push("컴포넌트 수 " + a.compCount + "→" + b.compCount);
  const n = Math.min(a.compCount || 0, b.compCount || 0);
  for (let i = 0; i < n; i++) {
    const x = a.comps[i];
    const y = b.comps[i];
    if (x.type !== y.type) out.push("idx " + i + " 종류 " + x.type + "→" + y.type);
    const fx = normFlatText(x.flat);
    const fy = normFlatText(y.flat);
    if (fx !== fy) {
      let d = 0;
      const m = Math.min(fx.length, fy.length);
      while (d < m && fx[d] === fy[d]) d += 1;
      out.push(
        "idx " + i + " 텍스트 변화 (" + fx.length + "→" + fy.length + "자, 위치 " + d + "): \"" +
          fx.slice(Math.max(0, d - 10), d + 24) + "\" → \"" + fy.slice(Math.max(0, d - 10), d + 24) + "\""
      );
    }
    if ((x.hrefs || []).slice().sort().join(",") !== (y.hrefs || []).slice().sort().join(",")) out.push("idx " + i + " 링크 변화");
  }
  if (a.quotationCount !== b.quotationCount) out.push("인용구 수 " + a.quotationCount + "→" + b.quotationCount);
  const ogSig = (s) => (s.ogHrefs || []).map((h) => h.slice().sort().join(",")).join("||");
  if (ogSig(a) !== ogSig(b)) out.push("OG 카드 링크 변화");
  return out;
}

// 제목·다른 컴포넌트·인용구 수·OG 가 모두 그대로이고 i0 컴포넌트의 글자만 다른가
function diffIsOnlyCompTextChange(a, b, i0) {
  if (!a || !b || !a.ok || !b.ok) return false;
  if (normTitle(a.titleText) !== normTitle(b.titleText)) return false;
  if (a.compCount !== b.compCount) return false;
  if (a.quotationCount !== b.quotationCount) return false;
  const ogSig = (s) => (s.ogHrefs || []).map((h) => h.slice().sort().join(",")).join("||");
  if (ogSig(a) !== ogSig(b)) return false;
  for (let k = 0; k < a.compCount; k++) {
    if (k === i0) continue;
    const x = a.comps[k];
    const y = b.comps[k];
    if (x.type !== y.type) return false;
    if (normFlatText(x.flat) !== normFlatText(y.flat)) return false;
    if ((x.hrefs || []).slice().sort().join(",") !== (y.hrefs || []).slice().sort().join(",")) return false;
  }
  return true;
}

// ------------------------------------------------------------------ 공개(모바일) 페이지 분석 / 확인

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

function htmlToFlatText(seg) {
  return String(seg || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, "");
}

function analyzeMobileHtml(html) {
  const src = String(html || "");
  const re = /<div\b[^>]*class="(se-component(?:\s+[^"]+)?)"/g;
  const marks = [];
  let m;
  while ((m = re.exec(src))) marks.push({ at: m.index, classes: m[1] });
  const comps = marks.map((mk, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].at : src.length;
    const seg = src.slice(mk.at, end);
    const tokens = mk.classes.split(/\s+/).filter(Boolean);
    let type = "other";
    for (const t of tokens) {
      if (t === "se-component" || /^se-l-/.test(t)) continue;
      type = t;
      break;
    }
    const flatText = htmlToFlatText(seg);
    return { type: type, flat: flatText, hasSource: flatText.indexOf("기준과출처") >= 0 };
  });
  const quotations = comps.filter((c) => c.type === "se-quotation");
  const srcQuot = quotations.filter((c) => c.hasSource);
  const srcOther = comps.filter((c) => c.type !== "se-quotation" && c.hasSource);
  const ogs = comps.filter((c) => c.type === "se-oglink");
  const sourceComps = srcQuot.concat(srcOther);
  const sourceFlat = sourceComps.map((c) => c.flat).join("");
  const normalSourceFlat = sourceFlat.replace(/■/g, "");
  return {
    compCount: comps.length,
    quotationCount: quotations.length,
    ogCount: ogs.length,
    ogSig: ogs.map((c) => c.flat).join("||"),
    sourceQuotationCount: srcQuot.length,
    sourceOtherCount: srcOther.length,
    sourceTypes: sourceComps.map((c) => c.type),
    hasSourceText: comps.some((c) => c.hasSource),
    sourceFlat: sourceFlat,
    normalSourceFlat: normalSourceFlat,
    sourceHasSymbol: sourceCompHas(sourceComps, "■"),
    sourceHasConfirmDate: sourceFlat.indexOf("확인일") >= 0,
  };
}

function sourceCompHas(list, ch) {
  for (const c of list || []) if (String(c.flat || "").indexOf(ch) >= 0) return true;
  return false;
}

function liveStateFromMetrics(an) {
  if (!an) return "UNKNOWN";
  if (an.sourceQuotationCount > 0) return "NEEDS_FIX";
  if (an.sourceOtherCount > 0) return "ALREADY_FIXED";
  return "UNKNOWN";
}

function liveFixedProblems(an, beforeLive, expectKeyword, title) {
  const p = [];
  if (an.sourceQuotationCount !== 0) p.push("se-quotation 안에 기준과 출처가 남아 있음 x" + an.sourceQuotationCount);
  if (an.sourceOtherCount !== 1) p.push("인용구 밖 기준과 출처 컴포넌트 수 " + an.sourceOtherCount);
  if (an.sourceHasSymbol) p.push("■ 기호가 공개 페이지에 남아 있음");
  if (!an.sourceHasConfirmDate) p.push("확인일 줄 누락");
  if (beforeLive) {
    if (an.quotationCount !== beforeLive.quotationCount - 1) p.push("인용구 수 " + an.quotationCount + " (이전 " + beforeLive.quotationCount + ")");
    if (an.ogCount !== beforeLive.ogCount) p.push("OG 카드 수 " + an.ogCount + " (이전 " + beforeLive.ogCount + ")");
    if (an.ogSig !== beforeLive.ogSig) p.push("OG 카드 내용이 바뀜");
  }
  if (expectKeyword && normTitle(title).indexOf(normTitle(expectKeyword)) < 0) p.push("제목 키워드 누락: " + expectKeyword);
  return p;
}

async function fetchMobilePage(logNo) {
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
  let title = "";
  try {
    const metas = html.match(/<meta\b[^>]*>/gi) || [];
    for (const tag of metas) {
      if (/property\s*=\s*["']og:title["']/i.test(tag) || /name\s*=\s*["']og:title["']/i.test(tag)) {
        const cm = tag.match(/content\s*=\s*["']([\s\S]*?)["']/i);
        if (cm) {
          title = decodeHtmlEntities(cm[1]).trim();
          break;
        }
      }
    }
  } catch (e) {}
  if (!title) {
    const tm = html.match(/<title>([\s\S]*?)<\/title>/i);
    if (tm) title = decodeHtmlEntities(tm[1]).replace(/\s*:\s*네이버\s*블로그\s*$/i, "").trim();
  }
  return { url: url, html: html, title: title };
}

async function precheckLive(logNo) {
  let lastErr = null;
  let last = null;
  for (let i = 0; i < 3; i++) {
    try {
      last = await fetchMobilePage(logNo);
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      if (i < 2) await sleep(T(1500));
    }
  }
  if (lastErr || !last) return { state: "ERROR", error: shortErr(lastErr) };
  const an = analyzeMobileHtml(last.html);
  return { state: liveStateFromMetrics(an), metrics: an, title: last.title };
}

async function tryVerifyLiveFixed(logNo, beforeLive, expectKeyword, attempts) {
  const maxTry = attempts == null ? 20 : attempts;
  let last = null;
  let lastProbs = [];
  for (let i = 0; i < maxTry; i++) {
    try {
      const meta = await fetchMobilePage(logNo);
      const an = analyzeMobileHtml(meta.html);
      const probs = liveFixedProblems(an, beforeLive, expectKeyword, meta.title);
      last = { meta: meta, an: an };
      lastProbs = probs;
      event("LIVE", logNo + " try=" + (i + 1) + " problems=" + (probs.length ? probs.join(" ; ") : "none") + " type=" + an.sourceTypes.join(","));
      if (!probs.length) return { ok: true, metrics: an, title: meta.title };
    } catch (e) {
      event("WARN", "live verify " + logNo + " 오류: " + shortErr(e));
    }
    if (i + 1 < maxTry) await sleep(T(2500));
  }
  return { ok: false, metrics: last ? last.an : null, problems: lastProbs };
}

// ------------------------------------------------------------------ 에디터 조작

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

// 대상 인용구(기준과 출처를 담은 se-quotation 1개)의 텍스트 전체를 선택한다.
// 인용구 출처 칸(.se-cite)의 플레이스홀더("출처 입력" 등)는 공개 페이지에 없는 편집 화면 전용 문구라
// 선택 범위·문자 수·대상 판별에서 모두 뺀다 (2026-12-24 +5자 버그).
async function selectQuoteText(frame) {
  try {
    return await frame.evaluate(() => {
      const ZW = /[\u200b-\u200d\ufeff]/g;
      const PH_SEL = ".se-placeholder, .__se_placeholder, .se-blind, [aria-hidden=\"true\"]";
      const CITE_SEL = ".se-cite, .se-quotation-cite";
      const PH_LINE_RE = /^출처를?\s*입력(?:하세요|해\s*주세요|해주세요)?[.…]?$/;
      // 플레이스홀더와, 내용이 플레이스홀더뿐이라 비어 버린 출처 칸을 뺀 복제본
      const cleanClone = (el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll(PH_SEL).forEach((n) => n.remove());
        clone.querySelectorAll(CITE_SEL).forEach((n) => {
          const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          if (t.length === 0 || PH_LINE_RE.test(t)) n.remove();
        });
        return clone;
      };
      const cleanFlat = (el) => String(cleanClone(el).textContent || "").replace(ZW, "").replace(/\s+/g, "");
      document.querySelectorAll("[data-fsq='1']").forEach((e) => e.removeAttribute("data-fsq"));
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const hits = comps.filter(
        (c) => (c.classList.contains("se-quotation") || !!c.querySelector(".se-quotation-container")) && cleanFlat(c).replace(ZW, "").indexOf("기준과출처") >= 0
      );
      if (hits.length !== 1) return { ok: false, reason: "quotation-count=" + hits.length };
      const c = hits[0];
      c.setAttribute("data-fsq", "1");
      const ed = c.querySelector("[contenteditable='true']") || (c.closest && c.closest("[contenteditable='true']")) || null;
      if (!ed) return { ok: false, reason: "no-contenteditable" };
      try {
        ed.focus({ preventScroll: true });
      } catch (e) {}
      const inSkipped = (node) => {
        const el = node.parentElement;
        if (!el || !el.closest) return false;
        if (el.closest(PH_SEL)) return true;
        const cite = el.closest(CITE_SEL);
        if (cite) {
          const t = String(cleanClone(cite).textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          return t.length === 0 || PH_LINE_RE.test(t);
        }
        return false;
      };
      const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      let skipped = 0;
      let n;
      while ((n = walker.nextNode())) {
        if (String(n.nodeValue || "").replace(ZW, "").length === 0) continue;
        if (inSkipped(n)) {
          skipped += 1;
          continue;
        }
        nodes.push(n);
      }
      if (!nodes.length) return { ok: false, reason: "no-text-nodes" };
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const range = document.createRange();
      range.setStart(first, 0);
      range.setEnd(last, last.nodeValue.length);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return {
        ok: true,
        chars: range.toString().length,
        inOneHost: ed.contains(range.commonAncestorContainer),
        collapsed: sel.isCollapsed,
        skipped: skipped,
      };
    });
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

// ------------------------------------------------------------------ 실제 SE ONE(무-contenteditable) 컴포넌트 교체 경로
//
// 2026-12-24 실 PC 로그: dry-run 9/9 통과, live 9/9 가 [select] no-contenteditable 로 중단.
//   → 실제 PostUpdateForm.naver 의 SmartEditor ONE 은 인용구 컴포넌트 안팎 어디에도
//     contenteditable="true" 속성을 두지 않는다(편집기는 클릭·키보드 이벤트를 자체 커서 모델로 처리).
//   → 그래서 contenteditable 이 없으면: 컴포넌트 클릭 → 컨텍스트 툴바 '삭제' (또는 선택 후 Delete,
//     또는 안쪽 글자 Backspace 소거 후 빈 인용구 Backspace) → 빈 문단 슬롯에 새 <p> 붙여넣기/입력.
//     모든 단계는 직후 스냅샷으로 확인하고, 어긋나면 Ctrl+Z 로 원복을 확인한 뒤 저장 없이 exit 7 + 진단 덤프.

// 대상 인용구(기준과 출처를 담은 se-quotation 정확히 1개)에 data-fsq='1' 표식을 붙인다.
async function markTargetQuote(frame) {
  try {
    return await frame.evaluate(() => {
      const ZW = /[\u200b-\u200d\ufeff]/g;
      const PH_SEL = ".se-placeholder, .__se_placeholder, .se-blind, [aria-hidden=\"true\"]";
      const CITE_SEL = ".se-cite, .se-quotation-cite";
      const PH_LINE_RE = /^출처를?\s*입력(?:하세요|해\s*주세요|해주세요)?[.…]?$/;
      const cleanClone = (el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll(PH_SEL).forEach((n) => n.remove());
        clone.querySelectorAll(CITE_SEL).forEach((n) => {
          const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          if (t.length === 0 || PH_LINE_RE.test(t)) n.remove();
        });
        return clone;
      };
      const cleanFlat = (el) => String(cleanClone(el).textContent || "").replace(ZW, "").replace(/\s+/g, "");
      document.querySelectorAll("[data-fsq='1']").forEach((e) => e.removeAttribute("data-fsq"));
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const hits = comps.filter(
        (c) => (c.classList.contains("se-quotation") || !!c.querySelector(".se-quotation-container")) && cleanFlat(c).indexOf("기준과출처") >= 0
      );
      if (hits.length !== 1) return { ok: false, reason: "quotation-count=" + hits.length };
      hits[0].setAttribute("data-fsq", "1");
      return { ok: true };
    });
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

// data-fsq 대상 인용구 주변의 편집 가능 상태를 읽는다 (로그·덤프용 + 경로 선택용).
async function quoteProbe(frame) {
  try {
    return await frame.evaluate(() => {
      const c = document.querySelector("[data-fsq='1']");
      const desc = (el) =>
        el
          ? {
              tag: el.tagName,
              cls: String(el.className || "").slice(0, 140),
              id: el.id || "",
              ce: el.getAttribute ? el.getAttribute("contenteditable") : null,
            }
          : null;
      const label = (el) =>
        String(el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 24);
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0" && el.getClientRects().length > 0;
      };
      if (!c) return { ok: false, reason: "no-target" };
      const ceIn = c.querySelectorAll("[contenteditable]").length;
      const ceTrueIn = c.querySelectorAll("[contenteditable='true']").length;
      let anc = null;
      for (let a = c.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        if (a.getAttribute && a.getAttribute("contenteditable") != null) {
          anc = desc(a);
          break;
        }
      }
      const btns = Array.from(c.querySelectorAll("button, a, [role='button'], [class*='delete']"))
        .filter(vis)
        .slice(0, 12)
        .map((b) => ({ t: label(b), cls: String(b.className || "").slice(0, 60) }));
      const active = document.activeElement;
      return {
        ok: true,
        compCls: String(c.className || "").slice(0, 140),
        compSelected: c.classList.contains("se-is-selected"),
        sectionSelected: !!c.querySelector(".se-is-selected"),
        isCE: !!c.isContentEditable,
        ceIn: ceIn,
        ceTrueIn: ceTrueIn,
        ancCE: anc,
        docCE: document.querySelectorAll("[contenteditable]").length,
        docCETrue: document.querySelectorAll("[contenteditable='true']").length,
        active: desc(active || document.body),
        activeInComp: !!(active && c.contains(active)),
        buttons: btns,
      };
    });
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

// 대상 인용구의 본문 문단(인용구 글자) 로케이터 — 출처 칸(.se-cite) 안의 문단(플레이스홀더 '출처 입력')은 제외.
async function quoteParagraphLocator(frame, which) {
  try {
    const l = frame.locator("[data-fsq='1'] .se-quote .se-text-paragraph, [data-fsq='1'] .se-module.se-module-text.se-quote .se-text-paragraph");
    if ((await l.count()) > 0) return which === "last" ? l.last() : l.first();
  } catch (e) {}
  const fb = frame.locator("[data-fsq='1'] .se-text-paragraph");
  return which === "last" ? fb.last() : fb.first();
}

// 대상 인용구 본문을 실제 마우스 클릭으로 눌러 편집 커서를 넣고, 컴포넌트에 hover 해 컨텍스트 툴바를 띄운다.
// (문서 내용은 바꾸지 않는다.)
async function activateQuote(page, frame) {
  try {
    const pLoc = await quoteParagraphLocator(frame, "first");
    let box = null;
    try {
      box = await pLoc.boundingBox({ timeout: T(2500) });
    } catch (e) {
      box = null;
    }
    let clicked = false;
    if (box && box.width > 4 && box.height > 2) {
      try {
        await pLoc.scrollIntoViewIfNeeded({ timeout: T(2000) });
      } catch (e) {}
      try {
        await pLoc.click({ position: { x: Math.max(2, Math.min(30, box.width / 2)), y: Math.max(2, Math.min(10, box.height / 2)) }, timeout: T(4000) });
        clicked = true;
      } catch (e) {}
    }
    if (!clicked) {
      try {
        await frame.locator("[data-fsq='1']").first().click({ timeout: T(4000) });
        clicked = true;
      } catch (e) {}
    }
    await sleep(T(350));
    try {
      await frame.locator("[data-fsq='1']").first().hover({ timeout: T(2000) });
    } catch (e) {}
    await sleep(T(250));
    const probe = await quoteProbe(frame);
    return { ok: clicked, probe: probe };
  } catch (e) {
    return { ok: false, reason: shortErr(e), probe: { ok: false, reason: shortErr(e) } };
  }
}

// 대상 인용구를 지운 직후 상태 분류 (다른 컴포넌트·OG·다른 인용구가 그대로인지 포함).
function classifyRemoval(before, snap) {
  if (!snap || !snap.ok) return "snapshot-error";
  const i0 = before.sourceQuotIdxs[0];
  if (snap.sourceQuotIdxs.length > 0) return "text-remains";
  if (snap.compCount === before.compCount - 1) {
    if (snap.quotationCount !== before.quotationCount - 1) return "other-quote-lost";
    if (snap.sourceIdxs.length > 0) return "text-moved";
    return listSig(before, i0) === listSig(snap, -1) ? "removed" : "others-changed";
  }
  if (snap.compCount === before.compCount) {
    const c = snap.comps[i0];
    if (
      c &&
      c.type === "text" &&
      c.flat.length === 0 &&
      snap.quotationCount === before.quotationCount - 1 &&
      snap.sourceIdxs.length === 0 &&
      listSig(before, i0) === listSig(snap, i0)
    ) {
      return "converted";
    }
  }
  return "unexpected";
}

// i0 자리 컴포넌트가 아직 인용구일 때 남은 글자 수(스냅샷 flat 기준). 인용구가 아니면 -1.
function remainingOfQuote(snap, i0) {
  if (!snap || !snap.ok) return -2;
  const c = snap.comps[i0];
  if (!c) return -1;
  if (c.type !== "quotation" && !(c.flat && c.flat.length && snap.sourceQuotIdxs.length)) return -1;
  return c.type === "quotation" ? c.flat.length : -1;
}

// i0 자리만 빼고 모든 컴포넌트가 그대로인가 (인용구 글자를 지우는 중간 단계 확인용)
function othersUntouched(before, snap, i0) {
  return !!(snap && snap.ok && snap.compCount === before.compCount && snap.quotationCount === before.quotationCount && listSig(before, i0) === listSig(snap, i0));
}

// C1-a) 컴포넌트 컨텍스트 툴바의 '삭제' 버튼 클릭 (실제 SE ONE 1순위)
async function tryToolbarDelete(page, frame, before) {
  const i0 = before.sourceQuotIdxs[0];
  let found = null;
  try {
    found = await frame.evaluate(() => {
      const c = document.querySelector("[data-fsq='1']");
      if (!c) return { ok: false, reason: "no-target" };
      document.querySelectorAll("[data-fsq-del='1']").forEach((e) => e.removeAttribute("data-fsq-del"));
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0" && el.getClientRects().length > 0;
      };
      const lab = (el) => String(el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || "").replace(/\s+/g, " ").trim();
      const good = (t) => {
        if (!t || t.length > 14) return false;
        if (/전체|예약|임시|태그|댓글|신고|복사|이동|취소/.test(t)) return false;
        return /^(삭제|삭제하기|지우기|블록\s*삭제|컴포넌트\s*삭제)$/.test(t) || /(^|\s)삭제$/.test(t);
      };
      const collect = (root) => {
        const out = [];
        const els = Array.from(root.querySelectorAll("button, a, [role='button'], [class*='delete'], [class*='remove']"));
        for (const el of els) {
          if (!vis(el)) continue;
          const cls = String(el.className || "");
          const t = lab(el);
          const clsHit = /(se-[a-z-]*delete|delete[-_]?button|btn[-_]?delete|icon[-_]?delete|toolbar-item-delete)/i.test(cls);
          if (good(t) || (clsHit && (!t || t.length <= 14))) out.push({ el: el, t: t || "(class)" + cls.slice(0, 40), cls: cls });
        }
        return out;
      };
      let hits = collect(c);
      let where = "comp";
      if (!hits.length) {
        const cr = c.getBoundingClientRect();
        const cy = cr.top + cr.height / 2;
        const roots = Array.from(
          document.querySelectorAll("[class*='context-toolbar'], [class*='component-toolbar'], [class*='se-toolbar'], [role='toolbar'], .__se-toolbar-slot")
        );
        const near = [];
        for (const root of roots) {
          if (c.contains(root)) continue;
          for (const h of collect(root)) {
            const r = h.el.getBoundingClientRect();
            near.push({ el: h.el, t: h.t, cls: h.cls, dist: Math.abs(r.top + r.height / 2 - cy) });
          }
        }
        near.sort((a, b) => a.dist - b.dist);
        hits = near.filter((x) => x.dist <= 500).slice(0, 6);
        where = "doc-toolbar";
      }
      if (!hits.length) return { ok: false, reason: "no-delete-button" };
      const pick = hits[0];
      pick.el.setAttribute("data-fsq-del", "1");
      return { ok: true, where: where, label: pick.t, cls: String(pick.cls || "").slice(0, 80), count: hits.length, dist: pick.dist };
    });
  } catch (e) {
    return { ok: false, reason: shortErr(e), summary: { ok: false, reason: shortErr(e) } };
  }
  if (!found || !found.ok) return { ok: false, reason: found ? found.reason : "probe-failed", summary: found };
  const okClick = await clickLoc(frame.locator("[data-fsq-del='1']").first(), T(4000));
  if (!okClick) return { ok: false, reason: "delete-click-failed", summary: found };
  await sleep(T(700));
  const snap = await editorSnapshot(frame);
  const state = classifyRemoval(before, snap);
  if (state === "removed" || state === "converted") return { ok: true, state: state, snap: snap, via: found.where, summary: found };
  if (sameSnapshot(before, snap)) return { ok: false, reason: "delete-click-no-effect", summary: found };
  return { ok: false, fatal: true, reason: "unexpected-after-delete-click: state=" + state, summary: found };
}

// C1-b) 컴포넌트 선택(.se-is-selected) 후 Delete/Backspace 키로 삭제
//   실제 PC 실측(2026-12-24 11:22): 인용구가 선택된 상태에서 Delete 를 눌러도 글자는 그대로 남고
//   스냅샷은 "UI(제목 편집 버튼 등)만 바뀌어" 달라졌다 → 이를 fatal 로 처리해 C2(안쪽 소거)를 시도조차 못 했다.
//   이제: 구조적 내용이 그대로이고 인용구 글자 수가 줄지 않았으면(=0자 손실) fatal:false "noop-text-remains" 로
//   다음 단계(C2)로 넘긴다. 다른 컴포넌트가 바뀌거나 다른 인용구가 사라진 경우에만 fatal:true.
async function tryKeyboardComponentDelete(page, frame, before) {
  const i0 = before.sourceQuotIdxs[0];
  const sel = await frame.evaluate(() => {
    const c = document.querySelector("[data-fsq='1']");
    if (!c) return { ok: false, reason: "no-target" };
    const isSel = () => c.classList.contains("se-is-selected") || !!c.querySelector(".se-is-selected");
    if (isSel()) return { ok: true, already: true };
    const r = c.getBoundingClientRect();
    return { ok: true, already: false, x: r.left, y: r.top, w: r.width, h: r.height };
  });
  if (!sel.ok) return { ok: false, reason: sel.reason };
  if (!sel.already) {
    // 컴포넌트 가장자리(글자 바깥 여백) 클릭 = 컴포넌트 선택
    try {
      await frame.locator("[data-fsq='1']").first().click({ position: { x: 4, y: 4 }, timeout: T(2500), force: true });
    } catch (e) {
      try {
        await page.mouse.click(sel.x + 6, sel.y + 6);
      } catch (e2) {}
    }
    await sleep(T(350));
    const st = await frame.evaluate(() => {
      const c = document.querySelector("[data-fsq='1']");
      return !!c && (c.classList.contains("se-is-selected") || !!c.querySelector(".se-is-selected"));
    });
    if (!st) return { ok: false, reason: "not-selected" };
  }
  const qBefore = remainingOfQuote(before, i0);
  for (const key of ["Delete", "Backspace"]) {
    await page.keyboard.press(key).catch(() => {});
    await sleep(T(550));
    const snap = await editorSnapshot(frame);
    const state = classifyRemoval(before, snap);
    if (state === "removed" || state === "converted") return { ok: true, state: state, snap: snap, via: "key-" + key };
    const diffs = structuralDiff(before, snap);
    // UI·공백·제로폭 문자 변화만 있으면(=구조적으로 그대로) 키가 먹히지 않은 noop → 다음 키/다음 단계로.
    if (!diffs.length) {
      event("DELETE", "C1) keyboard-delete " + key + " → 구조 변화 없음(noop-text-remains) → 다음 키/단계로");
      continue;
    }
    const othersSame = diffIsOnlyCompTextChange(before, snap, i0);
    const qNow = remainingOfQuote(snap, i0);
    const onlyQuoteText = state === "text-remains" && othersSame && snap.comps[i0] && snap.comps[i0].type === "quotation" && qNow >= 0;
    if (onlyQuoteText) {
      if (qNow === qBefore) {
        // 인용구 글자 수도 그대로인데 다른 UI 글자만 달라진 경우 → noop 로 간주하고 계속
        event("DELETE", "C1) keyboard-delete " + key + " → 글자 변화 0 (noop-text-remains; " + diffs.slice(0, 2).join(" | ") + ") → 다음 키/단계로");
        continue;
      }
      if (qNow < qBefore) {
        // 키가 인용구 안 글자를 일부 지웠다 → 원래대로 되돌린 뒤 다음 단계(C2)로 넘긴다 (다른 컴포넌트·인용구는 무사).
        const restored = await undoToBefore(page, frame, before, 4);
        event("DELETE", "C1) keyboard-delete " + key + " → 인용구 글자 " + qBefore + "→" + qNow + "자 일부 삭제됨 · Ctrl+Z 복원=" + restored + " → C2로 넘김");
        if (!restored) {
          await dumpQuoteDiagnostics(page, frame, "key-delete-partial-undo-failed");
          return { ok: false, fatal: true, reason: "key-delete-partial-undo-failed (" + qBefore + "→" + qNow + "자)" };
        }
        return { ok: false, fatal: false, reason: "noop-text-remains (partly deleted, undone)" };
      }
    }
    await dumpQuoteDiagnostics(page, frame, "keyboard-delete-unexpected-" + key + "-" + state);
    return { ok: false, fatal: true, reason: "unexpected-after-" + key + ": state=" + state + " · " + diffs.slice(0, 2).join(" | ") };
  }
  return { ok: false, fatal: false, reason: "noop-text-remains" };
}

// C1-c) 컴포넌트 가장자리 버튼(.se-component-edge-button / __edge-area) 클릭 → Delete / Backspace
//   실제 SE ONE 덤프에 컴포넌트 상단에 <button class="se-component-edge-button ... __edge-area" data-direction="top"> 가 있다.
//   클릭으로 컴포넌트를 선택한 뒤 Delete/Backspace 를 보낸다 (안 먹히면 non-fatal 로 다음 단계).
async function tryClickEdgeAndDelete(page, frame, before) {
  let found = null;
  try {
    found = await frame.evaluate(() => {
      const c = document.querySelector("[data-fsq='1']");
      if (!c) return { ok: false, reason: "no-target" };
      document.querySelectorAll("[data-fsq-edge='1']").forEach((e) => e.removeAttribute("data-fsq-edge"));
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      const edges = Array.from(c.querySelectorAll(".se-component-edge-button, .__edge-area, [class*='edge-button']")).filter(vis);
      if (!edges.length) return { ok: false, reason: "no-edge-button" };
      const top = edges.find((e) => String(e.getAttribute("data-direction") || "") === "top") || edges[0];
      top.setAttribute("data-fsq-edge", "1");
      return { ok: true, count: edges.length, cls: String(top.className || "").slice(0, 80) };
    });
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
  if (!found || !found.ok) return { ok: false, reason: found ? found.reason : "probe-failed" };
  const okClick = await clickLoc(frame.locator("[data-fsq-edge='1']").first(), T(3000));
  if (!okClick) {
    try {
      await frame.locator("[data-fsq-edge='1']").first().evaluate((el) => el.click());
    } catch (e) {}
  }
  await sleep(T(400));
  for (const key of ["Delete", "Backspace"]) {
    await page.keyboard.press(key).catch(() => {});
    await sleep(T(500));
    const snap = await editorSnapshot(frame);
    const state = classifyRemoval(before, snap);
    if (state === "removed" || state === "converted") return { ok: true, state: state, snap: snap, via: "edge-" + key, summary: found };
    const diffs = structuralDiff(before, snap);
    if (!diffs.length) continue; // UI 변화만 → 다음 키
    const othersSame = diffIsOnlyCompTextChange(before, snap, before.sourceQuotIdxs[0]);
    const qBefore = remainingOfQuote(before, before.sourceQuotIdxs[0]);
    const qNow = remainingOfQuote(snap, before.sourceQuotIdxs[0]);
    if (state === "text-remains" && othersSame && qNow >= 0 && qNow < qBefore) {
      const restored = await undoToBefore(page, frame, before, 4);
      event("DELETE", "C1) edge-delete " + key + " → 인용구 글자 " + qBefore + "→" + qNow + "자 · Ctrl+Z 복원=" + restored);
      if (!restored) return { ok: false, fatal: true, reason: "edge-delete-partial-undo-failed" };
      return { ok: false, reason: "edge-delete-partly-erased-undone" };
    }
    const restored = await undoToBefore(page, frame, before, 4);
    return restored ? { ok: false, reason: "edge-delete-unexpected-after-" + key + ": state=" + state + " · " + diffs.slice(0, 2).join(" | ") } : { ok: false, fatal: true, reason: "edge-delete-undo-failed" };
  }
  return { ok: false, reason: "edge-delete-noop" };
}

// C0) 인용구 → 본문 서식 변환 (실제 SE ONE 1순위 · 가장 빠르고 안전)
//   실제 덤프(2026-12-24 11:22): 인용구를 클릭하면 .se-section-quotation 에 se-is-selected 가 붙고
//   포커스는 <iframe id="input_buffer..."> 로 가며, 상단 툴바에
//     <button class="se-text-format-toolbar-button ..."> "인용구 문단 서식 변경"
//   버튼이 보인다. 이 버튼 → 드롭다운 "본문" 을 고르면 인용구 래퍼가 벗겨져 일반 문단이 된다.
//   성공 여부는 스냅샷(인용구 수 −1 · 다른 컴포넌트/OG 그대로 · 기준과 출처 글자가 인용구 밖)으로만 판정하고,
//   어긋나면 Ctrl+Z 로 되돌린 뒤 다음 경로(삭제·재입력)로 넘긴다.
async function tryConvertQuoteToBody(page, frame, before, expected) {
  const log = (code, msg) => event(code, msg);
  let probe = await quoteProbe(frame);
  if (!probe.ok) return { ok: false, reason: probe.reason || "probe-failed" };
  const selOk = (p) => !!(p && (p.compSelected || p.sectionSelected));
  if (!selOk(probe)) {
    await activateQuote(page, frame);
    await sleep(T(250));
    probe = await quoteProbe(frame);
  }
  if (!selOk(probe)) return { ok: false, reason: "not-selected" };
  const active = probe.active || {};
  const activeIframe = String(active.tag || "").toUpperCase() === "IFRAME" && /^input_buffer/i.test(String(active.id || ""));
  log(
    "FORMAT",
    "C0) 인용구 활성화 확인: selected=" + !!probe.compSelected + "/" + !!probe.sectionSelected +
      " · active=" + String(active.tag || "-") + "." + String(active.id || "").slice(0, 30) +
      (activeIframe ? " (input_buffer)" : " (input_buffer iframe 아님)")
  );
  // 상단 문단 서식 툴바 버튼 찾기 (보이는 것만)
  let btn = null;
  for (let attempt = 0; attempt < 3 && !(btn && btn.ok); attempt++) {
    try {
      btn = await frame.evaluate(() => {
        document.querySelectorAll("[data-fsq-fmt='1']").forEach((e) => e.removeAttribute("data-fsq-fmt"));
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0" && el.getClientRects().length > 0;
        };
        const lab = (el) => String(el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
        const els = Array.from(
          document.querySelectorAll(".se-text-format-toolbar-button, [class*='text-format-toolbar-button'], [class*='format-toolbar-button']")
        ).filter(vis);
        if (!els.length) return { ok: false, reason: "no-format-button" };
        const pick = els.find((el) => /인용구|문단\s*서식/.test(lab(el)) || /se-text-format-toolbar-button/.test(String(el.className || ""))) || els[0];
        pick.setAttribute("data-fsq-fmt", "1");
        return { ok: true, label: lab(pick).slice(0, 40), cls: String(pick.className || "").slice(0, 90), count: els.length };
      });
    } catch (e) {
      btn = { ok: false, reason: shortErr(e) };
    }
    if (!btn || !btn.ok) await sleep(T(350));
  }
  if (!btn || !btn.ok) {
    log("FORMAT", "C0) 문단 서식 툴바 버튼 없음 (" + (btn ? btn.reason : "probe-failed") + ") → 다음 경로");
    return { ok: false, reason: "no-format-button" };
  }
  log("FORMAT", "C0) 문단 서식 버튼 발견: \"" + btn.label + "\" cls=" + String(btn.cls || "").slice(0, 70) + (btn.count > 1 ? " (x" + btn.count + ")" : ""));
  const clickedBtn = await clickLoc(frame.locator("[data-fsq-fmt='1']").first(), T(4000));
  if (!clickedBtn) return { ok: false, reason: "format-button-click-failed" };
  await sleep(T(450));
  // 드롭다운에서 "본문" 옵션 찾기 + 항목 전체 로그
  let opt = null;
  try {
    opt = await frame.evaluate(() => {
      document.querySelectorAll("[data-fsq-opt='1']").forEach((e) => e.removeAttribute("data-fsq-opt"));
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0" && el.getClientRects().length > 0;
      };
      const txt = (el) => String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
      const itemSel = "li, [role='option'], [role='menuitem'], [role='menuitemradio'], button, a, [class*='option'], [class*='item']";
      const all = Array.from(document.querySelectorAll(itemSel)).filter(vis);
      const leafItems = all.filter((el) => txt(el).length > 0 && txt(el).length <= 16 && !el.querySelector(itemSel));
      let hit = leafItems.find((el) => /^본문$/.test(txt(el)));
      if (!hit) {
        const leaves = Array.from(document.querySelectorAll("*")).filter(vis).filter((el) => (!el.children || el.children.length === 0) && /^본문$/.test(txt(el)));
        hit = leaves[0] || null;
      }
      if (!hit) return { ok: false, reason: "no-body-option", seen: leafItems.map(txt).slice(0, 24) };
      const container =
        hit.closest("ul, ol, [role='listbox'], [role='menu'], [class*='dropdown'], [class*='layer'], [class*='list'], [class*='menu']") || hit.parentElement;
      let items = [];
      if (container) items = Array.from(container.querySelectorAll(itemSel)).filter(vis).map(txt).filter((t) => t && t.length <= 24);
      hit.setAttribute("data-fsq-opt", "1");
      return { ok: true, label: txt(hit), seen: Array.from(new Set(items)).slice(0, 24) };
    });
  } catch (e) {
    opt = { ok: false, reason: shortErr(e), seen: [] };
  }
  log("FORMAT", "C0) 문단 서식 드롭다운 항목=" + JSON.stringify((opt && opt.seen) || []) + " · 본문=" + (opt && opt.ok ? "발견" : (opt && opt.reason) || "없음"));
  if (!opt || !opt.ok) {
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(T(250));
    const s0 = await editorSnapshot(frame);
    if (s0.ok && !structuralDiff(before, s0).length) return { ok: false, reason: "no-body-option" };
    const restored0 = await undoToBefore(page, frame, before, 4);
    return restored0 ? { ok: false, reason: "no-body-option" } : { ok: false, fatal: true, reason: "no-body-option-undo-failed" };
  }
  const clickedOpt = await clickLoc(frame.locator("[data-fsq-opt='1']").first(), T(4000));
  if (!clickedOpt) return { ok: false, reason: "body-option-click-failed" };
  await sleep(T(750));
  const snap = await editorSnapshot(frame);
  if (!snap.ok) return { ok: false, fatal: true, reason: "snapshot-after-format-failed" };
  const state = classifyRemoval(before, snap);
  if (state === "removed" || state === "converted") {
    // 인용구가 완전히 사라지거나 빈 텍스트 슬롯으로 바뀜 → 기존 슬롯·삽입 단계로 계속
    log("FORMAT", "C0) 본문 변환 후 state=" + state + " → 빈 슬롯에 새 문단 삽입 단계로 계속");
    return { ok: true, state: state, snap: snap, via: "format-body" };
  }
  const probs = verifyConverted(before, snap, expected, { allowConvertedMark: true });
  if (!probs.length) {
    const gNow = describeLandedGroupAny(snap, before.sourceQuotIdxs[0], [expected.flat, "■" + expected.flat]);
    if (gNow.ok && gNow.flat === expected.flat) {
      log("FORMAT", "C0) 인용구 → 본문 서식 변환 확인 (인용구 " + before.quotationCount + "→" + snap.quotationCount + " · 다른 컴포넌트·OG 그대로)");
      return { ok: true, state: "converted", snap: snap, final: true, via: "format-body", summary: { label: btn.label, option: opt.label } };
    }
    // 본문 변환이 첫 줄 '■ ' 를 그대로 남겼다면(공개 검증 liveFixedProblems 가 ■ 를 거부) 그 한 글자만 Home→Delete 로 지운다.
    log("FORMAT", "C0) 본문 변환됨 · 첫 줄 '■' 가 남아 있어 1자 제거 시도 (Home→Delete)");
    const stripped = await stripConvertedSourceMark(page, frame, before, expected, snap);
    if (stripped.ok) {
      log("FORMAT", "C0) '■' 제거 후 인용구 → 본문 변환 확인 (인용구 " + before.quotationCount + "→" + stripped.snap.quotationCount + " · 다른 컴포넌트·OG 그대로)");
      return { ok: true, state: "converted", snap: stripped.snap, final: true, via: "format-body-strip-mark", summary: { label: btn.label, option: opt.label } };
    }
    log("FORMAT", "C0) '■' 제거 실패(" + stripped.reason + ") → Ctrl+Z 로 변환까지 되돌리고 다음 경로");
    const restoredS = await undoToBefore(page, frame, before, 6);
    log("FORMAT", "C0) Ctrl+Z 복원=" + restoredS);
    if (!restoredS) {
      await dumpQuoteDiagnostics(page, frame, "convert-body-strip-undo-failed");
      return { ok: false, fatal: true, reason: "convert-body-strip-failed: " + stripped.reason };
    }
    return { ok: false, reason: "convert-body-strip-failed: " + stripped.reason };
  }
  log("FORMAT", "C0) 본문 변환 결과 검증 실패: " + probs.join(" / ") + " → Ctrl+Z 로 되돌리고 다음 경로");
  const restored = await undoToBefore(page, frame, before, 5);
  log("FORMAT", "C0) Ctrl+Z 복원=" + restored);
  if (!restored) {
    await dumpQuoteDiagnostics(page, frame, "convert-body-verify-failed");
    return { ok: false, fatal: true, reason: "convert-body-verify-failed: " + probs.slice(0, 2).join(" / ") };
  }
  return { ok: false, reason: "convert-body-verify-failed: " + probs.slice(0, 2).join(" / ") };
}

// 본문(본문 서식)으로 바뀐 기준과 출처 블록의 첫 줄 앞 '■' 한 글자만 제거한다.
// 첫 줄 글자(span/i)를 클릭 → Home → Delete 1회 → 스냅샷으로 정확히 그 자리 글자만 바뀌고
// 다른 컴포넌트·OG·제목이 그대로인지 확인한다. 하나라도 어긋나면 ok:false (호출부가 Ctrl+Z 로 되돌림).
async function stripConvertedSourceMark(page, frame, before, expected, snapBefore) {
  const i0 = before.sourceQuotIdxs[0];
  let marked = null;
  try {
    marked = await frame.evaluate((idx) => {
      document.querySelectorAll("[data-fsq-conv='1']").forEach((e) => e.removeAttribute("data-fsq-conv"));
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const c = comps[idx];
      if (!c) return { ok: false, reason: "no-comp@" + idx };
      c.setAttribute("data-fsq-conv", "1");
      return { ok: true };
    }, i0);
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
  if (!marked || !marked.ok) return { ok: false, reason: marked ? marked.reason : "mark-failed" };
  let clicked = false;
  try {
    const tLoc = frame.locator("[data-fsq-conv='1'] .se-text-paragraph i, [data-fsq-conv='1'] .se-text-paragraph span").first();
    if ((await tLoc.count().catch(() => 0)) > 0) {
      try {
        await tLoc.scrollIntoViewIfNeeded({ timeout: T(1500) });
      } catch (e) {}
      await tLoc.click({ timeout: T(3000) });
      clicked = true;
    }
  } catch (e) {}
  if (!clicked) {
    try {
      await frame.locator("[data-fsq-conv='1'] .se-text-paragraph").first().click({ timeout: T(3000) });
      clicked = true;
    } catch (e) {
      return { ok: false, reason: "click-failed" };
    }
  }
  await sleep(T(200));
  await page.keyboard.press("Home").catch(() => {});
  await sleep(T(130));
  await page.keyboard.press("Delete").catch(() => {});
  await sleep(T(420));
  const after = await editorSnapshot(frame);
  if (!after.ok) return { ok: false, reason: "snapshot-failed" };
  const diffs = structuralDiff(snapBefore, after);
  const onlyTargetText = diffs.length === 1 && diffs[0].indexOf("idx " + i0 + " 텍스트 변화") === 0;
  if (diffs.length && !onlyTargetText) return { ok: false, reason: "unexpected-diff: " + diffs.slice(0, 2).join(" | ") };
  const probs = verifyConverted(before, after, expected);
  if (!probs.length) return { ok: true, snap: after };
  return { ok: false, reason: "verify-failed: " + probs.slice(0, 2).join(" / ") + (diffs.length ? " · " + diffs[0] : "") };
}

// C1-d) 인용구 안쪽에서 Backspace 로 글자를 전부 지운 뒤 한 번 더 Backspace 로 블록을 없앤다.
//   실제 SE ONE은 포커스를 <iframe id="input_buffer..."> 로 옮기므로, 문단 상자 왼쪽(글자 바깥) 클릭이 아니라
//   마지막 줄의 실제 글자(span/i)를 클릭해 텍스트 커서를 넣고 End→Backspace "탐침"으로 1자 감소를 확인한다.
//   탐침이 어긋나면 Ctrl+Z 로 되돌린 뒤 다른 클릭 위치(오른쪽 끝·첫 줄)로 재시도한다.
async function tryEraseInsideQuote(page, frame, before) {
  const i0 = before.sourceQuotIdxs[0];
  const restoredBefore = async (attempts) => {
    for (let k = 0; k < attempts; k++) {
      await page.keyboard.press("Control+Z").catch(() => {});
      await sleep(T(420));
      if (sameSnapshot(before, await editorSnapshot(frame))) return true;
    }
    return false;
  };
  const snap0 = await editorSnapshot(frame);
  const remaining0 = remainingOfQuote(snap0, i0);
  if (remaining0 < 0) return { ok: false, fatal: true, reason: "quote-missing-before-erase" };
  // 시도 순서: 마지막 줄 글자(span/i) 클릭 → 마지막 문단 오른쪽 끝 → 마지막 문단 왼쪽(기존) → 첫 줄 글자
  const attempts = [
    { name: "last-text", which: "last", mode: "text" },
    { name: "last-right", which: "last", mode: "right" },
    { name: "last-left", which: "last", mode: "left" },
    { name: "first-text", which: "first", mode: "text" },
  ];
  for (const at of attempts) {
    let clicked = false;
    try {
      const pLoc = await quoteParagraphLocator(frame, at.which);
      if (at.mode === "text") {
        const tLoc = pLoc.locator("i, span").last();
        if ((await tLoc.count().catch(() => 0)) > 0) {
          try {
            await tLoc.scrollIntoViewIfNeeded({ timeout: T(1500) });
          } catch (e) {}
          try {
            await tLoc.click({ timeout: T(3000) });
            clicked = true;
          } catch (e) {}
        }
      }
      if (!clicked) {
        const box = await pLoc.boundingBox({ timeout: T(2000) });
        if (box && box.width > 4) {
          const px = at.mode === "right" ? Math.max(2, box.width - 8) : Math.max(2, Math.min(12, box.width / 3));
          await pLoc.click({ position: { x: px, y: Math.max(2, Math.min(8, box.height / 2)) }, timeout: T(3000) });
          clicked = true;
        }
      }
    } catch (e) {}
    if (!clicked) continue;
    await sleep(T(250));
    await page.keyboard.press("End").catch(() => {});
    await sleep(T(150));
    let snap = await editorSnapshot(frame);
    let state = classifyRemoval(before, snap);
    if (state === "removed" || state === "converted") return { ok: true, state: state, snap: snap, via: "click-collapse" };
    if (structuralDiff(before, snap).length) {
      const restored = await restoredBefore(4);
      event("DELETE", "C2) erase-inside 클릭(" + at.name + ") 직후 구조 변화 감지 → Ctrl+Z 복원=" + restored);
      if (!restored) return { ok: false, fatal: true, reason: "unexpected-after-click: state=" + state };
      continue;
    }
    const remaining = remainingOfQuote(snap, i0);
    if (remaining < 0) return { ok: false, fatal: true, reason: "quote-missing-after-click" };
    // Backspace 한 번을 '탐침'으로 눌러 대상 인용구 글자 수가 정확히 1 줄고 다른 컴포넌트가 그대로인지 확인
    await page.keyboard.press("Backspace").catch(() => {});
    await sleep(T(220));
    const probeSnap = await editorSnapshot(frame);
    const pState = classifyRemoval(before, probeSnap);
    if (pState === "removed" || pState === "converted") return { ok: true, state: pState, snap: probeSnap, via: "erase-probe-collapse", presses: 1 };
    const pRem = remainingOfQuote(probeSnap, i0);
    const othersOk = diffIsOnlyCompTextChange(before, probeSnap, i0) && probeSnap.comps[i0] && probeSnap.comps[i0].type === "quotation";
    if (othersOk && pRem === remaining - 1) {
      event("DELETE", "C2) erase-inside 탐침(" + at.name + ") OK: 남은 글자 " + remaining + "→" + pRem);
      return await eraseQuoteCharsLoop(page, frame, before, i0, pRem, 1, probeSnap);
    }
    const restored = await restoredBefore(4);
    event(
      "DELETE",
      "C2) erase-inside 탐침(" + at.name + ") 불일치: state=" + pState + " · 남은 글자 " + pRem + "/" + remaining + " · Ctrl+Z 복원=" + restored + " → 다른 위치로 재시도"
    );
    if (!restored) return { ok: false, fatal: true, reason: "backspace-probe-undo-failed" };
  }
  return { ok: false, fatal: false, reason: "erase-probe-failed" };
}

// 인용구 안 글자를 12자씩 나눠 Backspace 로 지우고, 0자가 되면 한 번 더 Backspace 로 빈 인용구 블록을 없앤다.
async function eraseQuoteCharsLoop(page, frame, before, i0, remainingStart, pressesStart, snapStart) {
  let remaining = remainingStart;
  let presses = pressesStart;
  let stall = 0;
  const maxPresses = 2500;
  let collapseTries = 0;
  while (presses < maxPresses) {
    if (remaining === 0) {
      await page.keyboard.press("Backspace").catch(() => {});
      presses += 1;
      await sleep(T(300));
      const s = await editorSnapshot(frame);
      const st = classifyRemoval(before, s);
      if (st === "removed" || st === "converted") return { ok: true, state: st, snap: s, via: "erase-backspace-collapse", presses: presses };
      const again = remainingOfQuote(s, i0);
      const onlyQuote = diffIsOnlyCompTextChange(before, s, i0);
      if (again === 0) {
        // 인용구 안에 공백만 남았을 수 있다 → 다른 컴포넌트가 그대로면 한 번 더 Backspace 로 붕괴
        if (onlyQuote && collapseTries < 3) {
          collapseTries += 1;
          continue;
        }
        return { ok: false, fatal: false, reason: "collapse-no-effect (state=" + st + ")", presses: presses };
      }
      if (again < 0) return { ok: false, fatal: false, reason: "quote-lost-during-collapse (state=" + st + ")", presses: presses };
      if (!onlyQuote) return { ok: false, fatal: true, reason: "unexpected-during-collapse: state=" + st, presses: presses };
      remaining = again;
      collapseTries = 0;
      continue;
    }
    const chunk = Math.min(12, remaining);
    for (let k = 0; k < chunk; k++) {
      await page.keyboard.press("Backspace").catch(() => {});
      presses += 1;
    }
    await sleep(T(140));
    const snap = await editorSnapshot(frame);
    const state = classifyRemoval(before, snap);
    if (state === "removed" || state === "converted") return { ok: true, state: state, snap: snap, via: "erase-backspace", presses: presses };
    const rem = remainingOfQuote(snap, i0);
    if (rem < 0) return { ok: false, fatal: false, reason: "quote-lost-during-erase (state=" + state + ")", presses: presses };
    const stillQuote = diffIsOnlyCompTextChange(before, snap, i0) && snap.comps[i0] && snap.comps[i0].type === "quotation";
    if (state !== "text-remains" && !stillQuote) return { ok: false, fatal: true, reason: "unexpected-during-erase: state=" + state, presses: presses };
    if (rem >= remaining) {
      stall += 1;
      if (stall >= 2) return { ok: false, fatal: false, reason: "erase-no-progress (remaining=" + rem + ")", presses: presses };
    } else {
      stall = 0;
    }
    remaining = rem;
  }
  return { ok: false, fatal: false, reason: "too-many-presses", presses: presses };
}

// 삭제 후 빈 텍스트 슬롯이 없을 때: 이웃 문단에 커서 → Enter 로 새 문단을 만들어 i0 자리에 둔다.
async function createSlotByEnter(page, frame, i0, snapAfterDelete) {
  const log = (code, msg) => event(code, msg);
  const verify = async () => {
    const s = await editorSnapshot(frame);
    if (!s.ok) return { ok: false };
    if (s.compCount === snapAfterDelete.compCount + 1 && s.comps[i0] && s.comps[i0].type === "text" && s.comps[i0].flat.length === 0) {
      // 새 빈 문단을 뺀 나머지가 그대로인지 확인
      const arr = [];
      for (let k = 0; k < s.compCount; k++) if (k !== i0) arr.push(sigOf(s.comps[k]));
      const arrBefore = [];
      for (let k = 0; k < snapAfterDelete.compCount; k++) arrBefore.push(sigOf(snapAfterDelete.comps[k]));
      if (arr.join("\u0001") === arrBefore.join("\u0001")) return { ok: true, snap: s };
    }
    return { ok: false, snap: s };
  };
  const tryUndo = async () => {
    for (let k = 0; k < 2; k++) {
      await page.keyboard.press("Control+Z").catch(() => {});
      await sleep(T(400));
      const s = await editorSnapshot(frame);
      if (sameSnapshot(snapAfterDelete, s)) return true;
    }
    return false;
  };
  const attempt = async (side) => {
    const idx = side === "prev" ? i0 - 1 : i0;
    const info = await frame.evaluate(
      (arg) => {
        const idx = arg[0];
        const side = arg[1];
        document.querySelectorAll("[data-fsq-neighbor='1']").forEach((e) => e.removeAttribute("data-fsq-neighbor"));
        const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
        const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
        const c = comps[idx];
        if (!c) return { ok: false, reason: "no-comp@" + idx };
        if (!c.classList.contains("se-text")) return { ok: false, reason: "neighbor-type=" + String(c.className || "").slice(0, 60) };
        const ps = Array.from(c.querySelectorAll(".se-text-paragraph"));
        const p = side === "prev" ? ps[ps.length - 1] : ps[0];
        if (!p) return { ok: false, reason: "no-paragraph" };
        p.setAttribute("data-fsq-neighbor", "1");
        return { ok: true };
      },
      [idx, side]
    );
    if (!info.ok) {
      log("SLOT", "C2) " + side + " 이웃 문단 없음: " + info.reason);
      return { ok: false };
    }
    const pLoc = frame.locator("[data-fsq-neighbor='1']").first();
    let box = null;
    try {
      box = await pLoc.boundingBox({ timeout: T(2000) });
    } catch (e) {}
    try {
      if (box) {
        const px = side === "prev" ? Math.max(2, box.width - 6) : 3;
        await pLoc.click({ position: { x: px, y: Math.max(2, Math.min(10, box.height / 2)) }, timeout: T(3000) });
      } else {
        await pLoc.click({ timeout: T(3000) });
      }
    } catch (e) {
      log("SLOT", "C2) " + side + " 문단 클릭 실패: " + shortErr(e));
      return { ok: false };
    }
    await sleep(T(250));
    await page.keyboard.press(side === "prev" ? "End" : "Home").catch(() => {});
    await sleep(T(120));
    await page.keyboard.press("Enter").catch(() => {});
    await sleep(T(600));
    const v = await verify();
    if (v.ok) {
      log("SLOT", "C2) " + side + " 문단에서 Enter 로 새 빈 문단 idx=" + i0 + " 생성");
      return { ok: true, snap: v.snap };
    }
    const restored = await tryUndo();
    log("SLOT", "C2) " + side + " Enter 결과 불일치(compCount=" + (v.snap && v.snap.ok ? v.snap.compCount : "?") + ") → Ctrl+Z 복원=" + restored);
    return { ok: false, restored: restored };
  };
  for (const side of ["prev", "next"]) {
    const r = await attempt(side);
    if (r.ok) return { ok: true, snap: r.snap, via: side + "-enter" };
    if (r.restored === false) return { ok: false, reason: "enter-undo-failed" };
  }
  return { ok: false, reason: "no-enter-slot" };
}

// C2/C3) 빈 텍스트 슬롯(slot)에 '기준과 출처' 문단을 넣는다.
//   1순위 paste 이벤트(HTML) → 2순위 OS 클립보드 Ctrl+V → 3순위 키보드 입력(서식 없는 평문 폴백).
async function insertSourceParagraph(page, frame, slot, expected, before, snapAfterDelete) {
  const log = (code, msg) => event(code, msg);
  const markSlot = async () => {
    const m = await frame.evaluate((idx) => {
      document.querySelectorAll("[data-fsq-slot='1']").forEach((e) => e.removeAttribute("data-fsq-slot"));
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const c = comps[idx];
      if (!c) return { ok: false, reason: "no-comp@" + idx };
      c.setAttribute("data-fsq-slot", "1");
      const p = c.querySelector(".se-text-paragraph") || c;
      try {
        p.scrollIntoView({ block: "center" });
      } catch (e) {}
      return { ok: true };
    }, slot);
    if (!m.ok) return m;
    const pLoc = frame.locator("[data-fsq-slot='1'] .se-text-paragraph").first();
    const n = await pLoc.count().catch(() => 0);
    const target = n ? pLoc : frame.locator("[data-fsq-slot='1']").first();
    try {
      await target.click({ timeout: T(4000) });
      return { ok: true };
    } catch (e) {
      try {
        await target.click({ position: { x: 4, y: 4 }, timeout: T(3000), force: true });
        return { ok: true };
      } catch (e2) {
        return { ok: false, reason: "slot-click-failed: " + shortErr(e2) };
      }
    }
  };
  const checkInserted = (s) => s && s.ok && s.sourceIdxs.length === 1 && s.comps[s.sourceIdxs[0]] && s.comps[s.sourceIdxs[0]].type === "text";
  const undoToSlotState = async () => {
    for (let k = 0; k < 4; k++) {
      await page.keyboard.press("Control+Z").catch(() => {});
      await sleep(T(450));
      const s = await editorSnapshot(frame);
      if (sameSnapshot(snapAfterDelete, s)) return true;
    }
    return false;
  };
  const methods = [
    {
      name: "paste-event",
      run: async () => {
        const handled = await pasteViaEvent(frame, expected.html, expected.plain);
        log("PASTE", "C3) paste-event handled=" + handled);
      },
    },
    {
      name: "clipboard",
      run: async () => {
        const ok = await pasteViaClipboard(page, expected.html, expected.plain);
        log("PASTE", "C3) clipboard Ctrl+V=" + ok);
      },
    },
    {
      name: "keyboard-type",
      run: async () => {
        // 서식을 유지하지 못하는 최후 폴백: 헤더 + 줄들을 평문으로 입력 (줄 사이 Shift+Enter)
        const lines = (expected.lines || []).slice();
        for (let k = 0; k < lines.length; k++) {
          if (k > 0) {
            await page.keyboard.press("Shift+Enter").catch(() => {});
            await sleep(T(120));
          }
          if (typeof page.keyboard.insertText === "function") {
            await page.keyboard.insertText(lines[k]);
          } else {
            await page.keyboard.type(lines[k], { delay: 2 });
          }
          await sleep(T(150));
        }
      },
    },
  ];
  for (const m of methods) {
    const mk = await markSlot();
    if (!mk.ok) {
      log("PASTE", "C3) " + m.name + " 슬롯 표시 실패: " + mk.reason);
      continue;
    }
    await sleep(T(250));
    const pre = await editorSnapshot(frame);
    if (!sameSnapshot(snapAfterDelete, pre)) {
      // 슬롯 클릭만으로 문서가 바뀌었으면(예: 다른 곳에 글자 입력) 즉시 중단
      log("PASTE", "C3) " + m.name + " 슬롯 클릭 후 문서가 달라짐 (comps=" + (pre.ok ? pre.compCount : "?") + ") → 수정 시도 중단");
      const restored = await undoToSlotState();
      if (!restored) return { ok: false, fatal: true, reason: "slot-click-changed-document" };
      continue;
    }
    try {
      await m.run();
    } catch (e) {
      log("PASTE", "C3) " + m.name + " 오류: " + shortErr(e));
    }
    await sleep(T(800));
    let s = await editorSnapshot(frame);
    let probs = null;
    if (checkInserted(s)) {
      probs = verifyConverted(before, s, expected);
      if (!probs.length) {
        if (m.name === "keyboard-type") log("WARN", "C3) keyboard-type 폴백으로 교체됨 — 서식(작은 회색 글씨)이 빠졌을 수 있습니다. 발행 화면에서 확인 필요");
        return { ok: true, how: m.name, snap: s };
      }
      log("PASTE", "C3) " + m.name + " 결과 검증 실패: " + probs.join(" / ") + " → Ctrl+Z 후 다음 방법");
    } else {
      log("PASTE", "C3) " + m.name + " 결과 없음 (sourceIdxs=" + (s.ok ? s.sourceIdxs.join(",") : "?") + " comps=" + (s.ok ? s.compCount : "?") + ")");
    }
    if (sameSnapshot(snapAfterDelete, s)) continue;
    const restored = await undoToSlotState();
    if (!restored) return { ok: false, fatal: true, reason: "insert-undo-failed-after-" + m.name };
  }
  return { ok: false, reason: "all-insert-methods-failed" };
}

// 실패 시 단서를 로그·파일에 남긴다 (대상 컴포넌트 outerHTML 요약·조상 contenteditable 사슬·보이는 툴바 버튼·활성 요소).
async function dumpQuoteDiagnostics(page, frame, reason) {
  try {
    const d = await frame.evaluate((why) => {
      const c = document.querySelector("[data-fsq='1']") || document.querySelector("[data-fsq-slot='1']");
      const desc = (el) =>
        el
          ? {
              tag: el.tagName,
              cls: String(el.className || "").slice(0, 120),
              id: el.id || "",
              ce: el.getAttribute ? el.getAttribute("contenteditable") : null,
              role: (el.getAttribute && el.getAttribute("role")) || "",
            }
          : null;
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      const lab = (el) => String(el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 30);
      const chain = [];
      let a = c;
      for (let i = 0; a && i < 14; i++, a = a.parentElement) chain.push(desc(a));
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const visibleButtons = Array.from(document.querySelectorAll("button, a, [role='button']"))
        .filter(vis)
        .slice(0, 90)
        .map((b) => ({ t: lab(b), cls: String(b.className || "").slice(0, 60), top: Math.round(b.getBoundingClientRect().top), inComp: !!(c && c.contains(b)) }));
      const outer = c ? String(c.outerHTML || "") : "";
      return {
        reason: why,
        url: location.href,
        compCount: comps.length,
        ceAll: document.querySelectorAll("[contenteditable]").length,
        ceTrue: document.querySelectorAll("[contenteditable='true']").length,
        bodyCls: String((document.body && document.body.className) || "").slice(0, 100),
        active: desc(document.activeElement || document.body),
        chain: chain,
        outerLen: outer.length,
        outer: outer.slice(0, 1800),
        visibleButtons: visibleButtons,
      };
    }, reason);
    event("DUMP", "reason=" + reason + " :: " + JSON.stringify(d).slice(0, 6000));
    try {
      ensureLogDir();
      fs.writeFileSync(path.join(LOG_DIR, "fix_source_quotation_dump_" + Date.now() + ".json"), JSON.stringify(d, null, 1), "utf8");
    } catch (e) {}
    try {
      await shot(page, "fix_source_quotation_dump_" + (d && d.reason ? String(d.reason).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30) : "x"));
    } catch (e) {}
    return d;
  } catch (e) {
    event("DUMP", "reason=" + reason + " :: dump failed: " + shortErr(e));
    return null;
  }
}

// 실제 SE ONE(무-contenteditable) 교체 경로 전체: 본문 서식 변환(C0) → 삭제(4가지) → 슬롯 확보 → 새 문단 삽입 → 검증
//   C0) convert-body   — 상단 문단 서식 툴바 "인용구" → "본문" (실제 덤프에서 확인된 가장 빠르고 안전한 방법)
//   C1) toolbar-delete — 컴포넌트 컨텍스트 툴바 휴지통(호버/edge 후 나타나는 경우)
//       keyboard-delete — 컴포넌트 선택 후 Delete/Backspace (noop이면 fatal 아님으로 다음 단계)
//       edge-delete     — .se-component-edge-button 클릭 후 Delete/Backspace
//       erase-inside    — 인용구 안쪽 글자 Backspace 소거 후 빈 인용구 붕괴
async function replaceViaComponentDelete(page, frame, before, expected) {
  const i0 = before.sourceQuotIdxs[0];
  const log = (code, msg) => event(code, msg);
  let snap = null;
  let state = null;
  let how = "";
  const stages = [
    { name: "convert-body", fn: tryConvertQuoteToBody },
    { name: "toolbar-delete", fn: tryToolbarDelete },
    { name: "keyboard-delete", fn: tryKeyboardComponentDelete },
    { name: "edge-delete", fn: tryClickEdgeAndDelete },
    { name: "erase-inside", fn: tryEraseInsideQuote },
  ];
  for (const st of stages) {
    // 직전 단계의 Ctrl+Z 원복은 컴포넌트 노드를 다시 그릴 수 있어 data-fsq 표식이 사라질 수 있다 → 매 단계 전에 다시 표시
    const mk = await markTargetQuote(frame);
    if (!mk.ok) {
      await dumpQuoteDiagnostics(page, frame, "remark-" + mk.reason);
      throw new StageError("select", "삭제 단계 전에 대상 인용구를 다시 찾지 못했습니다: " + mk.reason + " — 저장하지 않았습니다.", EXIT.SAFE_STOP);
    }
    const r = await st.fn(page, frame, before, expected);
    log("DELETE", (st.name === "convert-body" ? "C0" : "C1") + ") " + st.name + " → " + JSON.stringify(Object.assign({}, r.summary || r, { snap: undefined })).slice(0, 400));
    if (r.ok) {
      snap = r.snap;
      state = r.state;
      how = st.name + (r.via ? ":" + r.via : "");
      if (r.final) {
        log("STEP", "C0) 인용구 → 본문 서식 변환으로 교체 확인 (how=" + how + " · 인용구 " + before.quotationCount + "→" + snap.quotationCount + ")");
        return { how: how, snap: snap };
      }
      break;
    }
    if (r.fatal) {
      await dumpQuoteDiagnostics(page, frame, "fatal-" + st.name + "-" + String(r.reason || ""));
      throw new StageError("delete", "인용구 삭제 중 예상치 못한 상태가 되어 중단합니다: " + r.reason + " — 저장하지 않았습니다.", EXIT.SAFE_STOP);
    }
    // 실패해도 문서가 바뀌었을 수 있다 → 원래 스냅샷으로 복원됐는지 확인
    const now = await editorSnapshot(frame);
    if (!sameSnapshot(before, now)) {
      const restored = await undoToBefore(page, frame, before, 5);
      log("DELETE", "C1) " + st.name + " 실패 후 문서 변경 감지 → Ctrl+Z 복원=" + restored);
      if (!restored) {
        await dumpQuoteDiagnostics(page, frame, "unrestored-" + st.name);
        throw new StageError("delete", "인용구 삭제 시도 후 원래 상태로 되돌리지 못했습니다 (" + st.name + ": " + r.reason + "). 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
      }
    }
  }
  if (!state) {
    await dumpQuoteDiagnostics(page, frame, "no-delete-path");
    throw new StageError("select", "대상 인용구를 삭제하지 못했습니다(툴바 삭제·선택 후 Delete·안쪽 Backspace 모두 실패). 진단 덤프를 로그에 남겼습니다 — 저장하지 않았습니다.", EXIT.SAFE_STOP);
  }
  log("DELETE", "C1) 대상 인용구 삭제 확인 how=" + how + " state=" + state + " comps=" + snap.compCount + "/" + before.compCount + " quotes=" + snap.quotationCount);

  // C2) 새 문단을 넣을 빈 텍스트 슬롯
  let slot = state === "converted" ? i0 : findEmptyTextSlot(snap, i0);
  if (slot < 0) {
    const e = await createSlotByEnter(page, frame, i0, snap);
    if (!e.ok) {
      await dumpQuoteDiagnostics(page, frame, "no-slot-" + String(e.reason || ""));
      throw new StageError("slot", "새 문단을 넣을 빈 텍스트 컴포넌트를 확보하지 못했습니다: " + (e.reason || "?") + " — 저장하지 않았습니다.", EXIT.SAFE_STOP);
    }
    snap = e.snap;
    slot = i0;
  }
  if (slot !== i0) log("SLOT", "C2) 빈 텍스트 슬롯 idx=" + slot + " (대상 자리 i0=" + i0 + " · comps=" + snap.compCount + ")");
  else log("SLOT", "C2) 빈 텍스트 슬롯 idx=" + slot + " (대상 자리)");

  // C3) 새 '기준과 출처' 문단 삽입
  const ins = await insertSourceParagraph(page, frame, slot, expected, before, snap);
  if (!ins.ok) {
    await dumpQuoteDiagnostics(page, frame, "insert-failed-" + String(ins.reason || ""));
    throw new StageError("paste", "새 문단 삽입에 실패했습니다: " + (ins.reason || "?") + " — 저장하지 않았습니다.", EXIT.SAFE_STOP);
  }
  const vp = verifyConverted(before, ins.snap, expected);
  if (vp.length) {
    await dumpQuoteDiagnostics(page, frame, "verify-" + vp.join("_").slice(0, 60));
    throw new StageError("verify", "삽입 후 검증 실패: " + vp.join(" / ") + " — 저장하지 않았습니다.", EXIT.SAFE_STOP);
  }
  log("STEP", "C) 컴포넌트 삭제·삽입 방식으로 교체 확인 (how=" + how + " · insert=" + ins.how + ")");
  return { how: how + "+" + ins.how, snap: ins.snap };
}

// 빈 인용구 안에 커서를 둔다 (data-fsq 표식 → 없으면 빈 인용구 1개).
// 출처 칸(.se-cite)에 플레이스홀더("출처 입력")가 남아 있어도 "빈 인용구"로 본다.
async function placeCaretInEmptyQuote(frame) {
  try {
    return await frame.evaluate(() => {
      const WS = /[\s\u200b-\u200d\ufeff\u00a0]+/g;
      const PH_SEL = ".se-placeholder, .__se_placeholder, .se-blind, [aria-hidden=\"true\"]";
      const CITE_SEL = ".se-cite, .se-quotation-cite";
      const PH_LINE_RE = /^출처를?\s*입력(?:하세요|해\s*주세요|해주세요)?[.…]?$/;
      const cleanFlat = (el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll(PH_SEL).forEach((n) => n.remove());
        clone.querySelectorAll(CITE_SEL).forEach((n) => {
          const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          if (t.length === 0 || PH_LINE_RE.test(t)) n.remove();
        });
        return String(clone.textContent || "").replace(WS, "");
      };
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const isQ = (c) => c.classList.contains("se-quotation") || !!c.querySelector(".se-quotation-container");
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      let c = document.querySelector("[data-fsq='1']");
      if (!c || !isQ(c)) {
        const emptyQ = comps.filter((x) => isQ(x) && cleanFlat(x).length === 0);
        if (emptyQ.length !== 1) return { ok: false, reason: "empty-quote-count=" + emptyQ.length };
        c = emptyQ[0];
        c.setAttribute("data-fsq", "1");
      }
      const ed = c.querySelector("[contenteditable='true']") || (c.closest && c.closest("[contenteditable='true']")) || null;
      if (!ed) return { ok: false, reason: "no-editable" };
      try {
        ed.focus({ preventScroll: true });
      } catch (e) {}
      const p = c.querySelector(".se-text-paragraph") || c;
      const range = document.createRange();
      range.selectNodeContents(p);
      range.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return { ok: true };
    });
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

async function caretInfo(frame) {
  try {
    return await frame.evaluate(() => {
      const sel = window.getSelection();
      let node = sel && sel.rangeCount > 0 ? sel.anchorNode : null;
      if (!node) node = document.activeElement;
      let el = node && node.nodeType === 1 ? node : node && node.parentElement ? node.parentElement : null;
      const inTitle = (x) => !!(x && x.closest && x.closest(".se-documentTitle, [data-a11y-title='제목']"));
      const comp = el && el.closest ? el.closest(".se-component") : null;
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      let type = "";
      if (comp) {
        if (comp.classList.contains("se-quotation")) type = "quotation";
        else if (comp.classList.contains("se-text")) type = "text";
        else if (comp.classList.contains("se-table")) type = "table";
        else if (comp.classList.contains("se-image")) type = "image";
        else if (comp.classList.contains("se-oglink")) type = "oglink";
        else type = "other";
      }
      return { compIdx: comp ? comps.indexOf(comp) : -1, type: type, compCount: comps.length, inTitle: !!(el && inTitle(el)) };
    });
  } catch (e) {
    return { compIdx: -1, type: "", compCount: 0, inTitle: false };
  }
}

// 인용구 텍스트를 지운 직후 상태 분류
function classifyAfterQuoteClear(before, snap) {
  if (!snap || !snap.ok) return "snapshot-error";
  const i0 = before.sourceQuotIdxs[0];
  if (snap.sourceQuotIdxs.length > 0) return "text-remains";
  if (snap.sourceIdxs.length > 0) return "text-moved";
  if (snap.compCount === before.compCount - 1) {
    return listSig(before, i0) === listSig(snap, -1) ? "removed" : "others-changed";
  }
  if (snap.compCount === before.compCount) {
    const c = snap.comps[i0];
    if (c && c.type === "quotation" && c.flat.length === 0) {
      return listSig(before, i0) === listSig(snap, i0) ? "empty-quote" : "others-changed";
    }
  }
  return "odd";
}

// 인용구 지운 뒤 상태 분류 (빈 인용구에 Backspace)
function classifyAfterCollapse(before, snap) {
  if (!snap || !snap.ok) return "snapshot-error";
  const i0 = before.sourceQuotIdxs[0];
  if (snap.sourceQuotIdxs.length > 0 || snap.sourceIdxs.length > 0) return "odd";
  if (snap.compCount === before.compCount - 1 && snap.quotationCount === before.quotationCount - 1 && listSig(before, i0) === listSig(snap, -1)) return "removed";
  if (
    snap.compCount === before.compCount &&
    snap.quotationCount === before.quotationCount - 1 &&
    snap.comps[i0] &&
    snap.comps[i0].type === "text" &&
    snap.comps[i0].flat.length === 0 &&
    listSig(before, i0) === listSig(snap, i0)
  ) {
    return "converted";
  }
  return "odd";
}

function findEmptyTextSlot(snap, nearIdx) {
  if (!snap || !snap.ok) return -1;
  const cand = [];
  for (let i = 0; i < snap.compCount; i++) {
    const c = snap.comps[i];
    if (c.type === "text" && !c.isOg && c.flat.length === 0 && (c.hrefs || []).length === 0) cand.push(i);
  }
  if (!cand.length) return -1;
  // nearIdx 이후(또는 같은 자리)에서 가장 가까운 것 → 없으면 이전에서 가장 가까운 것
  const after = cand.filter((i) => i >= nearIdx);
  if (after.length) return after[0];
  return cand[cand.length - 1];
}

// 빈 텍스트 컴포넌트(문단)에 커서를 두고, 새 '기준과 출처' 문단 HTML 을 붙여넣는다.
async function focusEmptySlot(frame, slotIdx) {
  try {
    return await frame.evaluate((idx) => {
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const c = comps[idx];
      if (!c) return { ok: false, reason: "no-comp@" + idx };
      const p = c.querySelector(".se-text-paragraph") || c;
      const ed = c.querySelector("[contenteditable='true']") || (c.closest && c.closest("[contenteditable='true']")) || null;
      if (!ed) return { ok: false, reason: "no-editable@" + idx };
      try {
        ed.focus({ preventScroll: true });
      } catch (e) {}
      try {
        p.scrollIntoView({ block: "center" });
      } catch (e) {}
      const range = document.createRange();
      range.selectNodeContents(p);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return { ok: true, collapsed: sel.isCollapsed };
    }, slotIdx);
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

async function undoToBefore(page, frame, before, attempts) {
  const max = attempts == null ? 3 : attempts;
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Control+Z").catch(() => {});
    await sleep(550);
    const s = await editorSnapshot(frame);
    if (sameSnapshot(before, s)) return true;
  }
  return false;
}

// 기존 contenteditable 호스트 경로: A) 인용구 텍스트 전체 선택 → 위 붙여넣기, B) 비우기 → 블록 제거 → 빈 슬롯 재입력
async function convertViaEditableHost(page, frame, before, expected, sel0) {
  const i0 = before.sourceQuotIdxs[0];
  const log = (code, msg) => event(code, msg);

  // A) 한 번에 갈아끼우기: 인용구 텍스트 전체 선택 → 새 <p> HTML 붙여넣기
  {
    const sel = sel0;
    log("SELECT", "인용구 텍스트 선택 chars=" + sel.chars + " inOneHost=" + sel.inOneHost + (sel.skipped ? " (플레이스홀더 " + sel.skipped + "개 제외)" : ""));
    const handled = await pasteViaEvent(frame, expected.html, expected.plain);
    await sleep(700);
    const snap = await editorSnapshot(frame);
    const fixed = snap.ok && snap.sourceQuotIdxs.length === 0 && snap.sourceIdxs.length === 1 && snap.comps[snap.sourceIdxs[0]].type === "text";
    if (fixed) {
      log("STEP", "A) 인용구 위에 그대로 붙여넣기로 교체 확인 (handled=" + handled + ")");
      return { how: "inplace-paste", snap: snap };
    }
    log("STEP", "A) 붙여넣기만으로는 인용구가 그대로임 (handled=" + handled + ", count=" + (snap.ok ? snap.compCount : "?") + ") → Ctrl+Z 후 삭제·재입력 방식으로 전환");
    const restored = await undoToBefore(page, frame, before);
    if (!restored) throw new StageError("restore", "A단계 되돌리기(Ctrl+Z)로 원래 편집 상태가 복원되지 않았습니다. 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
  }

  // B1) 인용구 텍스트 전체 선택 → Backspace 로 비우기
  let sel = await selectQuoteText(frame);
  if (!sel.ok) throw new StageError("select", "대상 인용구 선택 실패: " + sel.reason, EXIT.SAFE_STOP);
  await page.keyboard.press("Backspace").catch(() => {});
  await sleep(600);
  let snap = await editorSnapshot(frame);
  let st = classifyAfterQuoteClear(before, snap);
  log("CLEAR", "B1) 선택 Backspace 후 state=" + st + " comps=" + (snap.ok ? snap.compCount : "?") + "/" + before.compCount + " quotes=" + (snap.ok ? snap.quotationCount : "?"));
  if (st === "text-remains") {
    try {
      await selectQuoteText(frame);
      await frame.evaluate(() => {
        try {
          return document.execCommand("delete");
        } catch (e) {
          return false;
        }
      });
    } catch (e) {}
    await sleep(450);
    snap = await editorSnapshot(frame);
    st = classifyAfterQuoteClear(before, snap);
    log("CLEAR", "B1-b) execCommand delete 후 state=" + st);
  }
  if (st !== "empty-quote" && st !== "removed") {
    throw new StageError("clear-text", "인용구 텍스트를 비우지 못했습니다 (state=" + st + "). 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
  }

  // B2) 빈 인용구에서 Backspace → 인용구 블록 제거/변환
  if (st === "empty-quote") {
    const placed = await placeCaretInEmptyQuote(frame);
    if (!placed.ok) throw new StageError("clear-block", "빈 인용구에 커서를 두지 못했습니다: " + placed.reason, EXIT.SAFE_STOP);
    await sleep(150);
    await page.keyboard.press("Backspace").catch(() => {});
    await sleep(600);
    snap = await editorSnapshot(frame);
    st = classifyAfterCollapse(before, snap);
    log("COLLAPSE", "B2) 빈 인용구 Backspace 후 state=" + st + " comps=" + (snap.ok ? snap.compCount : "?") + " quotes=" + (snap.ok ? snap.quotationCount : "?"));
    if (st !== "removed" && st !== "converted") {
      throw new StageError("collapse-quote", "빈 인용구 블록을 없애지 못했습니다 (state=" + st + "). 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
    }
  } else {
    st = "removed";
  }

  // B3) 새 문단을 넣을 빈 텍스트 슬롯 찾기
  let slot = -1;
  if (st === "converted") {
    slot = i0; // 인용구가 일반 문단으로 바뀐 빈 컴포넌트
  } else {
    slot = findEmptyTextSlot(snap, i0);
    if (slot >= 0) log("SLOT", "B3) 빈 문단 컴포넌트 idx=" + slot + " (compCount=" + snap.compCount + ")");
  }
  if (slot < 0) {
    // 빈 문단이 없으면 커서 위치에서 Enter 로 새 문단을 만든다 (표 안이면 표가 바뀌는지 확인 후 되돌림)
    const ci = await caretInfo(frame);
    log("SLOT", "B3) 빈 문단 없음 → Enter 시도 (caret compIdx=" + ci.compIdx + " type=" + ci.type + ")");
    await page.keyboard.press("Enter").catch(() => {});
    await sleep(600);
    const snapE = await editorSnapshot(frame);
    slot = findEmptyTextSlot(snapE, i0);
    if (slot >= 0 && snapE.compCount === snap.compCount + 1) {
      snap = snapE;
      log("SLOT", "B3) Enter 로 새 빈 문단 idx=" + slot + " 생성");
    } else {
      // Enter 가 표를 바꿨을 수 있음 → Ctrl+Z 로 되돌리고 중단
      await page.keyboard.press("Control+Z").catch(() => {});
      await sleep(500);
      throw new StageError("slot", "새 문단을 넣을 빈 텍스트 컴포넌트를 찾지 못했습니다 (Enter 후 compCount=" + (snapE.ok ? snapE.compCount : "?") + "). 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
    }
  }

  // B4) 빈 슬롯에 '기준과 출처' 문단 HTML 붙여넣기
  let focus = await focusEmptySlot(frame, slot);
  if (!focus.ok) throw new StageError("slot", "빈 문단에 커서를 두지 못했습니다: " + focus.reason, EXIT.SAFE_STOP);
  await sleep(200);
  let handled = await pasteViaEvent(frame, expected.html, expected.plain);
  await sleep(700);
  let after = await editorSnapshot(frame);
  let landedOk = after.ok && after.sourceIdxs.length === 1 && after.comps[after.sourceIdxs[0]].type === "text";
  if (!landedOk && after.ok && after.sourceIdxs.length === 0) {
    // paste-event 가 안 먹었으면 클립보드 Ctrl+V 로 한 번 더
    focus = await focusEmptySlot(frame, slot);
    if (focus.ok) {
      await sleep(150);
      const okClip = await pasteViaClipboard(page, expected.html, expected.plain);
      await sleep(700);
      after = await editorSnapshot(frame);
      log("PASTE", "B4) clipboard Ctrl+V fallback=" + okClip + " sourceIdxs=" + (after.ok ? after.sourceIdxs.join(",") : "?"));
    }
  }
  if (!after.ok || after.sourceIdxs.length !== 1 || after.comps[after.sourceIdxs[0]].type !== "text") {
    throw new StageError("paste", "새 문단 붙여넣기 결과를 확인하지 못했습니다 (sourceIdxs=" + (after.ok ? after.sourceIdxs.join(",") : "?") + "). 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
  }
  const vp = verifyConverted(before, after, expected);
  if (vp.length) throw new StageError("verify", "붙여넣기 후 검증 실패: " + vp.join(" / ") + " — 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
  log("STEP", "B) 삭제·재입력 방식으로 교체 확인 (handled=" + handled + ")");
  return { how: "delete-and-insert", snap: after };
}

// 인용구 → 일반 문단 교체 (여러 단계를 상태 확인하며 진행, 실패 시 저장하지 않고 SAFE_STOP)
//   0) 대상 인용구 표식 + 실제 클릭으로 활성화 (실제 SE ONE 은 클릭해야 편집 커서가 들어간다)
//   1) contenteditable 편집 호스트가 잡히면 기존 경로 A/B (실패 시 원복 확인 후 C로 폴백)
//   2) 없으면(실제 SE ONE) C) 컴포넌트 삭제 → 빈 문단 슬롯 → 새 문단 삽입
async function convertSourceQuotation(page, frame, before, expected) {
  const log = (code, msg) => event(code, msg);

  const marked = await markTargetQuote(frame);
  if (!marked.ok) {
    await dumpQuoteDiagnostics(page, frame, "mark-" + marked.reason);
    throw new StageError("select", "대상 인용구를 찾지 못했습니다: " + marked.reason + " — 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
  }
  const act = await activateQuote(page, frame);
  const pr = act.probe && act.probe.ok ? act.probe : {};
  log(
    "ACTIVATE",
    "인용구 클릭 ok=" + act.ok +
      " · selected=" + !!pr.compSelected + "/" + !!pr.sectionSelected +
      " · contenteditable(대상 안/조상/문서)=" + (pr.ceIn || 0) + "/" + (pr.ancCE ? "있음" : "없음") + "/" + (pr.docCETrue || 0) +
      " · 보이는 버튼=" + JSON.stringify((pr.buttons || []).map((b) => b.t)) +
      " · active=" + (pr.active ? String(pr.active.tag || "") + (pr.active.id ? "#" + String(pr.active.id).slice(0, 28) : "") + "." + String(pr.active.cls || "").slice(0, 40) : "-")
  );
  const afterAct = await editorSnapshot(frame);
  if (afterAct.ok) {
    // 클릭 직후 달라지는 것은 대개 "UI 상태"(선택 클래스·제목 편집 버튼·문단 서식 툴바·플레이스홀더)다.
    // 구조적 내용(제목·컴포넌트 수/종류/글자·인용구 수·OG)만 비교해서, UI·공백·제로폭 문자 변화만 있으면
    // 정상 활성화로 보고 계속한다. 진짜 글자가 바뀌었으면 정확한 diff 를 로그에 남기고 중단(저장 안 함).
    const actDiffs = structuralDiff(before, afterAct);
    if (actDiffs.length) {
      const restoredAct = await undoToBefore(page, frame, before, 3);
      log("ACTIVATE", "인용구 클릭 후 문서 구조가 달라짐 → Ctrl+Z 복원=" + restoredAct + " :: " + actDiffs.slice(0, 4).join(" | "));
      await dumpQuoteDiagnostics(page, frame, "activate-changed-doc");
      throw new StageError(
        "select",
        "인용구를 클릭했을 뿐인데 문서 내용이 달라졌습니다 (" + actDiffs.slice(0, 3).join(" / ") + ") — 저장하지 않고 중단합니다.",
        EXIT.SAFE_STOP
      );
    }
    if (!sameSnapshot(before, afterAct)) {
      log("ACTIVATE", "인용구 클릭 직후 차이는 UI·공백뿐(구조 동일) → 정상 활성화로 간주하고 계속");
    }
  }

  const sel = await selectQuoteText(frame);
  if (sel.ok) {
    try {
      return await convertViaEditableHost(page, frame, before, expected, sel);
    } catch (e) {
      if (e instanceof StageError && (e.exitCode === EXIT.LOGIN_REQUIRED || e.exitCode === EXIT.CAPTCHA || e.exitCode === EXIT.BROWSER)) throw e;
      // 편집 호스트가 잡혔지만 A/B 가 실패 → 원래 상태로 되돌릴 수 있으면 실제 SE ONE 경로 C 시도
      const restored = await undoToBefore(page, frame, before, 6);
      log("SELECT", "A/B 경로 실패(" + shortErr(e) + ") → Ctrl+Z 원복=" + restored + (restored ? " → 컴포넌트 삭제·삽입(C)로 전환" : ""));
      if (!restored) {
        await dumpQuoteDiagnostics(page, frame, "ab-restore-failed");
        throw e;
      }
    }
  } else {
    log("SELECT", "contenteditable 편집 호스트 없음(" + sel.reason + ") → 실제 SE ONE 컴포넌트 삭제·삽입(C) 경로로 진행");
  }
  return await replaceViaComponentDelete(page, frame, before, expected);
}

// ------------------------------------------------------------------ 저장(수정) 흐름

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

// 최종 저장(수정/발행) 버튼 클릭 + 완료 대기.
//   · 패널이 열린 프레임뿐 아니라 같은 페이지의 다른 프레임(최상위/iframe)도 함께 본다.
//   · 클릭 후 패널이 그대로 열려 있고 확인 대화상자도 안 떴으면 선택자를 바꿔가며 한 번 더 누른다
//     (React 곳 이벤트 바인딩 때문에 JS click 이 씹히는 경우가 알려져 있음).
//   · 완료 신호(공개 URL 이동·완료 문구·완료 링크)가 안 보이면 assumed-after-click 으로 돌려주고
//     뒤의 모바일 공개 페이지 검증(tryVerifyLiveFixed)으로 실제 반영을 가린다.
async function clickUpdateAndWait(page, frame, logNo) {
  const scopes = scopeFrames(page, frame);
  let label = "";
  let clicked = false;
  for (const scope of scopes) {
    let btn = null;
    try {
      btn = await firstVisible(scope, S.publishConfirm, T(6000));
    } catch (e) {
      btn = null;
    }
    if (btn) {
      label = btn.selector;
      clicked = await clickLoc(btn.loc, T(6000));
      if (clicked) break;
    }
  }
  if (!clicked) {
    for (const scope of scopes) {
      const c = await clickByLabel(scope, "^(발행|발행하기|수정|수정하기|수정\\s*완료|발행\\s*하기)$", "i", {
        maxLen: 12,
        preferBottom: true,
        excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정",
      });
      if (c) {
        label = "label:" + c.label;
        clicked = true;
        break;
      }
    }
  }
  if (!clicked) throw new StageError("update", "최종 발행/수정 버튼을 찾지 못했습니다.", EXIT.SAFE_STOP);
  event("UPDATE", "final update button clicked: " + label);
  const startUrl = page.url();
  const clickAt = Date.now();
  const deadline = clickAt + T(120000);
  let confirmClicks = 0;
  let completionSeen = false;
  let retryDone = 0;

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
      return { url: hit, logNo: extractLogNo(hit) || logNo, via: "url" };
    }
    const scan = [];
    if (frame) scan.push(frame);
    try {
      const mf = page.mainFrame();
      if (mf && !scan.includes(mf)) scan.push(mf);
    } catch (e) {}
    for (const f of frames) if (!scan.includes(f)) scan.push(f);

    // 저장 클릭이 씹힌 경우(패널이 그대로 열려 있고 확인 대화상자도 없음) → 한 번 더 누른다
    if (retryDone < 2 && Date.now() - clickAt > T(4000) && confirmClicks === 0 && !completionSeen) {
      const stillOpen = await panelOpenIn(page, frame);
      if (stillOpen) {
        let retry = false;
        for (const scope of scopes) {
          const c = await clickByLabel(scope, "^(발행|발행하기|수정|수정하기|수정\\s*완료|발행\\s*하기)$", "i", {
            maxLen: 12,
            preferBottom: true,
            excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정",
          });
          if (c) {
            retry = true;
            retryDone += 1;
            event("UPDATE", "panel still open after click → confirm retry#" + retryDone + " via: " + c.label);
            break;
          }
        }
        if (!retry) retryDone += 1;
        await sleep(900);
        continue;
      }
    }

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
          return { url: h, logNo: extractLogNo(h) || logNo, via: "completion-link" };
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
  if (!completionSeen) event("WARN", "UPDATE 완료 신호(URL·완료 문구)를 보지 못한 채 대기를 끝냈습니다 — 모바일 공개 페이지로 반영 여부를 확인합니다");
  return { url: postUrlFor(logNo), logNo: logNo, via: "assumed-after-click" };
}

async function saveEditedPost(page, frame, logNo) {
  // 패널이 실제로 열린 프레임을 받는다 (에디터 프레임 또는 최상위 문서)
  let panelFrame = await openPublishPanel(page, frame);
  if (!panelFrame || typeof panelFrame.evaluate !== "function") panelFrame = frame;
  await sleep(400);
  const vis = await readPublicVisibility(panelFrame);
  event("VISIBILITY", JSON.stringify(vis));
  if (vis.found && vis.checked === false) {
    throw new StageError("visibility", "전체공개 설정이 해제된 상태로 보여 저장을 중단했습니다 (비공개 전환 방지).", EXIT.SAFE_STOP);
  }
  if (!vis.found) event("WARN", "전체공개(open_public) 표시를 찾지 못했습니다 — 기존 공개 설정 그대로 저장을 시도합니다.");
  const cat = await readSelectedCategory(panelFrame);
  event("CATEGORY", "panel shows: " + cat + " (변경하지 않음)");
  const res = await clickUpdateAndWait(page, panelFrame, logNo);
  event("UPDATE", "clicked; result=" + JSON.stringify(res));
  await sleep(1200);
  return res;
}

// ------------------------------------------------------------------ 수정 화면 열기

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

async function openEditScreen(context, page, logNo) {
  const editUrl = editUrlFor(logNo);
  await gotoPage(page, editUrl);
  let fr = null;
  try {
    fr = await waitForEditor(page, T(25000));
  } catch (e) {
    throw e; // 로그인/CAPTCHA 는 그대로 처리
  }
  if (fr) {
    event("EDIT_OPEN", logNo + " direct edit URL editor found: " + page.url());
    return { page: page, frame: fr, via: "PostUpdateForm" };
  }
  event("FALLBACK", "직접 수정 URL 에서 에디터를 못 찾음 → 공개 글로 이동해 수정 버튼 클릭 시도");
  await gotoPage(page, postUrlFor(logNo));
  let p2 = await findAndClickEditButton(context, page);
  if (!p2) p2 = page;
  try {
    fr = await waitForEditor(p2, T(45000));
  } catch (e) {
    throw e;
  }
  if (fr) {
    event("EDIT_OPEN", logNo + " fallback 수정 button editor found: " + p2.url());
    return { page: p2, frame: fr, via: "post-view-edit-button" };
  }
  await shot(page, "fix_source_quotation_edit_not_opened_" + logNo);
  throw new StageError("edit-open", "수정 화면을 열지 못했습니다 (logNo=" + logNo + "). PostUpdateForm URL 과 공개 글의 수정 버튼 모두에서 에디터가 확인되지 않았습니다.", EXIT.SAFE_STOP);
}

// ------------------------------------------------------------------ 대상 1편 처리

async function processTarget(context, page, target, mode) {
  const logNo = target.logNo;
  const log = (code, msg) => event(code, logNo + " " + msg);
  event("TARGET", logNo + " (" + target.kind + ") expect=" + (target.expect || "-") + " mode=" + mode);

  // 1) 공개 모바일 페이지 선확인 — 이미 고친 글이면 SKIP
  const live = await precheckLive(logNo);
  if (live.state === "ERROR") {
    throw new StageError("precheck", "공개 모바일 페이지를 불러오지 못했습니다: " + (live.error || "?"), EXIT.ERROR);
  }
  log("PRECHECK", "state=" + live.state + " comps=" + live.metrics.compCount + " quotations=" + live.metrics.quotationCount + " og=" + live.metrics.ogCount + " sourceTypes=" + live.metrics.sourceTypes.join(",") + " title=" + String(live.title || "").slice(0, 50));
  if (live.state === "ALREADY_FIXED") {
    event("SKIP", logNo + " 이미 '기준과 출처'가 인용구 밖에 있습니다 (sourceTypes=" + live.metrics.sourceTypes.join(",") + ") — 건드리지 않습니다");
    return { result: "SKIP", detail: "already fixed (sourceTypes=" + live.metrics.sourceTypes.join(",") + ")" };
  }
  if (live.state !== "NEEDS_FIX") {
    throw new StageError("precheck", "공개 모바일 페이지에서 '기준과 출처'를 찾지 못했습니다 (state=" + live.state + ") — 건드리지 않습니다.", EXIT.SAFE_STOP);
  }
  if (live.metrics.sourceQuotationCount !== 1) {
    throw new StageError("precheck", "공개 페이지에 '기준과 출처'를 담은 인용구가 " + live.metrics.sourceQuotationCount + "개입니다 — 하나가 아니면 건드리지 않습니다.", EXIT.SAFE_STOP);
  }
  const beforeLive = { quotationCount: live.metrics.quotationCount, ogCount: live.metrics.ogCount, ogSig: live.metrics.ogSig };

  // 2) 수정 화면 열기
  const opened = await openEditScreen(context, page, logNo);
  page = opened.page;
  let frame = opened.frame;

  // 3) 수정 전 스냅샷 + 대상 확인
  const before = await editorSnapshot(frame);
  if (!before.ok) throw new StageError("snapshot", "수정 화면 본문 스냅샷 실패: " + before.error, EXIT.SAFE_STOP);
  log("EDITOR", "title=" + String(before.titleText || "").slice(0, 70) + " · comps=" + before.compCount + " quotations=" + before.quotationCount + " og=" + before.ogIdxs.length + " sourceIdxs=" + before.sourceIdxs.join(",") + " sourceQuotIdxs=" + before.sourceQuotIdxs.join(","));

  if (!before.titleText || !before.titleText.trim()) throw new StageError("target", "수정 화면 제목이 비어 있습니다 — 다른 화면일 수 있어 중단합니다.", EXIT.SAFE_STOP);
  if (target.expect && normTitle(before.titleText).indexOf(normTitle(target.expect)) < 0) {
    throw new StageError("target", "수정 화면 제목이 기대와 다릅니다 (기대 키워드 '" + target.expect + "', 실제 제목 '" + String(before.titleText).slice(0, 60) + "') — 다른 글을 건드리지 않기 위해 중단합니다.", EXIT.SAFE_STOP);
  }
  if (before.sourceQuotIdxs.length === 0 && before.sourceIdxs.length === 1) {
    event("SKIP", logNo + " 수정 화면에는 이미 '기준과 출처'가 인용구 밖에 있습니다 — 건드리지 않습니다");
    return { result: "SKIP", detail: "editor already plain-text" };
  }
  if (before.sourceQuotIdxs.length !== 1 || before.sourceIdxs.length !== 1) {
    throw new StageError("target", "'기준과 출처'를 담은 컴포넌트가 인용구 " + before.sourceQuotIdxs.length + "개 / 전체 " + before.sourceIdxs.length + "개로 하나가 아닙니다 — 중단합니다.", EXIT.SAFE_STOP);
  }
  const i0 = before.sourceQuotIdxs[0];
  if (before.ogIdxs.length !== live.metrics.ogCount) {
    log("WARN", "OG 카드 수: 수정 화면 " + before.ogIdxs.length + " / 공개 페이지 " + live.metrics.ogCount + " — 다르지만 공개 페이지 수는 기록해 둡니다");
  }
  const lines = before.comps[i0].lines.slice();
  if (lines.length < 2) throw new StageError("target", "대상 인용구의 줄이 " + lines.length + "줄뿐입니다 — 대상이 맞는지 확인할 수 없어 중단합니다.", EXIT.SAFE_STOP);
  const expected = buildExpectedFromLines(lines);
  if (!expected || !/^(이 글의\s*)?기준과\s*출처/.test(expected.head)) {
    throw new StageError("target", "인용구 첫 줄이 '기준과 출처' 형식이 아닙니다 ('" + String(lines[0]).slice(0, 40) + "') — 중단합니다.", EXIT.SAFE_STOP);
  }
  if (expected.flat.indexOf("확인일") < 0) throw new StageError("target", "인용구 안에 '확인일' 줄이 없습니다 — 대상이 맞는지 확인할 수 없어 중단합니다.", EXIT.SAFE_STOP);
  const liveFlat = live.metrics.normalSourceFlat;
  if (liveFlat !== expected.flat) {
    // 차이를 바로 진단할 수 있게 정규화 스니펫과 처음 다른 위치를 함께 남긴다 (예: 편집 화면에만 있는 플레이스홀더 +5자).
    const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n) + "…" : String(s));
    let diffAt = 0;
    const minLen = Math.min(expected.flat.length, liveFlat.length);
    while (diffAt < minLen && expected.flat[diffAt] === liveFlat[diffAt]) diffAt += 1;
    const around = (s) => clip(String(s).slice(Math.max(0, diffAt - 12), diffAt + 28), 44);
    throw new StageError(
      "target",
      "수정 화면 인용구 텍스트가 공개 페이지와 다릅니다 — 중단합니다. (화면 " +
        expected.flat.length +
        "자 / 공개 " +
        liveFlat.length +
        "자 · 차이 " +
        (expected.flat.length - liveFlat.length >= 0 ? "+" : "") +
        (expected.flat.length - liveFlat.length) +
        "자) (화면: \"" +
        clip(expected.flat, 160) +
        "\" / 공개: \"" +
        clip(liveFlat, 160) +
        "\") · 처음 다른 위치 " +
        diffAt +
        " (화면: \"" +
        around(expected.flat) +
        "\" / 공개: \"" +
        around(liveFlat) +
        "\")",
      EXIT.SAFE_STOP
    );
  }
  log("PLAN", "인용구 idx=" + i0 + " · " + expected.lines.length + "줄 → 일반 문단(<p>)으로 교체 예정: " + expected.flat.slice(0, 70) + "…");

  if (mode === "dry-run") {
    event("DRY-RUN", logNo + " 점검만 하고 편집·저장하지 않았습니다. 바뀔 문단: " + JSON.stringify(expected.lines).slice(0, 200));
    return { result: "DRY-RUN", detail: expected.lines.length + " lines" };
  }

  // 4) 인용구 → 문단 교체 (편집 화면 안에서만)
  const conv = await convertSourceQuotation(page, frame, before, expected);
  frame = (await getEditorFrame(page)) || frame;
  let after = conv.snap;
  const afterFetched = await editorSnapshot(frame);
  if (afterFetched.ok) after = afterFetched;
  const vp = verifyConverted(before, after, expected);
  if (vp.length) {
    await shot(page, "fix_source_quotation_verify_" + logNo);
    throw new StageError("verify", "편집 후 검증 실패: " + vp.join(" / ") + " — 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
  }
  event("CONVERTED", logNo + " how=" + conv.how + " · 인용구 " + before.quotationCount + "→" + after.quotationCount + " · OG " + after.ogIdxs.length + " 유지 · 다른 컴포넌트 " + (before.compCount - 1) + "개 그대로");

  if (mode === "rehearse") {
    event("REHEARSE OK", logNo + " 편집·검증까지 확인. 저장(수정) 버튼은 누르지 않았습니다 — 발행 글은 그대로입니다.");
    return { result: "REHEARSE", detail: conv.how };
  }

  // 5) 저장
  await saveEditedPost(page, frame, logNo);
  event("SAVED", logNo + " 수정 버튼 클릭 완료 → 모바일 공개 페이지 확인 시작");

  // 6) 공개 페이지에서 확인
  const vr = await tryVerifyLiveFixed(logNo, beforeLive, target.expect, 24);
  if (!vr.ok) {
    await shot(page, "fix_source_quotation_live_verify_failed_" + logNo);
    throw new StageError(
      "verify-live",
      "수정은 눌렀지만 모바일 공개 페이지에서 반영을 확인하지 못했습니다: " + (vr.problems && vr.problems.length ? vr.problems.join(" / ") : "기준과 출처 상태 미확인") + " — 수동 확인이 필요합니다.",
      EXIT.UNCONFIRMED
    );
  }
  event("LIVE_OK", logNo + " 기준과 출처가 인용구 밖(" + vr.metrics.sourceTypes.join(",") + ")으로 이동 · quotations=" + vr.metrics.quotationCount + " · og=" + vr.metrics.ogCount + " · 제목 유지");
  return { result: "FIXED", detail: "sourceTypes=" + vr.metrics.sourceTypes.join(",") + " how=" + conv.how };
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

// ------------------------------------------------------------------ 정적 자체 점검 (--selftest)

function selectTargets() {
  let list = TARGETS.slice();
  if (LOGNO_RAW) {
    const wants = LOGNO_RAW.split(",")
      .map((s) => s.replace(/[^0-9]/g, ""))
      .filter(Boolean);
    const out = [];
    for (const n of wants) {
      const hit = TARGETS.find((t) => t.logNo === n);
      out.push(hit || { logNo: n, kind: "MANUAL", expect: "" });
    }
    list = out;
  }
  if (LIMIT > 0) list = list.slice(0, LIMIT);
  return list;
}

function runSelftest() {
  const problems = [];
  const ok = (cond, msg) => {
    if (!cond) problems.push(msg);
  };

  // 1) 대상 목록 / 블로그 설정 (--blog=myungli 기본 7편 · savejeong 2편)
  const wantTargets =
    BLOG_KEY === "savejeong"
      ? ["224527917825", "224526033585"]
      : ["224525806477", "224525805169", "224526816478", "224528235348", "224526131420", "224527563676", "224528952980"];
  ok(TARGETS.length === wantTargets.length, "TARGETS length !== " + wantTargets.length + " (" + TARGETS.length + ", blog=" + BLOG_KEY + ")");
  ok(new Set(TARGETS.map((t) => t.logNo)).size === TARGETS.length, "duplicate target logNo");
  for (const n of wantTargets) {
    ok(
      TARGETS.some((t) => t.logNo === n),
      "missing target " + n
    );
  }
  ok(BLOG_ID === BLOG_KEY, "BLOG_ID mismatch: " + BLOG_ID + " vs " + BLOG_KEY);
  ok(
    BLOG_DEF.profile === (BLOG_KEY === "savejeong" ? "C:\\savejeong-profile" : "C:\\myungli-profile"),
    "default profile mismatch (" + BLOG_KEY + "): " + BLOG_DEF.profile
  );
  ok(
    BLOG_DEF.home === (BLOG_KEY === "savejeong" ? "C:\\savejeong-publisher" : "C:\\myungli-publisher"),
    "default home mismatch (" + BLOG_KEY + "): " + BLOG_DEF.home
  );
  for (const t of TARGETS) ok(!!t.expect && t.expect.length >= 3, t.logNo + ": expect keyword missing");
  ok(editUrlFor("224525806477").indexOf("logNo=224525806477") >= 0, "editUrlFor must carry logNo");
  ok(liveVerifyUrl("224525806477").indexOf("224525806477") >= 0, "liveVerifyUrl must carry logNo");
  if (!process.env.MYUNGLI_EDIT_URL) ok(editUrlFor("224525806477").indexOf("blogId=" + BLOG_ID) >= 0, "editUrlFor must carry blogId=" + BLOG_ID);
  if (!process.env.MYUNGLI_LIVE_VERIFY_URL) ok(liveVerifyUrl("224525806477").indexOf("/" + BLOG_ID + "/") >= 0, "liveVerifyUrl must carry /" + BLOG_ID + "/");

  // 2) 문단 HTML 빌더 / 줄 파싱
  const lines1 = quoteLinesFromText("■ 이 글의 기준과 출처\n쿠쿠 공식몰(2026.12.21), 브랜드커넥트 상품 화면\n확인일 2026-12-21");
  ok(lines1.length === 3 && lines1[0] === "■ 이 글의 기준과 출처", "quoteLinesFromText lines");
  const exp1 = buildExpectedFromLines(lines1);
  ok(!!exp1 && exp1.head === "이 글의 기준과 출처", "expected.head must strip ■");
  ok(exp1.flat === "이글의기준과출처쿠쿠공식몰(2026.12.21),브랜드커넥트상품화면확인일2026-12-21", "expected.flat mismatch: " + exp1.flat);
  ok(exp1.html.indexOf('<p style="margin:26px 0 8px 0;color:#6b7280;font-size:13px;line-height:1.65;">') === 0, "source <p> style mismatch");
  ok(exp1.html.indexOf("border") < 0 && exp1.html.indexOf("background") < 0, "source paragraph must stay border/background-free (SE ONE turns styled boxes into se-table)");
  ok(exp1.html.indexOf("<blockquote") < 0, "source paragraph must not contain <blockquote>");
  ok(exp1.html.indexOf('<strong style="color:#4b5563;">이 글의 기준과 출처</strong>') >= 0, "source heading <strong> missing");
  ok(exp1.html.indexOf("<br>쿠쿠 공식몰(2026.12.21), 브랜드커넥트 상품 화면<br>확인일 2026-12-21</p>") >= 0, "source <br> lines missing");
  ok(exp1.html.indexOf("■") < 0, "■ must not appear in rendered HTML");
  const lines2 = quoteLinesFromText("\u200b■ 기준과 출처 (2026.12.23)\u200b\n\u00a0Microsoft Excel 지원 문서\u200b");
  ok(lines2.length === 2 && lines2[0] === "■ 기준과 출처 (2026.12.23)", "zero-width/nbsp cleanup: " + JSON.stringify(lines2));
  const exp2 = buildExpectedFromLines(lines2);
  ok(exp2.head === "기준과 출처 (2026.12.23)" && exp2.flat === "기준과출처(2026.12.23)MicrosoftExcel지원문서", "expected #2 mismatch: " + exp2.flat);

  // 2-b) 간결한 출처 블록: 긴 URL 제거 · 출처 이름/확인일 원문 유지 · 헤더 + 최대 2줄
  const expUrl = buildExpectedFromLines(
    quoteLinesFromText("■ 이 글의 기준과 출처\n기관 안내(2026.12.23), https://example.com/very/long/path?x=1 , 보도자료\n확인일 2026-12-23")
  );
  ok(
    expUrl.lines.length === 3 &&
      expUrl.lines[1].indexOf("http") < 0 &&
      expUrl.lines[1].indexOf("www.") < 0 &&
      expUrl.lines[1].indexOf("기관 안내(2026.12.23)") >= 0 &&
      expUrl.lines[1].indexOf("보도자료") >= 0,
    "URL strip / keep source names: " + JSON.stringify(expUrl.lines)
  );
  ok(expUrl.lines[2] === "확인일 2026-12-23" && expUrl.html.indexOf("확인일 2026-12-23") >= 0, "확인일 line must stay verbatim");
  ok(expUrl.html.indexOf("http") < 0 && expUrl.plain.indexOf("http") < 0, "rendered/plain source block must not carry URLs");
  const exp4 = buildExpectedFromLines(quoteLinesFromText("■ 기준과 출처\n출처 A\n출처 B\n출처 C\n확인일 2026-12-23"));
  ok(
    exp4.lines.length === 3 && exp4.lines[1] === "출처 A, 출처 B, 출처 C" && exp4.lines[2] === "확인일 2026-12-23",
    "cap to header + 2 lines: " + JSON.stringify(exp4.lines)
  );
  ok(exp1.lines.length === 3 && exp1.html.indexOf("border-top") < 0 && exp1.html.indexOf("padding") < 0, "source block must stay concise borderless <p>");

  // 2-c) 편집 화면 전용 빈 출처 안내(플레이스홀더) 줄 제거 — 2026-12-24 실측 9편 전부 +5자 버그
  //   인용구 출처 칸(.se-cite)의 "출처 입력" 이 line 으로 섞여 들어오면 join 쉼표까지 +5자(출처입력 4 + , 1)가 됐다.
  ok(isPlaceholderLine("출처 입력") && isPlaceholderLine("출처를 입력하세요") && isPlaceholderLine("출처를 입력해 주세요"), "placeholder line detector must catch 출처 입력 variants");
  ok(!isPlaceholderLine("출처: 쿠쿠 공식몰") && !isPlaceholderLine("출처를 확인한 기관 안내") && !isPlaceholderLine("정부 출처 보도자료") && !isPlaceholderLine("출처"), "real source lines containing 출처 must never be treated as placeholder");
  const phRaw = ["■ 이 글의 기준과 출처", "쿠쿠 공식몰(2026.12.21)", "출처 입력", "확인일 2026-12-21"];
  const expPh = buildExpectedFromLines(phRaw);
  ok(
    expPh.lines.length === 3 && expPh.lines[1] === "쿠쿠 공식몰(2026.12.21)" && expPh.lines[2] === "확인일 2026-12-21",
    "placeholder line must be stripped from expected lines: " + JSON.stringify(expPh.lines)
  );
  ok(expPh.flat === "이글의기준과출처쿠쿠공식몰(2026.12.21)확인일2026-12-21", "expected.flat must not grow by +5: " + expPh.flat);
  ok(expPh.html.indexOf("출처 입력") < 0 && expPh.plain.indexOf("출처 입력") < 0, "placeholder text must not reach rendered source block");
  const expKeep = buildExpectedFromLines(["■ 기준과 출처", "출처: 쿠쿠 공식몰", "출처를 입력하세요", "확인일 2026-12-21"]);
  ok(
    expKeep.lines.length === 3 && expKeep.lines[1].indexOf("출처: 쿠쿠 공식몰") >= 0 && expKeep.lines[1].indexOf("출처를 입력") < 0,
    "real 출처 line kept while placeholder dropped: " + JSON.stringify(expKeep.lines)
  );

  // 3) 공개(모바일) 페이지 분석기 — 실제 마크업 형태 최소 픽스처
  const fxOg = '<div class="se-component se-oglink se-l-default" id="SE-8"><a href="https://naver.me/ABC">브랜드 상품 카드</a></div>';
  const fxQuot =
    '<div class="se-component se-quotation se-l-default" id="SE-1"><div class="se-component-content"><blockquote class="se-quotation-container"><div class="se-module se-module-text se-quote"><p class="se-text-paragraph"><span>■ 이 글의 기준과 출처</span></p><p class="se-text-paragraph"><span>쿠쿠 공식몰</span></p><p class="se-text-paragraph"><span>확인일 2026-12-21</span></p></div></blockquote></div></div>';
  const fxPlain =
    '<div class="se-component se-text se-l-default" id="SE-9"><div class="se-module se-module-text"><p class="se-text-paragraph"><span><strong>이 글의 기준과 출처</strong></span></p><p class="se-text-paragraph"><span>쿠쿠 공식몰</span></p><p class="se-text-paragraph"><span>확인일 2026-12-21</span></p></div></div>';
  const fxHead = '<div class="se-component se-quotation se-l-default" id="SE-2"><blockquote class="se-quotation-container"><div class="se-module se-module-text se-quote"><p class="se-text-paragraph"><span>지금 가격이 괜찮은 이유</span></p></div></blockquote></div>';
  const a1 = analyzeMobileHtml("<html><body>" + fxHead + fxOg + fxQuot + "</body></html>");
  ok(a1.sourceQuotationCount === 1 && a1.sourceOtherCount === 0 && a1.quotationCount === 2 && a1.ogCount === 1, "analyze needs-fix fixture: " + JSON.stringify({ q: a1.quotationCount, sq: a1.sourceQuotationCount, so: a1.sourceOtherCount, og: a1.ogCount }));
  ok(a1.sourceHasSymbol === true && a1.hasSourceText === true && a1.sourceTypes.join(",") === "se-quotation", "analyze needs-fix flags");
  ok(liveStateFromMetrics(a1) === "NEEDS_FIX", "liveState needs-fix");
  const a2 = analyzeMobileHtml("<html><body>" + fxHead + fxOg + fxPlain + "</body></html>");
  ok(a2.sourceQuotationCount === 0 && a2.sourceOtherCount === 1 && a2.quotationCount === 1 && a2.ogCount === 1, "analyze fixed fixture");
  ok(a2.sourceHasSymbol === false && a2.sourceHasConfirmDate === true && a2.sourceTypes.join(",") === "se-text", "analyze fixed flags");
  ok(liveStateFromMetrics(a2) === "ALREADY_FIXED", "liveState already-fixed");
  const beforeLike = { quotationCount: a1.quotationCount, ogCount: a1.ogCount, ogSig: a1.ogSig };
  const lp1 = liveFixedProblems(a2, beforeLike, "", "");
  ok(lp1.length === 0, "liveFixedProblems should pass: " + lp1.join(","));
  ok(liveFixedProblems(a1, beforeLike, "", "").length > 0, "liveFixedProblems must fail on unfixed page");
  ok(liveFixedProblems(a2, { quotationCount: a1.quotationCount, ogCount: 0, ogSig: "" }, "", "").length > 0, "liveFixedProblems must fail when OG count changed");
  ok(liveFixedProblems(a2, beforeLike, "다른 키워드", "전혀 다른 제목").length > 0, "liveFixedProblems must catch title keyword");
  ok(analyzeMobileHtml("<html><body>없음</body></html>").hasSourceText === false, "analyze empty page");

  // 4) 스냅샷 검증 로직 (가짜 스냅샷)
  const beforeComps = [
    { type: "quotation", flat: "이포스팅은네이버쇼핑커넥트활동의일환으로판매발생시수수료를제공받습니다." },
    { type: "text", flat: "도입문단입니다" },
    { type: "oglink", flat: "브랜드상품카드", isOg: true, hrefs: ["https://naver.me/ABC"] },
    { type: "quotation", flat: "지금가격이괜찮은이유" },
    { type: "text", flat: "본문입니다" },
    { type: "table", flat: "링크줄→https://naver.me/ABC" },
    { type: "quotation", flat: "■" + exp1.flat, lines: lines1 },
  ];
  const afterComps = beforeComps.slice(0, 6).concat([{ type: "text", flat: exp1.flat }]);
  const bSnap = makeSnapshot("테스트 제목 쿠쿠 음식물처리기", beforeComps);
  const aSnap = makeSnapshot("테스트 제목 쿠쿠 음식물처리기", afterComps);
  ok(verifyConverted(bSnap, aSnap, exp1).length === 0, "verifyConverted must pass: " + verifyConverted(bSnap, aSnap, exp1).join("/"));
  // OG 카드가 사라진 경우
  const dropOg = [beforeComps[0], beforeComps[1], beforeComps[3], beforeComps[4], beforeComps[5], { type: "text", flat: exp1.flat }];
  ok(verifyConverted(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", dropOg), exp1).length > 0, "verifyConverted must catch dropped OG card");
  // 제목 변경
  ok(verifyConverted(bSnap, makeSnapshot("다른 제목", afterComps), exp1).length > 0, "verifyConverted must catch title change");
  // 인용구가 그대로 남은 경우
  ok(verifyConverted(bSnap, bSnap, exp1).length > 0, "verifyConverted must fail when nothing changed");
  // 줄이 3개 컴포넌트로 나뉜 경우도 허용
  const splitComps = beforeComps.slice(0, 6).concat([
    { type: "text", flat: "이글의기준과출처" },
    { type: "text", flat: "쿠쿠공식몰(2026.12.21),브랜드커넥트상품화면" },
    { type: "text", flat: "확인일2026-12-21" },
  ]);
  ok(verifyConverted(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", splitComps), exp1).length === 0, "verifyConverted must accept 3 split text components");
  // 문서 끝 빈 문단 컴포넌트를 새 문단 자리로 재사용한 경우(8→7)도 통과해야 한다
  const beforeWithSpare = makeSnapshot("테스트 제목 쿠쿠 음식물처리기", beforeComps.concat([{ type: "text", flat: "" }]));
  ok(verifyConverted(beforeWithSpare, aSnap, exp1).length === 0, "verifyConverted must accept spare trailing empty paragraph reuse: " + verifyConverted(beforeWithSpare, aSnap, exp1).join("/"));
  // 중간의 문단이 비어 버린 경우는 잡아야 한다
  const midEmpty = afterComps.map((c, i) => (i === 1 ? { type: "text", flat: "" } : c));
  ok(verifyConverted(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", midEmpty), exp1).length > 0, "verifyConverted must catch emptied middle component");
  // 다른 컴포넌트가 바뀐 경우
  const changed = afterComps.map((c, i) => (i === 1 ? { type: "text", flat: "도입문단이바뀜" } : c));
  ok(verifyConverted(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", changed), exp1).length > 0, "verifyConverted must catch other component change");
  ok(sameSnapshot(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", beforeComps)) === true, "sameSnapshot equal");
  ok(sameSnapshot(bSnap, aSnap) === false, "sameSnapshot different");
  ok(classifyAfterQuoteClear(bSnap, bSnap) === "text-remains", "classify text-remains");
  const emptyQuoteComps = beforeComps.slice(0, 6).concat([{ type: "quotation", flat: "" }]);
  ok(classifyAfterQuoteClear(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", emptyQuoteComps)) === "empty-quote", "classify empty-quote");
  ok(classifyAfterQuoteClear(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", beforeComps.slice(0, 6))) === "removed", "classify removed");

  // 4-b) 실제 SE ONE(무-contenteditable) 경로의 삭제 후 상태 분류
  //   before: 컴포넌트 8개(기준과 출처 인용구 idx=6 + 끝 빈 문단 idx=7)
  const remBefore = makeSnapshot("테스트 제목 쿠쿠 음식물처리기", beforeComps.concat([{ type: "text", flat: "" }]));
  const removedArr = beforeComps.slice(0, 6).concat([{ type: "text", flat: "" }]);
  ok(classifyRemoval(remBefore, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", removedArr)) === "removed", "classifyRemoval removed");
  const convertedArr = beforeComps.slice(0, 6).concat([{ type: "text", flat: "" }, { type: "text", flat: "" }]);
  ok(classifyRemoval(remBefore, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", convertedArr)) === "converted", "classifyRemoval converted");
  const changedArr = removedArr.map((c, i) => (i === 1 ? { type: "text", flat: "도입문단이바뀜" } : c));
  ok(classifyRemoval(remBefore, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", changedArr)) === "others-changed", "classifyRemoval others-changed");
  const lostQuoteArr = removedArr.map((c, i) => (i === 3 ? { type: "text", flat: c.flat } : c));
  ok(classifyRemoval(remBefore, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", lostQuoteArr)) === "other-quote-lost", "classifyRemoval other-quote-lost");
  ok(classifyRemoval(remBefore, remBefore) === "text-remains", "classifyRemoval text-remains");
  ok(remainingOfQuote(remBefore, 6) === ("■" + exp1.flat).length, "remainingOfQuote counts quote text");
  ok(remainingOfQuote(makeSnapshot("T", emptyQuoteComps), 6) === 0, "remainingOfQuote empty quote = 0");
  ok(remainingOfQuote(makeSnapshot("T", removedArr), 6) === -1, "remainingOfQuote not a quote = -1");

  // 4-c) 구조적 비교(structuralDiff) · 인용구→본문 서식 변환 검증(allowConvertedMark) · 키보드 삭제 noop 판정
  ok(structuralDiff(bSnap, bSnap).length === 0, "structuralDiff identical must be empty");
  ok(structuralDiff(bSnap, aSnap).length > 0, "structuralDiff must catch conversion difference");
  const zwComps = beforeComps.map((c, i) => (i === 1 ? Object.assign({}, c, { flat: c.flat + "\u200b" }) : c));
  ok(structuralDiff(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", zwComps)).length === 0, "structuralDiff must ignore zero-width/whitespace-only changes");
  const uiTitleSnap = makeSnapshot("테스트 제목 쿠쿠 음식물처리기\n위치이동제목 배경", beforeComps);
  ok(structuralDiff(bSnap, uiTitleSnap).length > 0, "structuralDiff must catch real title text change");
  const convertedComps = beforeComps.slice(0, 6).concat([{ type: "text", flat: "■" + exp1.flat }]);
  const convertedSnap = makeSnapshot("테스트 제목 쿠쿠 음식물처리기", convertedComps);
  ok(verifyConverted(bSnap, convertedSnap, exp1).length > 0, "verifyConverted without allowConvertedMark must reject ■ variant");
  ok(
    verifyConverted(bSnap, convertedSnap, exp1, { allowConvertedMark: true }).length === 0,
    "verifyConverted with allowConvertedMark must accept converted body text: " + verifyConverted(bSnap, convertedSnap, exp1, { allowConvertedMark: true }).join("/")
  );
  ok(diffIsOnlyCompTextChange(bSnap, convertedSnap, 6) === false, "diffIsOnlyCompTextChange: type change must be false");
  const editedQuoteComps = beforeComps.map((c, i) => (i === 6 ? Object.assign({}, c, { flat: c.flat.slice(0, -1) }) : c));
  ok(
    diffIsOnlyCompTextChange(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", editedQuoteComps), 6) === true,
    "diffIsOnlyCompTextChange: only target quote text changed → true"
  );
  ok(diffIsOnlyCompTextChange(bSnap, makeSnapshot("테스트 제목 쿠쿠 음식물처리기", beforeComps), 6) === true, "diffIsOnlyCompTextChange: identical snapshots → true");
  ok(structuralDiff(bSnap, uiTitleSnap).join(" ").indexOf("제목 변화") >= 0, "structuralDiff title diff must be descriptive");

  // 5) 소스 자체 점검
  let src = "";
  try {
    src = fs.readFileSync(fileURLToPath(import.meta.url), "utf8");
  } catch (e) {
    problems.push("cannot read self source: " + shortErr(e));
  }
  const required = [
    "224525806477",
    "224525805169",
    "224526816478",
    "224528235348",
    "224526131420",
    "224527563676",
    "224528952980",
    "224527917825",
    "224526033585",
    "--blog",
    "savejeong-profile",
    "cleanSourceLine",
    "PostUpdateForm.naver",
    ".se-quotation",
    ".se-oglink",
    "open_public",
    "chromiumSandbox",
    "se-flayer",
    "layer_publish",
    "--rehearse",
    "--logno",
    "--limit",
    "--dry-run",
    "m.blog.naver.com",
    "se-placeholder",
    "se-cite",
    "cloneNode",
    "isPlaceholderLine",
    "classifyRemoval",
    "remainingOfQuote",
    "markTargetQuote",
    "quoteProbe",
    "activateQuote",
    "tryToolbarDelete",
    "tryConvertQuoteToBody",
    "tryClickEdgeAndDelete",
    "tryKeyboardComponentDelete",
    "tryEraseInsideQuote",
    "eraseQuoteCharsLoop",
    "structuralDiff",
    "diffIsOnlyCompTextChange",
    "describeLandedGroupAny",
    "se-text-format-toolbar-button",
    "se-component-edge-button",
    "input_buffer",
    "noop-text-remains",
    "allowConvertedMark",
    "TITLE_UI_SEL",
    "cleanTitleClone",
    "본문",
    "createSlotByEnter",
    "insertSourceParagraph",
    "dumpQuoteDiagnostics",
    "replaceViaComponentDelete",
    "se-is-selected",
    "data-fsq-del",
    "keyboard-type",
    "panelOpenIn",
    "assumed-after-click",
    "UI_SEL",
  ];
  for (const r of required) {
    if (src.toLowerCase().indexOf(r.toLowerCase()) < 0) problems.push("required token missing in source: " + r);
  }
  ok(src.indexOf("chromiumSandbox: CHROMIUM_SANDBOX") >= 0, "chromiumSandbox: CHROMIUM_SANDBOX missing");
  ok(src.indexOf("clone.querySelectorAll(UI_SEL).forEach") >= 0, "editorSnapshot must strip component toolbar UI (UI_SEL)");
  ok(src.indexOf("cleanTitleClone(titleEl)") >= 0, "editorSnapshot title must strip document-title UI controls (cleanTitleClone)");
  ok(src.indexOf("structuralDiff(before, afterAct)") >= 0, "activateQuote must compare structuralDiff (UI-only changes allowed)");
  ok(src.indexOf("convert-body") >= 0 && src.indexOf("convert-body\", fn: tryConvertQuoteToBody") >= 0, "C0 convert-body stage must be first in replaceViaComponentDelete");
  ok(src.indexOf("--rehearse") >= 0 && src.indexOf("dumpQuoteDiagnostics(page, frame") >= 0, "diagnostic dump wiring missing");
  ok(src.indexOf("sourceParagraphHtmlFromLines") >= 0 && src.indexOf("<p style=\"margin:26px 0 8px 0;color:#6b7280") >= 0, "source paragraph builder missing");
  const bannedFragments = [["se-flayer-unified", "search-input"].join("-"), ["shopping", "connect"].join("-")];
  for (const b of bannedFragments) {
    if (src.toLowerCase().indexOf(b.toLowerCase()) >= 0) problems.push("banned token present in source: " + b);
  }

  if (problems.length) {
    console.log("[SELFTEST FAIL] " + problems.join(" | "));
    return EXIT.ERROR;
  }
  console.log(
    "[SELFTEST OK] blog=" +
      BLOG_KEY +
      " targets=" +
      TARGETS.length +
      " · quote-lines/html/concise-source/analyzer/live-check/verifyConverted/sameSnapshot/classify + source checks passed (" +
      Buffer.byteLength(src, "utf8") +
      " bytes)"
  );
  return EXIT.OK;
}

// ------------------------------------------------------------------ 메인

function printSummary(summary) {
  const lines = ["[SUMMARY]"];
  for (const s of summary) lines.push("  " + s.logNo + "  " + s.result + (s.detail ? "  " + s.detail : "") + (s.code ? "  exit=" + s.code : ""));
  try {
    console.log(lines.join("\n"));
  } catch (e) {}
}

async function main() {
  ensureLogDir();
  const targets = selectTargets();
  event("START", "fix_source_quotation mode=" + MODE + " blog=" + BLOG_ID + " targets=" + targets.map((t) => t.logNo).join(",") + " profile=" + PROFILE_DIR + " home=" + HOME_DIR);
  if (!targets.length) {
    event("WARN", "처리할 대상이 없습니다.");
    return EXIT.OK;
  }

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

  const summary = [];
  let exitCode = EXIT.OK;
  try {
    for (const t of targets) {
      try {
        const r = await processTarget(context, page, t, MODE);
        summary.push({ logNo: t.logNo, result: r.result, detail: r.detail });
      } catch (e) {
        const code = e instanceof StageError ? e.exitCode : EXIT.ERROR;
        if (code === EXIT.LOGIN_REQUIRED || code === EXIT.CAPTCHA || code === EXIT.BROWSER) throw e;
        event("ERROR", t.logNo + " [" + (e && e.stage ? e.stage : "unknown") + "] " + shortErr(e));
        try {
          await shot(page, "fix_source_quotation_error_" + t.logNo);
        } catch (e2) {}
        summary.push({ logNo: t.logNo, result: "FAIL", detail: shortErr(e), code: code });
        if (exitCode === EXIT.OK) exitCode = code;
      }
    }
  } finally {
    await context.close().catch(() => {});
  }

  printSummary(summary);
  const fixed = summary.filter((s) => s.result === "FIXED").length;
  const skipped = summary.filter((s) => s.result === "SKIP").length;
  const failed = summary.filter((s) => s.result === "FAIL").length;
  event("DONE", MODE + " finished fixed=" + fixed + " skip=" + skipped + " fail=" + failed + " exit=" + exitCode);
  return exitCode;
}

// ------------------------------------------------------------------ 시작

function printHelp() {
  console.log(
    [
      "fix_source_quotation.mjs — " + BLOG_ID + " 블로그 '기준과 출처' se-quotation → 짧은 회색 문단(<p>) 교체",
      "",
      "  node tools\\fix_source_quotation.mjs --selftest [--blog=myungli|savejeong]",
      "  node tools\\fix_source_quotation.mjs --dry-run [--blog=myungli|savejeong] [--limit=N] [--logno=...]",
      "  node tools\\fix_source_quotation.mjs --rehearse [--blog=myungli|savejeong] [--limit=N]",
      "  node tools\\fix_source_quotation.mjs [--blog=myungli|savejeong] [--limit=N] [--logno=224525806477]",
      "    (--blog 생략 시 myungli. savejeong 은 blogId=savejeong · 프로필 C:\\savejeong-profile 자동 사용)",
      "",
      "  blog=" + BLOG_ID + " · profile=" + PROFILE_DIR,
      "  대상: " + TARGETS.map((t) => t.logNo + "(" + t.kind + ")").join(", "),
    ].join("\n")
  );
}

if (HELP && !SELFTEST) {
  printHelp();
  process.exit(EXIT.OK);
}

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
