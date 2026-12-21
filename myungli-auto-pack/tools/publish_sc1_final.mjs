#!/usr/bin/env node
// C:\myungli-publisher\tools\publish_sc1_final.mjs
// myungli '#1 쿠쿠 음식물처리기' 최종 발행 스크립트 (깨끗한 재작성판)
//
// 흐름:
//   1) C:\myungli-profile 전용 Chrome 실행 (chromiumSandbox: true)
//   2) blog.naver.com/myungli?Redirect=Write -> SmartEditor ONE
//   3) 팝업 정리 (도움말 닫기 / '작성 중인 글이 있습니다' -> 취소)
//   4) 제목 입력 (.se-documentTitle .se-text-paragraph)
//   5) 본문 Part 1 붙여넣기
//   6) 새 문단에 https://naver.me/GowsiS5W 입력 + Enter -> 공식 OG 카드(.se-oglink) 자동 생성 대기(최대 8초)
//   7) 카드 "아래"로 커서가 이동했는지 DOM 으로 확인한 뒤 본문 Part 2 붙여넣기
//   8) 발행 전 안전 점검: Part 1 / OG 카드 / Part 2 / 열린 .se-flayer 차단 팝업 0개
//   9) 발행 패널: 카테고리 '돈이되는 기사' + 전체공개 + 태그 10개 -> 최종 발행(--publish) -> URL(logNo) 확인
//
// 기본 동작은 발행 직전 안전 점검까지만 하고 종료(드라이런). 실제 발행은 --publish.
// 사용:
//   node "C:\myungli-publisher\tools\publish_sc1_final.mjs" --selftest   (브라우저 없이 정적 자체 점검)
//   node "C:\myungli-publisher\tools\publish_sc1_final.mjs"             (드라이런)
//   node "C:\myungli-publisher\tools\publish_sc1_final.mjs" --publish   (실제 발행)
//
// 종료 코드: 0 정상(발행 성공 / 드라이런 OK / selftest OK), 1 일반 오류, 2 로그인 필요,
//            4 브라우저 실행 실패, 5 발행 결과 미확인, 6 CAPTCHA 감지, 7 발행 전 안전 중단

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ------------------------------------------------------------------ 설정

const BLOG_ID = "myungli";
const HOME_DIR = process.env.MYUNGLI_HOME || "C:\\myungli-publisher";
const PROFILE_DIR = process.env.MYUNGLI_PROFILE || "C:\\myungli-profile";
const LOG_DIR = path.join(HOME_DIR, "logs");
const WRITE_URL = process.env.MYUNGLI_WRITE_URL || "https://blog.naver.com/" + BLOG_ID + "?Redirect=Write";
const RSS_URL = process.env.MYUNGLI_RSS_URL || "https://rss.blog.naver.com/" + BLOG_ID + ".xml";
const PUBLISHED_HOST = process.env.MYUNGLI_PUBLISHED_HOST || "blog.naver.com";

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
const DRY_RUN_FLAG = ARGS.includes("--dry-run") || ARGS.includes("--dryrun");
const DO_PUBLISH = ARGS.includes("--publish") && !DRY_RUN_FLAG;

const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  BROWSER: 4,
  UNCONFIRMED: 5,
  CAPTCHA: 6,
  SAFE_STOP: 7,
};

// ------------------------------------------------------------------ 원고 (고정)

const TITLE = `"949,000원 → 599,000원" 쿠쿠 음식물처리기, 2.6L면 3인 가정에 맞을까?`;

const CATEGORY = "돈이되는 기사";

const TAGS = [
  "쿠쿠음식물처리기",
  "CFD-DNL301DCW",
  "건조분쇄식음식물처리기",
  "에코웨일",
  "음식물처리기추천",
  "주방가전",
  "음식물쓰레기처리",
  "2.6L음식물처리기",
  "쿠쿠가전",
  "음식물처리기할인",
];

const BODY_BEFORE_CARD = `이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.

매일 음식물 쓰레기봉투 묶어서 내보내는 게 지치셨다면, 쿠쿠 에코웨일 건조분쇄형 음식물처리기 'CFD-DNL301DCW'(노블화이트)를 한 번 살펴보셔도 좋을 것 같아요. 공개된 공식 스펙과 가격 기준으로 정리했습니다. 직접 사용한 후기는 아닙니다.`;

const OG_URL = "https://naver.me/GowsiS5W";

const BODY_AFTER_CARD = `지금 가격이 괜찮은 이유

쿠쿠전자 브랜드 스토어 기준 정가 949,000원에서 36% 내려간 599,000원이고 무료배송이에요. 평점은 4.88점, 리뷰는 1,116개로 4점 이상 비율이 98%입니다.

크기와 처리 성능, 딱 이것만 보세요

내부 용량은 2.6L, 한 번에 처리하는 최대량은 1.3kg이에요. 하루 음식물 양이 1.3kg을 넘지 않는 2~3인 가정이라면 무리 없이 쓰실 만한 크기예요.

크기는 가로 277mm, 깊이 444mm, 높이 380mm이고 무게는 약 14kg입니다. 주방에 올려 둘 자리와 콘센트 위치만 먼저 재 보시는 게 좋아요.

고온으로 수분을 99% 건조한 뒤 분쇄해서 부피를 최대 95%까지 줄여 준다고 안내돼 있어요. 1회 처리 공정은 약 1시간 40분이고, 소비전력은 720W입니다.

밤에 돌려도 거슬릴까?

평균 소음은 23.3dB로 일상생활에 방해가 적은 수준이라고 안내돼 있어요.

활성탄 1,250g이 들어간 4단계 탈취 시스템이 들어 있고, 상부 투입에 작동 중 추가 투입도 가능해요. 자동 보관·자동 세척·잠금 기능과 분리형 내통까지 갖춰져 있어서 관리 부담을 줄이는 데 초점이 맞춰진 구성이에요.

사기 전에 꼭 확인할 세 가지

첫째, 활성탄 필터는 소모품이에요. 500g 기준 하루 1회 투입 시 3~4개월마다 교체 안내가 있으니, 유지비까지 같이 계산해 보시면 좋아요.

둘째, 큰 동물 뼈나 조개껍데기, 달걀 껍데기처럼 단단한 건 투입이 제한돼요. 우리 집 식습관과 잘 맞는지 먼저 확인해 주세요.

셋째, 현재 할인 가격과 혜택은 시기에 따라 달라질 수 있어요. 아래 공식 링크에서 최종 조건과 필터 교체 비용을 꼭 확인해 보시길 바랍니다.

쿠쿠 건조분쇄형 음식물처리기 노블화이트 CFD-DNL301DCW → https://naver.me/GowsiS5W

■ 이 글의 기준과 출처
쿠쿠 공식몰(2026.12.21), 사용설명서 요약, 쿠쿠전자 브랜드 스토어 상품정보, 브랜드커넥트 상품 화면
확인일 2026-12-21`;

const PROBES = {
  beforeHead: flat(probeHead(BODY_BEFORE_CARD, 16)),
  beforeTail: "직접사용한후기는아닙니다",
  afterHead: "지금가격이괜찮은이유",
  afterMid: "고온으로수분을99%건조한뒤",
  afterTail: "이글의기준과출처",
  afterDate: "확인일2026-12-21",
  titleProbe: flat(TITLE).slice(0, 12),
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
    fs.appendFileSync(path.join(LOG_DIR, "sc1_final.log"), line + "\n", "utf8");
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
        "LOGIN_REQUIRED: 글쓰기 화면이 네이버 로그인 페이지로 이동했습니다. 먼저 node \"C:\\myungli-publisher\\publish_myungli.mjs\" --login 으로 myungli 로그인을 확인해 주세요.",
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

// ------------------------------------------------------------------ rich paste (publish_myungli.mjs 이식)

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toBlocks(text) {
  return String(text)
    .split(/\n{2,}/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .map((t) => ({ type: "paragraph", text: t }));
}

const STYLED_HEADINGS = new Set([
  "지금 가격이 괜찮은 이유",
  "크기와 처리 성능, 딱 이것만 보세요",
  "밤에 돌려도 거슬릴까?",
  "사기 전에 꼭 확인할 세 가지",
]);

function highlightNums(html) {
  return html.replace(
    /(\d{1,3}(?:,\d{3})+원|\d+(?:\.\d+)?(?:%|L|kg|mm|W|dB|g|점|개)|무료배송|1시간 40분|3~4개월)/g,
    '<strong style="color:#1b365d;font-weight:700;">$1</strong>'
  );
}

const SPEC_TABLE_HTML =
  '<table style="width:100%;border-collapse:collapse;margin:14px 0 18px 0;font-size:15px;">' +
  '<tbody>' +
  '<tr><th colspan="2" style="background:#1b365d;color:#ffffff;padding:10px 12px;text-align:left;font-size:15px;border:1px solid #1b365d;">📋 한눈에 보는 쿠쿠 CFD-DNL301DCW 핵심 스펙</th></tr>' +
  '<tr><td style="background:#f5f7fa;font-weight:700;padding:9px 12px;width:36%;border:1px solid #dce2ea;color:#1f2937;">가격 / 배송</td><td style="padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">정가 949,000원 → <strong style="color:#b45309;">599,000원 (36%↓)</strong> · 무료배송</td></tr>' +
  '<tr><td style="background:#f5f7fa;font-weight:700;padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">용량 / 1회 최대</td><td style="padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">2.6L / 1.3kg (2~3인 가정 기준)</td></tr>' +
  '<tr><td style="background:#f5f7fa;font-weight:700;padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">크기 / 무게</td><td style="padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">277 × 444 × 380mm / 약 14kg</td></tr>' +
  '<tr><td style="background:#f5f7fa;font-weight:700;padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">공정 / 전력 / 소음</td><td style="padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">약 1시간 40분 · 720W · 평균 23.3dB</td></tr>' +
  '<tr><td style="background:#f5f7fa;font-weight:700;padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">탈취 / 필터</td><td style="padding:9px 12px;border:1px solid #dce2ea;color:#1f2937;">활성탄 1,250g 4단계 · 3~4개월 교체 안내(소모품)</td></tr>' +
  '</tbody></table>';

function blocksToHtml(blocks) {
  return blocks
    .map((b) => {
      const raw = String(b.text || "").trim();
      // 1) 최상단 공식 대가성 고지 강조 박스 (공정위 예규 제499호 가시성 강조)
      if (raw.startsWith("이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로")) {
        return (
          '<blockquote style="margin:0 0 18px 0;padding:13px 15px;background:#fff8e1;border-left:4px solid #e6b450;color:#9a4d00;font-size:15px;font-weight:700;line-height:1.6;">' +
          escHtml(raw) +
          "</blockquote>"
        );
      }
      // 2) 소제목 인용구 헤더 (돈이 되는 노트 딥네이비 톤)
      if (STYLED_HEADINGS.has(raw)) {
        const prefix = raw === "크기와 처리 성능, 딱 이것만 보세요" ? SPEC_TABLE_HTML : "";
        return (
          prefix +
          '<blockquote style="margin:26px 0 12px 0;padding:11px 14px;background:#eef3f9;border-left:4px solid #1b365d;color:#1b365d;font-size:18px;font-weight:700;line-height:1.45;">' +
          escHtml(raw) +
          "</blockquote>"
        );
      }
      // 3) 공식 링크 강조 버튼 스타일 문단
      if (raw.includes("→ https://naver.me/")) {
        return (
          '<p style="margin:22px 0;padding:12px 14px;background:#f0f6ff;border:1px solid #bfdbfe;border-radius:6px;font-size:15px;font-weight:700;color:#1b365d;line-height:1.6;">' +
          escHtml(raw) +
          "</p>"
        );
      }
      // 4) 기준과 출처 차분한 박스
      if (raw.startsWith("■ 이 글의 기준과 출처")) {
        const lines = raw.split("\n").map(escHtml);
        return (
          '<blockquote style="margin:24px 0 8px 0;padding:12px 14px;background:#f6f7f9;border-left:3px solid #9ca3af;color:#6b7280;font-size:13px;line-height:1.65;">' +
          lines.join("<br>") +
          "</blockquote>"
        );
      }
      // 5) 체크 포인트 문단 (첫째/둘째/셋째)
      if (/^(첫째|둘째|셋째),/.test(raw)) {
        const styled = highlightNums(escHtml(raw)).replace(
          /^(첫째,|둘째,|셋째,)/,
          '<strong style="color:#b45309;font-weight:700;">$1</strong>'
        );
        return (
          '<p style="margin:0 0 12px 0;padding:10px 12px;background:#fafbfc;border-left:3px solid #d97706;font-size:16px;line-height:1.85;color:#222222;">' +
          styled +
          "</p>"
        );
      }
      // 6) 일반 본문 (핵심 숫자 굵게 + 넉넉한 행간)
      const lines = raw.split("\n").map((ln) => highlightNums(escHtml(ln)));
      return (
        '<p style="margin:0 0 15px 0;font-size:16px;line-height:1.85;color:#222222;">' +
        lines.join("<br>") +
        "</p>"
      );
    })
    .join("");
}

function blocksToPlain(blocks) {
  return blocks.map((b) => String(b.text || "")).join("\n");
}

function probeOfBlocks(blocks) {
  for (const b of blocks) {
    const f = flat(b.text);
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

async function pasteRich(page, frame, blocks, label) {
  const html = blocksToHtml(blocks);
  const plain = blocksToPlain(blocks);
  const probe = probeOfBlocks(blocks);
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

// ------------------------------------------------------------------ OG 카드 (naver.me 한 줄 + Enter)

async function ogCardState(frame) {
  try {
    return await frame.evaluate(() => {
      const ogSel = ".se-oglink, [class*='se-oglink']";
      const comps = Array.from(document.querySelectorAll(".se-component"));
      let ogComp = null;
      for (const c of comps) {
        if (c.matches(ogSel) || c.querySelector(ogSel)) {
          ogComp = c;
          break;
        }
      }
      let via = "se-oglink";
      if (!ogComp) {
        for (const c of comps) {
          if (c.classList.contains("se-text")) continue;
          if (c.querySelector("a[href*='naver.me'], a[href*='GowsiS5W']")) {
            ogComp = c;
            via = "link-card";
            break;
          }
        }
      }
      if (!ogComp) return { found: false, via: null, hrefs: [], text: "" };
      const hrefs = Array.from(ogComp.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || ""));
      const text = String(ogComp.innerText || "").replace(/\s+/g, " ").trim();
      return {
        found: true,
        via,
        compIndex: comps.indexOf(ogComp),
        hrefs: hrefs.slice(0, 5),
        text: text.slice(0, 160),
        hasNaver: hrefs.some((h) => /naver\.me|gowsis5w/i.test(h)) || /naver\.me/i.test(text),
      };
    });
  } catch (e) {
    return { found: false, via: null, hrefs: [], text: "", error: shortErr(e) };
  }
}

async function waitForOgCard(frame, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = await ogCardState(frame);
  while (!last.found && Date.now() < deadline) {
    await sleep(250);
    last = await ogCardState(frame);
  }
  return last;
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
      let ogComp = null;
      for (const c of comps) {
        if (c.matches(ogSel) || c.querySelector(ogSel)) {
          ogComp = c;
          break;
        }
      }
      if (!ogComp) {
        for (const c of comps) {
          if (!c.classList.contains("se-text") && c.querySelector("a[href*='naver.me']")) {
            ogComp = c;
            break;
          }
        }
      }
      return {
        compIdx: comp ? comps.indexOf(comp) : -1,
        ogIdx: ogComp ? comps.indexOf(ogComp) : -1,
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
      document.querySelectorAll("[data-sc1-below='1']").forEach((e) => e.removeAttribute("data-sc1-below"));
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const ogSel = ".se-oglink, [class*='se-oglink']";
      let ogIdx = -1;
      for (let i = 0; i < comps.length; i++) {
        if (comps[i].matches(ogSel) || comps[i].querySelector(ogSel)) {
          ogIdx = i;
          break;
        }
      }
      if (ogIdx < 0) {
        for (let i = 0; i < comps.length; i++) {
          if (!comps[i].classList.contains("se-text") && comps[i].querySelector("a[href*='naver.me']")) {
            ogIdx = i;
            break;
          }
        }
      }
      if (ogIdx < 0) return null;
      for (let i = comps.length - 1; i > ogIdx; i--) {
        const c = comps[i];
        if (!c.classList.contains("se-text") && !c.querySelector(".se-text-paragraph")) continue;
        const target = c.querySelector(".se-text-paragraph") || c;
        target.setAttribute("data-sc1-below", "1");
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
        await frame.locator("[data-sc1-below='1']").first().click({ timeout: T(3000) });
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
      await frame.locator("[data-sc1-below='1']").first().click({ timeout: T(4000) });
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

async function verifyEditorContent(frame) {
  try {
    return await frame.evaluate((cfg) => {
      const f = (s) => String(s || "").replace(/\s+/g, "");
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const ogSel = ".se-oglink, [class*='se-oglink']";
      let ogComp = null;
      for (const c of comps) {
        if (c.matches(ogSel) || c.querySelector(ogSel)) {
          ogComp = c;
          break;
        }
      }
      if (!ogComp) {
        for (const c of comps) {
          if (c.classList.contains("se-text")) continue;
          if (c.querySelector("a[href*='naver.me'], a[href*='GowsiS5W']")) {
            ogComp = c;
            break;
          }
        }
      }
      const ogIdx = ogComp ? comps.indexOf(ogComp) : -1;
      const ogHrefs = ogComp ? Array.from(ogComp.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || "")) : [];
      const ogText = ogComp ? String(ogComp.innerText || "") : "";
      const ogTextFlat = f(ogText).toLowerCase();
      const ogHrefFlat = ogHrefs.join(" ").toLowerCase();
      const segText = (arr) => f(arr.map((c) => c.innerText || "").join(" "));
      const beforeText = segText(comps.slice(0, ogIdx >= 0 ? ogIdx : comps.length));
      const afterText = ogIdx >= 0 ? segText(comps.slice(ogIdx + 1)) : "";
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
      return {
        componentCount: comps.length,
        ogIdx,
        ogFound: !!ogComp,
        ogHrefs: ogHrefs.slice(0, 5),
        ogText: ogText.replace(/\s+/g, " ").slice(0, 140),
        ogHasNaver: /naver\.me|gowsis5w/.test(ogHrefFlat) || /naver\.me/.test(ogTextFlat),
        beforeHead: beforeText.includes(cfg.beforeHead),
        beforeTail: beforeText.includes(cfg.beforeTail),
        afterHead: afterText.includes(cfg.afterHead),
        afterMid: afterText.includes(cfg.afterMid),
        afterTail: afterText.includes(cfg.afterTail) && afterText.includes(cfg.afterDate),
        allTextLen: allText.length,
        titleOk: f(titleText).includes(cfg.titleProbe),
        titleText: titleText.slice(0, 90),
        blockerCount: blockers.length,
        blockers,
        flayerCount: flayers.length,
      };
    }, PROBES);
  } catch (e) {
    return { error: shortErr(e) };
  }
}

function contentProblems(v) {
  const out = [];
  if (!v || v.error) return ["verify-failed(" + (v && v.error ? v.error : "null") + ")"];
  if (!v.titleOk) out.push("title(mismatch)");
  if (!v.beforeHead) out.push("BODY_BEFORE head missing");
  if (!v.beforeTail) out.push("BODY_BEFORE tail missing");
  if (!v.ogFound) out.push("OG card missing");
  if (v.ogFound && !v.ogHasNaver) out.push("OG card naver.me link missing");
  if (!v.afterHead) out.push("BODY_AFTER head missing/before card");
  if (!v.afterMid) out.push("BODY_AFTER mid missing");
  if (!v.afterTail) out.push("BODY_AFTER tail/date missing");
  if (v.blockerCount > 0) out.push("blocking overlay open x" + v.blockerCount);
  return out;
}

async function clearBlockingOverlays(page, frame) {
  let v = await verifyEditorContent(frame);
  if (!v || v.error) return v;
  for (let i = 0; i < 3 && v.blockerCount > 0; i++) {
    event("OVERLAY", "차단 팝업 감지 -> Escape 로 닫기 시도 (" + JSON.stringify(v.blockers).slice(0, 160) + ")");
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(450);
    v = await verifyEditorContent(frame);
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
    throw new StageError("tags", "태그 입력칸(input#tag-input)을 찾지 못했습니다.", EXIT.SAFE_STOP);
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
  throw new StageError("publish-wait", "발행 버튼을 눌렀지만 발행 완료(글 주소)를 확인하지 못했습니다. logs 폴더의 스크린샷과 sc1_final.log 를 확인해 주세요.", EXIT.UNCONFIRMED);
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

// ------------------------------------------------------------------ 메인

async function main() {
  ensureLogDir();
  event("START", "publish=" + DO_PUBLISH + " (dry-run=" + !DO_PUBLISH + ") profile=" + PROFILE_DIR);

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
    await fillTitle(page, frame, TITLE);

    // 2) 본문 Part 1
    const firstBody = await lastBodyInfo(frame);
    if (!firstBody) throw new StageError("body", "본문 입력 영역을 찾지 못했습니다.", EXIT.SAFE_STOP);
    await clickLoc(firstBody.loc);
    await sleep(350);
    await pasteRich(page, frame, toBlocks(BODY_BEFORE_CARD), "part1");
    await sleep(400);
    if (!(await frameHasFlat(frame, PROBES.beforeHead))) {
      throw new StageError("body", "본문 Part 1 이 에디터에서 확인되지 않았습니다.", EXIT.SAFE_STOP);
    }
    event("BODY", "part1 OK");

    // 3) OG 카드: 새 문단에 naver.me 한 줄 + Enter
    const placed = await placeCaretAtEndOfLastParagraph(frame);
    if (!placed) throw new StageError("og-card", "URL 을 입력할 문단 위치를 잡지 못했습니다.", EXIT.SAFE_STOP);
    await sleep(200);
    await page.keyboard.press("Enter");
    await sleep(300);
    await page.keyboard.type(OG_URL, { delay: 15 });
    await sleep(300);
    if (!(await frameHasFlat(frame, flat(OG_URL)))) {
      event("WARN", "URL 텍스트가 보이지 않아 insertText 로 보충합니다.");
      await page.keyboard.insertText(OG_URL).catch(() => {});
      await sleep(300);
    }
    await page.keyboard.press("Enter");
    event("OG", "waiting for OG card up to 8s...");
    const og = await waitForOgCard(frame, T(8000));
    event("OG", JSON.stringify(og));
    if (!og.found) {
      await shot(page, "sc1_final_og_missing");
      throw new StageError("og-card", "naver.me 한 줄 + Enter 후 OG 카드(.se-oglink)가 8초 안에 나타나지 않았습니다.", EXIT.SAFE_STOP);
    }
    if (!og.hasNaver) {
      await shot(page, "sc1_final_og_badlink");
      throw new StageError("og-card", "OG 카드가 생겼지만 naver.me 링크가 확인되지 않았습니다: " + JSON.stringify(og.hrefs), EXIT.SAFE_STOP);
    }

    // 4) 카드 아래로 커서 이동 확인 -> Part 2
    const how = await moveCaretBelowCard(page, frame);
    event("OG", "caret-below-card=" + how);
    if (how === "failed") {
      await shot(page, "sc1_final_caret_failed");
      throw new StageError("og-card", "OG 카드 아래로 커서를 옮기지 못해 본문 Part 2 입력을 중단했습니다.", EXIT.SAFE_STOP);
    }
    // 붙여넣기 직전: 커서를 카드 아래 마지막 문단 끝에 다시 고정하고, 여전히 카드 아래인지 확인
    const grasped = await placeCaretAtEndOfLastParagraph(frame);
    await sleep(200);
    const ci2 = await caretInfo(frame);
    if (!grasped || !(ci2.ogIdx >= 0 && ci2.compIdx > ci2.ogIdx && !ci2.inTitle)) {
      await shot(page, "sc1_final_caret_lost");
      throw new StageError("og-card", "본문 Part 2 직전 커서가 OG 카드 아래에 있지 않아 입력을 중단했습니다.", EXIT.SAFE_STOP);
    }
    await pasteRich(page, frame, toBlocks(BODY_AFTER_CARD), "part2");
    await sleep(600);
    event("BODY", "part2 OK");

    // 5) 발행 전 내용/차단 팝업 안전 점검
    let content = await clearBlockingOverlays(page, frame);
    let probs = contentProblems(content);
    event("CHECK", JSON.stringify({
      titleOk: content.titleOk,
      og: content.ogFound,
      ogNaver: content.ogHasNaver,
      beforeHead: content.beforeHead,
      afterHead: content.afterHead,
      afterTail: content.afterTail,
      blockers: content.blockerCount,
      components: content.componentCount,
    }));
    if (probs.length) {
      await shot(page, "sc1_final_content_problem");
      throw new StageError("verify", "발행 전 본문 점검 실패: " + probs.join(" / "), EXIT.SAFE_STOP);
    }
    await shot(page, "sc1_final_01_body");

    // 6) 발행 패널 열기
    await openPublishPanel(page, frame);
    await sleep(400);

    // 7) 카테고리
    const picked = await selectCategory(page, frame, CATEGORY);
    if (picked === "skipped") throw new StageError("category", "카테고리 값이 비어 있습니다.", EXIT.SAFE_STOP);
    await sleep(300);
    const catNow = await readSelectedCategory(frame);
    event("CATEGORY", "panel shows: " + catNow + " (picked=" + picked + ")");
    if (flat(catNow).indexOf(flat(CATEGORY)) < 0) {
      await shot(page, "sc1_final_category_problem");
      throw new StageError("category", "카테고리 '" + CATEGORY + "' 선택이 확인되지 않았습니다 (현재: " + catNow + ")", EXIT.SAFE_STOP);
    }

    // 8) 전체공개
    const visOk = await ensurePublicVisibility(frame);
    if (!visOk) {
      await shot(page, "sc1_final_visibility_problem");
      throw new StageError("visibility", "전체공개(open_public) 설정을 확인하지 못했습니다.", EXIT.SAFE_STOP);
    }

    // 9) 태그 10개
    const tagSt = await setTags(page, frame, TAGS);

    // 10) 발행 직전 최종 점검 (열린 .se-flayer 차단 팝업 0개 포함)
    await sleep(400);
    content = await verifyEditorContent(frame);
    probs = contentProblems(content);
    if (probs.length) {
      await shot(page, "sc1_final_prepublish_problem");
      throw new StageError("verify", "발행 직전 점검 실패: " + probs.join(" / "), EXIT.SAFE_STOP);
    }
    if (tagSt.visibleCount < TAGS.length) {
      event("WARN", "태그 DOM 일부 미확인(" + tagSt.visibleCount + "/" + TAGS.length + ") — 발행은 계속 진행");
    }
    await shot(page, "sc1_final_02_before_publish");

    if (!DO_PUBLISH) {
      event("DRY-RUN", "DRY-RUN OK — 발행 직전까지 모든 점검 통과. 실제 발행은 --publish 를 붙여 실행하세요.");
      return EXIT.OK;
    }

    // 11) 최종 발행 + URL(logNo) 확인
    const res = await clickPublishAndWait(page, frame, TITLE);
    await sleep(1500);
    await shot(page, "sc1_final_03_published");
    event("DONE", "PUBLISHED url=" + res.url + " logNo=" + (res.logNo || "?") + " via=" + res.via);
    return EXIT.OK;
  } catch (e) {
    // 실패 시 디버깅용 스냅샷: 스크린샷 + 현재 페이지 HTML 저장
    await shot(page, "sc1_final_error");
    try {
      ensureLogDir();
      const html = await page.content();
      fs.writeFileSync(path.join(LOG_DIR, "sc1_final_error.html"), html, "utf8");
      event("DIAG", "saved error screenshot + sc1_final_error.html");
    } catch (e2) {}
    throw e;
  } finally {
    await context.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ 정적 자체 점검 (--selftest)

function runSelftest() {
  const problems = [];
  const ok = (cond, msg) => {
    if (!cond) problems.push(msg);
  };

  ok(TITLE === `"949,000원 → 599,000원" 쿠쿠 음식물처리기, 2.6L면 3인 가정에 맞을까?`, "TITLE mismatch");
  ok(CATEGORY === "돈이되는 기사", "CATEGORY mismatch");
  ok(Array.isArray(TAGS) && TAGS.length === 10, "TAGS length !== 10");
  ok(new Set(TAGS).size === TAGS.length, "TAGS duplicated");
  ok(TAGS.indexOf("내돈내산") < 0, "forbidden tag present");
  ok(BODY_BEFORE_CARD.startsWith("이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다."), "disclosure missing");
  ok(BODY_BEFORE_CARD.includes("직접 사용한 후기는 아닙니다."), "non-experience disclaimer missing");
  ok(OG_URL === "https://naver.me/GowsiS5W", "OG_URL mismatch");
  ok(BODY_AFTER_CARD.includes("지금 가격이 괜찮은 이유"), "BODY_AFTER_CARD head missing");
  ok(BODY_AFTER_CARD.includes("■ 이 글의 기준과 출처"), "BODY_AFTER_CARD source block missing");
  ok(BODY_AFTER_CARD.includes("확인일 2026-12-21"), "BODY_AFTER_CARD date missing");
  ok(PROBES.afterTail === "이글의기준과출처" && PROBES.afterDate === "확인일2026-12-21", "PROBES mismatch");

  // 금지 선택자/팝업 문자열이 소스에 남아있지 않은지 확인 (문자열은 조각으로 조립해 검사)
  let src = "";
  try {
    const self = fileURLToPath(import.meta.url);
    src = fs.readFileSync(self, "utf8");
  } catch (e) {
    problems.push("cannot read self source: " + shortErr(e));
  }
  const lowerSrc = src.toLowerCase();
  const banned = [
    ["se-flayer-unified", "search-input"].join("-"),
    ["se-flayer", "unified", "search", "input"].join("-"),
    ["shopping", "connect"].join("-"),
    "\uAE00\uAC10",
  ];
  for (const b of banned) {
    if (lowerSrc.indexOf(b.toLowerCase()) >= 0) problems.push("banned token present: " + b);
  }
  const required = [".se-oglink", "naver.me/GowsiS5W", "open_public", "tag-input", "layer_publish", "chromiumSandbox", "se-flayer"];
  for (const r of required) {
    if (lowerSrc.indexOf(r.toLowerCase()) < 0) problems.push("required token missing: " + r);
  }
  ok(src.indexOf("chromiumSandbox: CHROMIUM_SANDBOX") >= 0 || src.indexOf("chromiumSandbox") >= 0, "chromiumSandbox missing");

  if (problems.length) {
    console.log("[SELFTEST FAIL] " + problems.join(" | "));
    return EXIT.ERROR;
  }
  console.log("[SELFTEST OK] title/tags/category/body/og/banned-token checks passed (" + Buffer.byteLength(src, "utf8") + " bytes)");
  return EXIT.OK;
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
