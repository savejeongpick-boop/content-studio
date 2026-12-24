#!/usr/bin/env node
// C:\naver-cafe-setup\cafe_pin_banner.mjs
// 네이버 카페 2종(moneysidejobnote / savejeongins) — 카온다(caronda) [광고/제휴] 배너 공지글 게시 + 공지 등록(상단 고정)
//
//   2026-12-24 09:35 KST 기준 계정: savejeong (프로필 C:\savejeong-profile) 이
//     · savejeongins  (clubId 31837305) — 매니저
//     · moneysidejobnote (clubId 31837326) — 매니저 위임 진행 중 / 부매니저
//   두 카페 모두 기본 프로필 C:\savejeong-profile 을 쓴다(--profile <폴더> 로 덮어쓸 수 있음).
//   글 게시판(menuId) 은 두 카페 모두 2번 = 공지 게시판.
//     · moneysidejobnote menuId 2 = "공지사항·이용규칙"
//     · savejeongins     menuId 2 = "공지사항·광고/영업 금지 규칙"
//
// 하는 일 (카페당 1회):
//   1) 공지 게시판(menuId 2) 목록을 열어 이미 같은 공지글이 있는지 확인(멱등).
//        - "[광고/제휴]" + "카온다" 제목의 글이 '공지' 로 표시돼 있으면 새로 쓰지 않고 SKIP.
//        - 같은 글이 있지만 공지 표시가 없으면 목록 화면의 공지 토글을 찾아 설정 시도(성공 시 verified).
//          토글을 찾지 못하거나 확인되지 않으면 가짜 성공 없이 진단 저장 + exit 8.
//   2) 글쓰기 화면(menuId 2)에서 제목·본문을 입력하고, banners\caronda-banner-wide-v2.png 를 업로드한다.
//        - 제목: [광고/제휴] 신차 장기렌트 비교 안내 — 카온다
//        - 본문: 제휴(광고) 고지 1줄 + 사실 안내 3줄 + 카페별 UTM 링크(카페별 정본 그대로)
//        - alt:  [광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기 (기존 배너 정본 그대로)
//   3) 등록 버튼을 누르기 전에 글쓰기 화면의 '공지로 등록' / '상단 고정' 토글을 찾아 체크한다.
//        - 화면에 '공지로 등록' 이 있으면 체크 → 이어서 '상단 고정' 이 나타나면 그것도 체크.
//        - 어느 것도 찾지 못하거나 체크 상태를 확인하지 못하면 '등록' 을 누르지 않고 진단 저장 + exit 7.
//   4) 등록 후 글 주소를 확인하고, 공지 목록과 글 화면을 다시 열어
//        (목록) 공지 표시가 있는 우리 글 + (글) 제목·본문 URL·이미지 를 확인한다. 확인 못 하면 exit 8.
//
// 법·정책 안전선 (본문·제목·alt 에 0건 — --selftest 가 검사):
//   전화번호 · 이메일 · 도로명/지번 주소 · 사고처리 · 합의 대행 · 보험금 · 사고대차 ·
//   100% · 최저가 보장 · 무료 견적 보장  (금소법·변호사법·보험업법 안전선)
//   ※ 카온다 홈페이지에 있는 전화번호·주소는 옮기지 않는다(원영님 지시: "전번은 비공개로 홈페이지 연결만").
//
// 사용법:
//   node cafe_pin_banner.mjs --cafe all                두 카페 순차 게시 + 공지 상단 고정
//   node cafe_pin_banner.mjs --cafe moneysidejobnote   moneysidejobnote 만
//   node cafe_pin_banner.mjs --cafe savejeongins       savejeongins 만
//   node cafe_pin_banner.mjs --cafe all --dry-run      목록 확인 · 글쓰기 화면/토글/파일입력 탐색까지만 (등록 안 함)
//   node cafe_pin_banner.mjs --selftest                정의·문구·금지어·판별함수 자체 검사 (브라우저 안 띄움)
//   옵션: --profile "C:\savejeong-profile" (두 카페 공통 프로필 덮어쓰기) · --help
//
// 동작 원칙(2026-12-23 ~ 12-24 실측 진단 기준 — 카페 SmartEditor ONE):
//   · 카페 SmartEditor ONE 에는 .se-main-container 가 없다. 본문은 .se-component.se-text .se-text-paragraph,
//     문단을 클릭하면 1px about:blank <iframe> 의 <body contenteditable="true"> 로 포커스가 옮겨간다.
//     화면 밖 div[contenteditable="true"](rect x = -9999)은 클릭·읽기·포커스 판정에 쓰지 않는다.
//   · 제목: textarea[placeholder="제목을 입력해주세요"].
//   · 실측 화면 문구: "작성글 공지 등록 및 공개여부 설정" / "공지로 등록" / "공개 설정" / "사진 추가".
//     '공지로 등록'·'상단 고정' 은 체크박스·라벨·role=checkbox/switch·버튼 어느 형태든 스캔해 찾는다.
//   · 등록: button "등록" → 글 주소(/articles/<id> 또는 articleid=) 로 이동하거나 "등록이 완료되었습니다" 안내.
//   · 로그인은 기존 Chrome 프로필의 네이버 쿠키(NID_AUT·NID_SES)를 재사용한다(아이디·비밀번호 입력 없음).
//   · 실패 시 logs\diag_pin_banner_<slug>_<ts>.json + logs\err_pin_banner_<slug>_<ts>.png 저장.
//   · dry-run 은 항상 logs\dry_pin_banner_<slug>_<ts>.json 를 남긴다(실화면 셀렉터 확인용).
//
// 종료 코드:
//   0 OK(게시·스킵 포함) · 1 일반 오류 · 2 로그인 필요 · 3 배너 PNG 자산 없음 · 4 브라우저 실패/PROFILE_BUSY
//   6 캡차/수동 확인 · 7 UI/셀렉터 실패(진단 파일 생성) · 8 게시·공지 고정 후 확인 실패(수동 확인 필요)
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   CAFE_PIN_HOME, CAFE_PIN_BANNER_DIR, CAFE_PIN_PROFILE_SAVEJEONGINS, CAFE_PIN_PROFILE_MONEYSIDEJOBNOTE,
//   CAFE_PIN_HEADLESS, CAFE_PIN_CHANNEL, CAFE_PIN_TIMEOUT_SCALE, CAFE_PIN_NO_SANDBOX, CAFE_PIN_PLAYWRIGHT_DIR,
//   CAFE_PIN_LOGIN_WAIT_SEC,
//   CAFE_PIN_MOCK_BROWSER, CAFE_PIN_MOCK_SCENARIO, CAFE_PIN_MOCK_LOG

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
  CAPTCHA: 6,
  UI_FAILED: 7,
  UNVERIFIED: 8,
};

const HOME_DIR = process.env.CAFE_PIN_HOME || "C:\\naver-cafe-setup";
const STATE_PATH = path.join(HOME_DIR, "pin_banner_state.json");
const LOG_DIR = path.join(HOME_DIR, "logs");

const RAW_SCALE = Number(process.env.CAFE_PIN_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(5, Math.round(ms * SCALE));
}
function numEnv(name, def) {
  const n = Number(process.env[name] || def);
  return Number.isFinite(n) && n >= 0 ? n : def;
}
const LOGIN_WAIT_MS = T(numEnv("CAFE_PIN_LOGIN_WAIT_SEC", 180) * 1000);
const CHROMIUM_SANDBOX = process.env.CAFE_PIN_NO_SANDBOX !== "1";

let LOG_TO_FILE = false;
let CURRENT_LOG = "";
function setLogFile(on) {
  LOG_TO_FILE = !!on;
  if (on) CURRENT_LOG = `pin-banner-run-${new Date().toISOString().slice(0, 10)}.log`;
}

// 정본 문구 — 글자 하나까지 그대로 (기존 카온다 배너 정본 · 브리프 원문)
export const POST_TITLE = "[광고/제휴] 신차 장기렌트 비교 안내 — 카온다";
export const DISCLOSURE_LINE = "이 게시물은 제휴(광고) 안내 글이며, 자세한 조건과 견적은 카온다 공식 홈페이지에서 확인하실 수 있습니다.";
export const ALT_TEXT = "[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기";
export const BANNER_FILE = "caronda-banner-wide-v2.png";
export const FORM_TITLE_LEGACY = "카온다 제휴 배너"; // 기존 글양식 배너 이름(참고용 — 다른 배너 자산과 짝)

// 2026-12-24: 두 카페 모두 savejeong(C:\savejeong-profile) 계정으로 게시한다.
export const DEFAULT_PROFILE = process.env.CAFE_PIN_PROFILE || "C:\\savejeong-profile";

export const CAFE_DEFS = {
  moneysidejobnote: {
    key: "moneysidejobnote",
    slug: "moneysidejobnote",
    name: "돈이 되는 부업·재테크 노트",
    clubId: "31837326",
    menuId: "2",
    board: "공지사항·이용규칙",
    label: "savejeong / moneysidejobnote",
    profile: process.env.CAFE_PIN_PROFILE_MONEYSIDEJOBNOTE || DEFAULT_PROFILE,
    linkUrl: "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe",
    alt: ALT_TEXT,
  },
  savejeongins: {
    key: "savejeongins",
    slug: "savejeongins",
    name: "알면 아끼는 보험·청구 노트",
    clubId: "31837305",
    menuId: "2",
    board: "공지사항·광고/영업 금지 규칙",
    label: "savejeong / savejeongins",
    profile: process.env.CAFE_PIN_PROFILE_SAVEJEONGINS || DEFAULT_PROFILE,
    linkUrl: "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe",
    alt: ALT_TEXT,
  },
};

const CAFE_ORDER = ["moneysidejobnote", "savejeongins"];

const ALIASES = {
  moneysidejobnote: "moneysidejobnote",
  myungli: "moneysidejobnote",
  moneysidejob_note: "moneysidejobnote",
  "moneysidejob-note": "moneysidejobnote",
  savejeongins: "savejeongins",
  savejeong: "savejeongins",
  savejeong_ins: "savejeongins",
  "savejeong-ins": "savejeongins",
  all: "all",
};

export const URLS = { base: "https://cafe.naver.com" };
export function writeUrl(cafe, clubId) {
  return `${URLS.base}/ca-fe/cafes/${clubId || cafe.clubId}/menus/${cafe.menuId}/articles/write`;
}
export function listUrlCandidates(cafe, clubId) {
  const id = clubId || cafe.clubId;
  return [
    `${URLS.base}/ca-fe/cafes/${id}/menus/${cafe.menuId}/articles`,
    `${URLS.base}/ca-fe/cafes/${id}/menus/${cafe.menuId}`,
    `${URLS.base}/f-e/cafes/${id}/menus/${cafe.menuId}`,
    `${URLS.base}/ArticleList.nhn?search.clubid=${id}&search.menuid=${cafe.menuId}`,
    `${URLS.base}/${cafe.slug}?iframe_url=/ArticleList.nhn%3Fsearch.clubid%3D${id}%26search.menuid%3D${cafe.menuId}`,
  ];
}
export function cafeByClubId(clubId) {
  const s = String(clubId == null ? "" : clubId);
  for (const k of CAFE_ORDER) if (CAFE_DEFS[k].clubId === s) return CAFE_DEFS[k];
  return null;
}

// ------------------------------------------------------------------ 법·정책 안전선 (금지어 0건)

// 브리프 원문 그대로: 전화번호, 이메일, 도로명 주소, 사고처리, 합의 대행, 보험금, 사고대차,
// 100%, 최저가 보장, 무료 견적 보장
export const BANNED_WORDS = [
  "사고처리",
  "합의 대행",
  "합의대행",
  "보험금",
  "사고대차",
  "100%",
  "최저가 보장",
  "최저가보장",
  "무료 견적 보장",
  "무료견적보장",
];
export const BANNED_PATTERNS = [
  { key: "phone", re: /01[016789][-. ]?\d{3,4}[-. ]?\d{4}|0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}/ },
  { key: "email", re: /[\w.+-]+@[\w-]+\.[\w.]{2,}/ },
  { key: "address", re: /(?:로|길|대로)\s*\d+\s*(?:번길)?|번지|아파트|빌딩|\d+층|\d+호\b/ },
];

export function normLoose(s) {
  return String(s == null ? "" : s).normalize("NFC").replace(/\s+/g, "").replace(/[·・._\-]/g, "").toLowerCase();
}

// 텍스트에서 금지 표현을 모두 찾는다. 반환: [{type, value}]
export function detectBanned(text) {
  const raw = String(text == null ? "" : text).normalize("NFC");
  const hits = [];
  const flat = raw.replace(/\s+/g, " ").toLowerCase();
  const flatLoose = raw.replace(/\s+/g, "").toLowerCase();
  for (const w of BANNED_WORDS) {
    const wl = w.replace(/\s+/g, "").toLowerCase();
    if (flatLoose.includes(wl)) hits.push({ type: "word", value: w });
  }
  for (const p of BANNED_PATTERNS) {
    const m = raw.match(p.re);
    if (m) hits.push({ type: p.key, value: m[0] });
  }
  return hits;
}

// 본문 — 고지 1줄(정본 그대로) + 사실 안내 3줄 + 카페별 UTM 링크(정본 그대로)
export function buildPostBody(cafe) {
  return [
    "카온다 신차 장기렌트 안내",
    "",
    DISCLOSURE_LINE,
    "",
    "· 카온다(caronda.co.kr)는 신차 장기렌트 차량과 조건을 비교해 볼 수 있는 공식 홈페이지입니다.",
    "· 차량·이용 기간·지역 등 원하는 조건을 입력하면 해당 조건의 내용을 카온다 공식 홈페이지에서 확인할 수 있습니다.",
    "· 실제 계약 조건과 요금은 카온다 공식 홈페이지에서 확인해 주세요.",
    "",
    "▶ 카온다 공식 홈페이지: " + cafe.linkUrl,
  ].join("\n");
}

// 발행 전 안전선 검사 — 걸리면 StageError 로 멈춘다(등록 클릭 전).
export function assertCompliant(cafe) {
  const body = buildPostBody(cafe);
  const all = [POST_TITLE, body, cafe.alt || ALT_TEXT].join("\n");
  const hits = detectBanned(all);
  if (hits.length) {
    throw new StageError(
      "compliance",
      `금지 표현이 검출돼 중단합니다: ${hits.map((h) => `${h.type}:${h.value}`).join(", ")}`,
      EXIT.ERROR
    );
  }
  return { title: POST_TITLE, body, alt: cafe.alt || ALT_TEXT, hits: 0 };
}

// 목록 행 제목이 "우리 카온다 [광고/제휴] 공지" 인지 판별 (대소문자·공백··/ 혼용 허용)
export function isCarondaBannerNoticeTitle(title) {
  const t = String(title == null ? "" : title).replace(/\s+/g, "").toLowerCase();
  if (!t.includes("카온다")) return false;
  return t.includes("광고/제휴") || t.includes("[광고/제휴]") || t.includes("광고·제휴") || t.includes("[광고·제휴]");
}

// 기존 공지가 있을 때 할 일
export function decideExistingAction(cards) {
  const list = Array.isArray(cards) ? cards : [];
  const matches = list.filter((c) => c && isCarondaBannerNoticeTitle(c.title));
  if (!matches.length) return { action: "create", matches: [] };
  const noticed = matches.find((c) => c.isNotice);
  if (noticed) return { action: "skip-existing", matches, pick: noticed };
  return { action: "pin-existing", matches, pick: matches[0] };
}

// '공지로 등록' / '상단 고정' 토글 문구 판별
export function classifyPinKind(text) {
  const t = normLoose(text);
  if (!t) return null;
  if (t.includes("공개여부") || t.includes("작성글")) return null; // 섹션 제목("작성글 공지 등록 및 공개여부 설정")
  if (t.includes("상단고정") || t.includes("상단에고정") || t.includes("고정공지") || t.includes("상단에올리")) return "topfix";
  if (/공지로등록|공지등록|공지로지정|공지로설정|공지글등록|공지등록하기|공지로올리/.test(t)) return "notice";
  return null;
}

export function extractArticleUrlFromUrl(url) {
  const s = String(url || "");
  if (!/cafe\.naver\.com/.test(s)) return null;
  if (/articleid=|articleId=|\/articles\/\d+/i.test(s)) return s;
  return null;
}
export function extractArticleIdFromUrl(url) {
  const s = String(url || "");
  let m = s.match(/\/articles\/(\d+)/);
  if (m) return m[1];
  m = s.match(/articleid=(\d+)/i);
  if (m) return m[1];
  return null;
}

// ------------------------------------------------------------------ 공통 유틸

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
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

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
  const opts = { cafeTokens: [], selftest: false, dryRun: false, help: false, profile: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--cafe") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--cafe 뒤에 all | moneysidejobnote | savejeongins 이 필요합니다.", EXIT.ERROR);
      opts.cafeTokens.push(v);
    } else if (a.startsWith("--cafe=")) {
      opts.cafeTokens.push(a.slice("--cafe=".length));
    } else if (a === "--profile" || a === "--profile-dir") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--profile 뒤에 Chrome 프로필 폴더 경로가 필요합니다.", EXIT.ERROR);
      opts.profile = v;
    } else if (a.startsWith("--profile=")) {
      opts.profile = a.slice("--profile=".length);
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
    if (!k) throw new StageError("args", `알 수 없는 카페 이름: ${t} (all | moneysidejobnote | savejeongins)`, EXIT.ERROR);
    if (k === "all") {
      for (const x of CAFE_ORDER) if (!keys.includes(x)) keys.push(x);
    } else if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}

export function resolveProfile(cafe, opts) {
  return (opts && opts.profile) || cafe.profile || DEFAULT_PROFILE;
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
  if (process.env.CAFE_PIN_BANNER_DIR) return [path.join(process.env.CAFE_PIN_BANNER_DIR, file)];
  return [
    path.join(SCRIPT_DIR, "banners", file),
    path.join(HOME_DIR, "banners", file),
    path.join(process.cwd(), "banners", file),
  ];
}

export function resolveBannerAsset() {
  const cands = assetCandidates(BANNER_FILE);
  for (const p of cands) {
    try {
      if (fs.existsSync(p)) {
        const png = readPngInfo(p);
        if (png) return { file: BANNER_FILE, path: p, width: png.width, height: png.height, bytes: png.bytes, sha256: png.sha256 };
      }
    } catch (e) {}
  }
  throw new StageError(
    "asset",
    `배너 PNG 자산을 찾지 못했습니다: ${BANNER_FILE} — banners 폴더에 내려받아 주세요. (찾는 곳: ${cands.join(" · ")})`,
    EXIT.ASSET_MISSING
  );
}

// ------------------------------------------------------------------ 상태(pin_banner_state.json) · 잠금

export function emptyState() {
  return { version: 1, updatedAt: null, cafes: {} };
}
export function loadState() {
  if (!fs.existsSync(STATE_PATH)) return emptyState();
  try {
    const s = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    if (!s || typeof s !== "object") throw new Error("state 형식 오류");
    if (!s.cafes || typeof s.cafes !== "object") s.cafes = {};
    if (!s.version) s.version = 1;
    return s;
  } catch (e) {
    try {
      fs.copyFileSync(STATE_PATH, STATE_PATH + ".corrupt-" + timestampSlug());
      warn("pin_banner_state.json 이 손상되어 백업 후 새로 시작합니다.");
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
    warn("pin_banner_state.json 저장 실패: " + shortErr(e));
  }
}
export function ensureCafeState(state, cafe) {
  if (!state.cafes || typeof state.cafes !== "object") state.cafes = {};
  const slug = cafe.slug;
  if (!state.cafes[slug]) {
    state.cafes[slug] = { slug, clubId: cafe.clubId, menuId: cafe.menuId, status: null, articleUrl: null, articleId: null };
  }
  const cs = state.cafes[slug];
  if (!cs.clubId) cs.clubId = cafe.clubId;
  if (!cs.menuId) cs.menuId = cafe.menuId;
  return cs;
}

const RUN_LOCK_PATH = path.join(HOME_DIR, "pin_banner_run.lock");
function acquireRunLock() {
  try {
    fs.mkdirSync(HOME_DIR, { recursive: true });
    if (fs.existsSync(RUN_LOCK_PATH)) {
      let age = Infinity;
      try { age = Date.now() - fs.statSync(RUN_LOCK_PATH).mtimeMs; } catch (e) {}
      if (age < T(15 * 60 * 1000)) {
        throw new StageError(
          "lock",
          `다른 cafe_pin_banner.mjs 실행이 진행 중입니다(pin_banner_run.lock, ${Math.round(age / 1000)}초 전). 열린 실행 창을 닫고 15분 뒤 다시 시도해 주세요.`,
          EXIT.BROWSER
        );
      }
      try { fs.unlinkSync(RUN_LOCK_PATH); } catch (e) {}
    }
    fs.writeFileSync(RUN_LOCK_PATH, JSON.stringify({ pid: process.pid, at: nowIso() }), "utf8");
    return true;
  } catch (e) {
    if (e instanceof StageError) throw e;
    return false;
  }
}
function releaseRunLock() {
  try { if (fs.existsSync(RUN_LOCK_PATH)) fs.unlinkSync(RUN_LOCK_PATH); } catch (e) {}
}

// ------------------------------------------------------------------ 브라우저 로딩 / 실행

async function loadChromium() {
  if (process.env.CAFE_PIN_MOCK_BROWSER) {
    const mod = await import(pathToFileURL(path.resolve(process.env.CAFE_PIN_MOCK_BROWSER)).href);
    const c = mod.chromium || (mod.default && mod.default.chromium) || mod.default;
    if (!c) throw new StageError("browser", "mock 브라우저 모듈에 chromium 이 없습니다.", EXIT.ERROR);
    return c;
  }
  const dirs = [
    process.env.CAFE_PIN_PLAYWRIGHT_DIR,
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
  if (process.env.CAFE_PIN_MOCK_BROWSER) return false;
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
  const headless = process.env.CAFE_PIN_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "CAFE_PIN_CHANNEL")) primary = process.env.CAFE_PIN_CHANNEL || "";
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

// ------------------------------------------------------------------ Playwright 헬퍼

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
async function safeTitle(page) {
  try {
    return (await page.title()) || "";
  } catch (e) {
    return "";
  }
}
async function countOf(locator) {
  try {
    const n = await locator.count();
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch (e) {
    return 0;
  }
}
export function isOffscreenRect(rect) {
  if (!rect) return true;
  const x = Number(rect.x != null ? rect.x : rect[0]);
  const w = Number(rect.width != null ? rect.width : rect[2]);
  const h = Number(rect.height != null ? rect.height : rect[3]);
  if (!Number.isFinite(x) || x < -1000) return true;
  if (!Number.isFinite(w) || w <= 0) return true;
  if (!Number.isFinite(h) || h <= 0) return true;
  return false;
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
async function pageText(page) {
  try {
    return String((await page.evaluate(function pageBodyInnerText() {
      return document.body ? document.body.innerText || "" : "";
    })) || "");
  } catch (e) {
    try {
      return String((await page.locator("body").innerText({ timeout: T(3000) })) || "");
    } catch (e2) {
      return "";
    }
  }
}
async function pageHtml(page) {
  try {
    return String((await page.content()) || "");
  } catch (e) {
    return "";
  }
}
export function detectCaptchaText(text) {
  return /자동\s*입력\s*방지|보안\s*문자|로봇이\s*아닙니다|captcha|로봇인지 확인/i.test(String(text || ""));
}
export function isLoginUrl(u) {
  return /nidlogin|nid\.naver\.com\/nidlogin|login\.naver\.com/i.test(String(u || ""));
}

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

// ------------------------------------------------------------------ 페이지 스캔 (실제 DOM evaluate)

// 글쓰기 화면 전체 스캔 — 클릭 가능한 요소(공지로 등록/상단 고정 토글 포함), 파일 입력, 이미지 컴포넌트 수.
// 이 함수는 브라우저 페이지 안에서 실행된다(외부 변수 참조 금지). ref(data-cms-ref) 로 Playwright locator 를 잡는다.
function pinWriteScanDocument() {
  var MARK = "data-cms-ref";
  try {
    document.querySelectorAll("[" + MARK + "]").forEach(function (el) { el.removeAttribute(MARK); });
  } catch (e) {}
  var seq = 0;
  function nextRef(el) {
    var v = "cms-" + ++seq;
    try { el.setAttribute(MARK, v); } catch (e) {}
    return v;
  }
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      var cs = window.getComputedStyle(el);
      if (!cs || cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
      var r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return false;
      if (r.x < -1000) return false;
      return true;
    } catch (e) { return false; }
  }
  function rectOf(el) {
    try {
      var r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    } catch (e) { return null; }
  }
  function textOf(el) {
    try {
      return String((el.innerText !== undefined ? el.innerText : el.textContent) || "").replace(/\s+/g, " ").trim().slice(0, 300);
    } catch (e) { return ""; }
  }
  function ariaOf(el) {
    try { return String(el.getAttribute("aria-label") || el.getAttribute("title") || "").slice(0, 200); } catch (e) { return ""; }
  }
  function inDialog(el) {
    try { return !!(el.closest && el.closest('[role="dialog"], [role="alertdialog"], dialog[open]')); } catch (e) { return false; }
  }
  function checkedOf(el) {
    try {
      if (el.getAttribute("aria-checked") != null) return el.getAttribute("aria-checked") === "true";
      if (el.getAttribute("aria-pressed") != null) return el.getAttribute("aria-pressed") === "true";
      if (el.getAttribute("aria-selected") != null) return el.getAttribute("aria-selected") === "true";
      if (typeof el.checked === "boolean") return el.checked;
      var d = el.getAttribute("data-checked") || el.getAttribute("data-active") || el.getAttribute("data-state");
      if (d != null) return d === "true" || d === "checked" || d === "on" || d === "active";
      var cls = String(el.className || "");
      if (/(^|[\s_-])(is[-_])?(checked|active|selected|on)($|[\s_-])/i.test(cls)) return true;
    } catch (e) {}
    return null;
  }
  function labelTextOf(el) {
    var parts = [];
    try {
      if (String(el.tagName || "").toUpperCase() === "LABEL") parts.push(textOf(el));
      var id = el.getAttribute("id");
      if (id) {
        var l = document.querySelector('label[for="' + String(id).replace(/"/g, '\\"') + '"]');
        if (l) parts.push(textOf(l));
      }
      var wrap = el.closest && el.closest("label");
      if (wrap) parts.push(textOf(wrap));
    } catch (e) {}
    var s = parts.join(" ").replace(/\s+/g, " ").trim();
    return s.slice(0, 200);
  }
  function associatedCheckedOf(el) {
    try {
      var tag = String(el.tagName || "").toUpperCase();
      if (tag === "LABEL") {
        var forId = el.getAttribute("for");
        if (forId) {
          var inp = document.getElementById(forId);
          if (inp && typeof inp.checked === "boolean") return inp.checked;
        }
        var inner = el.querySelector('input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="switch"]');
        if (inner) return checkedOf(inner);
      }
      var id2 = el.getAttribute("id");
      if (id2) {
        var l2 = document.querySelector('label[for="' + String(id2).replace(/"/g, '\\"') + '"]');
        if (l2) {
          var inner2 = l2.querySelector('input[type="checkbox"], input[type="radio"]');
          if (inner2 && typeof inner2.checked === "boolean") return inner2.checked;
        }
      }
    } catch (e) {}
    return null;
  }
  function ctxOf(el) {
    try {
      var cur = el;
      var best = "";
      for (var i = 0; i < 6 && cur; i++) {
        cur = cur.parentElement;
        if (!cur) break;
        var t = textOf(cur);
        if (!t) continue;
        if (t.length <= 200) best = t;
        else break;
      }
      return best;
    } catch (e) { return ""; }
  }

  var clickables = [];
  var clickSel = 'button, a, label, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="option"], [role="menuitem"], input[type="checkbox"], input[type="radio"]';
  try {
    document.querySelectorAll(clickSel).forEach(function (el) {
      var tag = String(el.tagName || "").toLowerCase();
      var role = el.getAttribute("role") || "";
      var type = el.getAttribute("type") || "";
      var isTick = tag === "input" && (type === "checkbox" || type === "radio");
      var vis = isVisible(el);
      if (!vis && !isTick) return;
      var text = textOf(el);
      var ariaLabel = ariaOf(el);
      var labelText = labelTextOf(el);
      if (isTick && !text && !ariaLabel && !labelText) {
        // 이름 없는 체크박스라도 id 가 있으면 남겨 둔다
        var id = el.getAttribute("id");
        if (!id) return;
      } else if (!text && !ariaLabel && !labelText && !role) {
        return;
      }
      clickables.push({
        ref: nextRef(el),
        tag: tag,
        role: role,
        type: type,
        text: text,
        ariaLabel: ariaLabel,
        labelText: labelText,
        id: el.getAttribute("id") || "",
        htmlFor: el.getAttribute("for") || "",
        checked: checkedOf(el),
        associatedChecked: associatedCheckedOf(el),
        disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
        visible: vis,
        inDialog: inDialog(el),
        ctx: ctxOf(el),
        rect: rectOf(el),
      });
    });
  } catch (e) {}

  var inputs = [];
  try {
    document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), textarea').forEach(function (el) {
      if (!isVisible(el)) return;
      inputs.push({
        ref: nextRef(el),
        tag: String(el.tagName || "").toLowerCase(),
        type: el.getAttribute("type") || "",
        placeholder: el.getAttribute("placeholder") || "",
        ariaLabel: ariaOf(el),
        value: String(el.value == null ? "" : el.value).slice(0, 200),
        id: el.getAttribute("id") || "",
        maxLength: el.getAttribute("maxlength") ? Number(el.getAttribute("maxlength")) : null,
      });
    });
  } catch (e) {}

  // file input 은 sr-only(숨김)일 수 있으므로 가시성 검사를 하지 않는다.
  var fileInputs = [];
  try {
    document.querySelectorAll('input[type="file"]').forEach(function (el) {
      fileInputs.push({
        ref: nextRef(el),
        id: el.getAttribute("id") || "",
        name: el.getAttribute("name") || "",
        ariaLabel: ariaOf(el),
        accept: el.getAttribute("accept") || "",
        multiple: !!el.multiple,
        disabled: !!el.disabled,
        inDialog: inDialog(el),
      });
    });
  } catch (e) {}

  var images = [];
  try {
    document.querySelectorAll("img").forEach(function (el) {
      images.push({ src: String(el.currentSrc || el.src || "").slice(0, 300), alt: String(el.getAttribute("alt") || "").slice(0, 120), w: el.naturalWidth || 0, h: el.naturalHeight || 0 });
    });
  } catch (e) {}

  var imageComponents = 0;
  try {
    document.querySelectorAll(".se-component.se-image, .se-component-image, .se-image").forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0 && r.x > -1000) imageComponents++;
    });
  } catch (e) {}

  var titleInputs = [];
  try {
    document.querySelectorAll('textarea[placeholder*="제목"], input[placeholder*="제목"], .se-documentTitle [contenteditable="true"], [data-a11y-title="제목"] [contenteditable="true"]').forEach(function (el) {
      titleInputs.push({ ref: nextRef(el), tag: String(el.tagName || "").toLowerCase(), placeholder: el.getAttribute("placeholder") || "", value: String(el.value || el.innerText || "").slice(0, 200) });
    });
  } catch (e) {}

  var dialogs = [];
  try {
    document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]').forEach(function (el) {
      if (!isVisible(el)) return;
      var t = textOf(el);
      if (t) dialogs.push({ text: t, ref: nextRef(el) });
    });
  } catch (e) {}

  return {
    url: location.href,
    docTitle: document.title || "",
    text: String((document.body && document.body.innerText) || "").slice(0, 16000),
    clickables: clickables.slice(0, 500),
    inputs: inputs.slice(0, 120),
    fileInputs: fileInputs.slice(0, 20),
    images: images.slice(0, 60),
    imageComponents: imageComponents,
    titleInputs: titleInputs.slice(0, 10),
    dialogs: dialogs.slice(0, 20),
  };
}

// 공지 게시판 목록 스캔 — 글 행(제목·주소·공지 표시) + 행 안의 공지 지정 버튼 후보.
function pinNoticeListScanDocument() {
  var MARK = "data-pinb-ref";
  try {
    document.querySelectorAll("[" + MARK + "]").forEach(function (el) { el.removeAttribute(MARK); });
  } catch (e) {}
  var seq = 0;
  function nextRef(el) {
    var v = "pl-" + ++seq;
    try { el.setAttribute(MARK, v); } catch (e) {}
    return v;
  }
  function norm(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      var r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return false;
      if (r.x < -1000) return false;
      var cs = window.getComputedStyle(el);
      if (!cs || cs.display === "none" || cs.visibility === "hidden") return false;
      return true;
    } catch (e) { return false; }
  }
  function textOf(el) { try { return norm(el.innerText !== undefined ? el.innerText : el.textContent).slice(0, 300); } catch (e) { return ""; } }
  function ariaOf(el) { try { return String(el.getAttribute("aria-label") || el.getAttribute("title") || "").slice(0, 200); } catch (e) { return ""; } }
  function absHref(el) {
    try {
      var h = el.getAttribute("href");
      if (!h) return "";
      return new URL(h, location.href).href;
    } catch (e) { return ""; }
  }
  function checkedOf(el) {
    try {
      if (el.getAttribute("aria-checked") != null) return el.getAttribute("aria-checked") === "true";
      if (el.getAttribute("aria-pressed") != null) return el.getAttribute("aria-pressed") === "true";
      if (typeof el.checked === "boolean") return el.checked;
    } catch (e) {}
    return null;
  }
  function labelTextOf(el) {
    var parts = [];
    try {
      if (String(el.tagName || "").toUpperCase() === "LABEL") parts.push(textOf(el));
      var id = el.getAttribute("id");
      if (id) {
        var l = document.querySelector('label[for="' + String(id).replace(/"/g, '\\"') + '"]');
        if (l) parts.push(textOf(l));
      }
      var w = el.closest && el.closest("label");
      if (w) parts.push(textOf(w));
    } catch (e) {}
    return norm(parts.join(" ")).slice(0, 200);
  }

  var cards = [];
  var seen = new Set();
  var anchors = [];
  try { anchors = Array.prototype.slice.call(document.querySelectorAll("a[href]")); } catch (e) {}

  anchors.forEach(function (a) {
    var title = textOf(a);
    if (!title) return;
    var href = absHref(a);
    var mId = href.match(/\/articles\/(\d+)/) || href.match(/[?&]articleid=(\d+)/i);
    var articleId = mId ? mId[1] : "";
    if (!articleId && !/카온다/.test(title)) return;
    var row = a.closest ? a.closest("li, tr, [role='listitem']") : null;
    if (!row) {
      var cur = a;
      var depth = 0;
      while (cur && cur.parentElement && depth < 6) {
        var p = cur.parentElement;
        var pt = norm(p.innerText || "");
        if (pt.length > 600) break;
        cur = p;
        row = p;
        depth++;
      }
      if (!row) row = a.parentElement;
    }
    if (!row || seen.has(row)) return;
    seen.add(row);
    var rowText = norm(row.innerText || title).slice(0, 400);
    var isNotice = false;
    try {
      var nodes = [row].concat(Array.prototype.slice.call(row.querySelectorAll("*")));
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var tx = norm(el.innerText !== undefined ? el.innerText : el.textContent);
        if (tx === "공지" || tx === "공지글" || tx === "상단고정" || tx === "고정") { isNotice = true; break; }
        var cls = String(el.className || "") + " " + String(el.getAttribute("aria-label") || "") + " " + String(el.getAttribute("data-type") || "") + " " + String(el.getAttribute("data-role") || "");
        if (/(^|[\s_-])(is[-_])?(notice|notice[-_]?item|badge[-_]?notice|icon[-_]?notice|top[-_]?notice|pinned)($|[\s_-])/i.test(cls)) { isNotice = true; break; }
        var dnb = el.getAttribute("data-notice") || el.getAttribute("data-is-notice") || el.getAttribute("data-pinned");
        if (dnb === "true" || dnb === "1" || dnb === "Y") { isNotice = true; break; }
      }
    } catch (e) {}

    var pinCandidates = [];
    try {
      var pcEls = row.querySelectorAll('button, a, [role="button"], [role="checkbox"], [role="switch"], input[type="checkbox"], label');
      Array.prototype.forEach.call(pcEls, function (el) {
        var tx = textOf(el) + " " + ariaOf(el) + " " + labelTextOf(el);
        var t = tx.replace(/\s+/g, "");
        if (!/공지|고정/.test(t)) return;
        if (/공지사항|전체공지로이동|공지글보기/.test(t)) return;
        pinCandidates.push({
          ref: nextRef(el),
          tag: String(el.tagName || "").toLowerCase(),
          role: el.getAttribute("role") || "",
          text: textOf(el),
          ariaLabel: ariaOf(el),
          labelText: labelTextOf(el),
          checked: checkedOf(el),
          visible: isVisible(el),
        });
      });
    } catch (e) {}

    cards.push({
      ref: nextRef(row),
      title: title.slice(0, 200),
      href: href,
      articleId: articleId,
      rowText: rowText,
      isNotice: isNotice,
      visible: isVisible(row),
      pinCandidates: pinCandidates.slice(0, 8),
    });
  });

  var clickables = [];
  try {
    document.querySelectorAll('button, [role="button"], [role="checkbox"], [role="switch"]').forEach(function (el) {
      if (!isVisible(el)) return;
      var t = textOf(el);
      var al = ariaOf(el);
      if (!t && !al) return;
      clickables.push({ ref: nextRef(el), tag: String(el.tagName || "").toLowerCase(), role: el.getAttribute("role") || "", text: t, ariaLabel: al });
    });
  } catch (e) {}

  var bodyText = String((document.body && document.body.innerText) || "");
  var hasListMarker = anchors.some(function (a) {
    var h = absHref(a);
    return /\/articles\/\d+/.test(h) || /[?&]articleid=/i.test(h);
  });
  if (!hasListMarker) {
    try {
      hasListMarker = !!document.querySelector('[class*="article-list"], [class*="articleList"], [class*="board-list"], [class*="boardList"], [class*="post-list"], .article_list');
    } catch (e) {}
  }
  if (!hasListMarker) hasListMarker = /전체글|게시글\s*목록|글쓰기|공지사항/.test(bodyText);

  var articleLinkCount = 0;
  anchors.forEach(function (a) {
    var h = absHref(a);
    if (/\/articles\/\d+/.test(h) || /[?&]articleid=/i.test(h)) articleLinkCount++;
  });

  return {
    url: location.href,
    docTitle: document.title || "",
    text: bodyText.slice(0, 16000),
    cards: cards.slice(0, 80),
    clickables: clickables.slice(0, 120),
    anchorCount: anchors.length,
    articleLinkCount: articleLinkCount,
    hasListMarker: hasListMarker,
  };
}

// 글 화면 확인용 스캔 — 제목·본문에 카온다/URL·이미지 수·공지 표시.
function pinArticleScanDocument() {
  function norm(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  var bodyText = String((document.body && document.body.innerText) || "");
  var titleText = "";
  try {
    var tEl = document.querySelector('[class*="article-title"], [class*="articleTitle"], [class*="ArticleTitle"], h3.title, .title_text, .title_subject');
    if (tEl) titleText = norm(tEl.innerText || tEl.textContent).slice(0, 200);
  } catch (e) {}
  if (!titleText) {
    try {
      var headEl = document.querySelector("h1, h2, h3");
      if (headEl) titleText = norm(headEl.innerText || headEl.textContent).slice(0, 200);
    } catch (e) {}
  }
  var images = [];
  try {
    document.querySelectorAll("img").forEach(function (el) {
      var r = el.getBoundingClientRect();
      images.push({ src: String(el.currentSrc || el.src || "").slice(0, 300), alt: String(el.getAttribute("alt") || "").slice(0, 120), w: Math.round(r.width || 0), h: Math.round(r.height || 0), naturalW: el.naturalWidth || 0 });
    });
  } catch (e) {}
  var bigImages = images.filter(function (i) { return i.w >= 200 || i.naturalW >= 200; });
  var anchors = [];
  try {
    document.querySelectorAll("a[href]").forEach(function (a) {
      var h = String(a.getAttribute("href") || "");
      if (/caronda/i.test(h) || /caronda/i.test(String(a.innerText || ""))) {
        anchors.push({ href: h.slice(0, 400), text: norm(a.innerText).slice(0, 120) });
      }
    });
  } catch (e) {}
  var hasNoticeBadge = false;
  try {
    var all = Array.prototype.slice.call(document.querySelectorAll("span, em, strong, i, [class*='badge'], [class*='notice'], [class*='icon']"));
    for (var i = 0; i < all.length; i++) {
      var tx = norm(all[i].innerText || all[i].textContent);
      if (tx === "공지" || tx === "공지글" || tx === "상단고정") { hasNoticeBadge = true; break; }
      var cls = String(all[i].className || "");
      if (/(^|[\s_-])(is[-_])?(notice|badge[-_]?notice|icon[-_]?notice)($|[\s_-])/i.test(cls)) { hasNoticeBadge = true; break; }
    }
  } catch (e) {}
  return {
    url: location.href,
    docTitle: document.title || "",
    text: bodyText.slice(0, 16000),
    titleText: titleText,
    imageCount: bigImages.length,
    images: images.slice(0, 20),
    anchors: anchors.slice(0, 20),
    hasNoticeBadge: hasNoticeBadge,
  };
}

// 글쓰기 화면의 이미지 컴포넌트 수(업로드 전/후 비교용).
function pinCountEditorImagesDocument() {
  var n = 0;
  try {
    document.querySelectorAll(".se-component.se-image, .se-component-image, .se-image").forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0 && r.x > -1000) n++;
    });
  } catch (e) {}
  return n;
}

// 현재 포커스(activeElement) 정보 — 본문 iframe 포커스 판정. (cafe_daily_publish.mjs 실측 로직 그대로)
function editorActiveElementInfo() {
  var TITLE = ".se-documentTitle, .se-component.se-documentTitle, .se-title-text, [data-a11y-title='제목'], .se-title";
  var placeholderVisible = Array.prototype.slice.call(document.querySelectorAll(".se-component.se-text .se-placeholder, .se-placeholder")).some(function (el) {
    try {
      var r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return false;
      var t = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
      return t === "내용을 입력해주세요" || /내용을\s*입력해\s*주세요/.test(t);
    } catch (e) { return false; }
  });
  var a = document.activeElement;
  if (!a) return { ok: false, placeholderVisible: placeholderVisible };
  var r = a.getBoundingClientRect ? a.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
  var tag = a.tagName || "";
  var info = {
    ok: true,
    tag: tag,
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
    placeholderVisible: placeholderVisible,
  };
  if (tag.toUpperCase() === "IFRAME") {
    info.inIframe = true;
    try {
      var d = a.contentDocument;
      if (d) {
        var b = d.body;
        var ia = d.activeElement;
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
}

// SmartEditor ONE 본문 문단 읽기 — .se-component.se-text .se-text-paragraph 만. placeholder 문단은 "" 로.
function readSeOneParagraphs() {
  var TITLE = ".se-documentTitle, .se-component.se-documentTitle, .se-title-text, [data-a11y-title='제목'], .se-title";
  var A11Y = "본문 컴포넌트 빈 줄";
  var PH_TEXT = "내용을 입력해주세요";
  function offscreen(r) { return !r || r.width <= 0 || r.height <= 0 || r.x < -1000; }
  function all(sel) { try { return Array.prototype.slice.call(document.querySelectorAll(sel)); } catch (e) { return []; } }
  var paras = all(".se-component.se-text .se-text-paragraph");
  if (!paras.length) paras = all(".se-text-paragraph");
  paras = paras.filter(function (p) { return !(p.closest && p.closest(TITLE)) && !offscreen(p.getBoundingClientRect()); });
  if (!paras.length) return { hasPara: false, count: 0, text: null };
  var lines = [];
  paras.forEach(function (p) {
    var ph = p.querySelector(".se-placeholder");
    var t = String(p.innerText != null ? p.innerText : p.textContent || "");
    t = t.split(A11Y).join("");
    if (ph) {
      var rest = t.split(PH_TEXT).join("").replace(/\s+/g, "");
      if (!rest) { lines.push(""); return; }
      t = t.split(PH_TEXT).join("");
    }
    lines.push(t);
  });
  return { hasPara: true, count: paras.length, text: lines.join("\n") };
}

// ------------------------------------------------------------------ 에디터 (SmartEditor ONE)

const SMART_ONE_COMPONENT = ".se-component.se-text";
const SMART_ONE_PARA = ".se-component.se-text .se-text-paragraph";
const SMART_ONE_PARA_LOOSE = ".se-text-paragraph";
const SMART_ONE_PLACEHOLDER = ".se-placeholder";
const SMART_ONE_PLACEHOLDER_TEXT = "내용을 입력해주세요";
const SMART_ONE_TITLE_EXCLUDE = ".se-documentTitle, .se-component.se-documentTitle, .se-title-text, [data-a11y-title='제목'], .se-title";
const SMART_ONE_EDITABLE = ".se-component.se-text [contenteditable='true']";
const SMART_ONE_PARA_CANDIDATES = [SMART_ONE_PARA, SMART_ONE_PARA_LOOSE];

const EDITOR_TITLE_SELECTORS = [
  'textarea[placeholder*="제목"]',
  'input[placeholder*="제목"]',
  ".se-documentTitle [contenteditable='true']",
  "[data-a11y-title='제목'] [contenteditable='true']",
  ".se-title-text",
];
const PUBLISH_BUTTON_RE = /^등록$/;

export function normText(s) {
  return String(s || "")
    .replace(/[\s·・._\-\[\]()（）{}:：/|]/g, "")
    .toLowerCase();
}
export function normBoardName(s) {
  return String(s == null ? "" : s).replace(/\s+/g, "").replace(/선택됨$/, "").trim();
}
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
export function cleanSmartOneText(s) {
  let t = String(s == null ? "" : s);
  for (const blind of [SMART_ONE_PLACEHOLDER_TEXT, "본문 컴포넌트 빈 줄"]) t = t.split(blind).join("");
  return t;
}
export function isEditorFocusOk(info) {
  if (!info || info.ok === false) return false;
  if (info.isTitle) return false;
  if (info.onScreen === false) return false;
  if (info.inEditor) return true;
  if (info.inIframe) return !!(info.iframeActiveEditable || info.iframeBodyEditable);
  if (info.ce === "true") return true;
  return false;
}
async function isInsideSelector(locator, sel) {
  try {
    return !!(await locator.evaluate((el, s) => {
      try { return !!(el.closest && el.closest(s)); } catch (e) { return false; }
    }, sel));
  } catch (e) {
    return false;
  }
}
async function findFirstVisible(page, selectors, opts = {}) {
  for (const frame of allFrames(page)) {
    for (const sel of selectors) {
      let loc;
      try { loc = frame.locator(sel); } catch (e) { continue; }
      const n = await countOf(loc);
      for (let i = 0; i < n; i++) {
        const el = loc.nth(i);
        if (!(await isUsableOnScreen(el))) continue;
        if (opts.exclude && (await isInsideSelector(el, opts.exclude))) continue;
        return { frame, locator: el, selector: sel };
      }
    }
  }
  return null;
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
      try { all = frame.locator(sel); } catch (e) { continue; }
      const n = await countOf(all);
      if (!n) continue;
      let pickIdx = -1;
      let lastIdx = -1;
      for (let i = 0; i < n; i++) {
        const p = all.nth(i);
        if (!(await isUsableOnScreen(p))) continue;
        if (await isInsideSelector(p, SMART_ONE_TITLE_EXCLUDE)) continue;
        lastIdx = i;
        if ((await countOf(p.locator(SMART_ONE_PLACEHOLDER))) > 0) { pickIdx = i; break; }
      }
      if (pickIdx < 0) pickIdx = lastIdx;
      if (pickIdx < 0) continue;
      return { frame, locator: all.nth(pickIdx), selector: sel, kind: "se-one", parasSel: sel, paraCount: n, pickIdx };
    }

    {
      let ce = null;
      try { ce = frame.locator(SMART_ONE_EDITABLE); } catch (e) {}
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
      try { ph = frame.locator(phSel); } catch (e) { continue; }
      const n = await countOf(ph);
      if (!n) continue;
      for (let i = 0; i < n; i++) {
        const el = ph.nth(i);
        if (!(await isUsableOnScreen(el))) continue;
        if (await isInsideSelector(el, SMART_ONE_TITLE_EXCLUDE)) continue;
        let own = "";
        try { own = String((await el.innerText({ timeout: T(1500) })) || "").replace(/\s+/g, " ").trim(); } catch (e) {}
        if (own && own !== SMART_ONE_PLACEHOLDER_TEXT) continue;
        return { frame, locator: el, selector: phSel, kind: "se-one-placeholder", parasSel: SMART_ONE_PARA, paraCount: 0, pickIdx: -1 };
      }
    }
  }
  return null;
}
async function findEditor(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const title = await findFirstVisible(page, EDITOR_TITLE_SELECTORS);
    const body = await findSmartOneBody(page);
    if (title && body) return { title, body };
    if (Date.now() >= deadline) return { title, body };
    await sleep(T(700));
  }
}
async function readSmartOneBody(frame) {
  if (!frame) return null;
  let res = null;
  try {
    res = await frame.evaluate(readSeOneParagraphs);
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
    try { return cleanSmartOneText(String((await body.locator.innerText({ timeout: T(3000) })) || "")); } catch (e) { return ""; }
  }
  const seOne = await readSmartOneBody(frame);
  if (seOne !== null) return seOne;
  try { return String((await body.locator.innerText({ timeout: T(3000) })) || ""); } catch (e) { return ""; }
}
async function getFocusInfo(frame) {
  if (!frame) return { ok: false, bodyFocused: false, isTitle: false };
  try {
    const ae = await frame.evaluate(editorActiveElementInfo);
    if (!ae || !ae.ok) return { ok: false, bodyFocused: false, isTitle: false, active: ae };
    return Object.assign({}, ae, { bodyFocused: isEditorFocusOk(ae) });
  } catch (e) {
    return { ok: false, bodyFocused: false, isTitle: false };
  }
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
  try { await body.locator.click({ timeout: T(5000), force: true }); } catch (e) {}
  await sleep(T(300));
  info = await getFocusInfo(body.frame);
  return { focused: !!info.bodyFocused, info, clicked };
}
async function clearEditorBody(page, body) {
  const f = await ensureBodyFocus(page, body);
  let info = f.info;
  const before = compactLen(await readEditorBody(body));
  if (!before) return { cleared: false, beforeLen: 0, afterLen: 0, info };
  if (!info || !info.bodyFocused || info.isTitle) return { cleared: false, beforeLen: before, afterLen: before, info, skipped: "focus-not-in-body" };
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
  const fail = (reason, info, extra) => Object.assign(
    { ok: false, method: "none", len: 0, expectedLen: compactLen(text), ratio: 0, headOk: false, tailOk: false, focusOk: false, focus: info || null, pasteErr: reason },
    extra || {}
  );

  const clr0 = await clearEditorBody(page, body);
  let info = clr0.info || (await getFocusInfo(body.frame));
  if (!info.bodyFocused) {
    const f1 = await ensureBodyFocus(page, body);
    info = f1.info || (await getFocusInfo(body.frame));
  }
  if (!info || !info.bodyFocused) return fail("editor-focus-failed", info, { cleared: !!clr0.cleared });
  if (clr0.beforeLen > 0 && !clr0.cleared) {
    return fail("clear-failed", info, { cleared: false, beforeLen: clr0.beforeLen, afterLen: clr0.afterLen, skipped: clr0.skipped || null });
  }

  // 1) 클립보드 붙여넣기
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

  // 2) insertText 폴백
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

  // 3) 줄 단위 폴백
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

// 글쓰기 화면의 게시판 선택 버튼 이름 — aria-label/text 가 "<게시판>선택됨".
async function readSelectedBoardName(page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const frame of allFrames(page)) {
      for (const sel of ['button[aria-label$="선택됨"]', '[role="button"][aria-label$="선택됨"]', 'button:has-text("선택됨")']) {
        let loc;
        try { loc = frame.locator(sel); } catch (e) { continue; }
        const n = await countOf(loc);
        for (let i = 0; i < n; i++) {
          const el = loc.nth(i);
          if (!(await isUsableOnScreen(el))) continue;
          let name = "";
          try { name = String((await el.getAttribute("aria-label")) || ""); } catch (e) {}
          name = name.replace(/선택됨$/, "").trim();
          if (!name) {
            try { name = String((await el.innerText({ timeout: T(1500) })) || "").replace(/\s+/g, " ").trim().replace(/선택됨$/, "").trim(); } catch (e) {}
          }
          if (name) return { frame, locator: el, name, selector: sel };
        }
      }
    }
    await sleep(T(attempt === 0 ? 350 : 600));
  }
  return null;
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
    if (/등록에\s*실패|등록하지\s*못|오류가\s*발생|권한이\s*없습니다|다시\s*시도해\s*주세요/.test(text)) return { status: "error", message: text.slice(0, 200), modalSeen };
    if (detectCaptchaText(text)) return { status: "captcha", message: "캡차/보안문자 감지", modalSeen };
    if (modalSeen && Date.now() - started > T(6000)) {
      return { status: "posted", articleUrl: extractArticleUrlFromUrl(safeUrl(page)), modalSeen };
    }
  }
  return { status: "timeout", modalSeen };
}

// ------------------------------------------------------------------ 스캔 래퍼 (프레임 통합)

function isAboutBlank(u) {
  return !u || /^about:blank/i.test(String(u));
}

function combinePinText(c) {
  return [c.text, c.ariaLabel, c.labelText].filter(Boolean).join(" ");
}

export function collectPinCandidates(scan) {
  const out = [];
  for (const c of scan.clickables || []) {
    const t = combinePinText(c);
    const kind = classifyPinKind(t);
    if (kind) out.push(Object.assign({}, c, { kind, combined: t }));
  }
  return out;
}

export function pinStateFromCandidates(cands) {
  const state = {
    notice: { found: false, checked: null, count: 0 },
    topfix: { found: false, checked: null, count: 0 },
  };
  for (const kind of ["notice", "topfix"]) {
    const list = (cands || []).filter((c) => c.kind === kind);
    if (!list.length) continue;
    state[kind].found = true;
    state[kind].count = list.length;
    let hasTrue = false;
    let hasFalse = false;
    for (const c of list) {
      const v =
        c.checked === true || c.associatedChecked === true
          ? true
          : c.checked === false || c.associatedChecked === false
          ? false
          : null;
      if (v === true) hasTrue = true;
      if (v === false) hasFalse = true;
    }
    state[kind].checked = hasTrue ? true : hasFalse ? false : null;
  }
  return state;
}

function summarizePinCandidate(c) {
  return {
    kind: c.kind,
    tag: c.tag,
    role: c.role,
    type: c.type,
    text: c.text,
    ariaLabel: c.ariaLabel,
    labelText: c.labelText,
    id: c.id,
    checked: c.checked,
    associatedChecked: c.associatedChecked,
    visible: c.visible,
    disabled: c.disabled,
    inDialog: c.inDialog,
    ctx: c.ctx,
  };
}

async function scanWrite(page) {
  const frames = [];
  for (const frame of allFrames(page)) {
    let res = null;
    try {
      res = await frame.evaluate(pinWriteScanDocument);
    } catch (e) {
      res = null;
    }
    if (res && typeof res === "object") frames.push(Object.assign({ frame }, res));
  }
  const merged = {
    frames,
    url: safeUrl(page),
    docTitle: "",
    text: "",
    clickables: [],
    inputs: [],
    fileInputs: [],
    images: [],
    imageComponents: 0,
    titleInputs: [],
    dialogs: [],
  };
  for (const f of frames) {
    if (f.url && !isAboutBlank(f.url)) merged.url = f.url;
    if (!merged.docTitle && f.docTitle) merged.docTitle = f.docTitle;
    merged.text += (f.text || "") + "\n";
    for (const c of f.clickables || []) merged.clickables.push(Object.assign({}, c, { frame: f.frame }));
    for (const c of f.inputs || []) merged.inputs.push(Object.assign({}, c, { frame: f.frame }));
    for (const c of f.fileInputs || []) merged.fileInputs.push(Object.assign({}, c, { frame: f.frame }));
    for (const c of f.images || []) merged.images.push(c);
    for (const c of f.titleInputs || []) merged.titleInputs.push(Object.assign({}, c, { frame: f.frame }));
    for (const c of f.dialogs || []) merged.dialogs.push(Object.assign({}, c, { frame: f.frame }));
    merged.imageComponents += Number(f.imageComponents || 0);
  }
  return merged;
}

async function scanNoticeList(page) {
  const frames = [];
  for (const frame of allFrames(page)) {
    let res = null;
    try {
      res = await frame.evaluate(pinNoticeListScanDocument);
    } catch (e) {
      res = null;
    }
    if (res && typeof res === "object") frames.push(Object.assign({ frame }, res));
  }
  const merged = { frames, url: safeUrl(page), docTitle: "", text: "", cards: [], clickables: [], hasListMarker: false, articleLinkCount: 0, anchorCount: 0 };
  for (const f of frames) {
    if (f.url && !isAboutBlank(f.url)) merged.url = f.url;
    if (!merged.docTitle && f.docTitle) merged.docTitle = f.docTitle;
    merged.text += (f.text || "") + "\n";
    for (const c of f.cards || []) {
      merged.cards.push(
        Object.assign({}, c, {
          frame: f.frame,
          pinCandidates: (c.pinCandidates || []).map((p) => Object.assign({}, p, { frame: f.frame })),
        })
      );
    }
    for (const c of f.clickables || []) merged.clickables.push(Object.assign({}, c, { frame: f.frame }));
    if (f.hasListMarker) merged.hasListMarker = true;
    merged.articleLinkCount += Number(f.articleLinkCount || 0);
    merged.anchorCount += Number(f.anchorCount || 0);
  }
  return merged;
}

async function scanArticle(page) {
  const frames = [];
  for (const frame of allFrames(page)) {
    let res = null;
    try {
      res = await frame.evaluate(pinArticleScanDocument);
    } catch (e) {
      res = null;
    }
    if (res && typeof res === "object") frames.push(Object.assign({ frame }, res));
  }
  const merged = { frames, url: safeUrl(page), docTitle: "", text: "", titleText: "", imageCount: 0, images: [], anchors: [], hasNoticeBadge: false };
  for (const f of frames) {
    if (f.url && !isAboutBlank(f.url)) merged.url = f.url;
    if (!merged.docTitle && f.docTitle) merged.docTitle = f.docTitle;
    if (!merged.titleText && f.titleText) merged.titleText = f.titleText;
    merged.text += (f.text || "") + "\n";
    merged.imageCount += Number(f.imageCount || 0);
    for (const i of f.images || []) merged.images.push(i);
    for (const a of f.anchors || []) merged.anchors.push(a);
    if (f.hasNoticeBadge) merged.hasNoticeBadge = true;
  }
  return merged;
}

async function countEditorImages(page) {
  let n = 0;
  for (const frame of allFrames(page)) {
    try {
      const c = await frame.evaluate(pinCountEditorImagesDocument);
      if (Number.isFinite(c)) n += c;
    } catch (e) {}
  }
  return n;
}

// ------------------------------------------------------------------ 목록 화면 이동 (후보 경로 순차)

async function gotoNoticeList(page, cafe) {
  const cands = listUrlCandidates(cafe);
  const tried = [];
  for (let i = 0; i < cands.length; i++) {
    const url = cands[i];
    let gotoErr = null;
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(45000) });
    } catch (e) {
      gotoErr = shortErr(e);
    }
    const deadline = Date.now() + T(i === 0 ? 15000 : 8000);
    let scan = null;
    let login = false;
    for (;;) {
      await sleep(T(600));
      if (isLoginUrl(safeUrl(page))) {
        login = true;
        break;
      }
      scan = await scanNoticeList(page);
      if (scan.hasListMarker || scan.cards.length > 0) break;
      if (Date.now() >= deadline) break;
    }
    if (login) return { ok: false, loginRequired: true, url: safeUrl(page), tried };
    if (scan && (scan.hasListMarker || scan.cards.length > 0)) return { ok: true, via: url, scan, tried };
    tried.push({ url, gotoErr, textSample: String((scan && scan.text) || "").replace(/\s+/g, " ").slice(0, 200) });
  }
  return { ok: false, loginRequired: false, tried, scan: await scanNoticeList(page) };
}

// ------------------------------------------------------------------ 공지 토글 / 이미지 업로드

function orderedPinTargets(cands, kind) {
  const list = (cands || []).filter((c) => c.kind === kind && !c.disabled);
  const pick = [];
  const pushAll = (arr) => {
    for (const c of arr) if (c && !pick.includes(c)) pick.push(c);
  };
  pushAll(list.filter((c) => c.visible && c.tag === "label"));
  pushAll(list.filter((c) => c.visible && (c.role === "checkbox" || c.role === "switch")));
  pushAll(list.filter((c) => c.visible && (c.tag === "button" || c.role === "button")));
  pushAll(list.filter((c) => c.visible && c.tag !== "input"));
  pushAll(list.filter((c) => c.tag === "input"));
  pushAll(list);
  return pick;
}

async function clickPinCandidate(page, cand) {
  const loc = cand.frame.locator(`[data-cms-ref="${cand.ref}"]`);
  try {
    await loc.scrollIntoViewIfNeeded({ timeout: T(2500) }).catch(() => {});
  } catch (e) {}
  const isTick = cand.tag === "input" && (cand.type === "checkbox" || cand.type === "radio");
  if (isTick) {
    try {
      if (typeof loc.check === "function") {
        await loc.check({ timeout: T(5000), force: true });
        return { clicked: true, how: "check" };
      }
    } catch (e) {}
    try {
      await loc.click({ timeout: T(4000), force: true });
      return { clicked: true, how: "input-click-force" };
    } catch (e) {}
    try {
      await loc.evaluate((el) => el.click());
      return { clicked: true, how: "input-dom-click" };
    } catch (e) {}
    return { clicked: false, how: "input-click-failed" };
  }
  try {
    await loc.click({ timeout: T(6000) });
    return { clicked: true, how: "click" };
  } catch (e) {
    try {
      await loc.click({ timeout: T(3000), force: true });
      return { clicked: true, how: "click-force" };
    } catch (e2) {
      return { clicked: false, how: "click-failed", error: shortErr(e2) };
    }
  }
}

// 글쓰기 화면에서 '공지로 등록' → (나타나면) '상단 고정' 토글을 체크하고 상태를 재스캔으로 확인한다.
async function applyPinControls(page) {
  const result = {
    ok: false,
    noticeFound: false,
    noticeChecked: false,
    topFixFound: false,
    topFixChecked: false,
    pinMode: null,
    toggles: [],
    error: null,
  };

  const ensureKind = async (kind) => {
    let scan = await scanWrite(page);
    let cands = collectPinCandidates(scan);
    let st = pinStateFromCandidates(cands);
    if (!st[kind].found) return { found: false, checked: false, attempts: [] };
    if (st[kind].checked === true) return { found: true, checked: true, already: true, attempts: [] };

    const targets = orderedPinTargets(cands, kind);
    const attempts = [];
    for (const t of targets.slice(0, 4)) {
      let clickRes = { clicked: false };
      try {
        clickRes = await clickPinCandidate(page, t);
      } catch (e) {
        clickRes = { clicked: false, error: shortErr(e) };
      }
      attempts.push({
        tag: t.tag,
        role: t.role,
        text: t.text || t.ariaLabel || t.labelText || "",
        visible: t.visible,
        click: clickRes,
      });
      await sleep(T(500));
      for (let i = 0; i < 3; i++) {
        scan = await scanWrite(page);
        cands = collectPinCandidates(scan);
        st = pinStateFromCandidates(cands);
        if (st[kind].checked === true) return { found: true, checked: true, already: false, attempts, how: clickRes.how || null };
        if (st[kind].checked === false) break; // 이 타깃은 실제로 토글되지 않음 → 다음 타깃
        await sleep(T(400)); // 상태 판별 불가(null)면 잠깐 더 기다려 본다
      }
    }
    scan = await scanWrite(page);
    cands = collectPinCandidates(scan);
    st = pinStateFromCandidates(cands);
    return {
      found: st[kind].found,
      checked: st[kind].checked === true,
      stateUnknown: st[kind].found && st[kind].checked === null,
      attempts,
    };
  };

  const notice = await ensureKind("notice");
  result.noticeFound = !!notice.found;
  result.noticeChecked = !!notice.checked;
  result.toggles.push(Object.assign({ kind: "notice" }, notice));
  if (notice.found && !notice.checked) {
    warn(`'공지로 등록' 토글을 찾았지만 체크 상태를 확인하지 못했습니다(${notice.stateUnknown ? "상태 판별 불가" : "클릭 후에도 꺼짐"}).`);
  }

  // 공지로 등록을 켠 뒤 '상단 고정' 토글이 새로 나타날 수 있으므로 다시 스캔해서 이어서 처리한다.
  const topfix = await ensureKind("topfix");
  result.topFixFound = !!topfix.found;
  result.topFixChecked = !!topfix.checked;
  result.toggles.push(Object.assign({ kind: "topfix" }, topfix));

  if (result.noticeChecked && result.topFixChecked) result.pinMode = "notice+topfix";
  else if (result.noticeChecked) result.pinMode = "notice-only";
  else if (result.topFixChecked) result.pinMode = "topfix-only";

  result.ok = result.noticeChecked || result.topFixChecked;
  if (!result.ok) {
    if (!result.noticeFound && !result.topFixFound) result.error = "pin-toggle-not-found";
    else if (notice.stateUnknown || topfix.stateUnknown) result.error = "pin-toggle-state-unverifiable";
    else result.error = "pin-toggle-not-checked";
  }
  return result;
}

function pickImageFileInput(scan) {
  const list = (scan.fileInputs || []).filter((f) => !f.disabled);
  const img = list.filter((f) => !f.accept || /image|\*\/\*|\.png|\.jpe?g|\.webp/i.test(String(f.accept)));
  return img[0] || list[0] || null;
}

async function clickPhotoAdd(page) {
  const findByText = (scan, re) => {
    for (const c of scan.clickables || []) {
      if (!c.visible || c.disabled) continue;
      const t = normLoose([c.text, c.ariaLabel].filter(Boolean).join(" "));
      if (re.test(t)) return c;
    }
    return null;
  };
  let scan = await scanWrite(page);
  let cand = findByText(scan, /^사진추가$|사진추가/);
  if (cand) {
    try {
      await cand.frame.locator(`[data-cms-ref="${cand.ref}"]`).click({ timeout: T(5000) });
      return { clicked: true, how: "사진 추가" };
    } catch (e) {}
  }
  // '사진' 툴바 버튼을 누른 뒤 '사진 추가' 메뉴를 찾는다.
  const photoBtn = findByText(scan, /^사진$|^사진$/);
  if (photoBtn) {
    try {
      await photoBtn.frame.locator(`[data-cms-ref="${photoBtn.ref}"]`).click({ timeout: T(5000) });
      await sleep(T(600));
      scan = await scanWrite(page);
      cand = findByText(scan, /사진추가/);
      if (cand) {
        await cand.frame.locator(`[data-cms-ref="${cand.ref}"]`).click({ timeout: T(5000) });
        return { clicked: true, how: "사진 → 사진 추가" };
      }
    } catch (e) {}
  }
  return { clicked: false, how: null };
}

async function uploadBannerImage(page, imagePath) {
  let scan = await scanWrite(page);
  let fi = pickImageFileInput(scan);
  if (fi) {
    try {
      await fi.frame.locator(`[data-cms-ref="${fi.ref}"]`).setInputFiles(imagePath);
      return { ok: true, method: "existing-file-input", fileInput: { accept: fi.accept || "", ariaLabel: fi.ariaLabel || "" } };
    } catch (e) {
      warn("기존 file input 에 setInputFiles 실패: " + shortErr(e));
    }
  }

  let fcPromise = null;
  try {
    if (typeof page.waitForEvent === "function") {
      fcPromise = page.waitForEvent("filechooser", { timeout: T(4000) }).catch(() => null);
    }
  } catch (e) {}

  const clicked = await clickPhotoAdd(page);
  if (fcPromise) {
    const fc = await fcPromise;
    if (fc && typeof fc.setFiles === "function") {
      await fc.setFiles(imagePath);
      return { ok: true, method: "filechooser", clicked };
    }
  }
  await sleep(T(700));
  scan = await scanWrite(page);
  fi = pickImageFileInput(scan);
  if (fi) {
    try {
      await fi.frame.locator(`[data-cms-ref="${fi.ref}"]`).setInputFiles(imagePath);
      return { ok: true, method: "post-click-file-input", clicked };
    } catch (e) {
      return { ok: false, reason: "set-input-files-failed:" + shortErr(e), clicked };
    }
  }
  return { ok: false, reason: "image-file-input-not-found", clicked };
}

async function waitForEditorImages(page, target, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let n = 0;
  for (;;) {
    n = await countEditorImages(page);
    if (n >= target) return { ok: true, count: n };
    if (Date.now() >= deadline) return { ok: false, count: n };
    await sleep(T(600));
  }
}

async function trySetImageAlt(page, altText) {
  const scan = await scanWrite(page);
  const cand = (scan.inputs || []).find((i) => {
    const s = normLoose([i.placeholder, i.ariaLabel].filter(Boolean).join(" "));
    return /대체텍스트|대체문구|alt/.test(s);
  });
  if (!cand) return { applied: false, reason: "alt-input-not-found" };
  try {
    const loc = cand.frame.locator(`[data-cms-ref="${cand.ref}"]`);
    await loc.fill(altText, { timeout: T(4000) });
    return { applied: true, reason: "filled" };
  } catch (e) {
    return { applied: false, reason: "fill-failed:" + shortErr(e) };
  }
}

// 목록 화면에서 기존(공지 표시 없는) 우리 글에 '공지' 지정을 시도한다.
async function tryPinExistingFromList(page, cafe, card) {
  const cands = (card.pinCandidates || []).filter((c) => !c.disabled);
  if (!cands.length) return { ok: false, reason: "no-row-pin-control", tried: [] };
  const tried = [];
  for (const c of cands.slice(0, 4)) {
    let clicked = false;
    try {
      const loc = c.frame.locator(`[data-pinb-ref="${c.ref}"]`);
      if (c.tag === "input" && typeof loc.check === "function") {
        await loc.check({ timeout: T(5000), force: true }).catch(() => {});
        clicked = true;
      } else {
        await loc.click({ timeout: T(6000) });
        clicked = true;
      }
    } catch (e) {
      tried.push({ text: c.text || c.ariaLabel || "", clicked: false, error: shortErr(e) });
      continue;
    }
    tried.push({ text: c.text || c.ariaLabel || "", clicked });
    await sleep(T(700));
    const scan2 = await scanNoticeList(page);
    const dec = decideExistingAction(scan2.cards);
    if (dec.action === "skip-existing") return { ok: true, tried, scan: scan2 };
  }
  return { ok: false, reason: "pin-click-not-confirmed", tried };
}

// ------------------------------------------------------------------ 게시 후 재확인

async function verifyAfterPost(page, cafe, postedUrl) {
  const out = { ok: false, listNotice: false, listMatch: null, articleUrl: postedUrl || null, articleOk: false, article: null, notes: [] };
  const postedId = extractArticleIdFromUrl(postedUrl || "");

  // 1) 공지 목록 다시 열어 우리 글이 '공지' 로 보이는지 확인
  let scanList = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const L = await gotoNoticeList(page, cafe);
    if (L.ok && L.scan) {
      scanList = L.scan;
      const dec = decideExistingAction(L.scan.cards);
      if (dec.action === "skip-existing") {
        const matches = dec.matches || [];
        const pick = (postedId && matches.find((m) => m.articleId === postedId)) || dec.pick || matches[0] || null;
        out.listMatch = pick;
        out.listNotice = true;
        if (pick && pick.href) out.articleUrl = pick.href;
        break;
      }
      if (dec.matches && dec.matches.length) out.listMatch = dec.matches[0];
    }
    out.notes.push(`list-attempt-${attempt + 1}-not-noticed`);
    await sleep(T(1200));
  }

  // 2) 글 화면에서 제목·본문 URL·이미지 확인
  const artUrl = out.articleUrl;
  if (artUrl) {
    try {
      await page.goto(artUrl, { waitUntil: "domcontentloaded", timeout: T(45000) });
    } catch (e) {}
    await sleep(T(1500));
    for (let attempt = 0; attempt < 3; attempt++) {
      const art = await scanArticle(page);
      out.article = {
        url: art.url,
        titleText: art.titleText,
        hasNoticeBadge: art.hasNoticeBadge,
        imageCount: art.imageCount,
        anchors: art.anchors,
        textSample: String(art.text || "").slice(0, 800),
      };
      const hay = (art.text || "") + "\n" + (art.titleText || "");
      const linkOk = /caronda\.co\.kr/i.test(hay);
      const imageOk = art.imageCount >= 1;
      out.articleOk = linkOk && imageOk;
      if (out.articleOk) break;
      out.notes.push(`article-attempt-${attempt + 1}: link=${linkOk} image=${imageOk} (count=${art.imageCount})`);
      await sleep(T(1200));
    }
  } else {
    out.notes.push("article-url-missing");
  }

  out.ok = out.listNotice && out.articleOk;
  return out;
}

// ------------------------------------------------------------------ 진단 JSON + 스크린샷

async function dumpDiagnostics(page, cafe, infoObj, prefix = "diag_pin_banner", shotToo = true) {
  const stamp = timestampSlug();
  const shotPath = path.join(LOG_DIR, (prefix === "dry_pin_banner" ? `dry_pin_banner_${cafe.slug}_${stamp}.png` : `err_pin_banner_${cafe.slug}_${stamp}.png`));
  const diagPath = path.join(LOG_DIR, `${prefix}_${cafe.slug}_${stamp}.json`);
  let shotOk = false;
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {}
  if (shotToo && page) {
    try {
      await page.screenshot({ path: shotPath, fullPage: true, timeout: T(15000) });
      shotOk = true;
    } catch (e) {}
  }
  let wscan = null;
  let lscan = null;
  try { if (page) wscan = await scanWrite(page); } catch (e) {}
  try { if (page) lscan = await scanNoticeList(page); } catch (e) {}
  const pinCands = wscan ? collectPinCandidates(wscan) : [];
  const diag = {
    at: nowIso(),
    prefix,
    cafe: {
      key: cafe.key,
      slug: cafe.slug,
      clubId: cafe.clubId,
      menuId: cafe.menuId,
      board: cafe.board,
      profile: cafe.profile,
      linkUrl: cafe.linkUrl,
      alt: cafe.alt,
    },
    home: HOME_DIR,
    statePath: STATE_PATH,
    url: safeUrl(page),
    pageTitle: await safeTitle(page),
    shot: shotOk ? shotPath : null,
    info: infoObj || {},
    textSample: wscan ? String(wscan.text || "").slice(0, 6000) : "",
    pinCandidates: pinCands.map(summarizePinCandidate).slice(0, 30),
    clickables: wscan
      ? wscan.clickables.slice(0, 120).map((c) => ({
          tag: c.tag, role: c.role, type: c.type, text: c.text, ariaLabel: c.ariaLabel, labelText: c.labelText,
          id: c.id, htmlFor: c.htmlFor, checked: c.checked, associatedChecked: c.associatedChecked,
          visible: c.visible, disabled: c.disabled, inDialog: c.inDialog, ctx: c.ctx,
        }))
      : [],
    inputs: wscan ? wscan.inputs.slice(0, 60) : [],
    fileInputs: wscan ? wscan.fileInputs.slice(0, 20) : [],
    images: wscan ? wscan.images.slice(0, 30) : [],
    dialogs: wscan ? wscan.dialogs.slice(0, 20).map((d) => ({ text: d.text })) : [],
    listTextSample: lscan ? String(lscan.text || "").slice(0, 4000) : "",
    listCards: lscan ? lscan.cards.slice(0, 40).map((c) => ({ title: c.title, href: c.href, articleId: c.articleId, isNotice: c.isNotice, rowText: c.rowText, pinCandidates: (c.pinCandidates || []).map((p) => ({ text: p.text, ariaLabel: p.ariaLabel, checked: p.checked, visible: p.visible })) })) : [],
    listClickables: lscan ? lscan.clickables.slice(0, 60) : [],
    fallbackNote:
      "글쓰기 화면에서 '공지로 등록'/'상단 고정' 토글을 찾지 못했거나 상태를 확인하지 못한 경우: 이 JSON 의 clickables·textSample·pinCandidates 를 그대로 보내 주세요. " +
      "대안: 카페 공지 목록(menuId 2)의 행 관리 버튼, 또는 Cafe Studio(@<clubId>)의 공지 설정 화면에서 직접 공지를 지정할 수 있습니다.",
  };
  try {
    fs.writeFileSync(diagPath, JSON.stringify(diag, null, 2), "utf8");
  } catch (e) {}
  warn(`진단 저장: ${shotOk ? shotPath : "(스크린샷 없음)"} / ${diagPath}`);
  return { shotPath: shotOk ? shotPath : null, diagPath, diag };
}

// ------------------------------------------------------------------ 카페 1곳 실행

let dialogLog = [];
const dialogBound = new WeakSet();

async function getPage(context) {
  let pages = [];
  try { pages = context.pages(); } catch (e) {}
  let page = pages && pages.length ? pages[0] : null;
  if (!page) page = await context.newPage();
  if (page && !dialogBound.has(page)) {
    dialogBound.add(page);
    try {
      page.on("dialog", (d) => {
        try { dialogLog.push({ message: d && d.message ? d.message() : "", type: d && d.type ? d.type() : "" }); } catch (e) {}
        try { if (d && typeof d.accept === "function") Promise.resolve(d.accept()).catch(() => {}); } catch (e) {}
      });
    } catch (e) {}
  }
  return page;
}

function failWithDiag(stage, code, baseMsg, diag) {
  const e = new StageError(stage, `${baseMsg} 진단: ${diag.diagPath}`, code);
  e.diagPath = diag.diagPath;
  e.shotPath = diag.shotPath;
  return e;
}

async function fillTitleField(page, ed, title) {
  try {
    await ed.title.locator.click({ timeout: T(8000) }).catch(() => {});
    await ed.title.locator.fill(title, { timeout: T(8000) });
    await sleep(T(300));
    const tv = String((await ed.title.locator.inputValue({ timeout: T(2000) }).catch(() => "")) || "");
    if (tv && normText(tv) !== normText(title)) {
      await ed.title.locator.fill(title, { timeout: T(8000) });
    }
    const tv2 = String((await ed.title.locator.inputValue({ timeout: T(2000) }).catch(() => "")) || "");
    return { ok: !tv2 || normText(tv2) === normText(title), value: tv2, method: "fill" };
  } catch (e) {
    try {
      await ed.title.locator.click({ timeout: T(8000) });
      await page.keyboard.press("Control+A");
      await page.keyboard.insertText(title);
      await sleep(T(300));
      return { ok: true, method: "insertText" };
    } catch (e2) {
      return { ok: false, error: shortErr(e2) };
    }
  }
}

async function runCafe(cafe, opts, state, context, asset) {
  const cs = ensureCafeState(state, cafe);
  const profile = resolveProfile(cafe, opts);
  dialogLog = [];
  const page = await getPage(context);

  // 0) 로그인 쿠키 확인
  const logged = await hasNaverLogin(context);
  if (!logged) {
    throw new StageError(
      "login",
      `LOGIN_REQUIRED: 네이버 로그인 쿠키(NID_AUT·NID_SES)가 없습니다. ${profile} 프로필로 네이버 로그인된 Chrome 세션을 확인해 주세요(스크립트는 재로그인하지 않습니다).`,
      EXIT.LOGIN_REQUIRED
    );
  }

  // 0-b) 법·정책 안전선 검사 (제목·본문·alt 금지 표현 0건)
  const comp = assertCompliant(cafe);
  const body = comp.body;
  info(`제목: ${POST_TITLE}`);
  info(`본문 ${compactLen(body)}자 · 금지 표현 0건 · 링크 ${cafe.linkUrl} · alt ${cafe.alt}`);
  info(`계정/프로필: ${profile} · 게시판: menuId ${cafe.menuId} (${cafe.board})`);

  // 1) 공지 게시판 목록 확인 (멱등)
  info(`[1/6] 공지 게시판 목록 확인 — menuId ${cafe.menuId}`);
  const L = await gotoNoticeList(page, cafe);
  if (L.loginRequired) {
    throw new StageError(
      "login",
      `LOGIN_REQUIRED: 공지 목록 화면이 네이버 로그인으로 이동했습니다. ${profile} 프로필 세션을 확인해 주세요.`,
      EXIT.LOGIN_REQUIRED
    );
  }
  if (!L.ok || !L.scan) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "list-not-ready", tried: L.tried || [] });
    throw failWithDiag("list", EXIT.UI_FAILED, `공지 게시판 목록 화면을 열지 못했습니다(후보 ${(L.tried || []).length}개 모두 목록 마커 없음).`, diag);
  }
  if (detectCaptchaText(L.scan.text)) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "captcha-on-list", listUrl: L.via });
    throw failWithDiag("captcha", EXIT.CAPTCHA, "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요.", diag);
  }
  const decision = decideExistingAction(L.scan.cards);
  info(`목록 카드 ${L.scan.cards.length}개 · 카온다 [광고/제휴] 일치 ${decision.matches.length}개 → ${decision.action}`);

  // 목록에서 글 링크를 하나도 읽지 못한 경우 — 이전에 우리 공지글을 올린 기록이 있으면
  // 멱등 확인이 불가능한 화면 구조일 수 있으므로 중복 게시를 하지 않고 진단 후 멈춘다.
  if (!L.scan.articleLinkCount && !L.scan.cards.length && (cs.pinnedNotice || cs.status === "posted")) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "list-links-unreadable", articleLinkCount: 0, cards: 0 });
    throw failWithDiag(
      "list",
      EXIT.UI_FAILED,
      "공지 목록 화면에서 글 링크를 읽지 못했는데 이전 게시 기록이 있어 중복 게시를 막기 위해 멈춥니다(직접 확인 후 진단을 보내 주세요).",
      diag
    );
  }
  if (!L.scan.articleLinkCount) warn("목록 화면에서 글 링크를 읽지 못했습니다(게시판이 비어 있거나 화면 구조가 다름) — 멱등 확인이 불완전할 수 있습니다.");

  if (decision.action === "skip-existing") {
    const pick = decision.pick;
    ok(`이미 공지로 등록된 카온다 [광고/제휴] 글 발견 — 새로 쓰지 않습니다(SKIP): "${pick.title}" (${pick.href || pick.articleId || ""})`);
    if (!opts.dryRun) {
      cs.status = "posted";
      cs.articleUrl = pick.href || cs.articleUrl || null;
      cs.articleId = pick.articleId || cs.articleId || null;
      cs.title = POST_TITLE;
      cs.pinnedNotice = true;
      cs.source = "existing";
      cs.checkedAt = nowIso();
      saveState(state);
    }
    return { status: "skipped-existing", articleUrl: pick.href || cs.articleUrl || null, articleId: pick.articleId || cs.articleId || null, skipped: true };
  }

  if (decision.action === "pin-existing") {
    const pick = decision.pick;
    info(`같은 제목의 글이 있지만 공지 표시가 없습니다: "${pick.title}" (${pick.href || pick.articleId || ""})`);
    if (opts.dryRun) {
      await dumpDiagnostics(page, cafe, { stage: "dry-run-existing-unpinned", pick: { title: pick.title, href: pick.href, articleId: pick.articleId, isNotice: pick.isNotice } }, "dry_pin_banner");
      warn("dry-run: 공지 표시 없는 기존 글이 있습니다 — 실등록 시 목록에서 공지 지정을 시도합니다.");
      return { status: "dry-run-pin-existing", articleUrl: pick.href || null, articleId: pick.articleId || null };
    }
    const pinTry = await tryPinExistingFromList(page, cafe, pick);
    if (pinTry.ok) {
      const L2 = await gotoNoticeList(page, cafe);
      const d2 = L2.ok && L2.scan ? decideExistingAction(L2.scan.cards) : { action: "create", matches: [] };
      if (d2.action === "skip-existing") {
        const p2 = d2.pick;
        ok(`기존 글에 공지 지정 완료: "${p2.title}" (${p2.href || p2.articleId || ""})`);
        cs.status = "posted";
        cs.articleUrl = p2.href || pick.href || null;
        cs.articleId = p2.articleId || pick.articleId || null;
        cs.title = POST_TITLE;
        cs.pinnedNotice = true;
        cs.source = "pinned-existing";
        cs.checkedAt = nowIso();
        saveState(state);
        return { status: "pinned-existing", articleUrl: cs.articleUrl, articleId: cs.articleId };
      }
    }
    const diag = await dumpDiagnostics(page, cafe, {
      stage: "existing-unpinned-pin-failed",
      pick: { title: pick.title, href: pick.href, articleId: pick.articleId, isNotice: pick.isNotice, rowText: pick.rowText },
      pinTry: { ok: !!pinTry.ok, reason: pinTry.reason || null, tried: pinTry.tried || [] },
    });
    throw failWithDiag(
      "pin-existing",
      EXIT.UNVERIFIED,
      `공지 표시 없는 기존 글에 '공지' 지정을 시도했지만 확인되지 않았습니다(중복 게시하지 않음). 카페에서 직접 공지로 지정하거나 진단을 확인해 주세요.`,
      diag
    );
  }

  // 2) 글쓰기 화면
  const wUrl = writeUrl(cafe);
  info(`[2/6] 글쓰기 화면 열기: ${wUrl}`);
  let resp = null;
  try {
    resp = await page.goto(wUrl, { waitUntil: "domcontentloaded", timeout: T(60000) });
  } catch (e) {
    throw new StageError("write-goto", "글쓰기 화면을 열지 못했습니다: " + shortErr(e), EXIT.ERROR);
  }
  await sleep(T(2500));
  if (isLoginUrl(safeUrl(page))) {
    throw new StageError("login", `LOGIN_REQUIRED: 글쓰기 화면이 네이버 로그인으로 이동했습니다(${profile}).`, EXIT.LOGIN_REQUIRED);
  }
  const txt0 = await pageText(page);
  if (/실명인증이\s*필요|실명\s*인증이\s*필요/.test(txt0)) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "realname-check-required", writeUrl: wUrl });
    throw failWithDiag("realname", EXIT.UI_FAILED, "글쓰기 전 네이버 실명인증이 필요하다는 안내가 나왔습니다. 창에서 직접 처리 후 다시 실행해 주세요.", diag);
  }
  const statusCode = resp && typeof resp.status === "function" ? resp.status() : 0;
  if (statusCode === 404 || /글쓰기\s*(오류|권한)|권한이\s*없습니다|접근할\s*수\s*없습니다/.test(txt0)) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "write-page-error", writeUrl: wUrl, status: statusCode, account: profile });
    throw failWithDiag(
      "write",
      EXIT.UI_FAILED,
      `글쓰기 화면에서 오류/권한 안내가 나왔습니다(프로필 ${profile}). 이 카페에서 savejeong 계정이 매니저/부매니저(공지 게시판 글쓰기 권한)인지 확인해 주세요.`,
      diag
    );
  }
  if (detectCaptchaText(txt0)) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "captcha-before-editor" });
    throw failWithDiag("captcha", EXIT.CAPTCHA, "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요.", diag);
  }

  // 3) 에디터 · 토글 · 파일입력 탐색
  info(`[3/6] 에디터·공지 토글 탐색`);
  const ed = await findEditor(page, T(40000));
  if (!ed.title || !ed.body) {
    const diag = await dumpDiagnostics(page, cafe, {
      stage: "editor-not-found",
      hasTitle: !!ed.title,
      hasBody: !!ed.body,
      titleSelector: ed.title && ed.title.selector,
      bodySelector: ed.body && ed.body.selector,
    });
    throw failWithDiag("editor", EXIT.UI_FAILED, `글쓰기 에디터를 찾지 못했습니다(제목=${ed.title ? "OK" : "없음"}, 본문=${ed.body ? "OK" : "없음"}).`, diag);
  }
  info(`에디터 발견: 제목=${ed.title.selector} / 본문=${ed.body.selector}${ed.body.kind ? ` (${ed.body.kind})` : ""}`);

  const bs = await readSelectedBoardName(page);
  if (bs) {
    const want = normBoardName(cafe.board);
    const got = normBoardName(bs.name);
    const same = got === want || want.includes(got) || got.includes(want);
    info(`글쓰기 화면 게시판: '${bs.name}' (기대 '${cafe.board}') ${same ? "일치" : "불일치"}`);
    if (!same) {
      const diag = await dumpDiagnostics(page, cafe, { stage: "board-mismatch", selectedBoard: bs.name, expectedBoard: cafe.board, menuId: cafe.menuId });
      throw failWithDiag("board", EXIT.UI_FAILED, `글쓰기 화면의 게시판이 '${bs.name}' 로 잡혀 기대 게시판 '${cafe.board}'(menuId ${cafe.menuId}) 과 다릅니다. 다른 게시판에 올리지 않고 멈춥니다.`, diag);
    }
  } else {
    warn("글쓰기 화면의 선택 게시판 버튼을 읽지 못했습니다(무시하고 진행 — menuId 2 글쓰기 URL 로 열었음).");
  }

  // 초기 스캔 (토글/파일입력 존재 확인)
  let wscan = await scanWrite(page);
  let pinCands = collectPinCandidates(wscan);
  let pinState = pinStateFromCandidates(pinCands);
  info(`스캔: 공지로 등록 토글=${pinState.notice.found ? "발견" : "없음"} · 상단 고정 토글=${pinState.topfix.found ? "발견" : "없음"} · 파일입력 ${(wscan.fileInputs || []).length}개 · 이미지 컴포넌트 ${wscan.imageComponents}개`);

  if (opts.dryRun) {
    const dryInfo = {
      stage: "dry-run",
      writeUrl: wUrl,
      editor: { title: ed.title.selector, body: ed.body.selector, bodyKind: ed.body.kind || null },
      boardSelected: bs ? bs.name : null,
      pinState,
      pinCandidates: pinCands.map(summarizePinCandidate),
      fileInputs: (wscan.fileInputs || []).map((f) => ({ id: f.id, ariaLabel: f.ariaLabel, accept: f.accept, disabled: f.disabled })),
      imageComponents: wscan.imageComponents,
      imageInputs: (wscan.inputs || []).filter((i) => /대체|alt/i.test(String(i.placeholder || "") + String(i.ariaLabel || ""))).map((i) => ({ placeholder: i.placeholder, ariaLabel: i.ariaLabel })),
    };
    const diag = await dumpDiagnostics(page, cafe, dryInfo, "dry_pin_banner");
    const pinFound = pinState.notice.found || pinState.topfix.found;
    const fiFound = (wscan.fileInputs || []).length > 0;
    info(`[DRY] 목록 확인 OK · 에디터 OK · 공지 토글 ${pinFound ? "OK" : "없음"} · 이미지 파일입력 ${fiFound ? "OK" : "없음"} — 등록은 하지 않았습니다.`);
    if (!pinFound || !fiFound) {
      const miss = [];
      if (!pinFound) miss.push("'공지로 등록'/'상단 고정' 토글");
      if (!fiFound) miss.push("이미지 file input");
      throw failWithDiag("dry-run", EXIT.UI_FAILED, `[DRY] ${miss.join(", ")} 를 글쓰기 화면에서 찾지 못했습니다 — 실등록 시에도 같은 지점에서 멈춥니다(exit 7).`, diag);
    }
    return { status: "dry-run", dryDiag: diag.diagPath, pinState };
  }

  // 4) 제목 입력
  const titleRes = await fillTitleField(page, ed, POST_TITLE);
  if (!titleRes.ok) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "title-input-failed", titleRes });
    throw failWithDiag("title", EXIT.UI_FAILED, "제목 입력 실패.", diag);
  }
  info(`제목 입력 완료${titleRes.method !== "fill" ? ` (${titleRes.method})` : ""}`);

  // 5) 본문 입력 (붙여넣기 → insertText → 줄 타이핑, 정규화 92~108% + 앞/뒤 문구)
  const bodyRes = await setEditorBody(page, ed.body, body);
  try {
    const tv2 = String((await ed.title.locator.inputValue({ timeout: T(2000) }).catch(() => "")) || "");
    if (tv2 && normText(tv2) !== normText(POST_TITLE)) {
      warn(`본문 입력 중 제목이 바뀌어 다시 입력합니다: "${tv2.slice(0, 40)}"`);
      await ed.title.locator.fill(POST_TITLE, { timeout: T(8000) }).catch(() => {});
    }
  } catch (e) {}
  if (!bodyRes.ok) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "body-input-failed", bodyRes, bodySelector: ed.body.selector, bodyKind: ed.body.kind || null });
    throw failWithDiag(
      "body",
      EXIT.UI_FAILED,
      `본문 입력을 확인하지 못했습니다(len=${bodyRes.len}/${bodyRes.expectedLen}, ratio=${bodyRes.ratio}, head=${bodyRes.headOk}, tail=${bodyRes.tailOk}).`,
      diag
    );
  }
  info(`본문 입력 완료 (${bodyRes.method}, ${bodyRes.len}/${bodyRes.expectedLen}자, 비율 ${bodyRes.ratio})`);

  // 6) 배너 이미지 업로드 + 확인
  info(`[4/6] 배너 이미지 업로드: ${asset.file} (${asset.width}×${asset.height}, ${asset.bytes}B)`);
  const baselineImages = await countEditorImages(page);
  const up = await uploadBannerImage(page, asset.path);
  if (!up.ok) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "image-upload-failed", upload: up, baselineImages });
    throw failWithDiag("image", EXIT.UI_FAILED, `배너 이미지 업로드 실패(${up.reason}).`, diag);
  }
  const imgWait = await waitForEditorImages(page, baselineImages + 1, T(15000));
  if (!imgWait.ok) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "image-not-visible-after-upload", upload: up, baselineImages, imageCount: imgWait.count });
    throw failWithDiag("image", EXIT.UI_FAILED, `배너 이미지를 올린 뒤 이미지 컴포넌트가 확인되지 않았습니다(전 ${baselineImages} → 후 ${imgWait.count}).`, diag);
  }
  info(`이미지 업로드 확인 (${up.method}, images=${imgWait.count})`);
  const altRes = await trySetImageAlt(page, cafe.alt || ALT_TEXT);
  if (altRes.applied) info(`대체 텍스트 입력: ${cafe.alt || ALT_TEXT}`);
  else warn(`대체 텍스트 입력칸을 찾지 못해 생략(이미지 업로드는 확인됨): ${altRes.reason || ""}`);

  // 7) '공지로 등록' / '상단 고정' 토글
  info(`[5/6] '공지로 등록' / '상단 고정' 토글 설정`);
  const pinRes = await applyPinControls(page);
  if (!pinRes.ok) {
    const scanNow = await scanWrite(page);
    const candsNow = collectPinCandidates(scanNow);
    const diag = await dumpDiagnostics(page, cafe, {
      stage: "pin-toggle-failed",
      pinRes: { error: pinRes.error, noticeFound: pinRes.noticeFound, noticeChecked: pinRes.noticeChecked, topFixFound: pinRes.topFixFound, topFixChecked: pinRes.topFixChecked, toggles: pinRes.toggles },
      pinStateNow: pinStateFromCandidates(candsNow),
      pinCandidatesNow: candsNow.map(summarizePinCandidate),
      fallbackNote: "등록 버튼을 누르지 않았습니다 — 글은 게시되지 않았습니다.",
    });
    throw failWithDiag(
      "pin",
      EXIT.UI_FAILED,
      `'공지로 등록'/'상단 고정' 토글을 설정·확인하지 못해 '등록'을 누르지 않았습니다(${pinRes.error}).`,
      diag
    );
  }
  info(`공지 토글 설정: 공지로 등록=${pinRes.noticeChecked ? "체크" : pinRes.noticeFound ? "미체크" : "토글없음"} · 상단 고정=${pinRes.topFixFound ? (pinRes.topFixChecked ? "체크" : "미체크") : "토글없음"} · pinMode=${pinRes.pinMode}`);
  if (pinRes.pinMode === "notice-only") warn("상단 고정 토글은 화면에 없어 '공지로 등록' 만 켰습니다(공지로 등록 = 게시판 상단 공지).");

  // 8) 등록 직전 최종 확인 — 제목·본문·링크·금지어·캡차
  const bodyNow = await readEditorBody(ed.body);
  const bv = bodyVerify(bodyNow, body);
  const linkNow = normalizeEditorText(bodyNow).replace(/\s+/g, "").includes(cafe.linkUrl.replace(/\s+/g, ""));
  if (!bv.ok || !linkNow) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "pre-publish-body-check-failed", bv, linkNow });
    throw failWithDiag("precheck", EXIT.UI_FAILED, `등록 직전 본문 확인 실패(비율 ${bv.ratio}, 링크 ${linkNow ? "OK" : "누락"}).`, diag);
  }
  assertCompliant(cafe);
  if (detectCaptchaText(await pageText(page))) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "captcha-before-publish" });
    throw failWithDiag("captcha", EXIT.CAPTCHA, "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요.", diag);
  }

  // 9) 등록 클릭 — 클릭 직전 publishing 저장 (끊겨도 재실행이 중복 게시하지 않도록)
  cs.status = "publishing";
  cs.publishingAt = nowIso();
  cs.title = POST_TITLE;
  cs.menuId = cafe.menuId;
  cs.clubId = cafe.clubId;
  saveState(state);

  const dialogStart = dialogLog.length;
  const clicked = await clickPublish(page);
  if (!clicked.clicked) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "publish-button-not-found" });
    cs.status = "failed";
    saveState(state);
    throw failWithDiag("publish", EXIT.UI_FAILED, "등록 버튼을 찾지 못했습니다.", diag);
  }
  info("등록 버튼 클릭 (" + clicked.how + ")");
  const res = await waitForPublishResult(page, dialogLog, dialogStart, T(45000));

  if (res.status === "captcha") {
    const diag = await dumpDiagnostics(page, cafe, { stage: "captcha-after-publish-click" });
    cs.status = "failed";
    saveState(state);
    throw failWithDiag("captcha", EXIT.CAPTCHA, "CAPTCHA 감지: 창에서 직접 처리 후 다시 실행해 주세요.", diag);
  }
  if (res.status === "error") {
    const diag = await dumpDiagnostics(page, cafe, { stage: "publish-error", message: res.message });
    cs.status = "failed";
    saveState(state);
    throw failWithDiag("publish", EXIT.UI_FAILED, "게시 중 오류 안내: " + res.message, diag);
  }
  if (res.status === "timeout") {
    const diag = await dumpDiagnostics(page, cafe, { stage: "publish-unverified", modalSeen: res.modalSeen });
    cs.status = "unverified";
    cs.checkedAt = nowIso();
    saveState(state);
    throw failWithDiag(
      "publish",
      EXIT.UNVERIFIED,
      "게시 결과를 확인하지 못했습니다(중복 방지를 위해 unverified 로 저장). 카페에서 글이 올라갔는지 확인한 뒤 다시 실행해 주세요(공지로 올라갔으면 SKIP 됩니다).",
      diag
    );
  }

  // 10) 게시 후 재확인 — 목록 공지 표시 + 글 화면(제목·URL·이미지)
  info(`[6/6] 게시 결과 재확인 — 공지 목록 + 글 화면`);
  let postedUrl = res.articleUrl || null;
  const ver = await verifyAfterPost(page, cafe, postedUrl);
  if (!ver.ok) {
    const diag = await dumpDiagnostics(page, cafe, { stage: "verify-failed", postedUrl, ver });
    cs.status = "unverified";
    cs.articleUrl = postedUrl || (ver.articleUrl || null);
    cs.articleId = extractArticleIdFromUrl(cs.articleUrl || "");
    cs.checkedAt = nowIso();
    saveState(state);
    throw failWithDiag(
      "verify",
      EXIT.UNVERIFIED,
      `등록은 지나갔지만 재확인에 실패했습니다(목록 공지 표시=${ver.listNotice ? "OK" : "없음"}, 글 화면 본문 URL·이미지=${ver.articleOk ? "OK" : "없음"}). 카페에서 직접 확인해 주세요.`,
      diag
    );
  }

  const finalUrl = ver.articleUrl || postedUrl;
  cs.status = "posted";
  cs.articleUrl = finalUrl;
  cs.articleId = extractArticleIdFromUrl(finalUrl);
  cs.title = POST_TITLE;
  cs.menuId = cafe.menuId;
  cs.clubId = cafe.clubId;
  cs.pinnedNotice = true;
  cs.topFix = !!pinRes.topFixChecked;
  cs.pinMode = pinRes.pinMode;
  cs.source = "created";
  cs.postedAt = nowIso();
  cs.checkedAt = nowIso();
  saveState(state);
  ok(`게시 + 공지 등록(상단 고정) 완료: ${finalUrl || "(글 주소는 목록에서 확인)"}`);
  return { status: "posted", articleUrl: finalUrl, articleId: cs.articleId, pinMode: pinRes.pinMode, topFix: cs.topFix };
}

// ------------------------------------------------------------------ selftest

export function runSelftest() {
  const errors = [];
  let checks = 0;
  const assert = (cond, msg) => {
    checks++;
    if (!cond) errors.push(msg);
  };
  const eq = (a, b, msg) => assert(a === b, `${msg} (got=${JSON.stringify(a)}, want=${JSON.stringify(b)})`);

  // 1) 종료 코드 · 상수
  eq(EXIT.OK, 0, "EXIT.OK");
  eq(EXIT.LOGIN_REQUIRED, 2, "EXIT.LOGIN_REQUIRED");
  eq(EXIT.ASSET_MISSING, 3, "EXIT.ASSET_MISSING");
  eq(EXIT.BROWSER, 4, "EXIT.BROWSER");
  eq(EXIT.UI_FAILED, 7, "EXIT.UI_FAILED");
  eq(EXIT.UNVERIFIED, 8, "EXIT.UNVERIFIED");
  eq(BANNER_FILE, "caronda-banner-wide-v2.png", "배너 파일명 정본 (가로형 v2)");

  // 2) 카페 정의 (clubId · menuId · 게시판 · UTM 링크 정본)
  eq(CAFE_DEFS.moneysidejobnote.clubId, "31837326", "moneysidejobnote clubId");
  eq(CAFE_DEFS.savejeongins.clubId, "31837305", "savejeongins clubId");
  eq(CAFE_DEFS.moneysidejobnote.menuId, "2", "moneysidejobnote 공지 게시판 menuId=2");
  eq(CAFE_DEFS.savejeongins.menuId, "2", "savejeongins 공지 게시판 menuId=2");
  eq(CAFE_DEFS.moneysidejobnote.board, "공지사항·이용규칙", "moneysidejobnote 공지 게시판 이름");
  eq(CAFE_DEFS.savejeongins.board, "공지사항·광고/영업 금지 규칙", "savejeongins 공지 게시판 이름");
  eq(CAFE_DEFS.moneysidejobnote.linkUrl, "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe", "moneysidejobnote UTM 링크 정본(순서 포함)");
  eq(CAFE_DEFS.savejeongins.linkUrl, "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe", "savejeongins UTM 링크 정본(순서 포함)");
  assert(/utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe$/.test(CAFE_DEFS.moneysidejobnote.linkUrl), "moneysidejobnote UTM 파라미터 순서 보존");
  assert(/utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe$/.test(CAFE_DEFS.savejeongins.linkUrl), "savejeongins UTM 파라미터 순서 보존");
  eq(CAFE_DEFS.moneysidejobnote.alt, ALT_TEXT, "moneysidejobnote alt 정본");
  eq(CAFE_DEFS.savejeongins.alt, ALT_TEXT, "savejeongins alt 정본");
  eq(ALT_TEXT, "[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기", "ALT_TEXT 정본 문자열");
  if (!process.env.CAFE_PIN_PROFILE) {
    eq(DEFAULT_PROFILE, "C:\\savejeong-profile", "기본 프로필 C:\\savejeong-profile");
    eq(CAFE_DEFS.moneysidejobnote.profile, "C:\\savejeong-profile", "moneysidejobnote 기본 프로필 = savejeong");
    eq(CAFE_DEFS.savejeongins.profile, "C:\\savejeong-profile", "savejeongins 기본 프로필 = savejeong");
  }
  eq(cafeByClubId("31837326").key, "moneysidejobnote", "cafeByClubId 31837326");
  eq(cafeByClubId("31837305").key, "savejeongins", "cafeByClubId 31837305");
  eq(cafeByClubId("0000"), null, "cafeByClubId 미등록 id → null");

  // 3) 제목·고지·본문 정본
  assert(POST_TITLE.startsWith("[광고/제휴]"), "제목이 [광고/제휴] 로 시작");
  assert(POST_TITLE.includes("카온다") && POST_TITLE.includes("장기렌트"), "제목에 카온다·장기렌트 포함");
  eq(DISCLOSURE_LINE, "이 게시물은 제휴(광고) 안내 글이며, 자세한 조건과 견적은 카온다 공식 홈페이지에서 확인하실 수 있습니다.", "고지 문구 정본 그대로");
  for (const k of ["moneysidejobnote", "savejeongins"]) {
    const cafe = CAFE_DEFS[k];
    const body = buildPostBody(cafe);
    assert(body.includes(DISCLOSURE_LINE), `[${k}] 본문에 고지 문구 정본 포함`);
    assert(body.includes(cafe.linkUrl), `[${k}] 본문에 카페별 UTM 링크 정본 포함`);
    assert(body.trim().endsWith(cafe.linkUrl), `[${k}] 본문 마지막 줄 = 카페별 UTM 링크`);
    assert(body.includes("caronda.co.kr"), `[${k}] 본문에 카온다 도메인 표기`);
    assert(compactLen(body) >= 120 && compactLen(body) <= 800, `[${k}] 본문 길이 적정 (${compactLen(body)})`);
    const hits = detectBanned([POST_TITLE, body, cafe.alt].join("\n"));
    assert(hits.length === 0, `[${k}] 금지 표현 0건 (${JSON.stringify(hits)})`);
    assert(!/\d{2,4}-\d{3,4}-\d{4}|@|[가-힣]로\s*\d+|[가-힣]길\s*\d+/.test(POST_TITLE + body + cafe.alt), `[${k}] 전화번호·이메일·도로명 주소 미포함`);
  }

  // 4) 금지 표현 탐지
  const badSamples = [
    ["전화번호 010", "문의 010-1234-5678", "phone"],
    ["전화번호 지역", "031-123-4567", "phone"],
    ["이메일", "caronda@naver.com", "email"],
    ["도로명 주소", "예시로 123", "address"],
    ["층 표기", "4층 (A-11)", "address"],
    ["사고처리", "사고처리는 맡아서", "word"],
    ["합의 대행", "합의 대행 안내", "word"],
    ["보험금", "보험금 많이 받기", "word"],
    ["사고대차", "사고대차 가능", "word"],
    ["100%", "100% 보장", "word"],
    ["최저가 보장", "최저가 보장", "word"],
    ["무료 견적 보장", "무료 견적 보장", "word"],
  ];
  for (const [name, sample, type] of badSamples) {
    const hits = detectBanned(sample);
    assert(hits.some((h) => h.type === type), `금지 탐지: ${name} → ${type}`);
  }
  assert(detectBanned("카온다 신차 장기렌트 공식 홈페이지 안내").length === 0, "정상 문구 → 금지 0건");

  // 5) 멱등 판별
  assert(isCarondaBannerNoticeTitle(POST_TITLE) === true, "우리 제목 판별 true");
  assert(isCarondaBannerNoticeTitle("[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기") === true, "· 혼용 제목 판별 true");
  assert(isCarondaBannerNoticeTitle("카온다 신차 장기렌트 안내") === false, "광고 표기 없는 제목 false");
  assert(isCarondaBannerNoticeTitle("[광고/제휴] 다른 제휴 안내") === false, "카온다 없는 제목 false");
  eq(decideExistingAction([]).action, "create", "기존 0개 → create");
  eq(decideExistingAction([{ title: "공지사항 안내", isNotice: true }]).action, "create", "다른 공지만 → create");
  eq(decideExistingAction([{ title: POST_TITLE, isNotice: false }]).action, "pin-existing", "우리 글 공지 아님 → pin-existing");
  eq(decideExistingAction([{ title: POST_TITLE, isNotice: true }]).action, "skip-existing", "우리 글 공지 → skip-existing");
  eq(
    decideExistingAction([{ title: POST_TITLE, isNotice: false }, { title: POST_TITLE, isNotice: true }]).action,
    "skip-existing",
    "공지된 같은 글 우선 → skip-existing"
  );

  // 6) 공지 토글 판별
  eq(classifyPinKind("공지로 등록"), "notice", "classify 공지로 등록");
  eq(classifyPinKind("공지로등록"), "notice", "classify 공지로등록");
  eq(classifyPinKind("공지 등록"), "notice", "classify 공지 등록");
  eq(classifyPinKind("공지로 지정"), "notice", "classify 공지로 지정");
  eq(classifyPinKind("상단 고정"), "topfix", "classify 상단 고정");
  eq(classifyPinKind("상단고정"), "topfix", "classify 상단고정");
  eq(classifyPinKind("상단에 고정"), "topfix", "classify 상단에 고정");
  eq(classifyPinKind("공지사항"), null, "classify 공지사항 → null");
  eq(classifyPinKind("작성글 공지 등록 및 공개여부 설정"), null, "classify 섹션 제목 → null");
  eq(classifyPinKind("공개 설정"), null, "classify 공개 설정 → null");
  eq(classifyPinKind(""), null, "classify 빈 문자열 → null");

  const mkCand = (kind, o = {}) => Object.assign({ kind, tag: "label", role: "", text: "", ariaLabel: "", labelText: "", checked: null, associatedChecked: null, visible: true, disabled: false }, o);
  let st = pinStateFromCandidates([mkCand("notice", { text: "공지로 등록", associatedChecked: false })]);
  assert(st.notice.found && st.notice.checked === false && !st.topfix.found, "pinState: 미체크 라벨");
  st = pinStateFromCandidates([mkCand("notice", { text: "공지로 등록", associatedChecked: true })]);
  assert(st.notice.found && st.notice.checked === true, "pinState: 체크된 라벨");
  st = pinStateFromCandidates([mkCand("topfix", { text: "상단 고정", checked: null })]);
  assert(st.topfix.found && st.topfix.checked === null, "pinState: 상태 판별 불가 → null");
  st = pinStateFromCandidates([mkCand("notice", { tag: "input", type: "checkbox", checked: false }), mkCand("topfix", { tag: "input", type: "checkbox", checked: true })]);
  assert(st.notice.checked === false && st.topfix.checked === true, "pinState: input checked");

  const candsForOrder = [
    mkCand("notice", { ref: "cms-1", tag: "input", type: "checkbox", visible: false, checked: false }),
    mkCand("notice", { ref: "cms-2", tag: "label", visible: true, text: "공지로 등록" }),
    mkCand("notice", { ref: "cms-3", tag: "button", role: "button", visible: true, text: "공지로 등록" }),
  ];
  const ord = orderedPinTargets(candsForOrder, "notice").map((c) => c.ref);
  eq(ord[0], "cms-2", "토글 클릭 우선순위: 보이는 label 먼저");
  assert(ord.includes("cms-1") && ord.indexOf("cms-1") === 2, "input 폴백은 마지막");

  const fakeScan = { clickables: [{ tag: "label", text: "공지로 등록", labelText: "공지로 등록", visible: true, checked: false }, { tag: "button", text: "등록" }, { tag: "label", text: "상단 고정", visible: true, checked: null }] };
  const col = collectPinCandidates(fakeScan);
  assert(col.length === 2 && col[0].kind === "notice" && col[1].kind === "topfix", "collectPinCandidates: 공지로 등록 + 상단 고정만");

  // 7) 본문 검증
  const sampleBody = buildPostBody(CAFE_DEFS.savejeongins);
  assert(bodyVerify(sampleBody, sampleBody).ok === true, "bodyVerify: 원문 그대로 OK");
  const noisy = "\uFEFF" + sampleBody.replace(/\r?\n/g, "\r\n").replace(/ /g, (m, i) => (i % 23 === 0 ? "\u00A0" : " ")).replace(/([\s\S]{90})/g, "$1\u200B") + "\u200B\r\n";
  const nv = bodyVerify(noisy, sampleBody);
  assert(nv.ok === true, `bodyVerify: 제로폭·NBSP·CRLF 노이즈 OK (ratio=${nv.ratio})`);
  assert(bodyVerify(sampleBody.slice(0, 60), sampleBody).ok === false, "bodyVerify: 잘림 → 실패");
  assert(bodyVerify("", sampleBody).ok === false, "bodyVerify: 빈 본문 → 실패");
  assert(normalizeEditorText("가\u200B나\u00A0다\r\n라").replace(/\n/g, "|") === "가나 다|라", "normalizeEditorText 정규화");

  // 8) URL / 인자
  eq(writeUrl(CAFE_DEFS.moneysidejobnote), "https://cafe.naver.com/ca-fe/cafes/31837326/menus/2/articles/write", "moneysidejobnote 글쓰기 URL");
  eq(writeUrl(CAFE_DEFS.savejeongins), "https://cafe.naver.com/ca-fe/cafes/31837305/menus/2/articles/write", "savejeongins 글쓰기 URL");
  const lc = listUrlCandidates(CAFE_DEFS.savejeongins);
  assert(lc[0] === "https://cafe.naver.com/ca-fe/cafes/31837305/menus/2/articles", "목록 1순위 후보 URL");
  assert(lc.length >= 4 && lc.some((u) => /ArticleList\.nhn\?search\.clubid=31837305&search\.menuid=2/.test(u)), "목록 레거시 후보 포함");
  assert(lc.every((u) => u.includes("31837305")), "목록 후보 모두 해당 cafeId 포함");
  eq(extractArticleUrlFromUrl("https://cafe.naver.com/ca-fe/cafes/31837305/menus/2/articles/9001"), "https://cafe.naver.com/ca-fe/cafes/31837305/menus/2/articles/9001", "글 URL 추출");
  eq(extractArticleUrlFromUrl("https://cafe.naver.com/x?iframe_url=/ArticleRead.nhn?clubid=31837305&articleid=77"), "https://cafe.naver.com/x?iframe_url=/ArticleRead.nhn?clubid=31837305&articleid=77", "articleid= URL 추출");
  eq(extractArticleUrlFromUrl("https://cafe.naver.com/ca-fe/cafes/31837305/menus/2/articles/write"), null, "글쓰기 URL 은 글 URL 아님");
  eq(extractArticleIdFromUrl("https://cafe.naver.com/ca-fe/cafes/31837305/menus/2/articles/9001"), "9001", "글 id 추출(/articles/)");
  eq(extractArticleIdFromUrl("https://cafe.naver.com/x?articleid=77"), "77", "글 id 추출(articleid=)");
  eq(extractArticleIdFromUrl("https://cafe.naver.com/"), null, "글 id 없음 → null");

  const keysAll = resolveCafeKeys(["all"]);
  assert(keysAll.length === 2 && keysAll[0] === "moneysidejobnote" && keysAll[1] === "savejeongins", "resolveCafeKeys all 순서");
  eq(resolveCafeKeys(["savejeong"])[0], "savejeongins", "별칭 savejeong → savejeongins");
  eq(resolveCafeKeys(["myungli"])[0], "moneysidejobnote", "별칭 myungli → moneysidejobnote");
  eq(resolveCafeKeys(["moneysidejobnote", "moneysidejobnote"]).length, 1, "중복 카페 키 제거");
  const pa = parseArgs(["--cafe", "all", "--dry-run", "--profile", "D:\\tmp-profile"]);
  assert(pa.cafeTokens[0] === "all" && pa.dryRun === true && pa.profile === "D:\\tmp-profile", "parseArgs --cafe/--dry-run/--profile");
  assert(parseArgs(["--selftest"]).selftest === true, "parseArgs --selftest");
  let threw = false;
  try { parseArgs(["--bogus"]); } catch (e) { threw = true; }
  assert(threw, "parseArgs 알 수 없는 인자 → throw");
  eq(resolveProfile(CAFE_DEFS.moneysidejobnote, { profile: "X:\\p" }), "X:\\p", "resolveProfile --profile 우선");
  if (!process.env.CAFE_PIN_PROFILE && !process.env.CAFE_PIN_PROFILE_MONEYSIDEJOBNOTE) {
    eq(resolveProfile(CAFE_DEFS.moneysidejobnote, {}), "C:\\savejeong-profile", "resolveProfile 기본값");
  }
  assert(assetCandidates(BANNER_FILE).some((p) => p.endsWith(path.join("banners", BANNER_FILE))), "배너 자산 후보 경로에 banners/ 포함");

  if (errors.length) {
    console.log(`SELFTEST FAILED (checks=${checks}, failures=${errors.length})`);
    for (const e of errors) console.log("  FAIL " + e);
    return EXIT.ERROR;
  }
  console.log(
    `SELFTEST OK (checks=${checks}) — cafes=2 (menuId 2 공지) · banned=0 · title="${POST_TITLE}" · link=caronda UTM 2종 · body ${compactLen(buildPostBody(CAFE_DEFS.moneysidejobnote))}자`
  );
  return EXIT.OK;
}

// ------------------------------------------------------------------ help / main

function printHelp() {
  console.log(`네이버 카페 2종(moneysidejobnote / savejeongins) — 카온다(caronda) [광고/제휴] 배너 공지글 게시 + 공지 등록(상단 고정)

사용법:
  node cafe_pin_banner.mjs --cafe all                두 카페 순차 게시 + 공지 상단 고정 (기본 프로필 C:\\savejeong-profile)
  node cafe_pin_banner.mjs --cafe moneysidejobnote   moneysidejobnote(clubId 31837326, menuId 2) 만
  node cafe_pin_banner.mjs --cafe savejeongins       savejeongins(clubId 31837305, menuId 2) 만
  node cafe_pin_banner.mjs --cafe all --dry-run      목록·에디터·공지 토글·파일입력 탐색까지만 (등록 안 함 · dry 진단 JSON 저장)
  node cafe_pin_banner.mjs --selftest                정의·문구·금지어·판별함수 자체 검사 (브라우저 안 띄움)
  옵션: --profile "C:\\savejeong-profile" (두 카페 공통 프로필 덮어쓰기)

원칙: 기존 Chrome 프로필의 네이버 로그인 세션을 재사용합니다(재로그인·비밀번호 입력 없음).
      이미 공지로 등록된 [광고/제휴] 카온다 글이 있으면 새로 쓰지 않습니다(멱등 SKIP).
      '공지로 등록'/'상단 고정' 토글을 찾아 체크·확인하기 전에는 '등록'을 누르지 않습니다.
      실패 시 logs\\diag_pin_banner_<slug>_<ts>.json + logs\\err_pin_banner_<slug>_<ts>.png 를 남기고 exit 7.
      게시·공지 고정 후 재확인(공지 목록 표시 + 글 화면 URL·이미지)에 실패하면 exit 8.
      금지 표현 0건: 전화번호 · 이메일 · 도로명 주소 · 사고처리 · 합의 대행 · 보험금 · 사고대차 · 100% · 최저가 보장 · 무료 견적 보장
`);
}

export function pickWorstCode(codes) {
  if (!codes || !codes.length) return EXIT.OK;
  if (codes.includes(EXIT.UI_FAILED)) return EXIT.UI_FAILED;
  if (codes.includes(EXIT.LOGIN_REQUIRED)) return EXIT.LOGIN_REQUIRED;
  if (codes.includes(EXIT.BROWSER)) return EXIT.BROWSER;
  if (codes.includes(EXIT.ASSET_MISSING)) return EXIT.ASSET_MISSING;
  if (codes.includes(EXIT.CAPTCHA)) return EXIT.CAPTCHA;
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
    console.error("--cafe all | moneysidejobnote | savejeongins 중 하나가 필요합니다. (--help 참조)");
    return EXIT.ERROR;
  }
  let keys;
  try {
    keys = resolveCafeKeys(opts.cafeTokens);
  } catch (e) {
    console.error(e.message);
    return EXIT.ERROR;
  }

  setLogFile(true);
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {}
  try { if (process.stdout && process.stdout.setDefaultEncoding) process.stdout.setDefaultEncoding("utf8"); } catch (e) {}

  try {
    acquireRunLock();
    process.on("exit", releaseRunLock);
  } catch (e) {
    err(shortErr(e));
    return e && e.code ? e.code : EXIT.ERROR;
  }

  let asset;
  try {
    asset = resolveBannerAsset();
  } catch (e) {
    err(shortErr(e));
    return e && e.code ? e.code : EXIT.ASSET_MISSING;
  }
  info(`배너 자산: ${asset.path} (${asset.width}×${asset.height}, ${asset.bytes}B, sha256 ${asset.sha256.slice(0, 16)}…)`);

  let chromium;
  try {
    chromium = await loadChromium();
  } catch (e) {
    err(shortErr(e));
    return e && e.code ? e.code : EXIT.BROWSER;
  }

  const state = loadState();
  const overall = [];
  const codes = [];
  let session = null;
  try {
    for (const key of keys) {
      const cafe = CAFE_DEFS[key];
      const profile = resolveProfile(cafe, opts);
      try {
        if (!session || session.profile !== profile) {
          if (session) {
            try { await session.context.close(); } catch (e) {}
            session = null;
          }
          const br = await launchBrowser(chromium, profile);
          session = { profile, context: br.context, channel: br.channel };
          info(`브라우저(Chrome 프로필) 열기: ${profile} (channel=${br.channel})`);
        }
        const r = await runCafe(cafe, opts, state, session.context, asset);
        overall.push(Object.assign({ cafe: key, ok: true }, r));
        if (r && r.exitCode) codes.push(r.exitCode);
      } catch (e) {
        const code = e && e.code ? e.code : EXIT.ERROR;
        codes.push(code);
        err(`[${key}] 실패(${code}): ${shortErr(e)}`);
        if (e && e.diagPath) console.log(`  → 진단 파일: ${e.diagPath}`);
        if (e && e.shotPath) console.log(`  → 스크린샷: ${e.shotPath}`);
        const hints = {
          [EXIT.LOGIN_REQUIRED]: "해당 프로필로 로그인된 Chrome 세션을 확인한 뒤 다시 실행해 주세요(스크립트는 재로그인하지 않습니다).",
          [EXIT.ASSET_MISSING]: "C:\\naver-cafe-setup\\banners\\ 에 caronda-banner-wide-v2.png 를 내려받은 뒤 다시 실행해 주세요.",
          [EXIT.BROWSER]: "열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요.",
          [EXIT.CAPTCHA]: "열린 창에서 보안문자를 직접 처리한 뒤 다시 실행해 주세요.",
          [EXIT.UI_FAILED]: "logs 폴더의 diag_pin_banner_*.json / err_pin_banner_*.png 를 확인해 주세요(등록을 누르지 않았거나 UI 오류).",
          [EXIT.UNVERIFIED]: "카페에서 글이 올라갔는지·공지로 표시됐는지 직접 확인해 주세요(중복 방지를 위해 재실행 시 SKIP 될 수 있습니다).",
        };
        if (hints[code]) console.log("  → " + hints[code]);
        overall.push({ cafe: key, ok: false, code, error: shortErr(e), diagPath: e && e.diagPath ? e.diagPath : null, shotPath: e && e.shotPath ? e.shotPath : null });
      }
    }
  } finally {
    if (session) {
      try { await session.context.close(); } catch (e) {}
    }
  }

  try {
    fs.writeFileSync(path.join(LOG_DIR, "last_pin_banner_run.json"), JSON.stringify({ at: nowIso(), opts, keys, results: overall }, null, 2) + "\n", "utf8");
  } catch (e) {}

  console.log("\n===== SUMMARY =====");
  for (const r of overall) {
    if (r.ok) {
      console.log(` ${r.cafe}: OK${r.status ? " (" + r.status + ")" : ""} articleUrl=${r.articleUrl || "-"} pinMode=${r.pinMode || "-"}${r.skipped ? " skipped=1" : ""}`);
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
