#!/usr/bin/env node
// C:\naver-cafe-setup\cafe_menu_setup.mjs
// 네이버 카페 2종(moneysidejobnote 8개 / savejeongins 7개) — Cafe studio > 게시판·글 > 게시판 관리 메뉴 자동 생성
//
//   - myungli  카페: moneysidejobnote (8개) · 프로필 C:\myungli-profile · state.json C:\naver-cafe-setup\state.json
//   - savejeong 카페: savejeongins    (7개) · 프로필 C:\savejeong-profile
//   - 게시판 이름은 naver-cafe-daily-pack/cafe_daily_publish.mjs 의 boards[] 와 글자 하나까지 같아야 합니다.
//
// 사용법:
//   node cafe_menu_setup.mjs --cafe all            두 카페의 부족한 메뉴를 차례로 생성
//   node cafe_menu_setup.mjs --cafe myungli        myungli 카페만
//   node cafe_menu_setup.mjs --cafe savejeong      savejeong 카페만
//   node cafe_menu_setup.mjs --cafe all --dry-run  관리 페이지 진입·현재 메뉴 읽기까지만 (추가/저장 안 함)
//   node cafe_menu_setup.mjs --selftest            메뉴 정의·멱등성·권한 선택 로직 자체 검사 (브라우저 안 띄움)
//
// 동작 원칙(실측 소스 기준 — 2026-12-23 Cafe studio 프런트 번들 board.BeLMQUIC.js 확인):
//   - 실제 관리 화면: https://studio.cafe.naver.com/@<cafeId>/article/board
//     (구버전 후보 ManageMenu.nhn?search.clubid=…, ca-fe/cafes/<cafeId>/manage/… 도 순서대로 시도)
//   - 로그인 세션은 기존 프로필(C:\myungli-profile / C:\savejeong-profile)을 그대로 재사용한다.
//     아이디·비밀번호를 입력하지 않으며, 세션이 없으면 exit 2 로 끝난다(재로그인 시도 안 함).
//   - clubId(cafeId)는 state.json 의 cafes[<slug>].cafeId 를 먼저 읽고, 없으면 카페 공개 페이지에서 조회한다.
//   - 멱등성: 현재 메뉴 목록(관리 API GET → DOM 순)을 읽어 **같은 이름의 메뉴가 있으면 SKIP** (중복 생성 0).
//   - 메뉴 추가: 데스크톱 왼쪽 '게시판 추가' 패널의 aria-label="메뉴 추가: 통합 게시판" 버튼
//     (모바일/좁은 화면이면 '메뉴 추가' 버튼 → 대화상자의 같은 버튼) → '메뉴명' 입력칸에 정확한 이름 입력
//     → '권한설정'의 글쓰기/댓글쓰기/읽기 combobox 선택 → '저장하기' → '성공적으로 반영되었습니다.' 확인
//     → 메뉴 목록(API GET, 실패 시 DOM)에서 이름 재확인.
//   - 권한 선택 순서: 글쓰기 → (댓글쓰기=읽기 등급) → 읽기. 앱의 검증 규칙(readLevel ≤ commentWriteLevel ≤ writeLevel)을 지킨다.
//     등급(멤버등급)을 쓰지 않는 카페에서는 읽기/쓰기 선택칸이 안 보일 수 있다 → 메뉴는 만들되 권한 미확인(exit 8)으로 기록.
//   - 실패(추가 버튼/메뉴명 입력칸/저장 버튼을 못 찾음, 저장 오류 등) 시 가짜 성공 없이
//     logs\diag_menu_<slug>_<ts>.json + logs\err_menu_<slug>_<ts>.png 저장 후 exit 7 (또는 결과 미확인 8).
//
// 종료 코드:
//   0 OK · 1 일반 오류 · 2 로그인 필요 · 4 브라우저 실패/PROFILE_BUSY · 7 UI/셀렉터 실패
//   8 메뉴는 만들었지만 권한 미확인 또는 저장 결과 미확인 (수동 확인 필요)
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   CAFE_MENU_HOME, CAFE_MENU_PROFILE_MYUNGLI, CAFE_MENU_PROFILE_SAVEJEONG,
//   CAFE_MENU_HEADLESS, CAFE_MENU_CHANNEL, CAFE_MENU_TIMEOUT_SCALE,
//   CAFE_MENU_NO_SANDBOX, CAFE_MENU_PLAYWRIGHT_DIR,
//   CAFE_MENU_MOCK_BROWSER, CAFE_MENU_MOCK_SCENARIO, CAFE_MENU_MOCK_LOG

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
  UI_FAILED: 7,
  UNVERIFIED: 8,
};

const HOME_DIR = process.env.CAFE_MENU_HOME || "C:\\naver-cafe-setup";
const STATE_PATH = path.join(HOME_DIR, "state.json");
const LOG_DIR = path.join(HOME_DIR, "logs");

const RAW_SCALE = Number(process.env.CAFE_MENU_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(5, Math.round(ms * SCALE));
}
const CHROMIUM_SANDBOX = process.env.CAFE_MENU_NO_SANDBOX !== "1";

export const API_BASE = "https://apis.cafe.naver.com/cafe-manage/cafe-manage";
export const STUDIO_BOARD_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}/article/board`;

export const PERM_LABEL = {
  all: "전체",
  member: "일반회원 이상",
  staff: "매니저·스탭",
};

// 게시판 이름은 naver-cafe-daily-pack/cafe_daily_publish.mjs 의 boards[] 와 100% 같아야 한다.
// (cafe_menu_setup.mjs --selftest 가 두 팩이 같이 있으면 문자 하나까지 비교한다)
export const CAFE_DEFS = {
  myungli: {
    key: "myungli",
    slug: "moneysidejobnote",
    name: "돈이 되는 부업·재테크 노트",
    profile: process.env.CAFE_MENU_PROFILE_MYUNGLI || "C:\\myungli-profile",
    label: "myungli / moneysidejobnote",
    menus: [
      { key: "notice", name: "공지사항·이용규칙", read: "all", write: "staff" },
      { key: "welcome", name: "가입인사", read: "all", write: "all" },
      { key: "attendance", name: "출석체크", read: "all", write: "all" },
      { key: "free", name: "무료 자료·템플릿", read: "member", write: "staff" },
      { key: "sideincome", name: "부업·수익화 기록", read: "member", write: "member" },
      { key: "dividend", name: "배당·주식·세금 정리", read: "member", write: "member" },
      { key: "excel", name: "엑셀·업무 자동화 Q&A", read: "member", write: "member" },
      { key: "tools", name: "추천 도구·쇼핑커넥트", read: "member", write: "member" },
    ],
  },
  savejeong: {
    key: "savejeong",
    slug: "savejeongins",
    name: "알면 아끼는 보험·청구 노트",
    profile: process.env.CAFE_MENU_PROFILE_SAVEJEONG || "C:\\savejeong-profile",
    label: "savejeong / savejeongins",
    menus: [
      { key: "notice", name: "공지사항·광고/영업 금지 규칙", read: "all", write: "staff" },
      { key: "welcome", name: "가입인사", read: "all", write: "all" },
      { key: "attendance", name: "출석체크", read: "all", write: "all" },
      { key: "claim", name: "보험금 청구·서류 체크리스트", read: "member", write: "member" },
      { key: "terms", name: "약관·용어 쉽게 읽기", read: "member", write: "member" },
      { key: "health", name: "생활·건강·병원비 정보", read: "member", write: "member" },
      { key: "qa", name: "자유 질문방", read: "member", write: "member" },
    ],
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

const LEGACY_SLUGS = { moneysidejob_note: "moneysidejobnote", savejeong_ins: "savejeongins" };

// ------------------------------------------------------------------ 공통 유틸

let LOG_TO_FILE = false;
let CURRENT_LOG = "menu-run.log";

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

// ------------------------------------------------------------------ 인자 파싱

export function parseArgs(argv) {
  const opts = { cafeTokens: [], selftest: false, dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--cafe") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--cafe 뒤에 all | myungli | savejeong 이 필요합니다.", EXIT.ERROR);
      opts.cafeTokens.push(v);
    } else if (a.startsWith("--cafe=")) {
      opts.cafeTokens.push(a.slice("--cafe=".length));
    } else if (a === "--selftest") opts.selftest = true;
    else if (a === "--dry-run") opts.dryRun = true;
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

// ------------------------------------------------------------------ 순수 텍스트 / 판별 함수

export function normMenuName(s) {
  return String(s == null ? "" : s)
    .normalize("NFC")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
export function compact(s) {
  return String(s == null ? "" : s).normalize("NFC").replace(/\s+/g, "").toLowerCase();
}
export function normLoose(s) {
  return String(s == null ? "" : s).normalize("NFC").replace(/[\s·・._\-[\]()（）{}:：/|]/g, "").toLowerCase();
}

// 네이버 카페 게시판 이름 제한: board.BeLMQUIC.js 의 J.menuNameBytes = 40 (MS949 바이트)
export const MENU_NAME_MAX_BYTES = 40;
export function ms949Bytes(s) {
  let n = 0;
  for (const ch of String(s == null ? "" : s)) n += ch.codePointAt(0) < 0x80 ? 1 : 2;
  return n;
}

export function planMenuActions(existingNames, menus, opts = {}) {
  const names = (existingNames || []).map(normMenuName).filter(Boolean);
  return (menus || []).map((m) => {
    const t = normMenuName(m.name);
    let hit = names.find((n) => n === t) || null;
    if (!hit && opts.loose) hit = names.find((n) => n.includes(t)) || null;
    return Object.assign({}, m, { action: hit ? "skip" : "create", existingName: hit || null });
  });
}

// 앱의 권한 검증: readLevel ≤ commentWriteLevel ≤ writeLevel (level 숫자가 클수록 높은 등급)
// 옵션 텍스트(등급명) 목록에서 의미(target: all|member|staff)에 맞는 옵션 라벨을 고른다.
export function pickOptionFor(role, target, options) {
  const list = (options || []).map((o) => String(o == null ? "" : o).trim()).filter(Boolean);
  if (!list.length) return null;
  const n = (s) => compact(s);
  if (target === "all") {
    const all = list.find((o) => /^(전체공개|전체|모든회원|누구나|전체회원)$/.test(n(o)));
    if (role === "read") return all || list[0];
    if (all) return all;
    return list[0]; // 글쓰기/댓글쓰기 '전체' = 가장 낮은 등급(새싹회원 등)
  }
  if (target === "member") {
    const exact = list.find((o) => /일반(회원|멤버|등급)?/.test(n(o)) && !/새싹|우수|스탭|스태프|매니저|운영/.test(n(o)));
    if (exact) return exact;
    const loose = list.find((o) => /(회원|멤버)/.test(n(o)) && !/새싹|우수|스탭|스태프|매니저|운영/.test(n(o)));
    return loose || null;
  }
  if (target === "staff") {
    return (
      list.find((o) => /스탭|스태프/.test(n(o))) ||
      list.find((o) => /매니저|운영진|관리자|운영자/.test(n(o))) ||
      null
    );
  }
  return null;
}

export function extractCafeIdFromText(text) {
  const s = String(text || "");
  const pats = [
    /\/cafes\/(\d{3,})/,
    /\/@(\d{3,})(?:\/|$)/,
    /f-e\/cafes\/(\d{3,})/,
    /g_sClubId\s*[=:]\s*["']?(\d{3,})/i,
    /clubid\s*[=:"'\s]+["']?\s*(\d{3,})/i,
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

export function extractMenuTreeFromApi(json) {
  const candidates = [];
  if (json && Array.isArray(json.menus)) candidates.push(json.menus);
  else if (json && json.result && Array.isArray(json.result.menus)) candidates.push(json.result.menus);
  for (const arr of candidates) {
    const out = arr
      .map((m) => ({
        menuId: m && (m.menuId != null ? m.menuId : m.id != null ? m.id : null),
        menuName: m ? String(m.menuName != null ? m.menuName : m.name != null ? m.name : "") : "",
        menuType: m ? m.menuType || null : null,
        depth: m && m.depth != null ? m.depth : null,
        readLevel: m && m.readLevel != null ? m.readLevel : null,
        writeLevel: m && m.writeLevel != null ? m.writeLevel : null,
        commentWriteLevel: m && m.commentWriteLevel != null ? m.commentWriteLevel : null,
      }))
      .filter((x) => x.menuName !== "");
    if (out.length || arr.length === 0) return out;
  }
  return null;
}

function findLevelOptionArray(obj, depth = 0) {
  if (!obj || depth > 5) return null;
  if (Array.isArray(obj)) {
    if (obj.length && obj.every((x) => x && typeof x === "object" && (x.levelName != null || (x.name != null && x.level != null)))) {
      return obj.map((x) => ({ level: Number(x.level), levelName: String(x.levelName != null ? x.levelName : x.name) }));
    }
    return null;
  }
  if (typeof obj === "object") {
    if (Array.isArray(obj.levelOptions)) return findLevelOptionArray(obj.levelOptions, depth + 1);
    for (const v of Object.values(obj)) {
      const r = findLevelOptionArray(v, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

export function parseManagementContext(json) {
  if (!json || typeof json !== "object") return { levelOptions: [], cafeConditions: {} };
  let lo = findLevelOptionArray(json.levelOptions || json);
  let levelOptions = (lo || []).filter((x) => Number.isFinite(x.level) && x.levelName).sort((a, b) => a.level - b.level);
  const cc =
    (json.cafeConditions && typeof json.cafeConditions === "object" && json.cafeConditions) ||
    (json.cafe && json.cafe.cafeConditions) ||
    (json.context && json.context.cafeConditions) ||
    {};
  return { levelOptions, cafeConditions: cc, raw: json };
}

export function isLoginUrl(url) {
  return /nidlogin|nid\.naver\.com\/.*login/i.test(String(url || ""));
}
export function isLoginText(text) {
  return /네이버\s*로그인|로그인이\s*필요(합니다|해)|로그인\s*후\s*이용/i.test(String(text || ""));
}

export function isStudioBoardSnap(snap) {
  if (!snap) return false;
  const text = snap.text || "";
  if (snap.merged.clickables.some((c) => /^메뉴\s*추가\s*:/.test(String(c.ariaLabel || "")))) return true;
  if (snap.merged.inputs.some((i) => compact(i.ariaLabel) === "메뉴명")) return true;
  if (snap.merged.listItems.length > 0 && /게시판\s*관리|게시판\s*추가|메뉴\s*추가/.test(text)) return true;
  if (/게시판\s*관리/.test(text) && /게시판\s*추가|메뉴\s*추가|저장하기/.test(text)) return true;
  return false;
}

// ------------------------------------------------------------------ 상태(state.json)

export function emptyState() {
  return { version: 1, updatedAt: null, cafes: {} };
}

function migrateLegacySlugs(state) {
  if (!state || !state.cafes || typeof state.cafes !== "object") return state;
  for (const [oldSlug, newSlug] of Object.entries(LEGACY_SLUGS)) {
    const oldRec = state.cafes[oldSlug];
    if (!oldRec) continue;
    const newRec = state.cafes[newSlug];
    if (!newRec) state.cafes[newSlug] = Object.assign({}, oldRec, { slug: newSlug });
    else state.cafes[newSlug] = Object.assign({}, oldRec, newRec, { slug: newSlug });
    delete state.cafes[oldSlug];
  }
  return state;
}

export function loadState() {
  if (!fs.existsSync(STATE_PATH)) return emptyState();
  try {
    const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    if (!s || typeof s !== "object") throw new Error("state.json 형식 오류");
    if (!s.cafes || typeof s.cafes !== "object") s.cafes = {};
    if (!s.version) s.version = 1;
    return migrateLegacySlugs(s);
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
    state.cafes[slug] = { slug, name: cafe.name || slug, cafeId: null, created: null, posts: {} };
  }
  const cs = state.cafes[slug];
  if (!cs.menuSetup || typeof cs.menuSetup !== "object") cs.menuSetup = { items: {} };
  if (!cs.menuSetup.items || typeof cs.menuSetup.items !== "object") cs.menuSetup.items = {};
  return cs;
}

// 동시 실행 방지용 잠금(menu_run.lock). 15분 넘은 잠금은 죽은 실행이 남긴 것으로 본다.
const RUN_LOCK_PATH = path.join(HOME_DIR, "menu_run.lock");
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
          `다른 cafe_menu_setup.mjs 실행이 진행 중입니다(menu_run.lock, ${Math.round(age / 1000)}초 전). 열린 실행 창을 닫고 15분 뒤 다시 시도해 주세요.`,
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
  if (process.env.CAFE_MENU_MOCK_BROWSER) {
    const mod = await import(pathToFileURL(path.resolve(process.env.CAFE_MENU_MOCK_BROWSER)).href);
    const c = mod.chromium || (mod.default && mod.default.chromium) || mod.default;
    if (!c) throw new StageError("browser", "mock 브라우저 모듈에 chromium 이 없습니다.", EXIT.ERROR);
    return c;
  }
  const dirs = [
    process.env.CAFE_MENU_PLAYWRIGHT_DIR,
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
  if (process.env.CAFE_MENU_MOCK_BROWSER) return false;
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
  const headless = process.env.CAFE_MENU_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "CAFE_MENU_CHANNEL")) primary = process.env.CAFE_MENU_CHANNEL || "";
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
function cmsScanDocument() {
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
  const textOf = (el) => String((el.innerText !== undefined ? el.innerText : el.textContent) || "").replace(/\s+/g, " ").trim().slice(0, 300);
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
  const clickables = [];
  const comboboxes = [];
  const inputs = [];
  const dialogs = [];
  const listItems = [];

  document.querySelectorAll("[data-menu-key]").forEach((li) => {
    const t = textOf(li);
    if (t) listItems.push({ key: li.getAttribute("data-menu-key") || "", text: t, visible: isVisible(li) });
  });
  document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]').forEach((el) => {
    if (!isVisible(el)) return;
    const t = textOf(el);
    if (t) dialogs.push({ text: t, ref: nextRef(el) });
  });

  const clickSel =
    'button, a, [role="button"], [role="combobox"], [role="option"], [role="tab"], [role="menuitem"], [role="radio"], input[type="checkbox"], input[type="radio"]';
  document.querySelectorAll(clickSel).forEach((el) => {
    if (!isVisible(el)) return;
    const tag = String(el.tagName || "").toLowerCase();
    const role = el.getAttribute("role") || "";
    const text = textOf(el);
    const ariaLabel = ariaOf(el);
    if (!text && !ariaLabel) return;
    const disabled = !!el.disabled || el.getAttribute("aria-disabled") === "true";
    const rec = {
      ref: nextRef(el),
      tag,
      role,
      text,
      ariaLabel,
      disabled,
      expanded: el.getAttribute("aria-expanded") || null,
      inDialog: inDialog(el),
      type: el.getAttribute("type") || "",
    };
    clickables.push(rec);
    if (role === "combobox") comboboxes.push({ ref: rec.ref, ariaLabel, text, disabled, expanded: rec.expanded });
  });

  document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea').forEach((el) => {
    if (!isVisible(el)) return;
    inputs.push({
      ref: nextRef(el),
      tag: String(el.tagName || "").toLowerCase(),
      type: el.getAttribute("type") || "",
      ariaLabel: ariaOf(el),
      placeholder: el.getAttribute("placeholder") || "",
      value: String(el.value == null ? "" : el.value),
      disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
    });
  });

  return {
    url: location.href,
    title: document.title || "",
    text: String((document.body && document.body.innerText) || "").slice(0, 12000),
    clickables,
    inputs,
    comboboxes,
    dialogs,
    listItems,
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
    merged: { clickables: [], inputs: [], comboboxes: [], dialogs: [], listItems: [] },
  };
  let fi = 0;
  for (const frame of frames) {
    try {
      const s = await frame.evaluate(cmsScanDocument);
      if (s && typeof s === "object") {
        out.frames.push({ index: fi, url: safeFrameUrl(frame), textLen: String(s.text || "").length });
        out.text += (out.text ? "\n" : "") + String(s.text || "");
        for (const kind of ["clickables", "inputs", "comboboxes", "dialogs", "listItems"]) {
          for (const it of s[kind] || []) {
            out.merged[kind].push(Object.assign({}, it, { frameIndex: fi, frame }));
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
  while (Date.now() <= deadline) {
    const snap = await scanPage(page);
    if (pred(snap)) return snap;
    if (isLoginUrl(snap.url)) return null;
    await sleep(Math.min(T(400), 400));
  }
  return null;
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

// ------------------------------------------------------------------ 앱 내부 API (읽기 전용 보조)

async function fetchInPage(page, kind, url) {
  try {
    return await page.evaluate(
      async (arg) => {
        try {
          const r = await fetch(arg.url, { method: "GET", credentials: "include", headers: { accept: "application/json" } });
          const text = await r.text();
          return { status: r.status, ok: r.ok, text: text.slice(0, 500000) };
        } catch (e) {
          return { status: 0, ok: false, error: String((e && e.message) || e) };
        }
      },
      { kind, url }
    );
  } catch (e) {
    return { status: 0, ok: false, error: shortErr(e) };
  }
}

export async function readMenuTree(page, clubId) {
  const url = `${API_BASE}/v1/cafes/${clubId}/manage-menus`;
  const res = await fetchInPage(page, "cafeMenuApi", url);
  let apiError = null;
  if (res && res.status >= 200 && res.status < 300) {
    try {
      const json = JSON.parse(res.text);
      const tree = extractMenuTreeFromApi(json);
      if (tree) return { source: "api", menus: tree, apiError: null };
      apiError = "api-shape";
    } catch (e) {
      apiError = "json:" + shortErr(e);
    }
  } else {
    apiError = res ? `http-${res.status}${res.error ? ":" + res.error : ""}` : "no-result";
  }
  const snap = await scanPage(page);
  const items = snap.merged.listItems.map((li) => ({ menuId: null, menuName: li.text, key: li.key, menuType: null, source: "dom" }));
  return { source: items.length ? "dom" : "none", menus: items, apiError };
}

export async function readManagementContext(page, clubId) {
  const url = `${API_BASE}/v1/cafes/${clubId}/management-context`;
  const res = await fetchInPage(page, "cafeMenuContext", url);
  if (!res || res.status < 200 || res.status >= 300) return { levelOptions: [], cafeConditions: {}, error: res ? `http-${res.status}` : "no-result" };
  try {
    const json = JSON.parse(res.text);
    return parseManagementContext(json);
  } catch (e) {
    return { levelOptions: [], cafeConditions: {}, error: "json:" + shortErr(e) };
  }
}

async function readMenuSetting(page, clubId, menuId) {
  const url = `${API_BASE}/v1/cafes/${clubId}/manage-menus/${menuId}/setting`;
  const res = await fetchInPage(page, "cafeMenuSetting", url);
  if (!res || res.status < 200 || res.status >= 300) return null;
  try {
    const json = JSON.parse(res.text);
    return json && typeof json === "object" ? json : null;
  } catch (e) {
    return null;
  }
}

// ------------------------------------------------------------------ 진단 저장

async function dumpMenuDiagnostics(page, cafe, infoObj) {
  const stamp = timestampSlug();
  const shotPath = path.join(LOG_DIR, `err_menu_${cafe.slug}_${stamp}.png`);
  const diagPath = path.join(LOG_DIR, `diag_menu_${cafe.slug}_${stamp}.json`);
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
    cafe: { key: cafe.key, slug: cafe.slug, label: cafe.label, profile: cafe.profile },
    home: HOME_DIR,
    statePath: STATE_PATH,
    url: snap ? snap.url : "",
    title: snap ? snap.title : "",
    shot: shotOk ? shotPath : null,
    info: infoObj || {},
    textSample: snap ? String(snap.text || "").slice(0, 6000) : "",
    clickables: snap ? snap.merged.clickables.slice(0, 80).map((c) => ({ tag: c.tag, role: c.role, text: c.text, ariaLabel: c.ariaLabel, disabled: c.disabled, inDialog: c.inDialog })) : [],
    inputs: snap ? snap.merged.inputs.slice(0, 40).map((i) => ({ tag: i.tag, type: i.type, ariaLabel: i.ariaLabel, placeholder: i.placeholder, value: i.value, disabled: i.disabled })) : [],
    comboboxes: snap ? snap.merged.comboboxes.slice(0, 30) : [],
    dialogs: snap ? snap.merged.dialogs.slice(0, 20).map((d) => ({ text: d.text })) : [],
    listItems: snap ? snap.merged.listItems.slice(0, 120) : [],
    domMenuLinks: [],
  };
  try {
    if (page) {
      const html = await page.content();
      diag.domMenuLinks = extractMenusFromHtml(html).slice(0, 80);
    }
  } catch (e) {}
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

export async function resolveClubId(page, cafe, state) {
  const cs = ensureCafeState(state, cafe);
  for (const v of [cs.cafeId, cs.clubId, cs.cafe_id]) {
    const s = String(v == null ? "" : v).trim();
    if (/^\d{3,}$/.test(s)) return s;
  }
  info(`state.json 에 ${cafe.slug} cafeId 가 없어 카페 페이지에서 자동 조회합니다.`);
  try {
    await page.goto(`https://cafe.naver.com/${cafe.slug}`, { waitUntil: "domcontentloaded", timeout: T(45000) });
  } catch (e) {}
  await sleep(T(1500));
  const url = safeUrl(page);
  if (isLoginUrl(url)) throw new StageError("login", "LOGIN_REQUIRED: 네이버 로그인이 필요합니다.", EXIT.LOGIN_REQUIRED);
  let html = "";
  try {
    html = await page.content();
  } catch (e) {}
  let id = extractCafeIdFromText(url) || extractCafeIdFromText(html);
  if (!id) {
    const snap = await scanPage(page);
    id = extractCafeIdFromText(snap.text) || extractCafeIdFromText(snap.url);
    if (!id) {
      for (const c of snap.merged.clickables) {
        id = extractCafeIdFromText(c.ariaLabel) || extractCafeIdFromText(c.text);
        if (id) break;
      }
    }
  }
  if (!id) {
    throw new StageError(
      "cafeId",
      `카페 ${cafe.slug} 의 cafeId(clubId)를 state.json 과 카페 페이지에서 찾지 못했습니다. setup_cafe.mjs 를 먼저 실행해 state.json 을 만들어 주세요.`,
      EXIT.UI_FAILED
    );
  }
  cs.cafeId = id;
  saveState(state);
  return id;
}

// ------------------------------------------------------------------ 관리 페이지 진입

export function managerCandidates(clubId) {
  return [
    { url: STUDIO_BOARD_URL(clubId), via: "cafe-studio" },
    { url: `https://cafe.naver.com/ManageMenu.nhn?search.clubid=${clubId}`, via: "legacy-manage-menu" },
    { url: `https://cafe.naver.com/ManageMenu.nhn?clubid=${clubId}`, via: "legacy-manage-menu2" },
    { url: `https://cafe.naver.com/ca-fe/cafes/${clubId}/manage/menus`, via: "ca-fe-manage-menus" },
    { url: `https://cafe.naver.com/ca-fe/cafes/${clubId}/manage/boards`, via: "ca-fe-manage-boards" },
    { url: `https://cafe.naver.com/ca-fe/cafes/${clubId}/manage`, via: "ca-fe-manage" },
  ];
}

async function openMenuManager(context, page, cafe, clubId) {
  const tried = [];
  const cands = managerCandidates(clubId);
  for (let i = 0; i < cands.length; i++) {
    const { url, via } = cands[i];
    info(`관리 페이지 시도: ${url}`);
    let gotoErr = null;
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(45000) });
    } catch (e) {
      gotoErr = shortErr(e);
    }
    const finalUrl = safeUrl(page);
    if (isLoginUrl(finalUrl)) {
      throw new StageError("login", "LOGIN_REQUIRED: 관리 페이지가 네이버 로그인으로 이동했습니다. 기존 프로필의 로그인 세션을 확인해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    const waitMs = i === 0 ? T(30000) : T(3000);
    const snap = await waitForScan(page, isStudioBoardSnap, waitMs);
    tried.push({ url, via, finalUrl: safeUrl(page), ready: !!snap, gotoErr });
    if (snap) return { page, url: safeUrl(page), via, tried };
    const s = await scanPage(page);
    if (isLoginText(s.text)) {
      throw new StageError("login", "LOGIN_REQUIRED: 관리 페이지에 로그인이 필요합니다. 기존 프로필의 로그인 세션을 확인해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    info(`  → 게시판 관리 화면 신호 없음 (${safeUrl(page)})`);
  }

  // 폴백: 카페 메인 → [카페관리] 버튼 클릭 → (Cafe studio 홈이면) [게시판 관리] 클릭
  info("직접 경로에서 게시판 관리 화면을 찾지 못해 카페 메인 → 카페관리 버튼 경로를 시도합니다.");
  try {
    await page.goto(`https://cafe.naver.com/${cafe.slug}`, { waitUntil: "domcontentloaded", timeout: T(45000) });
  } catch (e) {}
  await sleep(T(1500));
  let snap = await scanPage(page);
  const isManageEntry = (c) => /카페\s*관리|cafe\s*studio|스튜디오|관리\s*홈/.test(`${c.text} ${c.ariaLabel}`.toLowerCase());
  let btn = snap.merged.clickables.find((c) => isManageEntry(c) && !c.disabled);
  if (btn) {
    const before = context.pages ? context.pages().slice() : [];
    await clickItem(btn);
    await sleep(T(2500));
    let active = page;
    try {
      const after = context.pages ? context.pages() : [];
      const fresh = after.find((p) => !before.includes(p));
      if (fresh) active = fresh;
    } catch (e) {}
    page = active;
    snap = await waitForScan(page, isStudioBoardSnap, T(15000));
    if (snap) return { page, url: safeUrl(page), via: "cafe-main-button", tried };
    const s2 = await scanPage(page);
    const nav = s2.merged.clickables.find((c) => compact(c.text) === "게시판관리" || compact(c.ariaLabel) === "게시판관리" || /게시판\s*관리/.test(c.text));
    if (nav) {
      await clickItem(nav);
      snap = await waitForScan(page, isStudioBoardSnap, T(20000));
      if (snap) return { page, url: safeUrl(page), via: "cafe-main-nav", tried };
    }
  }
  return { page: null, tried };
}

// ------------------------------------------------------------------ UI 조작

function byCombobox(snap, label) {
  const l = compact(label);
  return snap.merged.comboboxes.find((c) => compact(c.ariaLabel) === l);
}
function byInputLabel(snap, label) {
  const l = compact(label);
  return snap.merged.inputs.find((i) => compact(i.ariaLabel) === l);
}
function byButtonText(snap, text) {
  const t = compact(text);
  return snap.merged.clickables.find((c) => (c.tag === "button" || c.role === "button") && compact(c.text) === t);
}
function dialogText(snap) {
  return snap.merged.dialogs.map((d) => d.text).join(" | ");
}
function isErrorDialogText(t) {
  return /실패|오류|입력해 주세요|설정해 주세요|초과|불가|없습니다|잘못|권한이 없|다시 시도|문제가/.test(String(t || "")) && !/성공적으로\s*반영/.test(String(t || ""));
}

async function dismissResultDialogs(page, force = false) {
  for (let i = 0; i < 3; i++) {
    const snap = await scanPage(page);
    const hasResultText = /성공적으로\s*반영되었습니다|등급을.*설정해|권한을.*설정해|입력해 주세요/.test(snap.text || "");
    if (!snap.merged.dialogs.length && !(force && hasResultText)) return;
    const btns = snap.merged.clickables.filter((c) => compact(c.text) === "확인" && !c.disabled);
    const btn = btns.filter((c) => c.inDialog).pop() || btns.pop();
    if (!btn) return;
    try {
      await clickItem(btn);
    } catch (e) {
      return;
    }
    await sleep(T(300));
  }
}

async function addMenuDraft(page) {
  let snap = await scanPage(page);
  const isAddBtn = (c) =>
    /^메뉴추가:/.test(compact(c.ariaLabel || "")) && /통합/.test(compact(c.ariaLabel || "")) && !c.disabled;

  let btn = snap.merged.clickables.find(isAddBtn);
  if (!btn) {
    // 왼쪽 '게시판 추가' 패널이 접혀 있으면 펼친다
    const expand = snap.merged.clickables.find((c) => compact(c.ariaLabel) === "게시판추가패널열기");
    if (expand) {
      await clickItem(expand);
      await sleep(T(700));
      snap = await scanPage(page);
      btn = snap.merged.clickables.find(isAddBtn);
    }
  }
  if (!btn) {
    // 모바일/좁은 화면: '메뉴 추가' 버튼 → 대화상자 안의 '메뉴 추가: 통합 게시판'
    const toolbar = snap.merged.clickables.find(
      (c) => compact(c.text) === "메뉴추가" && !c.disabled && !/^메뉴추가:/.test(compact(c.ariaLabel || ""))
    );
    if (toolbar) {
      await clickItem(toolbar);
      await sleep(T(700));
      const dlg = await waitForScan(page, (s) => s.merged.clickables.some(isAddBtn), T(5000));
      if (dlg) btn = dlg.merged.clickables.find(isAddBtn);
    }
  }
  if (!btn) {
    const s = await scanPage(page);
    const dt = dialogText(s);
    throw new StageError(
      "add-button",
      "메뉴 추가 버튼(게시판 추가 패널의 '메뉴 추가: 통합 게시판')을 찾지 못했습니다." + (dt ? ` (대화상자: ${dt.slice(0, 200)})` : ""),
      EXIT.UI_FAILED
    );
  }

  await clickItem(btn);
  const snap2 = await waitForScan(page, (s) => !!byInputLabel(s, "메뉴명"), T(15000));
  if (!snap2) {
    const s = await scanPage(page);
    const dt = dialogText(s);
    throw new StageError(
      "add-form",
      "메뉴 추가 후 '메뉴명' 입력칸이 나타나지 않았습니다." + (dt ? ` (대화상자: ${dt.slice(0, 200)})` : ""),
      EXIT.UI_FAILED
    );
  }
  const inp = byInputLabel(snap2, "메뉴명");
  return { defaultName: inp.value, snap: snap2 };
}

async function fillMenuName(page, name) {
  const snap = await scanPage(page);
  const inp = byInputLabel(snap, "메뉴명");
  if (!inp) throw new StageError("menu-name-input", "'메뉴명' 입력칸을 찾지 못했습니다.", EXIT.UI_FAILED);
  await fillItem(inp, name);
  await sleep(T(250));
  const snap2 = await scanPage(page);
  const inp2 = byInputLabel(snap2, "메뉴명");
  if (!inp2 || String(inp2.value) !== String(name)) {
    throw new StageError(
      "menu-name-fill",
      `'메뉴명' 입력칸 값이 "${name}" 로 확인되지 않았습니다(현재: "${inp2 ? inp2.value : "(칸 없음)"}").`,
      EXIT.UI_FAILED
    );
  }
}

async function selectFieldOption(page, fieldLabel, role, target, ctxInfo) {
  const before = await scanPage(page);
  const cb = byCombobox(before, fieldLabel);
  if (!cb) return { ok: false, reason: "field-missing", role, target, options: [] };
  await clickItem(cb);
  const opened = await waitForScan(page, (s) => s.merged.clickables.some((c) => c.role === "option" && !c.disabled), T(5000));
  if (!opened) {
    const s = await scanPage(page);
    const dt = dialogText(s);
    return { ok: false, reason: "options-not-found", role, target, options: [], message: dt || null };
  }
  let options = opened.merged.clickables.filter((c) => c.role === "option" && !c.disabled).map((c) => c.text);
  // management-context 의 등급 순서(낮은 등급 → 높은 등급)가 있으면 그 순서로 정렬한다(글쓰기 '전체' = 가장 낮은 등급).
  if (ctxInfo && Array.isArray(ctxInfo.levelOptions) && ctxInfo.levelOptions.length) {
    const order = new Map();
    order.set(compact("전체공개"), -1);
    ctxInfo.levelOptions.forEach((l) => order.set(compact(l.levelName), Number(l.level)));
    options = options
      .map((o, i) => ({ o, i, k: order.has(compact(o)) ? order.get(compact(o)) : 1000 + i }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.o);
  }
  const label = pickOptionFor(role, target, options);
  if (!label) {
    try {
      if (page.keyboard && page.keyboard.press) await page.keyboard.press("Escape");
    } catch (e) {}
    await sleep(T(250));
    return { ok: false, reason: "option-not-found", role, target, options };
  }
  const opt = opened.merged.clickables.find((c) => c.role === "option" && !c.disabled && compact(c.text) === compact(label));
  if (!opt) {
    try {
      if (page.keyboard && page.keyboard.press) await page.keyboard.press("Escape");
    } catch (e) {}
    return { ok: false, reason: "option-click-missing", role, target, options };
  }
  await clickItem(opt);
  await sleep(T(400));
  const after = await scanPage(page);
  const cb2 = byCombobox(after, fieldLabel);
  const shown = cb2 ? cb2.text : "";
  if (compact(shown) === compact(label)) return { ok: true, role, target, label, options };
  const dt = dialogText(after);
  if (dt) {
    await dismissResultDialogs(page, true);
    return { ok: false, reason: "validation", role, target, label, options, message: dt.slice(0, 300) };
  }
  if (/등급을.*설정해/.test(after.text)) {
    await dismissResultDialogs(page, true);
    return { ok: false, reason: "validation", role, target, label, options, message: after.text.slice(0, 300) };
  }
  return { ok: false, reason: "value-mismatch", role, target, label, options, shown };
}

async function applyPermissions(page, def, ctxInfo) {
  const out = { attempted: {}, applied: {}, issues: [], commentFieldPresent: false };
  const plan = [
    ["write", "글쓰기", def.write],
    ["comment", "댓글쓰기", def.comment || def.read],
    ["read", "읽기", def.read],
  ];
  for (const [kind, label, target] of plan) {
    const before = await scanPage(page);
    const exists = !!byCombobox(before, label);
    if (!exists) {
      if (kind === "comment") continue; // 댓글쓰기 칸은 등급 미사용 카페에서 숨김
      out.issues.push({ kind, target, reason: "field-missing", label });
      continue;
    }
    if (kind === "comment") out.commentFieldPresent = true;
    out.attempted[kind] = target;
    const r = await selectFieldOption(page, label, kind, target, ctxInfo);
    if (r.ok) out.applied[kind] = r.label;
    else out.issues.push(Object.assign({ kind, label }, r));
  }
  out.ok =
    !!out.applied.write &&
    !!out.applied.read &&
    (!out.commentFieldPresent || !!out.applied.comment) &&
    out.issues.length === 0;
  return out;
}

async function waitForSaveOutcome(page) {
  const deadline = Date.now() + T(30000);
  let lastSnap = null;
  while (Date.now() <= deadline) {
    const snap = await scanPage(page);
    lastSnap = snap;
    const dt = dialogText(snap);
    const all = `${snap.text}\n${dt}`;
    if (/성공적으로\s*반영되었습니다/.test(all)) return { ok: true, message: "성공적으로 반영되었습니다." };
    if (dt && isErrorDialogText(dt)) return { ok: false, message: dt.slice(0, 400) };
    await sleep(T(400));
  }
  return { ok: false, timeout: true, message: "저장 결과(성공/오류)를 확인하지 못했습니다." };
}

async function clickSave(page) {
  const snap = await scanPage(page);
  let btn = snap.merged.clickables.find((c) => (c.tag === "button" || c.role === "button") && compact(c.text) === "저장하기" && !c.disabled);
  if (!btn) {
    const dis = snap.merged.clickables.find((c) => compact(c.text) === "저장하기" || compact(c.ariaLabel) === "저장하기");
    if (dis) {
      throw new StageError("save-button", "저장하기 버튼이 비활성화 상태입니다(메뉴명 등 입력값 확인 필요).", EXIT.UI_FAILED);
    }
    throw new StageError("save-button", "'저장하기' 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
  }
  await clickItem(btn);
  const outcome = await waitForSaveOutcome(page);
  return outcome;
}

// ------------------------------------------------------------------ 실행 (카페 1개)

async function verifySavedMenu(page, clubId, def, perm, ctxInfo) {
  let tree = await readMenuTree(page, clubId);
  let found = tree.menus.find((m) => normMenuName(m.menuName) === normMenuName(def.name)) || null;
  for (let i = 0; i < 3 && !found; i++) {
    await sleep(T(600));
    tree = await readMenuTree(page, clubId);
    found = tree.menus.find((m) => normMenuName(m.menuName) === normMenuName(def.name)) || null;
  }
  if (!found) {
    return { found: false, source: tree.source, apiError: tree.apiError || null };
  }
  const rec = { found: true, source: tree.source, menuId: found.menuId != null ? found.menuId : null, permissionVerify: null };
  if (rec.menuId != null && Object.keys(perm.applied || {}).length) {
    const setting = await readMenuSetting(page, clubId, rec.menuId);
    if (!setting) {
      rec.permissionVerify = { verifiedBy: "ui", mismatch: [] };
      return rec;
    }
    const levelByLabel = new Map();
    for (const lo of (ctxInfo && ctxInfo.levelOptions) || []) levelByLabel.set(compact(lo.levelName), Number(lo.level));
    levelByLabel.set(compact("전체공개"), 0);
    const checks = [
      ["read", "readLevel"],
      ["comment", "commentWriteLevel"],
      ["write", "writeLevel"],
    ];
    const mismatch = [];
    for (const [kind, field] of checks) {
      const lab = perm.applied[kind];
      if (!lab) continue;
      const expected = levelByLabel.has(compact(lab)) ? levelByLabel.get(compact(lab)) : null;
      const actual = setting[field] != null ? Number(setting[field]) : null;
      if (expected == null || actual == null || expected !== actual) {
        mismatch.push({ kind, field, label: lab, expected, actual });
      }
    }
    rec.permissionVerify = { verifiedBy: "api", mismatch, setting: { readLevel: setting.readLevel, commentWriteLevel: setting.commentWriteLevel, writeLevel: setting.writeLevel } };
  }
  return rec;
}

async function runCafe(cafe, opts, state) {
  const cs = ensureCafeState(state, cafe);
  info(`===== ${cafe.label} 메뉴 세팅 시작 =====`);
  const chromium = await loadChromium();
  const { context, channel } = await launchBrowser(chromium, cafe.profile);
  info(`브라우저 실행: channel=${channel} profile=${cafe.profile} headless=${process.env.CAFE_MENU_HEADLESS === "1"}`);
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

  const diagExtra = { stage: "start", clubId: null, plan: [], results: [], warnings: [] };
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

    diagExtra.stage = "open-manager";
    const opened = await openMenuManager(context, page, cafe, clubId);
    if (!opened || !opened.page) {
      throw new StageError(
        "open-manager",
        "게시판 관리 화면을 열지 못했습니다. studio/@<cafeId>/article/board · ManageMenu.nhn · ca-fe/manage · 카페관리 버튼 경로를 모두 시도했습니다.",
        EXIT.UI_FAILED
      );
    }
    page = opened.page;
    info(`관리 페이지 진입: ${safeUrl(page)} (via ${opened.via})`);

    diagExtra.stage = "read-menus";
    const ctxInfo = await readManagementContext(page, clubId);
    if (ctxInfo.levelOptions && ctxInfo.levelOptions.length) {
      info(`등급 옵션: ${ctxInfo.levelOptions.map((l) => `${l.level}:${l.levelName}`).join(", ")}`);
    } else {
      info("등급 옵션을 management-context API 에서 읽지 못했습니다(화면의 선택지로 판단합니다)." + (ctxInfo.error ? ` (${ctxInfo.error})` : ""));
    }
    let tree = await readMenuTree(page, clubId);
    if (tree.apiError) warn(`메뉴 목록 API 읽기 실패: ${tree.apiError} → 화면 DOM 목록으로 대체합니다.`);
    const existingNames = tree.menus.map((m) => m.menuName);
    info(`현재 메뉴 ${tree.menus.length}개 (source=${tree.source}): ${existingNames.join(" / ") || "(없음)"}`);
    let plan = planMenuActions(existingNames, cafe.menus, { loose: tree.source === "dom" });
    diagExtra.plan = plan.map((p) => ({ key: p.key, name: p.name, action: p.action, read: p.read, write: p.write }));
    const toCreate = plan.filter((p) => p.action === "create");
    const toSkip = plan.filter((p) => p.action === "skip");
    info(`계획: 생성 ${toCreate.length}개 · 건너뜀 ${toSkip.length}개`);
    for (const p of plan) {
      info(`  [${p.action === "create" ? "CREATE" : "SKIP"}] ${p.name} (읽기: ${PERM_LABEL[p.read]} / 쓰기: ${PERM_LABEL[p.write]})`);
    }

    if (opts.dryRun) {
      info("--dry-run: 메뉴를 추가/저장하지 않고 종료합니다.");
      return {
        cafe: cafe.key,
        slug: cafe.slug,
        dryRun: true,
        clubId,
        exitCode: EXIT.OK,
        created: [],
        skipped: toSkip.map((p) => ({ key: p.key, name: p.name })),
        warnings: [],
        source: tree.source,
      };
    }

    const created = [];
    const skipped = [];
    const warnings = [];
    diagExtra.results = created;
    diagExtra.warnings = warnings;

    for (const p of toSkip) {
      const existing = tree.menus.find((m) => normMenuName(m.menuName) === normMenuName(p.name)) || null;
      const prevRec = cs.menuSetup.items[p.key] || {};
      cs.menuSetup.items[p.key] = Object.assign({}, prevRec, {
        name: p.name,
        status: prevRec.status === "created" ? "created" : "exists",
        menuId: existing && existing.menuId != null ? existing.menuId : prevRec.menuId || null,
        lastSeenAt: nowIso(),
      });
      saveState(state);
      skipped.push({ key: p.key, name: p.name });
    }

    let idx = 0;
    for (const p of toCreate) {
      idx++;
      info(`[추가 ${idx}/${toCreate.length}] "${p.name}" (읽기: ${PERM_LABEL[p.read]} / 쓰기: ${PERM_LABEL[p.write]})`);
      diagExtra.stage = `add:${p.name}`;
      await addMenuDraft(page);
      diagExtra.stage = `name:${p.name}`;
      await fillMenuName(page, p.name);
      diagExtra.stage = `permissions:${p.name}`;
      const perm = await applyPermissions(page, p, ctxInfo);
      diagExtra.stage = `save:${p.name}`;
      const outcome = await clickSave(page);
      if (!outcome.ok) {
        if (outcome.timeout) {
          // 성공 알림을 놓쳤더라도 실제 목록에 들어갔는지 확인한다
          await sleep(T(800));
          const checkTree = await readMenuTree(page, clubId);
          const foundNow = checkTree.menus.some((m) => normMenuName(m.menuName) === normMenuName(p.name));
          if (!foundNow) {
            throw new StageError("save-result", "저장 결과를 확인하지 못했습니다(성공 알림/오류 없음, 메뉴 목록에도 없음).", EXIT.UNVERIFIED);
          }
        } else {
          throw new StageError("save-result", `저장 실패/오류: ${outcome.message}`, EXIT.UI_FAILED);
        }
      }
      await dismissResultDialogs(page, true);
      diagExtra.stage = `verify:${p.name}`;
      const verified = await verifySavedMenu(page, clubId, p, perm, ctxInfo);
      if (!verified.found) {
        cs.menuSetup.items[p.key] = Object.assign({}, cs.menuSetup.items[p.key] || {}, {
          name: p.name,
          status: "unverified",
          lastError: "저장 성공 신호 후 메뉴 목록에서 확인되지 않음",
          unverifiedAt: nowIso(),
        });
        saveState(state);
        throw new StageError(
          "verify",
          `저장 후 메뉴 목록에서 "${p.name}" 를 확인하지 못했습니다(source=${verified.source}${verified.apiError ? ", api=" + verified.apiError : ""}).`,
          EXIT.UNVERIFIED
        );
      }
      let permStatus = perm.ok ? "applied" : "unverified";
      let permIssues = perm.issues.slice();
      if (verified.permissionVerify) {
        if (verified.permissionVerify.verifiedBy === "api" && verified.permissionVerify.mismatch.length) {
          permStatus = "unverified";
          permIssues = permIssues.concat(verified.permissionVerify.mismatch.map((m) => ({ kind: m.kind, reason: "api-mismatch", detail: m })));
        }
      }
      const rec = {
        name: p.name,
        status: "created",
        menuId: verified.menuId,
        createdAt: nowIso(),
        permissions: {
          target: { read: p.read, write: p.write, comment: p.comment || p.read },
          appliedLabels: perm.applied,
          status: permStatus,
          issues: permIssues,
          commentFieldPresent: perm.commentFieldPresent,
          verifiedBy: verified.permissionVerify ? verified.permissionVerify.verifiedBy : "ui-only",
        },
      };
      cs.menuSetup.items[p.key] = rec;
      saveState(state);
      created.push(rec);
      ok(`메뉴 생성 확인: "${p.name}" (menuId=${rec.menuId != null ? rec.menuId : "?"}, 권한=${permStatus})`);
      if (permStatus !== "applied") {
        const issueText = permIssues.map((x) => `${x.kind}:${x.reason}${x.options && x.options.length ? "[" + x.options.join("/") + "]" : ""}`).join(", ");
        warnings.push({ menu: p.name, type: "permission", message: `권한 미확인/미적용 — ${issueText}. 게시판 관리에서 직접 확인해 주세요.` });
        warn(`  권한 미확인: "${p.name}" — ${issueText}`);
      }
    }

    const exitCode = warnings.length ? EXIT.UNVERIFIED : EXIT.OK;
    if (warnings.length) {
      warn("메뉴는 생성했지만 일부 권한을 확인하지 못했습니다(exit 8). 위 경고를 확인하고 게시판 관리에서 직접 설정해 주세요.");
    }
    ok(`===== ${cafe.label} 완료: created=${created.length} skipped=${skipped.length} warnings=${warnings.length} =====`);
    return {
      cafe: cafe.key,
      slug: cafe.slug,
      clubId,
      exitCode,
      created: created.map((c) => ({ key: cafe.menus.find((m) => m.name === c.name)?.key || null, name: c.name, menuId: c.menuId, permStatus: c.permissions.status })),
      skipped: skipped.map((s) => ({ key: s.key, name: s.name })),
      warnings,
      source: tree.source,
      menulistAfter: (await readMenuTree(page, clubId)).menus.map((m) => m.menuName),
    };
  } catch (e) {
    let diag = null;
    try {
      diag = await dumpMenuDiagnostics(page, cafe, Object.assign({ error: shortErr(e), code: e && e.code ? e.code : EXIT.ERROR }, diagExtra));
    } catch (e2) {}
    const wrapped = e instanceof StageError ? e : new StageError(e && e.stage ? e.stage : diagExtra.stage, shortErr(e), e && e.code ? e.code : EXIT.ERROR);
    if (diag) {
      wrapped.diagPath = diag.diagPath;
      wrapped.shotPath = diag.shotPath;
    }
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

  // 1) 정의 자체
  const my = CAFE_DEFS.myungli.menus;
  const sj = CAFE_DEFS.savejeong.menus;
  assert(my.length === 8, `myungli 메뉴 8개 (got ${my.length})`);
  assert(sj.length === 7, `savejeong 메뉴 7개 (got ${sj.length})`);
  const expectMy = [
    "공지사항·이용규칙",
    "가입인사",
    "출석체크",
    "무료 자료·템플릿",
    "부업·수익화 기록",
    "배당·주식·세금 정리",
    "엑셀·업무 자동화 Q&A",
    "추천 도구·쇼핑커넥트",
  ];
  const expectSj = [
    "공지사항·광고/영업 금지 규칙",
    "가입인사",
    "출석체크",
    "보험금 청구·서류 체크리스트",
    "약관·용어 쉽게 읽기",
    "생활·건강·병원비 정보",
    "자유 질문방",
  ];
  assert(JSON.stringify(my.map((m) => m.name)) === JSON.stringify(expectMy), "myungli 게시판 이름 목록 정본 일치");
  assert(JSON.stringify(sj.map((m) => m.name)) === JSON.stringify(expectSj), "savejeong 게시판 이름 목록 정본 일치");
  for (const cafe of [CAFE_DEFS.myungli, CAFE_DEFS.savejeong]) {
    const keys = new Set();
    for (const m of cafe.menus) {
      assert(typeof m.key === "string" && m.key.length > 0 && !keys.has(m.key), `${cafe.slug}: 메뉴 key 중복/누락 (${m.key})`);
      keys.add(m.key);
      assert(m.name === normMenuName(m.name), `${cafe.slug}: 이름 NFC/공백 정규화 유지 (${m.name})`);
      assert(ms949Bytes(m.name) <= MENU_NAME_MAX_BYTES, `${cafe.slug}: "${m.name}" MS949 ${ms949Bytes(m.name)}bytes ≤ ${MENU_NAME_MAX_BYTES}`);
      assert(["all", "member", "staff"].includes(m.read), `${cafe.slug}: 읽기 권한 값 (${m.name})`);
      assert(["all", "member", "staff"].includes(m.write), `${cafe.slug}: 쓰기 권한 값 (${m.name})`);
      const rank = { all: 0, member: 1, staff: 2 };
      assert(rank[m.read] <= rank[m.write], `${cafe.slug}: 읽기 ≤ 쓰기 (${m.name})`);
    }
  }
  // brief 표 그대로의 권한
  assert(my[0].read === "all" && my[0].write === "staff", "myungli 공지 읽기 전체 / 쓰기 매니저·스탭");
  assert(my[1].read === "all" && my[1].write === "all", "myungli 가입인사 읽기·쓰기 전체");
  assert(my[2].read === "all" && my[2].write === "all", "myungli 출석체크 읽기·쓰기 전체");
  assert(my[3].read === "member" && my[3].write === "staff", "myungli 무료 자료 읽기 일반회원 이상 / 쓰기 매니저·스탭");
  assert(my.slice(4).every((m) => m.read === "member" && m.write === "member"), "myungli 5~8 일반회원 이상");
  assert(sj[0].read === "all" && sj[0].write === "staff", "savejeong 공지 읽기 전체 / 쓰기 매니저·스탭");
  assert(sj.slice(3).every((m) => m.read === "member" && m.write === "member"), "savejeong 4~7 일반회원 이상");

  // 2) 멱등성 (planMenuActions)
  {
    const empty = planMenuActions([], my);
    assert(empty.filter((x) => x.action === "create").length === 8, "빈 카페 → 8개 create");
    const partial = planMenuActions(["자유게시판", "가입인사", "출석체크"], my);
    assert(partial.filter((x) => x.action === "skip").map((x) => x.name).join(",") === "가입인사,출석체크", "이미 있는 메뉴 skip");
    assert(partial.filter((x) => x.action === "create").length === 6, "없는 메뉴 6개만 create");
    const full = planMenuActions(my.map((m) => m.name), my);
    assert(full.every((x) => x.action === "skip"), "전부 있으면 0개 생성(재실행 무중복)");
    const nbsp = planMenuActions(["가입인사\u00a0", " 출석체크"], my);
    assert(nbsp.filter((x) => x.action === "skip").length === 2, "NBSP/공백 차이도 같은 메뉴로 skip");
    const dupe = planMenuActions([], [...my, my[0]]);
    assert(dupe.length === 9 && dupe[8].action === "create", "planMenuActions 는 입력 순서 보존");
  }

  // 3) 권한 옵션 선택
  {
    const levels = ["새싹회원", "일반회원", "우수회원", "스탭", "매니저"];
    const readOpts = ["전체공개", ...levels];
    assert(pickOptionFor("read", "all", readOpts) === "전체공개", "읽기 전체 → 전체공개");
    assert(pickOptionFor("read", "member", readOpts) === "일반회원", "읽기 일반회원 이상 → 일반회원");
    assert(pickOptionFor("read", "member", ["전체공개", "새싹멤버", "일반멤버"]) === "일반멤버", "읽기 일반회원 이상 → 일반멤버");
    assert(pickOptionFor("write", "all", levels) === "새싹회원", "쓰기 전체 → 가장 낮은 등급(새싹회원)");
    assert(pickOptionFor("write", "member", levels) === "일반회원", "쓰기 일반회원 이상 → 일반회원");
    assert(pickOptionFor("write", "staff", levels) === "스탭", "쓰기 매니저·스탭 → 스탭 우선(매니저 포함)");
    assert(pickOptionFor("write", "staff", ["새싹회원", "일반회원", "매니저"]) === "매니저", "스탭 없으면 매니저");
    assert(pickOptionFor("write", "staff", ["새싹회원", "일반회원"]) === null, "스탭/매니저 없으면 null(추측 선택 금지)");
    assert(pickOptionFor("write", "member", ["새싹회원", "우수회원"]) === null, "일반회원 없으면 null");
    assert(pickOptionFor("comment", "all", levels) === "새싹회원", "댓글 전체 → 가장 낮은 등급");
  }

  // 4) 텍스트/판별 함수
  assert(extractCafeIdFromText("https://cafe.naver.com/f-e/cafes/31837305") === "31837305", "cafeId URL 추출");
  assert(extractCafeIdFromText("window.g_sClubId = '31837326';") === "31837326", "cafeId 스크립트 추출");
  assert(extractCafeIdFromText("https://studio.cafe.naver.com/@31837305/article/board") === "31837305", "cafeId studio URL 추출");
  assert(isStudioBoardSnap({ text: "", merged: { clickables: [{ ariaLabel: "메뉴 추가: 통합 게시판" }], inputs: [], comboboxes: [], dialogs: [], listItems: [] } }), "게시판 관리 화면 판별(추가 버튼)");
  assert(!isStudioBoardSnap({ text: "접근 권한이 없습니다.", merged: { clickables: [], inputs: [], comboboxes: [], dialogs: [], listItems: [] } }), "권한 없음 화면은 관리 화면 아님");
  const parsed = extractMenusFromHtml('<a href="/ca-fe/cafes/31837305/menus/2">가입인사</a><a href="/ArticleList.nhn?search.clubid=31837305&search.menuid=3">출석체크</a>');
  assert(parsed.length === 2 && parsed[0].text === "가입인사" && parsed[1].text === "출석체크", "HTML 메뉴 링크 추출");
  const tree = extractMenuTreeFromApi({ menus: [{ menuId: 1, menuName: "자유게시판" }, { menuId: 2, menuName: "가입인사" }] });
  assert(tree && tree.length === 2 && tree[1].menuName === "가입인사", "API 메뉴 트리 파싱");
  const parsedCtx = parseManagementContext({ levelOptions: [{ level: 2, levelName: "일반회원" }, { level: 1, levelName: "새싹회원" }], cafeConditions: { gradeCafe: true } });
  assert(parsedCtx.levelOptions[0].level === 1 && parsedCtx.levelOptions[1].levelName === "일반회원", "management-context 등급 정렬");
  assert(planMenuActions(["가입인사"], my).find((x) => x.name === "가입인사").action === "skip", "가입인사 멱등 skip");

  // 5) 같은 저장소의 daily 팩과 게시판 이름 교차 확인 (있으면)
  let dailyChecked = false;
  const dailyPaths = [
    path.join(SCRIPT_DIR, "..", "naver-cafe-daily-pack", "cafe_daily_publish.mjs"),
    "C:\\naver-cafe-daily\\cafe_daily_publish.mjs",
    path.join(SCRIPT_DIR, "cafe_daily_publish.mjs"),
  ];
  for (const p of dailyPaths) {
    try {
      if (!fs.existsSync(p)) continue;
      const src = fs.readFileSync(p, "utf8");
      const grab = (key) => {
        const re = new RegExp(`${key}:\\s*\\{[\\s\\S]*?boards:\\s*\\[([\\s\\S]*?)\\]`, "m");
        const m = src.match(re);
        if (!m) return null;
        return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
      };
      const dm = grab("myungli");
      const ds = grab("savejeong");
      if (dm && ds) {
        assert(JSON.stringify(dm) === JSON.stringify(expectMy), `cafe_daily_publish.mjs myungli boards[] 와 100% 일치 (${p})`);
        assert(JSON.stringify(ds) === JSON.stringify(expectSj), `cafe_daily_publish.mjs savejeong boards[] 와 100% 일치 (${p})`);
        dailyChecked = true;
        break;
      }
    } catch (e) {}
  }

  if (errors.length) {
    console.error("SELFTEST FAILED:");
    for (const e of errors) console.error("  - " + e);
    return EXIT.ERROR;
  }
  console.log(
    `SELFTEST OK: checks=${checks} menus=15 (8+7) dailyCrossCheck=${dailyChecked ? "yes" : "skipped(파일 없음)"} idempotent=OK permissions=OK`
  );
  return EXIT.OK;
}

// ------------------------------------------------------------------ main

function printHelp() {
  console.log(`네이버 카페 2종(moneysidejobnote 8개 / savejeongins 7개) 게시판 관리 메뉴 자동 생성 스크립트

사용법:
  node cafe_menu_setup.mjs --cafe all            두 카페의 부족한 메뉴를 차례로 생성 (기존 메뉴는 SKIP)
  node cafe_menu_setup.mjs --cafe myungli        (프로필 C:\\myungli-profile)
  node cafe_menu_setup.mjs --cafe savejeong      (프로필 C:\\savejeong-profile)
  node cafe_menu_setup.mjs --cafe all --dry-run  관리 페이지 진입·현재 메뉴 읽기까지만 (추가/저장 안 함)
  node cafe_menu_setup.mjs --selftest            메뉴 정의·멱등성·권한 선택 로직 자체 검사

원칙: 기존 Chrome 프로필의 네이버 로그인 세션을 재사용합니다(재로그인·비밀번호 입력 없음).
      실패 시 logs\\diag_menu_<slug>_<ts>.json + logs\\err_menu_<slug>_<ts>.png 를 남기고 exit 7.
      메뉴는 만들었으나 권한을 확인하지 못하면 exit 8.
`);
}

function pickWorstCode(codes) {
  if (!codes || !codes.length) return EXIT.OK;
  if (codes.includes(EXIT.UI_FAILED)) return EXIT.UI_FAILED;
  if (codes.includes(EXIT.LOGIN_REQUIRED)) return EXIT.LOGIN_REQUIRED;
  if (codes.includes(EXIT.BROWSER)) return EXIT.BROWSER;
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
  try {
    keys = resolveCafeKeys(opts.cafeTokens);
  } catch (e) {
    console.error(e.message);
    return EXIT.ERROR;
  }

  LOG_TO_FILE = true;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
  CURRENT_LOG = `menu-run-${new Date().toISOString().slice(0, 10)}.log`;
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
      const r = await runCafe(cafe, opts, state);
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
        [EXIT.BROWSER]: "열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요.",
        [EXIT.UI_FAILED]: "logs 폴더의 diag_menu_*.json / err_menu_*.png 를 확인해 주세요.",
        [EXIT.UNVERIFIED]: "메뉴 목록과 권한 설정을 게시판 관리에서 직접 확인해 주세요.",
      };
      if (hints[code]) console.log("  → " + hints[code]);
      overall.push({ cafe: key, ok: false, code, error: shortErr(e), diagPath: e && e.diagPath ? e.diagPath : null, shotPath: e && e.shotPath ? e.shotPath : null });
    }
  }
  try {
    fs.writeFileSync(
      path.join(LOG_DIR, "last_menu_run.json"),
      JSON.stringify({ at: nowIso(), opts, results: overall }, null, 2) + "\n",
      "utf8"
    );
  } catch (e) {}

  console.log("\n===== SUMMARY =====");
  for (const r of overall) {
    if (r.ok) {
      const created = (r.created || []).length;
      const skipped = (r.skipped || []).length;
      const warnings = (r.warnings || []).length;
      console.log(` ${r.cafe}: OK (${r.dryRun ? "dry-run " : ""}created=${created}, skipped=${skipped}, warnings=${warnings})`);
      for (const c of r.created || []) console.log(`   + ${c.name}${c.menuId != null ? " (menuId=" + c.menuId + ")" : ""} [권한: ${c.permStatus}]`);
      for (const w of r.warnings || []) console.log(`   ! ${w.menu}: ${w.message}`);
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
