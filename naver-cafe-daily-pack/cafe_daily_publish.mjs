#!/usr/bin/env node
// C:\naver-cafe-daily\cafe_daily_publish.mjs
// 네이버 카페 2종(moneysidejobnote / savejeongins) 초기 정보 채우기 — 매일 19:00 / 20:00 / 21:00 / 22:00
// 타임슬롯당 카페별 '미발행 1편'만 게시하는 Playwright 자동 발행기.
//
//   2026-12-24부터 두 카페 모두 savejeong 계정 하나로 글을 씁니다 (moneysidejobnote 는 myungli → savejeong 매니저 위임).
//   - moneysidejobnote 카페 · 계정 savejeong · 프로필 C:\savejeong-profile · data\moneysidejobnote-queue.json (12편)
//   - savejeongins     카페 · 계정 savejeong · 프로필 C:\savejeong-profile · data\savejeongins-queue.json (12편)
//   - 설치 폴더: C:\naver-cafe-daily  (state.json / data\ / logs\)
//   - 같은 프로필(C:\savejeong-profile)을 두 카페가 함께 쓰므로 한 실행 안에서 myungli 브라우저를 닫고 다음 카페를 순서대로 엽니다(동시 실행 금지).
//
// 사용법:
//   node cafe_daily_publish.mjs --cafe all               지금 시각 기준 다음 1편씩(moneysidejobnote → savejeongins)
//   node cafe_daily_publish.mjs --cafe moneysidejobnote  moneysidejobnote 카페만 (레거시 별칭: myungli)
//   node cafe_daily_publish.mjs --cafe savejeongins      savejeongins 카페만 (레거시 별칭: savejeong)
//   node cafe_daily_publish.mjs --now "2026-12-23 19:05"  시각을 지정해 실행 (테스트·점검용)
//   node cafe_daily_publish.mjs --plan [--cafe all]      상태와 다음 할 일만 출력 (브라우저 안 띄움)
//   node cafe_daily_publish.mjs --selftest               큐·금지어·출처·슬롯 게이팅·본문 검증 자체 검사
//   node cafe_daily_publish.mjs --retry-unverified       'unverified'/'publishing' 글도 재시도 (수동 확인 후에만)
//   node cafe_daily_publish.mjs --retry-skipped          권한 없음으로 건너뛴 공지 글도 재시도 (위임 수락·부매니저 지정 후)
//
// 동작 원칙:
//   - 큐의 slotDate+slotTime(KST)이 지난 가장 빠른 '미발행' 글 1편만 게시한다 (실행 1회 = 카페당 1편).
//   - 직전 발행(lastPostedAt) 후 최소 간격(--min-gap, 기본 50분) 안에는 게시하지 않고 [GAP_WAIT] 로 끝낸다.
//   - 아직 슬롯 전이면 [WAIT], 남은 글이 없으면 [QUEUE_EMPTY], 결과 미확인 글이 남았으면 [NEEDS_CHECK] —
//     모두 브라우저를 띄우지 않고 exit 0 으로 끝난다.
//   - 카페가 아직 개설되지 않았으면 [NOT_OPENED] 로그 후 exit 0 (크래시하지 않음 — setup pack 으로 먼저 개설).
//   - 본문 입력 검증은 \u200B(\u200C\u200D), \uFEFF, \u00A0, \r, 연속 공백/개행을 정규화한 뒤
//     길이 비율 92%~108% + 앞/뒤 핵심 문구 포함으로 판정한다 (SmartEditor ONE 실측: +1.6% 오탐 대응).
//   - 게시 전에 state.json 에 'publishing' 을 먼저 저장한다 (중복 게시 방지).
//   - 실패 시 logs\err_*.png 스크린샷 + logs\diag_*.json 진단 저장.
//
// 종료 코드:
//   0 OK(발행/대기/큐소진/미개설 포함) · 1 일반 오류 · 2 로그인 필요 · 4 브라우저 실패·PROFILE_BUSY·LOCK
//   6 캡차/수동 확인 · 7 에디터/UI 셀렉터 실패 · 8 게시 결과 미확인
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   CAFE_DAILY_HOME, CAFE_DAILY_PROFILE_SAVEJEONG, CAFE_DAILY_DATA_DIR,
//   CAFE_DAILY_HEADLESS, CAFE_DAILY_CHANNEL, CAFE_DAILY_TIMEOUT_SCALE, CAFE_DAILY_LOGIN_WAIT_SEC,
//   CAFE_DAILY_MIN_GAP_MIN, CAFE_DAILY_NO_SANDBOX,
//   CAFE_DAILY_PLAYWRIGHT_DIR, CAFE_DAILY_MOCK_BROWSER, CAFE_DAILY_MOCK_SCENARIO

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
  CAPTCHA: 6,
  UI_FAILED: 7,
  UNVERIFIED: 8,
};

const HOME_DIR = process.env.CAFE_DAILY_HOME || "C:\\naver-cafe-daily";
const STATE_PATH = path.join(HOME_DIR, "state.json");
const LOG_DIR = path.join(HOME_DIR, "logs");
const DATA_DIR = process.env.CAFE_DAILY_DATA_DIR || path.join(SCRIPT_DIR, "data");

const RAW_SCALE = Number(process.env.CAFE_DAILY_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(5, Math.round(ms * SCALE));
}
function numEnv(name, def) {
  const n = Number(process.env[name] || def);
  return Number.isFinite(n) && n >= 0 ? n : def;
}
const LOGIN_WAIT_MS = T(numEnv("CAFE_DAILY_LOGIN_WAIT_SEC", 180) * 1000);
const MIN_GAP_MIN = numEnv("CAFE_DAILY_MIN_GAP_MIN", 50);
const CHROMIUM_SANDBOX = process.env.CAFE_DAILY_NO_SANDBOX !== "1";

export const SLOTS = ["19:00", "20:00", "21:00", "22:00"];

// 2026-12-24: moneysidejobnote 도 savejeong 계정으로 발행 (myungli → savejeong 매니저 위임 수락).
// 두 카페 모두 같은 savejeong 프로필을 쓴다 — 동시에 열면 프로필 잠금(PROFILE_BUSY)이 나므로 한 실행에서 순서대로 열고 닫는다.
export const SAVEJEONG_PROFILE = process.env.CAFE_DAILY_PROFILE_SAVEJEONG || "C:\\savejeong-profile";

// 게시판 이름은 naver-cafe-setup-pack(런칭팩)의 게시판 목록과 글자 하나까지 같아야
// 게시판 매칭(findMenuForBoard)이 정확히 된다. (없으면 BOARD_FALLBACK 으로 기본 게시판에 올라감)
// key/slug 는 state.cafes 키·큐 파일의 cafe 값과 같다(moneysidejobnote / savejeongins).
export const CAFES = {
  moneysidejobnote: {
    key: "moneysidejobnote",
    slug: "moneysidejobnote",
    account: "savejeong",
    profile: SAVEJEONG_PROFILE,
    queueFile: "moneysidejobnote-queue.json",
    label: "savejeong / moneysidejobnote",
    boards: [
      "공지사항·이용규칙",
      "가입인사",
      "출석체크",
      "무료 자료·템플릿",
      "부업·수익화 기록",
      "배당·주식·세금 정리",
      "엑셀·업무 자동화 Q&A",
      "추천 도구·쇼핑커넥트",
    ],
  },
  savejeongins: {
    key: "savejeongins",
    slug: "savejeongins",
    account: "savejeong",
    profile: SAVEJEONG_PROFILE,
    queueFile: "savejeongins-queue.json",
    label: "savejeong / savejeongins",
    boards: [
      "공지사항·광고/영업 금지 규칙",
      "가입인사",
      "출석체크",
      "보험금 청구·서류 체크리스트",
      "약관·용어 쉽게 읽기",
      "생활·건강·병원비 정보",
      "자유 질문방",
    ],
  },
};

// 카페 이름 별칭. 예전 이름(myungli / savejeong)도 계속 받는다.
const ALIASES = {
  moneysidejobnote: "moneysidejobnote",
  myungli: "moneysidejobnote",
  savejeongins: "savejeongins",
  savejeong: "savejeongins",
  all: "all",
};

const URLS = {
  base: "https://cafe.naver.com",
  login: "https://nid.naver.com/nidlogin.login",
};

// 런칭팩 씨앗 글 3편의 제목 (일일 글 제목과 겹치지 않는지 검사용)
const SEED_TITLES = {
  moneysidejobnote: [
    "돈 안 들이고 시작하는 부업 로드맵 — 블로그 하나로 크몽·디지털 상품까지",
    "배당금·해외주식 양도세, 엑셀 한 장으로 관리하는 5가지 팁",
    "쇼핑커넥트·제휴 링크 쓸 때 꼭 지킬 공정위 표기 기준 (2026년 6월 시행)",
  ],
  savejeongins: [
    "실손보험금 청구 전 챙길 기본 서류 — 통원·입원별로 정리했어요",
    "보험 약관에서 자주 헷갈리는 용어 5가지 — 면책·감액·고지의무·해약환급금·갱신형",
    "병원비·보장 점검, 개인이 스스로 확인하는 4단계 순서",
  ],
};

// 금소법 제22조 안전선 — savejeongins 글·제목에서 0건이어야 하는 단어
// (런칭팩 금지어 목록 + 브리프의 상담·추천·무료 점검·전화번호·카톡·오픈채팅·링크·설계사)
export const SJ_BANNED = [
  "삼성", "KB", "메리츠", "DB", "현대해상", "한화", "교보", "흥국", "DB손해",
  "신한", "농협", "롯데", "라이나", "AIA", "메트라이프", "푸르덴셜", "미래에셋",
  "전화", "카톡", "카카오톡", "오픈채팅", "텔레그램", "이메일", "상담", "견적", "가입 문의",
  "맞춤", "추천해", "연락처", "DM", "쪽지", "무조건", "100%", "보장됩니다", "비교해 드릴게요",
  "추천", "링크", "설계사", "무료 점검",
];
const SJ_COMPANY = ["삼성", "KB", "메리츠", "DB", "현대해상", "한화", "교보", "흥국", "DB손해", "신한", "농협", "롯데", "라이나", "AIA", "메트라이프", "푸르덴셜", "미래에셋"];
const PHONE_RE = /01[016789][-. ]?\d{3,4}[-. ]?\d{4}|0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}|\b\d{2,3}-\d{3,4}-\d{4}\b/;
const MSJ_BANNED = ["무조건", "확정 수익", "보장됩니다", "#내돈내산", "100% 보장", "절세 보장", "최고"];
const MSJ_BANNED_RE = /(^|\n)\s*월\s*[0-9○]+\s*만\s*원\s*(보장|확정)|확정\s*수익/;

export const DISCLOSURE_PREFIX = "이 글에는 직접 제작·판매 중인";

// ------------------------------------------------------------------ 시간 (KST 고정)

const KST_OFFSET_MS = 9 * 3600 * 1000;

function kstDateStr(ms) {
  const d = new Date(ms + KST_OFFSET_MS);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}
function kstDateTimeStr(ms) {
  const d = new Date(ms + KST_OFFSET_MS);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
export function slotDueMs(post) {
  // slotDate=YYYY-MM-DD, slotTime=HH:MM (KST)
  return Date.parse(`${post.slotDate}T${post.slotTime}:00+09:00`);
}
export function parseNowArg(s) {
  if (s === undefined || s === null || s === "") return Date.now();
  const str = String(s).trim();
  // offset/Z 가 있는 ISO 는 그대로, 없으면 KST 로 해석
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    const t = Date.parse(str);
    if (!Number.isFinite(t)) throw new StageError("args", "--now 형식 오류: " + s, EXIT.ERROR);
    return t;
  }
  let t = Date.parse(str.replace(" ", "T") + ":00+09:00");
  if (!Number.isFinite(t)) t = Date.parse(str.replace(" ", "T") + "+09:00");
  if (!Number.isFinite(t)) throw new StageError("args", "--now 형식 오류: " + s + " (예: \"2026-12-23 19:05\")", EXIT.ERROR);
  return t;
}

// ------------------------------------------------------------------ 로그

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
    retryUnverified: false,
    retrySkipped: false,
    now: null,
    minGapMin: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--cafe") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--cafe 뒤에 moneysidejobnote | savejeongins | all 이 필요합니다.", EXIT.ERROR);
      opts.cafeTokens.push(v);
    } else if (a.startsWith("--cafe=")) {
      opts.cafeTokens.push(a.slice("--cafe=".length));
    } else if (a === "--now") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--now 뒤에 시각이 필요합니다. 예: \"2026-12-23 19:05\"", EXIT.ERROR);
      opts.now = v;
    } else if (a.startsWith("--now=")) {
      opts.now = a.slice("--now=".length);
    } else if (a === "--min-gap") {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v < 0) throw new StageError("args", "--min-gap 뒤에 분(숫자)이 필요합니다.", EXIT.ERROR);
      opts.minGapMin = v;
    } else if (a === "--selftest") opts.selftest = true;
    else if (a === "--plan") opts.plan = true;
    else if (a === "--retry-unverified") opts.retryUnverified = true;
    else if (a === "--retry-skipped") opts.retrySkipped = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new StageError("args", "알 수 없는 인자: " + a, EXIT.ERROR);
  }
  return opts;
}

export function resolveCafeKeys(tokens) {
  const keys = [];
  const list = tokens && tokens.length ? tokens : ["all"];
  for (const t of list) {
    const k = ALIASES[String(t).toLowerCase()];
    if (!k) throw new StageError("args", `알 수 없는 카페 이름: ${t} (moneysidejobnote | savejeongins | all)`, EXIT.ERROR);
    if (k === "all") {
      for (const x of ["moneysidejobnote", "savejeongins"]) if (!keys.includes(x)) keys.push(x);
    } else if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}

// ------------------------------------------------------------------ 큐 / 상태

export function loadQueue(cafe) {
  const p = path.join(DATA_DIR, cafe.queueFile);
  if (!fs.existsSync(p)) throw new StageError("data", "큐 파일이 없습니다: " + p + " (setup_cafe_daily.ps1 을 다시 실행해 주세요)", EXIT.ERROR);
  const q = JSON.parse(fs.readFileSync(p, "utf8"));
  if (!q || !Array.isArray(q.posts)) throw new StageError("data", "큐 파일 형식 오류: " + p, EXIT.ERROR);
  return q;
}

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

export function ensureCafeState(state, queue) {
  const slug = queue.cafe;
  if (!state.cafes[slug]) {
    state.cafes[slug] = { slug, account: queue.account, cafeId: null, lastPostedAt: null, posts: {} };
  }
  const cs = state.cafes[slug];
  if (!cs.posts) cs.posts = {};
  if (cs.lastPostedAt === undefined) cs.lastPostedAt = null;
  // 계정이 바뀌어도(2026-12-24 moneysidejobnote: myungli → savejeong) 상태 기록만 새 계정으로 맞춘다. 글 기록·시각은 그대로.
  if (queue.account && cs.account !== queue.account) cs.account = queue.account;
  for (const p of queue.posts) {
    if (!cs.posts[p.id]) cs.posts[p.id] = { status: "pending", attempts: 0 };
  }
  return cs;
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
          `LOCKED: 다른 cafe_daily_publish.mjs 실행이 진행 중입니다(run.lock, ${Math.round(age / 1000)}초 전). 열린 실행 창을 닫고 15분 뒤 다시 시도해 주세요.`,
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

function markAttempting(state, slug, postId, post) {
  const rec = state.cafes[slug].posts[postId];
  rec.status = "attempting";
  rec.attempts = (rec.attempts || 0) + 1;
  rec.attemptingAt = nowIso();
  rec.slotDate = post.slotDate;
  rec.slotTime = post.slotTime;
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
// 관리자(매니저·스탭) 전용 게시판에 쓸 권한이 아직 없어 건너뛴 글.
// 자동으로 다시 시도하지 않고 다음 글로 넘어간다. 권한이 생긴 뒤 --retry-skipped 로 다시 시도.
function markSkipped(state, slug, postId, reason, extra = {}) {
  const rec = state.cafes[slug].posts[postId];
  rec.status = "skipped_permission";
  rec.lastError = null;
  rec.skipReason = String(reason || "manager-only-board").slice(0, 200);
  rec.skippedAt = nowIso();
  Object.assign(rec, extra);
  saveState(state);
}
function markPosted(state, slug, postId, info, postedAtMs) {
  const rec = state.cafes[slug].posts[postId];
  rec.status = "posted";
  rec.postedAt = new Date(postedAtMs).toISOString();
  rec.articleUrl = info.articleUrl || null;
  rec.boardUsed = info.boardUsed || null;
  rec.boardFallback = !!info.boardFallback;
  rec.lastError = null;
  const cs = state.cafes[slug];
  cs.lastPostedAt = new Date(postedAtMs).toISOString();
  saveState(state);
}

// ------------------------------------------------------------------ 순수 텍스트/판별 함수

export function normText(s) {
  return String(s || "")
    .replace(/[\s·・._\-\[\]()（）{}:：/|]/g, "")
    .toLowerCase();
}

// 공지·운영규칙 등 운영진(매니저·스탭)만 쓸 수 있는 게시판인지 보수적으로 판별한다.
// savejeong 이 아직 moneysidejobnote 의 매니저가 아니어도(위임 유예 14일) 일반 게시판 글은 그대로 올라가고,
// 이런 게시판 글만 다른 게시판으로 옮기지 않고 건너뛴다.
export function isManagerOnlyBoard(name) {
  const t = normBoardName(name);
  if (!t) return false;
  if (/^(공지|필독|운영규칙|이용규칙|카페규칙)/.test(t)) return true;
  return /공지사항|운영규칙|이용규칙|광고\/영업금지|영업금지/.test(t);
}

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

// cafe.naver.com 은 euc-kr HTML 을 준다 → utf-8/euc-kr 이중 디코딩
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

// ------------------------------------------------------------------ 본문 입력 검증 (SmartEditor ONE 실측 대응)

// SmartEditor ONE 이 붙이는 \u200B(제로폭 공백), \uFEFF(BOM), \u00A0(nbsp), \r, 연속 공백/개행을 정규화.
export function normalizeEditorText(s) {
  return String(s == null ? "" : s)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200B\u200C\u200D\u2060\uFEFF]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t\u3000]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
export function compactLen(s) {
  return normalizeEditorText(s).replace(/\s+/g, "").length;
}

// 본문 입력 검증:
//   - 정규화 후 공백 제외 길이 비율 92% ~ 108% 허용 (실측 +1.6% 같은 줄바꿈·제로폭 문자 차이 흡수)
//   - 앞 28자(핵심 문구)가 앞쪽 88자 안에, 뒤 20자(핵심 문구)가 뒤쪽 80자 안에 포함되는지 확인
export function bodyVerify(actual, expected) {
  const a = normalizeEditorText(actual).replace(/\s+/g, "");
  const e = normalizeEditorText(expected).replace(/\s+/g, "");
  const ratio = a.length / Math.max(1, e.length);
  const nHead = Math.min(28, e.length);
  const nTail = Math.min(20, e.length);
  const headNeedle = e.slice(0, nHead);
  const tailNeedle = e.slice(-nTail);
  const headOk = headNeedle.length > 0 && a.slice(0, nHead + 60).includes(headNeedle);
  const tailOk = tailNeedle.length > 0 && a.slice(-(nTail + 60)).includes(tailNeedle);
  const ok = a.length > 0 && ratio >= 0.92 && ratio <= 1.08 && headOk && tailOk;
  return { ok, ratio: Math.round(ratio * 1000) / 1000, len: a.length, expectedLen: e.length, headOk, tailOk };
}

// 글 하나의 다음 동작 결정 (순수 함수)
//   pending / failed / attempting -> attempt
//   posted                         -> skip
//   unverified / publishing        -> skip-unverified (--retry-unverified 면 attempt)
export function postDecision(rec, opts = {}) {
  if (!rec) return "attempt";
  if (rec.status === "posted") return "skip";
  if ((rec.status === "unverified" || rec.status === "publishing") && !opts.retryUnverified) return "skip-unverified";
  if (rec.status === "skipped_permission" && !opts.retrySkipped) return "skip-permission";
  return "attempt";
}

// 다음에 게시할 1편을 고른다 (순수 함수 — selftest/mock 대상)
//  반환 kind: due | wait | gap | queue_empty | needs_check
export function pickNextPost(queue, state, nowMs, opts = {}) {
  const slug = queue.cafe;
  const cs = (state && state.cafes && state.cafes[slug]) || null;
  const recs = (cs && cs.posts) || {};
  const minGapMin = opts.minGapMin == null ? MIN_GAP_MIN : opts.minGapMin;
  const minGapMs = minGapMin * 60000;
  const retryUnverified = !!opts.retryUnverified;
  const retrySkipped = !!opts.retrySkipped;
  const list = [...queue.posts].sort((x, y) => slotDueMs(x) - slotDueMs(y) || (x.id < y.id ? -1 : 1));
  let due = null;
  let next = null;
  const blocked = [];
  let remaining = 0;
  let posted = 0;
  let skipped = 0;
  for (const p of list) {
    const rec = recs[p.id] || { status: "pending" };
    const decision = postDecision(rec, { retryUnverified, retrySkipped });
    if (decision === "skip") {
      posted++;
      continue;
    }
    if (decision === "skip-unverified") {
      blocked.push(p);
      continue;
    }
    if (decision === "skip-permission") {
      skipped++;
      continue;
    }
    remaining++;
    const t = slotDueMs(p);
    if (t <= nowMs) {
      if (!due) due = p;
    } else if (!next) {
      next = p;
    }
  }
  if (remaining === 0) {
    if (blocked.length) return { kind: "needs_check", blocked: blocked.map((p) => p.id), posted, skipped, remaining: 0 };
    return { kind: "queue_empty", posted, skipped, remaining: 0 };
  }
  if (!due) {
    return {
      kind: "wait",
      next: next
        ? {
            id: next.id,
            slotDate: next.slotDate,
            slotTime: next.slotTime,
            dueAt: new Date(slotDueMs(next)).toISOString(),
            waitMin: Math.max(1, Math.ceil((slotDueMs(next) - nowMs) / 60000)),
          }
        : null,
      posted,
      remaining,
      blocked: blocked.length,
      skipped,
    };
  }
  const lastMs = cs && cs.lastPostedAt ? Date.parse(cs.lastPostedAt) : NaN;
  if (Number.isFinite(lastMs) && nowMs >= lastMs && nowMs - lastMs < minGapMs) {
    return {
      kind: "gap",
      post: due,
      waitMin: Math.max(1, Math.ceil((lastMs + minGapMs - nowMs) / 60000)),
      lastPostedAt: cs.lastPostedAt,
      gapMin: Math.round(minGapMin),
    };
  }
  return { kind: "due", post: due, posted, remaining, blocked: blocked.length, skipped };
}

// ------------------------------------------------------------------ 브라우저 로딩 / 실행

async function loadChromium() {
  if (process.env.CAFE_DAILY_MOCK_BROWSER) {
    const mod = await import(pathToFileURL(path.resolve(process.env.CAFE_DAILY_MOCK_BROWSER)).href);
    const c = mod.chromium || (mod.default && mod.default.chromium) || mod.default;
    if (!c) throw new StageError("browser", "mock 브라우저 모듈에 chromium 이 없습니다.", EXIT.ERROR);
    return c;
  }
  const dirs = [
    process.env.CAFE_DAILY_PLAYWRIGHT_DIR,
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
    "playwright-core 를 찾지 못했습니다. setup_cafe_daily.ps1 로 설치하거나 C:\\myungli-publisher\\node_modules 를 재사용해 주세요.",
    EXIT.BROWSER
  );
}

// Windows: 프로필을 쥐고 있는 chrome.exe 가 있으면 미리 PROFILE_BUSY 로 멈춘다.
function profileOwnerWin(profileDir) {
  if (process.platform !== "win32") return false;
  if (process.env.CAFE_DAILY_MOCK_BROWSER) return false;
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

// 한 실행에서 두 카페가 같은 프로필(C:\savejeong-profile)을 연달아 쓴다.
// 앞 카페의 Chrome(context.close)이 프로필을 완전히 놓을 때까지 잠깐 기다렸다가 다음 카페를 연다(프로필 잠금 충돌 방지).
async function waitForProfileRelease(profileDir, timeoutMs) {
  const deadline = Date.now() + (timeoutMs == null ? T(15000) : timeoutMs);
  for (;;) {
    if (!profileOwnerWin(profileDir)) return true;
    if (Date.now() >= deadline) return false;
    await sleep(600);
  }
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
  const headless = process.env.CAFE_DAILY_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "CAFE_DAILY_CHANNEL")) primary = process.env.CAFE_DAILY_CHANNEL || "";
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
            return { frame, locator: loc, selector: sel };
          }
        } catch (e) {}
      }
    }
    if (timeoutMs <= 0 || Date.now() >= deadline) return null;
    await sleep(pollMs);
  }
}

async function pageText(page) {
  const parts = [];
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

// 진단용: contenteditable / SmartEditor ONE 후보 요소(class·rect·offscreen·text 샘플)와 activeElement(IFRAME 이면 iframe 정보까지).
// 실패가 또 나면 diag_*.json 의 editableInfo 만 보고 "어느 요소를 본문으로 잡았는지"를 한 번에 알 수 있다.
async function collectEditableInfo(page) {
  const out = [];
  for (const frame of allFrames(page)) {
    try {
      const info = await frame.evaluate(function collectEditableInFrame() {
        const nodes = Array.from(
          document.querySelectorAll("[contenteditable='true'], iframe, .se-component.se-text, .se-text-paragraph, .se-placeholder")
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
    for (const frame of allFrames(page)) {
      try {
        const btns = await frame.locator("button, a[role='button'], input[type='submit']").all();
        for (const b of btns.slice(0, 80)) {
          const t = String((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim().slice(0, 60);
          if (t) buttons.push(t);
        }
      } catch (e) {}
    }
    diag.buttons = [...new Set(buttons)].slice(0, 60);
    diag.textSample = String(await pageText(page)).slice(0, 4000);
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
  const looksOurCafe = new RegExp("cafe\\.naver\\.com/(ca-fe/)?(f-e/cafes/\\d+|" + slug + ")([/?#]|$)", "i").test(finalUrl);
  if (status >= 200 && status < 400 && looksOurCafe && text.trim().length > 0) {
    return { exists: true, status, finalUrl, cafeId: null, uncertain: true };
  }
  return { exists: false, status, finalUrl, reason: "no-cafe-signal", uncertain: true };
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
//   · 제목: textarea[placeholder="제목을 입력해주세요"]
//   · 본문 문단: `.se-component.se-text .se-text-paragraph` (접두사 없이). 빈 본문은 그 안 `.se-placeholder`("내용을 입력해주세요").
//   · 입력: 문단을 클릭하면 1px about:blank <iframe> 의 <body contenteditable="true"> 로 포커스가 옮겨가고 그때 keyboard.insertText / Control+V 가 본문에 들어간다.
//   · 함정: 화면 밖 div[contenteditable="true"] (rect x = -9999) → 절대 클릭·읽기·포커스 판정에 쓰지 않는다.
//   · 읽기: `.se-component.se-text .se-text-paragraph` 들만 \n 으로 합친다(document.body.innerText 폴백 금지).
const SMART_ONE_COMPONENT = ".se-component.se-text";
const SMART_ONE_PARA = ".se-component.se-text .se-text-paragraph";
const SMART_ONE_PARA_LOOSE = ".se-text-paragraph";
const SMART_ONE_PLACEHOLDER = ".se-placeholder";
const SMART_ONE_PLACEHOLDER_TEXT = "내용을 입력해주세요";
const SMART_ONE_BLIND_TEXTS = [SMART_ONE_PLACEHOLDER_TEXT, "본문 컴포넌트 빈 줄"];
// 2026-12-23 16:23 실제 진단(diag_editor_savejeongins_notice_20261223-162312.json — hasBody:false, bodySelector:null) 원인:
//   SmartEditor ONE 은 **모든 컴포넌트 래퍼**에 data-a11y-title 를 붙인다(제목="제목", 본문="본문", 구분선="구분선" …).
//   값 없는 `[data-a11y-title]` 로 제목을 제외하니 본문 문단(.se-text-paragraph)·placeholder 의 조상 `[data-a11y-title="본문"]` 까지
//   전부 "제목 영역"으로 걸러져 findSmartOneBody 가 null → findEditor 40초 타임아웃(hasBody:false, bodySelector:null)이 났다.
//   → 제목만 제외하도록 값이 '제목' 인 것만 매칭한다(readSmartOneBody·getFocusInfo 의 TITLE 도 같은 문자열).
const SMART_ONE_TITLE_EXCLUDE = ".se-documentTitle, .se-component.se-documentTitle, .se-title-text, [data-a11y-title='제목'], .se-title";
const SMART_ONE_EDITABLE = ".se-component.se-text [contenteditable='true']";
const SMART_ONE_OFFSCREEN_X = -1000;
const SMART_ONE_PARA_CANDIDATES = [SMART_ONE_PARA, SMART_ONE_PARA_LOOSE];

// 에디터 본문 셀렉터 우선순위(selftest 가드용). 1순위는 .se-main-container 없는 SmartEditor ONE 문단.
const EDITOR_BODY_SELECTORS = [
  SMART_ONE_PARA,
  SMART_ONE_PARA_LOOSE,
  SMART_ONE_EDITABLE,
  ".se2_inputarea[contenteditable='true']",
  ".se-editable[contenteditable='true']",
  ".CafeEditor [contenteditable='true']",
  ".se-module-text [contenteditable='true']",
];

export const SMART_ONE_SELECTORS = {
  component: SMART_ONE_COMPONENT,
  bodyParagraphs: SMART_ONE_PARA,
  bodyParagraphsLoose: SMART_ONE_PARA_LOOSE,
  bodyEditableFallback: SMART_ONE_EDITABLE,
  placeholder: SMART_ONE_PLACEHOLDER,
  placeholderText: SMART_ONE_PLACEHOLDER_TEXT,
  titleExclude: SMART_ONE_TITLE_EXCLUDE,
  offscreenX: SMART_ONE_OFFSCREEN_X,
};

// placeholder / 스크린리더 안내 문구는 본문 내용이 아니다.
export function cleanSmartOneText(s) {
  let t = String(s == null ? "" : s);
  for (const blind of SMART_ONE_BLIND_TEXTS) t = t.split(blind).join("");
  return t;
}

// rect 가 화면 밖(x < -1000, 예: rect[-9999,0,17,889] 함정)이거나 크기가 0 이면 쓸 수 없는 요소.
export function isOffscreenRect(rect) {
  if (!rect) return true;
  const x = Number(rect.x != null ? rect.x : rect[0]);
  const w = Number(rect.width != null ? rect.width : rect[2]);
  const h = Number(rect.height != null ? rect.height : rect[3]);
  if (!Number.isFinite(x) || x < SMART_ONE_OFFSCREEN_X) return true;
  if (!Number.isFinite(w) || w <= 0) return true;
  if (!Number.isFinite(h) || h <= 0) return true;
  return false;
}

// 클릭 뒤 포커스가 "본문"에 들어갔는지 판정(제목 textarea·오프스크린 함정은 본문으로 치지 않는다).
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
    return true;
  }
}

async function anySmartOneInPage(page) {
  for (const frame of allFrames(page)) {
    for (const sel of [SMART_ONE_COMPONENT, ".se-text-paragraph", SMART_ONE_PLACEHOLDER]) {
      try {
        if ((await frame.locator(sel).count()) > 0) return true;
      } catch (e) {}
    }
  }
  return false;
}

async function findSmartOneBody(page) {
  for (const frame of allFrames(page)) {
    const hasSeOne =
      (await countOf(frame.locator(SMART_ONE_COMPONENT))) > 0 ||
      (await countOf(frame.locator(".se-text-paragraph"))) > 0 ||
      (await countOf(frame.locator(SMART_ONE_PLACEHOLDER))) > 0;
    if (!hasSeOne) continue;

    for (const sel of SMART_ONE_PARA_CANDIDATES) {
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
        if (await isInsideSelector(p, SMART_ONE_TITLE_EXCLUDE)) continue;
        lastIdx = i;
        const hasPh = (await countOf(p.locator(SMART_ONE_PLACEHOLDER))) > 0;
        if (hasPh) {
          pickIdx = i;
          break;
        }
      }
      if (pickIdx < 0) pickIdx = lastIdx;
      if (pickIdx < 0) continue;
      return { frame, locator: all.nth(pickIdx), selector: sel, kind: "se-one", parasSel: sel, paraCount: n, pickIdx };
    }

    // 문단이 없으면 .se-component.se-text 안 contenteditable — 제목 영역·오프스크린(-9999) 제외
    {
      let ce = null;
      try {
        ce = frame.locator(SMART_ONE_EDITABLE);
      } catch (e) {}
      const cn = ce ? await countOf(ce) : 0;
      for (let i = 0; i < cn; i++) {
        const el = ce.nth(i);
        if (!(await isUsableOnScreen(el))) continue;
        if (await isInsideSelector(el, SMART_ONE_TITLE_EXCLUDE)) continue;
        return { frame, locator: el, selector: SMART_ONE_EDITABLE, kind: "se-one-editable", parasSel: null, paraCount: 0, pickIdx: i };
      }
    }

    for (const phSel of [`${SMART_ONE_COMPONENT} ${SMART_ONE_PLACEHOLDER}`, SMART_ONE_PLACEHOLDER]) {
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
        if (await isInsideSelector(el, SMART_ONE_TITLE_EXCLUDE)) continue;
        let own = "";
        try {
          own = String((await el.innerText({ timeout: T(1500) })) || "").replace(/\s+/g, " ").trim();
        } catch (e) {}
        if (own && own !== SMART_ONE_PLACEHOLDER_TEXT) continue;
        return { frame, locator: el, selector: phSel, kind: "se-one-placeholder", parasSel: SMART_ONE_PARA, paraCount: 0, pickIdx: -1 };
      }
    }
  }
  return null;
}

const EDITOR_LEGACY_BODY_SELECTORS = EDITOR_BODY_SELECTORS.slice(3);

async function findEditor(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const title = await findFirstVisible(page, EDITOR_TITLE_SELECTORS);
    let body = await findSmartOneBody(page);
    if (!body && !(await anySmartOneInPage(page))) {
      const legacy = await findFirstVisible(page, EDITOR_LEGACY_BODY_SELECTORS, { exclude: SMART_ONE_TITLE_EXCLUDE });
      if (legacy) body = { ...legacy, kind: "legacy" };
    }
    if (title && body) return { title, body };
    if (Date.now() >= deadline) return { title, body };
    await sleep(T(700));
  }
}

// SmartEditor ONE 본문 문단(.se-component.se-text .se-text-paragraph)만 읽는다 — GNB/툴바·placeholder·오프스크린 제외.
//  · .se-placeholder 가 붙은 빈 문단은 "" 로, a11y 문구("본문 컴포넌트 빈 줄")는 지운다(본문에 우연히 "내용을 입력해주세요"가 있어도 placeholder 문단이 아니면 지우지 않는다).
//  · 페이지 전체 document.body.innerText 나 숨은 iframe 입력 버퍼 글자는 본문 확인에 쓰지 않는다(반영 전 버퍼를 거짓 성공으로 읽지 않도록).
async function readSmartOneBody(frame) {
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
  if (body.kind === "se-one" || body.kind === "se-one-placeholder") {
    const t = await readSmartOneBody(frame);
    return t === null ? "" : t;
  }
  if (body.kind === "se-one-editable") {
    const t = await readSmartOneBody(frame);
    if (t !== null) return t;
    try {
      return cleanSmartOneText(String((await body.locator.innerText({ timeout: T(3000) })) || ""));
    } catch (e) {
      return "";
    }
  }
  const seOne = await readSmartOneBody(frame);
  if (seOne !== null) return seOne;
  try {
    const t = await body.locator.innerText({ timeout: T(3000) });
    return String(t || "");
  } catch (e) {
    return "";
  }
}

// 포커스 상태: top document activeElement + (IFRAME 이면) 그 안 activeElement/body contenteditable.
async function getFocusInfo(frame) {
  if (!frame) return { ok: false, bodyFocused: false, isTitle: false };
  try {
    const ae = await frame.evaluate(function editorActiveElementInfo() {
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
    if (!ae || !ae.ok) return { ok: false, bodyFocused: false, isTitle: false, active: ae };
    return { ...ae, bodyFocused: isEditorFocusOk(ae) };
  } catch (e) {
    return { ok: false, bodyFocused: false, isTitle: false };
  }
}

async function isBodyFocused(frame) {
  const info = await getFocusInfo(frame);
  return !!info.bodyFocused;
}

async function ensureBodyFocus(page, body) {
  if (!body || !body.locator) return { focused: false, info: null, clicked: false };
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
  let clicked = await clickOnce(body.locator, 8000);
  if (!clicked) {
    // 임시저장 글이 있거나 placeholder 가 사라져 이전 locator 가 stale 해진 경우 → 다시 찾는다.
    try {
      const again = await findSmartOneBody(page);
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
  let info = await getFocusInfo(body.frame);
  if (info.bodyFocused) return { focused: true, info, clicked };
  // placeholder("내용을 입력해주세요")를 직접 클릭
  try {
    if (body.frame && body.frame.locator) {
      const ph = body.frame.locator(`${SMART_ONE_COMPONENT} ${SMART_ONE_PLACEHOLDER}`).first();
      if ((await countOf(ph)) > 0 && (await isUsableOnScreen(ph))) {
        await ph.click({ timeout: T(5000) }).catch(() => {});
        await sleep(T(250));
        info = await getFocusInfo(body.frame);
        if (info.bodyFocused) return { focused: true, info, clicked: true };
      }
    }
  } catch (e) {}
  try {
    await body.locator.click({ timeout: T(5000), force: true });
  } catch (e) {}
  await sleep(T(300));
  info = await getFocusInfo(body.frame);
  return { focused: !!info.bodyFocused, info, clicked };
}

// 본문 비우기 — 본문 포커스(숨은 iframe contenteditable)가 확인된 뒤에만 Control+A → Backspace(→Delete).
// 제목 textarea 포커스(isTitle)이거나 본문 포커스가 확인되지 않으면 단축키를 절대 누르지 않는다.
// 누른 뒤 실제로 비었는지 다시 읽어 cleared 를 정확히 돌려준다(못 비웠으면 false).
async function clearEditorBody(page, body) {
  const f = await ensureBodyFocus(page, body);
  let info = f.info;
  const before = compactLen(await readEditorBody(body));
  if (!before) return { cleared: false, beforeLen: 0, afterLen: 0, info };
  if (!info || !info.bodyFocused || info.isTitle) return { cleared: false, beforeLen: before, afterLen: before, info, skipped: "focus-not-in-body" };
  // 단축키를 누르기 직전에 포커스를 한 번 더 확인한다(그 사이 제목 textarea 로 포커스가 이동한 경우 방지).
  info = await getFocusInfo(body.frame);
  if (!info || !info.bodyFocused || info.isTitle) return { cleared: false, beforeLen: before, afterLen: before, info, skipped: "focus-changed-before-clear" };
  try {
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await sleep(T(200));
    let after = compactLen(await readEditorBody(body));
    if (after > 0) {
      info = await getFocusInfo(body.frame);
      if (info.bodyFocused && !info.isTitle) {
        await page.keyboard.press("Delete");
        await sleep(T(200));
        after = compactLen(await readEditorBody(body));
      }
    }
    return { cleared: after === 0, beforeLen: before, afterLen: after, info, skipped: after === 0 ? null : "not-empty-after-clear" };
  } catch (e) {
    return { cleared: false, beforeLen: before, afterLen: before, info, skipped: "clear-error" };
  }
}

async function setEditorBody(page, body, text) {
  const verify = async () => bodyVerify(await readEditorBody(body), text);
  const fail = (reason, info, extra) => ({
    ok: false,
    method: "none",
    len: 0,
    expectedLen: compactLen(text),
    ratio: 0,
    headOk: false,
    tailOk: false,
    focusOk: false,
    focus: info || null,
    pasteErr: reason,
    ...(extra || {}),
  });

  // 포커스 + 기존 내용 비우기 (모든 시도 전에 매번 비운다 → 폴백이 겹쳐 본문이 중복되는 것 방지)
  const clr0 = await clearEditorBody(page, body);
  let info = clr0.info || (await getFocusInfo(body.frame));
  if (!info.bodyFocused) {
    const f1 = await ensureBodyFocus(page, body);
    info = f1.info || (await getFocusInfo(body.frame));
  }
  if (!info || !info.bodyFocused) return fail("editor-focus-failed", info, { cleared: !!clr0.cleared });
  // 기존 본문이 있는데 지우지 못했으면 입력하지 않는다(옛 본문 + 새 본문이 합쳐지는 것 방지).
  if (clr0.beforeLen > 0 && !clr0.cleared) {
    return fail("clear-failed", info, { cleared: false, beforeLen: clr0.beforeLen, afterLen: clr0.afterLen, skipped: clr0.skipped || null });
  }

  // 1) 클립보드 붙여넣기 (SmartEditor 가 문단으로 인식)
  let pasteErr = null;
  try {
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    await sleep(T(200));
    await page.keyboard.press("Control+V");
    await sleep(T(900));
    const v = await verify();
    if (v.ok) return { ok: true, method: "paste", len: v.len, expectedLen: v.expectedLen, ratio: v.ratio };
  } catch (e) {
    pasteErr = shortErr(e);
  }

  // 2) insertText 폴백 (매번 비우고, 본문 포커스·비움 확인 후에만)
  try {
    const c2 = await clearEditorBody(page, body);
    const f2 = await getFocusInfo(body.frame);
    if (f2.bodyFocused && !(c2.beforeLen > 0 && !c2.cleared)) {
      await page.keyboard.insertText(text);
      await sleep(T(600));
      const v = await verify();
      if (v.ok) return { ok: true, method: "insertText", len: v.len, expectedLen: v.expectedLen, ratio: v.ratio };
    }
  } catch (e) {}

  // 3) 줄 단위 타이핑 폴백 (느리지만 확실)
  try {
    const c3 = await clearEditorBody(page, body);
    const f3 = await getFocusInfo(body.frame);
    if (f3.bodyFocused && !(c3.beforeLen > 0 && !c3.cleared)) {
      const lines = String(text).split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) await page.keyboard.insertText(lines[i]);
        if (i < lines.length - 1) await page.keyboard.press("Enter");
      }
    }
    await sleep(T(800));
    const v = await verify();
    if (v.ok) return { ok: true, method: "lines", len: v.len, expectedLen: v.expectedLen, ratio: v.ratio };
    return { ok: false, method: "lines", len: v.len, expectedLen: v.expectedLen, ratio: v.ratio, headOk: v.headOk, tailOk: v.tailOk, pasteErr };
  } catch (e) {
    return { ok: false, method: "none", len: 0, expectedLen: compactLen(text), ratio: 0, pasteErr: pasteErr || shortErr(e) };
  }
}

// 글쓰기 화면의 게시판 선택 버튼 읽기 — 실측 버튼: aria-label/text 가 "<게시판>선택됨".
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
//  · 다르면 게시판 버튼을 한 번 클릭하고(토글이라 두 번 누르면 닫힘) 목록에서 목표 게시판을 클릭.
//  · 목록에 없으면(아직 게시판을 만들지 않음) 현재 선택된 게시판 이름을 돌려줘 BOARD_FALLBACK 으로 안전 등록한다.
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

async function clickPublish(page) {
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
    if (modalSeen && Date.now() - started > T(6000)) {
      return { status: "posted", articleUrl: extractArticleUrlFromUrl(safeUrl(page)), modalSeen };
    }
  }
  return { status: "timeout", modalSeen };
}

let dialogLog = [];

async function postOneArticle(context, page, cafe, queue, post, cs, state, nowMs, cafeId) {
  const slug = queue.cafe;
  const rec = markAttempting(state, slug, post.id, post);
  info(`[글쓰기] ${post.id} "${post.title}" (${rec.attempts}회차) — 목표 게시판: ${post.board} (${post.format})`);

  // 1) 게시판(메뉴) 수집
  const menus = await gatherMenusWithRetry(page, cafeId, slug, 4);
  if (!menus.length) {
    const diag = await dumpDiagnostics(page, `nomenu_${slug}_${post.id}`, { stage: "menus-not-found", cafeId });
    markFailed(state, slug, post.id, "menus-not-found");
    throw new StageError("post", "카페 게시판(메뉴) 목록을 찾지 못했습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }
  const pickMenu = findMenuForBoard(menus, post.board, { keepDefaultBoardIfMissing: true });
  const managerOnlyBoard = isManagerOnlyBoard(post.board);
  if (managerOnlyBoard && (!pickMenu.menu || pickMenu.fallback)) {
    warn(
      `[SKIP_MANAGER_ONLY] '${post.board}' 는 공지·운영진 전용 게시판입니다. 지금 계정(${cafe.account}, 프로필 ${cafe.profile})에게 이 게시판이 보이지 않아 ` +
        `다른 게시판으로 옮기지 않고 이 글(${post.id})은 건너뜁니다. (moneysidejobnote 매니저 위임 수락·부매니저 지정 후 --retry-skipped 로 다시 시도)`
    );
    markSkipped(state, slug, post.id, "manager-only-board-unavailable", { board: post.board, account: cafe.account });
    return { status: "skipped", postId: post.id, slotDate: post.slotDate, slotTime: post.slotTime, board: post.board, reason: "manager-only-board-unavailable" };
  }
  if (!pickMenu.menu) {
    const diag = await dumpDiagnostics(page, `noboard_${slug}_${post.id}`, { stage: "board-not-found", menus });
    markFailed(state, slug, post.id, "board-not-found");
    throw new StageError("post", "글을 올릴 게시판을 정하지 못했습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
  }
  const boardUsed = pickMenu.menu.text;
  const boardFallback = pickMenu.fallback;
  if (boardFallback) {
    warn(
      `BOARD_FALLBACK: '${post.board}' 게시판이 아직 없어 사용 가능한 게시판 '${boardUsed}'(menuId=${pickMenu.menu.menuId}) 에 올립니다. ` +
        `(keepDefaultBoardIfMissing=true — 나중에 게시판을 만들고 옮겨 주세요)`
    );
  } else {
    info(`게시판 매칭: '${post.board}' → '${boardUsed}' (menuId=${pickMenu.menu.menuId}, ${pickMenu.reason})`);
  }

  // 2) 글쓰기 화면으로 이동
  const writeUrl = `${URLS.base}/ca-fe/cafes/${cafeId}/menus/${pickMenu.menu.menuId}/articles/write`;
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
  if ((resp && typeof resp.status === "function" && resp.status() === 404) || /글쓰기\s*(오류|권한)|권한이\s*없습니다|접근할\s*수\s*없습니다/.test(await pageText(page))) {
    const diag = await dumpDiagnostics(page, `writeerr_${slug}_${post.id}`, { stage: "write-page-error", writeUrl, account: cafe.account, profile: cafe.profile, managerOnlyBoard });
    if (managerOnlyBoard) {
      warn(`[SKIP_MANAGER_ONLY] '${post.board}' 글쓰기 화면이 지금 계정(${cafe.account})에게 열리지 않습니다(권한 안내). 다른 게시판으로 옮기지 않고 이 글(${post.id})은 건너뜁니다. 진단: ${diag.diagPath}`);
      markSkipped(state, slug, post.id, "manager-only-write-denied", { board: post.board, account: cafe.account });
      return { status: "skipped", postId: post.id, slotDate: post.slotDate, slotTime: post.slotTime, board: post.board, reason: "manager-only-write-denied" };
    }
    markFailed(state, slug, post.id, "write-page-error");
    throw new StageError(
      "post",
      `글쓰기 화면에서 오류/권한 안내가 나왔습니다(계정 ${cafe.account}, 프로필 ${cafe.profile}). 이 카페에서 '${cafe.account}' 가 멤버이고 글쓰기 권한(매니저 위임 수락·부매니저·등업 등)이 있는지 확인해 주세요. 진단: ` + diag.diagPath,
      EXIT.UI_FAILED
    );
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

  // 3-b) 게시판 선택 확인 — 글쓰기 화면 게시판 버튼(실측: '자유게시판선택됨')이 목표 게시판인지 확인.
  //      다르면 게시판 버튼을 눌러 목표 게시판을 클릭하고, 목록에 없으면 현재 게시판으로 안전 등록(BOARD_FALLBACK).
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
    const tv = String((await ed.title.locator.inputValue({ timeout: T(2000) }).catch(() => "")) || "");
    if (tv && normText(tv) !== normText(post.title)) {
      await ed.title.locator.fill(post.title, { timeout: T(8000) });
    }
  } catch (e) {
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

  // 5) 본문 입력 (붙여넣기 → insertText → 줄 타이핑 폴백, 정규화 후 92~108% + 앞/뒤 문구 검증)
  const bodyRes = await setEditorBody(page, ed.body, post.body);
  // 제목 보호: 본문 입력 중 단축키(Control+A/Backspace 등)로 제목이 바뀌지 않았는지 확인하고, 바뀌었으면 다시 입력한다.
  try {
    const tv2 = String((await ed.title.locator.inputValue({ timeout: T(2000) }).catch(() => "")) || "");
    if (tv2 && normText(tv2) !== normText(post.title)) {
      warn(`본문 입력 중 제목이 바뀌어 다시 입력합니다: "${tv2.slice(0, 40)}"`);
      await ed.title.locator.fill(post.title, { timeout: T(8000) }).catch(() => {});
    }
  } catch (e) {}
  if (!bodyRes.ok) {
    const diag = await dumpDiagnostics(page, `body_${slug}_${post.id}`, { stage: "body-input-failed", bodyRes, bodySelector: ed.body.selector, bodyKind: ed.body.kind || null });
    markFailed(state, slug, post.id, "body-input-failed");
    throw new StageError(
      "post",
      `본문 입력을 확인하지 못했습니다(len=${bodyRes.len}/${bodyRes.expectedLen}, ratio=${bodyRes.ratio}, head=${bodyRes.headOk}, tail=${bodyRes.tailOk}). 진단: ${diag.diagPath}`,
      EXIT.UI_FAILED
    );
  }
  info(`본문 입력 완료 (${bodyRes.method}, ${bodyRes.len}/${bodyRes.expectedLen}자, 비율 ${bodyRes.ratio})`);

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
    markPosted(state, slug, post.id, { articleUrl, boardUsed: boardUsedFinal, boardFallback: boardFallbackFinal }, nowMs);
    if (articleUrl) ok(`게시 완료: ${post.id} → ${articleUrl}`);
    else ok(`게시 완료(완료 안내 확인): ${post.id} — 글 주소는 카페에서 확인해 주세요.`);
    return { status: "posted", postId: post.id, slotDate: post.slotDate, slotTime: post.slotTime, articleUrl, boardUsed: boardUsedFinal, boardFallback: boardFallbackFinal };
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

// ------------------------------------------------------------------ 실행 (카페 1개)

async function runCafe(cafe, opts, state, nowMs) {
  const queue = loadQueue(cafe);
  const cs = ensureCafeState(state, queue);
  const head = `[${cafe.key}]`;
  const skippedLog = [];
  const pickOpts = {
    minGapMin: opts.minGapMin == null ? MIN_GAP_MIN : opts.minGapMin,
    retryUnverified: opts.retryUnverified,
    retrySkipped: opts.retrySkipped,
  };
  const withSkipped = (ret) => (skippedLog.length ? Object.assign(ret, { skippedBefore: skippedLog.slice() }) : ret);

  // 보통은 1회차에 끝난다. '관리자 전용 게시판 권한 없음'으로 글을 건너뛴 경우에만 같은 실행 안에서 다음 미발행 글로 넘어간다.
  // (발행은 여전히 카페당 최대 1편 — 최소 간격·슬롯 규칙은 그대로다.)
  for (let pass = 0; pass < 5; pass++) {
    const pick = pickNextPost(queue, state, nowMs, pickOpts);

    if (pick.kind === "queue_empty") {
      info(`${head} [QUEUE_EMPTY] 큐 ${queue.posts.length}편을 모두 발행했습니다(posted=${pick.posted}${pick.skipped ? `, skipped=${pick.skipped}` : ""}). 다음 큐(4일차 이후)를 data/${cafe.queueFile} 에 추가하면 이어서 발행합니다.`);
      return withSkipped({ cafe: cafe.key, status: "queue_empty", posted: pick.posted, skipped: pick.skipped || 0 });
    }
    if (pick.kind === "needs_check") {
      warn(`${head} [NEEDS_CHECK] 결과 미확인(unverified/publishing) 글 ${pick.blocked.length}건: ${pick.blocked.join(", ")} — 카페에서 직접 확인한 뒤, 안 올라갔을 때만 --retry-unverified 로 재실행해 주세요.`);
      return withSkipped({ cafe: cafe.key, status: "needs_check", blocked: pick.blocked, posted: pick.posted });
    }
    if (pick.kind === "wait") {
      const n = pick.next;
      info(`${head} [WAIT] 다음 슬롯: ${n ? n.slotDate + " " + n.slotTime : "-"} (${n ? n.waitMin + "분 뒤" : "-"}) — 지금은 발행할 글 없음. 남은 글 ${pick.remaining}편.`);
      return withSkipped({ cafe: cafe.key, status: "wait", next: pick.next, remaining: pick.remaining });
    }
    if (pick.kind === "gap") {
      warn(`${head} [GAP_WAIT] 직전 발행(${pick.lastPostedAt}) 후 최소 ${pick.gapMin}분 간격을 지키기 위해 이번 실행은 건너뜁니다 (${pick.waitMin}분 뒤 가능).`);
      return withSkipped({ cafe: cafe.key, status: "gap", waitMin: pick.waitMin });
    }

    const post = pick.post;
    info(`${head} [SLOT ${post.slotDate} ${post.slotTime}] ${post.id} "${post.title}" (${post.format}, 벤치마크 ${post.benchmarkFrom || "-"}) → 게시판: ${post.board}`);
    info(`${head} 지금 ${kstDateTimeStr(nowMs)} KST · 남은 글 ${pick.remaining}편 · 코드 확인된 미확인 ${pick.blocked}건 · 건너뜀 ${pick.skipped || 0}건`);

    const chromium = await loadChromium();
    const { context, channel } = await launchBrowser(chromium, cafe.profile);
    info(`${head} 브라우저 실행: channel=${channel} profile=${cafe.profile} headless=${process.env.CAFE_DAILY_HEADLESS === "1"} (계정 ${cafe.account})`);
    dialogLog = [];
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
      let probe = await probeCafeOnPage(page, cafe.slug);
      if (probe.loginRequired) {
        await ensureLogin(context, page, cafe);
        probe = await probeCafeOnPage(page, cafe.slug);
      }
      if (probe.loginRequired) {
        throw new StageError("login", "LOGIN_REQUIRED: 로그인 후에도 카페 페이지가 로그인 화면으로 이동합니다.", EXIT.LOGIN_REQUIRED);
      }
      if (!probe.exists) {
        // 카페 미개설 — 크래시하지 않고 안내 로그 후 안전 종료(exit 0). 먼저 setup pack 으로 개설.
        warn(`${head} [NOT_OPENED] 카페 https://cafe.naver.com/${cafe.slug} 가 아직 개설되지 않았습니다(${probe.reason || "not-found"}). state 는 그대로 두고 종료합니다. 먼저 naver-cafe-setup-pack\\setup_cafe.ps1 -Cafe ${cafe.key} 로 개설해 주세요.`);
        return withSkipped({ cafe: cafe.key, status: "not_opened", slug: cafe.slug, reason: probe.reason || null });
      }
      const cafeId = probe.cafeId || cs.cafeId || extractCafeIdFromText(await pageHtml(page));
      if (cafeId && cs.cafeId !== cafeId) {
        cs.cafeId = cafeId;
        saveState(state);
      }
      if (!cafeId) {
        const diag = await dumpDiagnostics(page, `noid_${cafe.slug}_${post.id}`, { stage: "cafeId-not-found" });
        markFailed(state, cafe.slug, post.id, "cafeId-not-found");
        throw new StageError("post", "카페 ID(cafeId)를 찾지 못했습니다. 진단: " + diag.diagPath, EXIT.UI_FAILED);
      }
      const r = await postOneArticle(context, page, cafe, queue, post, cs, state, nowMs, cafeId);
      if (r && r.status === "skipped") {
        skippedLog.push({ postId: r.postId, board: r.board, reason: r.reason });
        continue; // 같은 실행 안에서 다음 미발행 글로(브라우저는 finally 에서 닫고 프로필이 풀릴 때까지 기다린다)
      }
      return withSkipped({ cafe: cafe.key, ...r });
    } catch (e) {
      if (e instanceof StageError) throw e;
      throw e;
    } finally {
      try {
        await context.close();
      } catch (e) {}
      try {
        const free = await waitForProfileRelease(cafe.profile, T(12000));
        if (!free) warn(`${head} 프로필(${cafe.profile})이 12초 안에 닫히지 않았습니다. 다음 카페 실행이 PROFILE_BUSY 로 멈출 수 있습니다.`);
      } catch (e) {}
    }
  }
  return { cafe: cafe.key, status: "skipped", skipped: skippedLog };
}

// ------------------------------------------------------------------ selftest

function fail(errors, msg) {
  errors.push(msg);
}

function bodyOfFirstLine(body) {
  const lines = String(body || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines[0] || "";
}

function sourceBlockOf(body) {
  const lines = String(body || "").split(/\r?\n/);
  const idx = lines.findIndex((l) => l.includes("이 글의 기준과 출처"));
  if (idx < 0) return null;
  const block = [lines[idx]];
  for (let j = idx + 1; j < lines.length; j++) {
    if (lines[j].trim().startsWith("·")) block.push(lines[j].trim());
    else break;
  }
  return block;
}

export function runSelftest() {
  const errors = [];
  const summaries = [];
  const allTitles = new Set();
  let totalPosts = 0;
  const postCounts = [];
  let dayCount = 0;

  for (const key of Object.keys(CAFES)) {
    const cafe = CAFES[key];
    let queue;
    try {
      queue = loadQueue(cafe);
    } catch (e) {
      fail(errors, `[${key}] 큐 로드 실패: ${e.message}`);
      continue;
    }
    if (queue.cafe !== cafe.slug) fail(errors, `[${key}] queue.cafe 불일치: ${queue.cafe}`);
    if (queue.account !== cafe.account) fail(errors, `[${key}] queue.account 불일치: ${queue.account}`);
    if (JSON.stringify(queue.dailySlots) !== JSON.stringify(SLOTS)) fail(errors, `[${key}] dailySlots 가 ${SLOTS.join("/")} 가 아님`);
    // 3일치 12편 이상, 4일차 이후 큐는 4편(하루) 단위로 이어 붙인다.
    // 2026-12-24: 4편 단위로 딱 나누어떨어지지 않는 마지막 날(예: 22편 = 4편×5일 + 19/20시 2편)은
    //   그 날의 슬롯이 19:00 부터 순서대로 남은 편만큼만 있을 때만 허용한다(뒤에 빈 채로 남기지 않음).
    if (!Array.isArray(queue.posts) || queue.posts.length < 12) {
      fail(errors, `[${key}] 글 수가 12편 이상이 아님: ${queue.posts ? queue.posts.length : 0}`);
      continue;
    }
    totalPosts += queue.posts.length;
    postCounts.push(queue.posts.length);

    const ids = new Set();
    const slotKey = new Set();
    const dates = [...new Set(queue.posts.map((p) => p.slotDate))].sort();
    if (dates.length < 3) fail(errors, `[${key}] 슬롯 날짜가 3일 미만: ${dates.join(",")}`);
    if (dates.length > dayCount) dayCount = dates.length;
    const lastDayTimes = queue.posts.filter((p) => p.slotDate === dates[dates.length - 1]).map((p) => p.slotTime).sort();
    const fullDays = dates.length - 1;
    if (fullDays * 4 + lastDayTimes.length !== queue.posts.length) {
      fail(
        errors,
        `[${key}] 슬롯 날짜 수(${dates.length})와 글 수(${queue.posts.length})가 하루 4편 기준과 다름(앞 ${fullDays}일×4 + 마지막 날 ${lastDayTimes.length}편 = ${fullDays * 4 + lastDayTimes.length})`
      );
    }
    for (let i = 1; i < dates.length; i++) {
      const a = Date.parse(dates[i - 1] + "T00:00:00Z");
      const b = Date.parse(dates[i] + "T00:00:00Z");
      if (b - a !== 86400000) fail(errors, `[${key}] 슬롯 날짜가 연속된 날이 아님: ${dates.join(",")}`);
    }
    const boardsInQueue = new Map();
    let totalNonSpace = 0;

    for (const p of queue.posts) {
      if (!p.id || ids.has(p.id)) fail(errors, `[${key}] id 누락/중복: ${p.id}`);
      ids.add(p.id);
      const sk = p.slotDate + " " + p.slotTime;
      if (slotKey.has(sk)) fail(errors, `[${key}] 슬롯 중복: ${sk}`);
      slotKey.add(sk);
      if (!SLOTS.includes(p.slotTime)) fail(errors, `[${key}/${p.id}] slotTime 이 19/20/21/22 가 아님: ${p.slotTime}`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.slotDate || ""))) fail(errors, `[${key}/${p.id}] slotDate 형식 오류: ${p.slotDate}`);
      if (Number.isNaN(slotDueMs(p))) fail(errors, `[${key}/${p.id}] 슬롯 시각 계산 불가: ${p.slotDate} ${p.slotTime}`);
      if (p.day !== dates.indexOf(p.slotDate) + 1) fail(errors, `[${key}/${p.id}] day 값이 날짜 순서와 다름: day=${p.day}`);

      if (!cafe.boards.includes(p.board)) fail(errors, `[${key}/${p.id}] board '${p.board}' 가 카페 게시판 목록에 없음`);
      boardsInQueue.set(p.board, (boardsInQueue.get(p.board) || 0) + 1);
      if (!p.format || String(p.format).trim().length < 2) fail(errors, `[${key}/${p.id}] format 누락`);
      if (!p.benchmarkFrom) fail(errors, `[${key}/${p.id}] benchmarkFrom 누락`);
      if (!p.sourceSummary || String(p.sourceSummary).length < 10) fail(errors, `[${key}/${p.id}] sourceSummary 누락`);
      if (/https?:\/\/|www\./i.test(String(p.sourceSummary))) fail(errors, `[${key}/${p.id}] sourceSummary 에 URL 포함`);

      const title = String(p.title || "");
      if (title.length < 8 || title.length > 70) fail(errors, `[${key}/${p.id}] 제목 길이 이상(${title.length}): ${title}`);
      if (title.includes("✔") || title.includes("■")) fail(errors, `[${key}/${p.id}] 제목에 금지 문자(✔/■)`);
      if (!title.trim()) fail(errors, `[${key}/${p.id}] 제목 비어 있음`);
      if (allTitles.has(title)) fail(errors, `[${key}/${p.id}] 제목이 다른 글과 중복: ${title}`);
      allTitles.add(title);
      if ((SEED_TITLES[cafe.slug] || []).some((t) => normText(t) === normText(title))) fail(errors, `[${key}/${p.id}] 제목이 런칭팩 씨앗 글 제목과 같음`);

      const body = String(p.body || "");
      const ns = body.replace(/\s/g, "").length;
      totalNonSpace += ns;
      if (ns < 600) fail(errors, `[${key}/${p.id}] 본문 글자수 부족: ${ns} < 600`);
      if (ns > 2600) fail(errors, `[${key}/${p.id}] 본문 글자수 초과: ${ns} > 2600`);
      if (body.includes("✔")) fail(errors, `[${key}/${p.id}] ✔ 문자 검출`);
      if (body.includes("■ ")) fail(errors, `[${key}/${p.id}] '■ ' 옛 출처 표기 검출`);
      if (/https?:\/\/|www\./i.test(body)) fail(errors, `[${key}/${p.id}] 본문에 URL 포함`);
      if (body.includes("\u200b") || body.includes("\uFEFF") || body.includes("\u00a0")) fail(errors, `[${key}/${p.id}] 본문 원문에 제로폭/nbsp 문자 포함`);

      // 출처 블록: 헤더 + '·' 줄 1~2개 = 총 2~3줄, URL 없음, 170자 이하
      const block = sourceBlockOf(body);
      if (!block) {
        fail(errors, `[${key}/${p.id}] '이 글의 기준과 출처' 누락`);
      } else {
        if (block.length < 2 || block.length > 3) fail(errors, `[${key}/${p.id}] 출처 블록이 2~3줄이 아님(${block.length}줄)`);
        if (!/^이 글의 기준과 출처 \(20\d\d\.\d\d\.\d\d 기준\)$/.test(block[0].trim())) fail(errors, `[${key}/${p.id}] 출처 헤더 형식 오류: ${block[0]}`);
        if (/http|www\./i.test(block.join(" "))) fail(errors, `[${key}/${p.id}] 출처 블록에 URL 포함`);
        if (block.join(" ").length > 170) fail(errors, `[${key}/${p.id}] 출처 블록이 너무 김(${block.join(" ").length}자 > 170)`);
        if (block.length - 1 < 1) fail(errors, `[${key}/${p.id}] 출처 핵심 기관·법령 줄 누락`);
        // 마지막 '·' 줄 뒤에 본문이 이어지지 않아야 함 (블록이 본문 끝)
        const tail = body.trimEnd();
        if (!tail.endsWith(block[block.length - 1].trim())) fail(errors, `[${key}/${p.id}] 출처 블록이 본문 마지막이 아님`);
      }

      if (key === "moneysidejobnote") {
        const first = bodyOfFirstLine(body);
        if (p.disclosure === true) {
          if (!first.startsWith(DISCLOSURE_PREFIX)) fail(errors, `[moneysidejobnote/${p.id}] 첫 줄에 본인 제작·판매 고지 누락`);
        } else {
          if (/크몽|검로드|리틀리/.test(body)) fail(errors, `[moneysidejobnote/${p.id}] disclosure=false 인데 크몽/검로드/리틀리 언급`);
          if (first.startsWith(DISCLOSURE_PREFIX)) fail(errors, `[moneysidejobnote/${p.id}] 고지 문장이 있는데 disclosure=false`);
        }
        for (const w of MSJ_BANNED) if (body.includes(w) || title.includes(w)) fail(errors, `[moneysidejobnote/${p.id}] 금지 표현 '${w}' 검출`);
        if (MSJ_BANNED_RE.test(body)) fail(errors, `[moneysidejobnote/${p.id}] 추정 수익 표현 검출`);
        if (!body.includes("일반 정보")) fail(errors, `[moneysidejobnote/${p.id}] '일반 정보' 안내 누락`);
      }

      if (key === "savejeongins") {
        if (!body.includes("이 글은 일반 정보이며")) fail(errors, `[savejeongins/${p.id}] '이 글은 일반 정보이며' 안내 누락`);
        const full = (title + "\n" + body).normalize("NFC");
        const noSpace = full.replace(/\s+/g, "");
        if (PHONE_RE.test(full)) fail(errors, `[savejeongins/${p.id}] 전화번호 형식 검출`);
        for (const w of SJ_BANNED) {
          if (w === "DB") {
            if (/\bDB\b/.test(full)) fail(errors, `[savejeongins/${p.id}] 금지어 'DB' 검출`);
            continue;
          }
          const wn = w.normalize("NFC");
          if (full.includes(wn) || noSpace.includes(wn.replace(/\s+/g, ""))) fail(errors, `[savejeongins/${p.id}] 금지어 '${w}' 검출`);
        }
        for (const w of SJ_COMPANY) {
          if (full.includes(w) || noSpace.includes(w.replace(/\s+/g, ""))) fail(errors, `[savejeongins/${p.id}] 보험회사명 '${w}' 검출`);
        }
      }
    }

    // 각 날짜마다 4개 슬롯이 한 번씩 있어야 함 — 단, 마지막 날만 19:00 부터 순서대로 남은 슬롯(1~4개)만 있어도 된다.
    for (let di = 0; di < dates.length; di++) {
      const d = dates[di];
      const times = queue.posts.filter((p) => p.slotDate === d).map((p) => p.slotTime).sort();
      const expectedTimes = di === dates.length - 1 ? SLOTS.slice(0, times.length) : SLOTS;
      if (JSON.stringify(times) !== JSON.stringify(expectedTimes)) fail(errors, `[${key}] ${d} 의 슬롯 구성이 19/20/21/22 가 아님: ${times.join(",")}`);
    }

    // 게시판 사용 분포 (요약 출력)
    summaries.push(
      `${key}: slug=${queue.cafe} posts=${queue.posts.length} dates=${dates.join("/")} lastDaySlots=${lastDayTimes.length}/4 totalNonSpace=${totalNonSpace} boards=` +
        [...boardsInQueue.entries()].map(([b, n]) => `${b}:${n}`).join(", ")
    );
  }

  // ---- 2026-12-24 savejeong 계정 통합 가드: 두 카페 모두 savejeong 계정·C:\\savejeong-profile ----
  {
    const expectedProfile = process.env.CAFE_DAILY_PROFILE_SAVEJEONG || "C:\\savejeong-profile";
    const cafeKeys = Object.keys(CAFES);
    if (cafeKeys.length !== 2) fail(errors, `카페 수가 2가 아님: ${cafeKeys.length}`);
    if (!cafeKeys.includes("moneysidejobnote") || !cafeKeys.includes("savejeongins")) fail(errors, `카페 키가 moneysidejobnote/savejeongins 가 아님: ${cafeKeys.join(",")}`);
    if (SAVEJEONG_PROFILE !== expectedProfile) fail(errors, `SAVEJEONG_PROFILE 이 savejeong 프로필이 아님: ${SAVEJEONG_PROFILE}`);
    if (!process.env.CAFE_DAILY_PROFILE_SAVEJEONG && SAVEJEONG_PROFILE !== "C:\\savejeong-profile") fail(errors, `기본 프로필이 C:\\savejeong-profile 이 아님: ${SAVEJEONG_PROFILE}`);
    for (const k of cafeKeys) {
      const cafe = CAFES[k];
      if (cafe.key !== cafe.slug) fail(errors, `[${k}] key 와 slug 가 다름: ${cafe.key}/${cafe.slug}`);
      if (cafe.account !== "savejeong") fail(errors, `[${k}] account 가 savejeong 이 아님: ${cafe.account}`);
      if (cafe.profile !== expectedProfile) fail(errors, `[${k}] 프로필이 savejeong 프로필이 아님: ${cafe.profile}`);
      if (/myungli/i.test(String(cafe.profile))) fail(errors, `[${k}] myungli 프로필이 남아 있음: ${cafe.profile}`);
      if (!/^savejeong/.test(cafe.label)) fail(errors, `[${k}] label 이 savejeong 계정을 표시하지 않음: ${cafe.label}`);
      let q = null;
      try {
        q = loadQueue(cafe);
      } catch (e) {}
      if (q && q.account !== "savejeong") fail(errors, `[${k}] queue.account 가 savejeong 이 아님: ${q.account}`);
      if (q && q.profile !== expectedProfile) fail(errors, `[${k}] queue.profile 이 savejeong 프로필이 아님: ${q.profile}`);
      if (cafe.boards.some((b) => isManagerOnlyBoard(b)) === false) fail(errors, `[${k}] 공지 게시판이 isManagerOnlyBoard 로 잡히지 않음`);
      const ordinary = cafe.boards.filter((b) => !isManagerOnlyBoard(b));
      if (!ordinary.length) fail(errors, `[${k}] 일반 게시판이 없음`);
      for (const b of ordinary) if (isManagerOnlyBoard(b)) fail(errors, `[${k}] 일반 게시판 '${b}' 이 운영진 전용으로 오탐`);
    }
    if (JSON.stringify(resolveCafeKeys(["all"])) !== JSON.stringify(["moneysidejobnote", "savejeongins"])) fail(errors, "resolveCafeKeys(all) 순서가 moneysidejobnote → savejeongins 가 아님");
    if (JSON.stringify(resolveCafeKeys(["myungli"])) !== JSON.stringify(["moneysidejobnote"])) fail(errors, "레거시 별칭 myungli → moneysidejobnote 오류");
    if (JSON.stringify(resolveCafeKeys(["savejeong"])) !== JSON.stringify(["savejeongins"])) fail(errors, "별칭 savejeong → savejeongins 오류");
    if (!isManagerOnlyBoard("공지사항·이용규칙") || !isManagerOnlyBoard("공지사항·광고/영업 금지 규칙") || !isManagerOnlyBoard("운영규칙")) fail(errors, "isManagerOnlyBoard: 공지·운영규칙 게시판 판별 실패");
    if (isManagerOnlyBoard("배당·주식·세금 정리") || isManagerOnlyBoard("보험금 청구·서류 체크리스트") || isManagerOnlyBoard("자유 질문방")) fail(errors, "isManagerOnlyBoard: 일반 게시판 오탐");
  }

  // ---- 순수 함수 테스트: 슬롯 게이팅 / 멱등성 ----
  {
    const key = "moneysidejobnote";
    const cafe = CAFES[key];
    let q;
    try {
      q = loadQueue(cafe);
    } catch (e) {
      q = null;
    }
    if (q) {
      const st = { version: 1, cafes: {} };
      ensureCafeState(st, q);
      const D1 = "2026-12-23T19:00:00+09:00";
      const t = (s) => Date.parse(s);
      // 1) 첫 슬롯 전 → wait
      let r = pickNextPost(q, st, t("2026-12-23T15:00:00+09:00"), { minGapMin: 50 });
      if (r.kind !== "wait" || !r.next || r.next.id !== q.posts[0].id) fail(errors, "pickNextPost: 첫 슬롯 전 wait 오류");
      // 2) 19:00 → due 첫 글
      r = pickNextPost(q, st, t(D1), { minGapMin: 50 });
      if (r.kind !== "due" || r.post.id !== q.posts[0].id) fail(errors, "pickNextPost: 19:00 due 오류");
      // 3) 첫 글 게시가 19:40 로 늦어졌고 20:05 에 또 돌면 → 최소 간격(gap) 부족
      st.cafes[cafe.slug].posts[q.posts[0].id].status = "posted";
      st.cafes[cafe.slug].lastPostedAt = "2026-12-23T10:40:00.000Z"; // 19:40 KST
      r = pickNextPost(q, st, t("2026-12-23T20:05:00+09:00"), { minGapMin: 50 });
      if (r.kind !== "gap") fail(errors, "pickNextPost: 최소 간격(gap) 오류");
      // 3b) 19:00 에 게시된 글(정상간격) → 20:00 에는 다음 글이 due
      st.cafes[cafe.slug].lastPostedAt = "2026-12-23T10:00:00.000Z"; // 19:00 KST
      // 4) 20:00 → due 다음 글
      r = pickNextPost(q, st, t("2026-12-23T20:00:10+09:00"), { minGapMin: 50 });
      if (r.kind !== "due" || r.post.id !== q.posts[1].id) fail(errors, "pickNextPost: 20:00 due 오류");
      // 5) 하루 4편을 다 못 올리고 다음 날 20:05 → 밀린 가장 이른 글(20:00, 21:00, 22:00, Day2 19:00)부터 1편
      st.cafes[cafe.slug].posts[q.posts[1].id].status = "posted";
      st.cafes[cafe.slug].lastPostedAt = "2026-12-23T11:00:00.000Z"; // 20:00 KST
      r = pickNextPost(q, st, t("2026-12-24T20:05:00+09:00"), { minGapMin: 50 });
      if (r.kind !== "due" || r.post.id !== q.posts[2].id) fail(errors, "pickNextPost: 밀린 글 catch-up 우선순위 오류");
      // 6) 나머지를 모두 posted 로 두고 하나만 unverified → needs_check
      const st2 = { version: 1, cafes: {} };
      ensureCafeState(st2, q);
      for (const p of q.posts) st2.cafes[cafe.slug].posts[p.id].status = "posted";
      st2.cafes[cafe.slug].posts[q.posts[5].id].status = "unverified";
      r = pickNextPost(q, st2, t("2026-12-26T19:00:00+09:00"), { minGapMin: 50 });
      if (r.kind !== "needs_check") fail(errors, "pickNextPost: unverified → needs_check 오류");
      // 7) 모두 posted → queue_empty
      st2.cafes[cafe.slug].posts[q.posts[5].id].status = "posted";
      r = pickNextPost(q, st2, t("2026-12-26T19:00:00+09:00"), { minGapMin: 50 });
      if (r.kind !== "queue_empty") fail(errors, "pickNextPost: queue_empty 오류");
      // 8) publishing(등록 클릭 직후 중단)은 자동 스킵, --retry-unverified 로만 재시도
      const st3 = { version: 1, cafes: {} };
      ensureCafeState(st3, q);
      st3.cafes[cafe.slug].posts[q.posts[0].id].status = "publishing";
      r = pickNextPost(q, st3, t("2026-12-23T20:00:10+09:00"), { minGapMin: 50 });
      if (r.kind !== "due" || r.post.id !== q.posts[1].id) fail(errors, "pickNextPost: publishing 자동 스킵 오류");
      r = pickNextPost(q, st3, t("2026-12-23T20:00:10+09:00"), { minGapMin: 50, retryUnverified: true });
      if (r.kind !== "due" || r.post.id !== q.posts[0].id) fail(errors, "pickNextPost: --retry-unverified 재시도 오류");
      // 9) skipped_permission(관리자 전용 게시판 권한 없음)은 자동 skip → 다음 글로 / --retry-skipped 면 다시 시도
      const st4 = { version: 1, cafes: {} };
      ensureCafeState(st4, q);
      st4.cafes[cafe.slug].posts[q.posts[0].id].status = "skipped_permission";
      r = pickNextPost(q, st4, t("2026-12-23T20:30:00+09:00"), { minGapMin: 50 });
      if (r.kind !== "due" || r.post.id !== q.posts[1].id || r.skipped !== 1) fail(errors, "pickNextPost: skipped_permission 자동 건너뛰기 오류");
      r = pickNextPost(q, st4, t("2026-12-23T20:30:00+09:00"), { minGapMin: 50, retrySkipped: true });
      if (r.kind !== "due" || r.post.id !== q.posts[0].id) fail(errors, "pickNextPost: --retry-skipped 재시도 오류");
      // 10) 나머지 모두 posted + 하나 skipped_permission → queue_empty (skipped=1)
      for (const p of q.posts) st4.cafes[cafe.slug].posts[p.id].status = "posted";
      st4.cafes[cafe.slug].posts[q.posts[0].id].status = "skipped_permission";
      r = pickNextPost(q, st4, t("2026-12-26T19:00:00+09:00"), { minGapMin: 50 });
      if (r.kind !== "queue_empty" || r.skipped !== 1) fail(errors, "pickNextPost: skipped 포함 queue_empty 오류");
      // 11) 계정 통일 후에도 기존 state 기록은 그대로: ensureCafeState 가 account 만 새 계정으로 맞춘다
      const st5 = { version: 1, cafes: { [cafe.slug]: { slug: cafe.slug, account: "myungli", cafeId: "123", lastPostedAt: "2026-12-23T10:00:00.000Z", posts: { [q.posts[0].id]: { status: "posted", attempts: 1, articleUrl: "u" } } } } };
      ensureCafeState(st5, q);
      if (st5.cafes[cafe.slug].account !== "savejeong") fail(errors, "ensureCafeState: 기존 state 의 account 가 savejeong 으로 갱신되지 않음");
      if (st5.cafes[cafe.slug].posts[q.posts[0].id].status !== "posted" || st5.cafes[cafe.slug].lastPostedAt !== "2026-12-23T10:00:00.000Z") fail(errors, "ensureCafeState: 기존 발행 기록을 건드림");
    }
  }

  // ---- 본문 검증(정규화 92~108%) 테스트 ----
  {
    const sample = "첫 문단입니다. 이 글은 테스트용입니다.\n둘째 줄입니다.\n\n마지막 문단입니다.";
    if (!bodyVerify(sample, sample).ok) fail(errors, "bodyVerify: 동일 문자열 실패");
    if (!bodyVerify(sample.replace(/\n/g, "\r\n"), sample).ok) fail(errors, "bodyVerify: \\r\\n 실패");
    if (!bodyVerify("\uFEFF" + sample + "\u200b\n", sample).ok) fail(errors, "bodyVerify: \\uFEFF/\\u200b 실패");
    if (!bodyVerify(sample.replace(/ /g, "\u00a0"), sample).ok) fail(errors, "bodyVerify: \\u00a0 실패");
    if (!bodyVerify(sample.replace(/\n/g, "\n\n"), sample).ok) fail(errors, "bodyVerify: 연속 개행 실패");
    const noisy = sample.replace(/(.{8})/g, "$1\u200b");
    const nv = bodyVerify(noisy, sample);
    if (!nv.ok || !(nv.ratio >= 1.0)) fail(errors, "bodyVerify: 제로폭 문자 1.6% 수준(정규화로 통과) 실패");
    if (bodyVerify(sample.slice(0, Math.floor(sample.length * 0.85)), sample).ok) fail(errors, "bodyVerify: 85% 길이 허용 오류(허용하면 안 됨)");
    if (bodyVerify(sample + "완전히 다른 문장이 뒤에 붙었습니다", sample).ok) fail(errors, "bodyVerify: 뒤 문구 불일치 허용 오류");
    if (bodyVerify("앞이 전혀 다른 문장입니다 " + sample, sample).ok) fail(errors, "bodyVerify: 앞 문구 불일치 허용 오류");
    if (compactLen("\u200b첫\u00a0문단\r\n") !== compactLen("첫 문단")) fail(errors, "compactLen 정규화 실패");
  }

  // ---- 공통 파서/판별 테스트 ----
  {
    const tMenus = extractMenusFromHtml('<a href="/ArticleList.nhn?search.clubid=1&search.menuid=96"> 자유게시판 </a>');
    if (tMenus.length !== 1 || tMenus[0].menuId !== "96" || tMenus[0].text !== "자유게시판") fail(errors, "extractMenusFromHtml 테스트 실패");
    if (extractCafeIdFromText("https://cafe.naver.com/f-e/cafes/12345678") !== "12345678") fail(errors, "extractCafeIdFromText 테스트 실패");
    if (!extractArticleUrlFromUrl("https://cafe.naver.com/savejeongins?iframe_url=/ArticleRead.nhn?clubid=1&articleid=7001")) fail(errors, "extractArticleUrlFromUrl 테스트 실패");
    const nfBuf = Buffer.from("b5eeb7cfb5c820b3d7c0ccb9f620c4abc6e4b0a120bec6b4d5b4cfb4d9", "hex"); // "등록된 네이버 카페가 아닙니다" (euc-kr)
    const nfText = decodeCafeHtml(nfBuf, "text/html; charset=euc-kr");
    if (!nfText.includes("등록된 네이버 카페가 아닙니다")) fail(errors, "decodeCafeHtml(euc-kr) 테스트 실패");
    if (!isNotFoundText(nfText)) fail(errors, "isNotFoundText(euc-kr 안내문) 테스트 실패");
    if (isNotFoundText("중고나라 : 네이버 카페 정상 페이지")) fail(errors, "isNotFoundText 오탐");
    if (!detectCaptchaText("자동입력 방지 문자를 입력하세요")) fail(errors, "detectCaptchaText 테스트 실패");

    // SmartEditor ONE 실측 대응 셀렉터 가드 (상위 컨테이너/범용 contenteditable 로 되돌아가지 않도록)
    // 2026-12-23 두 번째 실측(diag_editor_savejeongins_notice): 카페 SE ONE에는 .se-main-container 가 없다.
    if (EDITOR_BODY_SELECTORS[0] !== SMART_ONE_PARA) fail(errors, "에디터 본문 1순위 셀렉터가 SmartEditor ONE 문단(.se-component.se-text .se-text-paragraph)이 아님");
    if (SMART_ONE_PARA !== ".se-component.se-text .se-text-paragraph") fail(errors, `SmartEditor ONE 문단 셀렉터 오류: ${SMART_ONE_PARA}`);
    if (/\.se-main-container/.test(JSON.stringify(SMART_ONE_SELECTORS)) || EDITOR_BODY_SELECTORS.some((s) => s.includes(".se-main-container"))) {
      fail(errors, "SmartEditor ONE 셀렉터에 .se-main-container 가 남아 있음(카페 SE ONE 에는 없음)");
    }
    if (EDITOR_BODY_SELECTORS.some((s) => s.trim() === "[contenteditable='true']" || s.includes("body[contenteditable"))) fail(errors, "범용 [contenteditable] 셀렉터 잔존 (GNB 포함 컨테이너 오인 위험)");
    if (SMART_ONE_SELECTORS.bodyEditableFallback !== ".se-component.se-text [contenteditable='true']") fail(errors, "SmartEditor ONE contenteditable 폴백 셀렉터 오류");
    // 2026-12-23 16:23 진단 회귀 가드: 값 없는 [data-a11y-title] 는 본문 컴포넌트(data-a11y-title="본문")까지 제외해 버린다.
    if (!/\[data-a11y-title='제목'\]/.test(SMART_ONE_SELECTORS.titleExclude)) fail(errors, "SmartEditor ONE 제목 제외가 [data-a11y-title='제목'] 로 한정되지 않음");
    if (/\[data-a11y-title\]/.test(SMART_ONE_SELECTORS.titleExclude)) fail(errors, "SmartEditor ONE 제목 제외에 값 없는 [data-a11y-title] 잔존(본문 컴포넌트까지 제외됨)");
    {
      // evaluate 안으로 들어가는 TITLE 문자열(readSmartOneBody·getFocusInfo)도 [data-a11y-title='제목'] 로 한정됐는지 소스에서 확인한다.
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
    if (SMART_ONE_SELECTORS.offscreenX !== -1000) fail(errors, "SmartEditor ONE 오프스크린 기준(x < -1000) 상수 오류");
    if (!isOffscreenRect({ x: -9999, y: 0, width: 17, height: 889 })) fail(errors, "isOffscreenRect: -9999 함정을 화면 밖으로 보지 않음");
    if (isOffscreenRect({ x: 764, y: 613, width: 800, height: 24 })) fail(errors, "isOffscreenRect: 실제 .se-text-paragraph 를 화면 밖으로 오판");
    if (!isOffscreenRect({ x: 764, y: 613, width: 0, height: 24 }) || !isOffscreenRect(null)) fail(errors, "isOffscreenRect: 크기 0/null 을 허용");
    if (isOffscreenRect({ x: 764, y: 633, width: 1273, height: 1 })) fail(errors, "isOffscreenRect: 1px iframe(정상)을 화면 밖으로 오판");
    if (!isEditorFocusOk({ ok: true, tag: "IFRAME", inEditor: false, onScreen: true, isTitle: false, inIframe: true, iframeBodyEditable: true, iframeActiveEditable: true, iframeActiveIsBody: true })) {
      fail(errors, "isEditorFocusOk: 1px about:blank iframe(body contenteditable=true) 포커스를 본문으로 인정하지 않음");
    }
    if (isEditorFocusOk({ ok: true, tag: "TEXTAREA", isTitle: true, onScreen: true, inEditor: false, ce: null })) fail(errors, "isEditorFocusOk: 제목 textarea 포커스를 본문으로 오인");
    if (isEditorFocusOk({ ok: true, tag: "DIV", ce: "true", isTitle: false, onScreen: false, inEditor: false })) fail(errors, "isEditorFocusOk: 오프스크린(-9999) contenteditable 을 본문 포커스로 오인");
    if (!isEditorFocusOk({ ok: true, tag: "P", inEditor: true, onScreen: true, isTitle: false })) fail(errors, "isEditorFocusOk: 문단 내부 포커스(classic)를 거부");
    if (isEditorFocusOk({ ok: true, tag: "IFRAME", inIframe: true, iframeBodyEditable: false, iframeActiveEditable: false, onScreen: true, isTitle: false })) fail(errors, "isEditorFocusOk: contenteditable 아닌 iframe 을 본문으로 인정");
    if (normBoardName("자유게시판선택됨") !== "자유게시판") fail(errors, "normBoardName: '선택됨' 접미사 제거 실패");
    if (cleanSmartOneText("내용을 입력해주세요\n본문 컴포넌트 빈 줄\n첫 문단").replace(/\s+/g, "") !== "첫문단") fail(errors, "cleanSmartOneText 실패");
    if (!EDITOR_TITLE_SELECTORS.some((s) => s.includes('placeholder*="제목"'))) fail(errors, "제목 셀렉터(placeholder 제목) 누락");

    for (const key of Object.keys(CAFES)) {
      const cafe = CAFES[key];
      const menus = cafe.boards.map((b, i) => ({ menuId: String(1000 + i), text: b }));
      for (const b of cafe.boards) {
        const ex = findMenuForBoard(menus, b, { keepDefaultBoardIfMissing: true });
        if (ex.fallback || !ex.menu || ex.menu.text !== b) fail(errors, `[${key}] 게시판 정확 매칭 실패: ${b}`);
      }
      const fb = findMenuForBoard([{ menuId: "9", text: "자유게시판" }], "없는게시판", { keepDefaultBoardIfMissing: true });
      if (!fb.fallback || !fb.menu || fb.menu.text !== "자유게시판") fail(errors, `[${key}] 기본 게시판 폴백 실패`);
    }
  }

  if (errors.length) {
    console.error("SELFTEST FAILED:");
    for (const e of errors) console.error(" - " + e);
    return EXIT.ERROR;
  }
  console.log(
    `SELFTEST OK: cafes=2 account=savejeong profile=${SAVEJEONG_PROFILE} posts=${totalPosts} (${postCounts.join("+")}) slots=4/day x ${dayCount}days banned(savejeong)=0 sourceBlocks=2~3lines bodyVerify=92~108%`
  );
  for (const s of summaries) console.log("  " + s);
  return EXIT.OK;
}

// ------------------------------------------------------------------ plan

function describePick(pick) {
  if (pick.kind === "due") {
    const base = `지금 발행 대상 → ${pick.post.id} (${pick.post.slotDate} ${pick.post.slotTime}) "${pick.post.title}"`;
    return pick.skipped ? `${base} · 권한 없음으로 건너뛴 글 ${pick.skipped}건 제외` : base;
  }
  if (pick.kind === "wait") return `대기 — 다음 슬롯 ${pick.next.slotDate} ${pick.next.slotTime} (${pick.next.waitMin}분 뒤)`;
  if (pick.kind === "gap") return `간격 대기 — ${pick.waitMin}분 뒤 가능 (최소 ${pick.gapMin}분)`;
  if (pick.kind === "queue_empty") return `큐 소진 ([QUEUE_EMPTY] 예정)${pick.skipped ? ` — 건너뜀 ${pick.skipped}건` : ""} — 4일차 이후 큐를 추가하세요`;
  if (pick.kind === "needs_check") return `확인 필요 — 미확인 글 ${pick.blocked.join(", ")}`;
  return pick.kind;
}

function runPlan(keys, nowMs) {
  const state = loadState();
  console.log(`HOME=${HOME_DIR}`);
  console.log(`state=${STATE_PATH}${fs.existsSync(STATE_PATH) ? "" : " (아직 없음)"}`);
  console.log(`NOW(KST)=${kstDateTimeStr(nowMs)}  (min gap ${MIN_GAP_MIN}분)`);
  for (const key of keys) {
    const cafe = CAFES[key];
    const queue = loadQueue(cafe);
    const cs = (state.cafes && state.cafes[queue.cafe]) || null;
    const view = { version: 1, cafes: { [queue.cafe]: cs ? JSON.parse(JSON.stringify(cs)) : { posts: {} } } };
    const pick = pickNextPost(queue, view, nowMs, { minGapMin: MIN_GAP_MIN });
    const recs = (cs && cs.posts) || {};
    console.log(`\n=== ${cafe.label} ===`);
    console.log(`  카페: ${queue.cafeName} (${queue.cafeUrl}) · 계정: ${cafe.account} · 프로필: ${cafe.profile}`);
    console.log(`  큐: ${queue.posts.length}편 (${queue.posts[0].slotDate} ~ ${queue.posts[queue.posts.length - 1].slotDate}) · 벤치마크: ${(queue.benchmark || []).join(", ")}`);
    let posted = 0;
    for (const p of queue.posts) {
      const rec = recs[p.id] || { status: "pending" };
      if (rec.status === "posted") posted++;
      const extra = rec.articleUrl ? " → " + rec.articleUrl : rec.status === "skipped_permission" ? " (건너뜀: " + (rec.skipReason || "manager-only") + ")" : rec.lastError ? " (" + rec.lastError + ")" : "";
      console.log(`  - ${p.id} [${rec.status}] ${p.slotDate} ${p.slotTime} | ${p.board} | ${p.format} | ${p.title}${extra}`);
    }
    console.log(`  발행 ${posted}/${queue.posts.length} · lastPostedAt=${cs ? cs.lastPostedAt || "-" : "-"}`);
    console.log(`  다음 실행: ${describePick(pick)}`);
  }
  return EXIT.OK;
}

// ------------------------------------------------------------------ main

function printHelp() {
  console.log(`네이버 카페 2종(moneysidejobnote / savejeongins) 초기 정보 채우기 — 매일 19/20/21/22시 자동 발행기

사용법:
  node cafe_daily_publish.mjs --cafe all               moneysidejobnote → savejeongins 순차로 지금 슬롯 1편씩 (둘 다 savejeong 계정)
  node cafe_daily_publish.mjs --cafe moneysidejobnote  moneysidejobnote 카페만 (프로필 C:\\savejeong-profile, 레거시 별칭 myungli)
  node cafe_daily_publish.mjs --cafe savejeongins      savejeongins 카페만 (프로필 C:\\savejeong-profile, 레거시 별칭 savejeong)
  node cafe_daily_publish.mjs --now "2026-12-23 19:05"   시각 지정 (미지정 시 현재 시각)
  node cafe_daily_publish.mjs --plan [--cafe all]        상태·다음 할 일 출력 (브라우저 안 띄움)
  node cafe_daily_publish.mjs --selftest                 큐·금지어·슬롯·본문 검증 자체 검사
  node cafe_daily_publish.mjs --retry-unverified         결과 미확인(unverified/publishing) 글도 재시도
  node cafe_daily_publish.mjs --retry-skipped            권한 없음으로 건너뛴 공지 글도 재시도 (위임 수락·부매니저 지정 후)

원칙: 실행 1회 = 카페당 1편. 슬롯 전이면 [WAIT], 큐가 비면 [QUEUE_EMPTY], 미개설이면 [NOT_OPENED] — 모두 exit 0.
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
  if (opts.selftest) return runSelftest();

  let keys;
  let nowMs;
  try {
    keys = resolveCafeKeys(opts.cafeTokens);
    nowMs = parseNowArg(opts.now);
  } catch (e) {
    console.error(e.message);
    return EXIT.ERROR;
  }
  if (opts.plan) return runPlan(keys, nowMs);

  LOG_TO_FILE = true;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
  CURRENT_LOG = `run-${kstDateStr(nowMs)}.log`;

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
      const r = await runCafe(cafe, opts, state, nowMs);
      overall.push({ cafe: key, ok: true, ...r });
    } catch (e) {
      const code = e && e.code ? e.code : EXIT.ERROR;
      if (worstCode === EXIT.OK || code > worstCode) worstCode = code;
      err(`[${key}] 실패(${code}): ${shortErr(e)}`);
      if (e instanceof StageError && e.code !== EXIT.ERROR) {
        const hints = {
          [EXIT.LOGIN_REQUIRED]: "해당 프로필의 Chrome 을 열어 네이버에 로그인한 뒤 다시 실행해 주세요.",
          [EXIT.BROWSER]: "열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요. (run.lock 이면 15분 뒤 자동 해제)",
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
      JSON.stringify({ at: nowIso(), nowKst: kstDateTimeStr(nowMs), opts, results: overall }, null, 2) + "\n",
      "utf8"
    );
  } catch (e) {}
  console.log("\n===== SUMMARY =====");
  for (const r of overall) {
    const skipNote = r.skippedBefore && r.skippedBefore.length
      ? ` · 건너뜀 ${r.skippedBefore.length}건(${r.skippedBefore.map((x) => `${x.postId}:${x.reason}`).join(", ")})`
      : "";
    if (r.ok) {
      if (r.status === "posted") console.log(` ${r.cafe}: POSTED ${r.postId} (${r.slotDate} ${r.slotTime}) → ${r.boardUsed}${r.boardFallback ? " [BOARD_FALLBACK]" : ""}${r.articleUrl ? " · " + r.articleUrl : ""}${skipNote}`);
      else if (r.status === "skipped") console.log(` ${r.cafe}: SKIPPED_MANAGER_ONLY — 공지·운영진 전용 게시판 권한이 없어 ${(r.skipped || []).map((x) => `${x.postId}(${x.reason})`).join(", ")} 를 건너뛰었습니다. (권한 생긴 뒤 --retry-skipped)`);
      else if (r.status === "wait") console.log(` ${r.cafe}: WAIT next=${r.next ? r.next.slotDate + " " + r.next.slotTime : "-"} (${r.next ? r.next.waitMin + "분 뒤" : "-"})${skipNote}`);
      else if (r.status === "gap") console.log(` ${r.cafe}: GAP_WAIT (${r.waitMin}분 뒤)${skipNote}`);
      else if (r.status === "queue_empty") console.log(` ${r.cafe}: QUEUE_EMPTY (posted=${r.posted}${r.skipped ? ", skipped=" + r.skipped : ""})${skipNote}`);
      else if (r.status === "needs_check") console.log(` ${r.cafe}: NEEDS_CHECK (${(r.blocked || []).join(",")})${skipNote}`);
      else if (r.status === "not_opened") console.log(` ${r.cafe}: NOT_OPENED (${r.slug})`);
      else console.log(` ${r.cafe}: OK status=${r.status}${skipNote}`);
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
