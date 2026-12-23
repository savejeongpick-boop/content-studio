#!/usr/bin/env node
// C:\naver-cafe-setup\cafe_setup.mjs
// 네이버 카페 2종(moneysidejobnote / savejeongins) 개설 보조 + 초기 글 5편 등록 Playwright 스크립트
//
//   - myungli  카페: moneysidejobnote  · 프로필 C:\myungli-profile
//   - savejeong 카페: savejeongins     · 프로필 C:\savejeong-profile
//   - 설치 폴더: C:\naver-cafe-setup  (state.json / data\ / logs\)
//
// 사용법:
//   node cafe_setup.mjs --cafe myungli       myungli 카페 개설 확인 → 없으면 개설 보조 → 초기 글 5편
//   node cafe_setup.mjs --cafe savejeong     savejeong 카페 동일 진행
//   node cafe_setup.mjs --cafe all           두 카페를 차례로 진행
//   node cafe_setup.mjs --cafe myungli --seed-only   개설은 건너뛰고 초기 글만 등록
//   node cafe_setup.mjs --selftest           JSON/금지어/글자수/멱등성 검사 (브라우저 안 띄움)
//   node cafe_setup.mjs --plan               지금 상태와 다음 할 일만 출력 (브라우저 안 띄움)
//   node cafe_setup.mjs --retry-unverified   'unverified' 상태 글도 재시도
//
// 원칙:
//   - 카페 개설 화면(https://cafe.naver.com/ca-fe/home/create)은 '가능한 범위'에서 입력값만 미리 채운다.
//     실명확인·약관·캡차·최종 '만들기' 클릭은 눈에 보이는 Chrome 창에서 원영님이 직접 한다(최대 300초=5분 대기).
//     폼을 못 찾으면 exit 7 대신 수동 입력 안내를 띄우고 300초 더 기다린다(방탄 폴백).
//   - 캡차·본인인증을 우회하거나 자동으로 풀지 않는다.
//   - 글은 state.json 으로 멱등성 관리(attempting 기록 → posted 면 재실행 시 스킵 → 실패 시 재시도 가능).
//   - 게시판이 아직 없으면(기본 게시판만 있으면) keepDefaultBoardIfMissing 으로 사용 가능한 게시판에 올리고 로그로 안내.
//   - 실패 시 logs\err_*.png 스크린샷 + logs\diag_*.json 진단 저장.
//
// 종료 코드:
//   0 OK / 1 일반 오류 / 2 로그인 필요 / 4 브라우저 실패·PROFILE_BUSY
//   5 개설 미확인(시간 초과) / 6 캡차·수동 확인 필요 / 7 에디터/UI 셀렉터 실패 / 8 게시 결과 미확인
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   CAFE_SETUP_HOME, CAFE_SETUP_PROFILE_MYUNGLI, CAFE_SETUP_PROFILE_SAVEJEONG,
//   CAFE_SETUP_HEADLESS, CAFE_SETUP_CHANNEL, CAFE_SETUP_TIMEOUT_SCALE,
//   CAFE_SETUP_CREATE_WAIT_SEC, CAFE_SETUP_LOGIN_WAIT_SEC, CAFE_SETUP_NO_SANDBOX,
//   CAFE_SETUP_PLAYWRIGHT_DIR, CAFE_SETUP_MOCK_BROWSER, CAFE_SETUP_MOCK_SCENARIO,
//   CAFE_SETUP_TEST_NO_SANDBOX

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

// ------------------------------------------------------------------ 설정

export const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  BROWSER: 4,
  CREATE_UNCONFIRMED: 5,
  CAPTCHA: 6,
  UI_FAILED: 7,
  UNVERIFIED: 8,
};

const HOME_DIR = process.env.CAFE_SETUP_HOME || "C:\\naver-cafe-setup";
const STATE_PATH = path.join(HOME_DIR, "state.json");
const LOG_DIR = path.join(HOME_DIR, "logs");
const DATA_DIR = path.join(SCRIPT_DIR, "data");

const RAW_SCALE = Number(process.env.CAFE_SETUP_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(5, Math.round(ms * SCALE));
}
function secEnv(name, def) {
  const n = Number(process.env[name] || def);
  return Number.isFinite(n) && n > 0 ? n : def;
}
const CREATE_WAIT_MS = T(secEnv("CAFE_SETUP_CREATE_WAIT_SEC", 300) * 1000);
const LOGIN_WAIT_MS = T(secEnv("CAFE_SETUP_LOGIN_WAIT_SEC", 180) * 1000);

const CHROMIUM_SANDBOX = process.env.CAFE_SETUP_TEST_NO_SANDBOX !== "1";

export const CAFES = {
  myungli: {
    key: "myungli",
    slug: "moneysidejobnote",
    profile: process.env.CAFE_SETUP_PROFILE_MYUNGLI || "C:\\myungli-profile",
    dataFile: "moneysidejobnote.json",
    label: "myungli / moneysidejobnote",
  },
  savejeong: {
    key: "savejeong",
    slug: "savejeongins",
    profile: process.env.CAFE_SETUP_PROFILE_SAVEJEONG || "C:\\savejeong-profile",
    dataFile: "savejeongins.json",
    label: "savejeong / savejeongins",
  },
};

const ALIASES = {
  myungli: "myungli",
  moneysidejobnote: "myungli",
  // 2026-12-23 이전 슬러그(밑줄) — 예전 명령·문서 호환용으로만 남긴다(실제 주소로는 쓰지 않음).
  moneysidejob_note: "myungli",
  "moneysidejob-note": "myungli",
  savejeong: "savejeong",
  savejeongins: "savejeong",
  savejeong_ins: "savejeong",
  "savejeong-ins": "savejeong",
  all: "all",
};

// 이전 슬러그(_) → 새 슬러그. PC에 남아 있는 옛 state.json 키를 새 slug 로 옮길 때 쓴다.
export const LEGACY_SLUGS = {
  moneysidejob_note: "moneysidejobnote",
  savejeong_ins: "savejeongins",
};

// 2026-12-23 실제 SectionCreateCafe.e1846a7b.js 확인:
//   - 카페 주소: 영문 소문자+숫자만("카페 주소는 영문 소문자와 숫자만 사용 가능합니다."). 밑줄(_)·대문자·하이픈 불가.
//     최대 20바이트(maxByteCafeUrl = D = 20, "글자수가 초과되었습니다.").
//   - 가입 설정 옵션(ct): IMMEDIATELY_JOIN "공개(바로 가입)"/listLabel "공개 카페(바로 가입)",
//     AFTER_CONFIRM_JOIN "공개(가입 승인)", INVITE_JOIN "비공개(초대 승인)". 기본값은 IMMEDIATELY_JOIN.
//   - 카페 주제: 대분류는 apis.naver.com/cafe-home-web/cafe-home/v2/themecafes,
//     소분류는 /v1/directories/{themeId}/sub-directories 로 불러온다(대분류 선택 후 비동기 로딩 · 로딩 전까지 소분류 콤보박스 disabled).
export const CAFE_SLUG_RE = /^[a-z0-9]{2,30}$/;
export const CAFE_SLUG_MAX_BYTES = 20;
export function isValidCafeSlug(slug) {
  const s = String(slug || "");
  return CAFE_SLUG_RE.test(s) && Buffer.byteLength(s, "utf8") <= CAFE_SLUG_MAX_BYTES;
}

export const NAVER_OPEN_TYPES_20261223 = {
  IMMEDIATELY_JOIN: { label: "공개(바로 가입)", listLabel: "공개 카페(바로 가입)", description: "누구나 바로 가입할 수 있습니다." },
  AFTER_CONFIRM_JOIN: { label: "공개(가입 승인)", listLabel: "공개 카페(가입 승인)", description: "매니저 승인 후 가입할 수 있습니다." },
  INVITE_JOIN: { label: "비공개(초대 승인)", listLabel: "비공개 카페(초대 승인)", description: "초대를 통해 가입할 수 있습니다." },
};

// 2026-12-23 실제 API 확인 — 자주 쓰는 대분류와 하위 소분류(정확한 이름).
// 없는 이름을 childKeywords 에 넣으면 소분류 옵션이 0개라 '소분류=미입력'이 된다.
export const NAVER_THEMES_20261223 = {
  "경제/금융": [
    "증권", "보험", "재테크", "부동산", "세금/세무", "기업/산업", "경영",
    "광고/마케팅", "무역", "취업/창업", "경제동향/경제이론", "경제기관/단체", "경제/금융일반",
  ],
  "생활": ["맛집", "요리", "인테리어", "주거살림", "교통", "생활가전", "생활정보", "운세/풍수지리", "중고용품", "생활일반"],
  "건강/다이어트": ["식생활/식습관", "운동", "건강관리/건강식품", "다이어트", "질병/증상", "의료기관", "심리상담", "한방/대체의학", "건강/다이어트일반"],
};

// 2026-12-23 확인: 네이버 카페 PC(web-section SPA)의 카페 만들기 라우트는 `/ca-fe/home/create` 이다.
// (vue-router 상 `/home` 의 자식 라우트 `create` → `/home/create`). `/ca-fe/create` 는 어떤 라우트도 매칭하지 않아
// `#app` 이 `<!---->` 빈 화면으로 끝나고 입력 폼도 실명확인 블록도 나타나지 않는다 → code=7 의 원인.
const CREATE_URL_DEFAULT = "https://cafe.naver.com/ca-fe/home/create";
const CREATE_URL_CANDIDATES = (() => {
  const env = String(process.env.CAFE_SETUP_CREATE_URL || "").trim();
  const list = [
    env || CREATE_URL_DEFAULT,
    "https://cafe.naver.com/ca-fe/home/create",
    "https://cafe.naver.com/ca-fe/create",
    "https://section.cafe.naver.com/ca-fe/home/create",
  ];
  return [...new Set(list.filter(Boolean))];
})();
// /ca-fe/create, /ca-fe/home/create, section.cafe.naver.com/ca-fe/home/create ...
export const CREATE_ROUTE_RE = /\/ca-fe\/(?:home\/)?create(?:[/?#]|$)/i;
export function isCreateRouteUrl(url) {
  return CREATE_ROUTE_RE.test(String(url || ""));
}

const URLS = {
  base: "https://cafe.naver.com",
  create: CREATE_URL_CANDIDATES[0],
  home: "https://cafe.naver.com/ca-fe/home",
  login: "https://nid.naver.com/nidlogin.login",
  naver: "https://www.naver.com",
};

// ------------------------------------------------------------------ 공통 유틸

let LOG_TO_FILE = false;
let CURRENT_LOG = "run.log";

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
  return s.replace(/\s+/g, " ").slice(0, 300);
}

function timestampSlug() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// ------------------------------------------------------------------ 인자 파싱

export function parseArgs(argv) {
  const opts = {
    cafeTokens: [],
    selftest: false,
    plan: false,
    seedOnly: false,
    retryUnverified: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--cafe") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--cafe 뒤에 myungli | savejeong | all 이 필요합니다.", EXIT.ERROR);
      opts.cafeTokens.push(v);
    } else if (a.startsWith("--cafe=")) {
      opts.cafeTokens.push(a.slice("--cafe=".length));
    } else if (a === "--selftest") opts.selftest = true;
    else if (a === "--plan") opts.plan = true;
    else if (a === "--seed-only") opts.seedOnly = true;
    else if (a === "--retry-unverified") opts.retryUnverified = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new StageError("args", "알 수 없는 인자: " + a, EXIT.ERROR);
  }
  return opts;
}

export function resolveCafeKeys(tokens) {
  const keys = [];
  for (const t of tokens) {
    const k = ALIASES[String(t).toLowerCase()];
    if (!k) throw new StageError("args", `알 수 없는 카페 이름: ${t} (myungli | savejeong | all)`, EXIT.ERROR);
    if (k === "all") {
      for (const x of ["myungli", "savejeong"]) if (!keys.includes(x)) keys.push(x);
    } else if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}

// ------------------------------------------------------------------ 데이터 / 상태

export function loadCafeData(cafe) {
  const p = path.join(DATA_DIR, cafe.dataFile);
  if (!fs.existsSync(p)) throw new StageError("data", "데이터 파일이 없습니다: " + p + " (setup_cafe.ps1 을 다시 실행해 주세요)", EXIT.ERROR);
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

export function emptyState() {
  return { version: 1, updatedAt: null, cafes: {} };
}

// 예전 슬러그(_)로 저장된 state.json 항목을 새 슬러그 키로 옮긴다(진행 상태 보존).
export function migrateLegacySlugs(state) {
  if (!state || !state.cafes || typeof state.cafes !== "object") return state;
  for (const [oldSlug, newSlug] of Object.entries(LEGACY_SLUGS)) {
    const oldRec = state.cafes[oldSlug];
    if (!oldRec) continue;
    const newRec = state.cafes[newSlug];
    if (!newRec) {
      state.cafes[newSlug] = Object.assign({}, oldRec, { slug: newSlug });
    } else {
      // 새 키와 옛 키가 둘 다 있으면 새 키를 우선하되, 옛 키에만 있는 글 상태는 합친다(유실 방지).
      const mergedPosts = Object.assign({}, oldRec.posts || {}, newRec.posts || {});
      state.cafes[newSlug] = Object.assign({}, oldRec, newRec, { slug: newSlug, posts: mergedPosts });
    }
    delete state.cafes[oldSlug];
  }
  return state;
}

// 동시 실행 방지용 잠금(run.lock). 15분 넘은 잠금은 죽은 실행이 남긴 것으로 보고 무시한다.
const RUN_LOCK_PATH = path.join(HOME_DIR, "run.lock");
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
          `다른 cafe_setup.mjs 실행이 진행 중입니다(run.lock, ${Math.round(age / 1000)}초 전). 열린 실행 창을 닫고 15분 뒤 다시 시도해 주세요.`,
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

export function loadState() {
  if (!fs.existsSync(STATE_PATH)) return emptyState();
  try {
    const raw = fs.readFileSync(STATE_PATH, "utf8");
    const s = JSON.parse(raw);
    if (!s || typeof s !== "object") throw new Error("state.json 형식 오류");
    if (!s.cafes || typeof s.cafes !== "object") s.cafes = {};
    if (!s.version) s.version = 1;
    return migrateLegacySlugs(s);
  } catch (e) {
    // 깨진 state.json 은 버리지 않고 백업해 두고 새로 시작한다.
    try {
      const bak = STATE_PATH + ".corrupt-" + timestampSlug();
      fs.copyFileSync(STATE_PATH, bak);
      warn("state.json 이 손상되어 백업 후 새로 시작합니다: " + bak);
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

export function ensureCafeState(state, data) {
  const slug = data.slug;
  if (!state.cafes[slug]) {
    state.cafes[slug] = {
      slug,
      name: data.name,
      cafeId: null,
      created: false,
      createdVerifiedAt: null,
      posts: {},
    };
  }
  const cs = state.cafes[slug];
  if (!cs.posts) cs.posts = {};
  for (const p of data.posts) {
    if (!cs.posts[p.id]) cs.posts[p.id] = { status: "pending", attempts: 0 };
  }
  return cs;
}

// 글 하나의 다음 동작 결정(순수 함수 — selftest/테스트 대상)
//   posted    -> "skip"
//   unverified-> "skip-unverified" (--retry-unverified 면 "attempt")
//   pending / failed / attempting -> "attempt"
export function postDecision(rec, opts = {}) {
  if (!rec) return "attempt";
  if (rec.status === "posted") return "skip";
  // unverified = 결과 미확인, publishing = 등록 버튼을 누른 직후(결과 기록 전에 프로세스가 끊겼을 수 있음)
  // 둘 다 자동 재시도하면 중복 게시 위험이 있어 건너뛰고 --retry-unverified 로만 다시 시도한다.
  if ((rec.status === "unverified" || rec.status === "publishing") && !opts.retryUnverified) return "skip-unverified";
  return "attempt";
}

function markAttempting(state, slug, postId) {
  const rec = state.cafes[slug].posts[postId];
  rec.status = "attempting";
  rec.attempts = (rec.attempts || 0) + 1;
  rec.attemptingAt = nowIso();
  rec.lastError = null;
  saveState(state);
  return rec;
}
function markFailed(state, slug, postId, msg) {
  const rec = state.cafes[slug].posts[postId];
  rec.status = "failed";
  rec.lastError = String(msg).slice(0, 500);
  rec.failedAt = nowIso();
  saveState(state);
}
function markUnverified(state, slug, postId, msg, extra = {}) {
  const rec = state.cafes[slug].posts[postId];
  rec.status = "unverified";
  rec.lastError = String(msg).slice(0, 500);
  rec.unverifiedAt = nowIso();
  Object.assign(rec, extra);
  saveState(state);
}
function markPosted(state, slug, postId, info) {
  const rec = state.cafes[slug].posts[postId];
  rec.status = "posted";
  rec.postedAt = nowIso();
  rec.articleUrl = info.articleUrl || null;
  rec.boardUsed = info.boardUsed || null;
  rec.boardFallback = !!info.boardFallback;
  rec.lastError = null;
  saveState(state);
}

// ------------------------------------------------------------------ 순수 텍스트/판별 함수

export function normText(s) {
  return String(s || "")
    .replace(/[\s·・._\-\[\]()（）{}:：/|]/g, "")
    .toLowerCase();
}

// 게시판 메뉴 목록에서 글을 올릴 게시판을 고른다.
// 일치하는 메뉴가 없으면 keepDefaultBoardIfMissing: 기본 게시판(자유게시판 등)이나 첫 메뉴로 폴백한다.
export function findMenuForBoard(menus, boardName, opts = {}) {
  const keepDefault = opts.keepDefaultBoardIfMissing !== false;
  const list = Array.isArray(menus) ? menus.filter((m) => m && m.menuId) : [];
  if (!list.length) return { menu: null, fallback: true, reason: "no-menus" };
  const target = normText(boardName);
  if (target) {
    let m = list.find((x) => normText(x.text) === target);
    if (m) return { menu: m, fallback: false, reason: "exact" };
    m = list.find((x) => {
      const t = normText(x.text);
      return t && (t.includes(target) || target.includes(t));
    });
    if (m) return { menu: m, fallback: false, reason: "includes" };
    const token = normText(String(boardName).split(/[·・/]/)[0]);
    if (token.length >= 2) {
      m = list.find((x) => normText(x.text).includes(token));
      if (m) return { menu: m, fallback: false, reason: "token" };
    }
  }
  if (!keepDefault) return { menu: null, fallback: true, reason: "not-found" };
  const defaults = ["자유게시판", "자유", "전체글", "커뮤니티", "소통", "잡담", "가입인사", "인사", "질문"];
  for (const d of defaults) {
    const dn = normText(d);
    const m = list.find((x) => normText(x.text).includes(dn));
    if (m) return { menu: m, fallback: true, reason: "default-board" };
  }
  return { menu: list[0], fallback: true, reason: "first-menu" };
}

export function extractCafeIdFromText(text) {
  const s = String(text || "");
  const pats = [
    /\/cafes\/(\d{3,})/,
    /f-e\/cafes\/(\d{3,})/,
    /clubid\s*[=:"'\s]\s*(\d{3,})/i,
    /"cafeId"\s*:\s*"?(\d{3,})"?/i,
    /cafeId["'\s:=]+(\d{3,})/i,
    /search\.clubid=(\d{3,})/i,
  ];
  for (const p of pats) {
    const m = s.match(p);
    if (m) return m[1];
  }
  return null;
}

export function extractMenusFromHtml(html) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*?(?:href\s*=\s*["'][^"']*(?:\/menus\/|menuid=)(\d+)[^"']*["'])[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html || "")))) {
    const id = m[1];
    const text = m[2]
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
    if (id && text && !seen.has(id)) {
      seen.add(id);
      out.push({ menuId: id, text });
    }
  }
  return out;
}

export function extractArticleUrlFromUrl(url) {
  const s = String(url || "");
  if (!/cafe\.naver\.com/.test(s)) return null;
  if (/articleid=|articleId=|\/articles\/\d+/i.test(s)) return s;
  return null;
}

export function isNotFoundText(text) {
  return /존재하지 않는 카페|카페가 존재하지 않|찾으시는 카페가 없|페이지를 찾을 수 없|등록된 네이버 카페가 아|등록된 카페가 아|삭제된 카페|카페가 없습니다|개설되지 않은 카페|h2_notfound|notfound\.gif/i.test(
    String(text || "")
  );
}

// cafe.naver.com 은 euc-kr(KS_C_5601) HTML 을 준다. UTF-8 로만 읽으면 "등록된 네이버 카페가 아닙니다" 같은
// 문장이 깨져서 not-found 판정을 빠뜨린다(2026-12-23 실제 응답으로 확인: 없는 주소도 HTTP 200 + euc-kr 안내 페이지).
export function decodeCafeHtml(buf, contentType) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
  let head = "";
  try {
    head = new TextDecoder("utf-8").decode(bytes.slice(0, 2048));
  } catch (e) {}
  const eucKr = /euc-kr|ks_c_5601|ksc5601|cp949|ms949/i.test(String(contentType || "")) || /charset\s*=\s*["']?(euc-kr|ks_c_5601|ksc5601|cp949|ms949)/i.test(head);
  try {
    return new TextDecoder(eucKr ? "euc-kr" : "utf-8").decode(bytes);
  } catch (e) {
    try {
      return new TextDecoder("utf-8").decode(bytes);
    } catch (e2) {
      return "";
    }
  }
}

export function detectCaptchaText(text) {
  return /자동\s*입력\s*방지|보안\s*문자|로봇이\s*아닙니다|captcha|로봇인지 확인/i.test(String(text || ""));
}

// ------------------------------------------------------------------ 브라우저 로딩 / 실행

async function loadChromium() {
  if (process.env.CAFE_SETUP_MOCK_BROWSER) {
    const mod = await import(pathToFileURL(path.resolve(process.env.CAFE_SETUP_MOCK_BROWSER)).href);
    const c = mod.chromium || (mod.default && mod.default.chromium) || mod.default;
    if (!c) throw new StageError("browser", "mock 브라우저 모듈에 chromium 이 없습니다.", EXIT.ERROR);
    return c;
  }
  const dirs = [
    process.env.CAFE_SETUP_PLAYWRIGHT_DIR,
    HOME_DIR,
    SCRIPT_DIR,
    "C:\\myungli-publisher",
    "C:\\savejeong-publisher",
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

// Windows: 프로필을 쥐고 있는 chrome.exe 가 있으면 미리 PROFILE_BUSY 로 멈춘다.
function profileOwnerWin(profileDir) {
  if (process.platform !== "win32") return false;
  if (process.env.CAFE_SETUP_MOCK_BROWSER) return false;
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
  const headless = process.env.CAFE_SETUP_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "CAFE_SETUP_CHANNEL")) primary = process.env.CAFE_SETUP_CHANNEL || "";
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
  if (CHROMIUM_SANDBOX && opts.args.some((a) => /^--(no-sandbox|disable-setuid-sandbox)$/.test(a))) {
    throw new StageError("browser", "SANDBOX_FLAG: --no-sandbox 계열 플래그가 인자에 포함되어 있습니다.", EXIT.BROWSER);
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
    "브라우저를 실행하지 못했습니다. Google Chrome 설치(https://www.google.com/chrome/) 후 다시 실행해 주세요. (Edge 로도 자동 시도합니다) 원인: " + shortErr(lastErr),
    EXIT.BROWSER
  );
}

// ------------------------------------------------------------------ Playwright 헬퍼

function allFrames(page) {
  try {
    return page.frames();
  } catch (e) {
    return [page];
  }
}

async function isVisible(page, selector) {
  for (const frame of allFrames(page)) {
    try {
      const loc = frame.locator(selector).first();
      if ((await loc.count()) > 0 && (await loc.isVisible())) return true;
    } catch (e) {}
  }
  return false;
}

async function anyLocatorVisible(selector, page) {
  return isVisible(page, selector);
}

async function isInsideSelector(locator, sel) {
  try {
    const r = await locator.evaluate((el, s) => !!(el && el.closest && el.closest(s)), sel);
    return !!r;
  } catch (e) {
    return false;
  }
}

async function findFirstVisible(page, selectors, opts = {}) {
  const timeoutMs = opts.timeoutMs || 0;
  const pollMs = opts.pollMs || T(500);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // selector 우선순위를 먼저 보고(바깥 루프), 그다음 프레임을 본다(안쪽 루프).
    for (const sel of selectors) {
      for (const frame of allFrames(page)) {
        try {
          const loc = frame.locator(sel).first();
          if ((await loc.count()) > 0 && (await loc.isVisible())) {
            // 제목 영역 안의 contenteditable 을 본문으로 오인하지 않는다(범용 셀렉터 폴백 대비).
            if (opts.exclude && (await isInsideSelector(loc, opts.exclude))) continue;
            // 화면 밖(rect.x < -1000) 함정 요소는 고르지 않는다.
            if (opts.skipOffscreen) {
              let box = null;
              try {
                box = await loc.boundingBox();
              } catch (e) {}
              if (box && box.x < -1000) continue;
            }
            return { frame, locator: loc, selector: sel };
          }
        } catch (e) {}
      }
    }
    if (timeoutMs <= 0 || Date.now() >= deadline) return null;
    await sleep(pollMs);
  }
}

async function fillFirst(page, selectors, value, opts = {}) {
  for (const frame of allFrames(page)) {
    for (const sel of selectors) {
      try {
        const loc = frame.locator(sel).first();
        if ((await loc.count()) > 0 && (await loc.isVisible())) {
          if (opts.keepExisting) {
            // 수동 모드에서 사용자가 직접 입력 중인 값은 덮어쓰지 않는다(빈 칸만 채운다).
            let cur = "";
            try {
              cur = String(await loc.inputValue({ timeout: T(1000) }));
            } catch (e) {}
            if (cur.trim() !== "" && cur.trim() !== String(value).trim()) {
              return { frame, locator: loc, selector: sel, kept: true };
            }
          }
          await loc.click({ timeout: T(5000) }).catch(() => {});
          await loc.fill(value, { timeout: T(5000) });
          return { frame, locator: loc, selector: sel };
        }
      } catch (e) {}
    }
  }
  return null;
}

async function readTexts(locator) {
  const out = [];
  const n = await locator.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    try {
      const t = await locator.nth(i).innerText({ timeout: T(2000) });
      out.push(String(t || "").replace(/\s+/g, " ").trim());
    } catch (e) {
      out.push("");
    }
  }
  return out;
}

async function pageText(page) {
  let parts = [];
  for (const frame of allFrames(page)) {
    try {
      let t = "";
      try {
        t = await frame.evaluate(() => (document.body ? document.body.innerText : ""));
      } catch (e) {
        t = "";
      }
      if (!t) {
        try {
          t = await frame.locator("body").first().innerText({ timeout: T(2000) });
        } catch (e) {}
      }
      if (t) parts.push(String(t));
    } catch (e) {}
  }
  return parts.join("\n").slice(0, 50000);
}

async function pageHtml(page) {
  try {
    return await page.content();
  } catch (e) {
    return "";
  }
}

// 진단용: contenteditable / SmartEditor ONE 후보 요소(class·rect·text 샘플)와 activeElement.
// 실패가 또 나면 diag_*.json 의 editableInfo 만 보고 "어느 요소를 본문으로 잡았는지"를 한 번에 알 수 있다.
async function collectEditableInfo(page) {
  const out = [];
  for (const frame of allFrames(page)) {
    try {
      const info = await frame.evaluate(function collectEditableInFrame() {
        const nodes = Array.from(
          document.querySelectorAll(
            "[contenteditable='true'], iframe, .se-component.se-text, .se-text-paragraph, .se-placeholder"
          )
        ).slice(0, 40);
        const desc = (el) => {
          const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
          return {
            tag: el.tagName,
            cls: String(el.className || "").slice(0, 120),
            contenteditable: el.getAttribute ? el.getAttribute("contenteditable") : null,
            placeholder: el.getAttribute ? el.getAttribute("placeholder") : null,
            rect: [Math.round(r.x || 0), Math.round(r.y || 0), Math.round(r.width || 0), Math.round(r.height || 0)],
            text: String(el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60),
            visible: !!(r.width && r.height),
            offscreen: (r.x || 0) < -1000,
            active: document.activeElement === el,
          };
        };
        const list = nodes.map(desc);
        const a = document.activeElement;
        if (a) {
          const r = a.getBoundingClientRect ? a.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
          const rec = {
            tag: a.tagName,
            cls: String(a.className || "").slice(0, 120),
            contenteditable: a.getAttribute ? a.getAttribute("contenteditable") : null,
            rect: [Math.round(r.x || 0), Math.round(r.y || 0), Math.round(r.width || 0), Math.round(r.height || 0)],
            text: String(a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60),
            visible: !!(r.width && r.height),
            offscreen: (r.x || 0) < -1000,
            activeElement: true,
            inEditor: !!(a.closest && a.closest(".se-component.se-text, .se-text-paragraph")),
            inIframe: String(a.tagName || "").toUpperCase() === "IFRAME",
          };
          if (rec.inIframe) {
            try {
              const d = a.contentDocument;
              rec.iframeBodyEditable = !!(d && d.body && d.body.getAttribute && d.body.getAttribute("contenteditable") === "true");
            } catch (e) {
              rec.iframeErr = String((e && e.message) || e);
            }
          }
          list.push(rec);
        }
        return list;
      });
      if (Array.isArray(info)) {
        const fu = safeFrameUrl(frame).slice(0, 100);
        for (const it of info) out.push(Object.assign({ frame: fu }, it));
      }
    } catch (e) {}
  }
  return out;
}

async function dumpDiagnostics(page, label, extra = {}) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
  const stamp = timestampSlug();
  const shotPath = path.join(LOG_DIR, `err_${label}_${stamp}.png`);
  const diagPath = path.join(LOG_DIR, `diag_${label}_${stamp}.json`);
  let shotOk = false;
  try {
    await page.screenshot({ path: shotPath, fullPage: true, timeout: T(15000) });
    shotOk = true;
  } catch (e) {}
  const diag = {
    at: nowIso(),
    label,
    url: safeUrl(page),
    title: await safeTitle(page),
    extra,
    shot: shotOk ? shotPath : null,
  };
  try {
    diag.frames = allFrames(page).map((f) => safeFrameUrl(f));
    const buttons = [];
    const inputs = [];
    for (const frame of allFrames(page)) {
      try {
        const btns = await frame.locator("button, a[role='button'], input[type='submit']").all();
        for (const b of btns.slice(0, 80)) {
          const t = String((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim().slice(0, 60);
          if (t) buttons.push(t);
        }
      } catch (e) {}
      try {
        const ins = await frame.locator("input, textarea").all();
        for (const inp of ins.slice(0, 80)) {
          const rec = {};
          for (const a of ["id", "name", "type", "placeholder", "aria-label"]) {
            try {
              rec[a] = await inp.getAttribute(a);
            } catch (e) {}
          }
          inputs.push(rec);
        }
      } catch (e) {}
    }
    diag.buttons = [...new Set(buttons)].slice(0, 60);
    diag.inputs = inputs.slice(0, 60);
    let text = "";
    try {
      text = await pageText(page);
    } catch (e) {}
    diag.textSample = String(text).slice(0, 4000);
    try {
      diag.editableInfo = await collectEditableInfo(page);
    } catch (e) {
      diag.editableInfoError = shortErr(e);
    }
  } catch (e) {
    diag.collectError = shortErr(e);
  }
  try {
    fs.writeFileSync(diagPath, JSON.stringify(diag, null, 2), "utf8");
  } catch (e) {}
  warn(`진단 저장: ${shotOk ? shotPath : "(스크린샷 실패)"} / ${diagPath}`);
  return { shotPath, diagPath, diag };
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

// ------------------------------------------------------------------ 로그인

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

async function ensureLogin(context, page, cafe) {
  if (await hasNaverLogin(context)) {
    info("네이버 로그인 세션 확인 (NID_AUT/NID_SES 있음)");
    return true;
  }
  warn("네이버 로그인 세션이 없습니다. 열린 Chrome 창에서 직접 로그인해 주세요.");
  console.log("\n======================================================================");
  console.log(" 네이버 로그인이 필요합니다. 열린 Chrome 창에서 직접 로그인해 주세요.");
  console.log(" (아이디·비밀번호는 스크립트가 입력하지 않습니다. 최대 " + Math.round(LOGIN_WAIT_MS / 1000 / SCALE) + "초 대기)");
  console.log("======================================================================\n");
  try {
    await page.goto(URLS.login, { waitUntil: "domcontentloaded", timeout: T(45000) });
  } catch (e) {}
  const deadline = Date.now() + LOGIN_WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(T(2000));
    if (await hasNaverLogin(context)) {
      ok("네이버 로그인 확인됨. 계속 진행합니다.");
      return true;
    }
  }
  throw new StageError("login", "LOGIN_REQUIRED: 네이버 로그인 세션이 없습니다. 해당 프로필(" + cafe.profile + ")에서 로그인 후 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
}

// ------------------------------------------------------------------ 카페 존재 확인

export async function probeCafeOnPage(page, slug) {
  const url = `${URLS.base}/${slug}`;
  let resp = null;
  let gotoError = null;
  try {
    resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(45000) });
  } catch (e) {
    gotoError = shortErr(e);
  }
  await sleep(T(2000));
  const status = resp && typeof resp.status === "function" ? resp.status() : 0;
  const finalUrl = safeUrl(page);
  if (/nidlogin|nid\.naver\.com/.test(finalUrl)) {
    return { exists: null, loginRequired: true, status, finalUrl };
  }
  if (status === 404 || status === 410) {
    return { exists: false, status, finalUrl, reason: "http-" + status };
  }
  const html = await pageHtml(page);
  const text = await pageText(page);
  if (isNotFoundText(text) || isNotFoundText(html)) {
    return { exists: false, status, finalUrl, reason: "not-found-text" };
  }
  const cafeId = extractCafeIdFromText(finalUrl) || extractCafeIdFromText(html);
  if (cafeId) return { exists: true, status, finalUrl, cafeId };
  if (gotoError) return { exists: false, status, finalUrl, reason: "goto-error:" + gotoError };
  // 최종 URL 이 요청한 슬러그이고 2xx 이면 존재로 본다(단, 본문이 비어 있으면 불확실 표시).
  const looksOurCafe = new RegExp("cafe\\.naver\\.com/(ca-fe/)?(f-e/cafes/\\d+|" + slug + ")([/?#]|$)", "i").test(finalUrl);
  if (status >= 200 && status < 400 && looksOurCafe && text.trim().length > 0) {
    return { exists: true, status, finalUrl, cafeId: null, uncertain: true };
  }
  return { exists: false, status, finalUrl, reason: "no-cafe-signal", uncertain: true };
}

// 브라우저 창/포커스를 건드리지 않고 카페 존재를 가볍게 확인(개설 대기 중 보조 신호 — 실패해도 무시)
async function probeCafeViaHttp(slug) {
  if (process.env.CAFE_SETUP_MOCK_BROWSER) return { exists: false, skipped: true };
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), T(6000));
    let resp;
    try {
      resp = await fetch(`${URLS.base}/${slug}`, {
        method: "GET",
        redirect: "follow",
        signal: ctl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131 Safari/537.36", "Accept-Language": "ko-KR,ko;q=0.9" },
      });
    } finally {
      clearTimeout(timer);
    }
    const status = resp.status;
    if (status === 404 || status === 410) return { exists: false, status };
    let text = "";
    let textEuc = "";
    try {
      const ab = await resp.arrayBuffer();
      const bytes = new Uint8Array(ab);
      text = decodeCafeHtml(bytes, resp.headers.get("content-type"));
      textEuc = decodeCafeHtml(bytes, "text/html; charset=euc-kr");
    } catch (e) {}
    // 인코딩 선언이 틀려도 놓치지 않게 두 디코딩 결과 모두에서 not-found 문구를 본다.
    if (isNotFoundText(text) || isNotFoundText(textEuc)) return { exists: false, status, reason: "not-found-text" };
    if (status >= 200 && status < 400) {
      // 2026-12-23 ChatGPT·Claude 지적 반영: '200 + 글자수'만으로는 오류·리다이렉트 페이지를 성공으로 오인할 수 있다.
      // 존재하는 카페 페이지에만 있는 cafeId(/f-e/cafes/{id}·clubid) 를 필수 신호로 요구한다.
      const cafeId = extractCafeIdFromText(text) || extractCafeIdFromText(textEuc);
      if (!cafeId) return { exists: false, status, reason: "no-cafe-id", len: text.length };
      return { exists: true, status, cafeId };
    }
    return { exists: false, status };
  } catch (e) {
    return { exists: false, error: shortErr(e) };
  }
}

// ------------------------------------------------------------------ 개설 보조

// 2026-12-23 실제 배포 JS(SectionCreateCafe.e1846a7b.js)의 렌더 구조 기준 (커밋 전 것과 동일 확인됨):
//   .CafeCreationContainer > .layer[role=dialog] > .CafeCreateForm
//   input#cafe-create-N-name (placeholder "카페 이름을 입력해 주세요.")
//   input#cafe-create-N-url  (placeholder "카페 주소")
//   p#cafe-create-N-name-message / p#cafe-create-N-url-message (.CafeCreateHelperText)
//   div.realname > button.realname_button (실명 확인 안내)
//   button[role=combobox][aria-label="대분류"] / [aria-label="소분류"]
//   button[role=combobox][aria-labelledby="cafe-create-N-open-type-label"]
//   li[role=option].option > .option_text (+ .option_description)
//   button.button.create ("만들기")
const CREATE_SELECTORS = {
  container: ".CafeCreationContainer",
  form: ".CafeCreateForm",
  name: ['input[id$="-name"]', 'input[placeholder*="카페 이름"]', 'input[aria-label*="카페 이름"]'],
  url: ['input[id$="-url"]', 'input[placeholder="카페 주소"]', 'input[placeholder*="카페 주소"]'],
  nameMsg: ['[id$="-name-message"]'],
  urlMsg: ['[id$="-url-message"]'],
  realname: [".realname", ".realname_button"],
  themeParent: 'button[aria-label="대분류"]',
  themeChild: 'button[aria-label="소분류"]',
  openType: 'button[aria-labelledby$="open-type-label"]',
  options: 'li[role="option"]',
};

async function isCreateFormVisible(page) {
  for (const sel of [CREATE_SELECTORS.form, ...CREATE_SELECTORS.name]) {
    if (await isVisible(page, sel)) return true;
  }
  return false;
}

async function isRealnameVisible(page) {
  for (const sel of CREATE_SELECTORS.realname) {
    if (await isVisible(page, sel)) return true;
  }
  return false;
}

// SPA 라우트가 매칭되지 않아 #app 이 빈 껍데기("<!---->")인지 확인. (mock 브라우저는 null 반환 → 검사 생략)
// /ca-fe/create 에서 실제로 확인된 상태: #app.__vue__.$router.currentRoute.name === null, matched === [], innerHTML === "<!---->"
async function probeCreatePageState(page) {
  try {
    const r = await page.evaluate(() => {
      const app = document.getElementById("app");
      const txt = app ? String(app.textContent || "").replace(/\s+/g, "") : "";
      let hasVue = false;
      let routeName = null;
      let routeFull = null;
      try {
        const v = app && app.__vue__;
        if (v && v.$router && v.$router.currentRoute) {
          hasVue = true;
          routeName = v.$router.currentRoute.name || null;
          routeFull = v.$router.currentRoute.fullPath || null;
        }
      } catch (e) {}
      return {
        hasApp: !!app,
        appEmpty: !!app && txt.length === 0,
        appTextLen: txt.length,
        hasVue,
        routeName,
        routeFull,
        href: String(location.href),
      };
    });
    return r && typeof r === "object" ? r : null;
  } catch (e) {
    return null;
  }
}

async function optionTriggerState(page, triggerSelector) {
  let loc = null;
  for (const frame of allFrames(page)) {
    try {
      const l = frame.locator(triggerSelector).first();
      if ((await l.count().catch(() => 0)) > 0) {
        loc = l;
        break;
      }
    } catch (e) {}
  }
  if (!loc) return { exists: false, disabled: true, text: "", loc: null };
  let disabled = false;
  try {
    const d = await loc.getAttribute("disabled", { timeout: T(1000) });
    disabled = d !== null;
  } catch (e) {}
  if (!disabled) {
    try {
      if (typeof loc.isEnabled === "function" && !(await loc.isEnabled())) disabled = true;
    } catch (e) {}
  }
  let text = "";
  try {
    text = String(await loc.innerText({ timeout: T(1500) })).replace(/\s+/g, " ").trim();
  } catch (e) {}
  return { exists: true, disabled, text, loc };
}

// 콤보박스 하나를 고른다.
//  - opts.waitMs: 트리거가 나타나고 활성화(disabled 해제)될 때까지 기다리는 최대 시간
//    (소분류는 대분류 선택 후 /v1/directories/{id}/sub-directories API 로딩이 끝나야 활성화된다)
//  - 이미 원하는 값이 선택돼 있으면 클릭 없이 already 로 돌려준다.
//  - 옵션은 li[role=option] 중 '보이는 것'만 본다(다른 콤보박스의 listbox 가 v-show 로 숨은 채 DOM 에 함께 있다).
//  - 고른 뒤에는 트리거 텍스트가 바뀌는지 확인한다.
async function selectComboboxOption(page, triggerSelector, wantedLabel, keywords, opts = {}) {
  const waitMs = opts.waitMs || 0;
  const pollMs = opts.pollMs || T(500);
  const deadline = Date.now() + waitMs;
  let cur = "";
  let trigger = null;
  for (;;) {
    const st = await optionTriggerState(page, triggerSelector);
    if (st.text) cur = st.text;
    if (st.exists && !st.disabled) {
      trigger = st.loc;
      if (wantedLabel && normText(cur) === normText(wantedLabel)) return { ok: true, already: true, text: cur };
      if (keywords && keywords.length) {
        const cn = normText(cur);
        if (keywords.some((k) => normText(k) && cn.includes(normText(k)))) return { ok: true, already: true, text: cur };
      }
      break;
    }
    if (Date.now() >= deadline) return { ok: false, reason: st.exists ? "disabled" : "no-trigger", text: cur };
    await sleep(pollMs);
  }

  let alreadyOpen = false;
  try {
    alreadyOpen = String(await trigger.getAttribute("aria-expanded", { timeout: T(1000) })) === "true";
  } catch (e) {}
  if (!alreadyOpen) {
    try {
      await trigger.click({ timeout: T(5000) });
      await sleep(T(400));
    } catch (e) {
      return { ok: false, reason: "click-trigger:" + shortErr(e) };
    }
  }

  let optionRoot = null;
  for (const frame of allFrames(page)) {
    try {
      const loc = frame.locator(CREATE_SELECTORS.options);
      if ((await loc.count().catch(() => 0)) > 0) {
        optionRoot = loc;
        break;
      }
    } catch (e) {}
  }
  if (!optionRoot) {
    try {
      await page.keyboard.press("Escape");
    } catch (e) {}
    return { ok: false, reason: "no-options" };
  }

  const collect = async () => {
    const list = [];
    const n = await optionRoot.count().catch(() => 0);
    for (let i = 0; i < n && list.length < 120; i++) {
      const li = optionRoot.nth(i);
      let vis = true;
      try {
        vis = await li.isVisible();
      } catch (e) {
        vis = false;
      }
      if (!vis) continue;
      let text = "";
      try {
        text = String(await li.innerText({ timeout: T(1500) })).replace(/\s+/g, " ").trim();
      } catch (e) {}
      let label = "";
      try {
        const lab = li.locator(".option_text").first();
        if ((await lab.count().catch(() => 0)) > 0) {
          label = String(await lab.innerText({ timeout: T(1000) })).replace(/\s+/g, " ").trim();
        }
      } catch (e) {}
      list.push({ li, text, label: label || text });
    }
    return list;
  };

  let items = await collect();
  const findIdx = () => {
    if (wantedLabel) {
      const wq = normText(wantedLabel);
      const idx = items.findIndex((it) => normText(it.label) === wq || normText(it.text) === wq);
      if (idx >= 0) return idx;
    }
    if (keywords && keywords.length) {
      for (const k of keywords) {
        const kn = normText(k);
        if (!kn) continue;
        const idx = items.findIndex((it) => normText(it.label).includes(kn) || normText(it.text).includes(kn));
        if (idx >= 0) return idx;
      }
    }
    if (wantedLabel) {
      const w = normText(wantedLabel);
      return items.findIndex((it) => normText(it.label).includes(w) || normText(it.text).includes(w));
    }
    return -1;
  };

  let idx = findIdx();
  if (idx < 0) {
    // 옵션 텍스트를 아직 못 읽었으면 잠시 대기 후 재시도
    await sleep(T(500));
    items = await collect();
    idx = findIdx();
  }
  if (idx < 0) {
    try {
      await page.keyboard.press("Escape");
    } catch (e) {}
    return { ok: false, reason: "option-not-found", options: items.map((x) => x.text).slice(0, 30) };
  }
  const chosen = items[idx];
  try {
    await chosen.li.click({ timeout: T(5000) });
    await sleep(T(300));
  } catch (e) {
    return { ok: false, reason: "click-option:" + shortErr(e), options: items.map((x) => x.text).slice(0, 30) };
  }

  // 선택 반영 확인: 트리거 텍스트가 고른 라벨/키워드로 바뀌는지 잠시 기다린다.
  let afterText = "";
  const verifyUntil = Date.now() + T(2500);
  while (Date.now() < verifyUntil) {
    const st2 = await optionTriggerState(page, triggerSelector);
    afterText = st2.text || "";
    const an = normText(afterText);
    if (
      afterText &&
      (an === normText(chosen.label) || an === normText(chosen.text) || (keywords || []).some((k) => normText(k) && an.includes(normText(k))))
    ) {
      return { ok: true, text: chosen.text, label: chosen.label, selectedText: afterText };
    }
    await sleep(T(250));
  }
  return { ok: true, text: chosen.text, label: chosen.label, selectedText: afterText, verified: false };
}

// 트리거가 활성화되고 옵션이 실제로 붙을 때까지 몇 번 다시 시도한다(소분류 목록 비동기 로딩 대비).
async function selectComboboxWhenReady(page, triggerSelector, wantedLabel, keywords, waitMs) {
  const deadline = Date.now() + waitMs;
  let last = { ok: false, reason: "timeout" };
  while (Date.now() < deadline) {
    last = await selectComboboxOption(page, triggerSelector, wantedLabel, keywords, { waitMs: Math.max(0, deadline - Date.now()) });
    if (last.ok) return last;
    if (!/option-not-found|disabled|no-trigger|click-trigger|no-options/.test(String(last.reason || ""))) return last;
    await sleep(T(400));
  }
  return last;
}

async function waitForMessage(page, selectors, okRe, badRe, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    for (const frame of allFrames(page)) {
      for (const sel of selectors) {
        try {
          const loc = frame.locator(sel).first();
          if ((await loc.count()) > 0) {
            last = String(await loc.innerText({ timeout: T(1000) })).replace(/\s+/g, " ").trim();
            if (okRe && okRe.test(last)) return { status: "ok", text: last };
            if (badRe && badRe.test(last)) return { status: "bad", text: last };
          }
        } catch (e) {}
      }
    }
    await sleep(T(400));
  }
  return { status: "timeout", text: last };
}

export async function prefillCreateForm(page, data, opts = {}) {
  // 카페 주소가 영문 소문자·숫자가 아니면(밑줄·대문자·하이픈 등) 네이버가 "카페 주소는 영문 소문자와 숫자만 사용 가능합니다."로 거절한다.
  // 폼을 건드리기 전에 막는다.
  if (!isValidCafeSlug(data.slug)) {
    throw new StageError(
      "create",
      `카페 주소(slug) 형식 오류: ${data.slug} — 영문 소문자·숫자만, 20바이트 이하여야 합니다 (/^[a-z0-9]{2,30}$/).`,
      EXIT.ERROR
    );
  }
  const result = { name: false, url: false, themeParent: null, themeChild: null, openType: null, messages: {} };

  const nameEl = await fillFirst(page, CREATE_SELECTORS.name, data.name, { keepExisting: !!opts.keepExisting });
  result.name = !!nameEl;
  await sleep(T(300));
  const urlEl = await fillFirst(page, CREATE_SELECTORS.url, data.slug, { keepExisting: !!opts.keepExisting });
  result.url = !!urlEl;
  await sleep(T(300));

  const BAD_RE = /이미\s*사용\s*중|사용할\s*수\s*없는|금칙어|글자수가\s*초과|최대\s*\d+자|영문\s*소문자|필수\s*입력/;
  if (result.name) {
    // 성공 문구("사용 가능한 이름입니다.")는 그 입력칸에 포커스가 있을 때만 렌더된다(실제 JS 확인).
    // 오류 문구는 항상 렌더된다 → 성공 문구 대기는 짧게, 오류만 확실히 본다.
    const nm = await waitForMessage(
      page,
      CREATE_SELECTORS.nameMsg,
      /사용\s*가능한\s*이름|사용할\s*수\s*있습니다/,
      BAD_RE,
      T(2500)
    );
    result.messages.name = nm;
  }
  if (result.url) {
    const um = await waitForMessage(
      page,
      CREATE_SELECTORS.urlMsg,
      /사용\s*가능한\s*주소|사용할\s*수\s*있습니다/,
      BAD_RE,
      T(4000)
    );
    result.messages.url = um;
  }

  // 카페 주제: 대분류 → 소분류 (실패해도 계속)
  //  - 대분류를 고르면 소분류 목록을 API(/v1/directories/{id}/sub-directories)로 불러온다.
  //    로딩이 끝날 때까지 소분류 콤보박스는 disabled + 옵션 0개 → 활성화·옵션이 붙을 때까지 기다렸다 고른다.
  //  - 실제 테마 이름: 경제/금융 → 재테크(myungli) / 경제/금융 → 보험(savejeong).
  try {
    const p = await selectComboboxOption(page, CREATE_SELECTORS.themeParent, null, data.theme.parentKeywords, { waitMs: T(6000) });
    result.themeParent = p;
    if (p.ok) {
      const c = await selectComboboxWhenReady(
        page,
        CREATE_SELECTORS.themeChild,
        data.theme.childKeywords && data.theme.childKeywords.length === 1 ? data.theme.childKeywords[0] : null,
        data.theme.childKeywords,
        T(15000)
      );
      result.themeChild = c;
    }
  } catch (e) {
    result.themeParent = { ok: false, reason: shortErr(e) };
  }

  // 카페 타입: 기본값 일반 카페(NORMAL) 유지 (명시 선택은 하지 않는다)

  // 카페 공개 설정: 자동승인 — '공개(바로 가입)' (IMMEDIATELY_JOIN).
  // 실제 옵션 li 텍스트는 listLabel '공개 카페(바로 가입)' + 설명 '누구나 바로 가입할 수 있습니다.'이다.
  //  - 기본값이 IMMEDIATELY_JOIN 이라 이미 '공개(바로 가입)'로 표시돼 있으면 클릭하지 않고 already 로 끝난다.
  //  - '공개(가입 승인)' 등 다른 값이 선택돼 있으면 '바로 가입' 키워드로 바꾼다(키워드 순서 중요: '가입' 같은 넓은 키워드 금지).
  try {
    const o = await selectComboboxOption(page, CREATE_SELECTORS.openType, data.openTypeLabel, [
      "바로 가입",
      "공개 카페(바로 가입)",
      data.openTypeLabel,
    ], { waitMs: T(4000) });
    result.openType = o;
  } catch (e) {
    result.openType = { ok: false, reason: shortErr(e) };
  }
  return result;
}

function describePrefill(pf) {
  const st = (r) => (r && r.ok ? (r.already ? "OK(이미 선택됨)" : "OK") : "미입력" + (r && r.reason ? "(" + r.reason + ")" : ""));
  return (
    `이름=${pf.name ? "OK" : "미입력"} 주소=${pf.url ? "OK" : "미입력"} ` +
    `대분류=${st(pf.themeParent)} 소분류=${st(pf.themeChild)} 공개설정=${st(pf.openType)}` +
    (pf.openType && (pf.openType.selectedText || pf.openType.text) ? ` [${pf.openType.selectedText || pf.openType.text}]` : "")
  );
}

function banner(lines) {
  const bar = "=".repeat(70);
  console.log("\n" + bar);
  for (const l of lines) console.log(" " + l);
  console.log(bar + "\n");
}

async function waitForCreateComplete(page, data, opts = {}) {
  // 개설 완료 대기: 탭 URL이 카페 주소로 바뀌거나(사이트 코드상 window.location.replace("https://cafe.naver.com/"+url)),
  // 공개 주소가 실제로 열리는지로 판단한다.
  const deadline = Date.now() + CREATE_WAIT_MS;
  let created = false;
  let lastProbe = null;
  let lastHttpProbe = 0;
  let httpCreated = null;
  let backToCreateAttempts = 0;
  let lastFormFill = 0;
  while (Date.now() < deadline) {
    await sleep(T(1500));
    if (Date.now() - lastHttpProbe > T(8000)) {
      lastHttpProbe = Date.now();
      const hp = await probeCafeViaHttp(data.slug);
      if (hp && hp.exists) {
        httpCreated = hp;
        created = true;
        break;
      }
    }
    const u = safeUrl(page);
    if (!isCreateRouteUrl(u) && /cafe\.naver\.com/.test(u)) {
      lastProbe = await probeCafeOnPage(page, data.slug);
      if (lastProbe && lastProbe.exists) {
        created = true;
        break;
      }
      // 개설 화면으로 복귀(최대 2회). 폼이 보이면 다시 채워준다.
      if (backToCreateAttempts < 2) {
        // 재이동 직전 한 번 더 개설 여부 확인(이미 개설됐는데 UI 만 어긋난 경우를 대비)
        const hp2 = await probeCafeViaHttp(data.slug);
        if (hp2 && hp2.exists) {
          httpCreated = hp2;
          created = true;
          break;
        }
        backToCreateAttempts++;
        try {
          await page.goto(URLS.create, { waitUntil: "domcontentloaded", timeout: T(30000) });
          await sleep(T(1200));
          if (opts.onPrefill && (await isCreateFormVisible(page))) {
            await opts.onPrefill("return");
            lastFormFill = Date.now();
          }
        } catch (e) {}
      }
    } else if (isCreateRouteUrl(u) && opts.manualMode) {
      // 수동 안내 모드: 사용자가 주소를 직접 열었거나 입력 중이면 한 번만 자동으로 채워준다.
      if (opts.onPrefill && Date.now() - lastFormFill > T(15000) && (await isCreateFormVisible(page))) {
        await opts.onPrefill("manual");
        lastFormFill = Date.now();
      }
    }
  }
  if (!created) {
    // 마지막으로 한 번 더 확인
    lastProbe = await probeCafeOnPage(page, data.slug).catch(() => null);
    if (lastProbe && lastProbe.exists) created = true;
  }
  return { created, lastProbe, httpCreated };
}

async function runCreateFlow(context, page, cafe, data, state) {
  info(`[개설 보조] ${cafe.label} → ${URLS.create}`);
  await ensureLogin(context, page, cafe);

  const waitSec = Math.round(CREATE_WAIT_MS / 1000 / SCALE);
  let formReady = false;
  let realnameSeen = false;
  let realnameNotified = false;
  let openedUrl = "";
  const tried = [];
  const blankRoutes = [];

  // 후보 주소를 차례로 시도한다. 1순위: https://cafe.naver.com/ca-fe/home/create (2026-12-23 실제 라우트)
  for (let ci = 0; ci < CREATE_URL_CANDIDATES.length && !formReady; ci++) {
    const target = CREATE_URL_CANDIDATES[ci];
    openedUrl = target;
    tried.push(target);
    info(`[개설 보조] 카페 만들기 화면 열기 (${ci + 1}/${CREATE_URL_CANDIDATES.length}): ${target}`);
    try {
      await page.goto(target, { waitUntil: "domcontentloaded", timeout: T(60000) });
    } catch (e) {
      warn("[개설 보조] 화면 열기 실패: " + shortErr(e));
      continue;
    }
    await sleep(T(2500));

    if (/nidlogin|nid\.naver\.com/.test(safeUrl(page))) {
      await ensureLogin(context, page, cafe);
      await page.goto(target, { waitUntil: "domcontentloaded", timeout: T(60000) }).catch(() => {});
      await sleep(T(2500));
    }

    const startedAt = Date.now();
    const deadline = startedAt + T(30000);
    let blankStreak = 0;
    while (Date.now() < deadline) {
      if (await isCreateFormVisible(page)) {
        formReady = true;
        break;
      }
      if (!realnameSeen && (await isRealnameVisible(page))) {
        realnameSeen = true;
        if (!realnameNotified) {
          realnameNotified = true;
          banner([
            "실명 확인이 필요합니다 (네이버 카페 개설 조건).",
            "열린 Chrome 창에서 [실명 확인하기] 버튼을 눌러 본인인증을 직접 완료해 주세요.",
            "완료 후 이 화면으로 돌아오면 자동으로 입력을 이어갑니다. (최대 " + waitSec + "초 대기)",
          ]);
        }
      }
      // SPA 라우트 미매칭(빈 화면)은 30초를 버리지 않고 일찍 다음 후보 주소로 넘어간다.
      // Vue 라우터가 매칭된 라우트가 없다고 말해 줄 때(routeName === null)만 확실한 빈 화면으로 본다.
      if (!realnameSeen && Date.now() - startedAt > T(5000)) {
        const ps = await probeCreatePageState(page);
        const definitelyBlank = !!ps && ps.appEmpty && (ps.hasVue ? ps.routeName === null : Date.now() - startedAt > T(12000));
        if (definitelyBlank) {
          blankStreak++;
          if (blankStreak >= 2) {
            warn(`[개설 보조] ${target} → 빈 화면(SPA 라우트 미매칭)입니다. 다음 후보 주소로 넘어갑니다.`);
            blankRoutes.push(target);
            break;
          }
        } else {
          blankStreak = 0;
        }
      }
      await sleep(T(800));
    }
  }

  let prefill = null;
  let manualMode = false;

  if (formReady) {
    await sleep(T(500));
    prefill = await prefillCreateForm(page, data);
    info("[개설 보조] 자동 입력: " + describePrefill(prefill));

    const badName = prefill.messages.name && prefill.messages.name.status === "bad";
    const badUrl = prefill.messages.url && prefill.messages.url.status === "bad";
    if (badName || badUrl) {
      await dumpDiagnostics(page, `create_badvalue_${data.slug}`, { stage: "create-badvalue", prefill });
      throw new StageError(
        "create",
        "카페 이름/주소가 사용할 수 없는 값으로 나왔습니다: " + (badName ? "이름=" + prefill.messages.name.text + " " : "") + (badUrl ? "주소=" + prefill.messages.url.text : ""),
        EXIT.ERROR
      );
    }

    banner([
      `[${data.name}] 입력값을 채웠습니다. 아래를 확인한 뒤 직접 [만들기]를 눌러 주세요.`,
      ` - 카페 주소: cafe.naver.com/${data.slug}  (한 번 정하면 바꿀 수 없으니 꼭 확인!)`,
      " - 약관 동의·캡차·본인확인이 나오면 창에서 직접 처리해 주세요.",
      " - 개설이 완료되면 자동으로 감지해 초기 글 등록으로 넘어갑니다. (최대 " + waitSec + "초 대기)",
    ]);
  } else {
    // 방탄 폴백: 폼 자동 탐색이 실패해도 바로 exit 7 로 죽지 않고, 수동 개설 안내 후 계속 기다린다.
    manualMode = true;
    if (!isCreateRouteUrl(safeUrl(page))) {
      try {
        await page.goto(URLS.create, { waitUntil: "domcontentloaded", timeout: T(60000) });
        await sleep(T(2500));
      } catch (e) {}
    }
    banner([
      "카페 만들기 입력 폼을 자동으로 찾지 못했습니다. (" + (blankRoutes.length ? "빈 화면 주소: " + blankRoutes.join(", ") : "폼 미발견") + ")",
      "열린 Chrome 창에서 카페 이름·주소만 직접 입력해 [만들기]를 눌러 주세요.",
      ` 1) 주소창이 ${URLS.create} 인지 확인해 주세요. 아니라면 그 주소를 직접 열어 주세요.`,
      ` 2) 카페 이름: ${data.name}`,
      ` 3) 카페 주소: ${data.slug}  (cafe.naver.com/${data.slug} — 한 번 정하면 바꿀 수 없으니 꼭 확인!)`,
      ` 4) 카페 주제: ${(data.theme && data.theme.parentKeywords && data.theme.parentKeywords[0]) || "-"} → ${(data.theme && data.theme.childKeywords && data.theme.childKeywords[0]) || "-"} / 공개 설정: ${data.openTypeLabel}`,
      " 5) 실명확인·약관·캡차가 나오면 창에서 직접 처리하고 [만들기]를 눌러 주세요.",
      " 6) 입력 화면이 보이면 이름·주소 등은 스크립트가 다시 자동으로 채워 드립니다.",
      "개설이 완료되면 자동으로 감지해 초기 글 5편 등록으로 넘어갑니다. (최대 " + waitSec + "초 대기)",
    ]);
  }

  const onPrefill = async (why) => {
    try {
      // manualMode 에서는 사용자가 직접 입력 중일 수 있으니 빈 칸만 채운다.
      const p2 = await prefillCreateForm(page, data, { keepExisting: why === "manual" });
      if (!prefill) prefill = p2;
      info(`[개설 보조] 입력값 다시 채움(${why}): ` + describePrefill(p2));
    } catch (e) {}
  };

  const res = await waitForCreateComplete(page, data, { manualMode, onPrefill });

  if (!res.created) {
    const label = manualMode ? `create_manual_timeout_${data.slug}` : `create_timeout_${data.slug}`;
    await dumpDiagnostics(page, label, {
      stage: manualMode ? "create-manual-timeout" : "create-timeout",
      triedUrls: tried,
      blankRoutes,
      manualMode,
      openedUrl,
      prefill,
      lastProbe: res.lastProbe,
    });
    throw new StageError(
      "create",
      (manualMode
        ? "카페 만들기 화면을 자동으로 열지 못해 수동 개설 안내 후 " + waitSec + "초 기다렸지만 개설이 확인되지 않았습니다. 열린 창에서 안내대로 개설을 마친 뒤 다시 실행해 주세요."
        : "카페 개설이 확인되지 않았습니다(시간 초과). 열린 창에서 개설을 마쳤는지 확인한 뒤 다시 실행해 주세요.") +
        " (이미 개설됐다면 재실행 시 자동으로 글 등록 단계로 넘어갑니다.)",
      EXIT.CREATE_UNCONFIRMED
    );
  }

  let lastProbe = res.lastProbe;
  const httpCreated = res.httpCreated;
  if (!lastProbe || !lastProbe.exists) {
    lastProbe = { exists: true, cafeId: httpCreated && httpCreated.cafeId ? httpCreated.cafeId : null, via: httpCreated ? "http" : "tab" };
  }

  const cs = ensureCafeState(state, data);
  cs.created = true;
  cs.createdVerifiedAt = nowIso();
  if (lastProbe && lastProbe.cafeId) cs.cafeId = lastProbe.cafeId;
  saveState(state);
  ok(`카페 개설 확인: ${data.cafeUrl} (cafeId=${cs.cafeId || "?"})`);
  return lastProbe;
}

// ------------------------------------------------------------------ 메뉴(게시판) 찾기

async function collectMenus(page) {
  const seen = new Map();
  for (const frame of allFrames(page)) {
    try {
      const links = await frame.locator('a[href*="/menus/"], a[href*="menuid="]').all();
      for (const a of links) {
        let href = "";
        try {
          href = (await a.getAttribute("href")) || "";
        } catch (e) {}
        let text = "";
        try {
          text = String(await a.innerText({ timeout: T(1500) })).replace(/\s+/g, " ").trim();
        } catch (e) {}
        const m = String(href).match(/\/menus\/(\d+)/) || String(href).match(/menuid=(\d+)/i);
        if (m && text && !seen.has(m[1])) seen.set(m[1], { menuId: m[1], text, href });
      }
    } catch (e) {}
  }
  if (!seen.size) {
    const html = await pageHtml(page);
    for (const m of extractMenusFromHtml(html)) {
      if (!seen.has(m.menuId)) seen.set(m.menuId, m);
    }
  }
  return [...seen.values()];
}

async function gatherMenusWithRetry(page, cafeId, slug, tries = 4) {
  let menus = [];
  for (let i = 0; i < tries; i++) {
    menus = await collectMenus(page);
    if (menus.length) return menus;
    if (cafeId) {
      try {
        await page.goto(`${URLS.base}/f-e/cafes/${cafeId}`, { waitUntil: "domcontentloaded", timeout: T(45000) });
        await sleep(T(2500));
      } catch (e) {}
    } else {
      try {
        await page.goto(`${URLS.base}/${slug}`, { waitUntil: "domcontentloaded", timeout: T(45000) });
        await sleep(T(2000));
      } catch (e) {}
    }
  }
  return menus;
}

// ------------------------------------------------------------------ 글쓰기 (에디터)
//
// 2026-12-23 두 번째 실제 PC 진단(diag_editor_savejeongins_notice_20261223-154840.json) 기준 — 네이버 카페 SmartEditor ONE 실측:
//   · 카페 SmartEditor ONE에는 `.se-main-container` 가 **없다** (블로그 SE ONE 과 다르다).
//   · 제목: textarea[placeholder="제목을 입력해주세요"] (본문 문단과 별개 입력칸)
//   · 본문 문단: `.se-component.se-text .se-text-paragraph` (접두사 없이).
//     비어 있으면 그 안에 `.se-placeholder`("내용을 입력해주세요") + '본문 컴포넌트 빈 줄'(a11y).
//   · 입력: 문단을 마우스로 클릭하면 화면 밖/투명한 1px about:blank <iframe> 의 <body contenteditable="true"> 로
//     포커스(activeElement)가 옮겨가고, 그 상태에서 keyboard.insertText / Control+V 가 본문에 들어간다.
//   · 함정: 화면 밖 `div[contenteditable="true"]` (rect x = -9999) 가 따로 떠 있다 → 절대 클릭·읽기·포커스 판정 대상으로 삼지 않는다.
//   · 읽기: `.se-component.se-text .se-text-paragraph` 들의 텍스트만 \n 으로 합친다(placeholder·a11y 문구 제거).
//     document.body.innerText(페이지 전체 — GNB·툴바·안내문 450자)로 폴백하지 않는다(이전 450/1,339 오독의 원인).
const SE_ONE_COMPONENT_SEL = ".se-component.se-text";
const SE_ONE_BODY_PARAS_SEL = ".se-component.se-text .se-text-paragraph";
const SE_ONE_BODY_PARAS_LOOSE_SEL = ".se-text-paragraph";
const SE_ONE_PLACEHOLDER_SEL = ".se-placeholder";
const SE_ONE_PLACEHOLDER_TEXT = "내용을 입력해주세요";
const SE_ONE_BLIND_TEXTS = [SE_ONE_PLACEHOLDER_TEXT, "본문 컴포넌트 빈 줄"];
// 2026-12-23 16:23 실제 진단(diag_editor_savejeongins_notice_20261223-162312.json — hasBody:false, bodySelector:null) 원인:
//   SmartEditor ONE 은 **모든 컴포넌트 래퍼**에 data-a11y-title 를 붙인다(제목="제목", 본문="본문", 구분선="구분선" …).
//   값 없는 `[data-a11y-title]` 로 제목을 제외하니 본문 문단(.se-text-paragraph)·placeholder 의 조상 `[data-a11y-title="본문"]` 까지
//   전부 "제목 영역"으로 걸러져 findSeOneBody 가 null → findEditor 40초 타임아웃(hasBody:false, bodySelector:null)이 났다.
//   → 제목만 제외하도록 값이 '제목' 인 것만 매칭한다(같은 문자열이 readSeOneBody·editorFocusState 의 TITLE 에도 있다).
const SE_ONE_TITLE_EXCLUDE = ".se-documentTitle, .se-component.se-documentTitle, .se-title-text, [data-a11y-title='제목'], .se-title";
const SE_ONE_BODY_EDITABLE_SEL = ".se-component.se-text [contenteditable='true']";
const SE_ONE_OFFSCREEN_X = -1000;
const SE_ONE_BODY_PARAS_CANDIDATES = [SE_ONE_BODY_PARAS_SEL, SE_ONE_BODY_PARAS_LOOSE_SEL];

export const SE_ONE_SELECTORS = {
  component: SE_ONE_COMPONENT_SEL,
  bodyParagraphs: SE_ONE_BODY_PARAS_SEL,
  bodyParagraphsLoose: SE_ONE_BODY_PARAS_LOOSE_SEL,
  bodyEditableFallback: SE_ONE_BODY_EDITABLE_SEL,
  placeholder: SE_ONE_PLACEHOLDER_SEL,
  placeholderText: SE_ONE_PLACEHOLDER_TEXT,
  titleExclude: SE_ONE_TITLE_EXCLUDE,
  offscreenX: SE_ONE_OFFSCREEN_X,
};

// placeholder / 스크린리더 안내 문구는 본문 내용이 아니다(빈 본문 문단에서만 나온다).
export function cleanSeOneParagraphText(s) {
  let t = String(s == null ? "" : s);
  for (const blind of SE_ONE_BLIND_TEXTS) t = t.split(blind).join("");
  return t;
}

// rect 가 화면 밖(예: x = -9999 오프스크린 함정)이거나 크기가 0 이면 쓸 수 없는 요소로 본다.
export function isOffscreenRect(rect) {
  if (!rect) return true;
  const x = Number(rect.x != null ? rect.x : rect[0]);
  const w = Number(rect.width != null ? rect.width : rect[2]);
  const h = Number(rect.height != null ? rect.height : rect[3]);
  if (!Number.isFinite(x) || x < SE_ONE_OFFSCREEN_X) return true;
  if (!Number.isFinite(w) || w <= 0) return true;
  if (!Number.isFinite(h) || h <= 0) return true;
  return false;
}

// 클릭 뒤 포커스가 "본문"에 들어갔는지 판정한다(제목 textarea·오프스크린 함정은 절대 본문으로 치지 않는다).
//  · top document activeElement 가 .se-component.se-text / .se-text-paragraph 안 → OK
//  · activeElement 가 IFRAME 이고 그 안의 activeElement(또는 body)가 contenteditable="true" → OK (카페 SE ONE 실측)
//  · top document activeElement 자체가 화면 안의 contenteditable="true" → OK (레거시 변형)
export function isEditorFocusOk(info) {
  if (!info || info.ok === false) return false;
  if (info.isTitle) return false;
  if (info.onScreen === false) return false;
  if (info.inEditor) return true;
  if (info.inIframe) return !!(info.iframeActiveEditable || info.iframeBodyEditable);
  if (info.ce === "true") return true;
  return false;
}

// 게시판 이름 비교용(공백·'선택됨' 접미사 제거).
export function normBoardName(s) {
  return String(s == null ? "" : s).replace(/\s+/g, "").replace(/선택됨$/, "").trim();
}

// 레거시(스마트에디터2 iframe 등) — 카페 SE ONE 표시(.se-component.se-text / .se-text-paragraph / .se-placeholder)가
// 전혀 없을 때만 쓴다.
const EDITOR_BODY_SELECTORS = [
  ".se2_inputarea[contenteditable='true']",
  ".se-editable[contenteditable='true']",
  ".se-module-text [contenteditable='true']",
  ".se-content [contenteditable='true']",
  "#SmartEditor [contenteditable='true']",
  ".CafeEditor [contenteditable='true']",
  "[contenteditable='true'][role='textbox']",
];

const EDITOR_TITLE_SELECTORS = [
  'textarea[placeholder*="제목"]',
  'input[placeholder*="제목"]',
  ".se-documentTitle [contenteditable='true']",
  "[data-a11y-title='제목'] [contenteditable='true']",
  ".se-title-text",
];

const PUBLISH_BUTTON_RE = /^등록$/;

async function countOf(locator) {
  try {
    const n = await locator.count();
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch (e) {
    return 0;
  }
}

// 화면에 보이고(visible), 화면 밖(rect.x < -1000)이 아니고, 크기가 있는지.
async function isUsableOnScreen(locator) {
  try {
    if (!(await locator.isVisible())) return false;
  } catch (e) {
    return false;
  }
  try {
    const box = await locator.boundingBox();
    if (!box) return false;
    return !isOffscreenRect(box);
  } catch (e) {
    // boundingBox 를 못 재는 환경이면 isVisible 결과만 믿는다.
    return true;
  }
}

async function anySeOneInPage(page) {
  for (const frame of allFrames(page)) {
    for (const sel of [SE_ONE_COMPONENT_SEL, ".se-text-paragraph", SE_ONE_PLACEHOLDER_SEL]) {
      try {
        if ((await frame.locator(sel).count()) > 0) return true;
      } catch (e) {}
    }
  }
  return false;
}

// SmartEditor ONE 본문 타깃 — 문단(.se-text-paragraph)만 본다. 범용 contenteditable 은 먼저 잡지 않는다.
// 우선순위: 1) .se-component.se-text .se-text-paragraph (placeholder 문단 우선, 없으면 마지막 보이는 문단)
//           2) .se-text-paragraph (접두사 없이 — 제목 영역·오프스크린은 제외)
//           3) 문단이 아직 없으면 .se-component.se-text 안의 contenteditable — 화면 안(rect.x >= -1000)만
//           4) 그것도 없으면 .se-placeholder("내용을 입력해주세요")를 클릭 대상으로
async function findSeOneBody(page) {
  for (const frame of allFrames(page)) {
    const hasSeOne =
      (await countOf(frame.locator(SE_ONE_COMPONENT_SEL))) > 0 ||
      (await countOf(frame.locator(".se-text-paragraph"))) > 0 ||
      (await countOf(frame.locator(SE_ONE_PLACEHOLDER_SEL))) > 0;
    if (!hasSeOne) continue;

    for (const sel of SE_ONE_BODY_PARAS_CANDIDATES) {
      let all;
      try {
        all = frame.locator(sel);
      } catch (e) {
        continue;
      }
      const n = await countOf(all);
      if (!n) continue;
      let pickIdx = -1;
      let lastIdx = -1;
      for (let i = 0; i < n; i++) {
        const p = all.nth(i);
        if (!(await isUsableOnScreen(p))) continue;
        if (await isInsideSelector(p, SE_ONE_TITLE_EXCLUDE)) continue;
        lastIdx = i;
        const hasPh = (await countOf(p.locator(SE_ONE_PLACEHOLDER_SEL))) > 0;
        if (hasPh) {
          pickIdx = i;
          break;
        }
      }
      if (pickIdx < 0) pickIdx = lastIdx;
      if (pickIdx < 0) continue;
      return { frame, locator: all.nth(pickIdx), selector: sel, kind: "se-one", parasSel: sel, paraCount: n, pickIdx };
    }

    // 2-b) 문단 셀렉터가 안 맞으면 .se-component.se-text 안의 contenteditable 중 제목 영역·오프스크린(-9999)만 제외하고 허용
    {
      let ce = null;
      try {
        ce = frame.locator(SE_ONE_BODY_EDITABLE_SEL);
      } catch (e) {}
      const cn = ce ? await countOf(ce) : 0;
      for (let i = 0; i < cn; i++) {
        const el = ce.nth(i);
        if (!(await isUsableOnScreen(el))) continue;
        if (await isInsideSelector(el, SE_ONE_TITLE_EXCLUDE)) continue;
        return { frame, locator: el, selector: SE_ONE_BODY_EDITABLE_SEL, kind: "se-one-editable", parasSel: null, paraCount: 0, pickIdx: i };
      }
    }

    for (const phSel of [`${SE_ONE_COMPONENT_SEL} ${SE_ONE_PLACEHOLDER_SEL}`, SE_ONE_PLACEHOLDER_SEL]) {
      let ph;
      try {
        ph = frame.locator(phSel);
      } catch (e) {
        continue;
      }
      const n = await countOf(ph);
      if (!n) continue;
      for (let i = 0; i < n; i++) {
        const el = ph.nth(i);
        if (!(await isUsableOnScreen(el))) continue;
        if (await isInsideSelector(el, SE_ONE_TITLE_EXCLUDE)) continue;
        let own = "";
        try {
          own = String((await el.innerText({ timeout: T(1500) })) || "").replace(/\s+/g, " ").trim();
        } catch (e) {}
        if (own && own !== SE_ONE_PLACEHOLDER_TEXT) continue; // 다른 안내 placeholder(예: 글감 검색)는 건너뛴다
        return { frame, locator: el, selector: phSel, kind: "se-one-placeholder", parasSel: SE_ONE_BODY_PARAS_SEL, paraCount: 0, pickIdx: -1 };
      }
    }
  }
  return null;
}

async function findEditor(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // 제목
    const title = await findFirstVisible(page, EDITOR_TITLE_SELECTORS);
    // 본문 1순위: SmartEditor ONE 실측 구조(.se-component.se-text .se-text-paragraph)
    let body = await findSeOneBody(page);
    // 본문 2순위: SE ONE 표시가 전혀 없을 때만 레거시 contenteditable(스마트에디터2 등) — 오프스크린 제외
    if (!body && !(await anySeOneInPage(page))) {
      const legacy = await findFirstVisible(page, EDITOR_BODY_SELECTORS, { exclude: SE_ONE_TITLE_EXCLUDE, skipOffscreen: true });
      if (legacy) body = { ...legacy, kind: "legacy" };
    }
    if (title && body) return { title, body };
    if (Date.now() >= deadline) return { title, body };
    await sleep(T(700));
  }
}

// SmartEditor ONE 본문 읽기 — .se-component.se-text .se-text-paragraph 들만 \n 으로 합친다(접두사 .se-main-container 없음!).
//  · 제목 영역(.se-documentTitle 등) 안 문단, 화면 밖(rect.x < -1000) 문단은 제외
//  · .se-placeholder 가 붙은 빈 문단은 "" 로, a11y 문구("본문 컴포넌트 빈 줄")는 지운다.
//    (본문에 우연히 "내용을 입력해주세요" 문구가 들어 있어도 placeholder 문단이 아니면 지우지 않는다)
//  · 페이지 전체 document.body.innerText 나 숨은 iframe의 입력 버퍼 글자는 본문 확인에 쓰지 않는다(반영 전 버퍼를 거짓 성공으로 읽지 않도록).
// 반환: 문단이 하나도 없으면 null.
async function readSeOneBody(frame, body) {
  if (!frame) return null;
  let res = null;
  try {
    res = await frame.evaluate(function readSeOneParagraphs() {
      const TITLE = ".se-documentTitle, .se-component.se-documentTitle, .se-title-text, [data-a11y-title='제목'], .se-title";
      const A11Y = "본문 컴포넌트 빈 줄";
      const PH_TEXT = "내용을 입력해주세요";
      const offscreen = (r) => !r || r.width <= 0 || r.height <= 0 || r.x < -1000;
      const all = (sel) => {
        try {
          return Array.from(document.querySelectorAll(sel));
        } catch (e) {
          return [];
        }
      };
      let paras = all(".se-component.se-text .se-text-paragraph");
      if (!paras.length) paras = all(".se-text-paragraph");
      paras = paras.filter((p) => !(p.closest && p.closest(TITLE)) && !offscreen(p.getBoundingClientRect()));
      if (!paras.length) return { hasPara: false, count: 0, text: null };
      const lines = [];
      for (const p of paras) {
        const ph = p.querySelector(".se-placeholder");
        let t = String(p.innerText != null ? p.innerText : p.textContent || "");
        t = t.split(A11Y).join("");
        if (ph) {
          const rest = t.split(PH_TEXT).join("").replace(/\s+/g, "");
          if (!rest) {
            lines.push("");
            continue;
          }
          t = t.split(PH_TEXT).join("");
        }
        lines.push(t);
      }
      return { hasPara: true, count: paras.length, text: lines.join("\n") };
    });
  } catch (e) {
    res = null;
  }
  if (!res || !res.hasPara) return null;
  return String(res.text == null ? "" : res.text);
}

async function readEditorBody(body) {
  if (!body) return "";
  const frame = body.frame;
  // 1) SmartEditor ONE 문단만 읽는다.
  if (body.kind === "se-one" || body.kind === "se-one-placeholder") {
    const t = await readSeOneBody(frame, body);
    return t === null ? "" : t;
  }
  if (body.kind === "se-one-editable") {
    // 문단 셀렉터가 없는 변형 — 문단이 있으면 문단만, 없으면 그 contenteditable 의 innerText 만(페이지 전체가 아니다)
    const t = await readSeOneBody(frame, body);
    if (t !== null) return t;
    try {
      return cleanSeOneParagraphText(String((await body.locator.innerText({ timeout: T(3000) })) || ""));
    } catch (e) {
      return "";
    }
  }
  // 뒤늦게 SE ONE 문단이 생겼으면 그쪽만 읽는다.
  const seOne = await readSeOneBody(frame, body);
  if (seOne !== null) return seOne;
  // 2) 레거시 contenteditable — body.locator.innerText() 만. 실패해도 페이지 전체(innerText)로 폴백하지 않는다.
  try {
    const t = await body.locator.innerText({ timeout: T(3000) });
    return String(t || "");
  } catch (e) {
    return "";
  }
}

// SmartEditor ONE 은 contenteditable 의 innerText 를 읽을 때 문단마다 \u200b(제로폭 공백)를 끼우고
// \r·\u00a0(nbsp)·연속 공백/개행을 섞는다. 실측: 1,339자 본문 입력 → 1,361자(+1.6%)로 읽힘.
//  그래서 비교 전에 보이지 않는 문자와 공백을 모두 정규화한 뒤 비교한다.
const INVISIBLE_CHARS_RE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;
function normalizeEditorText(s) {
  return String(s || "")
    .normalize("NFC")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(/\r/g, "")
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n+/g, "\n")
    .trim();
}

function compact(s) {
  return normalizeEditorText(s).replace(/\s+/g, "");
}

// 본문 입력 검증 허용 범위
//  - 정규화 후 공백 제외 문자열이 완전히 같으면 즉시 통과
//  - 아니면 길이 92%~108% + 문자 유사도 95% 이상 + 첫 24자/끝 16자 문구 일치를 모두 만족해야 통과
//    (중간 누락·중복·다른 글로 바뀐 경우는 유사도·앞뒤 문구에서 걸러진다)
export const BODY_VERIFY = {
  ratioMin: 0.92,
  ratioMax: 1.08,
  similarityMin: 0.95,
  headChars: 24,
  tailChars: 16,
};

function charSimilarity(a, b) {
  // 공백 제외 정규화 문자열의 편집거리 기반 유사도 = 1 - 편집거리 / max(길이)
  const n = a.length;
  const m = b.length;
  if (!n && !m) return 1;
  if (!n || !m) return 0;
  if (Math.min(n, m) / Math.max(n, m) < 0.8) return 0;
  let prev = new Uint32Array(m + 1);
  let cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = cur[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      cur[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  return 1 - prev[m] / Math.max(n, m);
}

export function compareEditorBody(currentRaw, targetRaw) {
  const cur = compact(currentRaw);
  const target = compact(targetRaw);
  const rawLen = String(currentRaw || "").replace(/\s+/g, "").length;
  const targetLen = target.length;
  const ratio = targetLen ? cur.length / targetLen : 0;
  const base = { len: cur.length, rawLen, targetLen, ratio, exact: false, similarity: 0, headOk: false, tailOk: false };
  if (!cur) return { ...base, ok: false, reason: "empty" };
  if (cur === target) return { ...base, ok: true, reason: "exact", exact: true, similarity: 1, headOk: true, tailOk: true };
  const nHead = Math.min(BODY_VERIFY.headChars, target.length);
  const nTail = Math.min(BODY_VERIFY.tailChars, target.length);
  const headOk = cur.slice(0, nHead) === target.slice(0, nHead);
  const tailOk = cur.slice(-nTail) === target.slice(-nTail);
  const similarity = charSimilarity(cur, target);
  const ratioOk = ratio >= BODY_VERIFY.ratioMin && ratio <= BODY_VERIFY.ratioMax;
  const similarityOk = similarity >= BODY_VERIFY.similarityMin;
  const ok = headOk && tailOk && ratioOk && similarityOk;
  const reason = ok ? "fuzzy" : !headOk ? "head-mismatch" : !tailOk ? "tail-mismatch" : !ratioOk ? "length-ratio" : "similarity";
  return { ...base, ok, reason, similarity, headOk, tailOk };
}

// 클릭 뒤 포커스 상태: top document activeElement + (IFRAME 이면) 그 안의 activeElement/body contenteditable.
//  · 카페 SE ONE 실측: 클릭하면 activeElement 가 IFRAME(1px about:blank) 이고 그 body 가 contenteditable="true"
//  · 제목 textarea 에 포커스가 남아 있으면 isTitle=true → 이 상태에서 Control+A 를 누르면 제목이 지워지므로 절대 누르지 않는다.
async function editorFocusState(body) {
  const out = { active: null, activeInEditor: null, bodyFocused: false, isTitle: false, placeholderVisible: null };
  if (!body || !body.frame) return out;
  try {
    const ae = await body.frame.evaluate(function editorActiveElementInfo() {
      const TITLE = ".se-documentTitle, .se-component.se-documentTitle, .se-title-text, [data-a11y-title='제목'], .se-title";
      const placeholderVisible = Array.from(document.querySelectorAll(".se-component.se-text .se-placeholder, .se-placeholder")).some((el) => {
        try {
          const r = el.getBoundingClientRect();
          if (!r || r.width <= 0 || r.height <= 0) return false;
          const t = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
          return t === "내용을 입력해주세요" || /내용을\s*입력해\s*주세요/.test(t);
        } catch (e) {
          return false;
        }
      });
      const a = document.activeElement;
      if (!a) return { ok: false, placeholderVisible };
      const r = a.getBoundingClientRect ? a.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
      const tag = a.tagName || "";
      const info = {
        ok: true,
        tag,
        cls: String(a.className || "").slice(0, 100),
        ce: a.getAttribute ? a.getAttribute("contenteditable") : null,
        isTitle: !!(a.closest && a.closest(TITLE)) || /^(TEXTAREA|INPUT)$/.test(tag),
        inEditor: !!(a.closest && a.closest(".se-component.se-text, .se-text-paragraph")),
        onScreen: r.x >= -1000 && r.width > 0 && r.height > 0,
        rect: [Math.round(r.x || 0), Math.round(r.y || 0), Math.round(r.width || 0), Math.round(r.height || 0)],
        inIframe: false,
        iframeBodyEditable: false,
        iframeActiveEditable: false,
        iframeActiveIsBody: false,
        iframeActiveTag: null,
        placeholderVisible,
      };
      if (tag.toUpperCase() === "IFRAME") {
        info.inIframe = true;
        try {
          const d = a.contentDocument;
          if (d) {
            const b = d.body;
            const ia = d.activeElement;
            info.iframeBodyEditable = !!(b && ((b.getAttribute && b.getAttribute("contenteditable") === "true") || b.isContentEditable));
            info.iframeActiveEditable = !!(ia && ((ia.getAttribute && ia.getAttribute("contenteditable") === "true") || ia.isContentEditable));
            info.iframeActiveIsBody = !!(ia && b && ia === b);
            info.iframeActiveTag = ia ? ia.tagName || "" : null;
          }
        } catch (e) {
          info.iframeErr = String((e && e.message) || e);
        }
      }
      return info;
    });
    if (ae && ae.ok) {
      out.active = ae;
      out.isTitle = !!ae.isTitle;
      out.bodyFocused = isEditorFocusOk(ae);
      out.activeInEditor = out.bodyFocused;
    }
    if (ae && ae.placeholderVisible !== undefined) out.placeholderVisible = !!ae.placeholderVisible;
  } catch (e) {}
  return out;
}

// 스크롤 → 실제 포인터 클릭으로 SmartEditor ONE 커서(숨은 iframe)를 활성화한다(JS focus() 아님).
//  · 클릭이 실패하면 문단 타깃을 다시 탐색해(fresh locator) 한 번 더 클릭한다(임시저장 글·placeholder 소멸로 locator 가 stale 해진 경우).
//  · 클릭 뒤 포커스가 본문에 안 들어갔으면(제목에 남았더라도) placeholder 를 클릭해 본다.
async function focusEditorBody(page, body) {
  if (!body) return { clicked: false, focus: null };
  const clickOnce = async (loc, timeoutMs) => {
    try {
      await loc.scrollIntoViewIfNeeded({ timeout: T(3000) }).catch(() => {});
      await sleep(T(120));
      await loc.click({ timeout: T(timeoutMs) });
      return true;
    } catch (e) {
      try {
        await loc.click({ timeout: T(3000), force: true });
        return true;
      } catch (e2) {
        return false;
      }
    }
  };
  let clicked = body.locator ? await clickOnce(body.locator, 8000) : false;
  if (!clicked) {
    try {
      const again = await findSeOneBody(page);
      if (again && again.locator) {
        body.locator = again.locator;
        body.frame = again.frame;
        body.selector = again.selector;
        body.kind = again.kind;
        clicked = await clickOnce(body.locator, 6000);
      }
    } catch (e) {}
  }
  await sleep(T(250));
  let st = await editorFocusState(body);
  if (st.bodyFocused) return { clicked, focus: st };
  // placeholder("내용을 입력해주세요")를 직접 클릭해 본다.
  try {
    const ph = body.frame.locator(`${SE_ONE_COMPONENT_SEL} ${SE_ONE_PLACEHOLDER_SEL}`).first();
    if ((await countOf(ph)) > 0 && (await isUsableOnScreen(ph))) {
      await ph.click({ timeout: T(5000) }).catch(() => {});
      await sleep(T(250));
      st = await editorFocusState(body);
      if (st.bodyFocused) return { clicked: true, focus: st };
    }
  } catch (e) {}
  try {
    await body.locator.click({ timeout: T(5000), force: true });
  } catch (e) {}
  await sleep(T(300));
  st = await editorFocusState(body);
  return { clicked, focus: st };
}

// 본문 비우기 — 본문 포커스(숨은 iframe contenteditable)가 확인된 뒤에만 Control+A → Backspace(→Delete).
//  · 제목 textarea 에 포커스가 있거나(isTitle) 본문 포커스가 확인되지 않으면 단축키를 절대 누르지 않는다.
//  · 비어 있으면 아무 키도 누르지 않는다.
//  · 누른 뒤 실제로 비었는지 다시 읽어 cleared 를 정확히 돌려준다(못 비웠으면 false).
async function clearEditorBody(page, body) {
  const f = await focusEditorBody(page, body);
  let focus = f.focus;
  const before = compact(await readEditorBody(body));
  if (before.length === 0) return { cleared: false, beforeLen: 0, afterLen: 0, focus, skipped: null };
  if (!focus || !focus.bodyFocused || focus.isTitle) {
    return { cleared: false, beforeLen: before.length, afterLen: before.length, focus, skipped: "focus-not-in-body" };
  }
  // 단축키를 누르기 직전에 포커스를 한 번 더 확인한다(그 사이 제목 textarea 로 포커스가 이동한 경우 방지).
  focus = await editorFocusState(body);
  if (!focus || !focus.bodyFocused || focus.isTitle) {
    return { cleared: false, beforeLen: before.length, afterLen: before.length, focus, skipped: "focus-changed-before-clear" };
  }
  try {
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await sleep(T(200));
    let after = compact(await readEditorBody(body));
    if (after.length > 0) {
      focus = await editorFocusState(body);
      if (focus.bodyFocused && !focus.isTitle) {
        await page.keyboard.press("Delete");
        await sleep(T(200));
        after = compact(await readEditorBody(body));
      }
    }
    return {
      cleared: after.length === 0,
      beforeLen: before.length,
      afterLen: after.length,
      focus,
      skipped: after.length === 0 ? null : "not-empty-after-clear",
    };
  } catch (e) {
    return { cleared: false, beforeLen: before.length, afterLen: before.length, focus, skipped: "clear-error" };
  }
}

async function setEditorBody(page, body, text) {
  const verify = async () => compareEditorBody(await readEditorBody(body), text);
  const fail = (reason, focus, extra) => ({
    ok: false,
    method: "none",
    len: 0,
    rawLen: 0,
    targetLen: compact(text).length,
    ratio: 0,
    similarity: 0,
    headOk: false,
    tailOk: false,
    reason,
    focus: focus || null,
    ...(extra || {}),
  });

  // 포커스(스크롤 + 실제 마우스 클릭) 활성화 + 기존 내용 비우기 (모든 시도 전에 매번 비운다 → 폴백이 겹쳐 본문이 중복되는 것 방지)
  const clr0 = await clearEditorBody(page, body);
  let focus0 = clr0.focus || (await editorFocusState(body));
  if (!focus0.bodyFocused) {
    // 한 번 더 클릭해 포커스를 확인한다. 그래도 안 되면 키를 누르지 않고 실패(제목·다른 곳 입력 방지).
    focus0 = (await focusEditorBody(page, body)).focus || (await editorFocusState(body));
  }
  if (!focus0.bodyFocused) return fail("focus-failed", focus0, { cleared: !!clr0.cleared });
  // 기존 본문이 있는데 지우지 못했으면 입력하지 않는다(옛 본문 + 새 본문이 합쳐지는 것 방지).
  if (clr0.beforeLen > 0 && !clr0.cleared) {
    return fail("clear-failed", focus0, { cleared: false, beforeLen: clr0.beforeLen, afterLen: clr0.afterLen, skipped: clr0.skipped || null });
  }
  const cleared = clr0.cleared;

  // 1) 클립보드 붙여넣기 (SmartEditor 가 문단으로 인식)
  let pasteErr = null;
  try {
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    await sleep(T(200));
    await page.keyboard.press("Control+V");
    await sleep(T(800));
    const v = await verify();
    if (v.ok) return { ...v, method: "paste", focus: focus0, cleared };
  } catch (e) {
    pasteErr = shortErr(e);
  }

  // 2) insertText 폴백 (매번 다시 클릭해서 비우고, 비워진 것을 확인한 뒤에만 입력)
  try {
    const c2 = await clearEditorBody(page, body);
    const f2 = await editorFocusState(body);
    if (f2.bodyFocused && !(c2.beforeLen > 0 && !c2.cleared)) {
      await page.keyboard.insertText(text);
      await sleep(T(600));
      const v = await verify();
      if (v.ok) return { ...v, method: "insertText" };
    }
  } catch (e) {}

  // 3) 줄 단위 타이핑 폴백 (느리지만 확실)
  try {
    const c3 = await clearEditorBody(page, body);
    const f3 = await editorFocusState(body);
    if (f3.bodyFocused && !(c3.beforeLen > 0 && !c3.cleared)) {
      const lines = String(text).split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) await page.keyboard.insertText(lines[i]);
        if (i < lines.length - 1) await page.keyboard.press("Enter");
      }
    }
    await sleep(T(800));
    const v = await verify();
    if (v.ok) return { ...v, method: "lines" };
    const focusEnd = await editorFocusState(body);
    return { ...v, method: "lines", pasteErr, focus: focusEnd, cleared };
  } catch (e) {
    return { ok: false, method: "none", len: 0, rawLen: 0, targetLen: compact(text).length, ratio: 0, similarity: 0, headOk: false, tailOk: false, reason: "read-error", pasteErr: pasteErr || shortErr(e), focus: focus0, cleared };
  }
}

// 글쓰기 화면의 게시판 선택 버튼 읽기 — 실측 버튼: aria-label/text 가 "자유게시판선택됨" (현재 선택된 게시판).
//  화면 로드 직후 aria-label 이 늦게 붙을 수 있어 잠깐씩 3번까지 본다.
async function readSelectedBoardName(page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const frame of allFrames(page)) {
      for (const sel of ['button[aria-label$="선택됨"]', '[role="button"][aria-label$="선택됨"]', 'button:has-text("선택됨")']) {
        let loc;
        try {
          loc = frame.locator(sel);
        } catch (e) {
          continue;
        }
        const n = await countOf(loc);
        for (let i = 0; i < n; i++) {
          const el = loc.nth(i);
          if (!(await isUsableOnScreen(el))) continue;
          let name = "";
          try {
            name = String((await el.getAttribute("aria-label")) || "");
          } catch (e) {}
          name = name.replace(/선택됨$/, "").trim();
          if (!name) {
            try {
              name = String((await el.innerText({ timeout: T(1500) })) || "").replace(/\s+/g, " ").trim().replace(/선택됨$/, "").trim();
            } catch (e) {}
          }
          if (name) return { frame, locator: el, name, selector: sel };
        }
      }
    }
    await sleep(T(attempt === 0 ? 350 : 600));
  }
  return null;
}

// 글쓰기 화면에서 목표 게시판이 실제로 선택돼 있는지 확인한다.
//  · 같으면 그대로, 다르면 게시판 버튼을 눌러 목록에서 목표 게시판을 클릭한다.
//  · 버튼은 한 번만 클릭한다(두 번 누르면 목록이 닫히는 토글일 수 있어 목록은 기다렸다가 두 번 훑는다).
//  · 목록에 없으면(아직 게시판을 만들지 않음) 현재 선택된 게시판으로 안전 등록(BOARD_FALLBACK)할 수 있게 현재 이름을 돌려준다.
async function ensureWriteBoard(page, targetBoard) {
  const target = normBoardName(targetBoard);
  const cur = await readSelectedBoardName(page);
  if (!cur) return { ok: false, found: false, selected: null, changed: false, matched: false, reason: "board-selector-not-found" };
  let selected = cur.name;
  if (!target) return { ok: false, found: true, selected, changed: false, matched: false, reason: "empty-target" };
  if (normBoardName(selected) === target) {
    return { ok: true, found: true, selected, changed: false, matched: true, reason: "already" };
  }

  await cur.locator.click({ timeout: T(6000) }).catch(() => {});
  let optionLoc = null;
  let sawOption = false;
  for (let attempt = 0; attempt < 2 && !optionLoc; attempt++) {
    await sleep(T(attempt === 0 ? 500 : 800));
    // 드롭다운이 같은 문서/PORTAL/다른 프레임 어디에 렌더링돼도 찾도록 모든 프레임을 훑는다.
    // role=option 을 먼저 보고, 없을 때만 li/button 까지만 본다(링크 a 는 GNB 메뉴를 눌러 화면을 떠날 수 있어 제외).
    for (const sel of ['[role="option"]', "li", "button"]) {
      for (const fr of allFrames(page)) {
        let loc;
        try {
          loc = fr.locator(sel);
        } catch (e) {
          continue;
        }
        const n = await countOf(loc);
        for (let i = 0; i < n; i++) {
          const c = loc.nth(i);
          if (!(await isUsableOnScreen(c))) continue;
          let t = "";
          try {
            t = String((await c.innerText({ timeout: T(1200) })) || "").replace(/\s+/g, " ").trim();
          } catch (e) {}
          const tt = normBoardName(t);
          if (tt && tt !== target && sel === '[role="option"]') sawOption = true;
          if (tt && (tt === target || normBoardName((await c.getAttribute("aria-label").catch(() => "")) || "") === target)) {
            optionLoc = c;
            break;
          }
        }
        if (optionLoc) break;
      }
      if (optionLoc) break;
    }
  }
  if (optionLoc) {
    await optionLoc.click({ timeout: T(6000) }).catch(() => {});
    await sleep(T(500));
    const after = await readSelectedBoardName(page);
    const sel2 = after ? after.name : selected;
    if (normBoardName(sel2) === target) return { ok: true, found: true, selected: sel2, changed: true, matched: true, reason: "clicked-option" };
    return { ok: false, found: true, selected: sel2, changed: true, matched: false, reason: "option-click-not-applied" };
  }
  try {
    await page.keyboard.press("Escape");
  } catch (e) {}
  return { ok: false, found: sawOption, selected, changed: false, matched: false, reason: sawOption ? "target-board-not-in-list" : "board-list-not-found" };
}

function frameLocatorFor(frame, sel) {
  return frame.locator(sel);
}

async function clickPublish(page) {
  // 1) getByRole('button', { name: '등록', exact: true })
  for (const frame of allFrames(page)) {
    try {
      if (typeof frame.getByRole === "function") {
        const btn = frame.getByRole("button", { name: "등록", exact: true }).first();
        if ((await btn.count()) > 0 && (await btn.isVisible())) {
          await btn.click({ timeout: T(8000) });
          return { clicked: true, how: "role-button" };
        }
      }
    } catch (e) {}
  }
  // 2) button 텍스트 정확 일치
  for (const frame of allFrames(page)) {
    try {
      const btns = await frame.locator("button").all();
      for (const b of btns) {
        try {
          const t = String(await b.innerText({ timeout: T(1000) })).replace(/\s+/g, " ").trim();
          if (PUBLISH_BUTTON_RE.test(t) && (await b.isVisible())) {
            await b.click({ timeout: T(8000) });
            return { clicked: true, how: "button-text" };
          }
        } catch (e) {}
      }
    } catch (e) {}
  }
  return { clicked: false };
}

async function waitForPublishResult(page, dialogLog, dialogStart, timeoutMs) {
  const started = Date.now();
  let modalSeen = false;
  while (Date.now() - started < timeoutMs) {
    await sleep(T(800));
    const u = safeUrl(page);
    const artUrl = extractArticleUrlFromUrl(u);
    if (artUrl) return { status: "posted", articleUrl: artUrl, dialog: dialogLog[0] || null };
    const text = await pageText(page);
    if (/등록이\s*완료되었습니다/.test(text)) modalSeen = true;
    const bad = dialogLog.slice(dialogStart).find((d) => d && d.message && /입력하세요|입력해\s*주세요|실패|오류|선택하세요|권한|인증/.test(d.message));
    if (bad) return { status: "error", message: bad.message, modalSeen };
    if (detectCaptchaText(text)) return { status: "captcha", message: "캡차/보안문자 감지", modalSeen };
    // 완료 모달이 뜬 뒤 URL 이 바뀌지 않고 일정 시간 지나면 성공으로 간주하되 URL 은 null
    if (modalSeen && Date.now() - started > T(6000)) {
      return { status: "posted", articleUrl: extractArticleUrlFromUrl(safeUrl(page)), modalSeen };
    }
  }
  return { status: "timeout", modalSeen };
}

async function postOneArticle(context, page, cafe, data, post, cs, state) {
  const slug = data.slug;
  const rec = markAttempting(state, slug, post.id);
  info(`[글쓰기] ${post.id} "${post.title}" (${rec.attempts}회차) — 목표 게시판: ${post.board}`);

  // 1) 카페 홈에서 메뉴(게시판) 수집
  let probe = await probeCafeOnPage(page, slug);
  if (probe.loginRequired) {
    await ensureLogin(context, page, cafe);
    probe = await probeCafeOnPage(page, slug);
  }
  if (!probe.exists) {
    markFailed(state, slug, post.id, "cafe-not-accessible");
    throw new StageError("post", "카페에 접근할 수 없습니다(존재하지 않거나 비공개). " + slug, EXIT.ERROR);
  }
  const cafeId = probe.cafeId || cs.cafeId || extractCafeIdFromText(await pageHtml(page));
  if (cafeId && cs.cafeId !== cafeId) {
    cs.cafeId = cafeId;
    saveState(state);
  }
  if (!cafeId) {
    const diag = await dumpDiagnostics(page, `noid_${slug}_${post.id}`, { stage: "cafeId-not-found" });
    markFailed(state, slug, post.id, "cafeId-not-found");
    throw new StageError("post", "카페 ID(cafeId)를 찾지 못했습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }

  const menus = await gatherMenusWithRetry(page, cafeId, slug, 4);
  if (!menus.length) {
    const diag = await dumpDiagnostics(page, `nomenu_${slug}_${post.id}`, { stage: "menus-not-found", cafeId });
    markFailed(state, slug, post.id, "menus-not-found");
    throw new StageError("post", "카페 게시판(메뉴) 목록을 찾지 못했습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }
  const pick = findMenuForBoard(menus, post.board, { keepDefaultBoardIfMissing: true });
  if (!pick.menu) {
    const diag = await dumpDiagnostics(page, `noboard_${slug}_${post.id}`, { stage: "board-not-found", menus });
    markFailed(state, slug, post.id, "board-not-found");
    throw new StageError("post", "글을 올릴 게시판을 정하지 못했습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }
  const boardUsed = pick.menu.text;
  const boardFallback = pick.fallback;
  if (boardFallback) {
    warn(
      `BOARD_FALLBACK: '${post.board}' 게시판이 아직 없어 사용 가능한 게시판 '${boardUsed}'(menuId=${pick.menu.menuId}) 에 올립니다. ` +
        `(keepDefaultBoardIfMissing=true — 나중에 게시판을 만들고 옮겨 주세요)`
    );
  } else {
    info(`게시판 매칭: '${post.board}' → '${boardUsed}' (menuId=${pick.menu.menuId}, ${pick.reason})`);
  }

  // 2) 글쓰기 화면으로 이동
  const writeUrl = `${URLS.base}/ca-fe/cafes/${cafeId}/menus/${pick.menu.menuId}/articles/write`;
  info("글쓰기 화면: " + writeUrl);
  let resp = null;
  try {
    resp = await page.goto(writeUrl, { waitUntil: "domcontentloaded", timeout: T(60000) });
  } catch (e) {
    markFailed(state, slug, post.id, "goto-write:" + shortErr(e));
    throw new StageError("post", "글쓰기 화면을 열지 못했습니다: " + shortErr(e), EXIT.ERROR);
  }
  await sleep(T(2500));
  const afterUrl = safeUrl(page);
  if (/nidlogin|nid\.naver\.com/.test(afterUrl)) {
    await ensureLogin(context, page, cafe);
    await page.goto(writeUrl, { waitUntil: "domcontentloaded", timeout: T(60000) }).catch(() => {});
    await sleep(T(2500));
  }
  const html1 = await pageHtml(page);
  if (/실명인증이\s*필요|실명\s*인증이\s*필요/.test(html1 + "\n" + (await pageText(page)))) {
    const diag = await dumpDiagnostics(page, `realname_${slug}_${post.id}`, { stage: "realname-check-required", writeUrl });
    markFailed(state, slug, post.id, "realname-check-required");
    throw new StageError("post", "글쓰기 전 네이버 실명인증이 필요하다는 안내가 나왔습니다. 창에서 직접 처리 후 다시 실행해 주세요. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }
  if ((resp && resp.status && resp.status() === 404) || /글쓰기\s*(오류|권한)|권한이\s*없습니다|접근할\s*수\s*없습니다/.test(await pageText(page))) {
    const diag = await dumpDiagnostics(page, `writeerr_${slug}_${post.id}`, { stage: "write-page-error", writeUrl });
    markFailed(state, slug, post.id, "write-page-error");
    throw new StageError("post", "글쓰기 화면에서 오류/권한 안내가 나왔습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }

  // 3) 에디터 준비 대기
  if (detectCaptchaText(await pageText(page))) {
    const diag = await dumpDiagnostics(page, `captcha_${slug}_${post.id}`, { stage: "captcha-before-editor" });
    markFailed(state, slug, post.id, "CAPTCHA");
    throw new StageError("post", "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요. 진단: " + diag.diagPath, EXIT.CAPTCHA);
  }
  const ed = await findEditor(page, T(40000));
  if (detectCaptchaText(await pageText(page))) {
    const diag = await dumpDiagnostics(page, `captcha_${slug}_${post.id}`, { stage: "captcha-before-editor" });
    markFailed(state, slug, post.id, "CAPTCHA");
    throw new StageError("post", "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요. 진단: " + diag.diagPath, EXIT.CAPTCHA);
  }
  if (!ed.title || !ed.body) {
    const diag = await dumpDiagnostics(page, `editor_${slug}_${post.id}`, {
      stage: "editor-not-found",
      hasTitle: !!ed.title,
      hasBody: !!ed.body,
      titleSelector: ed.title && ed.title.selector,
      bodySelector: ed.body && ed.body.selector,
    });
    markFailed(state, slug, post.id, "editor-not-found");
    throw new StageError(
      "post",
      `글쓰기 에디터를 찾지 못했습니다(제목=${ed.title ? "OK" : "없음"}, 본문=${ed.body ? "OK" : "없음"}). 진단: ${diag.diagPath}`,
      EXIT.UI_FAILED
    );
  }
  info(`에디터 발견: 제목=${ed.title.selector} / 본문=${ed.body.selector}${ed.body.kind ? ` (${ed.body.kind})` : ""}`);

  // 3-b) 게시판 선택 확인 — URL 의 menuId 가 글쓰기 화면 게시판 버튼(실측: '자유게시판선택됨')에 실제로 반영됐는지 확인한다.
  //      다르면 게시판 목록을 열어 목표 게시판을 클릭하고, 목록에 없으면 현재 게시판으로 안전 등록(BOARD_FALLBACK)한다.
  let boardUsedFinal = boardUsed;
  let boardFallbackFinal = boardFallback;
  try {
    const bs = await ensureWriteBoard(page, boardUsed);
    info(`글쓰기 화면 게시판 확인: 목표='${boardUsed}' 선택='${bs.selected || "?"}' matched=${bs.matched} changed=${bs.changed} (${bs.reason})`);
    if (bs.matched && bs.selected) {
      boardUsedFinal = bs.selected;
    } else if (bs.selected) {
      boardUsedFinal = bs.selected;
      if (normBoardName(bs.selected) !== normBoardName(boardUsed)) {
        boardFallbackFinal = true;
        warn(
          `BOARD_FALLBACK(글쓰기 화면): '${boardUsed}' 게시판을 선택하지 못해(${bs.reason}) 화면에 선택된 '${bs.selected}' 게시판에 올립니다. ` +
            `(나중에 게시판을 만들고 이 글을 옮겨 주세요)`
        );
      }
    }
  } catch (e) {
    warn("글쓰기 화면 게시판 확인 중 오류(무시하고 진행): " + shortErr(e));
  }

  // 4) 제목 입력
  try {
    await ed.title.locator.click({ timeout: T(8000) }).catch(() => {});
    await ed.title.locator.fill(post.title, { timeout: T(8000) });
    await sleep(T(300));
    const tv = String(await ed.title.locator.inputValue({ timeout: T(2000) }).catch(() => "") || "");
    if (tv && compact(tv) !== compact(post.title)) {
      await ed.title.locator.fill(post.title, { timeout: T(8000) });
    }
  } catch (e) {
    // fill 이 안 되면 클릭 후 전체선택·입력
    try {
      await ed.title.locator.click({ timeout: T(8000) });
      await page.keyboard.press("Control+A");
      await page.keyboard.insertText(post.title);
      await sleep(T(300));
    } catch (e2) {
      const diag = await dumpDiagnostics(page, `title_${slug}_${post.id}`, { stage: "title-input-failed", err: shortErr(e2) });
      markFailed(state, slug, post.id, "title-input-failed");
      throw new StageError("post", "제목 입력 실패. 진단: " + diag.diagPath, EXIT.UI_FAILED);
    }
  }
  info("제목 입력 완료");

  // 5) 본문 입력 (붙여넣기 → insertText → 줄 타이핑 폴백)
  const bodyRes = await setEditorBody(page, ed.body, post.body);
  // 제목 보호: 본문 입력 중 단축키(Control+A/Backspace 등)로 제목이 바뀌지 않았는지 확인하고, 바뀌었으면 다시 입력한다.
  try {
    const tv2 = String((await ed.title.locator.inputValue({ timeout: T(2000) }).catch(() => "")) || "");
    if (tv2 && compact(tv2) !== compact(post.title)) {
      warn(`본문 입력 중 제목이 바뀌어 다시 입력합니다: "${tv2.slice(0, 40)}"`);
      await ed.title.locator.fill(post.title, { timeout: T(8000) }).catch(() => {});
    }
  } catch (e) {}
  if (!bodyRes.ok) {
    const diag = await dumpDiagnostics(page, `body_${slug}_${post.id}`, {
      stage: "body-input-failed",
      bodyRes,
      bodySelector: ed.body.selector,
      bodyKind: ed.body.kind || null,
    });
    markFailed(state, slug, post.id, "body-input-failed");
    throw new StageError(
      "post",
      `본문 입력을 확인하지 못했습니다(len=${bodyRes.rawLen ?? bodyRes.len}/${bodyRes.targetLen ?? compact(post.body).length}, ` +
        `norm=${bodyRes.len}, ratio=${(bodyRes.ratio || 0).toFixed(3)}, sim=${(bodyRes.similarity || 0).toFixed(3)}, ` +
        `head=${bodyRes.headOk}, tail=${bodyRes.tailOk}, reason=${bodyRes.reason || "-"}). 진단: ${diag.diagPath}`,
      EXIT.UI_FAILED
    );
  }
  info(`본문 입력 완료 (${bodyRes.method}, ${bodyRes.len}자${bodyRes.exact ? "" : `, ratio=${bodyRes.ratio.toFixed(3)}, sim=${bodyRes.similarity.toFixed(3)}`})`);

  // 6) 게시 전 캡차 재확인
  if (detectCaptchaText(await pageText(page))) {
    const diag = await dumpDiagnostics(page, `captcha2_${slug}_${post.id}`, { stage: "captcha-before-publish" });
    markFailed(state, slug, post.id, "CAPTCHA");
    throw new StageError("post", "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요. 진단: " + diag.diagPath, EXIT.CAPTCHA);
  }

  // 7) 등록 클릭 — 클릭 직전에 publishing 을 저장한다(클릭 후 결과 기록 전에 끊겨도 재실행이 중복 게시하지 않도록)
  rec.status = "publishing";
  rec.publishingAt = nowIso();
  saveState(state);
  const dialogStart = dialogLog.length;
  const clicked = await clickPublish(page);
  if (!clicked.clicked) {
    const diag = await dumpDiagnostics(page, `publishbtn_${slug}_${post.id}`, { stage: "publish-button-not-found" });
    markFailed(state, slug, post.id, "publish-button-not-found");
    throw new StageError("post", "등록 버튼을 찾지 못했습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }
  info("등록 버튼 클릭 (" + clicked.how + ")");

  const res = await waitForPublishResult(page, dialogLog, dialogStart, T(45000));

  if (res.status === "posted") {
    const articleUrl = res.articleUrl || safeUrl(page) || null;
    markPosted(state, slug, post.id, { articleUrl, boardUsed: boardUsedFinal, boardFallback: boardFallbackFinal });
    if (articleUrl) ok(`게시 완료: ${post.id} → ${articleUrl}`);
    else ok(`게시 완료(완료 안내 확인): ${post.id} — 글 주소는 카페에서 확인해 주세요.`);
    return { postId: post.id, status: "posted", articleUrl, boardUsed: boardUsedFinal, boardFallback: boardFallbackFinal };
  }

  if (res.status === "captcha") {
    const diag = await dumpDiagnostics(page, `captcha3_${slug}_${post.id}`, { stage: "captcha-after-publish-click" });
    markFailed(state, slug, post.id, "CAPTCHA");
    throw new StageError("post", "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요. 진단: " + diag.diagPath, EXIT.CAPTCHA);
  }

  if (res.status === "error") {
    const diag = await dumpDiagnostics(page, `publish_${slug}_${post.id}`, { stage: "publish-error-dialog", message: res.message });
    markFailed(state, slug, post.id, "publish-error:" + res.message);
    throw new StageError("post", "게시 중 오류 안내: " + res.message + " / 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }

  // timeout → 결과 미확인. 자동 재시도는 --retry-unverified 일 때만.
  const diag = await dumpDiagnostics(page, `unverified_${slug}_${post.id}`, { stage: "publish-unverified" });
  markUnverified(state, slug, post.id, "publish-result-unverified", { boardUsed: boardUsedFinal, boardFallback: boardFallbackFinal });
  throw new StageError(
    "post",
    `게시 결과를 확인하지 못했습니다(중복 방지를 위해 상태를 unverified 로 저장). 카페에서 '${post.title}' 글이 등록됐는지 확인한 뒤, 안 올라갔을 때만 --retry-unverified 로 다시 실행해 주세요. 진단: ${diag.diagPath}`,
    EXIT.UNVERIFIED
  );
}

// 전역 dialog 로그 (페이지 생성 시 등록)
let dialogLog = [];
let CURRENT_STAGE_ERROR_DIAG = null;

async function runPostsFlow(context, page, cafe, data, state, opts) {
  const cs = ensureCafeState(state, data);
  const results = [];
  for (const post of data.posts) {
    const rec = cs.posts[post.id];
    const decision = postDecision(rec, { retryUnverified: opts.retryUnverified });
    if (decision === "skip") {
      info(`SKIP(이미 게시 완료): ${post.id} — ${rec.articleUrl || "(주소 없음)"}`);
      results.push({ postId: post.id, status: "skipped" });
      continue;
    }
    if (decision === "skip-unverified") {
      const stt = rec && rec.status === "publishing" ? "publishing(등록 클릭 직후 중단)" : "unverified";
      warn(`SKIP(${stt} — 확인 필요): ${post.id} — 카페에서 직접 확인 후 안 올라갔을 때만 --retry-unverified 로 재실행`);
      results.push({ postId: post.id, status: "skipped-unverified" });
      continue;
    }
    if (rec.status === "attempting") {
      warn(`${post.id} 이전 실행에서 'attempting' 상태로 남아 있어 다시 시도합니다. (실제로 올라갔는지 카페에서 확인하세요)`);
    }
    try {
      const r = await postOneArticle(context, page, cafe, data, post, cs, state);
      results.push(r);
    } catch (e) {
      // 한 글 실패 시 즉시 멈춘다(캡차/셀렉터 실패).
      throw e;
    }
  }
  return results;
}

// ------------------------------------------------------------------ 실행 (카페 1개)

async function runCafe(cafe, opts, state) {
  const data = loadCafeData(cafe);
  dialogLog = [];
  info(`===== ${cafe.label} 시작 =====`);
  const chromium = await loadChromium();
  const { context, channel } = await launchBrowser(chromium, cafe.profile);
  info(`브라우저 실행: channel=${channel} profile=${cafe.profile} headless=${process.env.CAFE_SETUP_HEADLESS === "1"}`);
  const pages = context.pages();
  const page = pages && pages.length ? pages[0] : await context.newPage();
  page.on("dialog", async (d) => {
    const msg = d.message();
    dialogLog.push({ type: d.type(), message: msg });
    try {
      // 임시 저장 글을 불러오겠냐는 확인은 취소한다(빈 글에 임시글이 섞이는 것 방지)
      if (/임시\s*저장/.test(msg) && /불러|이어/.test(msg)) await d.dismiss();
      else await d.accept();
    } catch (e) {}
  });
  try {
    await ensureLogin(context, page, cafe);

    // 단계 1: 카페 존재 확인(멱등성)
    let probe = await probeCafeOnPage(page, cafe.slug);
    if (probe.loginRequired) {
      await ensureLogin(context, page, cafe);
      probe = await probeCafeOnPage(page, cafe.slug);
    }
    const cs = ensureCafeState(state, data);
    if (probe.exists) {
      info(`카페 이미 존재: ${data.cafeUrl} (cafeId=${probe.cafeId || cs.cafeId || "?"}) → 개설 건너뜀`);
      cs.created = true;
      cs.createdVerifiedAt = nowIso();
      if (probe.cafeId) cs.cafeId = probe.cafeId;
      saveState(state);
    } else {
      if (opts.seedOnly) {
        throw new StageError(
          "seed",
          `카페 ${data.cafeUrl} 가 아직 개설되지 않았습니다. --seed-only 는 개설을 건너뛰므로 먼저 카페를 개설해 주세요.`,
          EXIT.ERROR
        );
      }
      await runCreateFlow(context, page, cafe, data, state);
    }

    // 단계 2: 초기 글 5편 (공지 → 가입인사 → 씨앗 3)
    const results = await runPostsFlow(context, page, cafe, data, state, opts);
    const posted = results.filter((r) => r.status === "posted").length;
    const skipped = results.filter((r) => r.status === "skipped").length;
    const skippedUnverified = results.filter((r) => r.status === "skipped-unverified").length;
    ok(`===== ${cafe.label} 완료: posted=${posted} skipped=${skipped} skipped-unverified=${skippedUnverified} =====`);

    // 수동 확인 안내
    const manual = buildManualNotes(data, state);
    if (manual.length) {
      console.log("\n--- 수동으로 확인/설정할 것 (" + data.slug + ") ---");
      for (const l of manual) console.log(" * " + l);
      console.log("");
    }
    return { cafe: cafe.key, results, manual };
  } finally {
    try {
      await context.close();
    } catch (e) {}
  }
}

function buildManualNotes(data, state) {
  const cs = state.cafes[data.slug] || { posts: {} };
  const notes = [];
  notes.push(`게시판 ${data.boards.length}개 만들기: ${data.boards.map((b) => b.name).join(" / ")}`);
  notes.push("공지·가입인사 글은 게시판 상단 고정, 가입 질문·등업 기준·한 줄 소개·검색어 10개는 카페 관리에서 설정해 주세요.");
  const fallbackIds = data.posts.filter((p) => cs.posts[p.id] && cs.posts[p.id].boardFallback).map((p) => p.id);
  if (fallbackIds.length) notes.push(`기본 게시판으로 임시 등록된 글: ${fallbackIds.join(", ")} — 게시판을 만든 뒤 이동해 주세요.`);
  const unverified = data.posts.filter((p) => cs.posts[p.id] && cs.posts[p.id].status === "unverified").map((p) => p.id);
  if (unverified.length) notes.push(`게시 결과 미확인(unverified): ${unverified.join(", ")} — 카페에서 직접 확인해 주세요.`);
  return notes;
}

// ------------------------------------------------------------------ selftest

function fail(errors, msg) {
  errors.push(msg);
}

function simState() {
  return { version: 1, cafes: {} };
}

export function runSelftest() {
  const errors = [];
  const summaries = [];
  for (const key of Object.keys(CAFES)) {
    const cafe = CAFES[key];
    let data;
    try {
      data = loadCafeData(cafe);
    } catch (e) {
      fail(errors, `[${key}] 데이터 로드 실패: ${e.message}`);
      continue;
    }
    if (data.slug !== cafe.slug) fail(errors, `[${key}] slug 불일치: ${data.slug}`);
    if (cafe.dataFile !== data.slug + ".json") fail(errors, `[${key}] dataFile 이 slug 와 다름: ${cafe.dataFile}`);
    if (data.cafeUrl !== `https://cafe.naver.com/${data.slug}`) fail(errors, `[${key}] cafeUrl 불일치: ${data.cafeUrl}`);
    // 카페 주소 정규식: 영문 소문자·숫자만(밑줄·대문자·하이픈 금지), 20바이트 이하(SectionCreateCafe maxByteCafeUrl=20)
    if (!CAFE_SLUG_RE.test(data.slug)) fail(errors, `[${key}] 카페 주소 정규식 위반(/^[a-z0-9]{2,30}$/): ${data.slug}`);
    if (!isValidCafeSlug(data.slug)) fail(errors, `[${key}] isValidCafeSlug 실패(${CAFE_SLUG_MAX_BYTES}바이트 이하): ${data.slug}`);
    if (!data.name || !data.summary) fail(errors, `[${key}] 카페명/한 줄 소개 누락`);
    if (!Array.isArray(data.tags) || data.tags.length < 8) fail(errors, `[${key}] 검색어 부족: ${data.tags ? data.tags.length : 0}`);
    if (!Array.isArray(data.boards) || data.boards.length < 7) fail(errors, `[${key}] 게시판 목록 부족`);

    // 카페 주제: 실제 네이버 테마 API 목록에 있는 이름만 허용(없는 이름이면 소분류 옵션이 0개 → 미입력)
    if (!data.theme || !Array.isArray(data.theme.parentKeywords) || !data.theme.parentKeywords.length || !Array.isArray(data.theme.childKeywords) || !data.theme.childKeywords.length) {
      fail(errors, `[${key}] theme 누락`);
    } else {
      const parent = data.theme.parentKeywords[0];
      const child = data.theme.childKeywords[0];
      const childList = NAVER_THEMES_20261223[parent];
      if (!childList) fail(errors, `[${key}] 대분류 '${parent}' 가 실제 네이버 테마 목록에 없음`);
      else if (!childList.includes(child)) fail(errors, `[${key}] 소분류 '${child}' 가 '${parent}' 하위에 없음`);
      if (data.theme.parentKeywords.slice(1).some((k) => k === "생활" || k === "건강")) fail(errors, `[${key}] theme.parentKeywords 에 옛 생활·건강 키워드 잔존`);
    }

    // 가입 설정: 자동승인 = 공개(바로 가입) / IMMEDIATELY_JOIN
    if (data.openTypeLabel !== NAVER_OPEN_TYPES_20261223.IMMEDIATELY_JOIN.label) {
      fail(errors, `[${key}] 가입 설정이 '공개(바로 가입)'이 아님: ${data.openTypeLabel}`);
    }
    if (!data.joinPolicy || !/자동승인|바로 가입/.test(data.joinPolicy)) fail(errors, `[${key}] joinPolicy 누락/불일치`);
    if (!data.levelUpRule || !(/가입인사/.test(data.levelUpRule) && /출석체크/.test(data.levelUpRule) && /1회/.test(data.levelUpRule))) {
      fail(errors, `[${key}] levelUpRule 누락/불일치: ${data.levelUpRule || ""}`);
    }
    if (!data.readPermission || !/일반회원/.test(data.readPermission) || !/새싹회원/.test(data.readPermission)) fail(errors, `[${key}] readPermission 누락/불일치`);
    if (!data.boards.some((b) => b.name === "출석체크")) fail(errors, `[${key}] '출석체크' 게시판 누락`);
    if (!data.boards.some((b) => /새싹회원 포함/.test(String(b.permission || "")))) fail(errors, `[${key}] 새싹회원 이용 가능 게시판 권한 설명 누락`);
    if (!data.boards.some((b) => /일반회원 이상/.test(String(b.permission || "")))) fail(errors, `[${key}] 일반회원 이상 게시판 권한 설명 누락`);
    for (const pid of ["notice", "welcome"]) {
      const p = data.posts.find((x) => x.id === pid);
      if (!p) continue;
      if (!p.body.includes("출석체크")) fail(errors, `[${key}/${pid}] '출석체크' 등업 기준 누락`);
      if (!p.body.includes("인사글 1회")) fail(errors, `[${key}/${pid}] '인사글 1회' 등업 기준 누락`);
      if (!/자동승인|바로 가입/.test(p.body)) fail(errors, `[${key}/${pid}] 자동승인(바로 가입) 안내 누락`);
      if (/24시간|세 줄|3줄|가입 승인/.test(p.body)) fail(errors, `[${key}/${pid}] 옛 가입·등업 문구 잔존`);
    }

    const expectedIds = ["notice", "welcome", "seed1", "seed2", "seed3"];
    const ids = data.posts.map((p) => p.id);
    if (JSON.stringify(ids) !== JSON.stringify(expectedIds)) fail(errors, `[${key}] 글 id 순서 불일치: ${ids.join(",")}`);
    const boardNames = new Set(data.boards.map((b) => b.name));
    let totalNonSpace = 0;
    for (const p of data.posts) {
      const ns = p.body.replace(/\s/g, "");
      totalNonSpace += ns.length;
      if (p.body.includes("✔") || p.title.includes("✔")) fail(errors, `[${key}/${p.id}] ✔ 문자 검출`);
      if (p.title.length < 5) fail(errors, `[${key}/${p.id}] 제목이 너무 짧음`);
      const minLen = p.kind === "seed" ? 800 : p.kind === "notice" ? 500 : 150;
      if (ns.length < minLen) fail(errors, `[${key}/${p.id}] 본문 글자수 부족: ${ns.length} < ${minLen}`);
      if (!boardNames.has(p.board)) fail(errors, `[${key}/${p.id}] 게시판 '${p.board}' 이 게시판 목록에 없음`);
      if (p.kind === "seed") {
        if (!p.body.includes("이 글의 기준과 출처")) fail(errors, `[${key}/${p.id}] '이 글의 기준과 출처' 누락`);
        const lines = p.body.split(/\r?\n/);
        const idx = lines.findIndex((l) => l.includes("이 글의 기준과 출처"));
        if (idx >= 0) {
          const block = [lines[idx]];
          for (let j = idx + 1; j < lines.length; j++) {
            if (lines[j].trim().startsWith("·")) block.push(lines[j].trim());
            else break;
          }
          if (block.length < 2 || block.length > 3) fail(errors, `[${key}/${p.id}] 출처 블록이 2~3줄이 아님(${block.length}줄)`);
          if (!/^이 글의 기준과 출처 \(20\d\d\.\d\d\.\d\d 기준\)$/.test(block[0].trim())) fail(errors, `[${key}/${p.id}] 출처 헤더 형식 오류: ${block[0]}`);
          if (/http|www\./i.test(block.join(" "))) fail(errors, `[${key}/${p.id}] 출처 블록에 긴 URL 포함`);
          if (block.join(" ").length > 170) fail(errors, `[${key}/${p.id}] 출처 블록이 너무 김(${block.join(" ").length}자)`);
        }
      }
      if (!p.body.includes(p.kind === "seed" ? "이 글의 기준과 출처" : p.title.slice(0, 4))) {
        // non-seed: title is in title, not body — nothing
      }
    }
    if (data.posts.some((p) => p.body.includes("■ "))) fail(errors, `[${key}] '■' 옛 출처 표기 잔존`);
    if (data.posts.some((p) => p.body.includes("확인일 "))) fail(errors, `[${key}] '확인일' 옛 출처 표기 잔존`);

    if (key === "myungli") {
      const seed2 = data.posts.find((p) => p.id === "seed2");
      if (!seed2.body.startsWith("이 글에는 직접 제작·판매 중인 엑셀 템플릿 안내가 포함되어 있습니다.")) {
        fail(errors, "[myungli/seed2] 맨 위 템플릿 안내 한 줄 누락");
      }
      for (const p of data.posts) {
        if (/(^|\n)\s*무조건\s*(수익|지급|가능)/.test(p.body)) fail(errors, `[myungli/${p.id}] 단정 표현 '무조건' 검출`);
        if (/확정\s*수익|월\s*[0-9○]+만\s*원\s*(보장|확정)/.test(p.body)) fail(errors, `[myungli/${p.id}] 추정 수익 표현 검출`);
      }
    }

    if (key === "savejeong") {
      const banned = [
        "삼성", "KB", "메리츠", "DB", "현대해상", "한화", "교보", "흥국", "DB손해",
        "신한", "농협", "롯데", "라이나", "AIA", "메트라이프", "푸르덴셜", "미래에셋",
        "전화", "카톡", "카카오톡", "오픈채팅", "텔레그램", "이메일", "상담", "견적", "가입 문의",
        "맞춤", "추천해", "연락처", "DM", "쪽지", "무조건", "100%", "보장됩니다", "비교해 드릴게요",
      ];
      const companyWords = ["삼성", "KB", "메리츠", "DB", "현대해상", "한화", "교보", "흥국", "DB손해", "신한", "농협", "롯데", "라이나", "AIA"];
      const phoneRe = /01[016789][-. ]?\d{3,4}[-. ]?\d{4}|0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}|\b\d{2,3}-\d{3,4}-\d{4}\b/;
      // ChatGPT·Claude 지적 반영: 유니코드 정규화(NFC)·공백 제거 형태까지 검사해 "가입문의"·"삼 성" 같은 변형을 막는다.
      const normKo = (x) => String(x || "").normalize("NFC");
      const noSpace = (x) => normKo(x).replace(/\s+/g, "");
      const hasWord = (fullN, w) => fullN.includes(w) || noSpace(fullN).includes(noSpace(w));
      let noticeHits = {};
      for (const p of data.posts) {
        const full = normKo(p.title) + "\n" + normKo(p.body);
        if (phoneRe.test(full)) fail(errors, `[savejeong/${p.id}] 전화번호 형식 검출`);
        if (p.id === "notice") {
          // 공지사항은 '금지 안내'를 위해 금지어를 나열하는 운영 규칙 글 → 회사명·전화번호만 엄격히 0건 확인
          for (const w of companyWords) if (hasWord(full, w)) fail(errors, `[savejeong/notice] 회사명 '${w}' 검출`);
          for (const w of banned) if (hasWord(full, w)) noticeHits[w] = (noticeHits[w] || 0) + 1;
          if (!/금융소비자\s*보호에\s*관한\s*법률|금소법/.test(full)) fail(errors, "[savejeong/notice] 금소법 근거 문구 누락");
          continue;
        }
        for (const w of banned) {
          if (w === "DB") {
            // 'DB'는 영문 대문자 단어일 때만(예: DB 수집) 검사
            if (/\bDB\b/.test(full)) fail(errors, `[savejeong/${p.id}] 금지어 'DB' 검출`);
            continue;
          }
          if (hasWord(full, w)) fail(errors, `[savejeong/${p.id}] 금지어 '${w}' 검출`);
        }
        if (p.kind === "seed") {
          if (!/이 글은 일반 정보이며/.test(p.body)) fail(errors, `[savejeong/${p.id}] '일반 정보' 안내 한 줄 누락`);
        }
      }
      summaries.push(`savejeong notice(규칙 안내) 예외 단어: ${Object.keys(noticeHits).join(",") || "없음"}`);
    }

    // 멱등성 로직 검증(순수 함수)
    const st = simState();
    const cs = ensureCafeState(st, data);
    if (postDecision(cs.posts.notice) !== "attempt") fail(errors, `[${key}] pending 글 결정이 attempt 가 아님`);
    cs.posts.notice.status = "attempting";
    if (postDecision(cs.posts.notice) !== "attempt") fail(errors, `[${key}] attempting 글 재시도 결정 오류`);
    cs.posts.notice.status = "failed";
    if (postDecision(cs.posts.notice) !== "attempt") fail(errors, `[${key}] failed 글 재시도 결정 오류`);
    cs.posts.notice.status = "posted";
    if (postDecision(cs.posts.notice) !== "skip") fail(errors, `[${key}] posted 글 스킵 결정 오류`);
    cs.posts.welcome.status = "unverified";
    if (postDecision(cs.posts.welcome) !== "skip-unverified") fail(errors, `[${key}] unverified 자동 스킵 오류`);
    if (postDecision(cs.posts.welcome, { retryUnverified: true }) !== "attempt") fail(errors, `[${key}] unverified 수동 재시도 오류`);
    cs.posts.seed1.status = "publishing";
    if (postDecision(cs.posts.seed1) !== "skip-unverified") fail(errors, `[${key}] publishing(등록 클릭 직후 중단) 자동 스킵 오류`);
    if (postDecision(cs.posts.seed1, { retryUnverified: true }) !== "attempt") fail(errors, `[${key}] publishing 수동 재시도 오류`);

    // 게시판 매칭 로직 검증(기본 게시판 폴백 포함)
    const menus = data.boards.map((b, i) => ({ menuId: String(1000 + i), text: b.name }));
    const exact = findMenuForBoard(menus, data.posts[0].board, { keepDefaultBoardIfMissing: true });
    if (exact.fallback || !exact.menu) fail(errors, `[${key}] 게시판 정확 매칭 실패`);
    const fb = findMenuForBoard([{ menuId: "9", text: "자유게시판" }], "없는게시판", { keepDefaultBoardIfMissing: true });
    if (!fb.fallback || !fb.menu || fb.menu.text !== "자유게시판") fail(errors, `[${key}] 기본 게시판 폴백 실패`);

    summaries.push(
      `${key}: slug=${data.slug} theme=${data.theme.parentKeywords[0]}>${data.theme.childKeywords[0]} openType=${data.openTypeLabel} boards=${data.boards.length} ` +
        `posts=${data.posts.length} chars=${data.posts.map((p) => `${p.id}:${p.body.replace(/\s/g, "").length}`).join(",")} totalNonSpace=${totalNonSpace}`
    );
  }

  // 공통 파서 테스트
  const tMenus = extractMenusFromHtml('<a href="/ArticleList.nhn?search.clubid=1&search.menuid=96"> 자유게시판 </a>');
  if (tMenus.length !== 1 || tMenus[0].menuId !== "96" || tMenus[0].text !== "자유게시판") fail(errors, "extractMenusFromHtml 테스트 실패");
  if (extractCafeIdFromText("https://cafe.naver.com/f-e/cafes/12345678") !== "12345678") fail(errors, "extractCafeIdFromText 테스트 실패");

  // 카페 주소 정규식: 영문 소문자·숫자만 (밑줄·대문자·하이픈 금지)
  if (!CAFE_SLUG_RE.test("moneysidejobnote") || !CAFE_SLUG_RE.test("savejeongins")) fail(errors, "CAFE_SLUG_RE 양성 테스트 실패");
  for (const badSlug of ["moneysidejob_note", "savejeong_ins", "SavejeongIns", "savejeong-ins", "save jeong", "", "a", "a".repeat(31)]) {
    if (CAFE_SLUG_RE.test(badSlug)) fail(errors, `CAFE_SLUG_RE 오탐(허용되면 안됨): '${badSlug}'`);
  }
  if (!isValidCafeSlug("abcdefghijklmnopqrst")) fail(errors, "20바이트 slug 허용 실패");
  if (isValidCafeSlug("abcdefghijklmnopqrstu")) fail(errors, "20바이트 초과 slug 허용 오류");
  if (!isValidCafeSlug("moneysidejobnote") || !isValidCafeSlug("savejeongins")) fail(errors, "실제 slug isValidCafeSlug 실패");
  if (NAVER_OPEN_TYPES_20261223.IMMEDIATELY_JOIN.label !== "공개(바로 가입)") fail(errors, "가입 설정 라벨 상수 오류");
  if (!/바로 가입/.test(NAVER_OPEN_TYPES_20261223.IMMEDIATELY_JOIN.listLabel)) fail(errors, "가입 설정 listLabel 상수 오류");

  // 옛 슬러그(_) state.json 마이그레이션
  const legacy = { version: 1, cafes: { moneysidejob_note: { slug: "moneysidejob_note", posts: { notice: { status: "posted" } } }, savejeong_ins: { slug: "savejeong_ins", posts: {} } } };
  migrateLegacySlugs(legacy);
  if (!legacy.cafes.moneysidejobnote || legacy.cafes.moneysidejob_note) fail(errors, "legacy slug state 마이그레이션 실패(myungli)");
  if (!legacy.cafes.savejeongins || legacy.cafes.savejeong_ins) fail(errors, "legacy slug state 마이그레이션 실패(savejeong)");
  if (legacy.cafes.moneysidejobnote.posts.notice.status !== "posted") fail(errors, "legacy slug state 마이그레이션 시 진행 상태 유실");
  const both = { version: 1, cafes: { moneysidejob_note: { slug: "moneysidejob_note", posts: { notice: { status: "posted" }, seed2: { status: "posted" } } }, moneysidejobnote: { slug: "moneysidejobnote", created: true, posts: { notice: { status: "pending" } } } } };
  migrateLegacySlugs(both);
  if (both.cafes.moneysidejobnote.posts.notice.status !== "pending") fail(errors, "legacy 병합 시 새 키 우선 원칙 위반");
  if (both.cafes.moneysidejobnote.posts.seed2.status !== "posted") fail(errors, "legacy 병합 시 옛 키에만 있는 글 상태 유실");
  if (!both.cafes.moneysidejobnote.created) fail(errors, "legacy 병합 시 created 유지 실패");

  // euc-kr not-found 안내 페이지 판정 (없는 카페도 HTTP 200 + euc-kr HTML 로 온다)
  const nfBuf = Buffer.from("b5eeb7cfb5c820b3d7c0ccb9f620c4abc6e4b0a120bec6b4d5b4cfb4d9", "hex"); // "등록된 네이버 카페가 아닙니다" (euc-kr)
  const nfText = decodeCafeHtml(nfBuf, "text/html; charset=euc-kr");
  if (!nfText.includes("등록된 네이버 카페가 아닙니다")) fail(errors, "decodeCafeHtml(euc-kr) 테스트 실패");
  if (!isNotFoundText(nfText)) fail(errors, "isNotFoundText(euc-kr 안내문) 테스트 실패");
  if (isNotFoundText("중고나라 : 네이버 카페 정상 페이지")) fail(errors, "isNotFoundText 오탐");

  // 카페 만들기 라우트 검사 (2026-12-23 실제 라우트 = /ca-fe/home/create — /ca-fe/create 는 빈 화면)
  if (!process.env.CAFE_SETUP_CREATE_URL && URLS.create !== "https://cafe.naver.com/ca-fe/home/create") fail(errors, `카페 만들기 URL 기본값 오류: ${URLS.create}`);
  if (!CREATE_URL_CANDIDATES.length || CREATE_URL_CANDIDATES[0] !== URLS.create) fail(errors, "CREATE_URL_CANDIDATES 1순위가 URLS.create 가 아님");
  if (!isCreateRouteUrl("https://cafe.naver.com/ca-fe/home/create")) fail(errors, "isCreateRouteUrl(/ca-fe/home/create) 실패");
  if (!isCreateRouteUrl("https://cafe.naver.com/ca-fe/home/create?x=1")) fail(errors, "isCreateRouteUrl(query) 실패");
  if (!isCreateRouteUrl("https://section.cafe.naver.com/ca-fe/create")) fail(errors, "isCreateRouteUrl(section /ca-fe/create) 실패");
  if (isCreateRouteUrl("https://cafe.naver.com/ca-fe/home")) fail(errors, "isCreateRouteUrl(/ca-fe/home) 오탐");
  if (isCreateRouteUrl("https://cafe.naver.com/moneysidejobnote")) fail(errors, "isCreateRouteUrl(카페 주소) 오탐");

  // 본문 검증(SmartEditor ONE 오탐 수정): \u200b·\u00a0·\r·연속 공백이 섞여 1,339자가 1,361자(+1.6%)로 읽혀도 통과해야 한다.
  const sjData = loadCafeData(CAFES.savejeong);
  const noticeBody = sjData.posts.find((p) => p.id === "notice").body;
  const noticeCompactLen = noticeBody.replace(/\s+/g, "").length;
  const noisy = "\u200b" + noticeBody.split(/\r?\n/).map((l) => (l ? "\u200b" + l : l)).join("\r\n").replace(/ /g, (m, i) => (i % 4 === 0 ? "\u00a0" : m)) + "\u200b\u200b";
  const noisyCmp = compareEditorBody(noisy, noticeBody);
  if (!noisyCmp.ok || !noisyCmp.exact || noisyCmp.len !== noticeCompactLen) {
    fail(errors, `본문 검증 오탐(ZWSP·NBSP·CR 정규화 후 일치해야 함): ${JSON.stringify({ ok: noisyCmp.ok, rawLen: noisyCmp.rawLen, len: noisyCmp.len, targetLen: noisyCmp.targetLen, reason: noisyCmp.reason })}`);
  }
  if (noisyCmp.rawLen <= noticeCompactLen) fail(errors, "본문 검증 테스트: 노이즈가 원본보다 길지 않음");
  const head = noticeBody.slice(0, 40);
  const tail = noticeBody.slice(-40);
  const midGarbled = head + noticeBody.slice(40, 100).replace(/[^\n]/g, "가") + noticeBody.slice(100);
  const fuzzyOk = compareEditorBody(midGarbled, noticeBody);
  if (!fuzzyOk.ok || fuzzyOk.exact) fail(errors, `본문 검증 퍼지 허용 실패(4.5% 가운데 변형은 통과해야 함): ${JSON.stringify({ ok: fuzzyOk.ok, ratio: fuzzyOk.ratio, sim: fuzzyOk.similarity, reason: fuzzyOk.reason })}`);
  const trunc = compareEditorBody(head + noticeBody.slice(40, -200) + tail, noticeBody);
  if (trunc.ok) fail(errors, `본문 검증 오탐(200자 누락 본문을 통과시킴): ${JSON.stringify({ ok: trunc.ok, ratio: trunc.ratio, sim: trunc.similarity })}`);
  const emptyCmp = compareEditorBody("\u200b\u00a0 \r\n", noticeBody);
  if (emptyCmp.ok) fail(errors, "본문 검증 오탐(빈 본문을 통과시킴)");

  // SmartEditor ONE 본문 타깃·읽기 규칙 (2026-12-23 두 번째 실측 diag_editor_savejeongins_notice 기준)
  //  · 카페 SE ONE 에는 .se-main-container 가 없다 → 셀렉터에 반드시 없어야 한다.
  if (SE_ONE_SELECTORS.bodyParagraphs !== ".se-component.se-text .se-text-paragraph") {
    fail(errors, `SmartEditor ONE 본문 셀렉터 1순위 오류: ${SE_ONE_SELECTORS.bodyParagraphs}`);
  }
  if (/\.se-main-container/.test(JSON.stringify(SE_ONE_SELECTORS))) {
    fail(errors, "SmartEditor ONE 셀렉터에 .se-main-container 가 남아 있음(카페 SE ONE 에는 없음)");
  }
  if (SE_ONE_SELECTORS.placeholderText !== "내용을 입력해주세요") fail(errors, "SmartEditor ONE placeholder 문구 상수 오류");
  if (SE_ONE_SELECTORS.bodyEditableFallback !== ".se-component.se-text [contenteditable='true']") fail(errors, "SmartEditor ONE contenteditable 폴백 셀렉터 오류");
  if (!/se-documentTitle/.test(SE_ONE_SELECTORS.titleExclude)) fail(errors, "SmartEditor ONE 제목 영역 제외 셀렉터 누락");
  // 2026-12-23 16:23 진단 회귀 가드: 값 없는 [data-a11y-title] 는 본문 컴포넌트(data-a11y-title="본문")까지 제외해 버린다.
  if (!/\[data-a11y-title='제목'\]/.test(SE_ONE_SELECTORS.titleExclude)) fail(errors, "SmartEditor ONE 제목 제외가 [data-a11y-title='제목'] 로 한정되지 않음");
  if (/\[data-a11y-title\]/.test(SE_ONE_SELECTORS.titleExclude)) fail(errors, "SmartEditor ONE 제목 제외에 값 없는 [data-a11y-title] 잔존(본문 컴포넌트까지 제외됨)");
  {
    // evaluate 안으로 들어가는 TITLE 문자열(readSeOneBody·editorFocusState)도 [data-a11y-title='제목'] 로 한정됐는지 소스에서 확인한다.
    let selfSrc = "";
    try {
      selfSrc = String(fs.readFileSync(new URL(import.meta.url), "utf8"));
    } catch (e) {}
    const CT = "const " + "TITLE = ";
    const titleLines = selfSrc.split(/\r?\n/).filter((l) => l.includes(CT));
    const badTitle = titleLines.filter((l) => !l.includes("[data-a11y-title='제목']"));
    if (titleLines.length < 2 || badTitle.length) {
      fail(errors, `evaluate 내부 TITLE 이 [data-a11y-title='제목'] 로 한정되지 않음(${badTitle.length}/${titleLines.length}줄)`);
    }
  }
  if (SE_ONE_SELECTORS.offscreenX !== -1000) fail(errors, "SmartEditor ONE 오프스크린 기준(x < -1000) 상수 오류");

  // 오프스크린 함정(rect.x = -9999) · 1px iframe 포커스 판정 (실측 editableInfo 그대로)
  if (!isOffscreenRect({ x: -9999, y: 0, width: 17, height: 889 })) fail(errors, "isOffscreenRect: -9999 함정을 화면 밖으로 보지 않음");
  if (isOffscreenRect({ x: 764, y: 613, width: 800, height: 24 })) fail(errors, "isOffscreenRect: 실제 .se-text-paragraph 를 화면 밖으로 오판");
  if (!isOffscreenRect({ x: 764, y: 613, width: 0, height: 24 })) fail(errors, "isOffscreenRect: 크기 0 요소를 허용");
  if (!isOffscreenRect(null)) fail(errors, "isOffscreenRect: null 을 허용");
  if (isOffscreenRect({ x: 764, y: 633, width: 1273, height: 1 })) fail(errors, "isOffscreenRect: 1px iframe(정상)을 화면 밖으로 오판");
  const focusIframe = { ok: true, tag: "IFRAME", inEditor: false, onScreen: true, isTitle: false, inIframe: true, iframeBodyEditable: true, iframeActiveEditable: true, iframeActiveIsBody: true };
  if (!isEditorFocusOk(focusIframe)) fail(errors, "isEditorFocusOk: 1px about:blank iframe(body contenteditable=true) 포커스를 본문으로 인정하지 않음");
  if (isEditorFocusOk({ ok: true, tag: "TEXTAREA", isTitle: true, onScreen: true, inEditor: false, ce: null })) fail(errors, "isEditorFocusOk: 제목 textarea 포커스를 본문으로 오인");
  if (isEditorFocusOk({ ok: true, tag: "DIV", ce: "true", isTitle: false, onScreen: false, inEditor: false })) fail(errors, "isEditorFocusOk: 오프스크린(-9999) contenteditable 을 본문 포커스로 오인");
  if (!isEditorFocusOk({ ok: true, tag: "P", inEditor: true, onScreen: true, isTitle: false })) fail(errors, "isEditorFocusOk: 문단 내부 포커스(classic)를 거부");
  if (isEditorFocusOk({ ok: true, tag: "IFRAME", inIframe: true, iframeBodyEditable: false, iframeActiveEditable: false, onScreen: true, isTitle: false })) fail(errors, "isEditorFocusOk: contenteditable 아닌 iframe 을 본문으로 인정");
  if (normBoardName("자유게시판선택됨") !== "자유게시판") fail(errors, "normBoardName: '선택됨' 접미사 제거 실패");
  if (normBoardName(" 보험금 청구·서류 체크리스트 선택됨") !== "보험금청구·서류체크리스트") fail(errors, "normBoardName: 공백 제거 실패");

  const cleanedPara = cleanSeOneParagraphText("내용을 입력해주세요\n본문 컴포넌트 빈 줄\n첫 문단\n둘째 문단");
  if (compact(cleanedPara) !== "첫문단둘째문단") fail(errors, `cleanSeOneParagraphText 실패: ${JSON.stringify(cleanedPara)}`);
  if (compact(cleanSeOneParagraphText("내용을 입력해주세요\n본문 컴포넌트 빈 줄")) !== "") {
    fail(errors, "cleanSeOneParagraphText: 빈 본문(placeholder+a11y)을 내용으로 남김");
  }
  // 실제 실패 때 본문 자리에 읽혔던 페이지 전체 텍스트(GNB·툴바·안내문 450자)가 들어오면 반드시 실패해야 한다.
  const pageChromeText = "NAVER\n카페홈\n이웃\n가입카페\n새글\n내소식\n채팅\n세픽기획\n카페 글쓰기\n임시등록 0등록\n자유게시판\n말머리 선택\n사진 사진 추가\n내용을 입력해주세요\n전체 글감\n본문 컴포넌트 빈 줄\n공지로 등록\n공개 설정\nCCL 사용";
  const chromeCmp = compareEditorBody(pageChromeText, noticeBody);
  if (chromeCmp.ok) fail(errors, `본문 검증 오탐(페이지 전체 텍스트를 본문으로 통과시킴): ${JSON.stringify({ len: chromeCmp.len, ratio: chromeCmp.ratio })}`);

  if (errors.length) {
    console.error("SELFTEST FAILED:");
    for (const e of errors) console.error(" - " + e);
    return EXIT.ERROR;
  }
  console.log("SELFTEST OK: cafes=2 posts=10 (5+5) banned(savejeong seed+welcome)=0 sourceBlocks=2~3lines");
  for (const s of summaries) console.log("  " + s);
  return EXIT.OK;
}

// ------------------------------------------------------------------ plan

function runPlan(keys) {
  const state = loadState();
  console.log(`HOME=${HOME_DIR}`);
  console.log(`state=${STATE_PATH}${fs.existsSync(STATE_PATH) ? "" : " (아직 없음)"}`);
  for (const key of keys) {
    const cafe = CAFES[key];
    const data = loadCafeData(cafe);
    const cs = (state.cafes && state.cafes[data.slug]) || null;
    console.log(`\n=== ${cafe.label} ===`);
    console.log(`  카페: ${data.name} (${data.cafeUrl})`);
    console.log(`  프로필: ${cafe.profile}`);
    console.log(`  상태: created=${cs ? !!cs.created : false} cafeId=${(cs && cs.cafeId) || "-"}`);
    for (const p of data.posts) {
      const rec = cs && cs.posts ? cs.posts[p.id] : null;
      const stt = rec ? rec.status : "pending";
      const extra = rec && rec.articleUrl ? " → " + rec.articleUrl : rec && rec.lastError ? " (" + rec.lastError + ")" : "";
      console.log(`  - ${p.id.padEnd(8)} [${stt}]${extra}`);
    }
    const todo = data.posts.filter((p) => {
      const rec = cs && cs.posts ? cs.posts[p.id] : null;
      return postDecision(rec, {}) === "attempt";
    });
    console.log(`  다음 실행: ${cs && cs.created ? "" : "개설 확인/보조 → "}초기 글 ${todo.length}편 등록 예정`);
  }
  return EXIT.OK;
}

// ------------------------------------------------------------------ main

function printHelp() {
  console.log(`네이버 카페 2종(moneysidejobnote / savejeongins) 개설 보조 + 초기 글 5편 등록 스크립트

사용법:
  node cafe_setup.mjs --cafe myungli            (프로필 C:\\myungli-profile)
  node cafe_setup.mjs --cafe savejeong          (프로필 C:\\savejeong-profile)
  node cafe_setup.mjs --cafe all                두 카페 순차 실행
  node cafe_setup.mjs --cafe myungli --seed-only   개설은 건너뛰고 글만 등록
  node cafe_setup.mjs --selftest                데이터/금지어/멱등성 자체 검사
  node cafe_setup.mjs --plan                    현재 상태와 다음 할 일 출력
  node cafe_setup.mjs --retry-unverified        결과 미확인(unverified) 글도 다시 시도

원칙: 실명확인·약관·캡차·최종 [만들기] 클릭은 열린 Chrome 창에서 직접 해 주세요. (최대 300초 대기)
`);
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
  if (opts.selftest) {
    return runSelftest();
  }
  if (!opts.cafeTokens.length) {
    console.error("--cafe myungli | savejeong | all 중 하나가 필요합니다. (--help 참조)");
    return EXIT.ERROR;
  }
  let keys;
  try {
    keys = resolveCafeKeys(opts.cafeTokens);
  } catch (e) {
    console.error(e.message);
    return EXIT.ERROR;
  }
  if (opts.plan) return runPlan(keys);

  LOG_TO_FILE = true;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
  CURRENT_LOG = `run-${new Date().toISOString().slice(0, 10)}.log`;

  // Windows 콘솔 한글 출력 깨짐 방지(가능하면)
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
  let worstCode = EXIT.OK;
  const overall = [];
  for (const key of keys) {
    const cafe = CAFES[key];
    try {
      const r = await runCafe(cafe, opts, state);
      overall.push({ cafe: key, ok: true, ...r });
    } catch (e) {
      const code = e && e.code ? e.code : EXIT.ERROR;
      if (code > worstCode || worstCode === EXIT.OK) worstCode = code;
      err(`[${key}] 실패(${code}): ${shortErr(e)}`);
      if (e instanceof StageError && e.code !== EXIT.ERROR) {
        // 각 실패 코드별 안내
        const hints = {
          [EXIT.LOGIN_REQUIRED]: "해당 프로필의 Chrome 을 열어 네이버에 로그인한 뒤 다시 실행해 주세요.",
          [EXIT.BROWSER]: "열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요.",
          [EXIT.CREATE_UNCONFIRMED]: "열린 창에서 카페 개설을 마쳤는지 확인한 뒤 다시 실행해 주세요(이미 개설됐다면 자동으로 글 단계로 넘어갑니다).",
          [EXIT.CAPTCHA]: "캡차는 자동으로 풀지 않습니다. 창에서 직접 처리 후 다시 실행해 주세요.",
          [EXIT.UI_FAILED]: "logs 폴더의 err_*.png / diag_*.json 을 확인해 주세요.",
          [EXIT.UNVERIFIED]: "카페에서 글 등록 여부를 확인한 뒤 필요할 때만 --retry-unverified 로 재실행해 주세요.",
        };
        if (hints[code]) console.log("  → " + hints[code]);
      }
      overall.push({ cafe: key, ok: false, code, error: shortErr(e) });
    }
  }
  try {
    fs.writeFileSync(
      path.join(LOG_DIR, "last_run.json"),
      JSON.stringify({ at: nowIso(), opts, results: overall }, null, 2) + "\n",
      "utf8"
    );
  } catch (e) {}
  console.log("\n===== SUMMARY =====");
  for (const r of overall) {
    if (r.ok) {
      const posted = (r.results || []).filter((x) => x.status === "posted").length;
      const skipped = (r.results || []).filter((x) => x.status === "skipped").length;
      console.log(` ${r.cafe}: OK (posted=${posted}, skipped=${skipped})`);
    } else {
      console.log(` ${r.cafe}: FAILED code=${r.code} — ${r.error}`);
    }
  }
  return worstCode;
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
