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

async function openPublishPanel(page, frame) {
  if (await layerOpen(frame)) return true;
  let opener = await firstVisible(frame, S.publishOpen, T(8000));
  if (!opener) {
    for (const scope of [frame, page.mainFrame()]) {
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
      // 플레이스홀더(.se-placeholder 등)와, 내용이 플레이스홀더뿐이라 비어 버린 출처 칸(.se-cite)을 뺀 복제본.
      const cleanClone = (el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll(PH_SEL).forEach((n) => n.remove());
        clone.querySelectorAll(CITE_SEL).forEach((n) => {
          const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          if (t.length === 0 || PH_LINE_RE.test(t)) n.remove();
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
      const titleText = titleEl ? String(cleanText(titleEl)).trim() : "";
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

function verifyConverted(before, after, expected) {
  const probs = [];
  if (!before || !before.ok || !after || !after.ok) return ["스냅샷 실패"];
  if (normTitle(before.titleText) !== normTitle(after.titleText)) probs.push("제목이 바뀜");
  if (after.quotationCount !== before.quotationCount - 1) probs.push("인용구 수가 " + after.quotationCount + " (기대 " + (before.quotationCount - 1) + ")");
  if ((after.ogIdxs || []).length !== (before.ogIdxs || []).length) probs.push("OG 카드 수 " + (after.ogIdxs || []).length + "/" + (before.ogIdxs || []).length);
  const ogSig = (s) => (s.ogHrefs || []).map((h) => h.slice().sort().join(",")).join("||");
  if (ogSig(after) !== ogSig(before)) probs.push("OG 카드 링크가 바뀜");
  if (after.sourceQuotIdxs.length) probs.push("아직 인용구 안에 기준과 출처가 남음 x" + after.sourceQuotIdxs.length);
  const i0 = before.sourceQuotIdxs[0];
  const g = describeLandedGroup(after, i0, expected.flat);
  if (!g.ok) return probs.concat([g.why]);
  const seqBefore = coreSeq(before, i0, 1);
  const seqAfter = coreSeq(after, i0, g.len);
  if (seqBefore !== seqAfter) probs.push("다른 컴포넌트 내용이 바뀜");
  return probs;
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

async function undoToBefore(page, frame, before) {
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Control+Z").catch(() => {});
    await sleep(550);
    const s = await editorSnapshot(frame);
    if (sameSnapshot(before, s)) return true;
  }
  return false;
}

// 인용구 → 일반 문단 교체 (여러 단계를 상태 확인하며 진행, 실패 시 저장하지 않고 SAFE_STOP)
async function convertSourceQuotation(page, frame, before, expected) {
  const i0 = before.sourceQuotIdxs[0];
  const log = (code, msg) => event(code, msg);

  // A) 한 번에 갈아끼우기: 인용구 텍스트 전체 선택 → 새 <p> HTML 붙여넣기
  {
    const sel = await selectQuoteText(frame);
    if (!sel.ok) throw new StageError("select", "대상 인용구 선택 실패: " + sel.reason, EXIT.SAFE_STOP);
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

async function clickUpdateAndWait(page, frame, logNo) {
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
      return { url: hit, logNo: extractLogNo(hit) || logNo, via: "url" };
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
  return { url: postUrlFor(logNo), logNo: logNo, via: "assumed-after-click" };
}

async function saveEditedPost(page, frame, logNo) {
  await openPublishPanel(page, frame);
  await sleep(400);
  const vis = await readPublicVisibility(frame);
  event("VISIBILITY", JSON.stringify(vis));
  if (vis.found && vis.checked === false) {
    throw new StageError("visibility", "전체공개 설정이 해제된 상태로 보여 저장을 중단했습니다 (비공개 전환 방지).", EXIT.SAFE_STOP);
  }
  if (!vis.found) event("WARN", "전체공개(open_public) 표시를 찾지 못했습니다 — 기존 공개 설정 그대로 저장을 시도합니다.");
  const cat = await readSelectedCategory(frame);
  event("CATEGORY", "panel shows: " + cat + " (변경하지 않음)");
  const res = await clickUpdateAndWait(page, frame, logNo);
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
  ];
  for (const r of required) {
    if (src.toLowerCase().indexOf(r.toLowerCase()) < 0) problems.push("required token missing in source: " + r);
  }
  ok(src.indexOf("chromiumSandbox: CHROMIUM_SANDBOX") >= 0, "chromiumSandbox: CHROMIUM_SANDBOX missing");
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
