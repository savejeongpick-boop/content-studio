#!/usr/bin/env node
// C:\naver-cafe-setup\cafe_banner_setup.mjs
// 네이버 카페 2종(moneysidejobnote / savejeongins) — 카온다(caronda) 배너 v2 + 카페별 UTM 링크 자동 등록
//
//   - myungli  카페: moneysidejobnote (clubId 31837326) · 프로필 C:\myungli-profile
//   - savejeong 카페: savejeongins   (clubId 31837305) · 프로필 C:\savejeong-profile
//   - 상태/로그: C:\naver-cafe-setup\state.json · C:\naver-cafe-setup\logs\
//   - 배너 자산: <스크립트 옆>\banners\caronda-banner-wide-v2.png (1080×240)
//               <스크립트 옆>\banners\caronda-banner-square-v2.png (640×640)
//
// 사용법:
//   node cafe_banner_setup.mjs --cafe all            두 카페에 배너 2장(가로형+정사각) + UTM 링크 등록
//   node cafe_banner_setup.mjs --cafe myungli        myungli 카페만
//   node cafe_banner_setup.mjs --cafe savejeong      savejeong 카페만
//   node cafe_banner_setup.mjs --cafe all --dry-run  경로 탐색·화면 확인까지만 (업로드/저장 안 함)
//   node cafe_banner_setup.mjs --selftest            정의·URL·분류·후보 경로 자체 검사 (브라우저 안 띄움)
//
// 동작 원칙(실측 소스 기준 — 2026-12-23 Cafe studio v26.1221.0 프런트 번들 확인):
//   - 후보 경로를 순서대로 실제로 열어 보며 배너 입력 UI를 탐색한다(추측 성공 보고 금지):
//       1) https://studio.cafe.naver.com/@<cafeId>/article/form   ← v26.1221.0 번들에서 확인된 유일한 '배너' 입력 UI(글양식 > 배너)
//            · 라우트: /@<clubId>/article/form?tab=general(목록) · ?tab=general&formId=new|N(편집)
//            · 목록: 탭 칩(통합게시판/상품등록게시판 role=tab), '글양식 만들기'(데이터 로딩 중엔 disabled), 양식 행(제목 버튼·'수정'·'삭제')
//            · 편집 화면은 FullPageDialog(role="dialog") 안에 렌더링된다 → 편집 화면의 버튼·입력칸은 inDialog=true
//            · 배너 스위치: button[role="switch"][aria-label="배너"]
//            · 배너 진입: "이미지 추가"/"이미지 수정" 버튼(대화상자 안) → 대화상자 "이미지 추가" / 버튼 "배너 추가"·"선택"·"추가하기"
//            · 파일 입력: input[type=file][aria-label="배너 이미지 파일 선택"] (sr-only)
//            · URL 입력: id="banner-url-<id>" placeholder "http:// 또는 https://로 시작하는 URL"
//            · 대체 텍스트: id="banner-alt-<id>" placeholder "배너 내용과 동일한 텍스트 문구 입력" (필수·최대 200자)
//            · 저장: "저장하기" → 알림(radix alertdialog) "글양식이 저장되었습니다."
//            · 적용 게시판: "적용 게시판" 행의 '추가' 버튼 → "적용 게시판 선택" 대화상자(체크박스 role=checkbox id="article-form-menu-<menuId>", 라벨은 label[for], "확인")
//            · 실측 진단(2026-12-23T09:38Z, diag_banner_savejeongins_20261223-183807.json): 위 목록 화면이 SPA 데이터를 불러오는 동안
//              스캔이 먼저 돌면 '글양식 만들기'가 disabled 이거나 LoadingState 뿐이라 판별 근거가 없고, Studio 사이드바의
//              레거시 꾸미기 링크(글양식·스킨·타이틀·카페 대문·지난 카페 대문)만 잡혀 status="links" 로 즉시 건너뛰었다.
//              → 이제 '결정적 상태'(목록/편집/배너 대화상자/배너 진입/로그인)가 될 때까지 폴링하고, links/none/loading 은 대기한다.
//       1b) https://studio.cafe.naver.com/@<cafeId>/article/form?tab=general&formId=new   ← 편집 화면 직접 URL(목록이 안 뜰 때의 폴백)
//       2) https://studio.cafe.naver.com/@<cafeId>/creator/home-design (크리에이터 카페 '홈 꾸미기')
//       3) https://studio.cafe.naver.com/@<cafeId>/decorate/... (꾸미기/배너/위젯 후보 라우트 — 번들에 아직 없음, 생기면 사용)
//       4) 레거시 꾸미기: https://cafe.naver.com/ManageLayout.nhn?clubid=<cafeId> (Studio '보드상단 메뉴 설정' 링크로 확인)
//                        https://cafe.naver.com/ManageHome.nhn?clubid=<cafeId>
//                        https://cafe.naver.com/ManageSkin.nhn?search.clubid=<cafeId>
//                        https://cafe.naver.com/ManageWidget.nhn?search.clubid=<cafeId>
//       5) https://studio.cafe.naver.com/@<cafeId> 좌측 메뉴에서 꾸미기/배너/위젯/레이아웃/스킨/타이틀/카페 대문/글양식 링크 href 수집 → 순서대로 방문
//       6) https://cafe.naver.com/<slug> 카페 메인(관리 링크 수집)
//   - 로그인 세션은 기존 프로필(C:\myungli-profile / C:\savejeong-profile)을 그대로 재사용한다.
//     아이디·비밀번호를 입력하지 않으며, 세션이 없으면 exit 2 로 끝난다(재로그인 시도 안 함).
//   - 카페별 연결 URL·대체 텍스트는 정본 문자열을 글자 하나까지 바꾸지 않는다.
//   - 같은 카페에 이미 같은 UTM 링크의 배너가 있으면 다시 올리지 않는다(중복 업로드 0).
//   - 실패(배너 폼/파일 입력/링크 입력/저장 버튼을 못 찾음, 저장 오류 등) 시 가짜 성공 없이
//     logs\diag_banner_<slug>_<ts>.json + logs\err_banner_<slug>_<ts>.png 저장 후 exit 7.
//   - 저장 성공 신호는 났지만 다시 열어 확인했을 때 링크·대체 텍스트가 보이지 않으면 exit 8.
//
// 종료 코드:
//   0 OK · 1 일반 오류 · 2 로그인 필요 · 3 배너 PNG 자산 없음 · 4 브라우저 실패/PROFILE_BUSY
//   7 UI/셀렉터 실패(진단 파일 생성) · 8 저장 후 재확인 실패(수동 확인 필요)
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   CAFE_BANNER_HOME, CAFE_BANNER_DIR, CAFE_BANNER_PROFILE_MYUNGLI, CAFE_BANNER_PROFILE_SAVEJEONG,
//   CAFE_BANNER_HEADLESS, CAFE_BANNER_CHANNEL, CAFE_BANNER_TIMEOUT_SCALE,
//   CAFE_BANNER_NO_SANDBOX, CAFE_BANNER_PLAYWRIGHT_DIR,
//   CAFE_BANNER_MOCK_BROWSER, CAFE_BANNER_MOCK_SCENARIO, CAFE_BANNER_MOCK_LOG

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

// ------------------------------------------------------------------ 설정

export const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  ASSET_MISSING: 3,
  BROWSER: 4,
  UI_FAILED: 7,
  UNVERIFIED: 8,
};

const HOME_DIR = process.env.CAFE_BANNER_HOME || "C:\\naver-cafe-setup";
const STATE_PATH = path.join(HOME_DIR, "state.json");
const LOG_DIR = path.join(HOME_DIR, "logs");

const RAW_SCALE = Number(process.env.CAFE_BANNER_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(5, Math.round(ms * SCALE));
}
const CHROMIUM_SANDBOX = process.env.CAFE_BANNER_NO_SANDBOX !== "1";

// 정본 값 — 글자 하나도 바꾸지 말 것 (브리프 원문 그대로)
export const ALT_TEXT = "[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기";
export const FORM_TITLE = "카온다 제휴 배너";

export const BANNERS = {
  wide: { key: "wide", file: "caronda-banner-wide-v2.png", label: "가로형 1080×240", width: 1080, height: 240 },
  square: { key: "square", file: "caronda-banner-square-v2.png", label: "정사각 640×640", width: 640, height: 640 },
};

export const CAFE_DEFS = {
  myungli: {
    key: "myungli",
    slug: "moneysidejobnote",
    name: "돈이 되는 부업·재테크 노트",
    clubId: "31837326",
    profile: process.env.CAFE_BANNER_PROFILE_MYUNGLI || "C:\\myungli-profile",
    label: "myungli / moneysidejobnote",
    linkUrl: "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe",
    alt: ALT_TEXT,
  },
  savejeong: {
    key: "savejeong",
    slug: "savejeongins",
    name: "알면 아끼는 보험·청구 노트",
    clubId: "31837305",
    profile: process.env.CAFE_BANNER_PROFILE_SAVEJEONG || "C:\\savejeong-profile",
    label: "savejeong / savejeongins",
    linkUrl: "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe",
    alt: ALT_TEXT,
  },
};

const ALIASES = {
  myungli: "myungli",
  moneysidejobnote: "myungli",
  moneysidejob_note: "myungli",
  "moneysidejob-note": "myungli",
  savejeong: "savejeong",
  savejeongins: "savejeong",
  savejeong_ins: "savejeong",
  "savejeong-ins": "savejeong",
  all: "all",
};

export const STUDIO_FORM_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}/article/form`;
// Studio 글양식 편집 화면 직접 URL — 라우트 validateSearch 가 formId='new' | 숫자 를 받는다(v26.1221.0 index/form 번들 확인).
export const STUDIO_FORM_NEW_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}/article/form?tab=general&formId=new`;
export const STUDIO_HOME_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}`;
export const STUDIO_CREATOR_HOME_DESIGN_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}/creator/home-design`;

// 결정적 상태 = "이 화면이 배너 작업 화면(또는 로그인)이라고 판단할 근거가 있는 상태".
// loading / links / none 은 아직 판단 보류(SPA 로딩 중 사이드바 링크만 보이는 상태 포함) → discover 가 계속 기다린다.
export const DECISIVE_STATUSES = ["login", "banner-dialog", "banner-form", "article-form-edit", "article-form-list", "banner-entry"];
export function isDecisiveStatus(st) {
  return DECISIVE_STATUSES.includes(String(st || ""));
}

// 후보 경로(순서 중요). 근거는 파일 맨 위 주석 참조.
export function bannerCandidates(clubId, slug) {
  return [
    { url: STUDIO_FORM_URL(clubId), via: "studio-article-form" },
    { url: STUDIO_FORM_NEW_URL(clubId), via: "studio-article-form-new" },
    { url: STUDIO_CREATOR_HOME_DESIGN_URL(clubId), via: "studio-creator-home-design" },
    { url: `https://studio.cafe.naver.com/@${clubId}/decorate/banner`, via: "studio-decorate-banner" },
    { url: `https://studio.cafe.naver.com/@${clubId}/decorate/banners`, via: "studio-decorate-banners" },
    { url: `https://studio.cafe.naver.com/@${clubId}/decorate/widget`, via: "studio-decorate-widget" },
    { url: `https://studio.cafe.naver.com/@${clubId}/decorate/layout`, via: "studio-decorate-layout" },
    { url: `https://studio.cafe.naver.com/@${clubId}/decorate`, via: "studio-decorate" },
    { url: `https://cafe.naver.com/ManageLayout.nhn?clubid=${clubId}`, via: "legacy-manage-layout" },
    { url: `https://cafe.naver.com/ManageHome.nhn?clubid=${clubId}`, via: "legacy-manage-home" },
    { url: `https://cafe.naver.com/ManageSkin.nhn?search.clubid=${clubId}`, via: "legacy-manage-skin" },
    { url: `https://cafe.naver.com/ManageWidget.nhn?search.clubid=${clubId}`, via: "legacy-manage-widget" },
    { url: STUDIO_HOME_URL(clubId), via: "studio-home-links" },
    { url: `https://cafe.naver.com/${slug}`, via: "cafe-main-links" },
  ];
}

// ------------------------------------------------------------------ 공통 유틸

let LOG_TO_FILE = false;
let CURRENT_LOG = "banner-run.log";

function ts() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function nowIso() {
  return new Date().toISOString();
}
function log(level, msg) {
  const line = `[${ts()}] [${level}] ${msg}`;
  console.log(line);
  if (LOG_TO_FILE) {
    try {
      fs.mkdirSync(LOG_DIR, { recursive: true });
      fs.appendFileSync(path.join(LOG_DIR, CURRENT_LOG), line + "\r\n", "utf8");
    } catch (e) {}
  }
}
function info(msg) { log("INFO", msg); }
function warn(msg) { log("WARN", msg); }
function ok(msg) { log("OK", msg); }
function err(msg) { log("ERROR", msg); }
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export class StageError extends Error {
  constructor(stage, message, code) {
    super(message);
    this.name = "StageError";
    this.stage = stage;
    this.code = code || EXIT.ERROR;
  }
}
function shortErr(e) {
  const s = e && e.message ? e.message : String(e);
  return s.replace(/\s+/g, " ").slice(0, 500);
}
function timestampSlug() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
export function normNfc(s) {
  return String(s == null ? "" : s).normalize("NFC").replace(/\u00a0/g, " ").trim();
}
export function compact(s) {
  return String(s == null ? "" : s).normalize("NFC").replace(/\s+/g, "").toLowerCase();
}

// ------------------------------------------------------------------ 인자 파싱

export function parseArgs(argv) {
  const opts = { cafeTokens: [], bannerTokens: [], selftest: false, dryRun: false, help: false, noApplyBoards: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--cafe") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--cafe 뒤에 all | myungli | savejeong 이 필요합니다.", EXIT.ERROR);
      opts.cafeTokens.push(v);
    } else if (a.startsWith("--cafe=")) {
      opts.cafeTokens.push(a.slice("--cafe=".length));
    } else if (a === "--banner") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--banner 뒤에 all | wide | square 이 필요합니다.", EXIT.ERROR);
      opts.bannerTokens.push(v);
    } else if (a.startsWith("--banner=")) {
      opts.bannerTokens.push(a.slice("--banner=".length));
    } else if (a === "--selftest") opts.selftest = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--no-apply-boards") opts.noApplyBoards = true;
    else if (a === "--apply-boards") opts.noApplyBoards = false;
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new StageError("args", "알 수 없는 인자: " + a, EXIT.ERROR);
  }
  return opts;
}

export function resolveCafeKeys(tokens) {
  const keys = [];
  for (const t of tokens) {
    const k = ALIASES[String(t).toLowerCase()];
    if (!k) throw new StageError("args", `알 수 없는 카페 이름: ${t} (all | myungli | savejeong)`, EXIT.ERROR);
    if (k === "all") {
      for (const x of ["myungli", "savejeong"]) if (!keys.includes(x)) keys.push(x);
    } else if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}

export function resolveBannerKeys(tokens) {
  if (!tokens || !tokens.length) return ["wide", "square"];
  const keys = [];
  for (const t of tokens) {
    const v = String(t).toLowerCase();
    if (v === "all") {
      for (const x of ["wide", "square"]) if (!keys.includes(x)) keys.push(x);
    } else if (v === "wide" || v === "square") {
      if (!keys.includes(v)) keys.push(v);
    } else throw new StageError("args", `알 수 없는 배너 종류: ${t} (all | wide | square)`, EXIT.ERROR);
  }
  return keys;
}

// ------------------------------------------------------------------ 배너 자산

export function readPngInfo(p) {
  try {
    const buf = fs.readFileSync(p);
    if (buf.length < 24 || buf.toString("hex", 0, 8) !== "89504e470d0a1a0a") return null;
    return {
      bytes: buf.length,
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      sha256: crypto.createHash("sha256").update(buf).digest("hex"),
    };
  } catch (e) {
    return null;
  }
}

export function assetCandidates(file) {
  return [
    process.env.CAFE_BANNER_DIR ? path.join(process.env.CAFE_BANNER_DIR, file) : null,
    path.join(SCRIPT_DIR, "banners", file),
    path.join(HOME_DIR, "banners", file),
    path.join(process.cwd(), "banners", file),
  ].filter(Boolean);
}

export function resolveBannerPath(file) {
  for (const p of assetCandidates(file)) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (e) {}
  }
  return null;
}

export function resolveBannerAssets() {
  const out = {};
  const missing = [];
  for (const key of Object.keys(BANNERS)) {
    const def = BANNERS[key];
    const p = resolveBannerPath(def.file);
    const png = p ? readPngInfo(p) : null;
    if (!p || !png) {
      missing.push(def.file);
      continue;
    }
    out[key] = { key, file: def.file, path: p, label: def.label, width: png.width, height: png.height, bytes: png.bytes, sha256: png.sha256 };
  }
  if (missing.length) {
    throw new StageError(
      "asset",
      `배너 PNG 자산을 찾지 못했습니다: ${missing.join(", ")} — banners 폴더에 배너 2장을 내려받아 주세요. (찾는 곳: ${assetCandidates(BANNERS.wide.file).join(" · ")})`,
      EXIT.ASSET_MISSING
    );
  }
  return out;
}

// ------------------------------------------------------------------ 상태(state.json)

export function emptyState() {
  return { version: 1, updatedAt: null, cafes: {} };
}

export function loadState() {
  if (!fs.existsSync(STATE_PATH)) return emptyState();
  try {
    const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    if (!s || typeof s !== "object") throw new Error("state.json 형식 오류");
    if (!s.cafes || typeof s.cafes !== "object") s.cafes = {};
    if (!s.version) s.version = 1;
    return s;
  } catch (e) {
    try {
      fs.copyFileSync(STATE_PATH, STATE_PATH + ".corrupt-" + timestampSlug());
      warn("state.json 이 손상되어 백업 후 새로 시작합니다.");
    } catch (e2) {}
    return emptyState();
  }
}

export function saveState(state) {
  state.updatedAt = nowIso();
  try {
    fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
    const tmp = STATE_PATH + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, STATE_PATH);
  } catch (e) {
    warn("state.json 저장 실패: " + shortErr(e));
  }
}

export function ensureCafeState(state, cafe) {
  if (!state.cafes || typeof state.cafes !== "object") state.cafes = {};
  const slug = cafe.slug;
  if (!state.cafes[slug]) {
    state.cafes[slug] = { slug, name: cafe.name || slug, cafeId: cafe.clubId || null, created: null, posts: {} };
  }
  const cs = state.cafes[slug];
  if (!cs.cafeId) cs.cafeId = cafe.clubId || null;
  return cs;
}

// 동시 실행 방지용 잠금(banner_run.lock). 15분 넘은 잠금은 죽은 실행이 남긴 것으로 본다.
const RUN_LOCK_PATH = path.join(HOME_DIR, "banner_run.lock");
function acquireRunLock() {
  try {
    fs.mkdirSync(HOME_DIR, { recursive: true });
    if (fs.existsSync(RUN_LOCK_PATH)) {
      let age = Infinity;
      try {
        age = Date.now() - fs.statSync(RUN_LOCK_PATH).mtimeMs;
      } catch (e) {}
      if (age < T(15 * 60 * 1000)) {
        throw new StageError(
          "lock",
          `다른 cafe_banner_setup.mjs 실행이 진행 중입니다(banner_run.lock, ${Math.round(age / 1000)}초 전). 열린 실행 창을 닫고 15분 뒤 다시 시도해 주세요.`,
          EXIT.BROWSER
        );
      }
      try {
        fs.unlinkSync(RUN_LOCK_PATH);
      } catch (e) {}
    }
    fs.writeFileSync(RUN_LOCK_PATH, JSON.stringify({ pid: process.pid, at: nowIso() }), "utf8");
    return true;
  } catch (e) {
    if (e instanceof StageError) throw e;
    return false;
  }
}
function releaseRunLock() {
  try {
    if (fs.existsSync(RUN_LOCK_PATH)) fs.unlinkSync(RUN_LOCK_PATH);
  } catch (e) {}
}

// ------------------------------------------------------------------ 브라우저 로딩 / 실행

async function loadChromium() {
  if (process.env.CAFE_BANNER_MOCK_BROWSER) {
    const mod = await import(pathToFileURL(path.resolve(process.env.CAFE_BANNER_MOCK_BROWSER)).href);
    const c = mod.chromium || (mod.default && mod.default.chromium) || mod.default;
    if (!c) throw new StageError("browser", "mock 브라우저 모듈에 chromium 이 없습니다.", EXIT.ERROR);
    return c;
  }
  const dirs = [
    process.env.CAFE_BANNER_PLAYWRIGHT_DIR,
    HOME_DIR,
    SCRIPT_DIR,
    "C:\\myungli-publisher",
    "C:\\savejeong-publisher",
    "C:\\naver-cafe-daily",
    "C:\\naver-cafe-setup",
  ].filter(Boolean);
  for (const d of dirs) {
    try {
      const req = createRequire(path.join(d, "package.json"));
      const pw = req("playwright-core");
      if (pw && pw.chromium) return pw.chromium;
    } catch (e) {}
  }
  try {
    const pw = await import("playwright-core");
    if (pw && pw.chromium) return pw.chromium;
  } catch (e) {}
  throw new StageError(
    "browser",
    "playwright-core 를 찾지 못했습니다. setup_cafe.ps1 로 설치하거나 C:\\myungli-publisher\\node_modules 를 재사용해 주세요.",
    EXIT.BROWSER
  );
}

function profileOwnerWin(profileDir) {
  if (process.platform !== "win32") return false;
  if (process.env.CAFE_BANNER_MOCK_BROWSER) return false;
  try {
    const needle = String(profileDir).replace(/'/g, "''");
    const ps =
      "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" -ErrorAction SilentlyContinue | " +
      "Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf('" + needle + "', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 } | " +
      "Select-Object -First 1 -ExpandProperty ProcessId";
    const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], {
      timeout: 15000,
      windowsHide: true,
      encoding: "utf8",
    });
    if (r && r.status === 0 && String(r.stdout || "").trim().length > 0) return true;
  } catch (e) {}
  return false;
}

async function launchBrowser(chromium, profileDir) {
  await fsp.mkdir(profileDir, { recursive: true });
  if (profileOwnerWin(profileDir)) {
    throw new StageError(
      "browser",
      "PROFILE_BUSY: " + profileDir + " 프로필이 이미 다른 Chrome 창에서 열려 있습니다. 열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요.",
      EXIT.BROWSER
    );
  }
  const headless = process.env.CAFE_BANNER_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "CAFE_BANNER_CHANNEL")) primary = process.env.CAFE_BANNER_CHANNEL || "";
  const list = [];
  if (primary) {
    list.push(primary);
    if (primary === "chrome") list.push("msedge");
  } else {
    list.push(null);
  }
  const opts = {
    headless: headless,
    viewport: headless ? { width: 1400, height: 900 } : null,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    chromiumSandbox: CHROMIUM_SANDBOX,
    args: ["--disable-blink-features=AutomationControlled", "--start-maximized", "--no-first-run", "--no-default-browser-check"],
    ignoreDefaultArgs: ["--enable-automation", "--no-sandbox", "--disable-setuid-sandbox"],
  };
  if (!CHROMIUM_SANDBOX) {
    opts.args.push("--no-sandbox", "--disable-setuid-sandbox");
    opts.ignoreDefaultArgs = ["--enable-automation"];
  }
  let lastErr = null;
  for (const ch of list) {
    try {
      const launchOpts = Object.assign({}, opts);
      if (ch) launchOpts.channel = ch;
      const context = await chromium.launchPersistentContext(profileDir, launchOpts);
      context.setDefaultTimeout(T(15000));
      try {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      } catch (e) {}
      return { context, channel: ch || "chromium" };
    } catch (e) {
      lastErr = e;
      const msg = String(e && e.message ? e.message : e);
      if (/ProcessSingleton|SingletonLock|already in use|existing browser session|user data directory is already in use/i.test(msg)) {
        throw new StageError(
          "browser",
          "PROFILE_BUSY: " + profileDir + " 프로필이 이미 다른 Chrome 창에서 열려 있습니다. 열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요.",
          EXIT.BROWSER
        );
      }
    }
  }
  throw new StageError(
    "browser",
    "브라우저를 실행하지 못했습니다. Google Chrome 설치 후 다시 실행해 주세요. (Edge 로도 자동 시도합니다) 원인: " + shortErr(lastErr),
    EXIT.BROWSER
  );
}

// ------------------------------------------------------------------ 페이지 스캔 (실제 DOM용 evaluate)

// 이 함수는 브라우저 페이지 안에서 실행된다(외부 변수 참조 금지).
// 결과의 ref(data-cms-ref) 로 Playwright locator 클릭/입력을 한다. mock 도 같은 모양을 돌려준다.
function bannerScanDocument() {
  const MARK = "data-cms-ref";
  try {
    document.querySelectorAll("[" + MARK + "]").forEach((el) => el.removeAttribute(MARK));
  } catch (e) {}
  let seq = 0;
  const nextRef = (el) => {
    const v = "cms-" + ++seq;
    try {
      el.setAttribute(MARK, v);
    } catch (e) {}
    return v;
  };
  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    try {
      const cs = window.getComputedStyle(el);
      if (!cs || cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
      const r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return false;
      if (r.x < -1000) return false; // 화면 밖 함정 요소
      return true;
    } catch (e) {
      return false;
    }
  };
  const textOf = (el) =>
    String((el.innerText !== undefined ? el.innerText : el.textContent) || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);
  const ariaOf = (el) => {
    try {
      return el.getAttribute("aria-label") || el.getAttribute("title") || "";
    } catch (e) {
      return "";
    }
  };
  const inDialog = (el) => {
    try {
      return !!(el.closest && el.closest('[role="dialog"], [role="alertdialog"], dialog[open]'));
    } catch (e) {
      return false;
    }
  };
  const scopeOf = (el) => {
    try {
      const s = el.closest && el.closest("[data-testid], [data-form-row], [data-card]");
      if (!s) return "";
      return s.getAttribute("data-testid") || s.getAttribute("data-form-row") || s.getAttribute("data-card") || "";
    } catch (e) {
      return "";
    }
  };
  const ctxOf = (el) => {
    try {
      let cur = el;
      let best = "";
      for (let i = 0; i < 7 && cur; i++) {
        cur = cur.parentElement;
        if (!cur) break;
        const t = textOf(cur);
        if (!t) continue;
        if (t.length <= 180) best = t; // 가장 가까운 문맥을 시작으로, 180자 이내인 한 더 넓은 조상 문맥으로 갱신
        else break;
      }
      if (best) return best;
      const s = el.closest && el.closest('[role="dialog"], [role="alertdialog"], dialog, section, fieldset');
      return s ? textOf(s).slice(0, 200) : "";
    } catch (e) {
      return "";
    }
  };
  // 라디오/체크박스 버튼(Radix)은 텍스트도 aria-label 도 없고 <label for=id> 로만 이름을 가진다(Studio 게시판 선택 체크박스).
  const labelOf = (el) => {
    try {
      const id = el.getAttribute("id");
      if (!id) return "";
      let sel = 'label[for="' + String(id).replace(/"/g, '\\"') + '"]';
      const l = document.querySelector(sel);
      return l ? textOf(l) : "";
    } catch (e) {
      return "";
    }
  };
  const absHref = (el) => {
    try {
      const h = el.getAttribute("href");
      if (!h) return "";
      return new URL(h, location.href).href;
    } catch (e) {
      return "";
    }
  };
  const checkedOf = (el) => {
    try {
      if (el.getAttribute("aria-checked") != null) return el.getAttribute("aria-checked");
      if (el.getAttribute("aria-pressed") != null) return el.getAttribute("aria-pressed");
      if (el.getAttribute("aria-selected") != null) return el.getAttribute("aria-selected");
      if (typeof el.checked === "boolean") return el.checked ? "true" : "false";
    } catch (e) {}
    return null;
  };

  const clickables = [];
  const inputs = [];
  const fileInputs = [];
  const dialogs = [];
  const rows = [];
  const images = [];

  try {
    document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]').forEach((el) => {
      if (!isVisible(el)) return;
      const t = textOf(el);
      if (t) dialogs.push({ text: t, role: el.getAttribute("role") || (String(el.tagName || "").toLowerCase() === "dialog" ? "dialog" : ""), ref: nextRef(el) });
    });
  } catch (e) {}

  const clickSel =
    'button, a, [role="button"], [role="switch"], [role="checkbox"], [role="option"], [role="tab"], [role="menuitem"], input[type="checkbox"], input[type="radio"]';
  try {
    document.querySelectorAll(clickSel).forEach((el) => {
      if (!isVisible(el)) return;
      const tag = String(el.tagName || "").toLowerCase();
      const role = el.getAttribute("role") || "";
      const text = textOf(el);
      let ariaLabel = ariaOf(el);
      if (!text && !ariaLabel) ariaLabel = labelOf(el);
      if (!text && !ariaLabel) return;
      const rec = {
        ref: nextRef(el),
        tag,
        role,
        text,
        ariaLabel,
        disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
        inDialog: inDialog(el),
        checked: checkedOf(el),
        href: absHref(el),
        id: el.getAttribute("id") || "",
        scope: scopeOf(el),
        ctx: ctxOf(el),
      };
      clickables.push(rec);
    });
  } catch (e) {}

  try {
    document
      .querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), textarea')
      .forEach((el) => {
        if (!isVisible(el)) return;
        inputs.push({
          ref: nextRef(el),
          tag: String(el.tagName || "").toLowerCase(),
          type: el.getAttribute("type") || "",
          ariaLabel: ariaOf(el),
          placeholder: el.getAttribute("placeholder") || "",
          value: String(el.value == null ? "" : el.value),
          disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
          readonly: !!el.readOnly || el.getAttribute("readonly") != null,
          maxLength: el.getAttribute("maxlength") ? Number(el.getAttribute("maxlength")) : null,
          id: el.getAttribute("id") || "",
          name: el.getAttribute("name") || "",
          scope: scopeOf(el),
          ctx: ctxOf(el),
        });
      });
  } catch (e) {}

  // file input 은 sr-only(숨김)일 수 있으므로 가시성 검사를 하지 않는다.
  try {
    document.querySelectorAll('input[type="file"]').forEach((el) => {
      fileInputs.push({
        ref: nextRef(el),
        id: el.getAttribute("id") || "",
        name: el.getAttribute("name") || "",
        ariaLabel: ariaOf(el),
        accept: el.getAttribute("accept") || "",
        disabled: !!el.disabled,
        inDialog: inDialog(el),
        scope: scopeOf(el),
      });
    });
  } catch (e) {}

  try {
    document.querySelectorAll("[data-form-row], tr, li").forEach((el) => {
      const t = textOf(el);
      if (!t) return;
      rows.push({ key: el.getAttribute("data-form-row") || "", text: t.slice(0, 200), visible: isVisible(el) });
    });
  } catch (e) {}

  try {
    document.querySelectorAll("img").forEach((el) => {
      images.push({ src: String(el.currentSrc || el.src || "").slice(0, 400), alt: String(el.getAttribute("alt") || "").slice(0, 120) });
    });
  } catch (e) {}

  return {
    url: location.href,
    title: document.title || "",
    text: String((document.body && document.body.innerText) || "").slice(0, 16000),
    clickables: clickables.slice(0, 400),
    inputs: inputs.slice(0, 120),
    fileInputs: fileInputs.slice(0, 20),
    dialogs: dialogs.slice(0, 20),
    rows: rows.slice(0, 120),
    images: images.slice(0, 60),
  };
}

function allFrames(page) {
  try {
    return page.frames();
  } catch (e) {
    return [page];
  }
}
function safeUrl(page) {
  try {
    return page.url();
  } catch (e) {
    return "";
  }
}
function safeFrameUrl(frame) {
  try {
    return frame.url();
  } catch (e) {
    return "";
  }
}
async function safeTitle(page) {
  try {
    return await page.title();
  } catch (e) {
    return "";
  }
}

async function scanPage(page) {
  const frames = allFrames(page);
  const out = {
    url: safeUrl(page),
    title: await safeTitle(page),
    text: "",
    frames: [],
    clickables: [],
    inputs: [],
    fileInputs: [],
    dialogs: [],
    rows: [],
    images: [],
  };
  let fi = 0;
  for (const frame of frames) {
    try {
      const s = await frame.evaluate(bannerScanDocument);
      if (s && typeof s === "object") {
        out.frames.push({ index: fi, url: safeFrameUrl(frame), textLen: String(s.text || "").length });
        out.text += (out.text ? "\n" : "") + String(s.text || "");
        for (const kind of ["clickables", "inputs", "fileInputs", "dialogs", "rows", "images"]) {
          for (const it of s[kind] || []) {
            out[kind].push(Object.assign({}, it, { frameIndex: fi, frame }));
          }
        }
      }
    } catch (e) {}
    fi++;
  }
  return out;
}

async function waitForScan(page, pred, timeoutMs) {
  const deadline = Date.now() + Math.max(5, timeoutMs);
  while (true) {
    const snap = await scanPage(page);
    if (pred(snap)) return snap;
    if (Date.now() >= deadline) return null;
    await sleep(Math.min(T(300), 300));
  }
}

function refLocator(item) {
  return item.frame.locator(`[data-cms-ref="${item.ref}"]`);
}
async function clickItem(item) {
  const loc = refLocator(item);
  try {
    if (loc.scrollIntoViewIfNeeded) await loc.scrollIntoViewIfNeeded().catch(() => {});
  } catch (e) {}
  await loc.click({ timeout: T(12000) });
}
async function fillItem(item, value) {
  const loc = refLocator(item);
  try {
    if (loc.scrollIntoViewIfNeeded) await loc.scrollIntoViewIfNeeded().catch(() => {});
  } catch (e) {}
  await loc.fill(value, { timeout: T(12000) });
}

// ------------------------------------------------------------------ 텍스트/판별 함수

export function isLoginUrl(u) {
  return /nid\.naver\.com\/(nidlogin|login)|nidlogin\.login/i.test(String(u || ""));
}
export function isLoginText(t) {
  const s = String(t || "");
  return /네이버\s*로그인/.test(s) && /아이디|비밀번호|로그인\s*상태\s*유지/.test(s) && !/로그아웃/.test(s);
}

export function isUrlInput(i) {
  if (!i) return false;
  const s = [i.ariaLabel, i.placeholder, i.id, i.name].join(" ").toLowerCase();
  return /url|link|링크|주소/.test(s) && !isAltInput(i);
}
export function isAltInput(i) {
  if (!i) return false;
  const s = [i.ariaLabel, i.placeholder, i.id, i.name].join(" ").toLowerCase();
  return /대체|alt|설명/.test(s) && !/url|링크/.test(s);
}
export function isTitleInput(i) {
  if (!i) return false;
  const s = [i.ariaLabel, i.placeholder, i.id, i.name].join(" ");
  return /양식\s*제목|제목을\s*입력해\s*주세요/.test(s);
}

export function cardKeyOf(item) {
  if (!item) return "";
  const sc = String(item.scope || "");
  if (/banner-card/i.test(sc)) return sc;
  const m = String(item.id || "").match(/^banner-(?:url|alt|image)-(\d+)$/);
  if (m) return "banner-card-" + m[1];
  return sc || "";
}

export function listCardScopes(snap) {
  const out = [];
  const add = (k) => {
    if (k && !out.includes(k)) out.push(k);
  };
  for (const i of snap.inputs || []) {
    const k = cardKeyOf(i);
    if (k && (/banner-card/i.test(k) || /^banner-card-\d+$/.test(k))) add(k);
  }
  for (const c of snap.clickables || []) {
    const k = cardKeyOf(c);
    if (k && /banner-card/i.test(k)) add(k);
  }
  return out;
}

export function pickEmptyCard(snap) {
  const keys = listCardScopes(snap);
  for (const k of keys) {
    const inputs = (snap.inputs || []).filter((i) => cardKeyOf(i) === k);
    const url = inputs.find(isUrlInput);
    const img = inputs.find((i) => i.readonly) || inputs.find((i) => !isUrlInput(i) && !isAltInput(i));
    const urlVal = url ? String(url.value || "").trim() : "";
    const imgVal = img ? String(img.value || "").trim() : "";
    if (!urlVal && !imgVal) return { scope: k };
  }
  return null;
}

export function findBannerSwitch(snap) {
  const cl = snap.clickables || [];
  return (
    cl.find((c) => c.role === "switch" && /배너/.test(compact((c.ariaLabel || "") + " " + (c.text || "")))) ||
    cl.find((c) => c.checked != null && compact(c.ariaLabel || "") === "배너") ||
    null
  );
}

export function findBannerEntry(snap) {
  // Studio 글양식 편집 화면은 FullPageDialog(role="dialog") 안에 렌더링된다 → inDialog 를 이유로 제외하지 않는다.
  // 다만 배너 대화상자 안의 '배너 추가'(inDialog)는 진입 버튼이 아니므로, 정확히 '이미지 추가/이미지 수정' 만 inDialog 무관하게 허용한다.
  const cl = (snap.clickables || []).filter((c) => !c.disabled);
  return (
    cl.find((c) => /^(이미지추가|이미지수정)$/.test(compact(c.text || ""))) ||
    cl.find((c) => !c.inDialog && /^(이미지추가|이미지수정)$/.test(compact(c.ariaLabel || ""))) ||
    cl.find((c) => !c.inDialog && /(배너추가|배너등록|배너설정|배너편집|이미지추가|이미지수정|배너관리)/.test(compact((c.text || "") + " " + (c.ariaLabel || "")))) ||
    null
  );
}

// '적용 게시판' 행의 선택 버튼. 실측 번들에서는 FormRow(label '적용 게시판') 안의 '추가' 버튼이다.
export function findBoardSelectOpenButton(snap) {
  const cl = (snap.clickables || []).filter((c) => !c.disabled);
  return (
    cl.find((c) => compact(c.text || "") === "적용게시판선택") ||
    cl.find((c) => compact(c.ariaLabel || "") === "적용게시판선택") ||
    cl.find((c) => compact(c.text || "") === "추가" && /적용\s*게시판/.test(String(c.ctx || ""))) ||
    cl.find((c) => /적용게시판/.test(compact(c.text || ""))) ||
    null
  );
}

export function findOurFormEditButton(snap) {
  const cl = snap.clickables || [];
  const target = compact(FORM_TITLE);
  const exact = cl.find((c) => !c.disabled && compact(c.text || "") === target);
  if (exact) return exact;
  return (
    cl.find((c) => !c.disabled && compact(c.text || "") === "수정" && compact(c.ctx || "").includes(target)) || null
  );
}

export function classifyBannerPage(snap) {
  const s = snap || {};
  const text = String(s.text || "");
  const clickables = s.clickables || [];
  const inputs = s.inputs || [];
  const fileInputs = s.fileInputs || [];
  const dialogs = s.dialogs || [];
  if (isLoginUrl(s.url) || isLoginText(text)) return { status: "login" };

  const hasFile = fileInputs.length > 0;
  const urlInputs = inputs.filter(isUrlInput);
  const altInputs = inputs.filter(isAltInput);
  const dlgText = dialogs.map((d) => d.text || "").join(" | ");
  const saveLike = clickables.some((c) => {
    if (c.disabled) return false;
    const t = compact(c.text || "");
    return /^(저장하기|저장|등록하기|등록|추가하기|적용|바로적용|확인)$/.test(t);
  });
  const confirmInDialog = clickables.some((c) => c.inDialog && !c.disabled && /(추가하기|저장|등록|확인)/.test(compact(c.text || "")));

  if (hasFile && urlInputs.length > 0 && (saveLike || confirmInDialog)) {
    return {
      status: dialogs.length ? "banner-dialog" : "banner-form",
      dialogText: dlgText,
      hasFile,
      urlCount: urlInputs.length,
      altCount: altInputs.length,
    };
  }

  const titleInput = inputs.find(isTitleInput);
  const bannerSwitch = findBannerSwitch(s);
  if (titleInput || bannerSwitch) {
    return {
      status: "article-form-edit",
      titleValue: titleInput ? titleInput.value : null,
      bannerOn: bannerSwitch ? String(bannerSwitch.checked) === "true" : null,
      bannerSwitchFound: !!bannerSwitch,
    };
  }

  const createBtn = clickables.find((c) => compact(c.text || "") === "글양식만들기" || compact(c.ariaLabel || "") === "글양식만들기");
  // 실측 진단: 데이터 로딩 중에는 '글양식 만들기' button 이 disabled 로 렌더링된다 → 아직 판단 보류(loading).
  if (createBtn && createBtn.disabled) return { status: "loading", hint: "article-form-list-loading" };
  const editBtns = clickables.filter((c) => !c.disabled && compact(c.text || "") === "수정");
  const tabChips = clickables.filter((c) => c.role === "tab" && /^(통합게시판|상품등록게시판)$/.test(compact(c.text || "")));
  if (createBtn || (editBtns.length && /글양식/.test(text)) || (tabChips.length && /양식\s*제목|설정된\s*글양식이\s*없습니다/.test(text))) {
    return { status: "article-form-list" };
  }

  const entryBtn = findBannerEntry(s);
  if (entryBtn) return { status: "banner-entry", entryText: entryBtn.text || entryBtn.ariaLabel };

  // 링크 수집(꾸미기/배너/위젯/레이아웃/스킨/타이틀/카페 대문/글양식)
  const links = [];
  const seen = new Set();
  for (const c of clickables) {
    const txt = (c.text || "") + " " + (c.ariaLabel || "");
    if (!/꾸미기|배너|위젯|레이아웃|스킨|타이틀|카페\s*대문|글양식/.test(txt)) continue;
    const href = String(c.href || "");
    if (!href) continue;
    try {
      const u = new URL(href, s.url || undefined);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (seen.has(u.href)) continue;
      seen.add(u.href);
      links.push({ url: u.href, text: String(c.text || c.ariaLabel || "").trim().slice(0, 40) });
    } catch (e) {}
  }
  if (links.length) return { status: "links", links };
  return { status: "none", links: [] };
}

// ------------------------------------------------------------------ 진단 저장

async function dumpBannerDiagnostics(page, cafe, infoObj) {
  const stamp = timestampSlug();
  const shotPath = path.join(LOG_DIR, `err_banner_${cafe.slug}_${stamp}.png`);
  const diagPath = path.join(LOG_DIR, `diag_banner_${cafe.slug}_${stamp}.json`);
  let shotOk = false;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
  let snap = null;
  try {
    if (page) {
      await page.screenshot({ path: shotPath, fullPage: true, timeout: T(15000) });
      shotOk = true;
    }
  } catch (e) {}
  try {
    if (page) snap = await scanPage(page);
  } catch (e) {}
  const diag = {
    at: nowIso(),
    cafe: { key: cafe.key, slug: cafe.slug, label: cafe.label, profile: cafe.profile, linkUrl: cafe.linkUrl, alt: cafe.alt },
    home: HOME_DIR,
    statePath: STATE_PATH,
    url: snap ? snap.url : "",
    title: snap ? snap.title : "",
    shot: shotOk ? shotPath : null,
    info: infoObj || {},
    textSample: snap ? String(snap.text || "").slice(0, 6000) : "",
    clickables: snap ? snap.clickables.slice(0, 80).map((c) => ({ tag: c.tag, role: c.role, text: c.text, ariaLabel: c.ariaLabel, disabled: c.disabled, inDialog: c.inDialog, checked: c.checked, href: c.href, id: c.id, scope: c.scope, ctx: c.ctx })) : [],
    inputs: snap ? snap.inputs.slice(0, 60).map((i) => ({ tag: i.tag, type: i.type, ariaLabel: i.ariaLabel, placeholder: i.placeholder, value: i.value, disabled: i.disabled, readonly: i.readonly, id: i.id, name: i.name, scope: i.scope, ctx: i.ctx })) : [],
    fileInputs: snap ? snap.fileInputs.slice(0, 20) : [],
    dialogs: snap ? snap.dialogs.slice(0, 20).map((d) => ({ text: d.text })) : [],
    rows: snap ? snap.rows.slice(0, 80) : [],
    images: snap ? snap.images.slice(0, 30) : [],
  };
  try {
    fs.writeFileSync(diagPath, JSON.stringify(diag, null, 2), "utf8");
  } catch (e) {}
  warn(`진단 저장: ${shotOk ? shotPath : "(스크린샷 실패)"} / ${diagPath}`);
  return { shotPath: shotOk ? shotPath : null, diagPath, diag };
}

// ------------------------------------------------------------------ 로그인 / cafeId

export async function hasNaverLogin(context) {
  try {
    let cookies = [];
    try {
      cookies = await context.cookies("https://naver.com");
    } catch (e) {
      cookies = await context.cookies();
    }
    const names = new Set((cookies || []).map((c) => c.name));
    return names.has("NID_AUT") && names.has("NID_SES");
  } catch (e) {
    return false;
  }
}

function extractCafeIdFromText(s) {
  const t = String(s || "");
  let m = t.match(/cafes\/(\d{3,})/);
  if (m) return m[1];
  m = t.match(/g_sClubId\s*=\s*["']?(\d{3,})/);
  if (m) return m[1];
  m = t.match(/@(\d{3,})/);
  if (m) return m[1];
  return "";
}
export { extractCafeIdFromText };

export async function resolveClubId(page, cafe, state) {
  const cs = ensureCafeState(state, cafe);
  for (const v of [cs.cafeId, cs.clubId, cafe.clubId]) {
    const s = String(v == null ? "" : v).trim();
    if (/^\d{3,}$/.test(s)) return s;
  }
  info(`state.json 에 ${cafe.slug} cafeId 가 없어 카페 페이지에서 자동 조회합니다.`);
  try {
    await page.goto(`https://cafe.naver.com/${cafe.slug}`, { waitUntil: "domcontentloaded", timeout: T(45000) });
  } catch (e) {}
  const snap = await waitForScan(page, (s) => String(s.text || "").trim().length > 0, T(8000));
  const s2 = snap || (await scanPage(page));
  let id = extractCafeIdFromText(s2.url) || extractCafeIdFromText(s2.text);
  if (!id) {
    try {
      const html = await page.content();
      id = extractCafeIdFromText(html);
    } catch (e) {}
  }
  if (!id) {
    throw new StageError(
      "cafeId",
      `카페 ${cafe.slug} 의 cafeId(clubId)를 state.json 과 카페 페이지에서 찾지 못했습니다.`,
      EXIT.UI_FAILED
    );
  }
  cs.cafeId = id;
  saveState(state);
  return id;
}

// ------------------------------------------------------------------ 경로 탐색

// 후보 페이지 종류별 '결정 상태' 대기 시간. Studio 글양식 화면은 SPA 데이터 로딩을 기다려야 한다
// (실측 진단 2026-12-23T09:38Z: 로딩 중 스캔이 사이드바 링크만 보고 status="links" 로 즉시 건너뛰었음).
export function candidateDwellMs(via) {
  if (/^studio-article-form/.test(via || "")) return T(15000);
  if (/^studio-/.test(via || "")) return T(3000);
  return T(2500);
}

async function gotoAndSnap(page, url, first) {
  let gotoErr = null;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(45000) });
  } catch (e) {
    gotoErr = shortErr(e);
  }
  let snap = await waitForScan(page, (s) => isLoginUrl(s.url) || String(s.text || "").trim().length > 0, T(first ? 15000 : 8000));
  if (!snap) snap = await scanPage(page);
  return { snap, gotoErr };
}

function loginStageError() {
  return new StageError(
    "login",
    "LOGIN_REQUIRED: 관리 페이지가 네이버 로그인으로 이동했습니다. 기존 프로필의 로그인 세션을 확인해 주세요.",
    EXIT.LOGIN_REQUIRED
  );
}

export async function discoverBannerTarget(page, cafe, clubId, opts) {
  const queue = bannerCandidates(clubId, cafe.slug).map((c) => Object.assign({}, c));
  const seen = new Set();
  const tried = [];
  let n = 0;
  while (queue.length && n < 24) {
    const c = queue.shift();
    n++;
    if (!c.url || seen.has(c.url)) continue;
    seen.add(c.url);
    info(`후보 페이지 시도 [${n}]: ${c.url} (${c.via})`);
    const first = n === 1;
    const { snap: openSnap, gotoErr } = await gotoAndSnap(page, c.url, first);
    let snap = openSnap;
    let cls = classifyBannerPage(snap);
    if (isLoginUrl(snap.url) || isLoginText(snap.text)) throw loginStageError();
    // loading / links / none 은 "아직 판단 보류" — 결정 상태(목록/편집/배너 대화상자/배너 진입/로그인)가 될 때까지 폴링한다.
    if (!isDecisiveStatus(cls.status)) {
      const dwell = candidateDwellMs(c.via);
      const settled = await waitForScan(
        page,
        (s) => isLoginUrl(s.url) || isLoginText(s.text) || isDecisiveStatus(classifyBannerPage(s).status),
        dwell
      );
      snap = settled || (await scanPage(page));
      cls = classifyBannerPage(snap);
      if (isLoginUrl(snap.url) || isLoginText(snap.text)) throw loginStageError();
      info(`  → ${dwell}ms 대기 후 판별: ${cls.status}`);
    }
    tried.push({ url: c.url, via: c.via, finalUrl: snap.url, status: cls.status, gotoErr, title: snap.title });
    info(`  → 판별: ${cls.status}${gotoErr ? " (gotoErr: " + gotoErr + ")" : ""}`);
    if (["banner-dialog", "article-form-edit", "article-form-list", "banner-form"].includes(cls.status)) {
      return { target: c, cls, snap, tried };
    }
    if (cls.status === "banner-entry") {
      return { target: c, cls, snap, tried };
    }
    for (const l of cls.links || []) {
      if (!seen.has(l.url) && queue.length < 30) {
        queue.push({ url: l.url, via: `link:${(l.text || "").slice(0, 24)}`, from: c.via });
      }
    }
    if (tried.length >= 22) break;
  }
  return { target: null, tried };
}

// ------------------------------------------------------------------ Studio 글양식 > 배너 흐름

function findTitleInput(snap) {
  return (snap.inputs || []).find(isTitleInput) || null;
}

async function fillBannerCard(page, cardKey, t, warnings) {
  let snap = await scanPage(page);
  const inCard = (list) => (list || []).filter((x) => cardKeyOf(x) === cardKey || x.scope === cardKey);
  const chooseBtn = inCard(snap.clickables).find(
    (c) => !c.disabled && (compact(c.text || "") === "선택" || compact(c.ariaLabel || "") === "선택")
  );
  if (!chooseBtn) {
    throw new StageError("file-button", `배너 카드(${cardKey})의 '선택' 버튼을 찾지 못했습니다.`, EXIT.UI_FAILED);
  }
  let method = "chooser";
  let chooser = null;
  if (typeof page.waitForEvent === "function") {
    const chooserP = page.waitForEvent("filechooser", { timeout: T(8000) }).catch(() => null);
    await clickItem(chooseBtn);
    chooser = chooserP ? await chooserP : null;
  } else {
    await clickItem(chooseBtn);
  }
  if (chooser && typeof chooser.setFiles === "function") {
    await chooser.setFiles(t.filePath);
  } else {
    method = "direct";
    snap = await scanPage(page);
    const fi = (snap.fileInputs || [])[0];
    if (!fi) throw new StageError("file-input", "배너 이미지 파일 입력(input[type=file])을 찾지 못했습니다.", EXIT.UI_FAILED);
    const loc = refLocator(fi);
    if (typeof loc.setInputFiles !== "function") {
      throw new StageError("file-input", "파일 입력에 파일을 넣을 방법이 없습니다.", EXIT.UI_FAILED);
    }
    await loc.setInputFiles(t.filePath);
  }

  // 업로드 확인: 카드의 읽기전용 이미지 입력칸이 비어 있지 않게 되면 업로드 완료
  const uploaded = await waitForScan(page, (s) => {
    const imgInp = (s.inputs || []).find((i) => cardKeyOf(i) === cardKey && i.readonly);
    if (imgInp) return String(imgInp.value || "").trim().length > 0;
    return (s.inputs || []).some((i) => cardKeyOf(i) === cardKey && String(i.value || "").includes(t.fileName));
  }, T(15000));
  if (!uploaded) {
    throw new StageError("upload-wait", `배너 이미지 업로드가 확인되지 않았습니다: ${t.fileName} (${method})`, EXIT.UI_FAILED);
  }

  snap = await scanPage(page);
  const urlInp = (snap.inputs || []).find((i) => cardKeyOf(i) === cardKey && isUrlInput(i));
  if (!urlInp) throw new StageError("url-input", "배너 링크(URL) 입력칸을 찾지 못했습니다.", EXIT.UI_FAILED);
  await fillItem(urlInp, t.linkUrl);
  const urlOk = await waitForScan(page, (s) => {
    const i = (s.inputs || []).find((x) => cardKeyOf(x) === cardKey && isUrlInput(x));
    return !!i && String(i.value || "") === t.linkUrl;
  }, T(5000));
  if (!urlOk) throw new StageError("url-fill", "배너 링크 입력값이 입력한 값으로 확인되지 않았습니다.", EXIT.UI_FAILED);

  snap = await scanPage(page);
  // AI 대체 텍스트 추천이 끝날 때까지 입력칸이 비활성(disabled)일 수 있다 → 활성화를 기다린다.
  await waitForScan(page, (s) => {
    const i = (s.inputs || []).find((x) => cardKeyOf(x) === cardKey && isAltInput(x));
    return !i || !i.disabled;
  }, T(20000));
  snap = await scanPage(page);
  const altInp = (snap.inputs || []).find((i) => cardKeyOf(i) === cardKey && isAltInput(i));
  if (altInp && altInp.disabled) {
    throw new StageError("alt-disabled", "대체 텍스트 입력칸이 활성화되지 않았습니다(AI 추천 생성 중일 수 있음).", EXIT.UI_FAILED);
  }
  if (altInp) {
    await fillItem(altInp, t.alt);
    const altOk = await waitForScan(page, (s) => {
      const i = (s.inputs || []).find((x) => cardKeyOf(x) === cardKey && isAltInput(x));
      return !!i && String(i.value || "") === t.alt;
    }, T(5000));
    if (!altOk) throw new StageError("alt-fill", "배너 대체 텍스트 입력값이 입력한 값으로 확인되지 않았습니다.", EXIT.UI_FAILED);
  } else {
    warnings.push({ type: "alt-missing", message: `대체 텍스트(alt) 입력칸을 찾지 못했습니다: ${t.fileName}` });
    warn(`대체 텍스트(alt) 입력칸을 찾지 못했습니다 — ${t.fileName} 은 alt 없이 진행합니다.`);
  }
}

function countTextOccurrences(text, sub) {
  const hay = String(text || "");
  const needle = String(sub || "");
  if (!needle) return 0;
  return hay.split(needle).length - 1;
}

async function fillStudioBannerDialog(page, targets, warnings) {
  const result = { added: [], existing: [] };
  // 두 배너가 같은 UTM 링크를 쓰므로 '개수'로 이미 등록된 배너 수를 판단한다.
  const first = await scanPage(page);
  const wantUrl = targets[0].linkUrl;
  const existingCount = (first.inputs || []).filter((i) => isUrlInput(i) && String(i.value || "") === wantUrl).length;
  for (let idx = 0; idx < targets.length; idx++) {
    const t = targets[idx];
    if (idx < existingCount) {
      result.existing.push(t);
      info(`이미 등록된 배너(같은 UTM 링크): ${t.fileName}`);
      continue;
    }
    let snap = await scanPage(page);
    let card = pickEmptyCard(snap);
    if (!card) {
      const addBtn = (snap.clickables || []).find(
        (c) => c.inDialog && !c.disabled && (compact(c.text || "") === "배너추가" || compact(c.ariaLabel || "") === "배너추가")
      );
      if (!addBtn) {
        throw new StageError("banner-add", "빈 배너 카드가 없고 '배너 추가' 버튼도 찾지 못했습니다.", EXIT.UI_FAILED);
      }
      const before = listCardScopes(snap).length;
      await clickItem(addBtn);
      snap = await waitForScan(page, (s) => listCardScopes(s).length > before, T(6000));
      if (!snap) throw new StageError("banner-add", "'배너 추가' 후 새 배너 카드가 나타나지 않았습니다.", EXIT.UI_FAILED);
      card = pickEmptyCard(snap);
      if (!card) throw new StageError("banner-add", "새 배너 카드의 입력칸을 찾지 못했습니다.", EXIT.UI_FAILED);
    }
    info(`배너 카드 입력: ${t.fileName} (${card.scope})`);
    await fillBannerCard(page, card.scope, t, warnings);
    result.added.push(t);
  }

  const snap = await scanPage(page);
  const confirmBtn =
    (snap.clickables || []).find((c) => c.inDialog && !c.disabled && compact(c.text || "") === "추가하기") ||
    (snap.clickables || []).find((c) => !c.disabled && compact(c.text || "") === "추가하기");
  if (!confirmBtn) throw new StageError("dialog-confirm", "'추가하기' 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
  await clickItem(confirmBtn);
  const closed = await waitForScan(page, (s) => classifyBannerPage(s).status !== "banner-dialog", T(8000));
  if (!closed) throw new StageError("dialog-close", "'추가하기' 후 배너 대화상자가 닫히지 않았습니다.", EXIT.UI_FAILED);
  return result;
}

async function closeAnyDialog(page) {
  try {
    if (page.keyboard && page.keyboard.press) await page.keyboard.press("Escape");
  } catch (e) {}
  await sleep(T(200));
}

async function applyBoardsToForm(page) {
  let snap = await scanPage(page);
  // 편집 화면은 FullPageDialog(role=dialog) 안 → inDialog 여부와 무관하게 찾는다(실제 버튼: '적용 게시판' 행의 '추가').
  const openBtn = findBoardSelectOpenButton(snap);
  if (!openBtn) {
    warn("'적용 게시판 선택' 버튼을 찾지 못해 게시판 적용은 건너뜁니다.");
    return { applied: [], skipped: "no-button" };
  }
  await clickItem(openBtn);
  const dlg = await waitForScan(
    page,
    (s) => (s.clickables || []).some((c) => c.inDialog && c.role === "checkbox"),
    T(8000)
  );
  if (!dlg) throw new StageError("board-dialog", "'적용 게시판 선택' 대화상자가 열리지 않았습니다.", EXIT.UI_FAILED);
  snap = dlg;
  const boardName = (b) => String(b.ariaLabel || b.ctx || "").replace(/\(다른\s*글양식.*$/, "").trim();
  const boxes = (snap.clickables || []).filter((c) => c.inDialog && c.role === "checkbox");
  if (!boxes.length) {
    warn("게시판 목록(체크박스)을 찾지 못해 게시판 적용을 건너뜁니다.");
    await closeAnyDialog(page);
    return { applied: [], skipped: "no-checkbox" };
  }
  const anyChecked = boxes.some((b) => String(b.checked) === "true");
  if (!anyChecked) {
    // 다른 글양식 적용중 게시판은 건드리지 않고, 체크 안 된 게시판을 하나씩 새로 스캔하며 체크한다(React 재렌더 대비).
    for (let guard = 0; guard < 30; guard++) {
      const s = await scanPage(page);
      const now = (s.clickables || []).filter((c) => c.inDialog && c.role === "checkbox");
      if (!now.length) break;
      const target = now.find((b) => String(b.checked) !== "true" && !/다른\s*글양식/.test((b.ctx || "") + " " + (b.ariaLabel || "")));
      if (!target) break;
      await clickItem(target);
      await sleep(T(150));
    }
  }
  snap = await scanPage(page);
  const boxesAfter = (snap.clickables || []).filter((c) => c.inDialog && c.role === "checkbox");
  const chosen = boxesAfter
    .filter((b) => String(b.checked) === "true")
    .map(boardName)
    .filter(Boolean);
  if (!chosen.length) {
    warn("선택된 게시판이 없어 게시판 적용을 건너뜁니다.");
    await closeAnyDialog(page);
    return { applied: [], skipped: "no-eligible-board" };
  }
  const confirm = (snap.clickables || []).find((c) => c.inDialog && !c.disabled && compact(c.text || "") === "확인");
  if (!confirm) throw new StageError("board-confirm", "게시판 선택 대화상자의 '확인' 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
  await clickItem(confirm);
  await sleep(T(500));
  snap = await scanPage(page);
  if ((snap.dialogs || []).some((d) => /다른\s*글양식/.test(d.text || ""))) {
    const conf = (snap.clickables || []).find((c) => c.inDialog && !c.disabled && /^(확인|변경|적용)$/.test(compact(c.text || "")));
    if (conf) {
      await clickItem(conf);
      await sleep(T(400));
    }
  }
  return { applied: chosen };
}

export async function saveArticleForm(page) {
  let snap = await scanPage(page);
  const btn =
    (snap.clickables || []).find((c) => !c.inDialog && !c.disabled && compact(c.text || "") === "저장하기") ||
    (snap.clickables || []).find((c) => !c.disabled && compact(c.text || "") === "저장하기");
  if (!btn) return { ok: false, message: "'저장하기' 버튼을 찾지 못했습니다." };
  await clickItem(btn);
  const deadline = Date.now() + T(30000);
  let outcome = null;
  while (Date.now() <= deadline) {
    snap = await scanPage(page);
    // 알림(radix AlertDialog, role="alertdialog")만 본다 — 편집 화면 자체도 dialog(FullPageDialog)라서
    // 전체 dialogs 를 보면 편집 화면의 안내 문구(예: "...(최대 6개)")를 저장 오류로 오인한다.
    const alertTexts = (snap.dialogs || []).filter((d) => !d.role || d.role === "alertdialog").map((d) => d.text || "");
    const dlg = alertTexts.join(" | ");
    const all = String(snap.text || "") + " " + dlg;
    if (/글양식이\s*저장되었습니다/.test(all)) {
      outcome = { ok: true, message: "글양식이 저장되었습니다." };
      break;
    }
    const errText = alertTexts
      .filter((t) => /실패|오류|입력해\s*주세요|선택하세요|추가하시거나|최대\s*\d+개|잘못|권한이\s*없|삭제한\s*후\s*저장해/.test(t))
      .join(" | ");
    if (errText) {
      outcome = { ok: false, message: errText.slice(0, 300) };
      break;
    }
    await sleep(Math.min(T(300), 300));
  }
  if (!outcome) outcome = { ok: false, message: "저장 결과(성공/오류)를 확인하지 못했습니다." };
  if (outcome.ok) {
    snap = await scanPage(page);
    const okBtn = (snap.clickables || []).find((c) => c.inDialog && !c.disabled && compact(c.text || "") === "확인");
    if (okBtn) {
      try {
        await clickItem(okBtn);
      } catch (e) {}
    }
    await sleep(T(500));
  }
  return outcome;
}

async function verifyStudioForm(page, clubId, targets) {
  try {
    await page.goto(STUDIO_FORM_URL(clubId), { waitUntil: "domcontentloaded", timeout: T(45000) });
    let snap = await waitForScan(page, (s) => isLoginUrl(s.url) || classifyBannerPage(s).status === "article-form-list", T(20000));
    if (!snap) return { ok: false, detail: "글양식 목록이 로드되지 않았습니다." };
    if (isLoginUrl(snap.url)) return { ok: false, detail: "로그인으로 이동됨" };
    const editBtn = findOurFormEditButton(snap);
    if (!editBtn) return { ok: false, detail: `재조회한 글양식 목록에서 "${FORM_TITLE}" 양식을 찾지 못했습니다.` };
    await clickItem(editBtn);
    snap = await waitForScan(page, (s) => classifyBannerPage(s).status === "article-form-edit", T(12000));
    if (!snap) return { ok: false, detail: "글양식 편집 화면을 다시 열지 못했습니다." };
    const sw = findBannerSwitch(snap);
    if (sw && String(sw.checked) !== "true") return { ok: false, detail: "배너 사용 스위치가 OFF로 저장되었습니다." };
    const entry = findBannerEntry(snap);
    if (!entry) return { ok: false, detail: "저장된 배너 영역(이미지 수정/추가)을 찾지 못했습니다." };
    await clickItem(entry);
    const dlg = await waitForScan(page, (s) => classifyBannerPage(s).status === "banner-dialog", T(10000));
    if (!dlg) return { ok: false, detail: "배너 상세 대화상자를 다시 열지 못했습니다." };
    const urls = (dlg.inputs || []).filter(isUrlInput).map((i) => String(i.value || ""));
    const alts = (dlg.inputs || []).filter(isAltInput).map((i) => String(i.value || ""));
    const fileNames = (dlg.inputs || []).filter((i) => i.readonly).map((i) => String(i.value || ""));
    const wantUrl = targets[0].linkUrl;
    const wantAlt = targets[0].alt;
    const urlCount = urls.filter((v) => v === wantUrl).length;
    const altCount = alts.filter((v) => v === wantAlt).length;
    await closeAnyDialog(page);
    const altOk = alts.length === 0 ? true : altCount >= targets.length;
    const ok = urlCount >= targets.length && altOk;
    return {
      ok,
      detail: `urlCount=${urlCount}/${targets.length} altCount=${altCount}/${targets.length} files=${JSON.stringify(fileNames)}`,
      urlCount,
      altCount,
      fileNames,
    };
  } catch (e) {
    return { ok: false, detail: shortErr(e) };
  }
}

async function runStudioArticleFormFlow(page, cafe, clubId, opts, targets, diagExtra, warnings) {
  let snap = await scanPage(page);
  let cls = classifyBannerPage(snap);

  if (cls.status === "article-form-list") {
    const ourEdit = findOurFormEditButton(snap);
    let opened = false;
    if (ourEdit) {
      info(`기존 글양식 "${FORM_TITLE}" 수정으로 진입합니다.`);
      await clickItem(ourEdit);
      opened = true;
    } else {
      const createBtn = (snap.clickables || []).find((c) => !c.disabled && compact(c.text || "") === "글양식만들기");
      if (createBtn) {
        info(`새 글양식 "${FORM_TITLE}" 만들기로 진입합니다.`);
        await clickItem(createBtn);
        opened = true;
      } else {
        // 폴백: 버튼이 없으면 Studio 라우트가 받는 편집 URL(?tab=general&formId=new)로 직접 진입한다.
        warn("'글양식 만들기' 버튼이 없어 글양식 편집 URL(?tab=general&formId=new)로 직접 이동합니다.");
        warnings.push({ type: "direct-new-url", message: "글양식 목록에서 '글양식 만들기' 버튼을 찾지 못해 편집 URL(?formId=new)로 직접 진입했습니다 — 같은 제목 양식이 중복됐는지 확인해 주세요." });
        try {
          await page.goto(STUDIO_FORM_NEW_URL(clubId), { waitUntil: "domcontentloaded", timeout: T(45000) });
        } catch (e) {}
      }
    }
    const editor = opened
      ? await waitForScan(page, (s) => classifyBannerPage(s).status === "article-form-edit", T(15000))
      : await waitForScan(page, (s) => isLoginUrl(s.url) || classifyBannerPage(s).status === "article-form-edit", T(15000));
    if (!editor) throw new StageError("form-editor", "글양식 편집 화면(양식 제목/배너 스위치)이 열리지 않았습니다.", EXIT.UI_FAILED);
    snap = editor;
    cls = classifyBannerPage(snap);
  }
  if (cls.status !== "article-form-edit") {
    throw new StageError("form-editor", "글양식 편집 화면이 아닙니다: " + cls.status, EXIT.UI_FAILED);
  }
  diagExtra.stage = "form-editor";

  if (opts.dryRun) {
    const sw = findBannerSwitch(snap);
    const entry = findBannerEntry(snap);
    info("--dry-run: 글양식 편집 화면과 배너 입력 신호를 확인했습니다. 업로드/저장은 하지 않습니다.");
    info(`  · 양식 제목 입력칸: ${findTitleInput(snap) ? "있음" : "없음"} · 배너 스위치: ${sw ? String(sw.checked) : "없음"} · 배너 진입 버튼: ${entry ? entry.text || entry.ariaLabel : "없음"}`);
    return {
      exitCode: EXIT.OK,
      dryRun: true,
      status: "planned",
      formTitle: FORM_TITLE,
      plan: {
        title: FORM_TITLE,
        bannerSwitch: sw ? String(sw.checked) === "true" : false,
        entryButton: entry ? entry.text || entry.ariaLabel : null,
        assets: targets.map((t) => ({ kind: t.kind, file: t.fileName, linkUrl: t.linkUrl, alt: t.alt })),
        applyBoards: !opts.noApplyBoards,
      },
    };
  }

  // 1) 양식 제목
  let titleInput = findTitleInput(snap);
  if (!titleInput) throw new StageError("title-input", "양식 제목 입력칸을 찾지 못했습니다.", EXIT.UI_FAILED);
  if (normNfc(String(titleInput.value || "").trim()) !== FORM_TITLE) {
    info(`양식 제목 입력: "${FORM_TITLE}"`);
    await fillItem(titleInput, FORM_TITLE);
    const chk = await waitForScan(page, (s) => {
      const t = findTitleInput(s);
      return !!t && String(t.value || "").trim() === FORM_TITLE;
    }, T(5000));
    if (!chk) throw new StageError("title-fill", "양식 제목이 입력한 값으로 확인되지 않았습니다.", EXIT.UI_FAILED);
  }

  // 2) 배너 스위치 ON
  snap = await scanPage(page);
  const sw = findBannerSwitch(snap);
  if (!sw) throw new StageError("banner-switch", "'배너' 사용 스위치를 찾지 못했습니다.", EXIT.UI_FAILED);
  if (String(sw.checked) !== "true") {
    info("'배너' 사용 스위치를 켭니다.");
    await clickItem(sw);
    const on = await waitForScan(page, (s) => {
      const x = findBannerSwitch(s);
      return !!x && String(x.checked) === "true";
    }, T(5000));
    if (!on) throw new StageError("banner-switch", "'배너' 스위치를 켠 뒤 ON 상태로 확인되지 않았습니다.", EXIT.UI_FAILED);
  }

  // 3) 배너 편집 대화상자 열기
  snap = await scanPage(page);
  const entry = findBannerEntry(snap);
  if (!entry) throw new StageError("banner-entry", "배너 '이미지 추가/이미지 수정' 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
  info(`배너 대화상자 열기: "${entry.text || entry.ariaLabel}"`);
  await clickItem(entry);
  const dlg = await waitForScan(page, (s) => classifyBannerPage(s).status === "banner-dialog", T(10000));
  if (!dlg) throw new StageError("banner-dialog", "배너 이미지 추가 대화상자가 열리지 않았습니다(대화상자에 파일 입력/URL 입력 없음).", EXIT.UI_FAILED);
  diagExtra.stage = "banner-dialog";

  // 4) 카드 입력 (가로형 → 정사각)
  const dialogResult = await fillStudioBannerDialog(page, targets, warnings);
  diagExtra.stage = "dialog-confirmed";

  // 5) 적용 게시판(기본: 자동, --no-apply-boards 로 끄기)
  let appliedBoards = [];
  if (!opts.noApplyBoards && dialogResult.added.length) {
    diagExtra.stage = "apply-boards";
    const br = await applyBoardsToForm(page);
    appliedBoards = br.applied || [];
    if (br.skipped) warnings.push({ type: "boards-skipped", message: `게시판 적용 건너뜀: ${br.skipped}` });
  }

  // 6) 저장
  if (dialogResult.added.length) {
    diagExtra.stage = "save";
    const saved = await saveArticleForm(page);
    if (!saved.ok) throw new StageError("form-save", saved.message, EXIT.UI_FAILED);
    ok("저장 성공 신호 확인: " + saved.message);
  } else {
    info("새로 추가한 배너가 없어 저장은 생략합니다(이미 등록됨).");
  }

  // 7) 재조회 검증
  diagExtra.stage = "verify";
  const verified = await verifyStudioForm(page, clubId, targets);
  if (!verified.ok) {
    throw new StageError("verify", "저장 후 다시 열어 확인하지 못했습니다: " + verified.detail, EXIT.UNVERIFIED);
  }
  ok(`재조회 검증 OK (${verified.detail})`);

  return {
    exitCode: EXIT.OK,
    dryRun: false,
    formTitle: FORM_TITLE,
    added: dialogResult.added.map((t) => t.kind),
    existing: dialogResult.existing.map((t) => t.kind),
    appliedBoards,
    verified,
  };
}

// ------------------------------------------------------------------ 일반 배너 폼 흐름 (레거시/기타 후보 페이지용)

function hasLinkOnPage(snap, linkUrl) {
  if (String(snap.text || "").includes(linkUrl)) return true;
  return (snap.inputs || []).some((i) => String(i.value || "") === linkUrl);
}

async function runGenericBannerFlow(page, cls, cafe, clubId, opts, targets, diagExtra, warnings) {
  if (cls.status === "banner-entry") {
    const entry = findBannerEntry(await scanPage(page));
    if (!entry) throw new StageError("banner-entry", "배너 등록 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
    await clickItem(entry);
    const dlg = await waitForScan(page, (s) => {
      const st = classifyBannerPage(s).status;
      return st === "banner-dialog" || st === "banner-form";
    }, T(8000));
    if (!dlg) throw new StageError("banner-dialog", "배너 입력 폼이 열리지 않았습니다.", EXIT.UI_FAILED);
  }

  if (opts.dryRun) {
    const snap = await scanPage(page);
    info("--dry-run: 배너 입력 폼 신호를 확인했습니다. 업로드/저장은 하지 않습니다.");
    return { exitCode: EXIT.OK, dryRun: true, status: "planned", plan: { urlInputs: (snap.inputs || []).filter(isUrlInput).length, fileInputs: (snap.fileInputs || []).length, assets: targets.map((t) => ({ kind: t.kind, file: t.fileName, linkUrl: t.linkUrl, alt: t.alt })) } };
  }

  const added = [];
  const existing = [];
  // 두 배너가 같은 UTM 링크를 쓰므로 페이지에 이미 보이는 링크 '개수'로 기존 등록 수를 판단한다.
  const startSnap = await scanPage(page);
  const preexisting = countTextOccurrences(startSnap.text, targets[0].linkUrl);
  for (let idx = 0; idx < targets.length; idx++) {
    const t = targets[idx];
    if (idx < preexisting) {
      existing.push(t);
      info(`이미 등록된 배너(같은 UTM 링크): ${t.fileName}`);
      continue;
    }
    let snap = await scanPage(page);
    let fi = (snap.fileInputs || [])[0];
    if (!fi) throw new StageError("file-input", "배너 이미지 파일 입력(input[type=file])을 찾지 못했습니다.", EXIT.UI_FAILED);
    const chooseBtn = (snap.clickables || []).find(
      (c) => !c.disabled && /(이미지추가|사진추가|파일선택|업로드|선택)/.test(compact((c.text || "") + " " + (c.ariaLabel || "")))
    );
    let usedChooser = false;
    if (chooseBtn && typeof page.waitForEvent === "function") {
      const chooserP = page.waitForEvent("filechooser", { timeout: T(6000) }).catch(() => null);
      await clickItem(chooseBtn);
      const chooser = await chooserP;
      if (chooser && typeof chooser.setFiles === "function") {
        await chooser.setFiles(t.filePath);
        usedChooser = true;
      }
    }
    if (!usedChooser) {
      const loc = refLocator(fi);
      if (typeof loc.setInputFiles !== "function") throw new StageError("file-input", "파일 입력에 파일을 넣을 방법이 없습니다.", EXIT.UI_FAILED);
      await loc.setInputFiles(t.filePath);
    }
    await waitForScan(page, (s) => {
      if (String(s.text || "").includes(t.fileName)) return true;
      return (s.inputs || []).some((i) => String(i.value || "").includes(t.fileName));
    }, T(6000));

    snap = await scanPage(page);
    const urlInp = (snap.inputs || []).find(isUrlInput);
    if (!urlInp) throw new StageError("url-input", "배너 링크(URL) 입력칸을 찾지 못했습니다.", EXIT.UI_FAILED);
    await fillItem(urlInp, t.linkUrl);
    const urlOk = await waitForScan(page, (s) => (s.inputs || []).some((i) => isUrlInput(i) && String(i.value || "") === t.linkUrl), T(5000));
    if (!urlOk) throw new StageError("url-fill", "배너 링크 입력값이 확인되지 않았습니다.", EXIT.UI_FAILED);
    snap = await scanPage(page);
    const altInp = (snap.inputs || []).find(isAltInput);
    if (altInp) {
      await fillItem(altInp, t.alt);
    } else {
      warnings.push({ type: "alt-missing", message: `대체 텍스트(alt) 입력칸을 찾지 못했습니다: ${t.fileName}` });
    }
    snap = await scanPage(page);
    const saveBtn = (snap.clickables || []).find((c) => !c.disabled && /^(저장|저장하기|등록|등록하기|추가하기|확인|적용|바로적용)$/.test(compact(c.text || "")));
    if (!saveBtn) throw new StageError("save-button", "저장 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
    await clickItem(saveBtn);
    const okSnap = await waitForScan(page, (s) => /저장되었습니다|등록되었습니다|반영되었습니다|성공적으로|추가되었습니다/.test(String(s.text || "") + " " + (s.dialogs || []).map((d) => d.text || "").join(" ")), T(8000));
    if (!okSnap) throw new StageError("save-result", "저장 성공 신호를 확인하지 못했습니다.", EXIT.UI_FAILED);
    const okBtn = (okSnap.clickables || []).find((c) => c.inDialog && !c.disabled && compact(c.text || "") === "확인");
    if (okBtn) {
      try {
        await clickItem(okBtn);
      } catch (e) {}
    }
    await sleep(T(300));
    added.push(t);
  }

  if (added.length) {
    const cur = safeUrl(page);
    try {
      await page.goto(cur, { waitUntil: "domcontentloaded", timeout: T(45000) });
    } catch (e) {}
    const vs = (await waitForScan(page, (s) => String(s.text || "").trim().length > 0, T(8000))) || (await scanPage(page));
    const missing = targets.filter((t) => !hasLinkOnPage(vs, t.linkUrl));
    if (missing.length) {
      return { exitCode: EXIT.UNVERIFIED, detail: `재조회에서 링크 ${targets.length - missing.length}/${targets.length}개만 확인됨`, added: added.map((t) => t.kind), existing: existing.map((t) => t.kind) };
    }
  }
  return { exitCode: EXIT.OK, dryRun: false, added: added.map((t) => t.kind), existing: existing.map((t) => t.kind), verified: { ok: true, detail: "generic-reload-ok" } };
}

// ------------------------------------------------------------------ 실행 (카페 1개)

async function runCafe(cafe, opts, state, bannerKeys) {
  const cs = ensureCafeState(state, cafe);
  info(`===== ${cafe.label} 배너 세팅 시작 =====`);
  const assets = resolveBannerAssets();
  for (const k of Object.keys(assets)) {
    info(`배너 자산: ${assets[k].file} ${assets[k].width}×${assets[k].height} ${assets[k].bytes}bytes`);
  }
  const targets = bannerKeys.map((k) => ({
    kind: k,
    filePath: assets[k].path,
    fileName: BANNERS[k].file,
    linkUrl: cafe.linkUrl,
    alt: cafe.alt,
  }));

  const chromium = await loadChromium();
  const { context, channel } = await launchBrowser(chromium, cafe.profile);
  info(`브라우저 실행: channel=${channel} profile=${cafe.profile} headless=${process.env.CAFE_BANNER_HEADLESS === "1"}`);
  let page = context.pages()[0] || (await context.newPage());
  try {
    page.on("dialog", async (d) => {
      const msg = d.message();
      try {
        info(`[dialog] ${String(msg).slice(0, 200)}`);
        await d.accept();
      } catch (e) {}
    });
  } catch (e) {}

  const diagExtra = { stage: "start", clubId: null, tried: [], warnings: [], assets: Object.values(assets).map((a) => ({ key: a.key, file: a.file, width: a.width, height: a.height, bytes: a.bytes, sha256: a.sha256 })) };
  const warnings = diagExtra.warnings;
  try {
    diagExtra.stage = "login";
    if (!(await hasNaverLogin(context))) {
      throw new StageError(
        "login",
        "LOGIN_REQUIRED: 기존 프로필(" + cafe.profile + ")에 네이버 로그인 세션(NID_AUT/NID_SES)이 없습니다. 해당 프로필로 로그인된 Chrome 을 한 번 이용한 뒤 다시 실행해 주세요.",
        EXIT.LOGIN_REQUIRED
      );
    }
    info("네이버 로그인 세션 확인 (NID_AUT/NID_SES 있음)");

    diagExtra.stage = "clubId";
    const clubId = await resolveClubId(page, cafe, state);
    diagExtra.clubId = clubId;
    info(`cafeId(clubId)=${clubId}`);

    diagExtra.stage = "discover";
    const disc = await discoverBannerTarget(page, cafe, clubId, opts);
    diagExtra.tried = disc.tried;
    if (!disc.target) {
      const lines = disc.tried.map((t) => `${t.via}=${t.status}`).join(", ");
      throw new StageError(
        "discover",
        `모든 후보 페이지에서 배너 입력 폼/배너 진입 버튼을 찾지 못했습니다. 시도: ${lines || "(없음)"}`,
        EXIT.UI_FAILED
      );
    }
    page = page;
    const target = disc.target;
    const cls = disc.cls;
    info(`배너 입력 화면 발견: via=${target.via} url=${safeUrl(page)} status=${cls.status}`);
    diagExtra.targetVia = target.via;
    diagExtra.targetUrl = target.url;
    diagExtra.targetStatus = cls.status;

    let result;
    const viaStudioForm = /^studio-article-form/.test(target.via || "");
    if (["article-form-list", "article-form-edit"].includes(cls.status) || (viaStudioForm && cls.status === "banner-dialog")) {
      result = await runStudioArticleFormFlow(page, cafe, clubId, opts, targets, diagExtra, warnings);
    } else {
      result = await runGenericBannerFlow(page, cls, cafe, clubId, opts, targets, diagExtra, warnings);
    }

    const exitCode = result.exitCode || EXIT.OK;
    if (!result.dryRun) {
      if (exitCode === EXIT.UNVERIFIED) {
        cs.bannerSetup = Object.assign({}, cs.bannerSetup || {}, {
          status: "unverified",
          via: target.via,
          linkUrl: cafe.linkUrl,
          alt: cafe.alt,
          banners: targets.map((t) => ({ kind: t.kind, file: t.fileName, linkUrl: t.linkUrl, alt: t.alt })),
          detail: result.detail || null,
          unverifiedAt: nowIso(),
        });
        saveState(state);
      } else {
        cs.bannerSetup = {
          status: "done",
          via: target.via,
          formTitle: result.formTitle || null,
          linkUrl: cafe.linkUrl,
          alt: cafe.alt,
          banners: targets.map((t) => ({ kind: t.kind, file: t.fileName, linkUrl: t.linkUrl, alt: t.alt, added: (result.added || []).includes(t.kind), existed: (result.existing || []).includes(t.kind) })),
          appliedBoards: (result.appliedBoards && result.appliedBoards.length ? result.appliedBoards : (cs.bannerSetup && cs.bannerSetup.appliedBoards) || []),
          verified: result.verified || null,
          verifiedAt: nowIso(),
        };
        saveState(state);
      }
    }

    ok(`===== ${cafe.label} 완료: exit=${exitCode} via=${target.via} added=${(result.added || []).join(",") || "-"} existing=${(result.existing || []).join(",") || "-"} warnings=${warnings.length} =====`);
    return Object.assign(
      {
        cafe: cafe.key,
        slug: cafe.slug,
        clubId,
        exitCode,
        via: target.via,
        targetUrl: target.url,
        formTitle: result.formTitle || null,
        warnings,
      },
      result
    );
  } catch (e) {
    let diag = null;
    try {
      diag = await dumpBannerDiagnostics(page, cafe, Object.assign({ error: shortErr(e), code: e && e.code ? e.code : EXIT.ERROR, warnings }, diagExtra));
    } catch (e2) {}
    const wrapped = e instanceof StageError ? e : new StageError(e && e.stage ? e.stage : diagExtra.stage, shortErr(e), e && e.code ? e.code : EXIT.ERROR);
    if (diag) {
      wrapped.diagPath = diag.diagPath;
      wrapped.shotPath = diag.shotPath;
    }
    try {
      const code = wrapped.code || EXIT.ERROR;
      if (code === EXIT.UI_FAILED) {
        cs.bannerSetup = Object.assign({}, cs.bannerSetup || {}, {
          status: "failed",
          stage: wrapped.stage,
          lastError: shortErr(wrapped),
          failedAt: nowIso(),
        });
        saveState(state);
      } else if (code === EXIT.UNVERIFIED) {
        cs.bannerSetup = Object.assign({}, cs.bannerSetup || {}, {
          status: "unverified",
          stage: wrapped.stage,
          via: diagExtra.targetVia || null,
          linkUrl: cafe.linkUrl,
          alt: cafe.alt,
          detail: shortErr(wrapped),
          unverifiedAt: nowIso(),
        });
        saveState(state);
      }
    } catch (e3) {}
    throw wrapped;
  } finally {
    try {
      await context.close();
    } catch (e) {}
  }
}

// ------------------------------------------------------------------ selftest

function fail(errors, msg) {
  errors.push(msg);
}

export function runSelftest() {
  const errors = [];
  let checks = 0;
  const assert = (cond, msg) => {
    checks++;
    if (!cond) fail(errors, msg);
  };

  // 1) 정본 URL·alt 문자열 — 글자 하나까지
  assert(
    CAFE_DEFS.myungli.linkUrl === "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe",
    "myungli UTM URL 정본 일치"
  );
  assert(
    CAFE_DEFS.savejeong.linkUrl === "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe",
    "savejeong UTM URL 정본 일치"
  );
  assert(ALT_TEXT === "[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기", "대체 텍스트 정본 일치");
  assert(CAFE_DEFS.myungli.alt === ALT_TEXT && CAFE_DEFS.savejeong.alt === ALT_TEXT, "두 카페 alt 동일 정본");
  assert(CAFE_DEFS.myungli.clubId === "31837326" && CAFE_DEFS.savejeong.clubId === "31837305", "clubId 정본 (31837326 / 31837305)");
  assert(CAFE_DEFS.myungli.slug === "moneysidejobnote" && CAFE_DEFS.savejeong.slug === "savejeongins", "slug 정본");
  assert(/\?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe$/.test(CAFE_DEFS.myungli.linkUrl), "myungli UTM 파라미터 순서 보존");
  assert(/\?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe$/.test(CAFE_DEFS.savejeong.linkUrl), "savejeong UTM 파라미터 순서 보존");
  assert(!CAFE_DEFS.myungli.linkUrl.includes("savejeongins") && !CAFE_DEFS.savejeong.linkUrl.includes("moneysidejobnote"), "카페별 UTM 소스 교차 오염 없음");
  assert(CAFE_DEFS.myungli.linkUrl.length <= 600 && CAFE_DEFS.savejeong.linkUrl.length <= 600, "Studio URL 입력 제한(600 byte) 이내");
  assert(ALT_TEXT.length <= 200, "Studio 대체 텍스트 제한(200자) 이내");
  assert(FORM_TITLE.length > 0 && FORM_TITLE.length <= 30, "글양식 제목 제한(30자) 이내");
  assert(CAFE_DEFS.myungli.profile === "C:\\myungli-profile" && CAFE_DEFS.savejeong.profile === "C:\\savejeong-profile", "프로필 경로 정본");

  // 2) 배너 자산 (repo 안 banners/)
  for (const key of ["wide", "square"]) {
    const def = BANNERS[key];
    const p = resolveBannerPath(def.file);
    const png = p ? readPngInfo(p) : null;
    assert(!!png, `배너 자산 존재: ${def.file}`);
    if (png) {
      assert(png.width === def.width && png.height === def.height, `${def.file} 크기 ${def.width}×${def.height} (got ${png.width}×${png.height})`);
      assert(png.bytes > 10000 && png.bytes < 10 * 1024 * 1024, `${def.file} 용량 10MB 이내 (${png.bytes} bytes)`);
      assert(/^[0-9a-f]{64}$/.test(png.sha256), `${def.file} sha256 계산`);
    }
  }
  assert(BANNERS.wide.file === "caronda-banner-wide-v2.png" && BANNERS.square.file === "caronda-banner-square-v2.png", "배너 파일명 정본 (v2)");

  // 3) 후보 경로 순서
  const cands = bannerCandidates("31837326", "moneysidejobnote");
  assert(cands.length >= 10, `후보 경로 10개 이상 (got ${cands.length})`);
  assert(cands[0].url === "https://studio.cafe.naver.com/@31837326/article/form" && cands[0].via === "studio-article-form", "1순위 = Studio 글양식(실측 배너 UI)");
  assert(cands.some((c) => c.url === "https://studio.cafe.naver.com/@31837326/decorate/banner"), "Studio decorate/banner 후보 포함");
  assert(cands.some((c) => c.url === "https://cafe.naver.com/ManageLayout.nhn?clubid=31837326"), "ManageLayout.nhn 후보 포함");
  assert(cands.some((c) => c.url === "https://cafe.naver.com/ManageHome.nhn?clubid=31837326"), "ManageHome.nhn 후보 포함");
  assert(cands.some((c) => c.url === "https://cafe.naver.com/ManageSkin.nhn?search.clubid=31837326"), "ManageSkin.nhn 후보 포함");
  assert(cands.some((c) => c.url === "https://cafe.naver.com/ManageWidget.nhn?search.clubid=31837326"), "ManageWidget.nhn 후보 포함");
  assert(cands.some((c) => c.url === "https://studio.cafe.naver.com/@31837326"), "Studio 홈(좌측 메뉴 링크 탐색) 후보 포함");
  const urls = cands.map((c) => c.url);
  assert(new Set(urls).size === urls.length, "후보 URL 중복 없음");
  const sj = bannerCandidates("31837305", "savejeongins");
  assert(sj[0].url.includes("/@31837305/") && sj.some((c) => c.url.includes("clubid=31837305")), "savejeong 후보 경로에 31837305 반영");

  // 4) 분류기
  const mkSnap = (o) => Object.assign({ url: "https://studio.cafe.naver.com/@31837326/article/form", title: "", text: "", clickables: [], inputs: [], fileInputs: [], dialogs: [], rows: [], images: [] }, o);
  assert(classifyBannerPage(mkSnap({ url: "https://nid.naver.com/nidlogin.login?mode=form" })).status === "login", "분류: 로그인 URL");
  assert(classifyBannerPage(mkSnap({ text: "네이버 로그인 아이디 비밀번호 로그인 상태 유지" })).status === "login", "분류: 로그인 화면 텍스트");
  assert(
    classifyBannerPage(mkSnap({ text: "글양식", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "글양식 만들기", ariaLabel: "", disabled: false, inDialog: false }] })).status === "article-form-list",
    "분류: 글양식 목록(글양식 만들기)"
  );
  assert(
    classifyBannerPage(mkSnap({ text: "글양식", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "수정", ariaLabel: "", disabled: false, inDialog: false, ctx: "카온다 제휴 배너" }] })).status === "article-form-list",
    "분류: 글양식 목록(수정 버튼)"
  );
  assert(
    classifyBannerPage(mkSnap({ inputs: [{ ref: "cms-1", id: "form-title", ariaLabel: "", placeholder: "제목을 입력해 주세요.", value: "" }], clickables: [{ ref: "cms-2", tag: "button", role: "switch", ariaLabel: "배너", checked: "false", text: "" }] })).status === "article-form-edit",
    "분류: 글양식 편집(양식 제목/배너 스위치)"
  );
  const dlgSnap = mkSnap({
    inputs: [
      { ref: "cms-1", ariaLabel: "", placeholder: "이미지 추가", value: "", readonly: true, scope: "article-form-banner-card-1", id: "banner-image-1" },
      { ref: "cms-2", ariaLabel: "URL 입력", placeholder: "http:// 또는 https://로 시작하는 URL", value: "", id: "banner-url-1", scope: "article-form-banner-card-1" },
      { ref: "cms-3", ariaLabel: "대체 텍스트", placeholder: "배너 내용과 동일한 텍스트 문구 입력", value: "", id: "banner-alt-1", scope: "article-form-banner-card-1" },
    ],
    fileInputs: [{ ref: "cms-9", ariaLabel: "배너 이미지 파일 선택", id: "", scope: "", inDialog: true }],
    dialogs: [{ text: "이미지 추가 배너 이미지와 URL을 설정합니다." }],
    clickables: [
      { ref: "cms-4", tag: "button", role: "", text: "선택", ariaLabel: "", disabled: false, inDialog: true, scope: "article-form-banner-card-1" },
      { ref: "cms-5", tag: "button", role: "", text: "추가하기", ariaLabel: "", disabled: false, inDialog: true },
      { ref: "cms-6", tag: "button", role: "", text: "배너 추가", ariaLabel: "", disabled: false, inDialog: true },
    ],
  });
  assert(classifyBannerPage(dlgSnap).status === "banner-dialog", "분류: 배너 대화상자");
  assert(pickEmptyCard(dlgSnap) && pickEmptyCard(dlgSnap).scope === "article-form-banner-card-1", "빈 배너 카드 탐색");
  assert(cardKeyOf({ id: "banner-url-7", scope: "" }) === "banner-card-7", "카드 키: id 폴백(banner-url-N)");
  assert(cardKeyOf({ id: "banner-alt-3", scope: "article-form-banner-card-3" }) === "article-form-banner-card-3", "카드 키: scope 우선");
  assert(isUrlInput({ placeholder: "http:// 또는 https://로 시작하는 URL" }) === true && isUrlInput({ placeholder: "배너 내용과 동일한 텍스트 문구 입력" }) === false, "URL 입력칸 판별");
  assert(isAltInput({ placeholder: "배너 내용과 동일한 텍스트 문구 입력", ariaLabel: "대체 텍스트" }) === true, "alt 입력칸 판별");
  assert(isTitleInput({ placeholder: "제목을 입력해 주세요." }) === true, "양식 제목 입력칸 판별");
  const swSnap = mkSnap({ clickables: [{ ref: "cms-1", role: "switch", ariaLabel: "배너", checked: "true", text: "" }, { ref: "cms-2", role: "switch", ariaLabel: "본문 글양식", checked: "false", text: "" }] });
  const found = findBannerSwitch(swSnap);
  assert(found && found.ref === "cms-1", "배너 스위치만 선택");
  const editSnap2 = mkSnap({
    inputs: [{ ref: "cms-1", id: "form-title", placeholder: "제목을 입력해 주세요.", value: "" }, { ref: "cms-2", placeholder: "제목을 입력해 주세요.", value: "" }],
    clickables: [{ ref: "cms-3", role: "switch", ariaLabel: "배너", checked: "false", text: "" }],
  });
  assert(!!findTitleInput(editSnap2), "제목 입력칸 탐색");
  const entrySnap = mkSnap({ clickables: [{ ref: "cms-1", tag: "button", role: "", text: "이미지 추가", ariaLabel: "", disabled: false, inDialog: false }, { ref: "cms-2", tag: "button", role: "", text: "배너 추가", ariaLabel: "", disabled: false, inDialog: true }] });
  const e2 = findBannerEntry(entrySnap);
  assert(e2 && e2.ref === "cms-1", "배너 진입 버튼(대화상자 밖 우선)");
  const ourList = { clickables: [{ ref: "cms-1", tag: "button", role: "", text: "수정", ariaLabel: "", disabled: false, inDialog: false, ctx: `카온다 제휴 배너 적용 게시판 - 수정 삭제` }] };
  assert(findOurFormEditButton(ourList) && findOurFormEditButton(ourList).ref === "cms-1", "우리 글양식 수정 버튼 탐색");
  const otherList = { clickables: [{ ref: "cms-1", tag: "button", role: "", text: "수정", ariaLabel: "", disabled: false, inDialog: false, ctx: "다른 글양식 수정 삭제" }] };
  assert(findOurFormEditButton(otherList) === null, "다른 글양식은 건드리지 않음");
  const linkSnap = mkSnap({
    text: "네이버 카페 스튜디오",
    clickables: [
      { ref: "cms-1", tag: "a", role: "", text: "레이아웃", ariaLabel: "", href: "https://cafe.naver.com/ManageLayout.nhn?clubid=31837326", disabled: false, inDialog: false },
      { ref: "cms-2", tag: "a", role: "", text: "카페 대문", ariaLabel: "", href: "https://cafe.naver.com/ManageHome.nhn?clubid=31837326", disabled: false, inDialog: false },
      { ref: "cms-3", tag: "a", role: "", text: "게시판 관리", ariaLabel: "", href: "https://studio.cafe.naver.com/@31837326/article/board", disabled: false, inDialog: false },
    ],
  });
  const clsLinks = classifyBannerPage(linkSnap);
  assert(clsLinks.status === "links" && clsLinks.links.length === 2 && clsLinks.links[0].url.includes("ManageLayout"), "분류: 꾸미기/대문 링크 수집");

  // 4b) 실측 진단(2026-12-23T09:38Z, diag_banner_savejeongins_20261223-183807.json) 회귀
  assert(cands[1].url === "https://studio.cafe.naver.com/@31837326/article/form?tab=general&formId=new" && cands[1].via === "studio-article-form-new", "2순위 = Studio 글양식 편집 직접 URL(?tab=general&formId=new)");
  assert(DECISIVE_STATUSES.includes("article-form-list") && DECISIVE_STATUSES.includes("article-form-edit") && DECISIVE_STATUSES.includes("banner-dialog") && DECISIVE_STATUSES.includes("banner-entry") && DECISIVE_STATUSES.includes("login"), "결정 상태 목록");
  assert(!isDecisiveStatus("loading") && !isDecisiveStatus("links") && !isDecisiveStatus("none"), "loading/links/none 은 결정 상태가 아님(계속 대기)");
  const diagLinkClicks = [
    { tag: "a", role: "", text: "글양식", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageArticleForm.nhn?clubid=31837305&type=seone&boardType=L" },
    { tag: "a", role: "", text: "스킨", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageSkin.nhn?clubid=31837305" },
    { tag: "a", role: "", text: "타이틀", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837305" },
    { tag: "a", role: "", text: "카페 대문", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837305" },
    { tag: "a", role: "", text: "지난 카페 대문", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/savejeongins.cafe?iframe_url=/CafeGateHistory.nhn?clubid=31837305" },
  ];
  const diagChrome = classifyBannerPage(mkSnap({ url: "https://studio.cafe.naver.com/@31837305/article/form?tab=general", title: "알면 아끼는 보험·청구 노트 : 네이버 카페 스튜디오", text: "네이버 카페 스튜디오 카페 관리 홈", clickables: diagLinkClicks }));
  assert(diagChrome.status === "links" && diagChrome.links.length === 5 && diagChrome.links[0].url.includes("ManageArticleForm"), "실측 진단: 사이드바 레거시 링크 5개만 보이면 links(결정 아님)");
  // 로딩 중: '글양식 만들기'가 disabled + 사이드바 링크 → loading (links 로 떨어져 즉시 건너뛰지 않는다)
  const diagLoading = classifyBannerPage(mkSnap({ url: "https://studio.cafe.naver.com/@31837305/article/form?tab=general", text: "네이버 카페 스튜디오", clickables: diagLinkClicks.concat([{ tag: "button", role: "", text: "글양식 만들기", ariaLabel: "", disabled: true, inDialog: false }]) }));
  assert(diagLoading.status === "loading" && !isDecisiveStatus(diagLoading.status), "실측 진단: 목록 로딩 중(글양식 만들기 disabled) → loading(대기)");
  // 탭 칩 + 표 헤더만 있어도 글양식 목록으로 인식
  const listByTabs = classifyBannerPage(mkSnap({ text: "양식 제목 적용 게시판 관리 설정된 글양식이 없습니다.", clickables: [{ ref: "cms-1", tag: "button", role: "tab", text: "통합게시판", checked: "true" }, { ref: "cms-2", tag: "button", role: "tab", text: "상품등록게시판", checked: "false" }] }));
  assert(listByTabs.status === "article-form-list", "분류: 탭 칩(통합게시판)+표 헤더 → article-form-list");
  // 실제 편집 화면은 FullPageDialog(role=dialog) 안 → 버튼·입력칸 inDialog=true
  const dlgEditSnap = mkSnap({
    dialogs: [{ text: "글양식 만들기 양식 제목 적용 게시판", role: "dialog" }],
    inputs: [{ ref: "cms-1", id: "", ariaLabel: "", placeholder: "제목을 입력해 주세요.", value: "", disabled: false, readonly: false }],
    clickables: [
      { ref: "cms-2", tag: "button", role: "switch", ariaLabel: "배너", checked: "true", text: "", disabled: false, inDialog: true },
      { ref: "cms-3", tag: "button", role: "", text: "이미지 추가", ariaLabel: "", disabled: false, inDialog: true },
      { ref: "cms-4", tag: "button", role: "", text: "추가", ariaLabel: "", disabled: false, inDialog: true, ctx: "적용 게시판 0 추가" },
      { ref: "cms-5", tag: "button", role: "", text: "저장하기", ariaLabel: "", disabled: false, inDialog: true },
    ],
  });
  assert(classifyBannerPage(dlgEditSnap).status === "article-form-edit", "분류: 대화상자 안 글양식 편집 → article-form-edit");
  assert(!!findBannerEntry(dlgEditSnap) && findBannerEntry(dlgEditSnap).ref === "cms-3", "배너 진입: 대화상자 안 '이미지 추가'도 인식");
  assert(!!findBoardSelectOpenButton(dlgEditSnap) && findBoardSelectOpenButton(dlgEditSnap).ref === "cms-4", "적용 게시판 버튼: '추가' + ctx '적용 게시판' 인식");
  assert(findBannerEntry(mkSnap({ clickables: [{ ref: "cms-1", tag: "button", role: "", text: "배너 추가", ariaLabel: "", disabled: false, inDialog: true }] })) === null, "배너 대화상자 안 '배너 추가'는 진입 버튼 아님");

  // 5) 로그인 판별
  assert(isLoginUrl("https://nid.naver.com/nidlogin.login?mode=form&url=x") === true, "로그인 URL 판별");
  assert(isLoginUrl("https://studio.cafe.naver.com/@31837326/article/form") === false, "Studio URL 은 로그인 아님");
  assert(isLoginText("네이버 로그인 아이디 비밀번호 로그인 상태 유지") === true, "로그인 텍스트 판별");
  assert(isLoginText("네이버 카페 스튜디오 글양식 로그아웃") === false, "일반 페이지 텍스트는 로그인 아님");

  // 6) 인자 파싱
  const po = parseArgs(["--cafe", "all", "--dry-run", "--banner", "wide", "--no-apply-boards"]);
  assert(po.cafeTokens[0] === "all" && po.dryRun === true && po.bannerTokens[0] === "wide" && po.noApplyBoards === true, "인자 파싱");
  assert(JSON.stringify(resolveCafeKeys(["all"])) === JSON.stringify(["myungli", "savejeong"]), "--cafe all → 두 카페");
  assert(JSON.stringify(resolveCafeKeys(["moneysidejobnote"])) === JSON.stringify(["myungli"]), "카페 별칭(moneysidejobnote) → myungli");
  assert(JSON.stringify(resolveCafeKeys(["savejeongins", "myungli"])) === JSON.stringify(["savejeong", "myungli"]), "카페 순서 보존·중복 제거");
  assert(JSON.stringify(resolveBannerKeys([])) === JSON.stringify(["wide", "square"]), "기본 배너 2종(wide, square)");
  assert(JSON.stringify(resolveBannerKeys(["all", "wide"])) === JSON.stringify(["wide", "square"]), "--banner all → wide, square");
  let threw = false;
  try {
    parseArgs(["--bogus"]);
  } catch (e) {
    threw = true;
  }
  assert(threw, "알 수 없는 인자 → 오류");

  // 7) PNG 헤더 리더 (가짜 파일 없으면 skip)
  assert(readPngInfo("__not_a_file__") === null, "없는 파일 → null");

  // 8) 상태 구조
  const st = emptyState();
  const cs = ensureCafeState(st, CAFE_DEFS.myungli);
  assert(st.cafes.moneysidejobnote && cs.cafeId === "31837326", "state 기본 구조·cafeId 기본값");
  cs.menuSetup = { items: { notice: { status: "created" } } };
  ensureCafeState(st, CAFE_DEFS.myungli);
  assert(cs.menuSetup && cs.menuSetup.items.notice.status === "created", "기존 menuSetup 상태 보존");

  if (errors.length) {
    console.error("SELFTEST FAILED:");
    for (const e of errors) console.error("  - " + e);
    return EXIT.ERROR;
  }
  console.log(`SELFTEST OK: checks=${checks} banners=2 (wide 1080×240, square 640×640) candidates=${cands.length} urls=exact`);
  return EXIT.OK;
}

// ------------------------------------------------------------------ main

function printHelp() {
  console.log(`네이버 카페 2종(moneysidejobnote / savejeongins) — 카온다(caronda) 배너 v2 + 카페별 UTM 링크 자동 등록

사용법:
  node cafe_banner_setup.mjs --cafe all            두 카페 순차 등록 (가로형 + 정사각, 카페별 UTM 링크)
  node cafe_banner_setup.mjs --cafe myungli        (프로필 C:\\myungli-profile)
  node cafe_banner_setup.mjs --cafe savejeong      (프로필 C:\\savejeong-profile)
  node cafe_banner_setup.mjs --cafe all --dry-run  경로 탐색·화면 확인까지만 (업로드/저장 안 함)
  node cafe_banner_setup.mjs --selftest            정의·URL·분류·후보 경로 자체 검사 (브라우저 안 띄움)
  옵션: --banner all|wide|square (기본 all) · --no-apply-boards (글양식 게시판 자동 적용 끄기)

원칙: 기존 Chrome 프로필의 네이버 로그인 세션을 재사용합니다(재로그인·비밀번호 입력 없음).
      실패 시 logs\\diag_banner_<slug>_<ts>.json + logs\\err_banner_<slug>_<ts>.png 를 남기고 exit 7.
      저장 성공 신호 후 재조회에서 링크·대체 텍스트가 확인되지 않으면 exit 8.
`);
}

export function pickWorstCode(codes) {
  if (!codes || !codes.length) return EXIT.OK;
  if (codes.includes(EXIT.UI_FAILED)) return EXIT.UI_FAILED;
  if (codes.includes(EXIT.LOGIN_REQUIRED)) return EXIT.LOGIN_REQUIRED;
  if (codes.includes(EXIT.BROWSER)) return EXIT.BROWSER;
  if (codes.includes(EXIT.ASSET_MISSING)) return EXIT.ASSET_MISSING;
  if (codes.includes(EXIT.UNVERIFIED)) return EXIT.UNVERIFIED;
  if (codes.includes(EXIT.ERROR)) return EXIT.ERROR;
  return EXIT.OK;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    return EXIT.ERROR;
  }
  if (opts.help) {
    printHelp();
    return EXIT.OK;
  }
  if (opts.selftest) return runSelftest();
  if (!opts.cafeTokens.length) {
    console.error("--cafe all | myungli | savejeong 중 하나가 필요합니다. (--help 참조)");
    return EXIT.ERROR;
  }
  let keys;
  let bannerKeys;
  try {
    keys = resolveCafeKeys(opts.cafeTokens);
    bannerKeys = resolveBannerKeys(opts.bannerTokens);
  } catch (e) {
    console.error(e.message);
    return EXIT.ERROR;
  }

  LOG_TO_FILE = true;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
  CURRENT_LOG = `banner-run-${new Date().toISOString().slice(0, 10)}.log`;
  try {
    if (process.stdout && process.stdout.setDefaultEncoding) process.stdout.setDefaultEncoding("utf8");
  } catch (e) {}

  try {
    acquireRunLock();
    process.on("exit", releaseRunLock);
  } catch (e) {
    err(shortErr(e));
    return e && e.code ? e.code : EXIT.ERROR;
  }

  const state = loadState();
  const overall = [];
  const codes = [];
  for (const key of keys) {
    const cafe = CAFE_DEFS[key];
    try {
      const r = await runCafe(cafe, opts, state, bannerKeys);
      overall.push(Object.assign({ cafe: key, ok: true }, r));
      if (r.exitCode) codes.push(r.exitCode);
    } catch (e) {
      const code = e && e.code ? e.code : EXIT.ERROR;
      codes.push(code);
      err(`[${key}] 실패(${code}): ${shortErr(e)}`);
      if (e && e.diagPath) console.log(`  → 진단 파일: ${e.diagPath}`);
      if (e && e.shotPath) console.log(`  → 스크린샷: ${e.shotPath}`);
      const hints = {
        [EXIT.LOGIN_REQUIRED]: "해당 프로필로 로그인된 Chrome 세션을 확인한 뒤 다시 실행해 주세요(스크립트는 재로그인하지 않습니다).",
        [EXIT.ASSET_MISSING]: "C:\\naver-cafe-setup\\banners\\ 에 배너 PNG 2장을 내려받은 뒤 다시 실행해 주세요.",
        [EXIT.BROWSER]: "열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요.",
        [EXIT.UI_FAILED]: "logs 폴더의 diag_banner_*.json / err_banner_*.png 를 확인해 주세요.",
        [EXIT.UNVERIFIED]: "저장은 됐지만 재확인에 실패했습니다. 글양식 > 배너 화면을 직접 확인해 주세요.",
      };
      if (hints[code]) console.log("  → " + hints[code]);
      overall.push({ cafe: key, ok: false, code, error: shortErr(e), diagPath: e && e.diagPath ? e.diagPath : null, shotPath: e && e.shotPath ? e.shotPath : null });
    }
  }
  try {
    fs.writeFileSync(
      path.join(LOG_DIR, "last_banner_run.json"),
      JSON.stringify({ at: nowIso(), opts, bannerKeys, results: overall }, null, 2) + "\n",
      "utf8"
    );
  } catch (e) {}

  console.log("\n===== SUMMARY =====");
  for (const r of overall) {
    if (r.ok) {
      console.log(
        ` ${r.cafe}: OK (${r.dryRun ? "dry-run " : ""}via=${r.via || "-"} added=${(r.added || []).length} existing=${(r.existing || []).length} warnings=${(r.warnings || []).length})`
      );
      for (const w of r.warnings || []) console.log(`   ! ${w.type}: ${w.message}`);
      if (r.appliedBoards && r.appliedBoards.length) console.log(`   · 적용 게시판 ${r.appliedBoards.length}개: ${r.appliedBoards.slice(0, 12).join(", ")}${r.appliedBoards.length > 12 ? " …" : ""}`);
      if (r.verified && r.verified.detail) console.log(`   · 검증: ${r.verified.detail}`);
    } else {
      console.log(` ${r.cafe}: FAILED code=${r.code} — ${r.error}`);
    }
  }
  return pickWorstCode(codes);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main()
    .then((code) => process.exit(code))
    .catch((e) => {
      console.error("FATAL:", e && e.stack ? e.stack : e);
      process.exit(EXIT.ERROR);
    });
}
