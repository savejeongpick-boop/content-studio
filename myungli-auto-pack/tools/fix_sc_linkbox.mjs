#!/usr/bin/env node
// C:\myungli-publisher\tools\fix_sc_linkbox.mjs
// myungli 블로그의 이미 발행된 쇼핑커넥트(SC) 글 4편에서, 맨 아래 공식 '링크 박스'(하늘색 박스) 안의
// 평문 https://naver.me/... 주소를 '클릭 가능한 링크'(<a href>, SE ONE se-link)로 바꾼다.
//
//  2026-12-25 진단(실제 공개 페이지 m.blog.naver.com/myungli/{logNo}):
//    - OG 카드(se-oglink)는 이미 이미지·카드가 링크됨.
//    - 링크 박스는 SE ONE 이 <p style="...border:1px solid #bfdbfe;background:#f0f6ff;"> 를
//      한 칸짜리 표(se-table, td style 'border:1px solid #bfdbfe;background-color:#f0f6ff;')로 저장한 컴포넌트다.
//      그 안 문단: <span style="color:#1b365d;background-color:#f0f6ff;" class="se-fs-fs15 ..."><b>제품명 → https://naver.me/XXXX</b></span>
//      → 주소가 <a> 없이 평문이라 클릭이 안 됐다.
//    - 새 발행분(publish_sc_queue.mjs 4942dce)과 savejeong 여행커넥트 글은 주소를 <a href> 로 붙여넣어
//      SE ONE 이 a.se-link(__se_link) 로 저장한다:  <a href="..." class="se-link __se_link" target="_blank"><u><b>URL</b></u></a>
//      이 스크립트는 기존 4편의 링크 박스 안 평문 URL만 같은 모양의 <a href> 링크로 바꾼다.
//
//  대상 (myungli, 이미 발행됨 · 2026-12-25 09:44 KST 실측):
//    224525806477  SC #1 쿠쿠 음식물처리기      링크 박스 1개 · https://naver.me/GowsiS5W
//    224525805169  SC #2 크룹스 커피머신        링크 박스 1개 · https://naver.me/5p0pqi6Q
//    224526816478  SC #3 스파오 레깅스·타이즈   링크 박스 2개 · https://naver.me/5LQ27bvm / https://naver.me/FfsTBwkl
//    224528235348  SC #4 올지 논슬립 옷걸이     링크 박스 1개 · https://naver.me/FhuXf5nT
//    (savejeong 여행커넥트 3편은 이미 정상 <a> 링크라 이 스크립트는 myungli 4편만 다룬다)
//
//  원칙 / 안전 가드
//    - 제목·OG 카드·이미지·본문 나머지·대가성 고지·인용구·기준과 출처·카테고리·공개 설정(발행 시간/예약)은 건드리지 않는다.
//    - 공개 페이지를 먼저 읽어 링크 박스 수·slug 를 확인하고, 이미 <a> 가 걸린 편은 ALREADY_FIXED 로 SKIP.
//    - 수정 화면(PostUpdateForm.naver)에서 링크 박스는 se-table 컴포넌트(td style #bfdbfe/#f0f6ff + naver.me →)로 찾는다.
//    - 편집은 실제 SE ONE(무-contenteditable) 실측 패턴: 링크 박스 문단을 클릭 → 포커스 iframe#input_buffer →
//      URL 글자만 선택(Shift+←, 실패 시 마우스 드래그) → 링크 적용.
//      2026-12-25 PC 실측: 합성 paste-event 는 SE ONE 표 셀에서 handled=true 만 받고 링크를 못 걸었고,
//      기본 도구막대 '링크'(se-oglink-toolbar-button)는 OG 카드용이라 선택 글자에 링크를 걸지 못한다.
//      공식 안내대로 선택한 글자에 링크를 거는 것은 속성 도구 막대의 [링크] 버튼(또는 Ctrl+K)이다.
//      → 적용 순서: ① 선택 직후 속성 도구막대 [링크] 버튼 다이얼로그(mousedown 기본동작 차단으로 선택 유지) →
//                    ② Ctrl+K 링크 팝업 → ③ 실제 클립보드 Ctrl+V → ④ 합성 paste-event.
//      - 선택 글자 검증(getSelection) → 적용 직전/직후 스냅샷 비교 → 어긋나면 다이얼로그를 닫고 Ctrl+Z 로 원복·재선택 후 다음 방법,
//        모든 방법 실패 시 저장하지 않고 SAFE_STOP(exit 7) + 진단 덤프(툴바 버튼·입력칸·레이어 후보 포함)·스크린샷.
//      - 실패한 선택으로 인한 중복 텍스트(URL 2번)나 다른 컴포넌트 변화는 즉시 잡아 원복한다.
//    - 저장(수정) 버튼을 누르기 전에 같은 화면에서 [제목][컴포넌트 수/종류][다른 컴포넌트 전체 글자·링크]
//      [OG 카드][이미지 src]가 수정 전과 같은지, 바뀐 것이 '링크 박스 href 추가'뿐인지 대조한다.
//      하나라도 다르면 저장하지 않고 SAFE_STOP(exit 7).
//    - 저장 후에는 모바일 공개 페이지(m.blog.naver.com/myungli/{logNo})에서 링크 박스 URL 이 <a> 안에만 있고
//      평문이 0개인지, 제목·OG 카드가 그대로인지 확인한다.
//    - 스냅샷은 실제 SE ONE UI(툴바 버튼·제목 편집 컨트롤·인용구 출처 플레이스홀더 '출처 입력'·이미지 위
//      '대표'/'AI활용설정' 배지)를 걷어낸 뒤 비교한다 — 2026-12-24 fix_source_quotation.mjs 실측 함정 회피.
//    - 사람형 딜레이(클릭·키·붙여넣기·박스 사이·저장 전 검토) 기본 ON. HUMAN_TYPING=0 이면 끔, HUMAN_TYPING_SCALE 로 배율.
//
//  사용 (C:\myungli-publisher 에서):
//    node tools\fix_sc_linkbox.mjs --selftest        브라우저 없이 정적 자체 점검
//    node tools\fix_sc_linkbox.mjs --dry-run         수정 화면만 열어 대상·계획만 확인 (편집·저장 안 함)
//    node tools\fix_sc_linkbox.mjs --dry-run --limit=1
//    node tools\fix_sc_linkbox.mjs --live            실제 수정 (--live 생략해도 기본 live)
//    node tools\fix_sc_linkbox.mjs --live --logno=224526816478
//
//  종료 코드: 0 성공/SKIP/dry-run/selftest, 1 일반 오류, 2 로그인 필요, 4 브라우저 실패,
//             5 수정 결과 미확인, 6 CAPTCHA, 7 수정 전 안전 중단

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ------------------------------------------------------------------ 설정

const ARGS = process.argv.slice(2);
const SELFTEST = ARGS.includes("--selftest");
const DRY_RUN = ARGS.includes("--dry-run") || ARGS.includes("--dryrun");
const LIVE_FLAG = ARGS.includes("--live");
const HELP = ARGS.includes("--help") || ARGS.includes("-h");

const MODE = SELFTEST ? "selftest" : DRY_RUN ? "dry-run" : "live";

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

const BLOG_ID = "myungli";

// 대상 4편 — logNo / 구분 / 수정 화면 제목에 반드시 있어야 하는 키워드(다른 글 오수정 방지) /
// 공개 페이지에서 확인된 링크 박스 수 / 링크 박스 안 naver.me slug(대소문자 구분, 발급 그대로)
const TARGETS = [
  { logNo: "224525806477", kind: "SC #1", expect: "쿠쿠 음식물처리기", boxCount: 1, slugs: ["GowsiS5W"] },
  { logNo: "224525805169", kind: "SC #2", expect: "크룹스 초슬림 커피머신", boxCount: 1, slugs: ["5p0pqi6Q"] },
  { logNo: "224526816478", kind: "SC #3", expect: "스파오 웜테크 레깅스", boxCount: 2, slugs: ["5LQ27bvm", "FfsTBwkl"] },
  { logNo: "224528235348", kind: "SC #4", expect: "올지 논슬립 옷걸이", boxCount: 1, slugs: ["FhuXf5nT"] },
];

function envPick(names) {
  for (const n of names) {
    if (n && Object.prototype.hasOwnProperty.call(process.env, n) && process.env[n] !== "") return process.env[n];
  }
  return "";
}

const HOME_DIR = envPick(["MYUNGLI_HOME", "FIX_LINKBOX_HOME"]) || "C:\\myungli-publisher";
const PROFILE_DIR = envPick(["MYUNGLI_PROFILE", "FIX_LINKBOX_PROFILE"]) || "C:\\myungli-profile";
const LOG_DIR = path.join(HOME_DIR, "logs");
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

const PUBLISHED_HOST = envPick(["MYUNGLI_PUBLISHED_HOST", "FIX_LINKBOX_PUBLISHED_HOST"]) || "blog.naver.com";

const RAW_SCALE = Number(process.env.MYUNGLI_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(20, Math.round(ms * SCALE));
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

// ------------------------------------------------------------------ 사람형 딜레이 (publish_myungli.mjs 와 같은 방식)

const HUMAN_ON = process.env.HUMAN_TYPING !== "0";
const RAW_HUMAN_SCALE = Number(process.env.HUMAN_TYPING_SCALE || 1);
const HUMAN_SCALE = Number.isFinite(RAW_HUMAN_SCALE) && RAW_HUMAN_SCALE >= 0 ? RAW_HUMAN_SCALE : 1;
const HUMAN_CFG = {
  dwell: [1200, 2500], // 편집 시작 전 화면을 읽는 체류
  click: [180, 420], // 클릭 전 마우스 이동 멈춤
  press: [40, 110], // 마우스 누름~뗌
  key: [25, 70], // 선택 키(Shift+←) 한 번 사이
  beforePaste: [250, 550], // 붙여넣기 전 숨 고르기
  afterPaste: [700, 1300], // 붙여넣기 뒤 반영 대기
  betweenBoxes: [900, 1800], // 링크 박스 사이 휴지
  review: [1500, 3000], // 수정 버튼 전 최종 검토
};
let humanStats = { delays: 0, delayMs: 0, delayMin: null, delayMax: 0 };

function humanDelay(minMs, maxMs) {
  const a = Math.min(minMs, maxMs);
  const b = Math.max(minMs, maxMs);
  const raw = a + (b - a) * ((Math.random() + Math.random()) / 2);
  humanStats.delays += 1;
  humanStats.delayMs += raw;
  humanStats.delayMin = humanStats.delayMin == null ? raw : Math.min(humanStats.delayMin, raw);
  humanStats.delayMax = Math.max(humanStats.delayMax, raw);
  return raw;
}
async function humanSleep(minMs, maxMs) {
  if (!HUMAN_ON) return 0;
  const ms = Math.max(0, Math.round(humanDelay(minMs, maxMs) * HUMAN_SCALE));
  if (ms > 0) await sleep(ms);
  return ms;
}
function humanModeLine() {
  return "enabled=" + HUMAN_ON + " scale=" + HUMAN_SCALE + " dwell=" + HUMAN_CFG.dwell.join("~") + "ms click=" + HUMAN_CFG.click.join("~") + "ms key=" + HUMAN_CFG.key.join("~") + "ms paste=" + HUMAN_CFG.beforePaste.join("~") + "ms/" + HUMAN_CFG.afterPaste.join("~") + "ms review=" + HUMAN_CFG.review.join("~") + "ms";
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
  return s.split("\n")[0].slice(0, 480);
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
    return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date());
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
    fs.appendFileSync(path.join(LOG_DIR, "fix_sc_linkbox.log"), line + "\n", "utf8");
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

// ------------------------------------------------------------------ 링크 박스 URL / 앵커 HTML

const NAVER_ME_URL_SRC = "https?:\\/\\/naver\\.me\\/[A-Za-z0-9]+";
const NAVER_ME_URL_RE = new RegExp(NAVER_ME_URL_SRC, "g");
const NAVER_ME_ONE_RE = new RegExp(NAVER_ME_URL_SRC);

function slugOf(u) {
  const m = String(u == null ? "" : u).match(/naver\.me\/([A-Za-z0-9]+)/i);
  return m ? m[1] : "";
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// 새 발행기(publish_sc_queue.mjs linkAnchorHtml)와 완전히 같은 앵커 HTML.
// URL 문자열은 절대 변형하지 않는다(발급된 naver.me 링크 그대로).
function linkAnchorHtml(url) {
  const safe = escHtml(String(url));
  return (
    '<a href="' + safe + '" target="_blank" rel="noopener noreferrer" style="color:#1b365d;font-weight:700;text-decoration:underline;">' + safe + "</a>"
  );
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
    .replace(/\u200b/g, "")
    .replace(/\s+/g, "");
}

// <a ...>...</a> 안을 걷어낸 HTML — 여기 남은 naver.me URL 이 곧 '평문(클릭 불가)' 주소다.
function stripAnchorsFromHtml(seg) {
  return String(seg || "").replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " ");
}

function uniqKeep(arr) {
  const out = [];
  for (const x of arr || []) if (x && out.indexOf(x) < 0) out.push(x);
  return out;
}

// ------------------------------------------------------------------ 공개(모바일) 페이지 분석

// 공개 HTML 을 컴포넌트(se-component) 단위로 잘라 링크 박스 상태를 돌려준다.
// 링크 박스 판별: se-table 이면서 td/th style 에 #bfdbfe 가 있거나(공식 하늘색 박스),
//                 표 컴포넌트 안에 naver.me 주소가 들어 있음.
function analyzeLinkBoxesHtml(html) {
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
    let cellStyled = false;
    try {
      const cellRe = /<(?:td|th)\b[^>]*style="([^"]*)"/gi;
      let cm;
      while ((cm = cellRe.exec(seg))) {
        if (/bfdbfe/i.test(cm[1])) {
          cellStyled = true;
          break;
        }
      }
    } catch (e) {}
    const hasNaverMe = /naver\.me\//i.test(seg);
    const isBox = type === "se-table" && hasNaverMe && (cellStyled || /→/.test(decodeHtmlEntities(seg)));
    let plainUrls = [];
    let anchors = [];
    if (isBox) {
      const noAnchors = stripAnchorsFromHtml(seg);
      plainUrls = uniqKeep((decodeHtmlEntities(noAnchors).match(NAVER_ME_URL_RE) || []).slice());
      // 앵커 href 수집 (href 속성 기준)
      const aRe = /<a\b[^>]*href="([^"]*naver\.me[^"]*)"/gi;
      let am;
      while ((am = aRe.exec(seg))) anchors.push(decodeHtmlEntities(am[1]));
      anchors = uniqKeep(anchors);
    }
    return { type: type, flat: flatText, isBox: isBox, cellStyled: cellStyled, plainUrls: plainUrls, anchors: anchors };
  });
  const boxes = comps
    .filter((c) => c.isBox)
    .map((c) => {
      const slugsInText = uniqKeep((c.flat.match(/naver\.me\/([A-Za-z0-9]+)/gi) || []).map((x) => x.split("/")[1]));
      const anchorSlugs = uniqKeep(c.anchors.map(slugOf).filter(Boolean));
      const plainSlugs = uniqKeep(c.plainUrls.map(slugOf).filter(Boolean));
      const ok = c.plainUrls.length === 0 && anchorSlugs.length > 0 && plainSlugs.length === 0;
      return { flat: c.flat, plainUrls: c.plainUrls, anchors: c.anchors, slugsInText: slugsInText, anchorSlugs: anchorSlugs, plainSlugs: plainSlugs, ok: ok };
    });
  const ogs = comps.filter((c) => c.type === "se-oglink");
  const boxPlainCount = boxes.reduce((a, b) => a + b.plainUrls.length, 0);
  return {
    compCount: comps.length,
    ogCount: ogs.length,
    ogSig: ogs.map((c) => c.flat).join("||"),
    linkBoxCount: boxes.length,
    boxes: boxes,
    boxSlugs: uniqKeep([].concat.apply([], boxes.map((b) => b.slugsInText))),
    boxPlainCount: boxPlainCount,
    allOk: boxes.length > 0 && boxes.every((b) => b.ok) && boxPlainCount === 0,
  };
}

function liveStateOf(an) {
  if (!an) return "UNKNOWN";
  if (an.linkBoxCount === 0) return "UNKNOWN";
  if (an.allOk) return "ALREADY_FIXED";
  return "NEEDS_FIX";
}

// 공개 페이지 검증(수정 후): 모든 링크 박스 URL 이 <a> 안에만 있고 평문 0개, 제목/OG/박스 수 그대로.
function liveFixedProblems(an, beforeLive, expectKeyword, title) {
  const p = [];
  if (!an) return ["공개 페이지 분석 실패"];
  if (an.linkBoxCount !== beforeLive.linkBoxCount) p.push("링크 박스 수 " + an.linkBoxCount + " (이전 " + beforeLive.linkBoxCount + ")");
  if (an.boxPlainCount !== 0) p.push("평문 naver.me 주소가 " + an.boxPlainCount + "개 남음");
  for (let i = 0; i < (an.boxes || []).length; i++) {
    const b = an.boxes[i];
    if (!b.ok) p.push("링크 박스 " + (i + 1) + " 미완료 (anchors=" + b.anchors.length + " plain=" + b.plainUrls.length + ")");
    if (b.slugsInText.length === 0) p.push("링크 박스 " + (i + 1) + " 에 naver.me slug 없음");
    for (const s of b.slugsInText) {
      if (b.anchorSlugs.map((x) => x.toLowerCase()).indexOf(s.toLowerCase()) < 0) p.push("링크 박스 " + (i + 1) + " 앵커에 slug 누락: " + s);
    }
  }
  const beforeSlugs = (beforeLive.slugs || []).map((s) => String(s).toLowerCase()).sort().join(",");
  const afterSlugs = (an.boxSlugs || []).map((s) => String(s).toLowerCase()).sort().join(",");
  if (beforeSlugs !== afterSlugs) p.push("링크 박스 slug 집합이 바뀜 (" + beforeSlugs + " → " + afterSlugs + ")");
  if (beforeLive.boxFlats) {
    const bf = beforeLive.boxFlats.slice().sort().join("||");
    const af = (an.boxes || []).map((b) => b.flat).slice().sort().join("||");
    if (bf !== af) p.push("링크 박스 글자 내용이 바뀜");
  }
  if (an.ogCount !== beforeLive.ogCount) p.push("OG 카드 수 " + an.ogCount + " (이전 " + beforeLive.ogCount + ")");
  if (an.ogSig !== beforeLive.ogSig) p.push("OG 카드 내용이 바뀜");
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
  const an = analyzeLinkBoxesHtml(last.html);
  return { state: liveStateOf(an), metrics: an, title: last.title };
}

async function tryVerifyLiveFixed(logNo, beforeLive, expectKeyword, attempts) {
  const maxTry = attempts == null ? 20 : attempts;
  let last = null;
  let lastProbs = [];
  for (let i = 0; i < maxTry; i++) {
    try {
      const meta = await fetchMobilePage(logNo);
      const an = analyzeLinkBoxesHtml(meta.html);
      const probs = liveFixedProblems(an, beforeLive, expectKeyword, meta.title);
      last = { meta: meta, an: an };
      lastProbs = probs;
      event("LIVE", logNo + " try=" + (i + 1) + " problems=" + (probs.length ? probs.join(" ; ") : "none") + " plain=" + an.boxPlainCount + " anchors=" + an.boxes.map((b) => b.anchors.length).join("/"));
      if (!probs.length) return { ok: true, metrics: an, title: meta.title };
    } catch (e) {
      event("WARN", "live verify " + logNo + " 오류: " + shortErr(e));
    }
    if (i + 1 < maxTry) await sleep(T(2500));
  }
  return { ok: false, metrics: last ? last.an : null, problems: lastProbs };
}

// ------------------------------------------------------------------ 에디터 스냅샷 / 검증

// 이미지(.se-image) 컴포넌트에 겹쳐 보이는 편집 UI 배지('대표' · 'AI 활용 설정')를 뺀 비교용 텍스트.
// 2026-12-24 12:26 실 PC 로그: 인용구를 클릭했을 뿐인데 이미지 컴포넌트 flatText 가
// "AI활용설정" → "대표AI활용설정" 으로 바뀌어 거짓 양성으로 중단됐다. '대표' 는 끝에만 붙으므로 끝에서만 뗀다.
function normImageFlat(s) {
  let t = normFlatText(s);
  if (!t) return "";
  t = t.replace(/AI활용설정/g, "").replace(/대표사진/g, "");
  t = t.replace(/^대표+/, "").replace(/대표+$/, "");
  return t;
}

function normFlatText(s) {
  return String(s == null ? "" : s)
    .replace(/[\u200b-\u200d\ufeff\u00a0]/g, "")
    .replace(/\s+/g, "");
}

function coreFlat(c) {
  return c && c.type === "image" ? normImageFlat(c.flat) : normFlatText(c ? c.flat : "");
}

function makeSnapshot(titleText, compsRaw) {
  const comps = (compsRaw || []).map((c, i) => ({
    i: i,
    type: c.type,
    isOg: !!c.isOg,
    flat: String(c.flat || ""),
    text: String(c.text != null ? c.text : String(c.flat || "").slice(0, 120)),
    hrefs: (c.hrefs || []).map(String),
    imgs: (c.imgs || []).map(String),
    lines: c.lines || [],
    plainUrls: (c.plainUrls || []).map(String),
    anchors: (c.anchors || []).map(String),
    isLinkBox: !!c.isLinkBox,
    cellStyled: !!c.cellStyled,
  }));
  const boxes = comps.filter((x) => x.isLinkBox);
  return {
    ok: true,
    titleText: String(titleText || ""),
    compCount: comps.length,
    comps: comps,
    quotationCount: comps.filter((x) => x.type === "quotation").length,
    ogIdxs: comps.filter((x) => x.isOg).map((x) => x.i),
    ogHrefs: comps.filter((x) => x.isOg).map((x) => x.hrefs),
    imageCount: comps.filter((x) => x.type === "image").length,
    linkBoxIdxs: boxes.map((x) => x.i),
    boxPlainCount: boxes.reduce((a, b) => a + b.plainUrls.length, 0),
    boxSlugs: uniqKeep([].concat.apply([], boxes.map((b) => (normFlatText(b.flat).match(/naver\.me\/([A-Za-z0-9]+)/gi) || []).map((x) => x.split("/")[1])))),
    bodyLen: comps.reduce((a, x) => a + x.flat.length, 0),
  };
}

// 실제 SE ONE 편집 화면 스냅샷.
//  - 컴포넌트 툴바(위치이동·삭제) · 문서 제목 편집 컨트롤(취소/확인 등) · 인용구 출처 플레이스홀더('출처 입력') ·
//    이미지 오버레이 배지(대표/AI활용설정)는 글 내용이 아니므로 걷어낸 뒤 읽는다 (fix_source_quotation 실측 기준).
//  - 링크 박스(se-table · naver.me · td #bfdbfe)마다 평문 URL(plainUrls: a[href] 밖 텍스트의 naver.me)과 앵커(anchors)를 따로 센다.
async function editorSnapshot(frame) {
  try {
    const raw = await frame.evaluate(() => {
      const ZW = /[\u200b-\u200d\ufeff]/g;
      const PH_SEL = ".se-placeholder, .__se_placeholder, .se-blind, [aria-hidden=\"true\"]";
      const CITE_SEL = ".se-cite, .se-quotation-cite";
      const PH_LINE_RE = /^출처를?\s*입력(?:하세요|해\s*주세요|해주세요)?[.…]?$/;
      const BLOCK_TAG = /^(P|DIV|BLOCKQUOTE|LI|UL|OL|H[1-6]|TR|TD|TH|TABLE|SECTION|ARTICLE|FIGURE|FIGCAPTION|CITE|PRE)$/;
      const UI_SEL =
        ".se-component-toolbar, [class*='context-toolbar'], [class*='component-toolbar'], .__se-toolbar-slot, [class*='toolbar-slot'], [class*='se-toolbar'], [class*='toolbar'], [class*='property-toolbar']";
      const TITLE_UI_SEL = "button, [role='button'], [class*='button'], [class*='toolbar'], [class*='control'], .__edge-area";
      const TITLE_UI_LABEL_RE = /^(위치이동|제목\s*배경|사진\s*삭제|취소|확인|삭제)$/;
      const IMG_ROOT_SEL = ".se-component.se-image, .se-image, .se-image-resource";
      const IMG_UI_SEL =
        "button, [role='button'], [class*='badge'], [class*='overlay'], [class*='ai-setting'], [class*='aisetting'], [class*='represent'], [class*='se-image-tool'], .__edge-area";
      const IMG_UI_LABEL_RE = /^(?:대표|대표\s*사진|대표사진|AI\s*활용\s*설정|AI\s*설정)+$/;
      const IMG_CAPTION_SEL = ".se-caption, .se-image-caption, figcaption";
      const inImageComp = (el) => !!(el && ((el.matches && el.matches(IMG_ROOT_SEL)) || (el.closest && el.closest(IMG_ROOT_SEL))));
      const cleanClone = (el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll(PH_SEL).forEach((n) => n.remove());
        clone.querySelectorAll(UI_SEL).forEach((n) => n.remove());
        if (inImageComp(el)) {
          clone.querySelectorAll(IMG_UI_SEL).forEach((n) => n.remove());
          Array.from(clone.querySelectorAll("*")).forEach((n) => {
            if (n.children && n.children.length > 0) return;
            if (n.closest && n.closest(IMG_CAPTION_SEL)) return;
            const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
            if (t.length > 0 && IMG_UI_LABEL_RE.test(t)) n.remove();
          });
        }
        clone.querySelectorAll(CITE_SEL).forEach((n) => {
          const t = String(n.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
          if (t.length === 0 || PH_LINE_RE.test(t)) n.remove();
        });
        return clone;
      };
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
      const URL_RE = /https?:\/\/naver\.me\/[A-Za-z0-9]+/g;
      const uniq = (arr) => {
        const out = [];
        for (const x of arr) if (x && out.indexOf(x) < 0) out.push(x);
        return out;
      };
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
        const isOg = (c.matches && c.matches(ogSel)) || !!c.querySelector(ogSel) || type === "oglink";
        const rawText = cleanText(c);
        const flatText = rawText.replace(/\s+/g, "");
        const hrefs = Array.from(c.querySelectorAll("a[href]")).map((a) => String(a.getAttribute("href") || ""));
        const imgs = Array.from(c.querySelectorAll("img[src]")).map((im) => String(im.getAttribute("src") || "")).slice(0, 12);
        // 평문 naver.me URL — <a href> 밖 텍스트 노드들을 이어 붙인 글에서 찾는다(SE ONE 은 서식 구간마다 텍스트 노드를 나눌 수 있어 URL 이 여러 노드에 걸칠 수도 있다).
        const plainUrls = [];
        try {
          const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT, null);
          let n;
          let plainConcat = "";
          while ((n = w.nextNode())) {
            const p = n.parentElement;
            if (!p) continue;
            if (p.closest("a[href]")) continue;
            if (p.closest(PH_SEL) || p.closest(UI_SEL)) continue;
            plainConcat += String(n.nodeValue || "");
          }
          const ms = plainConcat.match(URL_RE) || [];
          ms.forEach((u) => plainUrls.push(u));
        } catch (e) {}
        const anchors = uniq(hrefs.filter((h) => /naver\.me\//i.test(h)));
        const isTable = type === "table" || !!c.querySelector("td,th");
        let cellStyled = false;
        try {
          cellStyled = Array.from(c.querySelectorAll("td,th")).some((td) => /bfdbfe/i.test(String(td.getAttribute("style") || "")));
        } catch (e) {}
        const isLinkBox = isTable && !!c.querySelector("td,th") && !isOg && /naver\.me\//i.test(rawText) && (cellStyled || /→/.test(rawText));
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
          hrefs: hrefs.slice(0, 12),
          imgs: imgs,
          lines: lines.slice(0, 30),
          plainUrls: uniq(plainUrls),
          anchors: anchors,
          isLinkBox: !!isLinkBox,
          cellStyled: !!cellStyled,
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

function sameSnapshotCore(a, b) {
  if (!a || !b || !a.ok || !b.ok) return false;
  if (normTitle(a.titleText) !== normTitle(b.titleText)) return false;
  if (a.compCount !== b.compCount) return false;
  for (let i = 0; i < a.compCount; i++) {
    const x = a.comps[i];
    const y = b.comps[i];
    if (x.type !== y.type) return false;
    if (coreFlat(x) !== coreFlat(y)) return false;
    if (x.hrefs.slice().sort().join(",") !== y.hrefs.slice().sort().join(",")) return false;
    if (x.plainUrls.slice().sort().join(",") !== y.plainUrls.slice().sort().join(",")) return false;
  }
  return true;
}

// 두 스냅샷의 구조적 차이 (제목 · 컴포넌트 수/종류/글자/링크 · 인용구 수 · OG 카드 · 이미지 src).
function structuralDiff(a, b) {
  const out = [];
  if (!a || !b || !a.ok || !b.ok) return ["스냅샷 실패"];
  if (normTitle(a.titleText) !== normTitle(b.titleText)) {
    out.push("제목 변화: \"" + String(a.titleText || "").replace(/\s+/g, " ").slice(0, 40) + "\" → \"" + String(b.titleText || "").replace(/\s+/g, " ").slice(0, 40) + "\"");
  }
  if (a.compCount !== b.compCount) out.push("컴포넌트 수 " + a.compCount + "→" + b.compCount);
  const n = Math.min(a.compCount || 0, b.compCount || 0);
  for (let i = 0; i < n; i++) {
    const x = a.comps[i];
    const y = b.comps[i];
    if (x.type !== y.type) out.push("idx " + i + " 종류 " + x.type + "→" + y.type);
    const fx = coreFlat(x);
    const fy = coreFlat(y);
    if (fx !== fy) {
      let d = 0;
      const m = Math.min(fx.length, fy.length);
      while (d < m && fx[d] === fy[d]) d += 1;
      out.push("idx " + i + " 텍스트 변화 (" + fx.length + "→" + fy.length + "자, 위치 " + d + "): \"" + fx.slice(Math.max(0, d - 10), d + 24) + "\" → \"" + fy.slice(Math.max(0, d - 10), d + 24) + "\"");
    }
    if ((x.hrefs || []).slice().sort().join(",") !== (y.hrefs || []).slice().sort().join(",")) out.push("idx " + i + " 링크 변화");
    if (x.type === "image" && y.type === "image" && (x.imgs || []).join("|") !== (y.imgs || []).join("|")) out.push("idx " + i + " 이미지 src/개수 변화 (" + (x.imgs || []).length + "→" + (y.imgs || []).length + "개)");
  }
  if (a.quotationCount !== b.quotationCount) out.push("인용구 수 " + a.quotationCount + "→" + b.quotationCount);
  const ogSig = (s) => (s.ogHrefs || []).map((h) => h.slice().sort().join(",")).join("||");
  if (ogSig(a) !== ogSig(b)) out.push("OG 카드 링크 변화");
  if ((a.ogIdxs || []).length !== (b.ogIdxs || []).length) out.push("OG 카드 수 " + (a.ogIdxs || []).length + "→" + (b.ogIdxs || []).length);
  return out;
}

// 링크 박스를 고친 뒤(저장 전) 대조: 바뀐 것은 '대상 링크 박스의 href 추가' 뿐이어야 한다.
//   targetIdxs: 지금까지 고친 링크 박스 컴포넌트 인덱스(Set) · expectedUrls: 그 박스들에 추가돼야 할 URL 목록
function verifyBoxFix(before, after, targetIdxs, expectedUrls) {
  const probs = [];
  if (!before || !before.ok || !after || !after.ok) return ["스냅샷 실패"];
  if (normTitle(before.titleText) !== normTitle(after.titleText)) probs.push("제목이 바뀜");
  if (before.compCount !== after.compCount) probs.push("컴포넌트 수 " + before.compCount + "→" + after.compCount);
  if (before.quotationCount !== after.quotationCount) probs.push("인용구 수가 바뀜 " + before.quotationCount + "→" + after.quotationCount);
  const ogSig = (s) => (s.ogHrefs || []).map((h) => h.slice().sort().join(",")).join("||");
  if (ogSig(before) !== ogSig(after)) probs.push("OG 카드 링크가 바뀜");
  if ((before.ogIdxs || []).length !== (after.ogIdxs || []).length) probs.push("OG 카드 수가 바뀜");
  if (before.imageCount !== after.imageCount) probs.push("이미지 수가 바뀜 " + before.imageCount + "→" + after.imageCount);
  const n = Math.min(before.compCount || 0, after.compCount || 0);
  const wantSlugs = expectedUrls.map((u) => slugOf(u).toLowerCase()).filter(Boolean);
  for (let i = 0; i < n; i++) {
    const x = before.comps[i];
    const y = after.comps[i];
    if (x.type !== y.type) {
      probs.push("idx " + i + " 종류 변화 " + x.type + "→" + y.type);
      continue;
    }
    if (x.type === "image" && (x.imgs || []).join("|") !== (y.imgs || []).join("|")) probs.push("idx " + i + " 이미지 src 변화");
    if (targetIdxs && targetIdxs.has(i)) {
      const fx = coreFlat(x);
      const fy = coreFlat(y);
      if (fx !== fy) probs.push("idx " + i + " 링크 박스 글자가 바뀜 (" + fx.length + "→" + fy.length + "자)");
      if (!y.isLinkBox) probs.push("idx " + i + " 가 더 이상 링크 박스가 아님");
      const xh = (x.hrefs || []).map((h) => h.toLowerCase());
      const yh = (y.hrefs || []).map((h) => h.toLowerCase());
      for (const h of xh) if (yh.indexOf(h) < 0) probs.push("idx " + i + " 기존 링크가 사라짐: " + h);
      const added = (y.hrefs || []).filter((h) => xh.indexOf(h.toLowerCase()) < 0);
      for (const h of added) {
        const s = slugOf(h).toLowerCase();
        if (wantSlugs.indexOf(s) < 0) probs.push("idx " + i + " 예상 밖 링크 추가: " + h);
      }
      // 이 박스에 속한 URL(박스 글자 안의 slug 와 같은 기대 URL)만 이 박스의 href 에 있어야 한다.
      const boxSlugs = uniqKeep((normFlatText(y.flat).match(/naver\.me\/[A-Za-z0-9]+/gi) || []).map((x) => slugOf(x).toLowerCase()));
      const boxUrls = expectedUrls.filter((u) => boxSlugs.indexOf(slugOf(u).toLowerCase()) >= 0);
      for (const u of boxUrls) {
        if (yh.indexOf(String(u).toLowerCase()) < 0) probs.push("idx " + i + " 링크 누락: " + u);
      }
      const leftPlain = (y.plainUrls || []).filter((u) => wantSlugs.indexOf(slugOf(u).toLowerCase()) >= 0);
      if (leftPlain.length) probs.push("idx " + i + " 평문 URL 남음: " + leftPlain.join(","));
      if ((y.plainUrls || []).length > (x.plainUrls || []).length) probs.push("idx " + i + " 평문 URL 증가");
    } else {
      if (coreFlat(x) !== coreFlat(y)) probs.push("idx " + i + " 다른 컴포넌트 글자가 바뀜");
      if ((x.hrefs || []).slice().sort().join(",") !== (y.hrefs || []).slice().sort().join(",")) probs.push("idx " + i + " 다른 컴포넌트 링크가 바뀜");
      if ((x.plainUrls || []).slice().sort().join(",") !== (y.plainUrls || []).slice().sort().join(",")) probs.push("idx " + i + " 다른 컴포넌트 평문 URL 변화");
    }
  }
  // 기대한 URL 이 문서 어딘가의 링크 박스 href 에 실제로 들어갔는지(전체 확인)
  for (const u of expectedUrls || []) {
    const hit = (after.comps || []).some((c) => c.isLinkBox && (c.hrefs || []).some((h) => h.toLowerCase() === String(u).toLowerCase()));
    if (!hit) probs.push("링크 누락(전체): " + u);
  }
  return probs;
}

// 스냅샷에서 링크 박스 목록(고칠 대상) 뽑기
function boxPlanOf(snap) {
  const boxes = [];
  if (!snap || !snap.ok) return boxes;
  for (const c of snap.comps) {
    if (!c.isLinkBox) continue;
    boxes.push({
      idx: c.i,
      plainUrls: (c.plainUrls || []).slice(),
      anchors: (c.anchors || []).slice(),
      needsFix: (c.plainUrls || []).length > 0,
      flat: c.flat,
      text: c.text,
    });
  }
  return boxes;
}

// 선택 글자(sel)가 URL 과 얼마나 어긋났는지 → 필요한 Shift+화살표 보정.
//   null = 보정 불가 / {dir, count} = dir 방향으로 count 번 더(또는 덜) 선택
function selectionAdjustment(url, sel) {
  if (sel === url) return null;
  if (!sel) return null;
  if (sel.length < url.length && url.slice(url.length - sel.length) === sel) return { dir: "ArrowLeft", count: url.length - sel.length };
  if (sel.length > url.length && sel.slice(sel.length - url.length) === url) return { dir: "ArrowRight", count: sel.length - url.length };
  return null;
}

// ------------------------------------------------------------------ 에디터 안 링크 박스 위치·클릭 좌표

// 링크 박스 컴포넌트(comps[cidx])에 data-fsl-box="1" 을 붙이고, 평문 URL 글자 범위의 화면 좌표를 돌려준다.
async function boxGeometry(frame, cidx, wantUrl) {
  try {
    const r = await frame.evaluate(
      (arg) => {
        const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
        const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
        document.querySelectorAll("[data-fsl-box]").forEach((e) => e.removeAttribute("data-fsl-box"));
        const c = comps[arg.idx];
        if (!c) return { ok: false, reason: "no-comp" };
        c.setAttribute("data-fsl-box", "1");
        try {
          c.scrollIntoView({ block: "center", inline: "nearest" });
        } catch (e) {}
        const URL_ONE = /https?:\/\/naver\.me\/[A-Za-z0-9]+/;
        const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT, null);
        const segs = [];
        let concat = "";
        let n;
        while ((n = walker.nextNode())) {
          const p = n.parentElement;
          if (!p) continue;
          if (p.closest("a[href]")) continue;
          if (p.closest(".se-placeholder, .__se_placeholder, .se-blind, [aria-hidden='true']")) continue;
          const v = String(n.nodeValue || "");
          if (!v) continue;
          segs.push({ node: n, start: concat.length, end: concat.length + v.length });
          concat += v;
        }
        let hit = null;
        const reUrl = new RegExp(URL_ONE.source, "g");
        let um;
        while ((um = reUrl.exec(concat))) {
          if (arg.url && um[0] !== arg.url) continue;
          hit = { url: um[0], start: um.index, end: um.index + um[0].length };
          break;
        }
        if (!hit || !segs.length) return { ok: false, reason: "no-plain-url" };
        const segAtStart = (pos) => {
          for (const s of segs) if (pos < s.end) return s;
          return segs[segs.length - 1];
        };
        const segAtEnd = (pos) => {
          for (const s of segs) if (pos <= s.end) return s;
          return segs[segs.length - 1];
        };
        const sa = segAtStart(hit.start);
        const sb = segAtEnd(hit.end);
        const range = document.createRange();
        range.setStart(sa.node, Math.max(0, hit.start - sa.start));
        range.setEnd(sb.node, Math.max(0, hit.end - sb.start));
        const rects = Array.from(range.getClientRects()).filter((x) => x.width > 0 && x.height > 0);
        if (!rects.length) return { ok: false, reason: "no-rects", url: hit.url };
        const first = rects[0];
        const last = rects[rects.length - 1];
        let ox = 0;
        let oy = 0;
        try {
          if (window.frameElement && window.frameElement.getBoundingClientRect) {
            const fr = window.frameElement.getBoundingClientRect();
            ox = fr.left || 0;
            oy = fr.top || 0;
          }
        } catch (e) {}
        const box = c.getBoundingClientRect();
        return {
          ok: true,
          url: hit.url,
          len: hit.url.length,
          end: { x: last.right - 1.5 + ox, y: last.top + last.height / 2 + oy },
          start: { x: first.left + 1.5 + ox, y: first.top + first.height / 2 + oy },
          mid: { x: (first.left + last.right) / 2 + ox, y: last.top + last.height / 2 + oy },
          box: { x: box.left + ox, y: box.top + oy, w: box.width, h: box.height },
          rectCount: rects.length,
        };
      },
      { idx: cidx, url: wantUrl || "" }
    );
    return r || { ok: false, reason: "empty-eval" };
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

async function readFocusInfo(frame) {
  try {
    return await frame.evaluate(() => {
      const ae = document.activeElement;
      const res = { tag: ae ? ae.tagName : "", id: ae ? ae.id || "" : "", cls: ae && typeof ae.className === "string" ? ae.className.slice(0, 60) : "" };
      try {
        if (ae && ae.tagName === "IFRAME" && ae.contentDocument) {
          const ia = ae.contentDocument.activeElement;
          res.innerTag = ia ? ia.tagName : "";
          res.innerId = ia ? ia.id || "" : "";
        }
      } catch (e) {}
      const sel = document.querySelector(".se-component[data-fsl-box='1'] .se-is-selected");
      res.boxSelected = !!sel;
      return res;
    });
  } catch (e) {
    return { tag: "", id: "", error: shortErr(e) };
  }
}

function focusIsInputBuffer(fi) {
  return !!(fi && fi.tag === "IFRAME" && /^input_buffer/i.test(fi.id || ""));
}

async function readSelText(frame) {
  try {
    return await frame.evaluate(() => {
      const clean = (s) => String(s || "").replace(/[\u200b-\u200d\ufeff]/g, "");
      let main = "";
      try {
        const sel = window.getSelection ? window.getSelection() : null;
        main = sel ? String(sel.toString()) : "";
      } catch (e) {}
      let inner = "";
      try {
        const ae = document.activeElement;
        if (ae && ae.tagName === "IFRAME" && ae.contentDocument && ae.contentDocument.getSelection) {
          inner = String(ae.contentDocument.getSelection().toString() || "");
        }
      } catch (e) {}
      return clean(main || inner);
    });
  } catch (e) {
    return "";
  }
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
    await sleep(T(700));
    return true;
  } catch (e) {
    return false;
  }
}

async function humanClick(page, x, y) {
  try {
    await page.mouse.move(x - 14, y + 3, { steps: 2 });
    await humanSleep(HUMAN_CFG.click[0] * 0.5, HUMAN_CFG.click[1] * 0.5);
    await page.mouse.move(x, y, { steps: 3 });
    await humanSleep(HUMAN_CFG.click[0] * 0.5, HUMAN_CFG.click[1] * 0.5);
    await page.mouse.down();
    await humanSleep(HUMAN_CFG.press[0], HUMAN_CFG.press[1]);
    await page.mouse.up();
    return true;
  } catch (e) {
    return false;
  }
}

async function shiftArrows(page, dir, count) {
  let n = Math.max(0, Math.min(count | 0, 80));
  if (!n) return;
  await page.keyboard.down("Shift");
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(dir);
    await humanSleep(HUMAN_CFG.key[0], HUMAN_CFG.key[1]);
  }
  await page.keyboard.up("Shift");
}

// URL 글자만 선택한다 (1차: 클릭 후 Shift+← 키보드 선택 · 2차: 마우스 드래그 선택)
async function selectUrlRange(page, frame, geom, url) {
  const attempts = [];
  // 1) 클릭(URL 끝) → Shift+ArrowLeft x url.length → 선택 글자 검증·보정
  for (let c = 0; c < 2; c++) {
    await humanClick(page, geom.end.x, geom.end.y);
    await sleep(T(350));
    const fi = await readFocusInfo(frame);
    attempts.push("click#" + (c + 1) + " focus=" + fi.tag + "#" + fi.id);
    if (!focusIsInputBuffer(fi)) {
      await humanSleep(200, 400);
      continue;
    }
    break;
  }
  let fi = await readFocusInfo(frame);
  if (focusIsInputBuffer(fi)) {
    await page.keyboard.press("End");
    await humanSleep(120, 300);
    await shiftArrows(page, "ArrowLeft", url.length);
    await humanSleep(120, 280);
    let sel = await readSelText(frame);
    attempts.push("keyboard sel.len=" + sel.length + " exact=" + (sel === url));
    for (let k = 0; k < 5 && sel !== url && sel; k++) {
      const adj = selectionAdjustment(url, sel);
      if (!adj) break;
      await shiftArrows(page, adj.dir, adj.count);
      await humanSleep(100, 220);
      sel = await readSelText(frame);
      attempts.push("adjust " + adj.dir + "x" + adj.count + " → len=" + sel.length + " exact=" + (sel === url));
    }
    if (sel === url) return { ok: true, how: "keyboard", sel: sel, attempts: attempts };
  }
  // 2) 마우스 드래그 (URL 끝 → 시작)
  try {
    await page.mouse.move(geom.end.x, geom.end.y, { steps: 2 });
    await humanSleep(80, 200);
    await page.mouse.down();
    await humanSleep(HUMAN_CFG.press[0], HUMAN_CFG.press[1]);
    await page.mouse.move(geom.mid.x, geom.mid.y, { steps: 4 });
    await page.mouse.move(geom.start.x, geom.start.y, { steps: 5 });
    await humanSleep(HUMAN_CFG.press[0], HUMAN_CFG.press[1]);
    await page.mouse.up();
    await humanSleep(150, 350);
    const sel = await readSelText(frame);
    attempts.push("drag sel.len=" + sel.length + " exact=" + (sel === url));
    if (sel === url) return { ok: true, how: "drag", sel: sel, attempts: attempts };
    // 살짝 못 미친 경우 키보드 보정
    if (sel) {
      const adj = selectionAdjustment(url, sel);
      if (adj) {
        await shiftArrows(page, adj.dir, adj.count);
        await humanSleep(100, 220);
        const sel2 = await readSelText(frame);
        attempts.push("drag+adjust sel.len=" + sel2.length + " exact=" + (sel2 === url));
        if (sel2 === url) return { ok: true, how: "drag+adjust", sel: sel2, attempts: attempts };
      }
    }
  } catch (e) {
    attempts.push("drag error " + shortErr(e));
  }
  return { ok: false, how: "none", attempts: attempts };
}

async function undoToSnapshot(page, frame, snap, maxTries) {
  const tries = maxTries == null ? 12 : maxTries;
  for (let i = 0; i < tries; i++) {
    await page.keyboard.press("Control+Z").catch(() => {});
    await sleep(T(260));
    const cur = await editorSnapshot(frame);
    if (sameSnapshotCore(cur, snap)) return true;
  }
  return false;
}

// 선택 범위 백업/복원 — 속성 도구 막대 [링크] 버튼을 클릭할 때 포커스가 옮겨가며 선택이 풀리는 것을 막고,
// 혹시 풀렸으면 저장해 둔 Range 로 되살린다.
async function captureSelection(frame) {
  try {
    return await frame.evaluate(() => {
      const clean = (s) => String(s || "").replace(/[\u200b-\u200d\ufeff]/g, "");
      const firstRange = (sel) => (sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null);
      try {
        const sel = window.getSelection ? window.getSelection() : null;
        const r = firstRange(sel);
        if (r && clean(sel.toString())) {
          window.__fslSel = { where: "doc", range: r.cloneRange(), text: clean(sel.toString()) };
          return { where: "doc", text: window.__fslSel.text, len: window.__fslSel.text.length };
        }
      } catch (e) {}
      try {
        const ifrs = Array.from(document.querySelectorAll("iframe"));
        for (const f of ifrs) {
          try {
            const d = f.contentDocument;
            if (!d || !d.getSelection) continue;
            const s = d.getSelection();
            const r = firstRange(s);
            if (r && clean(s.toString())) {
              window.__fslSel = { where: "iframe", range: r.cloneRange(), text: clean(s.toString()) };
              window.__fslSelWin = f.contentWindow;
              window.__fslSelIfr = f;
              return { where: "iframe", id: f.id || "", text: window.__fslSel.text, len: window.__fslSel.text.length };
            }
          } catch (e) {}
        }
      } catch (e) {}
      return { where: "none", text: "", len: 0 };
    });
  } catch (e) {
    return { where: "error", text: "", len: 0, error: shortErr(e) };
  }
}

async function selectionAlive(frame, url) {
  try {
    return await frame.evaluate((want) => {
      const clean = (s) => String(s || "").replace(/[\u200b-\u200d\ufeff]/g, "");
      const saved = window.__fslSel;
      if (!saved || !saved.range) return { connected: false, text: "", exact: false };
      let connected = false;
      let text = "";
      try {
        const c = saved.range.commonAncestorContainer;
        connected = !!(c && c.isConnected);
        text = clean(saved.range.toString());
      } catch (e) {}
      return { connected: connected, text: text.slice(0, 80), exact: text === want };
    }, url);
  } catch (e) {
    return { connected: false, text: "", exact: false };
  }
}

async function restoreSelection(frame) {
  try {
    return await frame.evaluate(() => {
      const saved = window.__fslSel;
      if (!saved || !saved.range) return { ok: false, reason: "no-saved" };
      try {
        if (saved.where === "doc") {
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(saved.range);
          return { ok: true, where: "doc", text: String(sel.toString()).slice(0, 60) };
        }
        if (saved.where === "iframe" && window.__fslSelWin) {
          try {
            if (window.__fslSelIfr && window.__fslSelIfr.focus) window.__fslSelIfr.focus();
          } catch (e) {}
          const sel = window.__fslSelWin.getSelection();
          sel.removeAllRanges();
          sel.addRange(saved.range);
          return { ok: true, where: "iframe", text: String(sel.toString()).slice(0, 60) };
        }
      } catch (e) {
        return { ok: false, reason: String(e && e.message ? e.message : e).slice(0, 80) };
      }
      return { ok: false, reason: "bad-saved" };
    });
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

// 선택된 URL 위에 <a href> HTML 을 붙여넣기(클립보드 Ctrl+V 또는 합성 paste-event)로 덮어쓰고 스냅샷으로 검증.
async function tryPasteMethod(page, frame, method, snapBefore, boxIdx, url) {
  const target = new Set([boxIdx]);
  const expected = [url];
  const html = linkAnchorHtml(url);
  const results = [];
  let did = false;
  if (method === "clipboard") {
    await humanSleep(HUMAN_CFG.beforePaste[0], HUMAN_CFG.beforePaste[1]);
    did = await pasteViaClipboard(page, html, url);
    results.push("clipboard ctrlV=" + did);
  } else {
    did = await pasteViaEvent(frame, html, url);
    results.push("paste-event handled=" + did);
  }
  await humanSleep(HUMAN_CFG.afterPaste[0], HUMAN_CFG.afterPaste[1]);
  await sleep(T(350));
  const after = await editorSnapshot(frame);
  if (!after || !after.ok) {
    results.push(method + " snapshot-failed");
    return { ok: false, how: "paste-" + method, results: results, after: after };
  }
  const probs = verifyBoxFix(snapBefore, after, target, expected);
  if (!probs.length) return { ok: true, how: "paste-" + method, after: after, results: results };
  results.push(method + " verify: " + probs.join(" / ").slice(0, 220));
  if (!sameSnapshotCore(after, snapBefore)) {
    const undone = await undoToSnapshot(page, frame, snapBefore, 10);
    results.push(method + " undo=" + undone);
    if (!undone) return { ok: false, how: "undo-failed", after: after, results: results, fatal: true };
  }
  return { ok: false, how: "paste-" + method, after: after, results: results };
}

// Ctrl+Z 원복 — 다이얼로그 버튼 클릭으로 포커스가 옮겨가 Ctrl+Z 가 안 먹는 경우 URL 끝을 한 번 클릭해 포커스를 되돌린 뒤 재시도.
async function safeUndo(page, frame, snapBefore, geom, maxTries) {
  let done = await undoToSnapshot(page, frame, snapBefore, maxTries || 10);
  if (!done && geom && geom.end) {
    try {
      await humanClick(page, geom.end.x, geom.end.y);
      await sleep(T(250));
    } catch (e) {}
    done = await undoToSnapshot(page, frame, snapBefore, maxTries || 10);
  }
  return done;
}

// SE ONE 속성 도구 막대의 '링크' 버튼 찾기.
//  - 공식 안내: 기본 도구 막대의 '링크'(se-oglink-toolbar-button)는 OG 링크 카드, 속성 도구 막대의 '링크'가 선택한 글자에 링크를 건다.
//  - 따라서 oglink/document-toolbar 버튼은 절대 누르지 않는다(점수 -1000/-300). 속성 도구 막대 쪽 후보를 고른다.
async function findLinkButton(frame, anchorY) {
  try {
    return await frame.evaluate((anchor) => {
      const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 3 && r.height > 3 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      document.querySelectorAll("[data-fsl-linkbtn]").forEach((e) => e.removeAttribute("data-fsl-linkbtn"));
      const LINK_RE = /^(링크|하이퍼링크)(\s*(추가|걸기|삽입|링크|링크\s*추가|링크\s*걸기))?$/;
      const all = Array.from(document.querySelectorAll("button, [role='button']"));
      const cands = [];
      let bestEl = null;
      let best = null;
      for (const b of all) {
        if (!vis(b)) continue;
        const inner = norm(b.innerText || "");
        const aria = norm(b.getAttribute("aria-label") || "");
        const title = norm(b.getAttribute("title") || "");
        const labels = [inner, aria, title].filter(Boolean);
        if (!labels.some((t) => LINK_RE.test(t))) continue;
        const cls = String(b.className || "");
        const r = b.getBoundingClientRect();
        const near = anchor == null ? 9999 : Math.abs(r.top + r.height / 2 - anchor);
        const why = [];
        let sc = 0;
        if (/oglink/i.test(cls + " " + aria)) {
          sc -= 1000;
          why.push("제외:oglink(기본 도구막대=OG 카드)");
        }
        if (b.closest && b.closest(".se-document-toolbar, [class*='document-toolbar']")) {
          sc -= 300;
          why.push("제외:document-toolbar");
        }
        if (/property|context|floating|selection/i.test(cls) || (b.closest && b.closest("[class*='property-toolbar'], [class*='context-toolbar'], [class*='selection-toolbar']"))) {
          sc += 120;
          why.push("속성 도구막대");
        }
        if (/link/i.test(cls) && !/oglink/i.test(cls)) {
          sc += 40;
          why.push("class*link");
        }
        if (labels.some((t) => /^링크$|^하이퍼링크$/.test(t))) {
          sc += 20;
          why.push("label=링크");
        }
        if (near < 300) {
          sc += 25;
          why.push("near=" + Math.round(near));
        }
        const info = { label: (inner || aria || title).slice(0, 24), aria: aria.slice(0, 24), cls: cls.slice(0, 80), top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), score: sc, why: why.join(",") };
        cands.push(info);
        if (sc > -100 && (!best || sc > best.score)) {
          best = info;
          bestEl = b;
        }
      }
      if (bestEl) bestEl.setAttribute("data-fsl-linkbtn", "1");
      cands.sort((a, b) => b.score - a.score);
      return { best: best, candidates: cands.slice(0, 10) };
    }, anchorY == null ? null : anchorY);
  } catch (e) {
    return { best: null, candidates: [], error: shortErr(e) };
  }
}

// 링크 버튼·다이얼로그 확인 버튼을 누를 때 mousedown 기본동작(포커스 이동 → input_buffer 선택 해제)을 막는다.
// window 캡처 단계에 등록해야 버튼 자체 리스너보다 먼저 preventDefault 가 걸린다.
async function armNoFocusGuard(frame) {
  try {
    return await frame.evaluate(() => {
      if (!window.__fslMdownGuard) {
        window.__fslMdownGuard = (e) => {
          const t = e.target && e.target.closest ? e.target.closest("[data-fsl-linkbtn='1'], [data-fsl-dlgconfirm='1'], [data-fsl-dlgcancel='1']") : null;
          if (t) {
            e.preventDefault();
            window.__fslGuardHits = (window.__fslGuardHits || 0) + 1;
          }
        };
        window.addEventListener("mousedown", window.__fslMdownGuard, true);
      }
      return true;
    });
  } catch (e) {
    return false;
  }
}

async function clickTagged(frame, selector, timeoutMs) {
  let err = "";
  try {
    await frame.locator(selector).first().click({ timeout: timeoutMs || T(4000) });
    return { ok: true, err: "" };
  } catch (e) {
    err = shortErr(e);
  }
  try {
    await frame.locator(selector).first().click({ timeout: T(2500), force: true });
    return { ok: true, err: "" };
  } catch (e2) {
    err += " | " + shortErr(e2);
  }
  return { ok: false, err: err };
}

// 링크 다이얼로그 UI 탐색: 보이는 URL 입력칸(data-fsl-dlginput) · 확인 버튼(data-fsl-dlgconfirm) ·
// 취소 버튼(data-fsl-dlgcancel) · 다이얼로그 레이어(data-fsl-dlg) 를 태그하고 요약을 돌려준다.
async function linkDialogProbe(frame) {
  try {
    return await frame.evaluate(() => {
      const ZW = /[\u200b-\u200d\ufeff]/g;
      const clean = (s) => String(s || "").replace(ZW, "");
      const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      let sel = "";
      try {
        sel = clean(window.getSelection ? window.getSelection().toString() : "");
      } catch (e) {}
      if (!sel) {
        try {
          const ae = document.activeElement;
          if (ae && ae.tagName === "IFRAME" && ae.contentDocument && ae.contentDocument.getSelection) sel = clean(ae.contentDocument.getSelection().toString() || "");
        } catch (e) {}
      }
      const LAYER_SEL = ".se-flayer, [class*='se-popup'], [class*='flayer'], [role='dialog'], [role='alertdialog'], [class*='layer']";
      const layerOf = (el) => {
        let n = el;
        for (let d = 0; n && d < 12; d++, n = n.parentElement) {
          if (n === document.body || n === document.documentElement) return null;
          const c = String(n.className || "");
          if (n.matches && n.matches(LAYER_SEL)) return n;
          if (/popup|layer|dialog|flayer/i.test(c)) return n;
        }
        return null;
      };
      const isBadLayer = (el) => {
        const c = String(el.className || "");
        if (/layer_publish|publish_layer/i.test(c)) return true;
        if (el.closest && el.closest(".layer_publish")) return true;
        if (/se-help|help-layer/i.test(c)) return true;
        return false;
      };
      document.querySelectorAll("[data-fsl-dlginput]").forEach((e) => e.removeAttribute("data-fsl-dlginput"));
      document.querySelectorAll("[data-fsl-dlgconfirm]").forEach((e) => e.removeAttribute("data-fsl-dlgconfirm"));
      document.querySelectorAll("[data-fsl-dlgcancel]").forEach((e) => e.removeAttribute("data-fsl-dlgcancel"));
      document.querySelectorAll("[data-fsl-dlg]").forEach((e) => e.removeAttribute("data-fsl-dlg"));

      const inputs = [];
      let bestInput = null;
      let bestInputInfo = null;
      const inps = Array.from(document.querySelectorAll("input, textarea"));
      for (const inp of inps) {
        const type = String(inp.getAttribute("type") || (inp.tagName === "TEXTAREA" ? "textarea" : "text")).toLowerCase();
        if (/^(hidden|checkbox|radio|file|submit|button|image|password)$/.test(type)) continue;
        if (!vis(inp)) continue;
        const ph = norm(inp.getAttribute("placeholder") || "");
        const nm = String(inp.getAttribute("name") || "");
        const id = String(inp.id || "");
        const cls = String(inp.className || "");
        if (/검색|search|글감/i.test(ph + " " + cls + " " + id)) continue;
        const layerEl = layerOf(inp);
        if (layerEl && isBadLayer(layerEl)) continue;
        const layerCls = layerEl ? String(layerEl.className || "").slice(0, 80) : "";
        const layerText = layerEl ? norm(layerEl.innerText || "").slice(0, 120) : "";
        const r = inp.getBoundingClientRect();
        let sc = 10;
        if (type === "url") sc += 60;
        if (/https?:|http|url|링크|주소/i.test(ph)) sc += 50;
        if (/url|link/i.test(nm + " " + id + " " + cls)) sc += 30;
        if (layerEl) sc += 15;
        if (/link|링크/i.test(layerCls)) sc += 25;
        if (/링크|http|url|주소/i.test(layerText)) sc += 15;
        const info = { k: inputs.length, type: type, ph: ph.slice(0, 40), name: nm.slice(0, 30), id: id.slice(0, 40), cls: cls.slice(0, 60), value: String(inp.value || "").slice(0, 80), layerCls: layerCls, layerText: layerText, top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), score: sc };
        inputs.push(info);
        const accept = sc >= 40 || (!!layerEl && sc >= 25);
        if (accept && (!bestInputInfo || sc > bestInputInfo.score)) {
          bestInput = inp;
          bestInputInfo = info;
        }
      }
      let bestLayerEl = null;
      if (bestInput) {
        bestInput.setAttribute("data-fsl-dlginput", "1");
        bestLayerEl = layerOf(bestInput);
        if (bestLayerEl) bestLayerEl.setAttribute("data-fsl-dlg", "1");
      }
      const scopeEl = bestLayerEl || document;
      const buttons = [];
      let bestConfirmEl = null;
      let bestConfirmInfo = null;
      let cancelEl = null;
      const CONFIRM_RE = /^(확인|적용|완료|저장|등록|추가|삽입|링크\s*추가|링크\s*적용|적용하기|넣기|ok)$/i;
      const CANCEL_RE = /^(취소|닫기|×|x)$/i;
      if (bestInput) {
        const btns = Array.from(scopeEl.querySelectorAll("button, [role='button'], input[type='button'], input[type='submit'], a[role='button']"));
        for (const b of btns) {
          if (!vis(b)) continue;
          const t = norm(b.innerText || b.value || b.getAttribute("aria-label") || b.getAttribute("title") || "");
          const cls = String(b.className || "");
          const r = b.getBoundingClientRect();
          let sc = 0;
          if (CONFIRM_RE.test(t)) sc += 40;
          if (/popup-button-confirm|(^|[^a-z])confirm|ok_btn|btn_?(ok|confirm)/i.test(cls)) sc += 45;
          if (t && CANCEL_RE.test(t)) sc -= 100;
          const info = { t: t.slice(0, 20), cls: cls.slice(0, 70), top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), score: sc };
          buttons.push(info);
          if (sc >= 40 && (!bestConfirmInfo || sc > bestConfirmInfo.score)) {
            bestConfirmEl = b;
            bestConfirmInfo = info;
          }
          if (!cancelEl && (CANCEL_RE.test(t) || /popup-button-cancel/i.test(cls))) cancelEl = b;
        }
      }
      if (bestConfirmEl) bestConfirmEl.setAttribute("data-fsl-dlgconfirm", "1");
      if (cancelEl) cancelEl.setAttribute("data-fsl-dlgcancel", "1");

      const layers = [];
      try {
        const ls = Array.from(document.querySelectorAll(LAYER_SEL));
        for (const l of ls) {
          if (!vis(l) || isBadLayer(l)) continue;
          const r = l.getBoundingClientRect();
          if (r.width < 40 || r.height < 20) continue;
          layers.push({ cls: String(l.className || "").slice(0, 80), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), inputs: l.querySelectorAll("input:not([type='hidden']), textarea").length, text: norm(l.innerText || "").slice(0, 80) });
          if (layers.length >= 8) break;
        }
      } catch (e) {}

      const linkBtns = [];
      try {
        const bs = Array.from(document.querySelectorAll("button, [role='button']"));
        for (const b of bs) {
          if (!vis(b)) continue;
          const t = norm(b.innerText || "");
          const aria = norm(b.getAttribute("aria-label") || "");
          const title = norm(b.getAttribute("title") || "");
          if (!/링크|link|url/i.test(t + " " + aria + " " + title + " " + String(b.className || ""))) continue;
          const r = b.getBoundingClientRect();
          linkBtns.push({ t: (t || aria || title).slice(0, 24), aria: aria.slice(0, 24), cls: String(b.className || "").slice(0, 70), top: Math.round(r.top), left: Math.round(r.left), inDocToolbar: !!(b.closest && b.closest(".se-document-toolbar, [class*='document-toolbar']")) });
          if (linkBtns.length >= 12) break;
        }
      } catch (e) {}

      return {
        sel: sel.slice(0, 80),
        selLen: sel.length,
        active: (() => {
          const ae = document.activeElement;
          return ae ? ae.tagName + "#" + (ae.id || "") : "";
        })(),
        hasDialog: !!bestInputInfo,
        bestInput: bestInputInfo,
        inputs: inputs.slice(0, 10),
        bestConfirm: bestConfirmInfo,
        buttons: buttons.slice(0, 10),
        layers: layers,
        linkBtns: linkBtns,
      };
    });
  } catch (e) {
    return { hasDialog: false, error: shortErr(e), inputs: [], buttons: [], layers: [], linkBtns: [], sel: "", selLen: 0 };
  }
}

async function waitForLinkDialog(frame, timeoutMs) {
  const deadline = Date.now() + Math.max(0, timeoutMs || 0);
  let last = null;
  for (;;) {
    last = await linkDialogProbe(frame);
    if (last && last.hasDialog) return last;
    if (Date.now() >= deadline) return last || { hasDialog: false, inputs: [], buttons: [], layers: [], linkBtns: [], sel: "", selLen: 0 };
    await sleep(T(220));
  }
}

async function closeLinkDialog(page, frame) {
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(T(250));
    let p = await linkDialogProbe(frame);
    if (!p.hasDialog) return true;
    try {
      await armNoFocusGuard(frame);
      const hasCancel = await frame.evaluate(() => !!document.querySelector("[data-fsl-dlgcancel='1']"));
      if (hasCancel) {
        await clickTagged(frame, "[data-fsl-dlgcancel='1']", T(2000));
        await sleep(T(250));
      }
    } catch (e) {}
  }
  const p = await linkDialogProbe(frame);
  return !p.hasDialog;
}

// 선택한 URL 글자에 SE ONE '링크' 다이얼로그로 링크를 건다.
//   opener: "toolbar" = 속성 도구 막대의 [링크] 버튼 / "ctrl+k" = Ctrl+K 단축키 팝업
// 다이얼로그가 안 열리거나 검증이 어긋나면 다이얼로그를 닫고 (바뀐 게 있으면) 원복한 뒤 실패를 돌려준다.
async function applyViaLinkDialog(page, frame, snapBefore, boxIdx, url, opener, geom) {
  const res = [];
  try {
    if (opener === "toolbar") {
      const fb = await findLinkButton(frame, geom && geom.end ? geom.end.y : null);
      if (!fb || !fb.best) {
        res.push("link-button=none candidates=" + JSON.stringify((fb && fb.candidates ? fb.candidates : []).slice(0, 5)));
        return { ok: false, reason: "no-link-button", res: res };
      }
      res.push("button=" + fb.best.label + " (" + fb.best.cls.slice(0, 60) + ") score=" + fb.best.score + " [" + fb.best.why + "]");
      await armNoFocusGuard(frame);
      const c1 = await clickTagged(frame, "[data-fsl-linkbtn='1']", T(4000));
      res.push("button-click=" + c1.ok + (c1.ok ? "" : " err=" + c1.err.slice(0, 100)));
      if (!c1.ok) return { ok: false, reason: "button-click-failed", res: res };
    } else {
      await page.keyboard.press("Control+K");
      res.push("sent Control+K");
    }
    await humanSleep(300, 700);
    const probe = await waitForLinkDialog(frame, T(3000));
    res.push("dialog=" + (probe.hasDialog ? "open" : "none") + " selAfterOpen=" + (probe.selLen || 0) + (probe.sel === url ? " exact" : ""));
    if (!probe.hasDialog) {
      res.push("afterOpen inputs=" + JSON.stringify((probe.inputs || []).slice(0, 4).map((x) => ({ type: x.type, ph: x.ph, cls: x.cls, layer: x.layerCls }))));
      res.push("linkBtns=" + JSON.stringify((probe.linkBtns || []).slice(0, 6)));
      // 다이얼로그가 안 떴어도 혹시 글자가 바뀌었으면 원복 확인
      const snapNow = await editorSnapshot(frame);
      if (snapNow && snapNow.ok && !sameSnapshotCore(snapNow, snapBefore)) {
        const undone0 = await safeUndo(page, frame, snapBefore, geom, 8);
        res.push("no-dialog snapshot changed → undo=" + undone0);
        if (!undone0) return { ok: false, reason: "undo-failed", res: res, fatal: true };
      }
      return { ok: false, reason: "no-dialog", res: res, probe: probe };
    }
    const inpLoc = frame.locator("[data-fsl-dlginput='1']").first();
    let filled = "";
    let fillHow = "";
    try {
      await inpLoc.click({ timeout: T(3000) }).catch(() => {});
      await humanSleep(120, 300);
      await page.keyboard.press("Control+A").catch(() => {});
      await page.keyboard.type(url, { delay: 12 });
      await sleep(T(250));
      filled = await inpLoc.inputValue().catch(() => "");
      fillHow = "type";
      if (filled !== url) {
        await inpLoc.fill(url).catch(() => {});
        await sleep(T(200));
        filled = await inpLoc.inputValue().catch(() => "");
        fillHow = "fill";
      }
    } catch (e) {
      res.push("fill error " + shortErr(e));
    }
    res.push("input.value=" + (filled === url ? "ok" : JSON.stringify(String(filled).slice(0, 60))) + " how=" + fillHow + " input=" + JSON.stringify(probe.bestInput && { type: probe.bestInput.type, ph: probe.bestInput.ph, cls: probe.bestInput.cls.slice(0, 40), layer: probe.bestInput.layerCls.slice(0, 40) }));
    if (filled !== url) {
      await closeLinkDialog(page, frame);
      return { ok: false, reason: "input-not-filled", res: res };
    }
    // 선택이 살아 있는지(Range 연결 + 글자) 확인 — 풀렸으면 저장해 둔 범위로 복원 시도
    const alive = await selectionAlive(frame, url);
    res.push("savedSel=" + (alive.connected ? "connected" : "stale") + " len=" + String(alive.text || "").length + (alive.exact ? " exact" : ""));
    if (!alive.exact) {
      const rs = await restoreSelection(frame);
      res.push("restore=" + JSON.stringify(rs).slice(0, 100));
    }
    // 확인 버튼
    const probe2 = await linkDialogProbe(frame);
    if (probe2.bestConfirm) {
      await armNoFocusGuard(frame);
      const c2 = await clickTagged(frame, "[data-fsl-dlgconfirm='1']", T(3000));
      res.push("confirm=" + probe2.bestConfirm.t + " (" + probe2.bestConfirm.cls.slice(0, 50) + ") click=" + c2.ok + (c2.ok ? "" : " err=" + c2.err.slice(0, 100)));
      if (!c2.ok) {
        await closeLinkDialog(page, frame);
        return { ok: false, reason: "confirm-click-failed", res: res };
      }
    } else {
      res.push("confirm=none buttons=" + JSON.stringify((probe2.buttons || []).slice(0, 6).map((b) => b.t + "|" + b.cls.slice(0, 40))));
      try {
        await inpLoc.press("Enter");
        res.push("confirm=Enter");
      } catch (e) {
        res.push("Enter error " + shortErr(e));
      }
    }
    await humanSleep(HUMAN_CFG.afterPaste[0], HUMAN_CFG.afterPaste[1]);
    await sleep(T(400));
    const after = await editorSnapshot(frame);
    const probs = verifyBoxFix(snapBefore, after, new Set([boxIdx]), [url]);
    const still = await linkDialogProbe(frame);
    if (!probs.length) {
      if (still.hasDialog) await closeLinkDialog(page, frame);
      return { ok: true, how: opener === "ctrl+k" ? "ctrl+k-link" : "toolbar-link", after: after, res: res };
    }
    res.push("verify: " + probs.join(" / ").slice(0, 240));
    if (still.hasDialog) {
      const closed = await closeLinkDialog(page, frame);
      res.push("dialogStillOpen → close=" + closed);
    }
    if (!sameSnapshotCore(after, snapBefore)) {
      const undone = await safeUndo(page, frame, snapBefore, geom, 10);
      res.push("undo=" + undone);
      if (!undone) return { ok: false, reason: "undo-failed", res: res, after: after, fatal: true };
    }
    return { ok: false, reason: "verify-failed", res: res, after: after };
  } catch (e) {
    res.push("error " + shortErr(e));
    await closeLinkDialog(page, frame).catch(() => {});
    return { ok: false, reason: "error", res: res };
  }
}

// 다시 선택: 레이아웃이 바뀌었을 수 있으니 좌표를 새로 재고 URL 25글자를 정확히 선택한다.
async function reselectUrl(page, frame, boxIdx, url, geomPrev) {
  let geom = geomPrev;
  const g2 = await boxGeometry(frame, boxIdx, url);
  if (g2 && g2.ok && g2.url === url) geom = g2;
  await humanSleep(HUMAN_CFG.click[0], HUMAN_CFG.click[1]);
  const selRes = await selectUrlRange(page, frame, geom, url);
  const ok = !!(selRes && selRes.ok);
  return { ok: ok, geom: geom, selRes: selRes };
}

// 한 링크 박스 수정:
//   ① 선택 → 속성 도구 막대 [링크] 다이얼로그 (1순위 · SE ONE 표 셀에서 합성 paste-event 가 안 먹는 실측 반영)
//   ② Ctrl+K 링크 팝업 → ③ 클립보드 Ctrl+V → ④ 합성 paste-event
// 각 방법은 실행 전 선택(정확히 URL 25글자)을 다시 잡고, 어긋나면 원복한 뒤 다음 방법으로 넘어간다.
async function fixOneBox(page, frame, snapBefore, boxIdx, url) {
  const geom0 = await boxGeometry(frame, boxIdx, url);
  if (!geom0 || !geom0.ok) return { ok: false, how: "geometry", reason: geom0 ? geom0.reason : "no-geometry", results: [], log: {} };
  if (geom0.url !== url) return { ok: false, how: "geometry", reason: "url-mismatch " + geom0.url + " != " + url, results: [], log: {} };
  await humanSleep(HUMAN_CFG.click[0], HUMAN_CFG.click[1]);
  const selRes = await selectUrlRange(page, frame, geom0, url);
  const log = { sel: selRes.how, attempts: (selRes.attempts || []).slice(), steps: [], paste: [], toolbar: [] };
  if (!selRes.ok) {
    // 선택 글자를 못 읽는 SE ONE 도 있어(네이티브 선택 숨김) — 선택 상태 그대로 링크 적용을 시도하고 스냅샷으로 판정한다.
    event("SEL", "선택 글자 확인 실패 → 키보드 선택 상태 그대로 링크 적용 시도 (attempts: " + (selRes.attempts || []).join(" ; ") + ")");
  }
  const cap0 = await captureSelection(frame);
  log.selSaved = cap0.where + ":" + cap0.len;
  let geom = geom0;
  let lastReason = "failed";

  // ① 속성 도구 막대 [링크] 다이얼로그 (1순위)
  let r = await applyViaLinkDialog(page, frame, snapBefore, boxIdx, url, "toolbar", geom);
  log.toolbar = (r.res || []).slice();
  log.steps.push("toolbar:" + (r.ok ? "ok" : r.reason));
  if (r.ok) return { ok: true, how: (selRes.how || "sel?") + "+toolbar-link", after: r.after, log: log };
  if (r.fatal) return { ok: false, how: "undo-failed", reason: "undo-failed", log: log };
  lastReason = r.reason || "toolbar-failed";
  event("TOOLBAR", "링크 박스 idx=" + boxIdx + " 속성 도구막대 [링크] 실패(" + r.reason + "): " + JSON.stringify((r.res || []).slice(-5)));

  // ② Ctrl+K 링크 팝업
  {
    const re2 = await reselectUrl(page, frame, boxIdx, url, geom);
    geom = re2.geom || geom;
    await captureSelection(frame);
    log.toolbar.push("ctrl+k reselect=" + (re2.ok ? "exact" : "failed"));
    r = await applyViaLinkDialog(page, frame, snapBefore, boxIdx, url, "ctrl+k", geom);
    log.steps.push("ctrl+k:" + (r.ok ? "ok" : r.reason));
    if (r.res && r.res.length) log.toolbar = log.toolbar.concat(["ctrl+k " + r.res[0]]);
    if (r.ok) return { ok: true, how: (selRes.how || "sel?") + "+ctrl+k-link", after: r.after, log: log };
    if (r.fatal) return { ok: false, how: "undo-failed", reason: "undo-failed", log: log };
    lastReason = r.reason || "ctrl+k-failed";
    event("TOOLBAR", "링크 박스 idx=" + boxIdx + " Ctrl+K 링크 실패(" + r.reason + "): " + JSON.stringify((r.res || []).slice(-5)));
  }

  // ③ 실제 클립보드 Ctrl+V
  {
    const re3 = await reselectUrl(page, frame, boxIdx, url, geom);
    geom = re3.geom || geom;
    const pr = await tryPasteMethod(page, frame, "clipboard", snapBefore, boxIdx, url);
    log.paste = (log.paste || []).concat(pr.results || []);
    log.steps.push("clipboard:" + (pr.ok ? "ok" : pr.how));
    if (pr.ok) return { ok: true, how: (selRes.how || "sel?") + "+" + pr.how, after: pr.after, log: log };
    if (pr.fatal) return { ok: false, how: "undo-failed", reason: "undo-failed", log: log };
    lastReason = pr.how;
    event("PASTE", "링크 박스 idx=" + boxIdx + " 클립보드 붙여넣기 실패: " + JSON.stringify(pr.results || []));
  }

  // ④ 합성 paste-event (마지막)
  {
    const re4 = await reselectUrl(page, frame, boxIdx, url, geom);
    geom = re4.geom || geom;
    const pr = await tryPasteMethod(page, frame, "event", snapBefore, boxIdx, url);
    log.paste = (log.paste || []).concat(pr.results || []);
    log.steps.push("event:" + (pr.ok ? "ok" : pr.how));
    if (pr.ok) return { ok: true, how: (selRes.how || "sel?") + "+" + pr.how, after: pr.after, log: log };
    if (pr.fatal) return { ok: false, how: "undo-failed", reason: "undo-failed", log: log };
    lastReason = pr.how;
    event("PASTE", "링크 박스 idx=" + boxIdx + " 합성 paste-event 실패: " + JSON.stringify(pr.results || []));
  }
  return { ok: false, how: "failed", reason: lastReason, log: log };
}

// 실패 시 진단 덤프 (저장 없이 중단할 때 원인 파악용)
async function dumpDiagnostics(page, frame, logNo, boxIdx, reason) {
  try {
    const d = await frame.evaluate((arg) => {
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const comps = Array.from(document.querySelectorAll(".se-component")).filter((c) => !inTitle(c));
      const c = comps[arg.idx] || null;
      const ae = document.activeElement;
      let active = { tag: ae ? ae.tagName : "", id: ae ? ae.id || "" : "", cls: ae && typeof ae.className === "string" ? ae.className.slice(0, 60) : "" };
      try {
        if (ae && ae.tagName === "IFRAME" && ae.contentDocument) {
          const ia = ae.contentDocument.activeElement;
          active.innerTag = ia ? ia.tagName : "";
          active.innerId = ia ? ia.id || "" : "";
        }
      } catch (e) {}
      let sel = "";
      try {
        sel = String(window.getSelection ? window.getSelection().toString() : "").slice(0, 120);
      } catch (e) {}
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      const visibleButtons = Array.from(document.querySelectorAll("button, [role='button']"))
        .filter(vis)
        .slice(0, 40)
        .map((b) => ({ t: String(b.innerText || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 30), cls: String(b.className || "").slice(0, 70) }));
      // 링크 관련 버튼 후보 (숨김 포함 — 실제 DOM 후보를 자세히 남긴다)
      const linkCandidates = Array.from(document.querySelectorAll("button, [role='button']"))
        .map((b) => {
          const t = String(b.innerText || "").replace(/\s+/g, " ").trim().slice(0, 30);
          const aria = String(b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 30);
          const cls = String(b.className || "");
          if (!/링크|link|url/i.test(t + " " + aria + " " + cls)) return null;
          const r = b.getBoundingClientRect();
          return { t: t, aria: aria, cls: cls.slice(0, 90), top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), visible: vis(b), inDocToolbar: !!(b.closest && b.closest(".se-document-toolbar, [class*='document-toolbar']")) };
        })
        .filter(Boolean)
        .slice(0, 20);
      // 보이는 입력칸 · 레이어(링크 다이얼로그 후보)
      const visibleInputs = Array.from(document.querySelectorAll("input, textarea"))
        .filter((el) => !/^(hidden|checkbox|radio|file|submit|button|image)$/i.test(String(el.getAttribute("type") || "")))
        .filter(vis)
        .slice(0, 15)
        .map((el) => { const r = el.getBoundingClientRect(); const lay = el.closest && el.closest(".se-flayer, [class*='se-popup'], [role='dialog'], [class*='layer']"); return { type: String(el.getAttribute("type") || el.tagName).toLowerCase(), ph: String(el.getAttribute("placeholder") || "").slice(0, 40), id: String(el.id || "").slice(0, 40), cls: String(el.className || "").slice(0, 60), value: String(el.value || "").slice(0, 60), layer: lay ? String(lay.className || "").slice(0, 60) : "", top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; });
      const visibleLayers = Array.from(document.querySelectorAll(".se-flayer, [class*='se-popup'], [class*='flayer'], [role='dialog'], [class*='layer']"))
        .filter((el) => vis(el) && !/layer_publish|publish_layer/i.test(String(el.className || "")))
        .slice(0, 10)
        .map((el) => ({ cls: String(el.className || "").slice(0, 80), inputs: el.querySelectorAll("input:not([type='hidden']), textarea").length, buttons: Array.from(el.querySelectorAll("button, [role='button']")).filter(vis).slice(0, 6).map((x) => String(x.innerText || x.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 16)), text: String(el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 80) }));
      // 다이얼로그가 닫힌 뒤에도 후보 DOM 을 남기도록 숨김 포함(visible 플래그)
      const inputsAny = Array.from(document.querySelectorAll("input, textarea"))
        .filter((el) => !/^(hidden|checkbox|radio|file|submit|button|image)$/i.test(String(el.getAttribute("type") || "")))
        .slice(0, 15)
        .map((el) => { const lay = el.closest && el.closest(".se-flayer, [class*='se-popup'], [role='dialog'], [class*='layer']"); return { type: String(el.getAttribute("type") || el.tagName).toLowerCase(), ph: String(el.getAttribute("placeholder") || "").slice(0, 40), id: String(el.id || "").slice(0, 40), cls: String(el.className || "").slice(0, 60), visible: vis(el), layer: lay ? String(lay.className || "").slice(0, 60) : "" }; });
      const layersAny = Array.from(document.querySelectorAll(".se-flayer, [class*='se-popup'], [class*='flayer'], [role='dialog'], [class*='layer']"))
        .filter((el) => !/layer_publish|publish_layer/i.test(String(el.className || "")))
        .slice(0, 10)
        .map((el) => ({ cls: String(el.className || "").slice(0, 80), visible: vis(el), inputs: el.querySelectorAll("input:not([type='hidden']), textarea").length, buttons: Array.from(el.querySelectorAll("button, [role='button']")).slice(0, 6).map((x) => String(x.innerText || x.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 16)), text: String(el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 80) }));
      return {
        reason: arg.reason,
        url: location.href,
        compCount: comps.length,
        boxIdx: arg.idx,
        outer: c ? String(c.outerHTML || "").slice(0, 2400) : "",
        active: active,
        sel: sel,
        visibleButtons: visibleButtons,
        linkCandidates: linkCandidates,
        visibleInputs: visibleInputs,
        visibleLayers: visibleLayers,
        inputsAny: inputsAny,
        layersAny: layersAny,
      };
    }, { idx: boxIdx, reason: reason });
    const line = "[" + stampKst() + "] [DUMP] " + JSON.stringify(d);
    try {
      console.log(line);
    } catch (e) {}
    ensureLogDir();
    fs.appendFileSync(path.join(LOG_DIR, "fix_sc_linkbox.log"), line + "\n", "utf8");
    return d;
  } catch (e) {
    event("DUMP", "진단 덤프 실패: " + shortErr(e));
    return null;
  }
}

// ------------------------------------------------------------------ 저장(수정) 흐름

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
};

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
      throw new StageError("login", "LOGIN_REQUIRED: 수정 화면이 네이버 로그인 페이지로 이동했습니다. 먼저 myungli 로그인을 확인해 주세요.", EXIT.LOGIN_REQUIRED);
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
        document.querySelectorAll("[data-fsl-click]").forEach((x) => x.removeAttribute("data-fsl-click"));
        hits[0].el.setAttribute("data-fsl-click", "1");
        return { label: hits[0].lb, count: hits.length };
      },
      { src: src, flags: flags || "i", maxLen: o.maxLen || 30, excludeSrc: o.excludeSrc || "", preferBottom: !!o.preferBottom }
    );
  } catch (e) {
    return null;
  }
  if (!found) return null;
  const loc = frame.locator("[data-fsl-click='1']").first();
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
  for (const scope of scopes) {
    try {
      const tagged = await scope.evaluate(() => {
        document.querySelectorAll("[data-fsl-pubopen]").forEach((e) => e.removeAttribute("data-fsl-pubopen"));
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
        hits[0].b.setAttribute("data-fsl-pubopen", "1");
        return true;
      });
      if (tagged) {
        const loc = scope.locator("[data-fsl-pubopen='1']").first();
        await clickLoc(loc, T(6000));
        await sleep(1200);
        const pf = await panelOpenIn(page, frame);
        if (pf) return pf;
      }
    } catch (e) {}
  }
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
    await shot(page, "fix_sc_linkbox_panel_not_opened");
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
  await humanSleep(HUMAN_CFG.review[0], HUMAN_CFG.review[1]);
  const res = await clickUpdateAndWait(page, panelFrame, logNo);
  event("UPDATE", "clicked; result=" + JSON.stringify(res));
  await sleep(1200);
  return res;
}

async function findAndClickEditButton(context, page) {
  const scopes = [];
  try {
    scopes.push(page.mainFrame());
    for (const f of page.frames()) if (!scopes.includes(f)) scopes.push(f);
  } catch (e) {}
  for (const scope of scopes) {
    const hit = await clickByLabel(scope, "^(수정|수정하기|글\\s*수정)$", "i", { maxLen: 12, excludeSrc: "삭제|복사|이동|비공개|댓글|신고|취소" });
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
    throw e;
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
  await shot(page, "fix_sc_linkbox_edit_not_opened_" + logNo);
  throw new StageError("edit-open", "수정 화면을 열지 못했습니다 (logNo=" + logNo + "). PostUpdateForm URL 과 공개 글의 수정 버튼 모두에서 에디터가 확인되지 않았습니다.", EXIT.SAFE_STOP);
}

// ------------------------------------------------------------------ 대상 1편 처리

async function processTarget(context, page, target, mode) {
  const logNo = target.logNo;
  const log = (code, msg) => event(code, logNo + " " + msg);
  event("TARGET", logNo + " (" + target.kind + ") expect=" + target.expect + " mode=" + mode);

  // 1) 공개 모바일 페이지 선확인 — 링크 박스·slug·이미 고쳐진 글 확인
  const live = await precheckLive(logNo);
  if (live.state === "ERROR") throw new StageError("precheck", "공개 모바일 페이지를 불러오지 못했습니다: " + (live.error || "?"), EXIT.ERROR);
  const lm = live.metrics;
  log(
    "PRECHECK",
    "state=" + live.state + " comps=" + lm.compCount + " og=" + lm.ogCount + " boxes=" + lm.linkBoxCount + " boxSlugs=" + lm.boxSlugs.join(",") + " plain=" + lm.boxPlainCount + " title=" + String(live.title || "").slice(0, 50)
  );
  if (live.state === "ALREADY_FIXED") {
    event("SKIP", logNo + " 이미 링크 박스 주소가 클릭 가능한 링크(<a>)입니다 (boxes=" + lm.linkBoxCount + " anchors=" + lm.boxes.map((b) => b.anchorSlugs.join("+")).join(" | ") + ") — 건드리지 않습니다");
    return { result: "SKIP", detail: "already fixed (anchors=" + lm.boxes.map((b) => b.anchors.length).join("/") + ")" };
  }
  if (live.state !== "NEEDS_FIX") {
    throw new StageError("precheck", "공개 모바일 페이지에서 링크 박스(하늘색 표)를 찾지 못했습니다 (state=" + live.state + ") — 건드리지 않습니다.", EXIT.SAFE_STOP);
  }
  if (live.title && normTitle(live.title).indexOf(normTitle(target.expect)) < 0) {
    throw new StageError("precheck", "공개 페이지 제목이 기대와 다릅니다 (기대 '" + target.expect + "', 실제 '" + String(live.title).slice(0, 60) + "') — 다른 글이면 중단합니다.", EXIT.SAFE_STOP);
  }
  if (lm.linkBoxCount !== target.boxCount) {
    throw new StageError("precheck", "공개 페이지 링크 박스가 " + lm.linkBoxCount + "개 (기대 " + target.boxCount + "개) — 예상과 달라 건드리지 않습니다.", EXIT.SAFE_STOP);
  }
  const liveSlugsSorted = lm.boxSlugs.map((s) => String(s).toLowerCase()).sort().join(",");
  const wantSlugsSorted = target.slugs.map((s) => String(s).toLowerCase()).sort().join(",");
  if (liveSlugsSorted !== wantSlugsSorted) {
    throw new StageError("precheck", "공개 페이지 링크 박스 slug 가 예상과 다릅니다 (실제 " + lm.boxSlugs.join(",") + " / 기대 " + target.slugs.join(",") + ") — 건드리지 않습니다.", EXIT.SAFE_STOP);
  }
  const beforeLive = { linkBoxCount: lm.linkBoxCount, ogCount: lm.ogCount, ogSig: lm.ogSig, slugs: lm.boxSlugs.slice(), boxFlats: lm.boxes.map((b) => b.flat) };

  // 2) 수정 화면 열기
  const opened = await openEditScreen(context, page, logNo);
  page = opened.page;
  let frame = opened.frame;
  await humanSleep(HUMAN_CFG.dwell[0], HUMAN_CFG.dwell[1]);

  // 3) 수정 전 스냅샷 + 대상 확인
  const before = await editorSnapshot(frame);
  if (!before.ok) throw new StageError("snapshot", "수정 화면 본문 스냅샷 실패: " + before.error, EXIT.SAFE_STOP);
  log(
    "EDITOR",
    "title=" + String(before.titleText || "").slice(0, 70) + " · comps=" + before.compCount + " quotations=" + before.quotationCount + " og=" + before.ogIdxs.length + " images=" + before.imageCount + " linkBoxes=" + before.linkBoxIdxs.join(",") + " boxSlugs=" + before.boxSlugs.join(",")
  );
  if (!before.titleText || !before.titleText.trim()) throw new StageError("target", "수정 화면 제목이 비어 있습니다 — 다른 화면일 수 있어 중단합니다.", EXIT.SAFE_STOP);
  if (normTitle(before.titleText).indexOf(normTitle(target.expect)) < 0) {
    throw new StageError("target", "수정 화면 제목이 기대와 다릅니다 (기대 키워드 '" + target.expect + "', 실제 제목 '" + String(before.titleText).slice(0, 60) + "') — 다른 글을 건드리지 않기 위해 중단합니다.", EXIT.SAFE_STOP);
  }
  if (before.ogIdxs.length !== lm.ogCount) {
    throw new StageError("target", "OG 카드 수가 공개 페이지와 다릅니다 (화면 " + before.ogIdxs.length + " / 공개 " + lm.ogCount + ") — 화면이 다를 수 있어 중단합니다.", EXIT.SAFE_STOP);
  }
  const plan = boxPlanOf(before);
  if (plan.length !== target.boxCount) {
    throw new StageError("target", "수정 화면 링크 박스가 " + plan.length + "개 (기대 " + target.boxCount + "개) — 예상과 달라 건드리지 않습니다.", EXIT.SAFE_STOP);
  }
  const editorSlugsSorted = before.boxSlugs.map((s) => String(s).toLowerCase()).sort().join(",");
  if (editorSlugsSorted !== wantSlugsSorted) {
    throw new StageError("target", "수정 화면 링크 박스 slug 가 예상과 다릅니다 (화면 " + before.boxSlugs.join(",") + " / 기대 " + target.slugs.join(",") + ") — 중단합니다.", EXIT.SAFE_STOP);
  }
  const needFix = plan.filter((b) => b.needsFix);
  if (!needFix.length) {
    event("SKIP", logNo + " 수정 화면의 링크 박스가 이미 모두 <a> 링크입니다 — 건드리지 않습니다");
    return { result: "SKIP", detail: "editor already anchored" };
  }
  for (const b of plan) {
    if (b.plainUrls.length > 1) {
      throw new StageError("target", "링크 박스 idx=" + b.idx + " 에 평문 URL 이 " + b.plainUrls.length + "개 — 하나가 아니라 건드리지 않습니다.", EXIT.SAFE_STOP);
    }
    if (b.needsFix) {
      const s = slugOf(b.plainUrls[0]).toLowerCase();
      if (target.slugs.map((x) => x.toLowerCase()).indexOf(s) < 0) {
        throw new StageError("target", "링크 박스 idx=" + b.idx + " 평문 URL 이 기대 slug 와 다릅니다: " + b.plainUrls[0], EXIT.SAFE_STOP);
      }
    }
  }
  log("PLAN", "링크 박스 " + plan.length + "개 중 " + needFix.length + "개 수정 예정: " + needFix.map((b) => "idx=" + b.idx + " " + b.plainUrls[0]).join(" · "));

  if (mode === "dry-run") {
    event("DRY-RUN", logNo + " 점검만 하고 편집·저장하지 않았습니다. 대상: " + JSON.stringify(needFix.map((b) => ({ idx: b.idx, url: b.plainUrls[0], text: String(b.text || "").slice(0, 90) }))));
    return { result: "DRY-RUN", detail: needFix.length + " box(es) / " + needFix.map((b) => slugOf(b.plainUrls[0])).join(",") };
  }

  // 4) 링크 박스마다 평문 URL → <a href> 교체 (편집 화면 안에서만)
  let cur = before;
  const fixedIdxs = new Set();
  const fixedUrls = [];
  const hows = [];
  for (let k = 0; k < needFix.length; k++) {
    const box = needFix[k];
    const url = box.plainUrls[0];
    const liveBox = boxPlanOf(cur).find((b) => b.idx === box.idx && b.needsFix);
    if (!liveBox) {
      throw new StageError("edit", "링크 박스 idx=" + box.idx + " 를 다시 찾지 못했습니다 (앞선 편집으로 화면이 바뀜) — 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
    }
    event("BOX", logNo + " (" + (k + 1) + "/" + needFix.length + ") idx=" + box.idx + " url=" + url + " — 평문 URL 선택·링크 적용 시작");
    const res = await fixOneBox(page, frame, cur, box.idx, url);
    if (!res.ok) {
      const undone = await undoToSnapshot(page, frame, before, 16);
      await shot(page, "fix_sc_linkbox_edit_failed_" + logNo);
      const dump = await dumpDiagnostics(page, frame, logNo, box.idx, res.how + ":" + (res.reason || ""));
      throw new StageError(
        "edit",
        "링크 박스 idx=" + box.idx + " 수정 실패 (" + res.how + (res.reason ? ":" + res.reason : "") + ") — 원복=" + undone + " · 저장하지 않고 중단합니다. " + JSON.stringify(res.log || {}).slice(0, 400) + (dump ? " · DUMP 를 logs/fix_sc_linkbox.log 에 남겼습니다." : ""),
        EXIT.SAFE_STOP
      );
    }
    const after = res.after && res.after.ok ? res.after : await editorSnapshot(frame);
    fixedIdxs.add(box.idx);
    fixedUrls.push(url);
    hows.push(res.how);
    const probs = verifyBoxFix(before, after, fixedIdxs, fixedUrls);
    if (probs.length) {
      await shot(page, "fix_sc_linkbox_verify_" + logNo);
      await undoToSnapshot(page, frame, before, 16);
      throw new StageError("verify", "편집 후 대조 실패: " + probs.join(" / ") + " — 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
    }
    cur = after;
    event("BOX_OK", logNo + " idx=" + box.idx + " · " + res.how + " · 링크 " + (box.idx >= 0 ? after.comps[box.idx].hrefs.length + "개(앵커)" : "") + " · 평문 " + after.boxPlainCount + "개 남음 · 다른 컴포넌트 " + (before.compCount - 1) + "개 그대로");
    if (k + 1 < needFix.length) await humanSleep(HUMAN_CFG.betweenBoxes[0], HUMAN_CFG.betweenBoxes[1]);
    // 박스 사이 재스냅샷(화면 갱신 반영)
    const re = await editorSnapshot(frame);
    if (!re.ok || verifyBoxFix(before, re, fixedIdxs, fixedUrls).length) {
      throw new StageError("verify", "다음 박스 처리 전 화면이 기대와 달라졌습니다 — 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
    }
    cur = re;
  }
  const finalSnap = cur;
  const finalProbs = verifyBoxFix(before, finalSnap, fixedIdxs, fixedUrls);
  if (finalProbs.length) {
    await shot(page, "fix_sc_linkbox_final_verify_" + logNo);
    await undoToSnapshot(page, frame, before, 16);
    throw new StageError("verify", "저장 전 최종 대조 실패: " + finalProbs.join(" / ") + " — 저장하지 않고 중단합니다.", EXIT.SAFE_STOP);
  }
  event("VERIFIED", logNo + " 저장 전 대조 OK · 링크 박스 " + fixedIdxs.size + "개 href 추가 · 평문 URL " + finalSnap.boxPlainCount + "개 · 제목·OG " + finalSnap.ogIdxs.length + "·이미지 " + finalSnap.imageCount + "·다른 컴포넌트 " + (before.compCount - fixedIdxs.size) + "개 불변");

  // 5) 저장
  await saveEditedPost(page, frame, logNo);
  event("SAVED", logNo + " 수정 버튼 클릭 완료 → 모바일 공개 페이지 확인 시작");

  // 6) 공개 페이지에서 확인
  const vr = await tryVerifyLiveFixed(logNo, beforeLive, target.expect, 24);
  if (!vr.ok) {
    await shot(page, "fix_sc_linkbox_live_verify_failed_" + logNo);
    throw new StageError(
      "verify-live",
      "수정은 눌렀지만 모바일 공개 페이지에서 반영을 확인하지 못했습니다: " + (vr.problems && vr.problems.length ? vr.problems.join(" / ") : "링크 박스 상태 미확인") + " — 수동 확인이 필요합니다.",
      EXIT.UNCONFIRMED
    );
  }
  event("LIVE_OK", logNo + " 링크 박스 " + vr.metrics.linkBoxCount + "개 평문 0 · 앵커 slug=" + vr.metrics.boxes.map((b) => b.anchorSlugs.join("+")).join(" | ") + " · OG " + vr.metrics.ogCount + " · 제목 유지 · how=" + hows.join(","));
  return { result: "FIXED", detail: "boxes=" + fixedIdxs.size + " how=" + hows.join(",") };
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
  throw new StageError("browser", "브라우저를 실행하지 못했습니다 (시도: " + tried.join(", ") + "). Chrome 설치 후 다시 실행해 주세요. 원인: " + shortErr(lastErr), EXIT.BROWSER);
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
      out.push(hit || { logNo: n, kind: "MANUAL", expect: "", boxCount: 0, slugs: [] });
    }
    list = out;
  }
  if (LIMIT > 0) list = list.slice(0, LIMIT);
  return list;
}

// ---- selftest 용 모의 DOM/스냅샷 픽스처 (실제 공개 마크업 2026-12-25 실측 그대로)

const FX = {
  noticeQuote: '<div class="se-component se-quotation se-l-default" id="SE-0"><div class="se-component-content"><div class="se-section se-section-quotation se-l-default"><blockquote class="se-quotation-container"><div class="se-module se-module-text se-quote"><p class="se-text-paragraph"><span>이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.</span></p></div></blockquote></div></div></div>',
  ogCard: '<div class="se-component se-oglink se-l-default" id="SE-1"><a href="https://naver.me/GowsiS5W" class="se-link">브랜드 상품 카드</a></div>',
  text: '<div class="se-component se-text se-l-default" id="SE-2"><div class="se-module se-module-text"><p class="se-text-paragraph"><span>본문 문단입니다.</span></p></div></div>',
  specTable: '<div class="se-component se-table se-l-default" id="SE-3"><div class="se-table-container"><table class="se-table-content" style="border:none;"><tbody><tr class="se-tr"><td class="se-cell" style="border:1px solid #1b365d;background-color:#1b365d;">가격 949,000원 → 599,000원</td></tr></tbody></table></div></div>',
  plainBox: (name, url) =>
    '<div class="se-component se-table se-l-default" id="SE-4"><div class="se-table-container"><table class="se-table-content" style="border:none;"><tbody><tr class="se-tr"><td class="se-cell" colspan="1" rowspan="1" style="width: 100.0%; height: 40.0px; border:1px solid #bfdbfe;background-color:#f0f6ff;"><div class="se-module se-module-text"><p class="se-text-paragraph se-text-paragraph-align- " style="line-height:1.6;"><span style="color:#1b365d;background-color:#f0f6ff;" class="se-fs-fs15 se-ff-   "><b>' +
    name +
    " → " +
    url +
    "</b></span></p></div></td></tr></tbody></table></div></div>",
  anchoredBox: (name, url) =>
    '<div class="se-component se-table se-l-default" id="SE-4"><div class="se-table-container"><table class="se-table-content" style="border:none;"><tbody><tr class="se-tr"><td class="se-cell" colspan="1" rowspan="1" style="width: 100.0%; height: 40.0px; border:1px solid #bfdbfe;background-color:#f0f6ff;"><div class="se-module se-module-text"><p class="se-text-paragraph se-text-paragraph-align- " style="line-height:1.7;"><span style="color:#1b365d;background-color:#f0f6ff;" class="se-fs-fs15 se-ff-   "><b>' +
    name +
    ' → </b></span><span style="color:#1b365d;background-color:#f0f6ff;" class="se-fs-fs15 se-ff-   "><a href="' +
    url +
    '" class="se-link __se_link" data-linktype="text" target="_blank"><u><b>' +
    url +
    "</b></u></a></span></p></div></td></tr></tbody></table></div></div>",
  sourceText: '<div class="se-component se-text se-l-default" id="SE-5"><div class="se-module se-module-text"><p class="se-text-paragraph"><span> 이 글의 기준과 출처</span></p><p class="se-text-paragraph"><span>쿠쿠 공식몰(2026.12.21), 브랜드커넥트 상품 화면</span></p><p class="se-text-paragraph"><span>확인일 2026-12-21</span></p></div></div>',
};

function fxPage(parts) {
  return '<!doctype html><html><head><meta property="og:title" content="&quot;949,000원 → 599,000원&quot; 쿠쿠 음식물처리기, 2.6L면 3인 가정에 맞을까?"></head><body>' + parts.join("\n") + "</body></html>";
}

function fxSnap(title, comps) {
  return makeSnapshot(title, comps);
}

function runSelftest() {
  const problems = [];
  const ok = (cond, msg) => {
    if (!cond) problems.push(msg);
  };

  // 1) 대상 설정 (myungli 4편만 · savejeong 여행커넥트 3편은 절대 건드리지 않는다)
  ok(TARGETS.length === 4, "TARGETS length !== 4 (" + TARGETS.length + ")");
  ok(new Set(TARGETS.map((t) => t.logNo)).size === 4, "duplicate target logNo");
  for (const n of ["224525806477", "224525805169", "224526816478", "224528235348"]) ok(TARGETS.some((t) => t.logNo === n), "missing target " + n);
  ok(TARGETS.reduce((a, t) => a + t.boxCount, 0) === 5, "total link boxes must be 5 (spao 2)");
  ok(TARGETS.find((t) => t.logNo === "224526816478").boxCount === 2, "spao must expect 2 link boxes");
  ok(TARGETS.find((t) => t.logNo === "224526816478").slugs.join(",") === "5LQ27bvm,FfsTBwkl", "spao slugs mismatch");
  ok(TARGETS.every((t) => t.expect && t.expect.length >= 3), "expect keyword missing");
  ok(BLOG_ID === "myungli", "BLOG_ID must be myungli");
  ok(PROFILE_DIR === "C:\\myungli-profile" || !!process.env.MYUNGLI_PROFILE || !!process.env.FIX_LINKBOX_PROFILE, "default profile mismatch: " + PROFILE_DIR);
  ok(editUrlFor("224525806477").indexOf("logNo=224525806477") >= 0 && editUrlFor("224525806477").indexOf("PostUpdateForm.naver") >= 0, "editUrlFor must carry PostUpdateForm + logNo");
  ok(liveVerifyUrl("224525806477").indexOf("224525806477") >= 0, "liveVerifyUrl must carry logNo");

  // 2) 앵커 HTML 빌더 (URL 문자열 불변 · 발행기 linkAnchorHtml 과 같은 모양)
  const url1 = "https://naver.me/GowsiS5W";
  const ah = linkAnchorHtml(url1);
  ok(ah === '<a href="' + url1 + '" target="_blank" rel="noopener noreferrer" style="color:#1b365d;font-weight:700;text-decoration:underline;">' + url1 + "</a>", "linkAnchorHtml mismatch: " + ah);
  ok(slugOf(url1) === "GowsiS5W" && slugOf("https://naver.me/5LQ27bvm") === "5LQ27bvm" && slugOf("nothing") === "", "slugOf mismatch");
  ok(escHtml('a<b>&"') === "a&lt;b&gt;&amp;\"", "escHtml mismatch");

  // 3) 공개(모바일) 페이지 분석기 — 실제 마크업 픽스처 (모의 DOM)
  const plainPage = fxPage([FX.noticeQuote, FX.ogCard, FX.text, FX.specTable, FX.plainBox("쿠쿠 건조분쇄형 음식물처리기 노블화이트 CFD-DNL301DCW", url1), FX.sourceText]);
  const a1 = analyzeLinkBoxesHtml(plainPage);
  ok(a1.linkBoxCount === 1, "plain fixture: linkBoxCount " + a1.linkBoxCount);
  ok(a1.boxPlainCount === 1 && a1.boxes[0].plainUrls.length === 1 && a1.boxes[0].plainUrls[0] === url1, "plain fixture: plainUrls " + JSON.stringify(a1.boxes[0] && a1.boxes[0].plainUrls));
  ok(a1.boxes[0].anchors.length === 0 && a1.boxes[0].ok === false, "plain fixture: anchors must be 0 / not ok");
  ok(a1.ogCount === 1 && a1.compCount === 6, "plain fixture: og/comps " + JSON.stringify({ og: a1.ogCount, c: a1.compCount }));
  ok(a1.boxSlugs.join(",") === "GowsiS5W" && a1.boxPlainCount === 1, "plain fixture: slugs");
  ok(liveStateOf(a1) === "NEEDS_FIX", "plain fixture: state " + liveStateOf(a1));
  ok(a1.boxes[0].flat.indexOf("쿠쿠건조분쇄형음식물처리기") >= 0, "plain fixture: box text");

  const fixedPage = fxPage([FX.noticeQuote, FX.ogCard, FX.text, FX.specTable, FX.anchoredBox("쿠쿠 건조분쇄형 음식물처리기 노블화이트 CFD-DNL301DCW", url1), FX.sourceText]);
  const a2 = analyzeLinkBoxesHtml(fixedPage);
  ok(a2.linkBoxCount === 1 && a2.boxPlainCount === 0, "fixed fixture: box/plain " + JSON.stringify({ c: a2.linkBoxCount, p: a2.boxPlainCount }));
  ok(a2.boxes[0].anchors.length === 1 && a2.boxes[0].anchors[0] === url1 && a2.boxes[0].anchorSlugs.join(",") === "GowsiS5W", "fixed fixture: anchors " + JSON.stringify(a2.boxes[0].anchors));
  ok(a2.boxes[0].ok === true, "fixed fixture: box ok");
  ok(liveStateOf(a2) === "ALREADY_FIXED", "fixed fixture: state " + liveStateOf(a2));
  ok(a2.boxes[0].flat === a1.boxes[0].flat, "fixed fixture: flat text must equal plain fixture (same 글자)");

  // 스파오 케이스 — 링크 박스 2개 (둘 다 평문 → NEEDS_FIX · 하나만 고친 상태 → 아직 NEEDS_FIX · 둘 다 → ALREADY_FIXED)
  const u2a = "https://naver.me/5LQ27bvm";
  const u2b = "https://naver.me/FfsTBwkl";
  const spaoPlain = fxPage([FX.ogCard, FX.plainBox("스파오 여성 레깅스 SPYVGAVA05", u2a), FX.plainBox("스파오 남성 타이즈 SPXVGAVA04", u2b), FX.sourceText]);
  const s1 = analyzeLinkBoxesHtml(spaoPlain);
  ok(s1.linkBoxCount === 2 && s1.boxPlainCount === 2, "spao plain: 2 boxes / 2 plain " + JSON.stringify({ b: s1.linkBoxCount, p: s1.boxPlainCount }));
  ok(s1.boxSlugs.slice().sort().join(",") === "5LQ27bvm,FfsTBwkl", "spao plain: slugs " + s1.boxSlugs.join(","));
  ok(liveStateOf(s1) === "NEEDS_FIX", "spao plain: state");
  const spaoHalf = fxPage([FX.ogCard, FX.anchoredBox("스파오 여성 레깅스 SPYVGAVA05", u2a), FX.plainBox("스파오 남성 타이즈 SPXVGAVA04", u2b), FX.sourceText]);
  const s2 = analyzeLinkBoxesHtml(spaoHalf);
  ok(s2.linkBoxCount === 2 && s2.boxPlainCount === 1 && liveStateOf(s2) === "NEEDS_FIX", "spao half: 1 plain left → NEEDS_FIX " + JSON.stringify({ p: s2.boxPlainCount, st: liveStateOf(s2) }));
  ok(s2.boxes[0].ok === true && s2.boxes[1].ok === false, "spao half: box1 ok box2 not");
  const spaoBoth = fxPage([FX.ogCard, FX.anchoredBox("스파오 여성 레깅스 SPYVGAVA05", u2a), FX.anchoredBox("스파오 남성 타이즈 SPXVGAVA04", u2b), FX.sourceText]);
  const s3 = analyzeLinkBoxesHtml(spaoBoth);
  ok(s3.linkBoxCount === 2 && s3.boxPlainCount === 0 && liveStateOf(s3) === "ALREADY_FIXED", "spao both: ALREADY_FIXED " + JSON.stringify({ p: s3.boxPlainCount, st: liveStateOf(s3) }));
  // 링크 박스 아닌 표(스펙표 · 체크 포인트 표)와 OG 카드는 절대 링크 박스로 세지 않는다
  ok(a1.linkBoxCount === 1 && s1.linkBoxCount === 2, "spec table / og card must not be counted as link box");
  const a3 = analyzeLinkBoxesHtml(fxPage([FX.noticeQuote, FX.ogCard, FX.text, FX.sourceText]));
  ok(a3.linkBoxCount === 0 && liveStateOf(a3) === "UNKNOWN", "no link box → UNKNOWN");
  // OG 카드 href 가 naver.me 여도 링크 박스가 아니다 (se-oglink)
  ok(a3.ogCount === 1 && a3.boxPlainCount === 0, "og card not a box");

  // 4) 공개 페이지 수정 후 검증 (liveFixedProblems)
  const blP = { linkBoxCount: a1.linkBoxCount, ogCount: a1.ogCount, ogSig: a1.ogSig, slugs: a1.boxSlugs.slice(), boxFlats: a1.boxes.map((b) => b.flat) };
  ok(liveFixedProblems(a2, blP, "쿠쿠 음식물처리기", '"949,000원 → 599,000원" 쿠쿠 음식물처리기, 2.6L면 3인 가정에 맞을까?').length === 0, "liveFixedProblems must pass on fixed fixture: " + liveFixedProblems(a2, blP, "쿠쿠 음식물처리기", "쿠쿠 음식물처리기").join("/"));
  ok(liveFixedProblems(a1, blP, "쿠쿠 음식물처리기", "쿠쿠 음식물처리기").length > 0, "liveFixedProblems must fail on plain page");
  ok(liveFixedProblems(a2, Object.assign({}, blP, { ogCount: blP.ogCount + 1 }), "", "").length > 0, "liveFixedProblems must catch OG count change");
  ok(liveFixedProblems(a2, Object.assign({}, blP, { ogSig: "바뀐카드" }), "", "").length > 0, "liveFixedProblems must catch OG content change");
  ok(liveFixedProblems(a2, blP, "다른 키워드", "전혀 다른 제목").length > 0, "liveFixedProblems must catch title keyword");
  ok(liveFixedProblems(a2, Object.assign({}, blP, { boxFlats: ["바뀐박스글자"] }), "", "").length > 0, "liveFixedProblems must catch changed box text");
  const blS = { linkBoxCount: s1.linkBoxCount, ogCount: s1.ogCount, ogSig: s1.ogSig, slugs: s1.boxSlugs.slice(), boxFlats: s1.boxes.map((b) => b.flat) };
  ok(liveFixedProblems(s3, blS, "", "").length === 0, "spao both → pass: " + liveFixedProblems(s3, blS, "", "").join("/"));
  ok(liveFixedProblems(s2, blS, "", "").length > 0, "spao half → must fail");
  // URL 이 앵커 밖(<a> 밖)에 하나 더 있으면 평문으로 잡아야 한다
  const dupPage = fxPage([FX.ogCard, FX.anchoredBox("쿠쿠 음식물처리기", url1) + '<div class="se-component se-text se-l-default" id="SE-9"><p class="se-text-paragraph"><span>' + url1 + "</span></p></div>", FX.sourceText]);
  const d1 = analyzeLinkBoxesHtml(dupPage);
  ok(d1.boxPlainCount === 0 && d1.linkBoxCount === 1, "extra plain URL in text component is not inside a link box");
  const plainInsideAnchorAndOut = fxPage([FX.ogCard, FX.anchoredBox("쿠쿠 음식물처리기", url1).replace("</p></div></td>", "<span>" + url1 + "</span></p></div></td>"), FX.sourceText]);
  const d2 = analyzeLinkBoxesHtml(plainInsideAnchorAndOut);
  ok(d2.boxPlainCount === 1 && liveStateOf(d2) === "NEEDS_FIX", "plain URL inside box next to anchor must be caught: " + d2.boxPlainCount);

  // 5) 에디터 스냅샷 대조 로직 (가짜 스냅샷)
  const TITLE = '"949,000원 → 599,000원" 쿠쿠 음식물처리기, 2.6L면 3인 가정에 맞을까?';
  const compsBefore = [
    { type: "quotation", flat: "이포스팅은네이버쇼핑커넥트활동의일환으로,판매발생시수수료를제공받습니다." },
    { type: "text", flat: "도입문단입니다" },
    { type: "oglink", isOg: true, flat: "브랜드상품카드", hrefs: [url1] },
    { type: "text", flat: "본문입니다" },
    { type: "table", flat: "쿠쿠건조분쇄형음식물처리기노블화이트CFD-DNL301DCW→" + url1, hrefs: [], plainUrls: [url1], isLinkBox: true, cellStyled: true },
    { type: "text", flat: "이글의기준과출처쿠쿠공식몰(2026.12.21),브랜드커넥트상품화면확인일2026-12-21" },
  ];
  const bSnap = fxSnap(TITLE, compsBefore);
  const compsAfter = compsBefore.map((c, i) => (i === 4 ? Object.assign({}, c, { hrefs: [url1], anchors: [url1], plainUrls: [] }) : c));
  const aSnap = fxSnap(TITLE, compsAfter);
  ok(bSnap.linkBoxIdxs.join(",") === "4" && aSnap.boxPlainCount === 0, "snapshot boxes/plain " + JSON.stringify({ b: bSnap.linkBoxIdxs, p: aSnap.boxPlainCount }));
  ok(verifyBoxFix(bSnap, aSnap, new Set([4]), [url1]).length === 0, "verifyBoxFix must pass: " + verifyBoxFix(bSnap, aSnap, new Set([4]), [url1]).join("/"));
  ok(verifyBoxFix(bSnap, bSnap, new Set([4]), [url1]).length > 0, "verifyBoxFix must fail when nothing changed");
  // 제목 변경 → 중단
  ok(verifyBoxFix(bSnap, fxSnap(TITLE + " (수정)", compsAfter), new Set([4]), [url1]).join(" ").indexOf("제목이 바뀜") >= 0, "verifyBoxFix must catch title change");
  // OG 카드 링크 변경 → 중단
  const compsOgChanged = compsAfter.map((c, i) => (i === 2 ? Object.assign({}, c, { hrefs: ["https://naver.me/OTHER1"] }) : c));
  ok(verifyBoxFix(bSnap, fxSnap(TITLE, compsOgChanged), new Set([4]), [url1]).join(" ").indexOf("OG") >= 0, "verifyBoxFix must catch OG card change");
  // 다른 컴포넌트 글자 변경 → 중단
  const compsOtherChanged = compsAfter.map((c, i) => (i === 1 ? Object.assign({}, c, { flat: "도입문단이바뀜" }) : c));
  ok(verifyBoxFix(bSnap, fxSnap(TITLE, compsOtherChanged), new Set([4]), [url1]).join(" ").indexOf("다른 컴포넌트 글자가 바뀜") >= 0, "verifyBoxFix must catch other component text change");
  // 링크 박스 글자가 바뀜(중복 URL 삽입 등) → 중단
  const compsBoxTextChanged = compsAfter.map((c, i) => (i === 4 ? Object.assign({}, c, { flat: c.flat + url1 }) : c));
  ok(verifyBoxFix(bSnap, fxSnap(TITLE, compsBoxTextChanged), new Set([4]), [url1]).join(" ").indexOf("링크 박스 글자가 바뀜") >= 0, "verifyBoxFix must catch duplicated URL text in box");
  // 예상 밖 링크 추가 → 중단
  const compsExtraLink = compsAfter.map((c, i) => (i === 4 ? Object.assign({}, c, { hrefs: [url1, "https://naver.me/EVIL999"] }) : c));
  ok(verifyBoxFix(bSnap, fxSnap(TITLE, compsExtraLink), new Set([4]), [url1]).join(" ").indexOf("예상 밖 링크") >= 0, "verifyBoxFix must catch unexpected extra link");
  // 평문 URL 이 남음 → 중단
  const compsPlainLeft = compsAfter.map((c, i) => (i === 4 ? Object.assign({}, c, { plainUrls: [url1] }) : c));
  ok(verifyBoxFix(bSnap, fxSnap(TITLE, compsPlainLeft), new Set([4]), [url1]).join(" ").indexOf("평문 URL 남음") >= 0, "verifyBoxFix must catch remaining plain URL");
  // 링크 누락 → 중단
  ok(verifyBoxFix(bSnap, aSnap, new Set([4]), ["https://naver.me/5LQ27bvm"]).join(" ").indexOf("링크 누락") >= 0, "verifyBoxFix must catch missing expected link");
  // 컴포넌트 수 / 인용구 수 변화
  const compsDropQuote = compsAfter.filter((c, i) => i !== 0);
  ok(verifyBoxFix(bSnap, fxSnap(TITLE, compsDropQuote), new Set([4]), [url1]).length > 0, "verifyBoxFix must catch removed component");
  // 이미지(src) 변화 감지 + 이미지 오버레이 배지(대표/AI활용설정)는 무시
  const compsImgB = compsAfter.slice(0, 3).concat([{ type: "image", flat: "AI활용설정", imgs: ["https://img/a.jpg"] }]).concat(compsAfter.slice(3));
  const compsImgA = compsAfter.slice(0, 3).concat([{ type: "image", flat: "대표AI활용설정", imgs: ["https://img/a.jpg"] }]).concat(compsAfter.slice(3));
  ok(structuralDiff(fxSnap(TITLE, compsImgB), fxSnap(TITLE, compsImgA)).length === 0, "structuralDiff must ignore image overlay badge: " + structuralDiff(fxSnap(TITLE, compsImgB), fxSnap(TITLE, compsImgA)).join("/"));
  const compsImgSrc = compsAfter.slice(0, 3).concat([{ type: "image", flat: "대표AI활용설정", imgs: ["https://img/b.jpg"] }]).concat(compsAfter.slice(3));
  ok(structuralDiff(fxSnap(TITLE, compsImgB), fxSnap(TITLE, compsImgSrc)).join(" ").indexOf("이미지 src/개수 변화") >= 0, "structuralDiff must catch image src change");
  ok(normImageFlat("AI활용설정") === "" && normImageFlat("대표AI활용설정") === "" && normImageFlat("가성비대표제품") === "가성비대표제품", "normImageFlat");
  // 제로폭 문자 차이는 같은 글로 본다
  const compsZw = compsAfter.map((c, i) => (i === 1 ? Object.assign({}, c, { flat: c.flat + "\u200b" }) : c));
  ok(sameSnapshotCore(aSnap, fxSnap(TITLE, compsZw)) === true, "sameSnapshotCore must ignore zero-width chars");
  ok(sameSnapshotCore(bSnap, aSnap) === false, "sameSnapshotCore must see href change");

  // 스파오 2박스 케이스 (에디터 스냅샷 검증)
  const compsSpaoB = [
    { type: "oglink", isOg: true, flat: "카드1", hrefs: [u2a] },
    { type: "table", flat: "스파오여성레깅스SPYVGAVA05→" + u2a, hrefs: [], plainUrls: [u2a], isLinkBox: true, cellStyled: true },
    { type: "table", flat: "스파오남성타이즈SPXVGAVA04→" + u2b, hrefs: [], plainUrls: [u2b], isLinkBox: true, cellStyled: true },
    { type: "text", flat: "기준과출처" },
  ];
  const spB = fxSnap("스파오 제목", compsSpaoB);
  const spAfter1 = compsSpaoB.map((c, i) => (i === 1 ? Object.assign({}, c, { hrefs: [u2a], plainUrls: [] }) : c));
  const spAfter2 = spAfter1.map((c, i) => (i === 2 ? Object.assign({}, c, { hrefs: [u2b], plainUrls: [] }) : c));
  ok(boxPlanOf(spB).filter((b) => b.needsFix).length === 2, "spao editor plan: 2 boxes need fix");
  ok(verifyBoxFix(spB, fxSnap("스파오 제목", spAfter1), new Set([1]), [u2a]).length === 0, "spao: fixing box1 passes: " + verifyBoxFix(spB, fxSnap("스파오 제목", spAfter1), new Set([1]), [u2a]).join("/"));
  ok(verifyBoxFix(spB, fxSnap("스파오 제목", spAfter2), new Set([1, 2]), [u2a, u2b]).length === 0, "spao: fixing both passes: " + verifyBoxFix(spB, fxSnap("스파오 제목", spAfter2), new Set([1, 2]), [u2a, u2b]).join("/"));
  ok(verifyBoxFix(spB, fxSnap("스파오 제목", spAfter1), new Set([1, 2]), [u2a, u2b]).join(" ").indexOf("링크 누락") >= 0, "spao: claiming both fixed while box2 plain must fail");
  ok(verifyBoxFix(spB, fxSnap("스파오 제목", spAfter2), new Set([1]), [u2a]).join(" ").indexOf("다른 컴포넌트 링크가 바뀜") >= 0, "spao: unexpected change in box2 must fail");
  ok(verifyBoxFix(spB, spB, new Set([1]), [u2a]).length > 0, "spao: unchanged must fail");
  ok(boxPlanOf(aSnap).filter((b) => b.needsFix).length === 0, "boxPlan: fixed snapshot needs 0");

  // 6) 선택 보정 로직
  ok(selectionAdjustment(url1, url1) === null, "selectionAdjustment exact → null");
  ok(JSON.stringify(selectionAdjustment(url1, url1.slice(1))) === JSON.stringify({ dir: "ArrowLeft", count: 1 }), "selectionAdjustment missing first char");
  ok(JSON.stringify(selectionAdjustment(url1, " " + url1)) === JSON.stringify({ dir: "ArrowRight", count: 1 }), "selectionAdjustment extra leading char");
  ok(selectionAdjustment(url1, "") === null && selectionAdjustment(url1, "garbage") === null, "selectionAdjustment unusable → null");

  // 7) 소스 자체 점검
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
    "GowsiS5W",
    "5p0pqi6Q",
    "5LQ27bvm",
    "FfsTBwkl",
    "FhuXf5nT",
    "PostUpdateForm.naver",
    "bfdbfe",
    "f0f6ff",
    "se-link",
    "naver.me",
    "input_buffer",
    "data-fsl-box",
    "PasteViaEvent",
    "pasteViaClipboard",
    "Control+Z",
    "Shift",
    "ArrowLeft",
    "open_public",
    "layer_publish",
    "chromiumSandbox",
    "assumed-after-click",
    "TITLE_UI_SEL",
    "cleanTitleClone",
    "IMG_UI_SEL",
    "normImageFlat",
    "se-placeholder",
    "se-cite",
    "UI_SEL",
    "--dry-run",
    "--live",
    "--selftest",
    "--logno",
    "--limit",
    "HUMAN_TYPING",
    "m.blog.naver.com",
    "verifyBoxFix",
    "structuralDiff",
    "selectionAdjustment",
    "applyViaLinkDialog",
    "findLinkButton",
    "linkDialogProbe",
    "captureSelection",
    "restoreSelection",
    "tryPasteMethod",
    "Control+K",
    "data-fsl-linkbtn",
    "data-fsl-dlginput",
    "data-fsl-dlgconfirm",
    "data-fsl-dlgcancel",
    "se-oglink-toolbar-button",
    "mousedown",
    "undoToSnapshot",
    "verify-live",
  ];
  for (const r of required) {
    if (src.toLowerCase().indexOf(r.toLowerCase()) < 0) problems.push("required token missing in source: " + r);
  }
  // 링크 적용 순서: 속성 도구막대 [링크] 다이얼로그(1순위) → Ctrl+K → 클립보드 Ctrl+V → 합성 paste-event(마지막)
  const iOrderTb = src.indexOf('applyViaLinkDialog(page, frame, snapBefore, boxIdx, url, "toolbar"');
  const iOrderK = src.indexOf('applyViaLinkDialog(page, frame, snapBefore, boxIdx, url, "ctrl+k"');
  const iOrderCb = src.indexOf('tryPasteMethod(page, frame, "clipboard"');
  const iOrderEv = src.indexOf('tryPasteMethod(page, frame, "event"');
  ok(iOrderTb > 0 && iOrderK > iOrderTb && iOrderCb > iOrderK && iOrderEv > iOrderCb, "method order must be toolbar-link → Ctrl+K → clipboard → paste-event (" + [iOrderTb, iOrderK, iOrderCb, iOrderEv].join(",") + ")");
  ok(src.indexOf("window.addEventListener(\"mousedown\", window.__fslMdownGuard, true)") >= 0, "mousedown capture guard (선택 유지) missing");
  ok(src.indexOf("sc -= 1000") >= 0 && src.indexOf("/oglink/i.test(cls + \" \" + aria)") >= 0, "oglink toolbar button exclusion missing");
  ok(src.indexOf("chromiumSandbox: CHROMIUM_SANDBOX") >= 0, "chromiumSandbox: CHROMIUM_SANDBOX missing");
  ok(src.indexOf("clone.querySelectorAll(UI_SEL).forEach") >= 0, "editorSnapshot must strip component toolbar UI (UI_SEL)");
  ok(src.indexOf("clone.querySelectorAll(IMG_UI_SEL).forEach") >= 0, "editorSnapshot must strip image overlay UI (IMG_UI_SEL)");
  ok(src.indexOf("cleanTitleClone(titleEl)") >= 0, "editorSnapshot title must strip document-title UI controls");
  ok(src.indexOf("p.closest(\"a[href]\")") >= 0, "plain URL detection must skip anchors");
  const bannedFragments = [["savejeong", "-profile"].join(""), ["pool", "savejeong"].join("-")];
  for (const b of bannedFragments) {
    if (src.toLowerCase().indexOf(b.toLowerCase()) >= 0) problems.push("banned token present in source: " + b);
  }

  if (problems.length) {
    console.log("[SELFTEST FAIL] " + problems.join(" | "));
    return EXIT.ERROR;
  }
  console.log(
    "[SELFTEST OK] targets=" + TARGETS.length + " (boxes " + TARGETS.reduce((a, t) => a + t.boxCount, 0) + ") · anchor-html/mobile-analyzer(plain·fixed·spao2·spec-table·og)/live-check/verifyBoxFix/title·og·image guards/selection-adjust/source checks passed (" + Buffer.byteLength(src, "utf8") + " bytes)"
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
  event("START", "fix_sc_linkbox mode=" + MODE + " targets=" + targets.map((t) => t.logNo).join(",") + " profile=" + PROFILE_DIR + " home=" + HOME_DIR + " human=" + humanModeLine());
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
          await shot(page, "fix_sc_linkbox_error_" + t.logNo);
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
  event("DONE", MODE + " finished fixed=" + fixed + " skip=" + skipped + " fail=" + failed + " exit=" + exitCode + " human(delays=" + humanStats.delays + " avg=" + (humanStats.delays ? Math.round(humanStats.delayMs / humanStats.delays) : 0) + "ms)");
  return exitCode;
}

// ------------------------------------------------------------------ 시작

function printHelp() {
  console.log(
    [
      "fix_sc_linkbox.mjs — myungli 쇼핑커넥트 4편: 링크 박스 안 평문 naver.me 주소 → 클릭 가능한 <a href> 링크",
      "",
      "  node tools\\fix_sc_linkbox.mjs --selftest",
      "  node tools\\fix_sc_linkbox.mjs --dry-run [--limit=N] [--logno=...]",
      "  node tools\\fix_sc_linkbox.mjs --live [--limit=N] [--logno=224526816478]",
      "",
      "  blog=" + BLOG_ID + " · profile=" + PROFILE_DIR + " · human=" + humanModeLine(),
      "  대상: " + TARGETS.map((t) => t.logNo + "(" + t.kind + " boxes=" + t.boxCount + ")").join(", "),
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
