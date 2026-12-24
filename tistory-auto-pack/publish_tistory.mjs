#!/usr/bin/env node
// C:\tistory-publisher\publish_tistory.mjs
// 티스토리(dodoapple0331.tistory.com) 전용 독립 Playwright 자동 발행기
//   - 브라우저 프로필: C:\tistory-profile  (launchPersistentContext, channel:'chrome', headless:false)
//   - 설치 폴더     : C:\tistory-publisher  (queue.json / state.json / posts\ / logs\)
//   - 세이브정(savejeong)·명리(myungli) 네이버 발행기(각자 프로필), 클립(ego-browser)과 100% 분리되어 있다.
//   - 카카오 로그인은 2단계 인증 때문에 자동화하지 않는다: 처음 한 번 눈에 보이는 Chrome 창에서 직접 로그인하면
//     세션 쿠키(TSSESSION 포함)를 C:\tistory-publisher\session-cookies.json 에 저장해 두고 다음 실행부터 재사용한다.
//     (티스토리 TSSESSION 은 세션 쿠키라서 브라우저를 닫으면 사라진다 — 그래서 쿠키를 파일로 저장/복원한다.)
//
// 사용법 (보통은 run_tistory.ps1 래퍼로 실행):
//   node publish_tistory.mjs --login        최초 1회: 티스토리(카카오) 로그인 창을 띄우고 로그인 완료를 기다림
//   node publish_tistory.mjs --check-login  로그인 상태만 확인. 풀렸으면 로그인 창을 열어 최대 180초 대기 후 계속
//   node publish_tistory.mjs --publish-now  예약 시각과 무관하게 다음 1편을 지금 바로 발행(오늘 한도/발행분은 건너뜀)
//   node publish_tistory.mjs --dry-run      발행 전 점검: 로그인/다음 글 확인 + 글쓰기 화면 DOM 덤프 (발행 안 함)
//   node publish_tistory.mjs --dry-run --rehearse   위 + 제목·본문(HTML) 입력까지 리허설 (발행 안 함 — 완료/발행 클릭 안 함)
//   node publish_tistory.mjs                (기본) 예약된 다음 글 1편만 발행. 조건 미충족이면 SKIP 로그 후 종료
//   node publish_tistory.mjs --post <id>    특정 글만 대상(발행/미리보기)
//   node publish_tistory.mjs --update-log=102        기존 글(102) 편집 화면을 열어 빠진 이미지를 자동 업로드·삽입 후 저장하고 라이브 HTML 이미지 개수를 검증
//   node publish_tistory.mjs --update-log=102 --dry-run  기존 글 편집 화면 점검만 (업로드/저장 안 함)
//   node publish_tistory.mjs --allow-no-images       이미지 없는 글도 예외적으로 발행 허용 (기본은 이미지 0개면 exit 4로 중단)
//   node publish_tistory.mjs --selftest     queue.json/posts/HTML 변환/금지어/이미지 파일 자체 검사
//   node publish_tistory.mjs --plan         지금 시각 기준 선택 결과만 출력 (브라우저 안 띄움)
//
// 이미지 자동 업로드 (필수): post.json 의 images 배열 {file, alt, position} 에 따라
//   본문(TinyMCE)의 앵커 위치에 커서를 두고 → 툴바 사진 버튼(또는 input[type=file])으로 업로드 →
//   새 kakaocdn/daumcdn/tistorycdn 이미지 URL 확인 → 앵커 위치에 배치·alt 설정 → 첫 이미지를 대표이미지로 지정(버튼이 있으면)
//
// 종료 코드:
//   0 = 정상(발행 성공 / SKIP / dry-run OK / selftest OK / login OK)
//   1 = 일반 오류
//   2 = 로그인이 필요하거나 세션이 만료됨 → --login 또는 눈에 보이는 창에서 로그인(180초 대기)
//   3 = 다른 블로그 계정이 로그인되어 있음 → 즉시 중단 (발행 안 함)
//   4 = 브라우저 실행 실패 / 프로필이 이미 열려 있음(PROFILE_BUSY)
//   5 = 발행 결과가 확인되지 않음(중복 방지용 잠금) → 수동 확인 필요
//   6 = CAPTCHA 감지 → 수동 확인 필요
//
// 사람형 입력 모드 (기본 ON): 제목·태그는 1자씩 insertText(한글 깨짐 없음) + 50~130ms 랜덤 지연,
//   본문은 HTML 모드에서 최상위 블록 단위로 순차 삽입 + 블록 사이 0.7~1.8s 대기 + 간헐적 미세 스크롤,
//   이미지 사이 1.5~3.0s, 발행 전 최종 검토 2.0~4.0s. HUMAN_TYPING=0 으로 끄면 기존 즉시 입력 경로.
//   HUMAN_TYPING_SCALE (기본 1) 은 대기 배율(테스트에서 0.01 등으로 축소).
//
// 테스트용 환경변수(운영에서는 쓰지 않음): TISTORY_HOME, TISTORY_PROFILE, TISTORY_HEADLESS, TISTORY_CHANNEL,
//   TISTORY_WRITE_URL, TISTORY_WRITE_FALLBACK_URL, TISTORY_PROBE_URL, TISTORY_LOGIN_URL, TISTORY_RSS_URL,
//   TISTORY_BLOG_HOST, TISTORY_FAKE_NOW, TISTORY_TIMEOUT_SCALE, TISTORY_LOGIN_TIMEOUT_SEC,
//   TISTORY_AUTO_LOGIN_WAIT_SEC, TISTORY_TEST_NO_SANDBOX, HUMAN_TYPING, HUMAN_TYPING_SCALE

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

// playwright-core 는 브라우저를 실제로 띄우는 순간에만 불러온다.
// (--selftest / --plan 은 설치 전에도 playwright-core 없이 동작)
let _chromium = null;
async function getChromium() {
  if (_chromium) return _chromium;
  const mod = await import("playwright-core");
  _chromium = mod.chromium;
  return _chromium;
}

// ------------------------------------------------------------------ 설정

const BLOG_HOST = process.env.TISTORY_BLOG_HOST || "dodoapple0331.tistory.com";
const BLOG_ID = "dodoapple0331";
const BLOG_NAME = "세픽기획";
const FORBIDDEN_WORDS = ["무조건", "100%"];
const MIN_CHARS_NO_SPACE = 2000; // 티스토리 검색형 원고 기준 (공백 제외 2,000자+)
const MAX_TITLE_LEN = 120;

// Windows Chrome 샌드박스: true 여야 Playwright 가 --no-sandbox 를 붙이지 않아 경고 배너가 뜨지 않는다.
// 운영 기본값은 항상 true. 로컬 모의 테스트에서만 TISTORY_TEST_NO_SANDBOX=1 사용.
const CHROMIUM_SANDBOX = process.env.TISTORY_TEST_NO_SANDBOX !== "1";

const HOME_DIR = process.env.TISTORY_HOME || "C:\\tistory-publisher";
const PROFILE_DIR = process.env.TISTORY_PROFILE || "C:\\tistory-profile";
const SESSION_FILE = path.join(HOME_DIR, "session-cookies.json");
const SESSION_DOMAIN_RE = new RegExp(process.env.TISTORY_SESSION_DOMAINS || "tistory\\.com|kakao\\.com|daum\\.net", "i");

const URLS = {
  write: process.env.TISTORY_WRITE_URL || "https://" + BLOG_HOST + "/manage/newpost",
  writeFallback: process.env.TISTORY_WRITE_FALLBACK_URL || "https://www.tistory.com/manage/newpost",
  probe: process.env.TISTORY_PROBE_URL || "https://" + BLOG_HOST + "/manage/",
  login: process.env.TISTORY_LOGIN_URL || "https://www.tistory.com/auth/login?redirectUrl=" + encodeURIComponent("https://" + BLOG_HOST + "/manage/newpost"),
  rss: process.env.TISTORY_RSS_URL || "https://" + BLOG_HOST + "/rss",
};

function editUrlFor(logNo) {
  const tpl = process.env.TISTORY_EDIT_URL_TEMPLATE || "";
  const id = encodeURIComponent(String(logNo));
  if (tpl) return tpl.replace("{logNo}", id);
  return "https://" + BLOG_HOST + "/manage/newpost/" + id;
}
function editUrlFallbackFor(logNo) {
  const tpl = process.env.TISTORY_EDIT_URL_FALLBACK_TEMPLATE || "";
  const id = encodeURIComponent(String(logNo));
  if (tpl) return tpl.replace("{logNo}", id);
  return "https://www.tistory.com/manage/newpost/" + id;
}
function livePostUrlFor(logNo) {
  const tpl = process.env.TISTORY_POST_URL_TEMPLATE || "";
  const id = encodeURIComponent(String(logNo));
  if (tpl) return tpl.replace("{logNo}", id);
  return "https://" + BLOG_HOST + "/" + id;
}

const RAW_SCALE = Number(process.env.TISTORY_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(60, Math.round(ms * SCALE));
}
const LOGIN_TIMEOUT_MS = T(Math.max(30, Number(process.env.TISTORY_LOGIN_TIMEOUT_SEC || 600)) * 1000);
// 발행 중/--check-login 중 로그인이 풀렸을 때: 눈에 보이는 Chrome 창을 열어 두고 원영님이 직접 로그인할 때까지 기다리는 시간(기본 180초)
const RAW_AUTO_LOGIN_WAIT_SEC = Number(process.env.TISTORY_AUTO_LOGIN_WAIT_SEC || 180);
const AUTO_LOGIN_WAIT_SEC = Number.isFinite(RAW_AUTO_LOGIN_WAIT_SEC) && RAW_AUTO_LOGIN_WAIT_SEC > 0 ? Math.round(RAW_AUTO_LOGIN_WAIT_SEC) : 180;
const AUTO_LOGIN_WAIT_MS = T(Math.max(5, AUTO_LOGIN_WAIT_SEC) * 1000);

const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  WRONG_ACCOUNT: 3,
  BROWSER: 4,
  UNCONFIRMED: 5,
  CAPTCHA: 6,
  IMAGES: 4, // 이미지 필수 가드 위반 (--allow-no-images 없이 images 가 비어 있음)
};

// 티스토리 에디터(2026) 셀렉터 — 후보 순서대로 시도.
//  - 제목: #post-title-inp
//  - 모드 메뉴: #editor-mode-layer-btn-open → 기본모드(#editor-mode-kakao-tistory|#editor-mode-kakao) /
//    마크다운(#editor-mode-markdown-tistory) / HTML(#editor-mode-html-tistory|#editor-mode-html)
//  - 기본모드 본문: iframe#editor-tistory_ifr > body#tinymce (TinyMCE)
//  - HTML 모드 본문: .CodeMirror.cm-s-tistory-html (CodeMirror 5), 구버전 textarea.html-editor
//  - 카테고리: #category-btn → #category-list 항목
//  - 태그: #tagText (10개에서 입력칸이 닫힘), 칩: .editor_tag .txt_tag
//  - 완료: #publish-layer-btn → 발행 설정 창 (#open20 공개 / #open0 비공개) → #publish-btn
const S = {
  title: ["#post-title-inp", "textarea#post-title-inp", "input#post-title-inp"],
  modeButton: ["#editor-mode-layer-btn-open", "button#editor-mode-layer-btn-open", "#editor-mode-layer button"],
  modeHtml: ["#editor-mode-html-tistory", "#editor-mode-html"],
  modeBasic: ["#editor-mode-kakao-tistory", "#editor-mode-kakao"],
  modeMarkdown: ["#editor-mode-markdown-tistory", "#editor-mode-markdown"],
  htmlCodeMirror: [".CodeMirror.cm-s-tistory-html"],
  htmlTextarea: ["textarea.html-editor", "textarea.html_editor", "#html-editor", ".html-editor textarea"],
  tinyIframe: ["#editor-tistory_ifr", "iframe[id*='tistory_ifr']", "iframe[id*='tinymce']"],
  categoryButton: ["#category-btn", "button#category-btn", "button.btn_category", ".btn_category"],
  categoryItems: ["#category-list li button", "#category-list li a", "#category-list button", "#category-list a", "#category-list li", "ul.list_category li button", "ul.list_category li a", "#category-list option"],
  categorySelect: ["select#category-list", "select#category", "select[name='category']"],
  tagInput: ["#tagText", "input[name='tagText']", "input[placeholder*='태그']"],
  tagChips: [".editor_tag .txt_tag", "#tagList .txt_tag", ".tag_list .txt_tag", ".editor_tag li .txt_tag"],
  publishLayerBtn: ["#publish-layer-btn", "button#publish-layer-btn"],
  publishBtn: ["#publish-btn", "button#publish-btn"],
  openPublic: ["label[for='open20']", "#open20"],
  openPrivate: ["label[for='open0']", "#open0"],
  closeButtons: ["button:has-text('취소')", "button:has-text('닫기')", "a:has-text('취소')"],
  // 이미지 업로드 (티스토리 기본모드 TinyMCE 툴바의 '사진' 버튼 / 숨은 file input / 대표이미지 버튼)
  imageButtons: [
    'button[aria-label="사진"]',
    'button[title="사진"]',
    '.mce-btn[aria-label*="사진"]',
    '[role="button"][aria-label*="사진"]',
    'button[aria-label*="이미지"]',
    '[title*="이미지"]',
    '.mce-i-image',
    'button.mce-image',
    '[data-name="image"]',
    'button[data-mce-name="image"]',
    '.tox-tbtn[aria-label*="사진"]',
    '.tox-tbtn[aria-label*="이미지"]',
    '.mce-btn[title*="사진"]',
    'button:has-text("사진")',
  ],
  imageMenuItems: [
    '[role="menuitem"]:has-text("사진")',
    'button:has-text("내 PC")',
    'button:has-text("사진 첨부")',
    'a:has-text("사진 첨부")',
    'li:has-text("사진 첨부")',
    'button:has-text("파일 첨부")',
  ],
  fileInputs: ['input[type="file"][accept*="image"]', 'input[type="file"][accept*=".jpg"]', 'input[type="file"]'],
  repButtons: [
    "#btn-representative",
    'button:has-text("대표이미지")',
    'button:has-text("대표 이미지")',
    '[role="button"]:has-text("대표이미지")',
    'button:has-text("대표")',
    '[class*="representative"] button',
  ],
  updateSaveButtons: ['button:has-text("수정")', 'button:has-text("발행")', 'button:has-text("저장")'],
};

// ------------------------------------------------------------------ 로그 / 유틸

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function kstParts(ms) {
  const d = new Date(ms + 9 * 3600 * 1000);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    hh: d.getUTCHours(),
    mm: d.getUTCMinutes(),
    ss: d.getUTCSeconds(),
  };
}

function stampKst(ms) {
  const p = kstParts(ms == null ? Date.now() : ms);
  return p.y + "-" + pad2(p.m) + "-" + pad2(p.d) + " " + pad2(p.hh) + ":" + pad2(p.mm) + ":" + pad2(p.ss);
}

function fileStamp(ms) {
  const p = kstParts(ms == null ? Date.now() : ms);
  return "" + p.y + pad2(p.m) + pad2(p.d) + "-" + pad2(p.hh) + pad2(p.mm) + pad2(p.ss);
}

function isoKst(ms) {
  const t = ms == null ? Date.now() : ms;
  return new Date(t + 9 * 3600 * 1000).toISOString().replace("Z", "+09:00");
}

function kstDayIndex(ms) {
  return Math.floor((ms + 9 * 3600 * 1000) / 86400000);
}

function fmtKstDate(ms) {
  const p = kstParts(ms);
  return p.y + "-" + pad2(p.m) + "-" + pad2(p.d);
}

function fmtKstDateTime(ms) {
  const p = kstParts(ms);
  return fmtKstDate(ms) + " " + pad2(p.hh) + ":" + pad2(p.mm);
}

function ensureLogsDir() {
  try {
    fs.mkdirSync(path.join(HOME_DIR, "logs"), { recursive: true });
  } catch (e) {}
}

function event(code, message) {
  const line = "[" + stampKst() + "] [" + code + "] " + String(message == null ? "" : message);
  try {
    try { console.error("[tistory] " + line); } catch (e) {}
  } catch (e) {}
  try {
    ensureLogsDir();
    fs.appendFileSync(path.join(HOME_DIR, "logs", "tistory_events.log"), line + "\n", "utf8");
  } catch (e) {}
}

// ------------------------------------------------------------------ 사람형 입력 모드 (Human-like typing & pacing)
// 사람이 직접 쓴 것처럼 1자/블록 단위로 나눠 넣고 사이마다 랜덤한 호흡을 둔다.
//   - 기본값 ON. HUMAN_TYPING=0 이면 예전 fast 경로 그대로(테스트/응급용).
//   - HUMAN_TYPING_SCALE (기본 1): 대기 시간 일괄 배율. 1 = 실제 사람 속도, 0.01 = 테스트용.
//   - 한글은 keyboard.type 대신 insertText(1자) — Playwright IME 조합 깨짐 없이 값이 그대로 들어간다.
//   - 새 외부 모듈 없이 이 파일 안에 내장 (PC 설치 폴더에 파일 교체만으로 동작).
const HUMAN_ON = process.env.HUMAN_TYPING !== "0";
const RAW_HUMAN_SCALE = Number(process.env.HUMAN_TYPING_SCALE || 1);
const HUMAN_SCALE = Number.isFinite(RAW_HUMAN_SCALE) && RAW_HUMAN_SCALE >= 0 ? RAW_HUMAN_SCALE : 1;
const HUMAN_CFG = {
  char: [50, 130], // 한 글자 기본 간격
  space: [80, 180], // 띄어쓰기 뒤 미세 멈춤
  think: [200, 350], // ~10% 확률로 생각하듯 멈춤
  thinkPct: 10,
  dwell: [1200, 2500], // HTML 삽입 전후 체류 대기
  block: [700, 1800], // 최상위 블록 사이 대기
  image: [1500, 3000], // 이미지 업로드 사이 대기
  review: [2000, 4000], // 발행 전 최종 검토 대기
};
const humanStats = {
  chars: 0, spaces: 0, thinks: 0, keys: 0, keysMin: null, keysMax: 0,
  delays: 0, delayMs: 0, delayMin: null, delayMax: 0,
  blocks: 0, chunks: 0, images: 0, fallbacks: 0,
};

// 랜덤 균등값을 살짝 삼각분포(중앙 근처가 조금 더 자주)로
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
function humanJitter() {
  return 0.8 + Math.random() * 0.4; // 0.8 ~ 1.2
}
async function humanSleep(minMs, maxMs) {
  if (!HUMAN_ON) return 0;
  const raw = humanDelay(minMs, maxMs);
  const ms = Math.max(0, Math.round(raw * HUMAN_SCALE));
  if (ms > 0) await sleep(ms);
  return raw;
}
function humanModeLine() {
  return (
    "enabled=" + HUMAN_ON + " scale=" + HUMAN_SCALE +
    " char=" + HUMAN_CFG.char[0] + "~" + HUMAN_CFG.char[1] + "ms space=" + HUMAN_CFG.space[0] + "~" + HUMAN_CFG.space[1] + "ms think=" + HUMAN_CFG.thinkPct + "%@" + HUMAN_CFG.think[0] + "~" + HUMAN_CFG.think[1] + "ms" +
    " block=" + HUMAN_CFG.block[0] + "~" + HUMAN_CFG.block[1] + "ms dwell=" + HUMAN_CFG.dwell[0] + "~" + HUMAN_CFG.dwell[1] + "ms image=" + HUMAN_CFG.image[0] + "~" + HUMAN_CFG.image[1] + "ms review=" + HUMAN_CFG.review[0] + "~" + HUMAN_CFG.review[1] + "ms"
  );
}
function logHumanMode() {
  event("HUMAN", humanModeLine());
}
function humanStatsLine(label) {
  const r = (n) => (n == null ? "-" : Math.round(n));
  return (
    label + " chars=" + humanStats.chars + " spaces=" + humanStats.spaces + " thinks=" + humanStats.thinks +
    " keys=" + humanStats.keys + " keysMin=" + r(humanStats.keysMin) + " keysMax=" + r(humanStats.keysMax) +
    " blocks=" + humanStats.blocks + " chunks=" + humanStats.chunks + " images=" + humanStats.images +
    " delays=" + humanStats.delays + " delayMin=" + r(humanStats.delayMin) + " delayMax=" + r(humanStats.delayMax) + " fallbacks=" + humanStats.fallbacks
  );
}

// 사람처럼 1자씩 입력: 한글 IME 깨짐 없는 insertText(ch) + 문자별 랜덤 지연
//  - 기본 50~130ms, 띄어쓰기 뒤 80~180ms, ~10% 확률로 200~350ms '생각 멈춤'
async function humanTypeText(page, text) {
  const s = String(text == null ? "" : text);
  let typed = 0;
  for (const ch of s) {
    if (HUMAN_ON && /[\r\n]/.test(ch)) {
      await page.keyboard.press("Enter").catch(() => {});
      await humanSleep(HUMAN_CFG.space[0], HUMAN_CFG.space[1]);
      continue;
    }
    await page.keyboard.insertText(ch);
    typed += 1;
    if (!HUMAN_ON) continue;
    let raw;
    if (/\s/.test(ch)) {
      humanStats.spaces += 1;
      raw = humanDelay(HUMAN_CFG.space[0], HUMAN_CFG.space[1]);
    } else if (Math.random() * 100 < HUMAN_CFG.thinkPct) {
      humanStats.thinks += 1;
      raw = humanDelay(HUMAN_CFG.think[0], HUMAN_CFG.think[1]);
    } else {
      raw = humanDelay(HUMAN_CFG.char[0], HUMAN_CFG.char[1]);
    }
    humanStats.chars += 1;
    humanStats.keys += 1;
    humanStats.keysMin = humanStats.keysMin == null ? raw : Math.min(humanStats.keysMin, raw);
    humanStats.keysMax = Math.max(humanStats.keysMax, raw);
    const ms = Math.max(0, Math.round(raw * HUMAN_SCALE));
    if (ms > 0) await sleep(ms);
  }
  return typed;
}

// 사람이 화면을 살짝 훑어 내리는 듯한 미세 스크롤
async function humanMicroScroll(page) {
  if (!HUMAN_ON) return;
  try {
    const vp = page.viewportSize ? page.viewportSize() : null;
    if (vp) await page.mouse.move(Math.round(vp.width * 0.5), Math.round(vp.height * 0.55));
    const dy = Math.round(humanDelay(120, 420));
    await page.mouse.wheel(0, dy);
  } catch (e) {}
}

async function writeJsonAtomic(file, obj) {
  const text = JSON.stringify(obj, null, 2) + "\n";
  const tmp = file + ".tmp-" + process.pid;
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(tmp, text, "utf8");
    try {
      await fsp.rename(tmp, file);
    } catch (e) {
      await fsp.writeFile(file, text, "utf8");
      await fsp.rm(tmp, { force: true }).catch(() => {});
    }
  } catch (e) {
    try {
      await fsp.writeFile(file, text, "utf8");
      await fsp.rm(tmp, { force: true }).catch(() => {});
    } catch (e2) {}
  }
}

async function writeLastRun(obj) {
  const data = Object.assign(
    { at: isoKst(Date.now()), mode: null, outcome: null, postId: null, url: null, message: "" },
    obj
  );
  await writeJsonAtomic(path.join(HOME_DIR, "logs", "last-run.json"), data);
}

class StageError extends Error {
  constructor(stage, message, exitCode) {
    super(message);
    this.stage = stage;
    this.exitCode = exitCode == null ? EXIT.ERROR : exitCode;
  }
}

function shortErr(e) {
  const s = String(e && e.message ? e.message : e);
  return s.split("\n")[0].slice(0, 260);
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// HTML → 화면에 보이는 글자 (태그 제거 + 엔티티 복원)
function decodeEntities(s) {
  return String(s == null ? "" : s)
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
}

function htmlToPlain(html) {
  let s = String(html || "");
  s = s.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|h[1-6]|tr|li|blockquote|div|table|thead|tbody)>/gi, "\n");
  s = s.replace(/<\/t[dh]>/gi, " ");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  return s.replace(/[ \t\f\v]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

function analyzeHtml(html) {
  const h = String(html || "");
  const plain = htmlToPlain(h);
  const charsNoSpace = plain.replace(/\s/g, "").length;
  const count = (re) => (h.match(re) || []).length;
  return {
    charsNoSpace: charsNoSpace,
    tables: count(/<table[\s>]/gi),
    tableRows: count(/<tr[\s>]/gi),
    h2: count(/<h2[\s>]/gi),
    h3: count(/<h3[\s>]/gi),
    ol: count(/<ol[\s>]/gi),
    ul: count(/<ul[\s>]/gi),
    li: count(/<li[\s>]/gi),
    faq: count(/<h[23][^>]*>\s*Q\d+[.)]/gi),
    hasSource: plain.indexOf("이 글의 기준과 출처") >= 0,
    rawMdTable: /^\s*\|.*\|\s*$/m.test(h),
    rawMdHeading: /^#{1,6}\s/m.test(h),
    rawMdBold: /\*\*[^*]+\*\*/.test(plain),
    captionCount: count(/<caption[\s>]/gi),
    thCount: count(/<th[\s>]/gi),
    forbidden: FORBIDDEN_WORDS.filter((w) => plain.indexOf(w) >= 0 || h.indexOf(w) >= 0),
    plainSample: plain.slice(0, 120),
  };
}

// ------------------------------------------------------------------ 인자 / queue / state

function parseArgs(argv) {
  const a = { login: false, checkLogin: false, publishNow: false, dryRun: false, rehearse: false, selftest: false, plan: false, post: "", help: false, updateLog: "", allowNoImages: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--login") a.login = true;
    else if (x === "--allow-no-images" || x === "--allownoimages") a.allowNoImages = true;
    else if (x === "--update-log") {
      a.updateLog = argv[i + 1] || "";
      i += 1;
    } else if (x.startsWith("--update-log=")) a.updateLog = x.slice("--update-log=".length);
    else if (x === "--check-login" || x === "--checklogin") a.checkLogin = true;
    else if (x === "--publish-now" || x === "--publishnow") a.publishNow = true;
    else if (x === "--dry-run" || x === "--dryrun") a.dryRun = true;
    else if (x === "--rehearse") a.rehearse = true;
    else if (x === "--selftest") a.selftest = true;
    else if (x === "--plan") a.plan = true;
    else if (x === "--post") {
      a.post = argv[i + 1] || "";
      i += 1;
    } else if (x.startsWith("--post=")) a.post = x.slice(7);
    else if (x === "--help" || x === "-h") a.help = true;
  }
  return a;
}

const USAGE = [
  "티스토리 자동 발행기 사용법",
  "  node publish_tistory.mjs --login              티스토리(카카오) 로그인(1회, Chrome 창에서 직접 로그인)",
  "  node publish_tistory.mjs --check-login        로그인 상태 확인(풀렸으면 로그인 창 열어 최대 " + AUTO_LOGIN_WAIT_SEC + "초 대기)",
  "  node publish_tistory.mjs --publish-now        예약 시각과 무관하게 다음 1편을 지금 바로 발행(오늘 한도/발행분은 건너뜀)",
  "  node publish_tistory.mjs --dry-run            발행 전 점검(글쓰기 화면 열어 DOM 덤프, 발행 안 함)",
  "  node publish_tistory.mjs --dry-run --rehearse 제목·본문 입력 리허설까지(완료/발행 클릭 안 함)",
  "  node publish_tistory.mjs                      예약 큐에서 지금 발행할 1편 발행",
  "  node publish_tistory.mjs --dry-run --post <id> 특정 글 미리 점검",
  "  node publish_tistory.mjs --update-log=<번호>   기존 글 편집 화면에 빠진 이미지를 업로드·삽입한 뒤 저장하고 라이브 이미지 개수 검증",
  "  node publish_tistory.mjs --update-log=<번호> --dry-run  기존 글 편집 화면 점검만 (업로드/저장 안 함)",
  "  node publish_tistory.mjs --allow-no-images     이미지 0개 글도 예외 허용 (기본은 exit 4로 중단)",
  "  node publish_tistory.mjs --selftest           큐/HTML/금지어/이미지 파일 검사",
  "  node publish_tistory.mjs --plan               선택 결과만 출력(브라우저 실행 안 함)",
].join("\n");

async function loadQueue() {
  const file = path.join(HOME_DIR, "queue.json");
  let raw;
  try {
    raw = await fsp.readFile(file, "utf8");
  } catch (e) {
    throw new StageError("queue", "queue.json 을 찾지 못했습니다: " + file, EXIT.ERROR);
  }
  let q;
  try {
    q = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new StageError("queue", "queue.json JSON 형식 오류: " + shortErr(e), EXIT.ERROR);
  }
  if (!q || typeof q !== "object" || !Array.isArray(q.posts)) {
    throw new StageError("queue", "queue.json 형식 오류(posts 배열 없음): " + file, EXIT.ERROR);
  }
  return q;
}

async function loadState() {
  const file = path.join(HOME_DIR, "state.json");
  let raw = null;
  try {
    raw = await fsp.readFile(file, "utf8");
  } catch (e) {}
  if (raw == null) {
    const init = { blogHost: BLOG_HOST, lastPublishedAt: null, published: [] };
    await writeJsonAtomic(file, init);
    return init;
  }
  let st;
  try {
    st = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new StageError("state", "state.json 을 읽지 못했습니다(JSON 오류): " + file + " — " + shortErr(e), EXIT.ERROR);
  }
  if (!st || typeof st !== "object") throw new StageError("state", "state.json 형식이 잘못되었습니다: " + file, EXIT.ERROR);
  if (!Array.isArray(st.published)) st.published = [];
  if (!st.blogHost) st.blogHost = BLOG_HOST;
  return st;
}

async function saveState(state) {
  state.updatedAt = isoKst(Date.now());
  await writeJsonAtomic(path.join(HOME_DIR, "state.json"), state);
}

function hardGapHoursFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.minGapHardMinHours != null ? queue.defaults.minGapHardMinHours : 4;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 4;
  return Math.max(1, Math.min(24 * 30, Math.round(n * 10) / 10));
}

function gapHoursFor(post, queue) {
  const hard = hardGapHoursFor(queue);
  const raw = post && post.minGapHours != null ? post.minGapHours : (queue && queue.defaults && queue.defaults.minGapHours != null ? queue.defaults.minGapHours : 4.5);
  const n = Number(raw);
  if (!Number.isFinite(n)) return Math.max(hard, 4.5);
  return Math.max(hard, Math.min(24 * 30, Math.round(n * 10) / 10));
}

function dailyLimitFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.dailyLimit != null ? queue.defaults.dailyLimit : 2;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 2;
  return Math.max(1, Math.min(10, Math.round(n)));
}

function maxTagsFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.maxTags != null ? queue.defaults.maxTags : 10;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 10;
  return Math.max(1, Math.min(10, Math.round(n)));
}

function minCharsFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.minCharsNoSpace != null ? queue.defaults.minCharsNoSpace : MIN_CHARS_NO_SPACE;
  const n = Number(raw);
  if (!Number.isFinite(n)) return MIN_CHARS_NO_SPACE;
  return Math.max(300, Math.round(n));
}

function publishedCountOnDay(state, nowMs) {
  const day = kstDayIndex(nowMs);
  let n = 0;
  for (const p of state.published || []) {
    const t = Date.parse(p.publishedAt);
    if (Number.isFinite(t) && kstDayIndex(t) === day) n += 1;
  }
  return n;
}

function validateAllQueueEntries(queue) {
  const seen = new Set();
  for (const p of queue.posts) {
    if (!p || typeof p !== "object") throw new StageError("queue", "queue.posts 항목이 잘못되었습니다.", EXIT.ERROR);
    if (!p.id) throw new StageError("queue", "queue.posts 항목에 id 가 없습니다.", EXIT.ERROR);
    if (seen.has(p.id)) throw new StageError("queue", "queue.posts 에 중복 id: " + p.id, EXIT.ERROR);
    seen.add(p.id);
    if (!p.title || !String(p.title).trim()) throw new StageError("queue", "제목이 비어 있습니다: " + p.id, EXIT.ERROR);
    if (!Number.isFinite(Date.parse(p.publishAfter))) throw new StageError("queue", "publishAfter 날짜가 잘못되었습니다: " + p.id + " → " + String(p.publishAfter), EXIT.ERROR);
  }
}

// 선택 로직: 지금 시각 기준으로 "다음 1편"과 발행 가능 여부를 계산한다.
function selectNext(queue, state, nowMs, opts) {
  const o = opts || {};
  const publishedIds = new Set((state.published || []).map((p) => p.id));
  const posts = Array.isArray(queue.posts) ? queue.posts.slice() : [];
  let candidates = posts.filter((p) => !publishedIds.has(p.id));
  if (o.onlyId) {
    const one = candidates.find((p) => p.id === o.onlyId);
    if (!one) {
      return {
        action: "skip",
        reason: publishedIds.has(o.onlyId) ? "ALREADY_PUBLISHED" : "POST_NOT_FOUND",
        message: publishedIds.has(o.onlyId) ? "ALREADY_PUBLISHED: 이미 발행된 글입니다: " + o.onlyId : "POST_NOT_FOUND: 큐에 없는 글 id 입니다: " + o.onlyId,
      };
    }
    candidates = [one];
  }
  if (!candidates.length) {
    return { action: "skip", reason: "ALL_PUBLISHED", message: "ALL_PUBLISHED: 발행할 글이 남아 있지 않습니다. (모든 큐 글 발행 완료)" };
  }
  const orderIdx = new Map(posts.map((p, i) => [p.id, i]));
  candidates.sort((a, b) => Date.parse(a.publishAfter) - Date.parse(b.publishAfter) || orderIdx.get(a.id) - orderIdx.get(b.id));
  const cand = candidates[0];
  const candMs = Date.parse(cand.publishAfter);

  let lastPubMs = null;
  if (state.lastPublishedAt) lastPubMs = Date.parse(state.lastPublishedAt);
  if (!lastPubMs) {
    for (const p of state.published || []) {
      const t = Date.parse(p.publishedAt);
      if (Number.isFinite(t) && (!lastPubMs || t > lastPubMs)) lastPubMs = t;
    }
  }
  const minGap = gapHoursFor(cand, queue);
  const hardGap = hardGapHoursFor(queue);
  const requiredMs = Math.max(minGap, hardGap) * 3600 * 1000;
  const ignoreSchedule = !!o.ignoreSchedule; // --publish-now: publishAfter/min gap 는 건너뛰고 지금 바로 발행
  let gapOk = true;
  let nextGapMs = 0;
  if (lastPubMs && !ignoreSchedule) {
    const elapsed = nowMs - lastPubMs;
    // 하드 갭 가드: "마지막 발행 시각 이후 minGapHours(하한 minGapHardMinHours=4h) 경과"만 본다.
    gapOk = elapsed >= requiredMs;
    nextGapMs = lastPubMs + requiredMs;
  }
  // 하루 dailyLimit(기본 2편): 오늘(KST) 이미 dailyLimit 편을 발행했으면 --publish-now 에서도 건너뛴다(중복 방지 가드).
  const dayCount = publishedCountOnDay(state, nowMs);
  const dailyLimit = dailyLimitFor(queue);
  const dailyOk = dayCount < dailyLimit;
  const afterOk = ignoreSchedule ? true : nowMs >= candMs;
  const result = {
    post: cand,
    eligible: afterOk && gapOk && dailyOk,
    minGapHours: minGap,
    hardGapHours: hardGap,
    dailyLimit: dailyLimit,
    publishedToday: dayCount,
    lastPublishedAt: lastPubMs ? isoKst(lastPubMs) : null,
  };
  if (afterOk && gapOk && dailyOk) {
    result.action = "publish";
    return result;
  }
  result.action = "skip";
  if (!afterOk) {
    result.reason = "WAIT_PUBLISH_AFTER";
    result.nextEligibleAt = isoKst(candMs);
    result.nextEligibleDate = fmtKstDate(candMs);
    result.message = "SKIP: WAIT_PUBLISH_AFTER — next eligible " + result.nextEligibleDate + " (publishAfter " + fmtKstDateTime(candMs) + ", post=" + cand.id + ")";
    return result;
  }
  if (!dailyOk) {
    result.reason = "DAILY_LIMIT";
    result.nextEligibleAt = null;
    result.nextEligibleDate = fmtKstDate(nowMs + 24 * 3600 * 1000);
    result.message = "SKIP: DAILY_LIMIT — 오늘 이미 " + dayCount + "편 발행 완료 (하루 " + dailyLimit + "편 제한, post=" + cand.id + ")";
    return result;
  }
  const nextMs = Math.max(candMs, gapOk ? 0 : nextGapMs);
  result.reason = "WAIT_MIN_GAP";
  result.nextEligibleAt = isoKst(nextMs);
  result.nextEligibleDate = fmtKstDate(nextMs);
  result.message =
    "SKIP: WAIT_MIN_GAP — next eligible " +
    result.nextEligibleDate +
    " (min gap " + minGap + "h since " + fmtKstDateTime(lastPubMs) + ", post=" + cand.id + ")";
  return result;
}

function postDir(entry) {
  const rel = String(entry.dir || "").replace(/[\\/]+/g, path.sep).replace(/^[\\/]+/, "");
  const abs = path.resolve(HOME_DIR, rel);
  const homeAbs = path.resolve(HOME_DIR);
  if (abs !== homeAbs && !abs.startsWith(homeAbs + path.sep)) {
    throw new StageError("assets", "posts 경로가 설치 폴더 밖을 가리킵니다: " + String(entry.dir), EXIT.ERROR);
  }
  return abs;
}

// ------------------------------------------------------------------ 이미지 스펙 (필수)

const ALLOW_NO_IMAGES_ENV = process.env.TISTORY_ALLOW_NO_IMAGES === "1";
let ALLOW_NO_IMAGES = ALLOW_NO_IMAGES_ENV;

function parseImagePosition(pos) {
  const p = String(pos || "").trim();
  if (p === "start" || p === "end") return { kind: p };
  let m = p.match(/^(before|after)-(h2|h3):(.+)$/);
  if (m && m[3].trim()) return { kind: m[1] + "-" + m[2], text: m[3].trim() };
  m = p.match(/^(before|after)-p:(.+)$/);
  if (m && m[2].trim()) return { kind: m[1] + "-p", text: m[2].trim() };
  m = p.match(/^after-table:(\d+)$/);
  if (m && Number(m[1]) >= 1) return { kind: "after-table", n: Number(m[1]) };
  return null;
}

function validateImageFile(dir, spec) {
  const abs = path.resolve(dir, spec.file);
  const dirAbs = path.resolve(dir);
  if (abs !== dirAbs && !abs.startsWith(dirAbs + path.sep)) {
    throw new StageError("images", "images.file 이 포스트 폴더 밖을 가리킵니다: " + spec.file, EXIT.ERROR);
  }
  let st = null;
  try {
    st = fs.statSync(abs);
  } catch (e) {}
  if (!st || !st.isFile()) throw new StageError("images", "이미지 파일이 없습니다: " + spec.file + " (" + abs + ")", EXIT.ERROR);
  if (st.size < 1000) throw new StageError("images", "이미지 파일이 너무 작습니다(" + st.size + " bytes): " + spec.file, EXIT.ERROR);
  let head = null;
  try {
    const fd = fs.openSync(abs, "r");
    head = Buffer.alloc(12);
    fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
  } catch (e) {}
  if (!head) throw new StageError("images", "이미지 파일을 읽지 못했습니다: " + spec.file, EXIT.ERROR);
  const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isJpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isWebp = head.slice(0, 4).toString("ascii") === "RIFF" && head.slice(8, 12).toString("ascii") === "WEBP";
  const isGif = head.slice(0, 3).toString("ascii") === "GIF";
  if (!isPng && !isJpg && !isWebp && !isGif) throw new StageError("images", "이미지 파일 형식이 PNG/JPG/WEBP/GIF 가 아닙니다: " + spec.file, EXIT.ERROR);
  return { abs, size: st.size, format: isPng ? "png" : isJpg ? "jpg" : isWebp ? "webp" : "gif" };
}

function normalizeImageSpecs(doc, entry) {
  let raw = [];
  if (doc && Array.isArray(doc.images)) raw = doc.images;
  else if (entry && Array.isArray(entry.images) && entry.images.length && typeof entry.images[0] === "object") raw = entry.images;
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const it = raw[i];
    if (!it || typeof it !== "object") throw new StageError("images", "images[" + i + "] 형식 오류(객체여야 함)", EXIT.ERROR);
    const file = String(it.file || "").trim();
    if (!file || /[\\/]|\.\./.test(file)) throw new StageError("images", "images[" + i + "].file 이 잘못되었습니다: " + JSON.stringify(it.file), EXIT.ERROR);
    const alt = String(it.alt || "").trim();
    if (alt.length < 8) throw new StageError("images", "images[" + i + "].alt(대체 텍스트)가 비었거나 너무 짧습니다: " + JSON.stringify(alt), EXIT.ERROR);
    const position = String(it.position || "").trim();
    const parsed = parseImagePosition(position);
    if (!parsed) throw new StageError("images", "images[" + i + "].position 형식 오류: " + JSON.stringify(position) + " (예: start / end / after-table:1 / before-h2:소제목 / after-p:문장)", EXIT.ERROR);
    out.push({ index: i, file, alt, position, parsed, role: String(it.role || ""), width: Number(it.width) || null, height: Number(it.height) || null });
  }
  return out;
}

async function loadPost(entry, queue) {
  const dir = postDir(entry);
  const docPath = path.join(dir, entry.postFile || "post.json");
  let doc;
  try {
    doc = JSON.parse((await fsp.readFile(docPath, "utf8")).replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new StageError("assets", "post.json 을 읽지 못했습니다: " + docPath + " — " + shortErr(e), EXIT.ERROR);
  }
  const html = String(doc.html || "").trim();
  if (!html || html.length < 200) throw new StageError("assets", "post.json 에 html 본문이 없습니다: " + docPath, EXIT.ERROR);
  const title = String(entry.title || doc.title || "").trim();
  if (!title) throw new StageError("assets", "제목이 비어 있습니다: " + entry.id, EXIT.ERROR);
  if (title.length > MAX_TITLE_LEN) throw new StageError("assets", "제목이 너무 깁니다(" + title.length + "자 > " + MAX_TITLE_LEN + "): " + entry.id, EXIT.ERROR);
  const tags = (Array.isArray(entry.tags) ? entry.tags : Array.isArray(doc.tags) ? doc.tags : []).map((t) => String(t).trim()).filter(Boolean);
  const category = String(entry.category || doc.category || "").trim();
  const stats = analyzeHtml(html);

  // 품질/안전 가드
  if (stats.rawMdTable) throw new StageError("compliance", "FORBIDDEN: 본문에 마크다운 표(| --- |)가 그대로 있습니다 — HTML <table> 로 변환된 원고여야 합니다 (" + entry.id + ")", EXIT.ERROR);
  if (stats.rawMdHeading) throw new StageError("compliance", "FORBIDDEN: 본문에 마크다운 제목(#)이 그대로 있습니다 (" + entry.id + ")", EXIT.ERROR);
  if (stats.captionCount > 0) throw new StageError("compliance", "FORBIDDEN: <caption> 은 티스토리 붙여넣기에서 제거되므로 쓰지 않습니다 (" + entry.id + ")", EXIT.ERROR);
  if (stats.thCount > 0) throw new StageError("compliance", "FORBIDDEN: <th> 대신 <td><strong> 으로 통일합니다 (" + entry.id + ")", EXIT.ERROR);
  if (stats.forbidden.length) throw new StageError("compliance", "FORBIDDEN: 금지어 포함 (" + stats.forbidden.join(", ") + ") — 발행하지 않습니다 (" + entry.id + ")", EXIT.ERROR);
  if (stats.tables < 1) throw new StageError("compliance", "표(<table>)가 없습니다 (" + entry.id + ")", EXIT.ERROR);
  if (stats.faq < 1) throw new StageError("compliance", "FAQ(Q1…)가 없습니다 (" + entry.id + ")", EXIT.ERROR);
  if (!stats.hasSource) throw new StageError("compliance", "'이 글의 기준과 출처' 섹션이 없습니다 (" + entry.id + ")", EXIT.ERROR);
  const minChars = minCharsFor(queue);
  if (stats.charsNoSpace < minChars) throw new StageError("compliance", "본문 글자 수 부족(공백 제외 " + stats.charsNoSpace + " < " + minChars + "): " + entry.id, EXIT.ERROR);
  const exp = (doc.expected && typeof doc.expected === "object" ? doc.expected : entry.expected) || {};
  if (exp.charsNoSpace != null && Math.abs(stats.charsNoSpace - Number(exp.charsNoSpace)) > Math.max(10, Math.round(Number(exp.charsNoSpace) * 0.05))) {
    throw new StageError("compliance", "expected.charsNoSpace 불일치: expected=" + exp.charsNoSpace + " actual=" + stats.charsNoSpace + " (" + entry.id + ")", EXIT.ERROR);
  }
  if (exp.tables != null && stats.tables !== Number(exp.tables)) throw new StageError("compliance", "expected.tables 불일치: expected=" + exp.tables + " actual=" + stats.tables + " (" + entry.id + ")", EXIT.ERROR);

  // 이미지 필수 가드: images 배열이 비어 있으면 발행하지 않는다 (--allow-no-images 로만 예외)
  const images = normalizeImageSpecs(doc, entry);
  if (!images.length && !ALLOW_NO_IMAGES) {
    throw new StageError(
      "images",
      "IMAGES_REQUIRED: images 가 비어 있는 글은 발행하지 않습니다 (" + entry.id + ") — post.json 에 images[{file, alt, position}] 를 추가하거나, 정말 예외라면 --allow-no-images 를 명시하세요.",
      EXIT.IMAGES
    );
  }
  for (const im of images) validateImageFile(dir, im);
  if (exp.images != null && images.length !== Number(exp.images)) {
    throw new StageError("images", "expected.images 불일치: expected=" + exp.images + " actual=" + images.length + " (" + entry.id + ")", EXIT.ERROR);
  }

  return {
    entry: entry,
    dir: dir,
    doc: doc,
    html: html,
    plainText: htmlToPlain(html),
    stats: stats,
    charsNoSpace: stats.charsNoSpace,
    title: title,
    category: category,
    tags: tags.slice(0, maxTagsFor(queue)),
    images: images,
  };
}

// ------------------------------------------------------------------ 셀프테스트

async function selftest() {
  const problems = [];
  let queue;
  try {
    queue = await loadQueue();
  } catch (e) {
    console.log("SELFTEST FAIL: " + shortErr(e));
    return EXIT.ERROR;
  }
  const state = await loadState();
  if (queue.blogHost && queue.blogHost !== BLOG_HOST) problems.push("queue.blogHost=" + String(queue.blogHost));
  const posts = Array.isArray(queue.posts) ? queue.posts : [];
  if (!posts.length) problems.push("queue.posts is empty");
  if (queue.defaults && queue.defaults.categoryFallbacks != null && !Array.isArray(queue.defaults.categoryFallbacks)) {
    problems.push("queue.defaults.categoryFallbacks must be an array");
  }
  const hardGh = hardGapHoursFor(queue);
  const defGh = gapHoursFor(null, queue);
  if (!(hardGh === 4 || hardGh >= 1)) problems.push("minGapHardMinHours invalid: " + hardGh);
  if (defGh < hardGh) problems.push("default minGapHours < hard floor");
  const ids = new Set();
  let htmlTotal = 0;
  let tableTotal = 0;
  let imageTotal = 0;
  let prevMs = null;
  let prevId = null;
  for (const p of posts) {
    const tag = p && p.id ? p.id : "(no-id)";
    if (!p.id) problems.push(tag + ": missing id");
    if (ids.has(p.id)) problems.push(tag + ": duplicate id");
    ids.add(p.id);
    if (!p.title || !String(p.title).trim()) problems.push(tag + ": empty title");
    else if (String(p.title).length > MAX_TITLE_LEN) problems.push(tag + ": title too long (" + String(p.title).length + ")");
    const pt = Date.parse(p.publishAfter);
    if (!Number.isFinite(pt)) problems.push(tag + ": bad publishAfter");
    const gh = gapHoursFor(p, queue);
    if (!(gh >= hardGh)) problems.push(tag + ": minGapHours < hard floor (" + hardGh + "h)");
    // 슬롯 간격(발행 간격 규칙): 같은 날 슬롯이라면 앞 슬롯 publishAfter + minGapHours 를 지켜야 한다.
    if (Number.isFinite(pt) && prevMs != null && kstDayIndex(pt) === kstDayIndex(prevMs)) {
      const diffH = (pt - prevMs) / 3600000;
      if (diffH + 1e-9 < gh) problems.push(tag + ": slot gap " + diffH.toFixed(2) + "h < minGap " + gh + "h (after " + prevId + ")");
    }
    if (Number.isFinite(pt)) {
      prevMs = pt;
      prevId = p.id;
    }
    if (Array.isArray(p.tags)) {
      if (p.tags.length > maxTagsFor(queue)) problems.push(tag + ": too many tags (" + p.tags.length + ")");
      for (const t of p.tags) {
        if (!t || String(t).indexOf("#") >= 0) problems.push(tag + ": bad tag " + JSON.stringify(t));
        if (FORBIDDEN_WORDS.some((w) => String(t).indexOf(w) >= 0)) problems.push(tag + ": forbidden word in tag " + JSON.stringify(t));
      }
    }
    try {
      const post = await loadPost(p, queue);
      const st = post.stats;
      htmlTotal += st.charsNoSpace;
      tableTotal += st.tables;
      if (st.tables < 1) problems.push(tag + ": no <table>");
      if (st.faq < 1) problems.push(tag + ": no FAQ");
      if (!st.hasSource) problems.push(tag + ": no '이 글의 기준과 출처'");
      if (st.rawMdTable) problems.push(tag + ": raw markdown table left in html");
      if (st.rawMdHeading) problems.push(tag + ": raw markdown heading left in html");
      if (st.forbidden.length) problems.push(tag + ": forbidden word " + st.forbidden.join(","));
      if (st.charsNoSpace < minCharsFor(queue)) problems.push(tag + ": text too short (" + st.charsNoSpace + ")");
      if (!/<table[\s>][\s\S]*<thead[\s>][\s\S]*<td><strong>/i.test(post.html)) problems.push(tag + ": table is not <table><thead><td><strong> html");
      if ((!Array.isArray(post.images) || post.images.length < 1) && !ALLOW_NO_IMAGES) problems.push(tag + ": no images (이미지 자동 삽입 필수 — images[] 필요)");
      imageTotal += Array.isArray(post.images) ? post.images.length : 0;
      for (const im of post.images || []) {
        if (!im.alt || im.alt.length < 8) problems.push(tag + ": image alt too short (" + im.file + ")");
        if (im.role === "cover" && im.index !== 0) problems.push(tag + ": cover role must be images[0] (" + im.file + ")");
      }
    } catch (e) {
      problems.push(tag + ": " + shortErr(e));
    }
  }
  if (problems.length) {
    console.log("SELFTEST FAIL: " + problems.join(" | "));
    return EXIT.ERROR;
  }
  const sel = selectNext(queue, state, Date.now(), {});
  const nextInfo = sel.post ? sel.post.id + " publishAfter=" + sel.post.publishAfter + (sel.eligible ? " (eligible now)" : "") : "(none)";
  console.log(
    "SELFTEST OK: posts=" + posts.length + " charsNoSpace=" + htmlTotal + " tables=" + tableTotal + " images=" + imageTotal +
      " gap=" + defGh + "h/hard=" + hardGh + "h" +
      " dailyLimit=" + dailyLimitFor(queue) +
      " maxTags=" + maxTagsFor(queue) +
      " catFallback=" + (queue.defaults && Array.isArray(queue.defaults.categoryFallbacks) ? queue.defaults.categoryFallbacks.length : 0) +
      " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "OFF") +
      " state=" + path.join(HOME_DIR, "state.json") + " next=" + nextInfo
  );
  await writeLastRun({ mode: "selftest", outcome: "ok", message: "selftest ok" });
  return EXIT.OK;
}

// ------------------------------------------------------------------ 브라우저 / 세션 / 계정 확인

// Windows: C:\tistory-profile 을 쥐고 있는 chrome.exe 가 이미 있으면 미리 PROFILE_BUSY 로 멈춘다.
function profileOwnerWin() {
  if (process.platform !== "win32") return false;
  try {
    const needle = String(PROFILE_DIR).replace(/'/g, "''");
    const ps =
      "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" -ErrorAction SilentlyContinue | " +
      "Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf('" + needle + "', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 } | " +
      "Select-Object -First 1 -ExpandProperty ProcessId";
    const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], { timeout: 15000, windowsHide: true, encoding: "utf8" });
    if (r && r.status === 0 && String(r.stdout || "").trim().length > 0) return true;
  } catch (e) {}
  return false;
}

function isLoginUrl(u) {
  const s = String(u || "");
  return /\/auth\/login/i.test(s) || /accounts\.kakao\.com\/.*login/i.test(s) || /\/nidlogin/i.test(s);
}

// 저장해 둔 세션 쿠키(세션 쿠키 TSSESSION 포함)를 새 브라우저 컨텍스트에 복원한다.
async function restoreSessionCookies(context) {
  let raw = null;
  try {
    raw = await fsp.readFile(SESSION_FILE, "utf8");
  } catch (e) {
    return { count: 0, file: SESSION_FILE };
  }
  let data;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {
    return { count: 0, file: SESSION_FILE };
  }
  const list = Array.isArray(data) ? data : Array.isArray(data.cookies) ? data.cookies : [];
  const cookies = [];
  for (const c of list) {
    if (!c || !c.name || typeof c.value !== "string") continue;
    const dom = String(c.domain || "");
    if (!SESSION_DOMAIN_RE.test(dom)) continue;
    const out = { name: c.name, value: c.value, domain: c.domain, path: c.path || "/" };
    if (typeof c.expires === "number" && c.expires > 0) out.expires = c.expires;
    if (typeof c.httpOnly === "boolean") out.httpOnly = c.httpOnly;
    if (typeof c.secure === "boolean") out.secure = c.secure;
    if (c.sameSite) out.sameSite = c.sameSite;
    cookies.push(out);
  }
  if (!cookies.length) return { count: 0, file: SESSION_FILE };
  try {
    await context.addCookies(cookies);
    return { count: cookies.length, file: SESSION_FILE };
  } catch (e) {
    event("WARN", "저장된 세션 쿠키 복원 실패: " + shortErr(e));
    return { count: 0, file: SESSION_FILE };
  }
}

// 지금 컨텍스트의 티스토리/카카오 쿠키 중 인증 쿠키를 파일로 저장한다 (TSSESSION 은 세션 쿠키라 브라우저를 닫으면 사라짐).
async function saveSessionCookies(context) {
  try {
    const all = await context.cookies();
    const cookies = (all || []).filter((c) => SESSION_DOMAIN_RE.test(String(c.domain || "")));
    if (!cookies.length) return { saved: 0 };
    await writeJsonAtomic(SESSION_FILE, { savedAt: isoKst(Date.now()), blogHost: BLOG_HOST, cookies: cookies });
    try {
      fs.chmodSync(SESSION_FILE, 0o600);
    } catch (e) {}
    return { saved: cookies.length };
  } catch (e) {
    event("WARN", "세션 쿠키 저장 실패: " + shortErr(e));
    return { saved: 0 };
  }
}

async function launchBrowser() {
  await fsp.mkdir(PROFILE_DIR, { recursive: true });
  if (profileOwnerWin()) {
    throw new StageError(
      "browser",
      "PROFILE_BUSY: " + PROFILE_DIR + " 프로필이 이미 다른 창에서 열려 있습니다. 열려 있는 티스토리 Chrome 창을 모두 닫고 다시 실행해 주세요.",
      EXIT.BROWSER
    );
  }
  const headless = process.env.TISTORY_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "TISTORY_CHANNEL")) primary = process.env.TISTORY_CHANNEL || "";
  const list = [];
  if (primary) {
    list.push(primary);
    if (primary === "chrome") list.push("msedge");
  } else {
    list.push(null); // 번들 chromium (로컬 테스트 전용)
  }
  const opts = {
    headless: headless,
    viewport: headless ? { width: 1400, height: 900 } : null,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    // chromiumSandbox: true -> Playwright 가 기본 인자에 --no-sandbox 를 넣지 않는다.
    chromiumSandbox: CHROMIUM_SANDBOX,
    args: ["--disable-blink-features=AutomationControlled", "--start-maximized", "--no-first-run", "--no-default-browser-check"],
    ignoreDefaultArgs: ["--enable-automation", "--no-sandbox", "--disable-setuid-sandbox"],
  };
  if (!CHROMIUM_SANDBOX) {
    // 로컬 모의 테스트 경로에서만
    opts.args.push("--no-sandbox", "--disable-setuid-sandbox");
    opts.ignoreDefaultArgs = ["--enable-automation"];
  }
  if (CHROMIUM_SANDBOX && opts.args.some((a) => /^--(no-sandbox|disable-setuid-sandbox)$/.test(a))) {
    throw new StageError("browser", "SANDBOX_FLAG: --no-sandbox 계열 플래그가 인자에 포함되어 있습니다.", EXIT.BROWSER);
  }
  let chromium = null;
  try {
    chromium = await getChromium();
  } catch (e) {
    throw new StageError("browser", "playwright-core 모듈을 불러오지 못했습니다. setup_tistory.ps1 을 다시 실행해 주세요. 원인: " + shortErr(e), EXIT.BROWSER);
  }
  let lastErr = null;
  for (const ch of list) {
    try {
      const launchOpts = Object.assign({}, opts);
      if (ch) launchOpts.channel = ch;
      const context = await chromium.launchPersistentContext(PROFILE_DIR, launchOpts);
      context.setDefaultTimeout(T(15000));
      // 클립보드 폴백(HTML 붙여넣기 Ctrl+V)을 위해 권한 부여 (실패해도 치명적이지 않음)
      try {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      } catch (e) {}
      const restored = await restoreSessionCookies(context);
      if (restored.count) event("SESSION", "저장된 티스토리 세션 쿠키 복원: " + restored.count + "개 (" + restored.file + ")");
      return { context: context, channel: ch || "bundled-chromium", restored: restored.count };
    } catch (e) {
      lastErr = e;
      const msg = String(e && e.message ? e.message : e);
      if (/ProcessSingleton|SingletonLock|already in use|existing browser session|user data directory is already in use/i.test(msg)) {
        throw new StageError(
          "browser",
          "PROFILE_BUSY: " + PROFILE_DIR + " 프로필이 이미 다른 창에서 열려 있습니다. 열려 있는 티스토리 Chrome 창을 모두 닫고 다시 실행해 주세요.",
          EXIT.BROWSER
        );
      }
      // 다음 후보(msedge 등)로 넘어간다
    }
  }
  throw new StageError(
    "browser",
    "브라우저를 실행하지 못했습니다. Google Chrome 설치(https://www.google.com/chrome/) 후 다시 실행해 주세요. (Edge 로도 자동 시도합니다) 원인: " + shortErr(lastErr),
    EXIT.BROWSER
  );
}

async function getAuthCookies(context) {
  let cookies = [];
  try {
    cookies = await context.cookies();
  } catch (e) {
    cookies = [];
  }
  const names = new Set((cookies || []).map((c) => c.name));
  const ts = (cookies || []).find((c) => c.name === "TSSESSION") || null;
  const ano = (cookies || []).find((c) => c.name === "_T_ANO") || null;
  return {
    hasSession: names.has("TSSESSION") || names.has("TISTORY") || names.has("JSESSIONID"),
    hasTsSession: names.has("TSSESSION"),
    hasAno: names.has("_T_ANO"),
    sessionExpires: ts ? ts.expires : -1,
    anoExpires: ano ? ano.expires : -1,
  };
}

// 실제로 로그인된 페이지(/manage)에 접근되는지로 판정한다. (쿠키 존재만으로는 만료 세션을 구분 못 함)
async function probeLogin(context, page) {
  try {
    await page.goto(URLS.probe, { waitUntil: "domcontentloaded", timeout: T(30000) }).catch(() => {});
    const deadline = Date.now() + T(10000);
    let u = "";
    while (Date.now() < deadline) {
      await sleep(500);
      try {
        u = page.url();
      } catch (e) {
        u = "";
      }
      if (!u || u === "about:blank") continue;
      if (/\/auth\/login/i.test(u)) return { loggedIn: false, url: u };
      if (/accounts\.kakao\.com/i.test(u)) continue; // 카카오 SSO 재인증 경유 중일 수 있음
      try {
        const hasManage = await page.evaluate(() => /\/manage(\/|$|\?)/.test(location.pathname) || !!document.querySelector("#post-title-inp, #category-btn, .txt_title"));
        if (hasManage) {
          let host = "";
          try {
            host = new URL(u).hostname;
          } catch (e) {}
          return { loggedIn: true, url: u, host: host };
        }
      } catch (e) {}
    }
    let finalUrl = "";
    try {
      finalUrl = page.url();
    } catch (e) {}
    if (isLoginUrl(finalUrl)) return { loggedIn: false, url: finalUrl };
    // 로그인 페이지가 아니면 관리 화면으로 간주
    let host = "";
    try {
      host = new URL(finalUrl).hostname;
    } catch (e) {}
    return { loggedIn: !/accounts\.kakao\.com/i.test(finalUrl), url: finalUrl, host: host };
  } catch (e) {
    return { loggedIn: false, url: "about:blank", error: shortErr(e) };
  }
}

function attachDialogHandler(page) {
  page.on("dialog", async (d) => {
    const msg = String(d.message() || "");
    event("DIALOG", d.type() + ": " + msg.replace(/\s+/g, " ").slice(0, 140));
    try {
      if (/이어서|작성\s*중인|저장된\s*글|임시\s*저장|불러오|복구/.test(msg)) await d.dismiss(); // 예전 임시저장본은 취소(새 글)
      else if (/모드|변경|HTML|마크다운/.test(msg)) await d.accept(); // 모드 전환 확인
      else if (/발행|등록|게시|저장/.test(msg)) await d.accept();
      else await d.dismiss();
    } catch (e) {}
  });
}

async function tryClickKakaoLogin(page) {
  const sels = [
    "a:has-text('카카오계정으로 로그인')",
    "button:has-text('카카오계정으로 로그인')",
    "a:has-text('카카오 로그인')",
    "button:has-text('카카오 로그인')",
    "a[class*='kakao']",
    "button[class*='kakao']",
  ];
  const hit = await firstVisible(page, sels, T(5000));
  if (!hit) return false;
  await clickLoc(hit.loc, T(5000));
  event("LOGIN", "clicked Kakao login entry (" + hit.selector + ")");
  await sleep(1500);
  return true;
}

// 로그인이 확인될 때까지 폴링(쿠키 + 실제 /manage 접근). 확인되면 true.
async function pollLoginUntil(context, page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastProbeAt = 0;
  let sawCookie = false;
  while (Date.now() < deadline) {
    await sleep(2000);
    const a = await getAuthCookies(context);
    if (a.hasSession) {
      if (!sawCookie) {
        sawCookie = true;
        event("LOGIN", "로그인 쿠키 감지 — 관리 화면 접근으로 확인합니다");
      }
      if (Date.now() - lastProbeAt > T(4000)) {
        lastProbeAt = Date.now();
        const p = await probeLogin(context, page);
        if (p.loggedIn) return true;
      }
    }
  }
  return false;
}

async function waitForInteractiveLogin(context, page, reason) {
  event("LOGIN", "로그인 필요(" + (reason || "session") + ") — 화면에서 티스토리(카카오) 로그인을 기다립니다. 최대 " + AUTO_LOGIN_WAIT_SEC + "초");
  try {
    await page.bringToFront();
  } catch (e) {}
  let cur = "";
  try {
    cur = page.url();
  } catch (e) {}
  if (!isLoginUrl(cur)) {
    await page.goto(URLS.login, { waitUntil: "domcontentloaded", timeout: T(45000) }).catch(() => {});
    await sleep(1200);
    await tryClickKakaoLogin(page);
  }
  console.log("[tistory] 티스토리 로그인이 풀렸거나 필요합니다. 열린 Chrome 창에서 카카오 계정으로 로그인해 주세요.");
  console.log("[tistory] 로그인이 확인되면 자동으로 계속 진행합니다. 최대 " + AUTO_LOGIN_WAIT_SEC + "초 기다립니다.");
  const ok = await pollLoginUntil(context, page, AUTO_LOGIN_WAIT_MS);
  if (!ok) {
    try {
      ensureLogsDir();
      const shot = path.join(HOME_DIR, "logs", "login-timeout-" + fileStamp() + ".png");
      await page.screenshot({ path: shot, timeout: T(8000) }).catch(() => {});
      event("DIAG", "로그인 대기 화면 캡처 저장 " + shot);
    } catch (e0) {}
    throw new StageError(
      "login",
      "LOGIN_TIMEOUT: " + AUTO_LOGIN_WAIT_SEC + "초 안에 티스토리 로그인이 확인되지 않았습니다. 화면을 캡처해 저장했으니 로그인 후 다시 실행해 주세요.",
      EXIT.LOGIN_REQUIRED
    );
  }
  await sleep(800);
  const saved = await saveSessionCookies(context);
  await writeJsonAtomic(path.join(HOME_DIR, "logs", "login-result.json"), {
    ok: true,
    blogHost: BLOG_HOST,
    checkedAt: isoKst(Date.now()),
    via: "interactive-login",
    cookiesSaved: saved.saved,
  });
  event("LOGIN", "로그인 확인됨 — 세션 쿠키 " + saved.saved + "개 저장 — 같은 창으로 계속 진행합니다.");
}

// 로그인 상태 보장: 저장된 세션 쿠키/프로필 확인 → 없거나 만료면 눈에 보이는 창에서 180초 대기
async function ensureLoggedIn(context, page) {
  const auth = await getAuthCookies(context);
  if (auth.hasSession) {
    const p = await probeLogin(context, page);
    if (p.loggedIn) {
      // 다른 블로그 관리 화면으로 이동한 경우(다른 티스토리 계정) → 즉시 중단
      if (p.host && /\.tistory\.com$/i.test(p.host) && p.host !== BLOG_HOST) {
        throw new StageError(
          "account",
          "WRONG_ACCOUNT: 현재 로그인된 계정의 블로그가 '" + p.host + "' 입니다. 이 스크립트는 '" + BLOG_HOST + "' 전용이며 절대 발행하지 않습니다. 열린 Chrome 창에서 로그아웃한 뒤 " + BLOG_ID + " 계정으로 로그인해 주세요.",
          EXIT.WRONG_ACCOUNT
        );
      }
      const saved = await saveSessionCookies(context);
      event("LOGIN", "OK blogHost=" + BLOG_HOST + " via=session cookiesSaved=" + saved.saved);
      return { via: "session" };
    }
  }
  await waitForInteractiveLogin(context, page, auth.hasSession ? "세션 만료" : "로그인 쿠키 없음");
  return { via: "interactive-login" };
}

async function doLogin(ctx) {
  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    attachDialogHandler(page);
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    const pre = await probeLogin(context, page);
    if (pre.loggedIn) {
      const saved = await saveSessionCookies(context);
      await writeJsonAtomic(path.join(HOME_DIR, "logs", "login-result.json"), { ok: true, blogHost: BLOG_HOST, checkedAt: isoKst(Date.now()), cookiesSaved: saved.saved });
      event("LOGIN", "OK (이미 로그인됨) blogHost=" + BLOG_HOST);
      await writeLastRun({ mode: "login", outcome: "ok", postId: null, message: "login ok as " + BLOG_HOST });
      console.log("LOGIN OK: already logged in (" + BLOG_HOST + ")");
      return EXIT.OK;
    }
    await page.goto(URLS.login, { waitUntil: "domcontentloaded", timeout: T(45000) }).catch(() => {});
    await sleep(1200);
    await tryClickKakaoLogin(page);
    console.log("[tistory] Chrome 창에서 카카오 계정으로 티스토리 로그인(+2단계 인증)을 완료해 주세요.");
    console.log("[tistory] 로그인이 확인되면 자동으로 닫힙니다. 최대 " + Math.round(LOGIN_TIMEOUT_MS / 60000) + "분 대기합니다.");
    const ok = await pollLoginUntil(context, page, LOGIN_TIMEOUT_MS);
    if (!ok) {
      try {
        ensureLogsDir();
        const shot = path.join(HOME_DIR, "logs", "login-timeout-" + fileStamp() + ".png");
        await page.screenshot({ path: shot, timeout: T(8000) }).catch(() => {});
        event("DIAG", "로그인 대기 화면 캡처 저장 " + shot);
      } catch (e0) {}
      throw new StageError("login", "LOGIN_TIMEOUT: 제한 시간 안에 티스토리 로그인이 확인되지 않았습니다. --login 을 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    await sleep(800);
    const saved = await saveSessionCookies(context);
    await writeJsonAtomic(path.join(HOME_DIR, "logs", "login-result.json"), { ok: true, blogHost: BLOG_HOST, checkedAt: isoKst(Date.now()), cookiesSaved: saved.saved });
    event("LOGIN", "OK blogHost=" + BLOG_HOST + " cookiesSaved=" + saved.saved);
    await writeLastRun({ mode: "login", outcome: "ok", postId: null, message: "login ok as " + BLOG_HOST });
    console.log("LOGIN OK: " + BLOG_HOST);
    return EXIT.OK;
  } catch (e) {
    try {
      await dumpDiag(ctx, e);
      ctx.diagDone = true;
    } catch (e2) {}
    throw e;
  } finally {
    try {
      await context.close();
    } catch (e) {}
    ctx.context = null;
  }
}

async function doCheckLogin(ctx) {
  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    attachDialogHandler(page);
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    const res = await ensureLoggedIn(context, page);
    event("LOGIN", "OK blogHost=" + BLOG_HOST + " via=" + res.via);
    console.log("CHECK-LOGIN OK: blogHost=" + BLOG_HOST + " via=" + res.via);
    await writeLastRun({ mode: "check-login", outcome: "ok", postId: null, message: "login ok as " + BLOG_HOST + " via=" + res.via });
    return EXIT.OK;
  } catch (e) {
    try {
      await dumpDiag(ctx, e);
      ctx.diagDone = true;
    } catch (e2) {}
    throw e;
  } finally {
    try {
      await context.close();
    } catch (e) {}
    ctx.context = null;
  }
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
          if (await cand.isVisible()) return { loc: cand, selector: sel, index: i };
        } catch (e) {}
      }
    }
    if (Date.now() >= deadline) return null;
    await sleep(200);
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

async function getTinyFrame(page) {
  for (const sel of S.tinyIframe) {
    try {
      const el = await page.$(sel);
      if (el) {
        const fr = await el.contentFrame();
        if (fr) return fr;
      }
    } catch (e) {}
  }
  try {
    const fr = page.frames().find((f) => /tistory_ifr|tinymce/i.test(String(f.url() || "")) || f.name() === "editor-tistory_ifr" || f.name() === "tinymce");
    if (fr) return fr;
  } catch (e) {}
  return null;
}

async function detectCaptcha(page) {
  try {
    return await page.evaluate(() => {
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
  } catch (e) {
    return null;
  }
}

// "저장된 글/작성 중인 글 이어쓰기" 같은 페이지 내 레이어가 있으면 '취소'를 눌러 새 글로 시작한다.
async function dismissDraftLayer(page) {
  try {
    const handled = await page.evaluate(() => {
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      const nodes = Array.from(document.querySelectorAll("div, section, dialog")).filter(vis);
      for (const n of nodes.slice(-200)) {
        const t = (n.innerText || "").replace(/\s+/g, " ").trim();
        if (t.length > 400) continue;
        if (!/(이어서\s*작성|작성\s*중인\s*글|저장된\s*글|임시\s*저장.*불러)/.test(t)) continue;
        const btns = Array.from(n.querySelectorAll("button, a")).filter(vis);
        for (const b of btns) {
          const bt = (b.innerText || b.textContent || "").replace(/\s+/g, " ").trim();
          if (/^(취소|아니오|닫기|새로\s*작성)/.test(bt)) {
            b.click();
            return bt;
          }
        }
      }
      return null;
    });
    if (handled) {
      event("POPUP", "draft-restore layer dismissed via '" + handled + "'");
      await sleep(300);
    }
  } catch (e) {}
}

async function hasEditorSurface(page) {
  try {
    const main = await page.evaluate((sel) => {
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      for (const s of sel.htmlCodeMirror) if (Array.from(document.querySelectorAll(s)).some(vis)) return "html";
      for (const s of sel.htmlTextarea) if (Array.from(document.querySelectorAll(s)).some(vis)) return "html-textarea";
      for (const s of sel.tinyIframe) {
        const el = document.querySelector(s);
        if (el) return "tiny-iframe";
      }
      if (document.querySelector("[contenteditable='true']")) return "contenteditable";
      return null;
    }, { htmlCodeMirror: S.htmlCodeMirror, htmlTextarea: S.htmlTextarea, tinyIframe: S.tinyIframe });
    if (main) return main;
    const fr = await getTinyFrame(page);
    if (fr) return "tiny-frame";
    return null;
  } catch (e) {
    return null;
  }
}

async function waitForEditor(page, ctx) {
  const deadline = Date.now() + T(60000);
  while (Date.now() < deadline) {
    let u = "";
    try {
      u = page.url();
    } catch (e) {}
    if (isLoginUrl(u)) {
      throw new StageError("login", "LOGIN_REQUIRED: 글쓰기 화면이 로그인 페이지로 이동했습니다. --login 을 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    if (await detectCaptcha(page)) {
      throw new StageError("captcha", "CAPTCHA_DETECTED: 글쓰기 화면에서 보안문자가 감지되었습니다. 자동 발행을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
    }
    await dismissDraftLayer(page);
    const t = await firstVisible(page, S.title, 0);
    if (t) {
      const surf = await hasEditorSurface(page);
      if (surf) return { titleSelector: t.selector, surface: surf };
    }
    await sleep(500);
  }
  throw new StageError("editor", "티스토리 글쓰기 화면이 열리지 않았습니다 (60초 초과). 로그인/네트워크/팝업 상태를 확인해 주세요.", EXIT.ERROR);
}

// ------------------------------------------------------------------ 에디터 조작

async function fillTitle(page, title) {
  const hit = await firstVisible(page, S.title, T(10000));
  if (!hit) throw new StageError("title", "제목 입력칸(#post-title-inp)을 찾지 못했습니다.", EXIT.ERROR);
  try {
    await hit.loc.click({ timeout: T(4000) });
  } catch (e) {}
  const norm = (s) => String(s || "").replace(/\s+/g, "");
  const readVal = async () => {
    let got = "";
    try {
      got = await hit.loc.inputValue();
    } catch (e) {
      try {
        got = await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          return el ? String(el.value || "") : "";
        }, hit.selector);
      } catch (e2) {}
    }
    return got;
  };
  if (HUMAN_ON) {
    // 사람형: 기존 값을 비우고 1자씩 insertText + 50~130ms 랜덤 지연 → 값 정확 일치 검증
    try {
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Backspace");
    } catch (e) {}
    const beforeKeys = humanStats.keys;
    await humanTypeText(page, title);
    let got = await readVal();
    let exact = norm(got) === norm(title);
    if (!exact) {
      // 불일치 → 안전한 fill 폴백 (값 전체를 한 번에 넣고 다시 검증)
      humanStats.fallbacks += 1;
      event("HUMAN", "title mismatch → fill fallback (got=" + norm(got).length + " want=" + norm(title).length + ")");
      try {
        await hit.loc.fill(title, { timeout: T(5000) });
      } catch (e) {}
      got = await readVal();
      exact = norm(got) === norm(title);
    }
    await sleep(T(300));
    if (!exact) {
      throw new StageError("title", "제목 입력 검증 실패: 입력값 길이 " + norm(got).length + " / 기대 " + norm(title).length, EXIT.ERROR);
    }
    event("HUMAN", "title typed chars=" + (humanStats.keys - beforeKeys) + " exact=OK valueLen=" + norm(got).length);
    event("TITLE", "OK len=" + norm(got).length + " human=1 : " + title.slice(0, 60));
    return { len: norm(got).length, human: true };
  }
  let filled = false;
  try {
    await hit.loc.fill(title, { timeout: T(5000) });
    filled = true;
  } catch (e) {
    filled = false;
  }
  if (!filled) {
    await page.evaluate(
      ({ sel, val }) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
        setter.call(el, val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      },
      { sel: hit.selector, val: title }
    );
  }
  await sleep(300);
  const got = await readVal();
  const gotLen = norm(got).length;
  const wantLen = norm(title).length;
  if (!gotLen || gotLen < wantLen - 2) {
    throw new StageError("title", "제목 입력 검증 실패: 입력값 길이 " + gotLen + " / 기대 " + wantLen, EXIT.ERROR);
  }
  event("TITLE", "OK len=" + gotLen + " : " + title.slice(0, 60));
  return { len: gotLen };
}

// 모드 메뉴 열기 → 대상 모드 클릭 → 전환 대기까지
async function switchMode(page, mode) {
  const targets = mode === "html" ? S.modeHtml : S.modeBasic;
  if (await firstVisible(page, targets, 0)) return true; // 이미 해당 모드(메뉴 항목이 보이면 그 모드가 활성)
  const alreadyOpen = await firstVisible(page, S.modeHtml.concat(S.modeBasic, S.modeMarkdown), 0);
  if (!alreadyOpen) {
    const btn = await firstVisible(page, S.modeButton, T(5000));
    if (!btn) return false;
    await clickLoc(btn.loc, T(4000));
    await sleep(400);
  }
  const item = await firstVisible(page, targets, T(3500));
  if (!item) {
    await page.keyboard.press("Escape").catch(() => {});
    return false;
  }
  await clickLoc(item.loc, T(4000));
  // 모드 전환 확인 alert 는 attachDialogHandler 가 accept 한다.
  const deadline = Date.now() + T(12000);
  while (Date.now() < deadline) {
    await sleep(300);
    if (mode === "html") {
      if (await firstVisible(page, S.htmlCodeMirror.concat(S.htmlTextarea), 0)) return true;
    } else {
      const fr = await getTinyFrame(page);
      if (fr) {
        const visible = await firstVisible(page, S.tinyIframe, 0);
        const st = await readTinyState(page);
        if (visible || (st && st.charsNoSpace > 0)) return true;
      }
    }
  }
  return false;
}

// HTML 모드 CodeMirror 에 HTML 을 넣는다. setValue 는 React 상태를 갱신하지 않으므로 '+input' origin replaceRange 를 쓴다.
async function injectHtmlMode(page, html) {
  return await page.evaluate(
    ({ cmSel, taSel, html }) => {
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      let cm = null;
      let cmEl = null;
      for (const s of cmSel) {
        for (const el of Array.from(document.querySelectorAll(s))) {
          if (!vis(el)) continue;
          const obj = el.CodeMirror || (el.closest && el.closest(".CodeMirror") ? el.closest(".CodeMirror").CodeMirror : null);
          if (obj) {
            cm = obj;
            cmEl = el;
            break;
          }
        }
        if (cm) break;
      }
      if (cm && typeof cm.getValue === "function" && typeof cm.replaceRange === "function") {
        try {
          const last = cm.lastLine();
          const endCh = cm.getLine(last).length;
          cm.replaceRange("", { line: 0, ch: 0 }, { line: last, ch: endCh });
          cm.replaceRange(html, { line: 0, ch: 0 }, undefined, "+input");
          if (cm.focus) cm.focus();
          const v = cm.getValue();
          return { ok: String(v).replace(/\s/g, "").length > 200, via: "codemirror", len: String(v).length, sample: String(v).slice(0, 80) };
        } catch (e) {
          return { ok: false, via: "codemirror-error", error: String(e && e.message ? e.message : e).slice(0, 160) };
        }
      }
      // 구버전 HTML 모드 textarea
      for (const s of taSel) {
        const el = document.querySelector(s);
        if (el && "value" in el && vis(el)) {
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
          setter.call(el, html);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return { ok: String(el.value).length > 200, via: "textarea", len: String(el.value).length, sample: String(el.value).slice(0, 80) };
        }
      }
      return { ok: false, via: "none", reason: cmEl ? "codemirror-no-api" : "no-html-editor-element" };
    },
    { cmSel: S.htmlCodeMirror, taSel: S.htmlTextarea, html }
  );
}

// ------------------------------------------------------------------ 사람형 본문 삽입 (HTML 모드 블록 단위)
// 최상위 블록(p·h2·h3·table·ul·ol·blockquote·figure·div·hr·img ...) 단위로 HTML 문자열을 자른다.
// 이어 붙이면 원문과 100% 동일(문자열 슬라이스). 마크다운 표/HTML 구조는 건드리지 않는다.
const HTML_VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
function splitTopLevelHtmlBlocks(html) {
  const s = String(html || "");
  const raw = [];
  const tagRe = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?\s*\/?>/g;
  let depth = 0;
  let blockStart = 0;
  let m;
  while ((m = tagRe.exec(s)) !== null) {
    const tok = m[0];
    if (tok.startsWith("<!--")) continue;
    const name = (m[1] || "").toLowerCase();
    const closing = tok.startsWith("</");
    const selfClosing = /\/\s*>$/.test(tok) || HTML_VOID_TAGS.has(name);
    if (closing) {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        raw.push(s.slice(blockStart, tagRe.lastIndex));
        blockStart = tagRe.lastIndex;
      }
    } else if (selfClosing) {
      if (depth === 0) {
        raw.push(s.slice(blockStart, tagRe.lastIndex));
        blockStart = tagRe.lastIndex;
      }
    } else {
      depth += 1;
    }
  }
  if (blockStart < s.length) raw.push(s.slice(blockStart));
  const blocks = [];
  for (const b of raw) {
    if (!b) continue;
    const textOnly = b.replace(/<[^>]*>/g, "");
    if (!/\S/.test(textOnly) && !/<(img|table|hr)\b/i.test(b) && blocks.length) blocks[blocks.length - 1] += b;
    else blocks.push(b);
  }
  return blocks;
}

// HTML 모드 CodeMirror 끝에 chunk 를 이어 넣는다(첫 조각이면 기존 값 비우고 시작). origin '+input' → React 저장 상태 갱신.
async function cmAppendChunk(page, chunk, first) {
  return await page.evaluate(
    ({ cmSel, chunk, first }) => {
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      let cm = null;
      for (const s of cmSel) {
        for (const el of Array.from(document.querySelectorAll(s))) {
          if (!vis(el)) continue;
          const obj = el.CodeMirror || (el.closest && el.closest(".CodeMirror") ? el.closest(".CodeMirror").CodeMirror : null);
          if (obj) {
            cm = obj;
            break;
          }
        }
        if (cm) break;
      }
      if (!cm || typeof cm.getValue !== "function" || typeof cm.replaceRange !== "function") return { ok: false, reason: "no-cm" };
      try {
        if (first) {
          const last = cm.lastLine();
          const endCh = cm.getLine(last).length;
          if (last > 0 || endCh > 0) cm.replaceRange("", { line: 0, ch: 0 }, { line: last, ch: endCh });
        }
        const v = String(cm.getValue());
        const lines = v.split("\n");
        const pos = { line: lines.length - 1, ch: lines[lines.length - 1].length };
        cm.replaceRange(chunk, pos, pos, "+input");
        if (cm.focus) cm.focus();
        return { ok: true, len: String(cm.getValue()).length };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 160) };
      }
    },
    { cmSel: S.htmlCodeMirror, chunk, first }
  );
}

async function readHtmlModeValue(page) {
  try {
    return await page.evaluate((cmSel) => {
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      for (const s of cmSel) {
        for (const el of Array.from(document.querySelectorAll(s))) {
          if (!vis(el)) continue;
          const obj = el.CodeMirror || (el.closest && el.closest(".CodeMirror") ? el.closest(".CodeMirror").CodeMirror : null);
          if (obj && typeof obj.getValue === "function") return String(obj.getValue());
        }
      }
      return null;
    }, S.htmlCodeMirror);
  } catch (e) {
    return null;
  }
}

// 사람형 HTML 모드 삽입: 블록 단위로 이어 넣고 블록 사이 0.7~1.8s 랜덤 대기 + 간헐적 미세 스크롤.
// 끝나면 전체 값이 원문 HTML 과 공백 제외 100% 일치하는지 검증하고, 어긋나면 기존 full replace 로 폴백한다.
async function injectHtmlModeHuman(page, html) {
  const blocks = splitTopLevelHtmlBlocks(html);
  if (blocks.length < 2) return await injectHtmlMode(page, html);
  const expected = String(html).replace(/\s+/g, "");
  for (let i = 0; i < blocks.length; i++) {
    const r = await cmAppendChunk(page, blocks[i], i === 0);
    if (!r.ok) {
      humanStats.fallbacks += 1;
      event("HUMAN", "html-mode block insert failed at " + (i + 1) + "/" + blocks.length + " (" + (r.reason || r.error || "?") + ") → full replace fallback");
      return await injectHtmlMode(page, html);
    }
    if (i === 0) await humanSleep(HUMAN_CFG.block[0], HUMAN_CFG.block[1]);
    if (i < blocks.length - 1) {
      await humanSleep(HUMAN_CFG.block[0], HUMAN_CFG.block[1]);
      if (i % 2 === 1) await humanMicroScroll(page);
    }
  }
  const got = await readHtmlModeValue(page);
  const exact = typeof got === "string" && got.replace(/\s+/g, "") === expected;
  if (!exact) {
    humanStats.fallbacks += 1;
    event("HUMAN", "html-mode exact mismatch (got=" + (typeof got === "string" ? got.replace(/\s+/g, "").length : "?") + " want=" + expected.length + ") → full replace fallback");
    return await injectHtmlMode(page, html);
  }
  const v = String(got);
  humanStats.blocks += blocks.length;
  humanStats.chunks += blocks.length;
  event("HUMAN", "body html-mode blocks=" + blocks.length + " chunks=" + blocks.length + " exact=OK len=" + v.length);
  return { ok: true, via: "codemirror-human", len: v.length, blocks: blocks.length, sample: v.slice(0, 80) };
}

async function readTinyState(page) {
  const fr = await getTinyFrame(page);
  if (!fr) return null;
  try {
    return await fr.evaluate(() => {
      const b = document.querySelector("body#tinymce") || document.body;
      if (!b) return null;
      const txt = b.innerText || b.textContent || "";
      return {
        mode: "tinymce",
        charsNoSpace: txt.replace(/\s/g, "").length,
        tables: b.querySelectorAll("table").length,
        h2: b.querySelectorAll("h2").length,
        h3: b.querySelectorAll("h3").length,
        imgs: b.querySelectorAll("img").length,
        sample: txt.slice(0, 80),
      };
    });
  } catch (e) {
    return null;
  }
}

// 지금 화면에 보이는 에디터(HTML 모드 CodeMirror 또는 기본모드 TinyMCE)의 본문 통계
async function readBodyState(page) {
  let cm = null;
  try {
    cm = await page.evaluate((cmSel) => {
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      for (const s of cmSel) {
        for (const el of Array.from(document.querySelectorAll(s))) {
          if (!vis(el)) continue;
          const obj = el.CodeMirror || (el.closest && el.closest(".CodeMirror") ? el.closest(".CodeMirror").CodeMirror : null);
          if (obj && typeof obj.getValue === "function") return obj.getValue();
        }
      }
      return null;
    }, S.htmlCodeMirror);
  } catch (e) {
    cm = null;
  }
  if (typeof cm === "string") {
    const plain = htmlToPlain(cm);
    const tables = (cm.match(/<table[\s>]/gi) || []).length;
    const h2 = (cm.match(/<h2[\s>]/gi) || []).length;
    const h3 = (cm.match(/<h3[\s>]/gi) || []).length;
    return { mode: "html", charsNoSpace: plain.replace(/\s/g, "").length, tables: tables, h2: h2, h3: h3, sample: plain.slice(0, 80) };
  }
  return await readTinyState(page);
}

// 기본모드(TinyMCE) 본문에 HTML 을 클립보드 붙여넣기(Ctrl+V)로 넣는다 — 2026-12 실발행에서 검증된 경로.
async function pasteHtmlIntoTiny(page, html, plain) {
  const fr = await getTinyFrame(page);
  if (!fr) return { ok: false, reason: "no-tiny-frame" };
  const body = fr.locator("body#tinymce").first();
  let focused = false;
  try {
    await body.click({ timeout: T(5000) });
    focused = true;
  } catch (e) {
    try {
      await fr.evaluate(() => {
        const b = document.querySelector("body#tinymce") || document.body;
        if (b) {
          b.focus();
          const sel = window.getSelection();
          const r = document.createRange();
          r.selectNodeContents(b);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      });
      focused = true;
    } catch (e2) {}
  }
  if (!focused) return { ok: false, reason: "tiny-focus-failed" };
  // 기존 본문 비우기 (포커스가 iframe 안에 있으므로 iframe 본문만 지워진다)
  await page.keyboard.press("Control+A").catch(() => {});
  await page.keyboard.press("Backspace").catch(() => {});
  await sleep(250);
  let clipOk = false;
  try {
    clipOk = await page.evaluate(
      async ({ html, plain }) => {
        try {
          const hb = new Blob([html], { type: "text/html" });
          const pb = new Blob([plain], { type: "text/plain" });
          await navigator.clipboard.write([new ClipboardItem({ "text/html": hb, "text/plain": pb })]);
          return true;
        } catch (e) {
          return false;
        }
      },
      { html, plain }
    );
  } catch (e) {
    clipOk = false;
  }
  if (!clipOk) return { ok: false, reason: "clipboard-write-failed" };
  await page.keyboard.press("Control+V");
  await sleep(800);
  const st = await readTinyState(page);
  return { ok: !!(st && st.charsNoSpace > 200), via: "tinymce-paste", state: st };
}

async function injectTinyDirect(page, html) {
  const fr = await getTinyFrame(page);
  if (!fr) return false;
  try {
    return await fr.evaluate((h) => {
      const b = document.querySelector("body#tinymce") || document.body;
      if (!b) return false;
      b.innerHTML = h;
      try {
        b.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
        b.dispatchEvent(new Event("change", { bubbles: true }));
      } catch (e) {}
      return true;
    }, html);
  } catch (e) {
    return false;
  }
}

// 본문 입력: ① HTML 모드 CodeMirror(replaceRange '+input') → 기본모드 복귀 검증
//           ② 기본모드 TinyMCE 클립보드 HTML 붙여넣기(Ctrl+V) ③ TinyMCE 직접 주입
async function fillBodyAndVerify(page, post) {
  const html = post.html;
  const exp = post.entry.expected || post.doc.expected || {};
  const wantChars = Number(exp.charsNoSpace) || post.charsNoSpace || MIN_CHARS_NO_SPACE;
  const wantMin = Math.max(300, Math.round(wantChars * 0.9));
  const wantTables = Math.max(1, Number(exp.tables) || post.stats.tables || 1);
  const attempts = [];

  // 사람형: 본문 입력 전 잠깐 화면을 보고 호흡을 가다듬는 체류 대기 (1.2~2.5s)
  if (HUMAN_ON) await humanSleep(HUMAN_CFG.dwell[0], HUMAN_CFG.dwell[1]);

  // ① HTML 모드
  try {
    const moved = await switchMode(page, "html");
    if (moved) {
      const inj = HUMAN_ON ? await injectHtmlModeHuman(page, html) : await injectHtmlMode(page, html);
      attempts.push("html-mode:" + JSON.stringify({ ok: inj.ok, via: inj.via, len: inj.len, error: inj.error || inj.reason || "" }));
      if (inj.ok) {
        let st = await readBodyState(page);
        // 기본모드로 되돌려 검증된 발행 경로로 저장 (실패해도 HTML 모드 상태로 계속)
        let back = false;
        try {
          back = await switchMode(page, "basic");
        } catch (e) {}
        await sleep(700);
        if (HUMAN_ON) await humanSleep(600, 1400);
        if (back) {
          const ts = await readTinyState(page);
          if (ts) st = ts;
        }
        if (st && st.charsNoSpace >= wantMin && st.tables >= wantTables) {
          event("BODY", "OK via html-mode (back-to-basic=" + back + (inj.via === "codemirror-human" ? " human=1 blocks=" + inj.blocks : "") + ") charsNoSpace=" + st.charsNoSpace + " tables=" + st.tables + " h2=" + st.h2 + " h3=" + st.h3);
          return { path: "html-mode", state: st, attempts: attempts, human: inj.via === "codemirror-human" };
        }
        attempts.push("html-mode-verify:" + JSON.stringify(st));
      }
    } else {
      attempts.push("html-mode:mode-switch-failed");
    }
  } catch (e) {
    attempts.push("html-mode-err:" + shortErr(e));
  }

  // ② 기본모드 TinyMCE 클립보드 붙여넣기
  try {
    await switchMode(page, "basic");
    await sleep(400);
    if (HUMAN_ON) await humanSleep(HUMAN_CFG.dwell[0], HUMAN_CFG.dwell[1]);
    const paste = await pasteHtmlIntoTiny(page, html, post.plainText);
    attempts.push("tinymce-paste:" + JSON.stringify({ ok: paste.ok, reason: paste.reason || "" }));
    if (paste.ok) {
      if (HUMAN_ON) await humanSleep(700, 1600);
      const st = await readTinyState(page);
      if (st && st.charsNoSpace >= wantMin && st.tables >= wantTables) {
        event("BODY", "OK via tinymce-paste charsNoSpace=" + st.charsNoSpace + " tables=" + st.tables + " h2=" + st.h2 + " h3=" + st.h3);
        return { path: "tinymce-paste", state: st, attempts: attempts };
      }
      attempts.push("tinymce-paste-verify:" + JSON.stringify(st));
    }
  } catch (e) {
    attempts.push("tinymce-paste-err:" + shortErr(e));
  }

  // ③ 기본모드 TinyMCE 직접 주입
  try {
    await switchMode(page, "basic");
    await sleep(300);
    if (HUMAN_ON) await humanSleep(700, 1500);
    const inj = await injectTinyDirect(page, html);
    await sleep(600);
    const st = await readTinyState(page);
    attempts.push("tinymce-direct:" + JSON.stringify({ ok: inj, charsNoSpace: st ? st.charsNoSpace : null }));
    if (inj && st && st.charsNoSpace >= wantMin && st.tables >= wantTables) {
      event("BODY", "OK via tinymce-direct charsNoSpace=" + st.charsNoSpace + " tables=" + st.tables);
      return { path: "tinymce-direct", state: st, attempts: attempts };
    }
  } catch (e) {
    attempts.push("tinymce-direct-err:" + shortErr(e));
  }

  throw new StageError("body", "본문 입력 검증 실패 (charsNoSpace>=" + wantMin + ", tables>=" + wantTables + "): " + attempts.join(" | "), EXIT.ERROR);
}

function normCat(s) {
  return String(s || "")
    .replace(/[\s·•･・\-_/]/g, "")
    .toLowerCase();
}

// 카테고리 선택: #category-btn → #category-list 항목(또는 네이티브 select) → 요청값 없으면 categoryFallbacks 순서
async function selectCategory(page, category, fallbacks) {
  const wanted = [];
  if (category) wanted.push(category);
  for (const f of fallbacks || []) {
    if (f && wanted.indexOf(f) < 0) wanted.push(f);
  }
  if (!wanted.length) return "NO_CATEGORY_REQUESTED";
  const btn = await firstVisible(page, S.categoryButton, T(5000));
  if (!btn) return "CATEGORY_UI_NOT_FOUND";
  const before = (await btn.loc.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  await clickLoc(btn.loc, T(4000));
  await sleep(450);

  // 네이티브 <select> 인 경우
  const selHit = await firstVisible(page, S.categorySelect, 0);
  if (selHit) {
    try {
      const opts = await selHit.loc.evaluate((el) => Array.from(el.options || []).map((o) => ({ value: o.value, text: (o.textContent || "").trim() })));
      for (const w of wanted) {
        const hit = opts.find((o) => normCat(o.text) === normCat(w)) || opts.find((o) => normCat(o.text).includes(normCat(w)));
        if (hit) {
          await selHit.loc.selectOption(hit.value);
          await sleep(300);
          return "SELECTED:" + hit.text;
        }
      }
      await page.keyboard.press("Escape").catch(() => {});
      return "CATEGORY_NOT_FOUND";
    } catch (e) {}
  }

  // 커스텀 목록
  let listInfo = { selector: null, texts: [] };
  try {
    listInfo = await page.evaluate((sels) => {
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden";
      };
      for (const s of sels) {
        const els = Array.from(document.querySelectorAll(s)).filter(vis);
        if (els.length) return { selector: s, texts: els.map((e) => (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim()) };
      }
      return { selector: null, texts: [] };
    }, S.categoryItems);
  } catch (e) {}

  if (!listInfo.selector || !listInfo.texts.length) {
    await page.keyboard.press("Escape").catch(() => {});
    return "CATEGORY_NOT_FOUND";
  }
  for (const w of wanted) {
    let idx = listInfo.texts.findIndex((t) => normCat(t) === normCat(w));
    if (idx < 0) idx = listInfo.texts.findIndex((t) => normCat(t).includes(normCat(w)) && normCat(w).length >= 2);
    if (idx >= 0) {
      try {
        await page.locator(listInfo.selector).nth(idx).click({ timeout: T(4000) });
      } catch (e) {
        await page.evaluate(
          ({ s, i }) => {
            const els = Array.from(document.querySelectorAll(s));
            if (els[i]) els[i].click();
          },
          { s: listInfo.selector, i: idx }
        );
      }
      await sleep(400);
      return "SELECTED:" + listInfo.texts[idx];
    }
  }
  await page.keyboard.press("Escape").catch(() => {});
  return "CATEGORY_NOT_FOUND";
}

async function setTags(page, tags, maxTags) {
  const list = (tags || []).slice(0, maxTags || 10);
  let entered = 0;
  const beforeKeys = humanStats.keys;
  for (const tag of list) {
    const inp = await firstVisible(page, S.tagInput, T(2000));
    if (!inp) break;
    try {
      await inp.loc.click({ timeout: T(3000) });
    } catch (e) {}
    try {
      await inp.loc.fill("", { timeout: T(2000) });
    } catch (e) {}
    if (HUMAN_ON) {
      // 사람형: 태그도 1자씩 insertText + 랜덤 지연, 입력값이 정확한지 확인(불일치 시 fill 폴백)
      await humanTypeText(page, tag);
      let val = "";
      try {
        val = await inp.loc.inputValue();
      } catch (e) {}
      if (String(val).replace(/\s+/g, "") !== String(tag).replace(/\s+/g, "")) {
        humanStats.fallbacks += 1;
        event("HUMAN", "tag mismatch → fill fallback (" + tag + ")");
        try {
          await inp.loc.fill(tag, { timeout: T(2000) });
        } catch (e) {}
      }
      await humanSleep(140, 360);
    } else {
      try {
        await inp.loc.fill(tag, { timeout: T(2000) });
      } catch (e) {
        try {
          await page.keyboard.insertText(tag);
        } catch (e2) {}
      }
    }
    await sleep(150);
    try {
      await inp.loc.press("Enter", { timeout: T(2000) });
    } catch (e) {
      try {
        await page.keyboard.press("Enter");
      } catch (e2) {}
    }
    await sleep(250);
    if (HUMAN_ON) await humanSleep(220, 520);
    entered += 1;
  }
  if (HUMAN_ON) event("HUMAN", "tags entered=" + entered + "/" + list.length + " keys=" + (humanStats.keys - beforeKeys));
  let chips = 0;
  try {
    chips = await page.evaluate((sels) => {
      for (const s of sels) {
        const n = document.querySelectorAll(s).length;
        if (n) return n;
      }
      return 0;
    }, S.tagChips);
  } catch (e) {}
  event("TAGS", "requested=" + list.length + " entered=" + entered + " chips=" + chips);
  return { requested: list.length, entered: entered, chips: chips };
}

// '완료' 클릭 → 발행 설정 창 열림 대기
async function openPublishLayer(page) {
  const btn = await firstVisible(page, S.publishLayerBtn, T(8000));
  if (!btn) throw new StageError("publish", "'완료' 버튼(#publish-layer-btn)을 찾지 못했습니다.", EXIT.ERROR);
  event("PUBLISH", "clicking 완료 button (" + btn.selector + ")");
  await clickLoc(btn.loc, T(6000));
  const deadline = Date.now() + T(15000);
  while (Date.now() < deadline) {
    await sleep(300);
    const layer = await firstVisible(page, S.publishBtn, 0);
    if (layer) return true;
    // 완료 클릭 후 유효성 오류 메시지가 뜨면 즉시 중단
    const txt = await page.evaluate(() => (document.body ? document.body.innerText : "")).catch(() => "");
    if (/제목을\s*입력|내용을\s*입력|카테고리를\s*선택|태그는\s*최대|발행할\s*수\s*없/.test(txt)) {
      throw new StageError("publish", "완료 클릭 후 유효성 오류: " + String(txt).replace(/\s+/g, " ").slice(0, 160), EXIT.ERROR);
    }
  }
  throw new StageError("publish", "'완료' 버튼을 눌렀지만 발행 설정 창(#publish-btn)이 열리지 않았습니다.", EXIT.ERROR);
}

async function visibilityState(page) {
  try {
    return await page.evaluate(() => {
      const el = document.querySelector("#open20");
      if (!el) return null;
      if (el.tagName === "INPUT") return !!el.checked;
      if (el.getAttribute("aria-checked") === "true") return true;
      const lab = el.closest("label");
      if (lab) return /checked|active|selected|on\b/.test(String(lab.className || ""));
      return /checked|active|selected|on\b/.test(String(el.className || ""));
    });
  } catch (e) {
    return null;
  }
}

// 공개 범위를 직접 '공개'로 고르고 선택 상태를 확인한다 (기본값을 믿지 않음).
// 주의: 텍스트 '공개' 로 느슨하게 찾으면 '비공개' 라벨을 잘못 클릭할 수 있어 #open20 (또는 정확히 '공개'인 요소)만 쓴다.
async function setVisibilityPublic(page) {
  const clickRes = await page.evaluate(() => {
    const vis = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden";
    };
    let el = document.querySelector("#open20");
    let target = null;
    if (el) {
      target = el.closest("label") || document.querySelector("label[for='open20']") || el;
    } else {
      // id 가 다른 경우: 화면에 보이는 요소 중 텍스트가 정확히 '공개'(또는 '전체 공개')인 것만 고른다
      const nodes = Array.from(document.querySelectorAll("label, button, a, span, li"));
      for (const n of nodes) {
        if (!vis(n)) continue;
        const t = (n.innerText || n.textContent || "").replace(/\s+/g, " ").trim();
        if (t === "공개" || t === "전체 공개") {
          target = n;
          break;
        }
      }
    }
    if (!target) return { clicked: false, reason: "not-found" };
    try {
      if (target.tagName === "INPUT" && !vis(target)) target.click();
      else target.click();
    } catch (e) {
      return { clicked: false, reason: "click-error" };
    }
    return { clicked: true, via: el ? "open20" : "exact-text" };
  });
  if (!clickRes.clicked) return "PUBLIC_OPTION_NOT_FOUND";
  await sleep(300);
  let checked = await visibilityState(page);
  if (checked !== true) {
    // 한 번 더: 라디오 input 자체를 직접 클릭
    try {
      await page.evaluate(() => {
        const el = document.querySelector("#open20");
        if (el) el.click();
      });
      await sleep(250);
      checked = await visibilityState(page);
    } catch (e) {}
  }
  return checked === true ? "PUBLIC_OK" : checked === false ? "PUBLIC_NOT_SELECTED" : "PUBLIC_STATE_UNKNOWN";
}

// ------------------------------------------------------------------ RSS 확인

function decodeXml(s) {
  let out = String(s == null ? "" : s);
  const once = (x) =>
    x
      .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;|&#39;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/&mdash;/g, "—")
      .replace(/&ndash;/g, "–")
      .replace(/&middot;/g, "·")
      .replace(/&hellip;/g, "…")
      .replace(/&rarr;/g, "→")
      .replace(/&larr;/g, "←")
      .replace(/&times;/g, "×")
      .replace(/&lsquo;|&rsquo;/g, "'")
      .replace(/&ldquo;|&rdquo;/g, '"')
      .replace(/&amp;/g, "&");
  out = once(out);
  out = once(out); // 티스토리 RSS 제목은 &amp;mdash; 처럼 이중 이스케이프된 경우가 있다
  out = out.replace(/&[a-zA-Z][a-zA-Z0-9]{1,10};/g, " "); // 알 수 없는 개체 참조는 제거(제목 비교용)
  return out;
}

function normalizeTitle(s) {
  return String(s || "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
}

function extractLogNo(u) {
  const m = String(u || "").match(new RegExp("^https?://" + escapeRegExp(BLOG_HOST) + "/(\\d+)(?:[/?#]|$)"));
  return m ? m[1] : null;
}

function looksPublished(u) {
  const s = String(u || "");
  if (new RegExp("^https?://" + escapeRegExp(BLOG_HOST) + "/\\d+", "i").test(s)) return true;
  return false;
}

async function findTitleInRss(title) {
  const want = normalizeTitle(title);
  if (!want) return null;
  let xml = "";
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(URLS.rss, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) tistory-publisher/1.0" },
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
    const minLen = Math.min(want.length, 12);
    if (t === want || (t.length >= minLen && t.indexOf(want) >= 0) || (want.length >= minLen && want.indexOf(t) >= 0)) {
      const lm = it.match(/<link>([\s\S]*?)<\/link>/i) || it.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i);
      const rawLink = lm ? lm[1].replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "").trim() : "";
      const link = decodeXml(rawLink);
      const logNo = extractLogNo(link);
      const url = looksPublished(link) ? link : logNo ? "https://" + BLOG_HOST + "/" + logNo : link;
      return { title: t, url: url, logNo: logNo };
    }
  }
  return null;
}

// '공개 발행' 클릭 → RSS 에서 제목이 잡힐 때까지 확인
async function clickPublishAndWait(page, post) {
  const btn = await firstVisible(page, S.publishBtn, T(8000));
  if (!btn) throw new StageError("publish", "최종 발행 버튼(#publish-btn)을 찾지 못했습니다.", EXIT.ERROR);
  if (HUMAN_ON) {
    const rv = await humanSleep(1500, 3000);
    event("HUMAN", "publish wait=" + Math.round(rv) + "ms before 발행 버튼 클릭");
  }
  event("PUBLISH", "clicking final publish button (" + btn.selector + ")");
  await clickLoc(btn.loc, T(6000));
  const t0 = Date.now();
  const deadline = t0 + T(90000);
  let urlHit = "";
  let rssFound = null;
  while (Date.now() < deadline) {
    await sleep(1000);
    if (!rssFound && Date.now() - t0 >= T(1500)) {
      rssFound = await findTitleInRss(post.title);
      if (rssFound) {
        event("PUBLISH", "RSS 에서 발행 확인: " + rssFound.url);
        return { url: rssFound.url, logNo: rssFound.logNo, via: "rss" };
      }
    }
    if (!urlHit) {
      let u = "";
      try {
        u = page.url();
      } catch (e) {}
      if (/\/manage\/posts/i.test(u) || looksPublished(u)) {
        urlHit = u;
        event("PUBLISH", "result url detected: " + u);
      } else {
        const txt = await page.evaluate(() => (document.body ? document.body.innerText : "")).catch(() => "");
        if (/발행이?\s*완료|발행되었습니다|등록이\s*완료|등록되었습니다|글\s*보기|포스트\s*보기/.test(txt)) {
          const link = await page
            .evaluate(() => {
              const as = Array.from(document.querySelectorAll("a[href]"));
              for (const a of as) {
                const h = a.getAttribute("href") || "";
                if (/\d+\s*$/.test(h) && /tistory\.com/.test(h)) return a.href;
              }
              return "";
            })
            .catch(() => "");
          urlHit = link || u || "completed";
          event("PUBLISH", "completion text detected, url=" + urlHit);
        }
      }
    }
  }
  // 마지막 RSS 재확인
  rssFound = await findTitleInRss(post.title);
  if (rssFound) {
    event("PUBLISH", "RSS 에서 발행 확인(마지막 재확인): " + rssFound.url);
    return { url: rssFound.url, logNo: rssFound.logNo, via: "rss-after-timeout" };
  }
  if (urlHit && looksPublished(urlHit)) {
    event("WARN", "발행 페이지 이동은 확인됐지만 RSS 에 아직 제목이 없습니다: " + urlHit);
    return { url: urlHit, logNo: extractLogNo(urlHit), via: "url" };
  }
  if (urlHit && /\/manage\/posts/i.test(urlHit)) {
    // 발행 후 "관리 글 목록"으로 이동한 경우: 목록의 첫 글 링크를 찾아본다
    const link = await page
      .evaluate(() => {
        const as = Array.from(document.querySelectorAll("a[href]"));
        for (const a of as) {
          const abs = a.href || "";
          if (/^https?:\/\/[^/]*tistory\.com\/\d+(?:[/?#]|$)/.test(abs)) return abs;
        }
        return "";
      })
      .catch(() => "");
    if (link && looksPublished(link)) {
      event("PUBLISH", "관리 목록에서 글 링크 확인: " + link);
      return { url: link, logNo: extractLogNo(link), via: "manage-posts-link" };
    }
    event("WARN", "발행 후 관리 목록 이동은 확인됐지만 글 주소/RSS 제목은 아직 없습니다: " + urlHit);
    return { url: "", logNo: null, via: "manage-posts" };
  }
  if (urlHit === "completed") {
    throw new StageError("publish-wait", "발행 완료 문구는 봤지만 글 주소와 RSS 확인에 실패했습니다. logs\\diag-*.json 과 스크린샷을 확인해 주세요.", EXIT.UNCONFIRMED);
  }
  throw new StageError(
    "publish-wait",
    "발행 버튼을 눌렀지만 발행 완료(글 주소/RSS)를 확인하지 못했습니다. logs\\diag-*.json 과 스크린샷을 확인해 주세요.",
    EXIT.UNCONFIRMED
  );
}

// ------------------------------------------------------------------ 미리보기 점검 (dry-run)

async function probeEditorDom(page) {
  try {
    return await page.evaluate(
      (sel) => {
        const vis = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
        };
        const firstVis = (list) => {
          for (const s of list) {
            let els = [];
            try {
              els = Array.from(document.querySelectorAll(s));
            } catch (e) {
              continue;
            }
            if (els.some(vis)) return s;
          }
          return null;
        };
        const buttons = Array.from(document.querySelectorAll("button"))
          .filter(vis)
          .map((b) => (b.getAttribute("aria-label") || b.innerText || b.id || "").replace(/\s+/g, " ").trim())
          .filter(Boolean);
        const titleEl = document.querySelector("#post-title-inp");
        const cms = Array.from(document.querySelectorAll(".CodeMirror")).map((el) => ({ className: String(el.className || ""), visible: vis(el) }));
        return {
          titleSel: firstVis(sel.title),
          titleValue: titleEl ? String(titleEl.value || "").slice(0, 80) : null,
          modeBtnSel: firstVis(sel.modeButton),
          modeHtmlSel: firstVis(sel.modeHtml),
          modeBasicSel: firstVis(sel.modeBasic),
          tinyIframeSel: firstVis(sel.tinyIframe),
          tinyIframePresent: !!document.querySelector("#editor-tistory_ifr"),
          htmlCodeMirrorSel: firstVis(sel.htmlCodeMirror),
          htmlCodeMirrorPresent: !!document.querySelector(".CodeMirror.cm-s-tistory-html"),
          codemirrors: cms,
          categoryBtnSel: firstVis(sel.categoryButton),
          tagInputSel: firstVis(sel.tagInput),
          publishLayerBtnSel: firstVis(sel.publishLayerBtn),
          publishBtnSel: firstVis(sel.publishBtn),
          publishBtnPresent: !!document.querySelector("#publish-btn"),
          openPublicSel: firstVis(sel.openPublic),
          openPublicPresent: !!document.querySelector("#open20"),
          modeHtmlPresent: !!document.querySelector("#editor-mode-html-tistory, #editor-mode-html"),
          modeBasicPresent: !!document.querySelector("#editor-mode-kakao-tistory, #editor-mode-kakao"),
          toolbarButtons: Array.from(new Set(buttons)).slice(0, 80),
          fileInputCount: document.querySelectorAll('input[type="file"]').length,
          bodyTextSample: document.body ? (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 200) : "",
        };
      },
      { title: S.title, modeButton: S.modeButton, modeHtml: S.modeHtml, modeBasic: S.modeBasic, tinyIframe: S.tinyIframe, htmlCodeMirror: S.htmlCodeMirror, categoryButton: S.categoryButton, tagInput: S.tagInput, publishLayerBtn: S.publishLayerBtn, publishBtn: S.publishBtn, openPublic: S.openPublic }
    );
  } catch (e) {
    return { error: shortErr(e) };
  }
}

async function doDryRun(ctx, page, post, sel, args) {
  logHumanMode();
  const probe = await probeEditorDom(page);
  let rehearse = "";
  let bodySt = null;
  if (args.rehearse) {
    try {
      await fillTitle(page, post.title);
      const res = await fillBodyAndVerify(page, post);
      bodySt = res.state;
      const imgRes = await uploadPostImages(page, post);
      const st2 = await readTinyState(page);
      if (st2) bodySt = st2;
      const imgNote = " images=" + imgRes.total + "/" + (post.images.length) + " rep=" + (imgRes.rep ? "set" : "none") + " inserted=" + imgRes.inserted.length;
      if (HUMAN_ON) event("HUMAN", humanStatsLine("rehearse"));
      rehearse = " | rehearse=TITLE+BODY+IMAGES OK via=" + res.path + " charsNoSpace=" + res.state.charsNoSpace + " tables=" + res.state.tables + imgNote;
      event("DRY-RUN", "REHEARSE OK via=" + res.path + " state=" + JSON.stringify(res.state) + imgNote);
    } catch (e) {
      rehearse = " | rehearse=FAIL(" + shortErr(e) + ")";
      event("DRY-RUN", "REHEARSE FAIL: " + shortErr(e));
      try {
        await dumpDiag(ctx, e);
        ctx.diagDone = true;
      } catch (e2) {}
      await writeLastRun({ mode: "dry-run", outcome: "rehearse-failed", postId: post.entry.id, message: shortErr(e) });
      return e instanceof StageError ? e.exitCode : EXIT.ERROR;
    }
  }
  const stamp = fileStamp();
  const dumpDir = path.join(HOME_DIR, "logs", "dom-" + stamp);
  try {
    await fsp.mkdir(dumpDir, { recursive: true });
    const topHtml = await page.content().catch(() => "");
    await fsp.writeFile(path.join(dumpDir, "top.html"), String(topHtml || "").slice(0, 3000000), "utf8");
    await fsp.writeFile(
      path.join(dumpDir, "probe.json"),
      JSON.stringify({ time: isoKst(Date.now()), url: page.url(), postId: post.entry.id, eligible: !!sel.eligible, probe: probe, rehearseBody: bodySt }, null, 2),
      "utf8"
    );
    await page.screenshot({ path: path.join(dumpDir, "screen.png"), timeout: T(8000) }).catch(() => {});
  } catch (e) {
    event("WARN", "DOM 덤프 저장 중 오류: " + shortErr(e));
  }
  const summary =
    "DRY-RUN OK post=" +
    post.entry.id +
    (sel.eligible ? " (eligible now)" : " (preview — 아직 발행 시각 전)") +
    " | title=" +
    (probe.titleSel ? "OK" : "MISSING") +
    " modeBtn=" +
    (probe.modeBtnSel ? "OK" : "MISSING") +
    " htmlCM=" +
    (probe.htmlCodeMirrorSel ? "OK" : "-") +
    " tinyIframe=" +
    (probe.tinyIframePresent ? "OK" : "-") +
    " categoryBtn=" +
    (probe.categoryBtnSel ? "OK" : "MISSING") +
    " tagInput=" +
    (probe.tagInputSel ? "OK" : "MISSING") +
    " completeBtn=" +
    (probe.publishLayerBtnSel ? "OK" : "MISSING") +
    " publishBtn=" +
    (probe.publishBtnSel ? "OK" : "-") +
    " | chars=" +
    post.charsNoSpace +
    " tables=" +
    post.stats.tables +
    " images=" +
    (post.images ? post.images.length : 0) +
    " imgBtn=" +
    (probe && probe.toolbarButtons && probe.toolbarButtons.some((b) => /사진|이미지/.test(String(b))) ? "OK" : "?") +
    " fileInputs=" +
    (probe && probe.fileInputCount != null ? probe.fileInputCount : "?") +
    " | sandbox=" +
    (CHROMIUM_SANDBOX ? "on" : "off") +
    " | published=NO" +
    " | human=" + (HUMAN_ON ? "on" : "off") +
    rehearse +
    " | dump=" +
    dumpDir;
  event("DRY-RUN", summary);
  await writeLastRun({ mode: "dry-run", outcome: "ok", postId: post.entry.id, message: summary });
  return EXIT.OK;
}

// ------------------------------------------------------------------ 이미지 업로드 / 배치 (필수)

const IMAGE_CDN_RE = /(kakaocdn\.net|daumcdn\.net|tistorycdn\.com)/i;

function isUploadedImageSrc(src) {
  const s = String(src || "");
  if (!s || !IMAGE_CDN_RE.test(s)) return false;
  if (/tistory_admin/i.test(s)) return false; // 에디터 UI 아이콘
  if (/daumcdn\.net\/thumb/i.test(s)) return false; // 목록 썸네일
  return true;
}

async function readTinyImages(page) {
  const fr = await getTinyFrame(page);
  if (!fr) return [];
  try {
    return await fr.evaluate(() => {
      const b = document.querySelector("body#tinymce") || document.body;
      if (!b) return [];
      return Array.from(b.querySelectorAll("img")).map((im) => ({
        src: im.getAttribute("src") || "",
        alt: im.getAttribute("alt") || "",
        rep: im.getAttribute("data-representative") === "1" || /representative|is-rep/i.test(String(im.className || "")),
      }));
    });
  } catch (e) {
    return [];
  }
}

async function tinyImageStats(page) {
  const all = await readTinyImages(page);
  const cdnImages = all.filter((x) => isUploadedImageSrc(x.src));
  return { all: all.length, cdn: cdnImages.length, images: all, cdnImages: cdnImages };
}

async function findFileInput(page) {
  for (const sel of S.fileInputs) {
    try {
      const loc = page.locator(sel).first();
      if ((await loc.count()) > 0) return { loc: loc, selector: sel };
    } catch (e) {}
  }
  return null;
}

// TinyMCE 본문에서 위치(position)에 해당하는 앵커를 찾아 커서를 접어 둔다.
//   start · end · before-h2:텍스트 · after-h2:텍스트 · before-h3:텍스트 · after-table:N · before-p:텍스트 · after-p:텍스트
async function setTinyCaretAtAnchor(page, position) {
  const fr = await getTinyFrame(page);
  if (!fr) return { ok: false, reason: "no-tiny-frame" };
  try {
    return await fr.evaluate((pos) => {
      const b = document.querySelector("body#tinymce") || document.body;
      if (!b) return { ok: false, reason: "no-body" };
      const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
      let anchor = null;
      let after = false;
      let reason = "";
      if (pos === "start") anchor = b.firstChild;
      else if (pos === "end") {
        anchor = b.lastChild;
        after = true;
      } else if (/^(before|after)-(h2|h3):/.test(pos)) {
        const m = pos.match(/^(before|after)-(h2|h3):(.*)$/);
        const want = norm(m[3]);
        anchor = Array.from(b.querySelectorAll(m[2].toUpperCase())).find((h) => norm(h.textContent).indexOf(want) >= 0) || null;
        after = m[1] === "after";
        if (!anchor) reason = "heading-not-found:" + want.slice(0, 30);
      } else if (/^after-table:\d+$/.test(pos)) {
        const n = Number(pos.split(":")[1]);
        anchor = b.querySelectorAll("table")[n - 1] || null;
        after = true;
        if (!anchor) reason = "table-not-found:" + n;
      } else if (/^(before|after)-p:/.test(pos)) {
        const m = pos.match(/^(before|after)-p:(.*)$/);
        const want = norm(m[2]);
        anchor = Array.from(b.querySelectorAll("p")).find((x) => norm(x.textContent).indexOf(want) >= 0) || null;
        after = m[1] === "after";
        if (!anchor) reason = "paragraph-not-found:" + want.slice(0, 30);
      } else {
        reason = "unknown-position";
      }
      if (!anchor) return { ok: false, reason: reason || "anchor-not-found" };
      try {
        b.focus();
      } catch (e) {}
      const doc = b.ownerDocument;
      const rng = doc.createRange();
      if (after) rng.setStartAfter(anchor);
      else rng.setStartBefore(anchor);
      rng.collapse(true);
      const sel = doc.defaultView.getSelection();
      sel.removeAllRanges();
      sel.addRange(rng);
      return { ok: true, tag: String(anchor.tagName || "") };
    }, position);
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

// 이미지 업로드 트리거: ① 툴바 '사진' 버튼 → file chooser / ② 메뉴 항목 → file chooser / ③ 숨은 input[type=file] 직접 지정
async function triggerImageUpload(page, absFile) {
  const btn = await firstVisible(page, S.imageButtons, T(3000));
  if (btn) {
    const fcP = page.waitForEvent("filechooser", { timeout: T(6000) }).catch(() => null);
    await clickLoc(btn.loc, T(4000));
    const fc = await fcP;
    if (fc) {
      await fc.setFiles(absFile);
      return { ok: true, via: "toolbar-filechooser", button: btn.selector };
    }
    const item = await firstVisible(page, S.imageMenuItems, T(1200));
    if (item) {
      const fc2P = page.waitForEvent("filechooser", { timeout: T(6000) }).catch(() => null);
      await clickLoc(item.loc, T(4000));
      const fc2 = await fc2P;
      if (fc2) {
        await fc2.setFiles(absFile);
        return { ok: true, via: "menu-filechooser", item: item.selector };
      }
    }
    const inpHit = await findFileInput(page);
    if (inpHit) {
      try {
        await inpHit.loc.setInputFiles(absFile, { timeout: T(8000) });
        return { ok: true, via: "toolbar-input", input: inpHit.selector };
      } catch (e) {}
    }
  }
  const direct = await findFileInput(page);
  if (direct) {
    try {
      await direct.loc.setInputFiles(absFile, { timeout: T(8000) });
      return { ok: true, via: "direct-input", input: direct.selector };
    } catch (e) {}
  }
  return { ok: false, via: "none" };
}

async function waitForNewTinyImage(page, beforeSrcs, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || T(30000));
  const seen = new Set(beforeSrcs || []);
  for (;;) {
    const st = await tinyImageStats(page);
    const fresh = st.cdnImages.find((x) => x.src && !seen.has(x.src));
    if (fresh) return fresh;
    if (Date.now() >= deadline) return null;
    await sleep(350);
  }
}

// 업로드된 이미지를 앵커 위치로 옮기고 alt 를 설정한다 (Tistory 가 넣은 래퍼 figure/p 는 그대로 유지).
async function placeUploadedImageAtAnchor(page, src, position, alt) {
  const fr = await getTinyFrame(page);
  if (!fr) return { ok: false, reason: "no-tiny-frame" };
  try {
    return await fr.evaluate(
      ({ src, pos, alt }) => {
        const b = document.querySelector("body#tinymce") || document.body;
        if (!b) return { ok: false, reason: "no-body" };
        const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
        const img = Array.from(b.querySelectorAll("img")).find((i) => (i.getAttribute("src") || "") === src);
        if (!img) return { ok: false, reason: "img-not-found" };
        img.setAttribute("alt", alt);
        img.removeAttribute("data-tistory-rep-target");
        // 이 이미지만 담고 있는 블록(래퍼) 찾기: figure / p / div (img 1개 + 텍스트 없음)
        let block = img;
        let cur = img.parentElement;
        while (cur && cur !== b) {
          const imgs = cur.querySelectorAll("img").length;
          const txt = norm(cur.textContent || "");
          if (imgs === 1 && txt === "") block = cur;
          else break;
          cur = cur.parentElement;
        }
        let anchor = null;
        let after = false;
        let reason = "";
        if (pos === "start") anchor = b.firstChild;
        else if (pos === "end") {
          anchor = b.lastChild;
          after = true;
        } else if (/^(before|after)-(h2|h3):/.test(pos)) {
          const m = pos.match(/^(before|after)-(h2|h3):(.*)$/);
          const want = norm(m[3]);
          anchor = Array.from(b.querySelectorAll(m[2].toUpperCase())).find((h) => norm(h.textContent).indexOf(want) >= 0) || null;
          after = m[1] === "after";
          if (!anchor) reason = "heading-not-found";
        } else if (/^after-table:\d+$/.test(pos)) {
          const n = Number(pos.split(":")[1]);
          anchor = b.querySelectorAll("table")[n - 1] || null;
          after = true;
          if (!anchor) reason = "table-not-found";
        } else if (/^(before|after)-p:/.test(pos)) {
          const m = pos.match(/^(before|after)-p:(.*)$/);
          const want = norm(m[2]);
          anchor = Array.from(b.querySelectorAll("p")).find((x) => norm(x.textContent).indexOf(want) >= 0) || null;
          after = m[1] === "after";
          if (!anchor) reason = "paragraph-not-found";
        } else {
          reason = "unknown-position";
        }
        if (!anchor) return { ok: false, reason: reason || "anchor-not-found" };
        if (anchor === block) return { ok: true, moved: false, tag: String(block.tagName || "") };
        if (block.parentNode) block.parentNode.removeChild(block);
        if (after) anchor.parentNode.insertBefore(block, anchor.nextSibling);
        else anchor.parentNode.insertBefore(block, anchor);
        try {
          b.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
        } catch (e) {}
        return { ok: true, moved: true, tag: String(block.tagName || "") };
      },
      { src, pos: position, alt }
    );
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

// 첫 이미지를 대표이미지로 지정한다 (에디터에 '대표' 버튼이 있을 때만 — 없으면 경고 로그 후 계속).
async function markRepresentative(page, src) {
  const fr = await getTinyFrame(page);
  if (!fr) return { ok: false, reason: "no-tiny-frame" };
  try {
    const clicked = await fr.evaluate((s) => {
      const b = document.querySelector("body#tinymce") || document.body;
      const img = b ? Array.from(b.querySelectorAll("img")).find((i) => (i.getAttribute("src") || "") === s) : null;
      if (!img) return false;
      img.setAttribute("data-tistory-rep-target", "1");
      try {
        img.scrollIntoView({ block: "center" });
      } catch (e) {}
      try {
        img.click();
      } catch (e) {}
      return true;
    }, src);
    if (!clicked) return { ok: false, reason: "img-not-clicked" };
    await sleep(400);
    const btn = await firstVisible(page, S.repButtons, T(2000));
    if (!btn) return { ok: false, reason: "rep-button-not-found" };
    await clickLoc(btn.loc, T(4000));
    await sleep(400);
    const rep = await fr.evaluate(() => {
      const b = document.querySelector("body#tinymce") || document.body;
      if (!b) return "";
      Array.from(b.querySelectorAll("img[data-tistory-rep-target]")).forEach((x) => x.removeAttribute("data-tistory-rep-target"));
      const el = b.querySelector('img[data-representative="1"]');
      return el ? el.getAttribute("src") || "" : "";
    });
    return { ok: !!rep, reason: rep ? "" : "not-verified", src: rep };
  } catch (e) {
    return { ok: false, reason: shortErr(e) };
  }
}

// post.images[] 를 TinyMCE 본문에 업로드·배치한다. (앞에서부터 순서대로, alt 가 이미 있는 이미지는 건너뜀)
async function uploadPostImages(page, post) {
  const specs = Array.isArray(post.images) ? post.images : [];
  if (!specs.length) {
    if (ALLOW_NO_IMAGES) {
      event("IMAGES", "SKIP: 이미지 0개 (--allow-no-images) post=" + post.entry.id);
      return { ok: true, inserted: [], total: 0, skipped: true, rep: false };
    }
    throw new StageError("images", "IMAGES_REQUIRED: images 가 비어 있는 글은 발행하지 않습니다: " + post.entry.id, EXIT.IMAGES);
  }
  try {
    await switchMode(page, "basic");
  } catch (e) {}
  await sleep(300);
  const before = await tinyImageStats(page);
  const existingAlts = new Set(before.cdnImages.map((x) => String(x.alt || "").trim()).filter(Boolean));
  const inserted = [];
  let repDone = before.cdnImages.some((x) => x.rep);
  if (HUMAN_ON) await humanSleep(800, 1600);

  for (let si = 0; si < specs.length; si++) {
    const spec = specs[si];
    if (existingAlts.has(spec.alt.trim())) {
      event("IMAGES", "SKIP existing alt: " + spec.file);
      continue;
    }
    const abs = path.join(post.dir, spec.file);
    const caret = await setTinyCaretAtAnchor(page, spec.position);
    if (!caret.ok) event("WARN", "이미지 앵커를 찾지 못했습니다(" + spec.position + "): " + caret.reason + " — 업로드 위치에 배치");
    await sleep(200);
    const listBefore = (await tinyImageStats(page)).cdnImages.map((x) => x.src);
    const up = await triggerImageUpload(page, abs);
    if (!up.ok) {
      throw new StageError("images", "이미지 업로드 실패(" + spec.file + "): 툴바 사진 버튼/파일 입력(input[type=file])을 찾지 못했습니다.", EXIT.ERROR);
    }
    const fresh = await waitForNewTinyImage(page, listBefore, T(45000));
    if (!fresh) {
      throw new StageError("images", "이미지 업로드 후 새 CDN 이미지(kakaocdn/daumcdn/tistorycdn)가 나타나지 않았습니다: " + spec.file + " (via=" + up.via + ")", EXIT.ERROR);
    }
    const placed = await placeUploadedImageAtAnchor(page, fresh.src, spec.position, spec.alt);
    if (!placed.ok) event("WARN", "이미지 배치 경고(" + spec.file + "): " + placed.reason + " — 업로드된 위치 유지");
    if (!repDone) {
      const rep = await markRepresentative(page, fresh.src);
      if (rep.ok) {
        repDone = true;
        event("IMAGES", "REP OK: " + spec.file);
      } else {
        event("IMAGES", "REP_SKIP: 대표이미지 버튼 없음/검증 실패 (" + rep.reason + ") — 첫 이미지로 계속");
      }
    }
    inserted.push({ file: spec.file, alt: spec.alt, position: spec.position, src: fresh.src, via: up.via, placed: !!placed.ok });
    event("IMAGES", "UPLOADED " + spec.file + " via=" + up.via + " placed=" + placed.ok + " tag=" + placed.tag + " src=" + String(fresh.src).slice(0, 90));
    await sleep(400);
    if (HUMAN_ON) {
      humanStats.images += 1;
      await humanMicroScroll(page);
      if (si < specs.length - 1) await humanSleep(HUMAN_CFG.image[0], HUMAN_CFG.image[1]); // 이미지 삽입 사이 1.5~3.0s
    }
  }

  if (HUMAN_ON) event("HUMAN", "images uploaded=" + inserted.length + "/" + specs.length);

  const after = await tinyImageStats(page);
  const missingAlt = inserted.filter((x) => !after.cdnImages.some((y) => String(y.alt || "").trim() === x.alt.trim()));
  if (after.cdn < specs.length || missingAlt.length) {
    throw new StageError(
      "images",
      "이미지 검증 실패: TinyMCE 업로드 이미지 " + after.cdn + "개 / 기대 " + specs.length + "개" +
        (missingAlt.length ? " (alt 미확인: " + missingAlt.map((x) => x.file).join(",") + ")" : ""),
      EXIT.ERROR
    );
  }
  const repNow = after.cdnImages.some((x) => x.rep);
  event("IMAGES", "OK count=" + after.cdn + "/" + specs.length + " rep=" + (repNow ? "set" : "none"));
  return { ok: true, inserted: inserted, total: after.cdn, rep: repNow };
}

// ------------------------------------------------------------------ 실제 발행

async function doLive(ctx, page, post, queue, state, nowMs) {
  logHumanMode();
  await fillTitle(page, post.title);
  const bodyRes = await fillBodyAndVerify(page, post);
  const imgRes = await uploadPostImages(page, post);

  const catFallbacks = queue && queue.defaults && Array.isArray(queue.defaults.categoryFallbacks) ? queue.defaults.categoryFallbacks : null;
  const catResult = await selectCategory(page, post.category, catFallbacks);
  event("CATEGORY", "result=" + catResult + " requested=" + (post.category || "(none)"));
  const tagRes = await setTags(page, post.tags, maxTagsFor(queue));

  if (await detectCaptcha(page)) {
    throw new StageError("captcha", "CAPTCHA_DETECTED: 보안문자가 감지되어 발행을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
  }

  // 발행 전 검증: 제목 + 본문 길이/표 개수
  const titleHit = await firstVisible(page, S.title, T(3000));
  let titleNow = "";
  try {
    titleNow = titleHit ? await titleHit.loc.inputValue() : "";
  } catch (e) {}
  if (normalizeTitle(titleNow) !== normalizeTitle(post.title)) {
    throw new StageError("verify", "발행 전 검증 실패: 제목 입력값이 원고와 다릅니다 (now=" + String(titleNow).slice(0, 60) + ")", EXIT.ERROR);
  }
  const exp = post.entry.expected || post.doc.expected || {};
  const wantChars = Number(exp.charsNoSpace) || post.charsNoSpace || MIN_CHARS_NO_SPACE;
  const wantMin = Math.max(300, Math.round(wantChars * 0.9));
  const wantTables = Math.max(1, Number(exp.tables) || post.stats.tables || 1);
  const st = (await readBodyState(page)) || bodyRes.state;
  if (!st || st.charsNoSpace < wantMin) {
    throw new StageError("verify", "발행 전 검증 실패: 본문 길이 " + (st ? st.charsNoSpace : "?") + " < " + wantMin, EXIT.ERROR);
  }
  if (st.tables != null && st.tables < wantTables) {
    throw new StageError("verify", "발행 전 검증 실패: 표 " + st.tables + "개 < 기대 " + wantTables + "개", EXIT.ERROR);
  }
  const imgNow = await tinyImageStats(page);
  const wantImgs = post.images.length;
  if (wantImgs > 0 && imgNow.cdn < wantImgs) {
    throw new StageError("verify", "발행 전 검증 실패: 업로드 이미지 " + imgNow.cdn + "개 < 기대 " + wantImgs + "개", EXIT.ERROR);
  }
  event("VERIFY", "pre-publish title=OK body=" + JSON.stringify(st) + " via=" + bodyRes.path + " images=" + imgNow.cdn + "/" + wantImgs + " category=" + catResult + " tags=" + JSON.stringify(tagRes));
  if (HUMAN_ON) event("HUMAN", humanStatsLine("done"));

  // 사람형: 발행 전 최종 검토 대기 (2.0~4.0s) — 완료 버튼 누르기 전 화면을 한 번 더 훑는다
  if (HUMAN_ON) {
    const rv = await humanSleep(HUMAN_CFG.review[0], HUMAN_CFG.review[1]);
    event("HUMAN", "review wait=" + Math.round(rv) + "ms before 완료");
  }

  const pendingFile = path.join(HOME_DIR, "logs", "pending-publish.json");
  await writeJsonAtomic(pendingFile, { id: post.entry.id, title: post.title, startedAt: isoKst(Date.now()) });

  await openPublishLayer(page);
  const visRes = await setVisibilityPublic(page);
  event("VISIBILITY", "public=" + visRes);
  if (visRes === "PUBLIC_NOT_SELECTED" || visRes === "PUBLIC_OPTION_NOT_FOUND") {
    throw new StageError("publish", "공개 범위를 '공개'로 선택하지 못했습니다 (" + visRes + ") — 비공개/보호로 발행되지 않도록 중단합니다.", EXIT.ERROR);
  }
  try {
    await fsp.mkdir(path.join(HOME_DIR, "logs"), { recursive: true });
    await page.screenshot({ path: path.join(HOME_DIR, "logs", "prepublish-" + post.entry.id + "-" + fileStamp() + ".png"), timeout: T(8000) });
  } catch (e) {}

  const res = await clickPublishAndWait(page, post);

  // TISTORY_FAKE_NOW(테스트) 이 있으면 발행 시각도 그 시각 기준으로 기록해 모의 테스트를 시계 독립적으로 만든다.
  const nowIso = isoKst(nowMs || Date.now());
  const url = res.url && /^https?:/i.test(res.url) ? res.url : "";
  state.published = (state.published || []).filter((p) => p.id !== post.entry.id);
  state.published.push({
    id: post.entry.id,
    title: post.title,
    url: url,
    logNo: res.logNo || extractLogNo(url) || null,
    publishedAt: nowIso,
    via: res.via || "ui",
    images: imgNow.cdn,
  });
  state.lastPublishedAt = nowIso;
  state.blogHost = BLOG_HOST;
  await saveState(state);
  await fsp.rm(pendingFile, { force: true }).catch(() => {});
  try {
    await page.screenshot({ path: path.join(HOME_DIR, "logs", "published-" + post.entry.id + "-" + fileStamp() + ".png"), timeout: T(8000) });
  } catch (e) {}
  const saved = await saveSessionCookies(ctx.context);
  event("PUBLISHED", "OK id=" + post.entry.id + " url=" + (url || "(url pending)") + " via=" + (res.via || "ui") + " cookiesSaved=" + saved.saved);
  await writeLastRun({ mode: "live", outcome: "published", postId: post.entry.id, url: url, message: "published " + post.entry.id + " → " + (url || "(url pending)") });
  return EXIT.OK;
}

// ------------------------------------------------------------------ 발행 직전 중단 복구

async function handlePending(queue, state) {
  const pendingFile = path.join(HOME_DIR, "logs", "pending-publish.json");
  let raw = null;
  try {
    raw = await fsp.readFile(pendingFile, "utf8");
  } catch (e) {
    return false;
  }
  let p = null;
  try {
    p = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (e) {}
  const id = p && p.id ? String(p.id) : null;
  if (!id) {
    await fsp.rm(pendingFile, { force: true }).catch(() => {});
    return false;
  }
  if ((state.published || []).some((x) => x.id === id)) {
    event("PENDING", "이미 state 에 기록된 글입니다 → 잠금 파일 정리 (" + id + ")");
    await fsp.rm(pendingFile, { force: true }).catch(() => {});
    return false;
  }
  event("PENDING", "이전 실행이 발행 도중 끝났습니다: id=" + id + " startedAt=" + (p.startedAt || "?") + " — RSS 로 결과를 확인합니다.");
  const title = p.title || ((queue.posts || []).find((x) => x.id === id) || {}).title || "";
  const found = await findTitleInRss(title);
  if (found) {
    const nowIso = isoKst(Date.now());
    const url = found.url || (found.logNo ? "https://" + BLOG_HOST + "/" + found.logNo : "");
    state.published = state.published || [];
    state.published.push({
      id: id,
      title: title,
      url: url,
      logNo: found.logNo || null,
      publishedAt: p.startedAt || nowIso,
      recoveredAt: nowIso,
      via: "rss-recovery",
    });
    state.lastPublishedAt = p.startedAt || nowIso;
    await saveState(state);
    await fsp.rm(pendingFile, { force: true }).catch(() => {});
    event("PENDING", "RECOVERED: RSS 에서 발행 확인 → " + url);
    return true;
  }
  throw new StageError(
    "pending",
    "MANUAL_CHECK: 이전 실행이 '" + id + "' 발행을 시도한 기록(logs\\pending-publish.json)이 있지만 RSS 에서 확인되지 않았습니다. 중복 발행을 막기 위해 자동 발행을 멈춥니다. 티스토리 블로그(" + BLOG_HOST + ")에 직접 로그인해 글이 올라갔는지 확인한 뒤 logs\\pending-publish.json 과 state.json 을 정리해 주세요.",
    EXIT.UNCONFIRMED
  );
}

// ------------------------------------------------------------------ 진단 덤프

async function dumpDiag(ctx, err) {
  const stamp = fileStamp();
  const dir = path.join(HOME_DIR, "logs");
  const out = {
    time: isoKst(Date.now()),
    stage: err.stage || null,
    exitCode: err.exitCode || 1,
    mode: ctx.mode || null,
    postId: ctx.postId || null,
    message: String(err.message || err),
  };
  try {
    if (ctx.page) {
      out.urls = [ctx.page.url()].concat(ctx.page.frames().map((f) => f.url()));
    }
  } catch (e) {}
  try {
    if (ctx.page) {
      out.page = await ctx.page.evaluate(() => {
        const vis = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
        };
        const tEl = document.querySelector("#post-title-inp");
        return {
          titleValue: tEl ? String(tEl.value || "").slice(0, 120) : null,
          buttons: Array.from(document.querySelectorAll("button"))
            .filter(vis)
            .map((b) => (b.getAttribute("aria-label") || b.innerText || b.id || "").replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .slice(0, 80),
          bodyTextSample: document.body ? (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 600) : "",
        };
      });
    }
  } catch (e) {}
  try {
    const fr = ctx.page ? await getTinyFrame(ctx.page) : null;
    if (fr) {
      out.tiny = await fr.evaluate(() => {
        const b = document.querySelector("body#tinymce") || document.body;
        return {
          textSample: b ? (b.innerText || "").replace(/\s+/g, " ").slice(0, 400) : "",
          tables: b ? b.querySelectorAll("table").length : 0,
          imgs: b ? b.querySelectorAll("img").length : 0,
          chars: b ? (b.innerText || "").replace(/\s+/g, "").length : 0,
        };
      });
    }
  } catch (e) {}
  try {
    if (ctx.page) {
      const shot = path.join(dir, "error-" + stamp + ".png");
      await ctx.page.screenshot({ path: shot, fullPage: false, timeout: 8000 });
      out.screenshot = shot;
    }
  } catch (e) {}
  const file = path.join(dir, "diag-" + stamp + ".json");
  try {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(file, JSON.stringify(out, null, 2), "utf8");
    event("DIAG", "saved " + file);
  } catch (e) {}
}

// ------------------------------------------------------------------ 기존 글 이미지 보완 (--update-log=<번호>)

// 라이브 글 HTML 에서 본문 영역만 잘라 업로드 이미지(kakaocdn/dna, tistorycdn) URL 목록을 센다.
//   - 목록 썸네일(img*.daumcdn.net/thumb), 에디터/관리 아이콘(tistory_admin)은 제외한다.
function countLiveArticleImages(html) {
  const s = String(html || "");
  let seg = s;
  const i = s.search(/tt_article_useless_p_margin/);
  if (i >= 0) {
    let rest = s.slice(i);
    const ends = [rest.search(/class="container_postbtn"/), rest.search(/id="comment"/), rest.search(/<footer[\s>]/i), rest.search(/<\/article>/i)].filter((x) => x > 200);
    if (ends.length) rest = rest.slice(0, Math.min.apply(null, ends));
    seg = rest;
  }
  const out = [];
  const re = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(seg))) {
    const src = decodeEntities(m[1]);
    if (/kakaocdn\.net\/dna|tistorycdn\.com/i.test(src) && !/daumcdn\.net\/thumb|tistory_admin/i.test(src)) out.push(src);
  }
  return out;
}

async function fetchLiveHtml(url) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) tistory-publisher/1.0", "Cache-Control": "no-cache" },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, status: res.status, html: "", error: "HTTP " + res.status };
    return { ok: true, status: res.status, html: await res.text() };
  } catch (e) {
    return { ok: false, status: 0, html: "", error: shortErr(e) };
  }
}

async function verifyLiveImages(url, expected, timeoutMs) {
  const deadline = Date.now() + (timeoutMs == null ? T(45000) : timeoutMs);
  let found = 0;
  let imgs = [];
  let lastErr = "";
  for (;;) {
    const r = await fetchLiveHtml(url + (url.indexOf("?") >= 0 ? "&" : "?") + "_ts=" + Date.now());
    if (r.ok) {
      imgs = countLiveArticleImages(r.html);
      found = imgs.length;
      if (found >= expected) return { ok: true, found: found, images: imgs };
    } else {
      lastErr = r.error || "fetch failed";
    }
    if (Date.now() >= deadline) return { ok: false, found: found, images: imgs, error: lastErr };
    await sleep(2500);
  }
}

async function gotoEditPage(page, logNo) {
  await page.goto(editUrlFor(logNo), { waitUntil: "domcontentloaded", timeout: T(60000) });
  await sleep(800);
  if (isLoginUrl(page.url())) return { ok: false, login: true, url: page.url() };
  let hasTitle = await firstVisible(page, S.title, T(4000));
  if (!hasTitle) {
    const fb = editUrlFallbackFor(logNo);
    if (fb && fb !== editUrlFor(logNo)) {
      event("UPDATE-LOG", "편집 주소에서 제목칸을 찾지 못해 fallback 시도: " + fb);
      try {
        await page.goto(fb, { waitUntil: "domcontentloaded", timeout: T(60000) });
        await sleep(800);
      } catch (e) {}
      if (isLoginUrl(page.url())) return { ok: false, login: true, url: page.url() };
    }
  }
  return { ok: true, login: false, url: page.url() };
}

function matchPostByTitle(queue, title) {
  const want = normalizeTitle(title);
  if (!want) return null;
  for (const p of queue.posts || []) {
    const t = normalizeTitle(p.title || "");
    if (!t) continue;
    const minLen = Math.min(t.length, want.length, 12);
    if (t === want || (t.length >= minLen && want.indexOf(t) >= 0) || (want.length >= minLen && t.indexOf(want) >= 0)) return p;
  }
  return null;
}

async function doUpdateLog(ctx, args, queue, state, nowMs) {
  logHumanMode();
  const logNo = String(args.updateLog || "").replace(/[^0-9]/g, "");
  if (!logNo) throw new StageError("update-log", "--update-log 에 글 번호가 필요합니다 (예: --update-log=102)", EXIT.ERROR);
  const liveUrl = livePostUrlFor(logNo);
  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    attachDialogHandler(page);
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    const loginInfo = await ensureLoggedIn(context, page);
    event("LOGIN", "OK blogHost=" + BLOG_HOST + " via=" + loginInfo.via);

    let g = await gotoEditPage(page, logNo);
    if (g.login) {
      await waitForInteractiveLogin(context, page, "편집 화면이 로그인 페이지로 이동");
      g = await gotoEditPage(page, logNo);
      if (g.login) throw new StageError("login", "LOGIN_REQUIRED: 편집 화면이 로그인 페이지로 이동했습니다. --login 을 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    const cap = await detectCaptcha(page);
    if (cap) throw new StageError("captcha", "CAPTCHA_DETECTED: " + cap + " — 수정을 중단했습니다.", EXIT.CAPTCHA);
    const ed = await waitForEditor(page, ctx);
    event("EDITOR", "ready(update-log) surface=" + ed.surface + " titleSel=" + ed.titleSelector + " url=" + page.url());

    // 편집 화면의 제목을 읽어 어떤 원고인지 확인한다 (다른 글을 잘못 수정하지 않기 위한 가드).
    let titleNow = "";
    try {
      const tHit = await firstVisible(page, S.title, T(3000));
      titleNow = tHit ? String(await tHit.loc.inputValue()) : "";
    } catch (e) {}
    let entry = null;
    if (args.post) entry = (queue.posts || []).find((p) => p.id === args.post) || null;
    if (!entry) entry = matchPostByTitle(queue, titleNow);
    if (!entry) {
      const st0 = (state.published || []).find((x) => String(x.logNo || "") === logNo);
      if (st0) entry = (queue.posts || []).find((p) => p.id === st0.id) || null;
    }
    if (!entry) {
      throw new StageError("update-log", "UPDATE-LOG 중단: 편집 화면 제목(" + titleNow.slice(0, 70) + ")이 큐의 어떤 원고와도 일치하지 않습니다.", EXIT.ERROR);
    }
    if (normalizeTitle(titleNow) !== normalizeTitle(entry.title)) {
      throw new StageError(
        "update-log",
        "UPDATE-LOG 중단: 편집 화면 제목이 원고와 다릅니다.\n  편집 화면: " + titleNow.slice(0, 90) + "\n  원고 제목: " + String(entry.title).slice(0, 90),
        EXIT.ERROR
      );
    }
    const post = await loadPost(entry, queue);
    const specs = post.images || [];
    // 편집 화면이 HTML 모드로 열렸다면 기본모드(TinyMCE)로 전환한 뒤 기존 이미지를 센다.
    try {
      await switchMode(page, "basic");
    } catch (e) {}
    await sleep(400);
    const before = await tinyImageStats(page);
    const existingCdn = before.cdn;
    event("UPDATE-LOG", "log=" + logNo + " post=" + entry.id + " title=OK existingImages=" + existingCdn + " expectedImages=" + specs.length + " rep=" + (before.cdnImages.some((x) => x.rep) ? "set" : "none"));

    // 멱등성: 이미 기대 개수 이상의 본문 이미지가 있으면 아무것도 하지 않는다.
    if (specs.length > 0 && existingCdn >= specs.length) {
      const msg = "SKIP: UPDATE-LOG ALREADY_HAS_IMAGES — /" + logNo + " 본문에 이미 " + existingCdn + "개 이미지가 있습니다 (기대 " + specs.length + "개)";
      event("UPDATE-LOG", msg);
      console.log(msg);
      await writeLastRun({ mode: "update-log", outcome: "skip", postId: entry.id, url: liveUrl, message: msg });
      return EXIT.OK;
    }

    if (args.dryRun) {
      const probe = await probeEditorDom(page);
      const dumpDir = path.join(HOME_DIR, "logs", "dom-" + fileStamp());
      try {
        await fsp.mkdir(dumpDir, { recursive: true });
        await fsp.writeFile(
          path.join(dumpDir, "probe.json"),
          JSON.stringify({ time: isoKst(Date.now()), mode: "update-log", logNo: logNo, postId: entry.id, existingImages: existingCdn, expectedImages: specs.length, imageSpecs: specs.map((x) => ({ file: x.file, alt: x.alt, position: x.position })), probe: probe }, null, 2),
          "utf8"
        );
        await page.screenshot({ path: path.join(dumpDir, "screen.png"), timeout: T(8000) }).catch(() => {});
      } catch (e) {}
      const summary =
        "UPDATE-LOG DRY-RUN OK log=" + logNo + " post=" + entry.id +
        " | title=OK existingImages=" + existingCdn + " expectedImages=" + specs.length +
        " wouldInsert=" + Math.max(0, specs.length - existingCdn) +
        " | chars=" + post.charsNoSpace + " tables=" + post.stats.tables +
        " | imgBtn=" + (probe && Array.isArray(probe.toolbarButtons) && probe.toolbarButtons.some((b) => /사진|이미지/.test(String(b))) ? "OK" : "none") +
        " fileInputs=" + (probe && probe.fileInputCount != null ? probe.fileInputCount : "?") +
        " | published=NO | dump=" + dumpDir;
      event("UPDATE-LOG", summary);
      await writeLastRun({ mode: "update-log", outcome: "dry-run", postId: entry.id, url: liveUrl, message: summary });
      console.log(summary);
      return EXIT.OK;
    }

    // 빠진 이미지를 업로드·배치한다 (기존 alt 와 같은 이미지는 건너뜀).
    const upload = await uploadPostImages(page, post);
    event("UPDATE-LOG", "images inserted=" + upload.inserted.length + " total=" + upload.total + "/" + specs.length + " rep=" + (upload.rep ? "set" : "none"));

    // 저장: 완료 → 공개 → 수정/발행
    await openPublishLayer(page);
    const visRes = await setVisibilityPublic(page);
    event("VISIBILITY", "public=" + visRes + " (update-log)");
    if (visRes === "PUBLIC_NOT_SELECTED" || visRes === "PUBLIC_OPTION_NOT_FOUND") {
      throw new StageError("publish", "공개 범위를 '공개'로 선택하지 못했습니다 (" + visRes + ") — 수정 저장을 중단합니다.", EXIT.ERROR);
    }
    let saveBtn = await firstVisible(page, S.publishBtn, T(4000));
    if (!saveBtn) saveBtn = await firstVisible(page, S.updateSaveButtons, T(4000));
    if (!saveBtn) throw new StageError("update-log", "저장(수정/발행) 버튼을 찾지 못했습니다.", EXIT.ERROR);
    if (HUMAN_ON) {
      const rv = await humanSleep(HUMAN_CFG.review[0], HUMAN_CFG.review[1]);
      event("HUMAN", "review wait=" + Math.round(rv) + "ms before 수정 저장");
    }
    event("UPDATE-LOG", "clicking save button (" + saveBtn.selector + ")");
    await clickLoc(saveBtn.loc, T(6000));

    // 저장 완료 대기: 편집 URL 을 벗어나거나 완료 문구가 뜨면 저장된 것으로 본다. (아니면 라이브 검증이 잡아낸다)
    const saveDeadline = Date.now() + T(60000);
    let saved = false;
    while (Date.now() < saveDeadline) {
      await sleep(800);
      let u = "";
      try {
        u = page.url();
      } catch (e) {}
      if (u && !new RegExp("/manage/newpost/" + logNo + "(?:[/?#]|$)").test(u)) {
        saved = true;
        event("UPDATE-LOG", "left edit page: " + u);
        break;
      }
      const txt = await page.evaluate(() => (document.body ? document.body.innerText : "")).catch(() => "");
      if (/수정이?\s*(완료|되었|됐)|글이\s*수정|저장이?\s*완료|발행이?\s*완료|등록이?\s*완료/.test(txt)) {
        saved = true;
        event("UPDATE-LOG", "completion text detected");
        break;
      }
    }
    if (!saved) event("WARN", "저장 완료 신호를 보지 못했습니다 — 라이브 페이지로 결과를 확인합니다.");

    const live = await verifyLiveImages(liveUrl, specs.length, T(45000));
    if (!live.ok) {
      throw new StageError(
        "verify",
        "저장은 실행했지만 라이브 페이지(" + liveUrl + ")에서 본문 이미지가 " + live.found + "개만 확인됐습니다 (기대 " + specs.length + "개). 잠시 후 직접 확인해 주세요: " + liveUrl + (live.error ? " (" + live.error + ")" : ""),
        EXIT.UNCONFIRMED
      );
    }
    const stEntry = (state.published || []).find((x) => String(x.logNo || "") === logNo || x.id === entry.id);
    if (stEntry) {
      stEntry.imagesUpdatedAt = isoKst(nowMs || Date.now());
      stEntry.imageCount = live.found;
      await saveState(state);
    }
    const cookies = await saveSessionCookies(ctx.context);
    const summary = "UPDATE-LOG UPDATED OK log=" + logNo + " post=" + entry.id + " inserted=" + upload.inserted.length + " liveImages=" + live.found + "/" + specs.length + " rep=" + (upload.rep ? "set" : "none") + " cookiesSaved=" + cookies.saved + " url=" + liveUrl;
    event("UPDATE-LOG", summary);
    console.log(summary);
    await writeLastRun({ mode: "update-log", outcome: "updated", postId: entry.id, url: liveUrl, message: summary });
    return EXIT.OK;
  } catch (e) {
    try {
      if (!ctx.diagDone) {
        await dumpDiag(ctx, e);
        ctx.diagDone = true;
      }
    } catch (e2) {}
    throw e;
  } finally {
    try {
      await context.close();
    } catch (e) {}
    ctx.context = null;
  }
}

// ------------------------------------------------------------------ 실행 흐름

// PROFILE_BUSY 처럼 브라우저를 열기 전에 끝나는 경우: Windows 바탕화면을 캡처해 logs\profile_busy-*.png 로 남긴다.
function captureDesktopWin(destPng) {
  if (process.platform !== "win32") return false;
  try {
    const ps =
      "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; " +
      "$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; " +
      "$g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); " +
      "$bmp.Save('" + String(destPng).replace(/'/g, "''") + "',[System.Drawing.Imaging.ImageFormat]::Png);";
    const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], { timeout: 15000, windowsHide: true });
    return !!(r && r.status === 0 && fs.existsSync(destPng));
  } catch (e) {
    return false;
  }
}

async function gotoWritePage(page, ctx) {
  await page.goto(URLS.write, { waitUntil: "domcontentloaded", timeout: T(60000) });
  await sleep(800);
  let u = page.url();
  if (isLoginUrl(u)) return { ok: false, login: true, url: u };
  // 글쓰기 화면이 아니면(404/리다이렉트 등) www.tistory.com/manage/newpost 로 한 번 더 시도
  const hasTitle = await firstVisible(page, S.title, T(4000));
  if (!hasTitle) {
    event("WRITE", "기본 글쓰기 주소에서 제목칸을 찾지 못해 fallback 주소 시도: " + URLS.writeFallback);
    try {
      await page.goto(URLS.writeFallback, { waitUntil: "domcontentloaded", timeout: T(60000) });
      await sleep(800);
      u = page.url();
      if (isLoginUrl(u)) return { ok: false, login: true, url: u };
    } catch (e) {}
  }
  return { ok: true, url: page.url() };
}

async function run(ctx) {
  const args = parseArgs(process.argv.slice(2));
  const mode = args.login ? "login" : args.checkLogin ? "check-login" : args.updateLog ? "update-log" : args.dryRun ? "dry-run" : args.selftest ? "selftest" : args.plan ? "plan" : "live";
  ctx.mode = mode;
  if (args.allowNoImages) ALLOW_NO_IMAGES = true;
  ensureLogsDir();
  if (args.help) {
    console.log(USAGE);
    return EXIT.OK;
  }
  event("RUN", "start mode=" + mode + " home=" + HOME_DIR + (args.rehearse ? " rehearse=1" : "") + (args.publishNow ? " publishNow=1" : "") + (args.updateLog ? " updateLog=" + args.updateLog : "") + (args.allowNoImages ? " allowNoImages=1" : "") + (args.post ? " post=" + args.post : ""));
  if (mode === "selftest") return await selftest();
  if (mode === "login") return await doLogin(ctx);
  if (mode === "check-login") return await doCheckLogin(ctx);

  const queue = await loadQueue();
  validateAllQueueEntries(queue);
  const state = await loadState();
  let nowMs = Date.now();
  if (process.env.TISTORY_FAKE_NOW) {
    const t = Date.parse(process.env.TISTORY_FAKE_NOW);
    if (Number.isFinite(t)) nowMs = t;
  }
  if (mode === "update-log") return await doUpdateLog(ctx, args, queue, state, nowMs);
  if (mode === "live") await handlePending(queue, state);
  const sel = selectNext(queue, state, nowMs, { onlyId: args.post || null, ignoreSchedule: !!args.publishNow });
  if (mode === "plan") {
    const out = {
      now: isoKst(nowMs),
      queuePosts: queue.posts.length,
      publishedCount: (state.published || []).length,
      action: sel.action,
      eligible: !!sel.eligible,
      reason: sel.reason || null,
      postId: sel.post ? sel.post.id : null,
      nextEligibleAt: sel.nextEligibleAt || null,
      dailyLimit: dailyLimitFor(queue),
      publishedToday: publishedCountOnDay(state, nowMs),
      minGapHours: sel.minGapHours != null ? sel.minGapHours : gapHoursFor(null, queue),
      hardGapHours: hardGapHoursFor(queue),
      message: sel.message || null,
    };
    process.stdout.write(JSON.stringify(out, null, 2) + "\n");
    return EXIT.OK;
  }
  if (sel.action === "error") throw new StageError("queue", sel.message, EXIT.ERROR);
  if (mode === "live" && sel.action === "skip") {
    event("SKIP", sel.message);
    console.log("SKIP: " + sel.message);
    await writeLastRun({ mode: mode, outcome: "skip", postId: sel.post ? sel.post.id : null, message: sel.message });
    return EXIT.OK;
  }
  if (mode === "dry-run" && !sel.post) {
    event("DRY-RUN", "미리 볼 미발행 글이 없습니다 (" + sel.reason + ")");
    await writeLastRun({ mode: mode, outcome: "skip", message: sel.message || sel.reason });
    return EXIT.OK;
  }
  const entry = sel.post;
  ctx.postId = entry.id;
  const post = await loadPost(entry, queue);
  event(
    "SELECTED",
    "post=" + entry.id + " publishAfter=" + entry.publishAfter + (sel.eligible ? " eligible=1" : " eligible=0 preview") + (args.publishNow ? " via=publish-now" : "") + " title=" + post.title
  );

  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    attachDialogHandler(page);
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    // 로그인 상태 먼저 확인. 풀렸으면 에러로 튕기지 않고 headed 로그인 창을 열어 최대 180초 대기 후 계속 진행한다.
    const loginInfo = await ensureLoggedIn(context, page);
    event("LOGIN", "OK blogHost=" + BLOG_HOST + " via=" + loginInfo.via);

    let w = await gotoWritePage(page, ctx);
    if (w.login) {
      await waitForInteractiveLogin(context, page, "글쓰기 화면이 로그인 페이지로 이동");
      w = await gotoWritePage(page, ctx);
      if (w.login) throw new StageError("login", "LOGIN_REQUIRED: 글쓰기 화면이 로그인 페이지로 이동했습니다. --login 을 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    const cap0 = await detectCaptcha(page);
    if (cap0) throw new StageError("captcha", "CAPTCHA_DETECTED: " + cap0 + " — 자동 발행을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
    const ed = await waitForEditor(page, ctx);
    event("EDITOR", "ready surface=" + ed.surface + " titleSel=" + ed.titleSelector + " url=" + page.url());

    if (mode === "dry-run") return await doDryRun(ctx, page, post, sel, args);
    return await doLive(ctx, page, post, queue, state, nowMs);
  } catch (e) {
    try {
      if (!ctx.diagDone) {
        await dumpDiag(ctx, e);
        ctx.diagDone = true;
      }
    } catch (e2) {}
    throw e;
  } finally {
    try {
      await context.close();
    } catch (e) {}
    ctx.context = null;
  }
}

async function main() {
  const t0 = Date.now();
  const ctx = { mode: "live", postId: null, page: null, frame: null, context: null, diagDone: false };
  let code = EXIT.OK;
  try {
    code = await run(ctx);
  } catch (e) {
    const err = e instanceof StageError ? e : new StageError("unknown", shortErr(e), EXIT.ERROR);
    code = err.exitCode || EXIT.ERROR;
    event("ERROR", "stage=" + err.stage + " exit=" + code + " : " + String(err.message).split("\n")[0]);
    if (err.stage === "unknown") event("ERROR_STACK", String(e && e.stack ? e.stack : e).slice(0, 1500));
    if (err.stage === "browser" && /PROFILE_BUSY/.test(String(err.message))) {
      try {
        ensureLogsDir();
        const shot = path.join(HOME_DIR, "logs", "profile_busy-" + fileStamp() + ".png");
        if (captureDesktopWin(shot)) event("DIAG", "PROFILE_BUSY 화면 캡처 저장 " + shot);
      } catch (e0) {}
    }
    try {
      if (!ctx.diagDone) await dumpDiag(ctx, err);
    } catch (e2) {}
    try {
      await writeLastRun({
        mode: ctx.mode || "live",
        outcome: "error",
        postId: ctx.postId || null,
        message: String(err.message),
        exitCode: code,
        stage: err.stage || null,
      });
    } catch (e3) {}
  }
  event("DONE", "exit=" + code + " elapsed=" + ((Date.now() - t0) / 1000).toFixed(1) + "s");
  process.exit(code);
}

main();
