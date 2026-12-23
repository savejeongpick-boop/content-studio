#!/usr/bin/env node
// C:\naver-cafe-setup\cafe_design_setup.mjs
// 네이버 카페 2종(moneysidejobnote / savejeongins) — 꾸미기 풀세트(타이틀 · 카페 대문 · 대표 아이콘) 자동 적용
//
//   - myungli  카페: moneysidejobnote (clubId 31837326) · 프로필 C:\myungli-profile
//   - savejeong 카페: savejeongins   (clubId 31837305) · 프로필 C:\savejeong-profile
//   - 상태/로그: C:\naver-cafe-setup\state.json · C:\naver-cafe-setup\logs\
//   - 꾸미기 자산(원본 그대로): <스크립트 옆>\assets\design\
//       myungli-title-1080x260.png   myungli-gate-860x380.png   myungli-icon-300.png
//       savejeong-title-1080x260.png savejeong-gate-860x380.png savejeong-icon-300.png
//
// 사용법:
//   node cafe_design_setup.mjs --cafe all                     두 카페에 타이틀·대문·아이콘 3종 적용
//   node cafe_design_setup.mjs --cafe myungli                 myungli 카페만
//   node cafe_design_setup.mjs --cafe all --part title        한 파트만 (all | title | gate | icon)
//   node cafe_design_setup.mjs --cafe all --dry-run           경로 탐색·화면 확인까지만 (업로드/저장 안 함)
//   node cafe_design_setup.mjs --selftest                     정의·URL·분류·후보 경로 자체 검사 (브라우저 안 띄움)
//   옵션: --replace-title  기존 타이틀(우리 시안 여부 확인 불가)을 강제 교체 (되돌릴 수 없음)
//
// 근거(실측 소스 — 2026-12-23):
//   · 2026-12-23 실측 진단(diag_banner_savejeongins_20261223-183807.json)의 카페 메인 관리 링크:
//       - "카페 프로필 변경하기" → https://cafe.naver.com/ManageBaseInformation.nhn?clubid=<id>
//       - "카페 대문 꾸미기"/"대문꾸미기" → https://cafe.naver.com/ManageGateEditor.nhn?clubid=<id>
//   · Cafe studio v26.1221.0 프런트 번들 확인:
//       - 좌측 메뉴 꾸미기 > 레이아웃/스킨/타이틀/카페 대문 은 모두 legacy:true → 레거시 페이지
//         (타이틀 링크 = https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=<id>)
//       - 라우트 /@<clubId>/operation/base-info = "기본 정보" (index.BUO-F2f4.js)
//         · base-info.DRr4UBcm.js: button[aria-label="카페 아이콘 편집"], img[alt="카페 프로필 이미지"], "저장하기"
//         · 클릭 → 숨은 input[type=file][accept=image/*] → CafeProfileCropDialog ("대표사진 편집", 150x150 이상·20MB 미만, "완료")
//           → POST https://upapi.cafe.naver.com/v1.0/cafes/<id>/images/cafeMobileIcon/base64 (cafeUploadApi.DkuQiolj.js / useCafeProfileImagePicker.BL8xRWpQ.js)
//           → "저장하기" 저장 성공 알림(role=alertdialog) "성공적으로 반영되었습니다."
//       - /@<clubId>/creator/home-design ("홈 꾸미기") 은 크리에이터 카페 전용 — 아이콘 폴백 후보(카페 프로필 사진 변경)
//   · 네이버 고객센터(help.naver.com/service/5622):
//       - 타이틀: 15727 — 카페관리 > 꾸미기 > 타이틀 > 사진 첨부하기 (1080 x 50~340px, 50MB)
//         ⚠ "카페 타이틀을 사용할 경우, 미사용으로 변경하거나 타이틀을 삭제할 수 없습니다."
//       - 대문: 15729 — 꾸미기 > 카페 대문(스마트에디터)에서 만들고, 꾸미기 > 레이아웃 > 대문 선택 > 바로적용
//
// 동작 원칙:
//   - 기존 파일(cafe_setup.mjs / cafe_menu_setup.mjs / cafe_banner_setup.mjs)과 상태·세션·프로필을 그대로 재사용한다.
//   - 후보 경로를 순서대로 실제로 열어 보며 작업 화면을 탐색한다(추측 성공 보고 금지).
//     · SPA 로딩 중에는 결정 상태(작업 UI/로그인)가 될 때까지 폴링한다. disabled 버튼을 즉시 실패로 보지 않는다.
//     · 링크만 보이는 화면(links)·로딩(loading)·빈 화면(none)은 "결정 상태"가 아니다 → 계속 대기/다음 후보.
//   - 타이틀 안전장치:
//     · 한 번 적용하면 삭제/미사용 전환이 불가하므로 —
//       - 기존 타이틀 없음 → 적용
//       - state.json 에 기록된 "우리 시안"이 그대로 적용 중 → SKIP (멱등)
//       - state.json 에 기록된 "우리 이전 시안"과 다름 → 새 시안으로 교체(우리가 올린 기존 시안이 이미 업로드된 경우에만 교체)
//       - 기존 타이틀의 주인이 확인되지 않음 → 교체하지 않고 exit 9 (--replace-title 로만 강제 교체)
//   - 같은 카페·같은 파일(sha256)·같은 적용 결과가 state.json 에 있으면 다시 올리지 않는다(중복 0).
//   - 실패 시 logs\diag_design_<slug>_<part>_<ts>.json (URL, title, frames(iframe 구조), input[type=file], 버튼/링크 목록,
//     입력칸·대화상자·이미지·편집영역·셀렉트) + logs\err_design_<slug>_<part>_<ts>.png 를 저장한다.
//   - 저장 성공 신호 후 다시 열어 확인하지 못하면 exit 8(가짜 성공 금지).
//
// 종료 코드:
//   0 OK · 1 일반 오류 · 2 로그인 필요 · 3 꾸미기 PNG 자산 없음 · 4 브라우저 실패/PROFILE_BUSY
//   7 UI/셀렉터 실패(진단 파일 생성) · 8 저장 후 재확인 실패(수동 확인 필요) · 9 타이틀 교체 차단(기존 타이틀 확인 불가)
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   CAFE_DESIGN_HOME, CAFE_DESIGN_DIR, CAFE_DESIGN_PROFILE_MYUNGLI, CAFE_DESIGN_PROFILE_SAVEJEONG,
//   CAFE_DESIGN_HEADLESS, CAFE_DESIGN_CHANNEL, CAFE_DESIGN_TIMEOUT_SCALE,
//   CAFE_DESIGN_NO_SANDBOX, CAFE_DESIGN_PLAYWRIGHT_DIR,
//   CAFE_DESIGN_MOCK_BROWSER, CAFE_DESIGN_MOCK_SCENARIO, CAFE_DESIGN_MOCK_LOG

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
  TITLE_BLOCKED: 9,
};

const HOME_DIR = process.env.CAFE_DESIGN_HOME || "C:\\naver-cafe-setup";
const STATE_PATH = path.join(HOME_DIR, "state.json");
const LOG_DIR = path.join(HOME_DIR, "logs");

const RAW_SCALE = Number(process.env.CAFE_DESIGN_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(5, Math.round(ms * SCALE));
}
const CHROMIUM_SANDBOX = process.env.CAFE_DESIGN_NO_SANDBOX !== "1";

export const PARTS = ["title", "gate", "icon"];

export const CAFE_DEFS = {
  myungli: {
    key: "myungli",
    slug: "moneysidejobnote",
    name: "돈이 되는 부업·재테크 노트",
    clubId: "31837326",
    profile: process.env.CAFE_DESIGN_PROFILE_MYUNGLI || "C:\\myungli-profile",
    label: "myungli / moneysidejobnote",
    intro: "월급 외 수익·배당·엑셀 자동화·디지털 부업을 공식 자료와 실전 기록으로 나누는 카페",
  },
  savejeong: {
    key: "savejeong",
    slug: "savejeongins",
    name: "알면 아끼는 보험·청구 노트",
    clubId: "31837305",
    profile: process.env.CAFE_DESIGN_PROFILE_SAVEJEONG || "C:\\savejeong-profile",
    label: "savejeong / savejeongins",
    intro: "보험금 청구·약관 용어·병원비 보장을 상품 추천 없이 쉽게 정리하는 정보 카페",
  },
};

// 꾸미기 자산 — design-pack 원본 6장 (파일명·치수 정본 — 글자 하나까지 그대로)
export const DESIGN_FILES = {
  myungli: {
    title: { part: "title", file: "myungli-title-1080x260.png", width: 1080, height: 260, label: "타이틀 1080×260" },
    gate: { part: "gate", file: "myungli-gate-860x380.png", width: 860, height: 380, label: "카페 대문 860×380" },
    icon: { part: "icon", file: "myungli-icon-300.png", width: 300, height: 300, label: "대표 아이콘 300×300" },
  },
  savejeong: {
    title: { part: "title", file: "savejeong-title-1080x260.png", width: 1080, height: 260, label: "타이틀 1080×260" },
    gate: { part: "gate", file: "savejeong-gate-860x380.png", width: 860, height: 380, label: "카페 대문 860×380" },
    icon: { part: "icon", file: "savejeong-icon-300.png", width: 300, height: 300, label: "대표 아이콘 300×300" },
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

// ------------------------------------------------------------------ URL 정본 (2026-12-23 확인)

export const TITLE_URL = (clubId) => `https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=${clubId}`;
export const GATE_EDITOR_URL = (clubId) => `https://cafe.naver.com/ManageGateEditor.nhn?clubid=${clubId}`;
export const LAYOUT_URL = (clubId) => `https://cafe.naver.com/ManageLayout.nhn?clubid=${clubId}`;
export const LEGACY_MANAGE_HOME_URL = (clubId) => `https://cafe.naver.com/ManageHome.nhn?clubid=${clubId}`;
export const LEGACY_BASE_INFO_URL = (clubId) => `https://cafe.naver.com/ManageBaseInformation.nhn?clubid=${clubId}`;
export const STUDIO_BASE_INFO_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}/operation/base-info`;
export const STUDIO_HOME_DESIGN_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}/creator/home-design`;
export const STUDIO_HOME_URL = (clubId) => `https://studio.cafe.naver.com/@${clubId}`;
export const CAFE_MAIN_URL = (slug) => `https://cafe.naver.com/${slug}`;

// 결정적 상태 = "이 화면이 해당 파트의 작업 화면(또는 로그인)이라고 판단할 근거가 있는 상태".
// loading / links / none 은 판단 보류 → discover 가 계속 기다린다.
export const DECISIVE_STATUSES = ["login", "title-ready", "gate-editor", "gate-entry", "studio-base-info", "legacy-base-info"];
export function isDecisiveDesignStatus(_part, status) {
  return DECISIVE_STATUSES.includes(String(status || ""));
}

// 후보 경로(순서 중요). 근거는 파일 맨 위 주석 참조.
export function designCandidates(part, clubId, slug) {
  if (part === "title") {
    return [
      { url: TITLE_URL(clubId), via: "legacy-title" },
      { url: STUDIO_HOME_URL(clubId), via: "studio-home-links" },
      { url: CAFE_MAIN_URL(slug), via: "cafe-main-links" },
    ];
  }
  if (part === "gate") {
    return [
      { url: GATE_EDITOR_URL(clubId), via: "legacy-gate-editor" },
      { url: LEGACY_MANAGE_HOME_URL(clubId), via: "legacy-manage-home" },
      { url: STUDIO_HOME_URL(clubId), via: "studio-home-links" },
      { url: CAFE_MAIN_URL(slug), via: "cafe-main-links" },
    ];
  }
  if (part === "icon") {
    return [
      { url: STUDIO_BASE_INFO_URL(clubId), via: "studio-base-info" },
      { url: LEGACY_BASE_INFO_URL(clubId), via: "legacy-base-info" },
      { url: STUDIO_HOME_DESIGN_URL(clubId), via: "studio-home-design" },
      { url: STUDIO_HOME_URL(clubId), via: "studio-home-links" },
      { url: CAFE_MAIN_URL(slug), via: "cafe-main-links" },
    ];
  }
  throw new Error("unknown part: " + part);
}

// 후보 페이지 종류별 '결정 상태' 대기 시간 (Studio 화면은 SPA 데이터 로딩을 기다린다)
export function candidateDwellMs(via) {
  if (/^studio-base-info$/.test(via || "")) return T(15000);
  if (/^studio-home-design$/.test(via || "")) return T(8000);
  if (/^studio-/.test(via || "")) return T(3000);
  return T(2500);
}

// ------------------------------------------------------------------ 공통 유틸

let LOG_TO_FILE = false;
let CURRENT_LOG = "design-run.log";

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
// 이미지 URL 비교용 키 — 쿼리·해시 제거 + 디코드한 pathname
export function srcKey(src) {
  const s = String(src || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    return decodeURIComponent(u.pathname).toLowerCase();
  } catch (e) {
    return s.split(/[?#]/)[0].toLowerCase();
  }
}
export function sameSrc(a, b) {
  const ka = srcKey(a);
  const kb = srcKey(b);
  return !!ka && ka === kb;
}

// 업로드된 이미지 URL 이 "우리 자산 파일"인지 — 네이버 업로더가 URL 경로에 원본 파일명을 남기는 것 확인
// (실측 진단: 카페 프로필 이미지 https://cafethumb.pstatic.net/.../savejeong-icon-300.png?type=c1 )
export function srcMatchesAsset(src, assetFile) {
  const f = String(assetFile || "").trim().toLowerCase();
  if (!f) return false;
  const s = String(src || "").toLowerCase();
  if (!s) return false;
  let decoded = s;
  try {
    decoded = decodeURIComponent(s);
  } catch (e) {}
  const base = f.replace(/\.(png|jpe?g|gif|webp|bmp|heic|heif)$/i, "");
  return decoded.includes(f) || (base.length >= 6 && decoded.includes(base));
}

// -------- 네이티브 JS 대화상자(alert/confirm) 추적 + 브라우저 컨텍스트
//   레거시 네이버 관리 화면은 결과를 DOM role=alertdialog 가 아니라 alert() 로 띄우는 경우가 있다.
//   runCafe 의 page.on('dialog') 핸들러가 여기에 기록한다(자동 수락).
const RUN_CTX = { context: null, dialogs: [] };
export function recordNativeDialog(message) {
  const text = String(message == null ? "" : message);
  RUN_CTX.dialogs.push({ message: text, at: Date.now() });
  if (RUN_CTX.dialogs.length > 200) RUN_CTX.dialogs = RUN_CTX.dialogs.slice(-100);
  return text;
}
function dialogMark() {
  return RUN_CTX.dialogs.length;
}
function dialogsSince(mark) {
  return RUN_CTX.dialogs.slice(Math.max(0, mark));
}
function getContextPages(page) {
  try {
    if (page && typeof page.context === "function") {
      const c = page.context();
      if (c && typeof c.pages === "function") return c.pages();
    }
  } catch (e) {}
  try {
    if (RUN_CTX.context && typeof RUN_CTX.context.pages === "function") return RUN_CTX.context.pages();
  } catch (e) {}
  return [page];
}
function isPageClosed(p) {
  try {
    return typeof p.isClosed === "function" ? !!p.isClosed() : false;
  } catch (e) {
    return true;
  }
}
export function isFailDialogText(t) {
  const s = String(t || "").trim();
  if (!s) return false;
  if (/성공적으로|적용되었습니다|저장되었습니다|반영되었습니다|등록되었습니다|변경되었습니다|완료되었습니다/.test(s) && !/실패|오류|불가/.test(s)) return false;
  return /실패|오류|불가|초과|잘못|권한|먼저\s*첨부|첨부해\s*주|입력해\s*주|선택해\s*주|등록해\s*주|다시\s*시도|올바르지|지원하지|없습니다/.test(s);
}
export function isSuccessDialogText(t) {
  const s = String(t || "").trim();
  if (!s || /\?\s*$/.test(s)) return false;
  if (isFailDialogText(s)) return false;
  return /적용|저장|반영|등록|변경|완료|성공/.test(s);
}

// ------------------------------------------------------------------ 인자 파싱

export function parseArgs(argv) {
  const opts = { cafeTokens: [], partTokens: [], selftest: false, dryRun: false, help: false, replaceTitle: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--cafe") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--cafe 뒤에 all | myungli | savejeong 이 필요합니다.", EXIT.ERROR);
      opts.cafeTokens.push(v);
    } else if (a.startsWith("--cafe=")) {
      opts.cafeTokens.push(a.slice("--cafe=".length));
    } else if (a === "--part") {
      const v = argv[++i];
      if (!v) throw new StageError("args", "--part 뒤에 all | title | gate | icon 이 필요합니다.", EXIT.ERROR);
      opts.partTokens.push(v);
    } else if (a.startsWith("--part=")) {
      opts.partTokens.push(a.slice("--part=".length));
    } else if (a === "--selftest") opts.selftest = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--replace-title") opts.replaceTitle = true;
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

export function resolvePartKeys(tokens) {
  if (!tokens || !tokens.length) return ["title", "gate", "icon"];
  const keys = [];
  for (const t of tokens) {
    const v = String(t).toLowerCase();
    if (v === "all") {
      for (const x of PARTS) if (!keys.includes(x)) keys.push(x);
    } else if (PARTS.includes(v)) {
      if (!keys.includes(v)) keys.push(v);
    } else throw new StageError("args", `알 수 없는 파트: ${t} (all | title | gate | icon)`, EXIT.ERROR);
  }
  return keys;
}

// ------------------------------------------------------------------ 꾸미기 자산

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

export function designPathCandidates(file) {
  return [
    process.env.CAFE_DESIGN_DIR ? path.join(process.env.CAFE_DESIGN_DIR, "assets", "design", file) : null,
    process.env.CAFE_DESIGN_DIR ? path.join(process.env.CAFE_DESIGN_DIR, file) : null,
    path.join(SCRIPT_DIR, "assets", "design", file),
    path.join(HOME_DIR, "assets", "design", file),
    path.join(process.cwd(), "assets", "design", file),
  ].filter(Boolean);
}

export function resolveDesignPath(file) {
  for (const p of designPathCandidates(file)) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (e) {}
  }
  return null;
}

export function resolveDesignAssets(cafeKey, partKeys) {
  const out = {};
  const missing = [];
  const defs = DESIGN_FILES[cafeKey];
  if (!defs) throw new StageError("asset", `알 수 없는 카페 키: ${cafeKey}`, EXIT.ERROR);
  for (const part of partKeys) {
    const def = defs[part];
    if (!def) {
      missing.push(String(part));
      continue;
    }
    const p = resolveDesignPath(def.file);
    const png = p ? readPngInfo(p) : null;
    if (!p || !png) {
      missing.push(def.file);
      continue;
    }
    out[part] = { key: part, part, file: def.file, path: p, label: def.label, width: png.width, height: png.height, expectWidth: def.width, expectHeight: def.height, bytes: png.bytes, sha256: png.sha256 };
  }
  if (missing.length) {
    const firstDef = defs[partKeys.find((k) => defs[k]) || partKeys[0]] || defs[PARTS.find((k) => defs[k])];
    throw new StageError(
      "asset",
      `꾸미기 PNG 자산을 찾지 못했습니다: ${missing.join(", ")} — assets\\design 폴더에 6장을 내려받아 주세요. (찾는 곳: ${designPathCandidates(firstDef.file).join(" · ")})`,
      EXIT.ASSET_MISSING
    );
  }
  for (const part of partKeys) {
    const a = out[part];
    if (a.width !== a.expectWidth || a.height !== a.expectHeight) {
      warn(`${a.file} 크기가 예상(${a.expectWidth}×${a.expectHeight})과 다릅니다: ${a.width}×${a.height} — 원본 파일인지 확인해 주세요.`);
    }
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
  if (!cs.designSetup || typeof cs.designSetup !== "object") cs.designSetup = {};
  if (!cs.designSetup.parts || typeof cs.designSetup.parts !== "object") cs.designSetup.parts = {};
  return cs;
}

export function getPartRecord(cs, part) {
  try {
    return (cs && cs.designSetup && cs.designSetup.parts && cs.designSetup.parts[part]) || null;
  } catch (e) {
    return null;
  }
}

function setPartRecord(cs, part, rec) {
  if (!cs.designSetup) cs.designSetup = { parts: {} };
  if (!cs.designSetup.parts) cs.designSetup.parts = {};
  cs.designSetup.parts[part] = rec;
}

// 동시 실행 방지용 잠금(design_run.lock). 15분 넘은 잠금은 죽은 실행이 남긴 것으로 본다.
const RUN_LOCK_PATH = path.join(HOME_DIR, "design_run.lock");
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
          `다른 cafe_design_setup.mjs 실행이 진행 중입니다(design_run.lock, ${Math.round(age / 1000)}초 전). 열린 실행 창을 닫고 15분 뒤 다시 시도해 주세요.`,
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
  if (process.env.CAFE_DESIGN_MOCK_BROWSER) {
    const mod = await import(pathToFileURL(path.resolve(process.env.CAFE_DESIGN_MOCK_BROWSER)).href);
    const c = mod.chromium || (mod.default && mod.default.chromium) || mod.default;
    if (!c) throw new StageError("browser", "mock 브라우저 모듈에 chromium 이 없습니다.", EXIT.ERROR);
    return c;
  }
  const dirs = [
    process.env.CAFE_DESIGN_PLAYWRIGHT_DIR,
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
    "playwright-core 를 찾지 못했습니다. run_cafe_design.ps1 로 설치하거나 C:\\myungli-publisher\\node_modules 를 재사용해 주세요.",
    EXIT.BROWSER
  );
}

function profileOwnerWin(profileDir) {
  if (process.platform !== "win32") return false;
  if (process.env.CAFE_DESIGN_MOCK_BROWSER) return false;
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
  const headless = process.env.CAFE_DESIGN_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "CAFE_DESIGN_CHANNEL")) primary = process.env.CAFE_DESIGN_CHANNEL || "";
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
function designScanDocument() {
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
        if (t.length <= 180) best = t;
        else break;
      }
      if (best) return best;
      const s = el.closest && el.closest('[role="dialog"], [role="alertdialog"], dialog, section, fieldset');
      return s ? textOf(s).slice(0, 200) : "";
    } catch (e) {
      return "";
    }
  };
  const labelOf = (el) => {
    try {
      const id = el.getAttribute("id");
      if (id) {
        let sel = 'label[for="' + String(id).replace(/"/g, '\\"') + '"]';
        const l = document.querySelector(sel);
        if (l) return textOf(l);
      }
      const wrap = el.closest && el.closest("label");
      return wrap ? textOf(wrap) : "";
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
  const editables = [];
  const selects = [];
  const photoTriggers = [];

  try {
    document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]').forEach((el) => {
      if (!isVisible(el)) return;
      const t = textOf(el);
      if (t) dialogs.push({ text: t, role: el.getAttribute("role") || (String(el.tagName || "").toLowerCase() === "dialog" ? "dialog" : ""), ref: nextRef(el) });
    });
  } catch (e) {}

  const clickSel =
    'button, a, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="option"], [role="tab"], [role="menuitem"], input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"], input[type="image"]';
  try {
    document.querySelectorAll(clickSel).forEach((el) => {
      if (!isVisible(el)) return;
      const tag = String(el.tagName || "").toLowerCase();
      const role = el.getAttribute("role") || "";
      const text = textOf(el);
      let ariaLabel = ariaOf(el);
      // 실측(2026-12-23 2차 PhotoUploader 팝업): 버튼이 <a><img alt="확인"></a> 같은 이미지 링크라
      // innerText·aria-label·title 이 모두 비어 있다 → 자식 img 의 alt / 요소 자신의 alt 를 이름으로 쓴다.
      if (!ariaLabel) {
        try {
          const im = el.matches && el.matches("img") ? el : el.querySelector && el.querySelector("img[alt]");
          const al = im ? String(im.getAttribute("alt") || "").trim() : "";
          if (al) ariaLabel = al;
        } catch (e) {}
      }
      if (!ariaLabel) {
        try {
          const al2 = String(el.getAttribute("alt") || "").trim();
          if (al2) ariaLabel = al2;
        } catch (e) {}
      }
      if (!text && !ariaLabel) ariaLabel = labelOf(el);
      if (!text && !ariaLabel) return;
      clickables.push({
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
        type: el.getAttribute("type") || "",
        name: el.getAttribute("name") || "",
        scope: scopeOf(el),
        ctx: ctxOf(el),
      });
    });
  } catch (e) {}

  // 사진 첨부를 여는 
  // label/span/div 등(버튼·링크로 수집되지 않는 요소) — 실측 타이틀 화면의 '사진 첨부하기' 처럼
  // clickables 에 안 잡히는 트리거를 찾기 위한 목록(클릭은 locator 로 그대로 가능).
  try {
    const PTRIG = /^(사진첨부하기|사진첨부|사진변경|사진등록|사진추가|사진올리기|이미지첨부|이미지추가|이미지등록|파일첨부|첨부하기)$/;
    document.querySelectorAll('label, span, div, p, strong, em, li, i, figure').forEach((el) => {
      if (photoTriggers.length >= 10) return;
      try {
        if (el.closest && el.closest('button, a, [role="button"], input, select, textarea')) return;
      } catch (e) {}
      if (!isVisible(el)) return;
      const t = textOf(el);
      const c = compact(t);
      if (!c || c.length > 20 || !PTRIG.test(c)) return;
      photoTriggers.push({ ref: nextRef(el), tag: String(el.tagName || "").toLowerCase(), text: t.slice(0, 60), ariaLabel: ariaOf(el) });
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
          invalid: String(el.getAttribute("aria-invalid") || ""),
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
    document.querySelectorAll("select").forEach((el) => {
      if (!isVisible(el)) return;
      const opts = [];
      try {
        for (const o of el.options || []) opts.push({ value: o.value, text: String(o.textContent || "").trim().slice(0, 80), selected: !!o.selected });
      } catch (e) {}
      selects.push({
        ref: nextRef(el),
        id: el.getAttribute("id") || "",
        name: el.getAttribute("name") || "",
        ariaLabel: ariaOf(el),
        value: String(el.value == null ? "" : el.value),
        disabled: !!el.disabled,
        inDialog: inDialog(el),
        options: opts.slice(0, 80),
        ctx: ctxOf(el),
      });
    });
  } catch (e) {}

  try {
    document.querySelectorAll('[contenteditable="true"]').forEach((el) => {
      if (!isVisible(el)) return;
      editables.push({
        ref: nextRef(el),
        tag: String(el.tagName || "").toLowerCase(),
        ariaLabel: ariaOf(el),
        placeholder: el.getAttribute("data-placeholder") || el.getAttribute("placeholder") || "",
        text: textOf(el).slice(0, 200),
        inDialog: inDialog(el),
        ctx: ctxOf(el),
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
      let w = 0;
      let h = 0;
      try {
        w = Number(el.naturalWidth || 0);
        h = Number(el.naturalHeight || 0);
      } catch (e) {}
      if (!w || !h) {
        try {
          const r = el.getBoundingClientRect();
          w = Math.round(r.width || 0);
          h = Math.round(r.height || 0);
        } catch (e) {}
      }
      images.push({ src: String(el.currentSrc || el.src || "").slice(0, 400), alt: String(el.getAttribute("alt") || "").slice(0, 120), w, h });
    });
  } catch (e) {}

  return {
    url: location.href,
    title: document.title || "",
    text: String((document.body && document.body.innerText) || "").slice(0, 16000),
    clickables: clickables.slice(0, 500),
    inputs: inputs.slice(0, 150),
    fileInputs: fileInputs.slice(0, 30),
    dialogs: dialogs.slice(0, 30),
    rows: rows.slice(0, 120),
    images: images.slice(0, 120),
    editables: editables.slice(0, 30),
    selects: selects.slice(0, 40),
    photoTriggers: photoTriggers.slice(0, 10),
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
    editables: [],
    selects: [],
    photoTriggers: [],
  };
  let fi = 0;
  for (const frame of frames) {
    try {
      const s = await frame.evaluate(designScanDocument);
      if (s && typeof s === "object") {
        out.frames.push({ index: fi, url: safeFrameUrl(frame), textLen: String(s.text || "").length });
        out.text += (out.text ? "\n" : "") + String(s.text || "");
        for (const kind of ["clickables", "inputs", "fileInputs", "dialogs", "rows", "images", "editables", "selects", "photoTriggers"]) {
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

// 업로드 진행 중 대화상자 안의 단계 버튼(올리기·추가하기 등)이 있으면 눌러 가며 결과를 기다린다.
// allowAny=true 면 role=dialog 밖의 같은 이름 버튼(예: 레이어/확인 링크)까지 누른다(대문 삽입 대기에서 사용).
async function waitWithProgressClicks(page, pred, progressRe, timeoutMs, maxClicks, allowAny) {
  const deadline = Date.now() + Math.max(5, timeoutMs);
  const limit = maxClicks == null ? 3 : maxClicks;
  let clicks = 0;
  const lastName = { v: "" };
  while (true) {
    const snap = await scanPage(page);
    if (pred(snap)) return snap;
    if (clicks < limit) {
      const pick = (c) => !c.disabled && progressRe.test(compact((c.text || "") + (c.ariaLabel || "")));
      const pb =
        (snap.clickables || []).find((c) => c.inDialog && pick(c)) ||
        (allowAny ? (snap.clickables || []).find((c) => pick(c) && compact((c.text || "") + (c.ariaLabel || "")) !== lastName.v) : null);
      if (pb) {
        info(`업로드 진행 버튼 클릭: '${pb.text || pb.ariaLabel}'`);
        lastName.v = compact((pb.text || "") + (pb.ariaLabel || ""));
        try {
          await clickItem(pb);
        } catch (e) {}
        clicks++;
        await sleep(T(400));
        continue;
      }
    }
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
  return /nid\.naver\.com\/(nidlogin|login)|nidlogin\.login|nid\.naver\.com\/nidlogin/i.test(String(u || ""));
}
export function isLoginText(t) {
  const s = String(t || "");
  return /네이버\s*로그인/.test(s) && /아이디|비밀번호|로그인\s*상태\s*유지/.test(s) && !/로그아웃/.test(s);
}

export function alertTexts(snap) {
  return (snap && snap.dialogs ? snap.dialogs : []).filter((d) => !d.role || d.role === "alertdialog").map((d) => String(d.text || ""));
}
export function alertErrorText(snap) {
  const t = alertTexts(snap).join(" | ");
  if (!t) return "";
  if (/성공적으로|적용되었습니다|저장되었습니다|반영되었습니다|등록되었습니다|변경되었습니다/.test(t) && !/실패|오류|불가/.test(t)) return "";
  if (/실패|오류|불가|잘못|권한이\s*없|확인할\s*수\s*없|입력해\s*주세요|선택해\s*주세요|이미지.*(없|아닙)|초과/.test(t)) return t.slice(0, 300);
  return "";
}
export function alertSuccessText(snap) {
  const t = alertTexts(snap).join(" | ");
  if (!t) return "";
  if (alertErrorText(snap)) return "";
  if (/성공적으로|적용되었습니다|저장되었습니다|반영되었습니다|등록되었습니다|변경되었습니다/.test(t)) return t.slice(0, 300);
  return "";
}

export function collectLinks(snap, re) {
  const out = [];
  const seen = new Set();
  for (const c of snap.clickables || []) {
    const txt = (c.text || "") + " " + (c.ariaLabel || "");
    if (!re.test(txt)) continue;
    const href = String(c.href || "");
    if (!href) continue;
    try {
      const u = new URL(href, snap.url || undefined);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (seen.has(u.href)) continue;
      seen.add(u.href);
      out.push({ url: u.href, text: String(c.text || c.ariaLabel || "").trim().slice(0, 40) });
    } catch (e) {}
  }
  return out;
}

// ---------------- 타이틀

export function findTitleAddButton(snap) {
  const cl = snap.clickables || [];
  const match = (c) => {
    const s = compact((c.text || "") + " " + (c.ariaLabel || ""));
    return /^(사진첨부하기|사진첨부|사진변경|사진등록|타이틀등록|타이틀변경|이미지첨부|이미지등록|첨부하기)$/.test(s) || /사진첨부|사진변경|사진등록|타이틀등록|타이틀변경/.test(s);
  };
  const hit = cl.find((c) => !c.disabled && match(c)) || null;
  return hit;
}
export function findTitleAddButtonAny(snap) {
  const cl = snap.clickables || [];
  const match = (c) => {
    const s = compact((c.text || "") + " " + (c.ariaLabel || ""));
    return /^(사진첨부하기|사진첨부|사진변경|사진등록|타이틀등록|타이틀변경|이미지첨부|이미지등록|첨부하기)$/.test(s) || /사진첨부|사진변경|사진등록|타이틀등록|타이틀변경/.test(s);
  };
  return cl.find(match) || null;
}
export function findTitleApplyButton(snap) {
  const cl = snap.clickables || [];
  const exact = (c) => /^(바로적용|적용하기|적용|저장하기|저장|등록하기|등록)$/.test(compact(c.text || ""));
  return cl.find((c) => !c.disabled && exact(c)) || cl.find((c) => !c.disabled && /^(바로적용|적용)$/.test(compact(c.ariaLabel || ""))) || null;
}
// 타이틀 화면의 '사진 첨부하기' 트리거(실측: 버튼·링크로 안 잡히는 label/span 류)
export function findTitlePhotoTrigger(snap) {
  const tr = snap.photoTriggers || [];
  return tr.find((t) => /^(사진첨부하기|사진첨부|사진변경|사진등록|사진추가|이미지첨부|이미지등록)$/.test(compact(t.text || t.ariaLabel || ""))) || null;
}
export function findTitleImage(snap) {
  const imgs = (snap.images || []).filter((i) => {
    const s = String(i.src || "");
    if (!s) return false;
    if (/^(data:|blob:)/i.test(s)) return false;
    if (/\.svg(\?|$)/i.test(s)) return false;
    if (/(default|noimage|no_image|blank|spacer|nstatic\/images)/i.test(s)) return false;
    return true;
  });
  const dim = (i) => Number(i.w || i.width || 0);
  const score = (i) => {
    let s = 0;
    if (/타이틀/i.test(String(i.alt || ""))) s += 4;
    if (/(title|logo|userimage)/i.test(String(i.src || ""))) s += 3;
    if (dim(i) >= 800) s += 2;
    return s;
  };
  const cands = imgs.filter((i) => score(i) > 0 && (dim(i) === 0 || dim(i) >= 250));
  cands.sort((a, b) => score(b) - score(a));
  return cands[0] || null;
}
export function isStrongTitleImage(img) {
  if (!img) return false;
  return /타이틀/i.test(String(img.alt || "")) || Number(img.w || img.width || 0) >= 600;
}

export function classifyTitlePage(snap) {
  const s = snap || {};
  if (isLoginUrl(s.url) || isLoginText(s.text)) return { status: "login" };
  const text = String(s.text || "");
  const url = String(s.url || "");
  const titleCtx = /타이틀/.test(text) || /ManageLogoUserImageView/i.test(url);
  const addBtn = findTitleAddButton(s);
  const addAny = findTitleAddButtonAny(s);
  const applyBtn = findTitleApplyButton(s);
  const fi = s.fileInputs || [];
  const existing = findTitleImage(s);
  if (titleCtx && (addBtn || applyBtn || fi.length > 0 || isStrongTitleImage(existing))) {
    return { status: "title-ready", hasExisting: !!existing, existingSrc: existing ? existing.src : null, applyReady: !!applyBtn, canAdd: !!addBtn || fi.length > 0 };
  }
  if (titleCtx && addAny && addAny.disabled) return { status: "loading", hint: "title-add-disabled" };
  const links = collectLinks(s, /타이틀/);
  if (links.length) return { status: "links", links };
  return { status: "none", links: [] };
}

// 타이틀 안전 정책: 기존 타이틀이 이미 적용되어 있고 "우리 시안"임이 state 또는 파일명으로 확인될 때만 교체/스킵한다.
export function decideTitlePolicy({ existingSrc, record, assetSha, replaceTitle, assetFile }) {
  if (!existingSrc) return { action: "apply", reason: "no-existing" };
  const rec = record || null;
  const oursByName = !!assetFile && srcMatchesAsset(existingSrc, assetFile);
  if (rec && rec.status === "done" && rec.appliedSrc && sameSrc(existingSrc, rec.appliedSrc)) {
    if (rec.sha256 === assetSha && !replaceTitle) return { action: "skip", reason: "ours-same" };
    return { action: "replace", reason: "ours-updated" };
  }
  // 업로드 URL 에 우리 자산 파일명이 그대로 있으면 (= 이전 실행에서 이미 적용된 우리 시안) state 가 없거나 오래돼도 우리 것으로 본다.
  if (oursByName) {
    if (rec && rec.sha256 && rec.sha256 !== assetSha) return { action: "replace", reason: "ours-updated" };
    return { action: "skip", reason: "ours-by-name" };
  }
  if (replaceTitle) return { action: "replace", reason: "forced" };
  return { action: "block", reason: "unknown-existing" };
}

// 실측(2026-12-23 2차 진단): 타이틀이 실제로 적용된 뒤 타이틀 관리 화면의 <img alt="카페로고"> src 가
// "https://cafeptthumb-phinf.pstatic.netundefined/" 처럼 호스트/경로가 깨져(undefined) 나온다.
// 이런 URL 은 파일명이 없어 우리 자산과 맞춰볼 수 없다 → '불투명(opaque)' 판정 후 별도 근거로 우리 시안인지 확인한다.
export function isOpaqueTitleSrc(src) {
  const s = String(src || "").trim();
  if (!s) return true;
  if (/undefined|null/i.test(s)) return true;
  if (!/^https?:\/\//i.test(s)) return true;
  try {
    const u = new URL(s);
    const base = decodeURIComponent(u.pathname || "").split("/").filter(Boolean).pop() || "";
    if (!base || !/\.[a-z0-9]{2,5}$/i.test(base)) return true;
    return false;
  } catch (e) {
    return true;
  }
}

// 타이틀 관리 화면이 '등록된 사진이 있음'을 보여주는지(실측: "등록한 사진을 클릭하면 편집할 수 있습니다" + '사진변경' 링크)
export function titlePageShowsRegisteredPhoto(snap) {
  const s = snap || {};
  const t = String(s.text || "");
  if (/등록한\s*사진|등록된\s*(타이틀|사진)/.test(t)) return true;
  const cl = s.clickables || [];
  if (cl.some((c) => /^(사진변경|사진 변경)$/.test(String(c.text || "").trim()))) return true;
  return false;
}

// state 기록이 '이 자산(sha)으로 타이틀 적용을 시도했다'는 근거인지.
//  · status 'applying' = 되돌릴 수 없는 '바로적용' 클릭 직전에 남기는 시도 기록
//  · stage 'title-apply' = 업로드까지 가서 '바로적용' 단계에서 결과 확인에 실패한 기록(1차 실측)
export function titleRecordShowsApplyAttempt(rec, assetSha) {
  if (!rec || !assetSha) return false;
  if (rec.sha256 !== assetSha) return false;
  return rec.status === "applying" || rec.stage === "title-apply" || rec.status === "applied-unverified";
}

// ---------------- 카페 대문

export function findGateEntryButton(snap) {
  const cl = snap.clickables || [];
  const m = (c) => /(대문만들기|대문작성|새대문|대문추가|대문등록|대문편집|대문수정|대문바꾸기|대문꾸미기)/.test(compact((c.text || "") + (c.ariaLabel || "")));
  return cl.find((c) => !c.disabled && !c.href && m(c)) || null;
}
export function findGateEntryButtonAny(snap) {
  const cl = snap.clickables || [];
  const m = (c) => /(대문만들기|대문작성|새대문|대문추가|대문등록|대문편집|대문수정|대문바꾸기|대문꾸미기)/.test(compact((c.text || "") + (c.ariaLabel || "")));
  return cl.find((c) => !c.href && m(c)) || null;
}
export function findGateSaveButton(snap) {
  const cl = snap.clickables || [];
  const direct = (c) => !c.disabled && /^(저장|저장하기|등록|등록하기|대문등록|대문저장|저장및등록)$/.test(compact(c.text || ""));
  // 실측 대문 편집기(ManageGateEditor)에는 '저장' 버튼이 없고 메인 페이지의 '바로적용' 링크가 적용 버튼이다.
  const apply = (c) => !c.disabled && /^(바로적용|적용하기|적용)$/.test(compact(c.text || ""));
  return cl.find((c) => direct(c) && c.inDialog) || cl.find(direct) || cl.find(apply) || null;
}
export function findGatePhotoButton(snap) {
  const cl = snap.clickables || [];
  return (
    cl.find((c) => !c.disabled && /^(사진|이미지|사진첨부|이미지첨부|사진추가|이미지추가|사진등록|이미지등록|파일첨부|첨부)$/.test(compact((c.text || "") + (c.ariaLabel || "")))) ||
    cl.find((c) => !c.disabled && /(사진|이미지)(첨부|추가|등록|업로드)/.test(compact((c.text || "") + (c.ariaLabel || "")))) ||
    null
  );
}
export function findGateImage(snap) {
  const imgs = (snap.images || []).filter((i) => {
    const s = String(i.src || "");
    if (!s) return false;
    if (/^data:/i.test(s)) return false;
    if (/\.svg(\?|$)/i.test(s)) return false;
    if (/(default|noimage|no_image|blank|spacer|nstatic\/images)/i.test(s)) return false;
    return true;
  });
  const dim = (i) => Number(i.w || i.width || 0);
  const score = (i) => {
    let s = 0;
    if (/대문/i.test(String(i.alt || ""))) s += 4;
    if (/(gate|cafe_gate)/i.test(String(i.src || ""))) s += 3;
    if (dim(i) >= 600) s += 2;
    return s;
  };
  const cands = imgs.filter((i) => score(i) > 0 && (dim(i) === 0 || dim(i) >= 200));
  cands.sort((a, b) => score(b) - score(a));
  return cands[0] || null;
}

export function classifyGatePage(snap) {
  const s = snap || {};
  if (isLoginUrl(s.url) || isLoginText(s.text)) return { status: "login" };
  const text = String(s.text || "");
  const url = String(s.url || "");
  const gateCtx = /대문/.test(text) || /ManageGate|GateEditor/i.test(url);
  const saveBtn = findGateSaveButton(s);
  const photoBtn = findGatePhotoButton(s);
  const fi = s.fileInputs || [];
  const editables = s.editables || [];
  const hasEditor = editables.length > 0 || fi.length > 0 || !!photoBtn;
  const entryBtn = findGateEntryButton(s);
  const entryAny = findGateEntryButtonAny(s);
  const existingImg = findGateImage(s);
  if (gateCtx && hasEditor) {
    return { status: "gate-editor", hasExisting: !!existingImg, existingSrc: existingImg ? existingImg.src : null, missingSave: !saveBtn };
  }
  if (gateCtx && entryBtn) return { status: "gate-entry", entryText: entryBtn.text || entryBtn.ariaLabel };
  if (gateCtx && entryAny && entryAny.disabled) return { status: "loading", hint: "gate-entry-disabled" };
  const links = collectLinks(s, /대문/).filter((l) => !/CafeGateHistory/i.test(l.url));
  if (links.length) return { status: "links", links };
  return { status: "none", links: [] };
}

export function findGateLayoutControl(snap) {
  const cl = snap.clickables || [];
  const m = (c) => {
    const t = compact((c.text || "") + (c.ariaLabel || ""));
    return /^(대문|대문사용|대문선택|대문으로설정|대문설정|스마트에디터대문|대문형|대문보이기)$/.test(t) || (/대문/.test(t) && /(사용|선택|설정|보이기)/.test(t));
  };
  const cands = cl.filter((c) => c.role === "radio" || c.role === "checkbox" || c.role === "tab" || c.tag === "button" || c.tag === "input");
  return (
    cands.find(m) ||
    cands.find((c) => (c.role === "radio" || c.role === "checkbox" || c.tag === "input") && /대문/.test(compact(c.ctx || "")) && !/지난\s*대문|플래시/.test(String(c.ctx || ""))) ||
    null
  );
}
export function findLayoutApplyButton(snap) {
  const cl = snap.clickables || [];
  return cl.find((c) => !c.disabled && /^(바로적용|적용하기|적용|저장하기|저장)$/.test(compact(c.text || ""))) || null;
}

export function classifyLayoutPage(snap) {
  const s = snap || {};
  if (isLoginUrl(s.url) || isLoginText(s.text)) return { status: "login" };
  const text = String(s.text || "");
  const url = String(s.url || "");
  const layoutCtx = /레이아웃/.test(text) || /ManageLayout/i.test(url);
  if (!layoutCtx) return { status: "none" };
  const ctl = findGateLayoutControl(s);
  const applyBtn = findLayoutApplyButton(s);
  const disabledApply = (s.clickables || []).some((c) => c.disabled && /^(바로적용|적용|적용하기)$/.test(compact(c.text || "")));
  if (ctl && applyBtn) return { status: "layout", hasControl: true, controlChecked: String(ctl.checked) === "true", applyText: applyBtn.text || applyBtn.ariaLabel };
  if (!ctl && applyBtn) return { status: "layout", hasControl: false, controlChecked: null, applyText: applyBtn.text || applyBtn.ariaLabel };
  if (!applyBtn && disabledApply) return { status: "loading", hint: "layout-apply-disabled" };
  return { status: "layout", hasControl: false, controlChecked: null, applyText: null };
}

// ---------------- 대표 아이콘

export function findIconEditButton(snap) {
  const cl = snap.clickables || [];
  const m = (c) => {
    const a = compact(c.ariaLabel || "");
    const t = compact(c.text || "");
    return /^(카페아이콘편집|카페프로필사진변경|프로필사진변경|아이콘편집|카페아이콘변경)$/.test(a) || /^(카페아이콘편집|카페아이콘변경|카페프로필사진변경|프로필사진변경)$/.test(t) || /카페아이콘편집|프로필사진변경/.test(a + t);
  };
  return cl.find((c) => !c.disabled && m(c)) || null;
}
export function findIconEditButtonAny(snap) {
  const cl = snap.clickables || [];
  const m = (c) => {
    const a = compact(c.ariaLabel || "");
    const t = compact(c.text || "");
    return /^(카페아이콘편집|카페프로필사진변경|프로필사진변경|아이콘편집|카페아이콘변경)$/.test(a) || /^(카페아이콘편집|카페아이콘변경|카페프로필사진변경|프로필사진변경)$/.test(t) || /카페아이콘편집|프로필사진변경/.test(a + t);
  };
  return cl.find(m) || null;
}
export function findIconSaveButton(snap) {
  const cl = snap.clickables || [];
  const t = (c) => compact(c.text || "");
  const decoy = (c) => /검색어|키워드|댓글|초대|쪽지|메일|쿠폰|문의/.test(compact((c.ctx || "") + " " + (c.text || "")));
  // 실측 Studio 기본 정보 화면의 저장 버튼은 '수정하기'
  const primary = (c) => !c.disabled && /^(수정하기|저장하기|저장|적용하기|적용|등록하기|완료)$/.test(t(c));
  const secondary = (c) => !c.disabled && /^(수정|등록)$/.test(t(c));
  return cl.find((c) => primary(c) && !decoy(c)) || cl.find((c) => secondary(c) && !decoy(c)) || null;
}
export function findIconImage(snap) {
  const imgs = snap.images || [];
  return (
    imgs.find((i) => /카페\s*프로필\s*이미지|카페\s*아이콘|대표\s*사진/.test(String(i.alt || ""))) ||
    imgs.find((i) => /cafeMobileIcon|profileImage|cafe_?icon|cafeProfile/i.test(String(i.src || ""))) ||
    null
  );
}
export function isDefaultIconSrc(src) {
  const s = String(src || "");
  if (!s) return true;
  if (/^(data:|blob:)/i.test(s)) return true;
  return /default|noimage|no_image|profile-default|home-cover-default|blank|spacer/i.test(s);
}

export function classifyIconPage(snap) {
  const s = snap || {};
  if (isLoginUrl(s.url) || isLoginText(s.text)) return { status: "login" };
  const text = String(s.text || "");
  const url = String(s.url || "");
  const editBtn = findIconEditButton(s);
  const editAny = findIconEditButtonAny(s);
  const saveBtn = findIconSaveButton(s);
  const img = findIconImage(s);
  const fi = s.fileInputs || [];
  if (editBtn) return { status: "studio-base-info", hasEdit: true, currentSrc: img ? img.src : null, hasSave: !!saveBtn };
  if (editAny && editAny.disabled) return { status: "loading", hint: "icon-edit-disabled" };
  const textSignal = /(카페\s*아이콘|카페\s*프로필\s*이미지|프로필\s*사진|대표\s*이미지|카페\s*프로필\s*변경)/.test(text);
  if (textSignal && saveBtn && (fi.length > 0 || img) && /cafe\.naver\.com\/Manage/i.test(url)) {
    return { status: "legacy-base-info", hasFileInput: fi.length > 0, currentSrc: img ? img.src : null };
  }
  const links = collectLinks(s, /기본\s*정보|아이콘|프로필/);
  if (links.length) return { status: "links", links };
  return { status: "none", links: [] };
}

export function classifyDesignPage(part, snap) {
  if (part === "title") return classifyTitlePage(snap);
  if (part === "gate") return classifyGatePage(snap);
  if (part === "icon") return classifyIconPage(snap);
  return { status: "none" };
}

// ------------------------------------------------------------------ 진단 저장

async function dumpDesignDiagnostics(page, cafe, part, infoObj) {
  const stamp = timestampSlug();
  const shotPath = path.join(LOG_DIR, `err_design_${cafe.slug}_${part}_${stamp}.png`);
  const diagPath = path.join(LOG_DIR, `diag_design_${cafe.slug}_${part}_${stamp}.json`);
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
    cafe: { key: cafe.key, slug: cafe.slug, label: cafe.label, profile: cafe.profile, clubId: (infoObj && infoObj.clubId) || null },
    part,
    home: HOME_DIR,
    statePath: STATE_PATH,
    url: snap ? snap.url : "",
    title: snap ? snap.title : "",
    shot: shotOk ? shotPath : null,
    info: infoObj || {},
    frames: snap ? snap.frames : [],
    textSample: snap ? String(snap.text || "").slice(0, 6000) : "",
    clickables: snap
      ? snap.clickables.slice(0, 120).map((c) => ({
          tag: c.tag,
          role: c.role,
          text: c.text,
          ariaLabel: c.ariaLabel,
          disabled: c.disabled,
          inDialog: c.inDialog,
          checked: c.checked,
          href: c.href,
          id: c.id,
          type: c.type,
          scope: c.scope,
          ctx: c.ctx,
          frameIndex: c.frameIndex,
        }))
      : [],
    inputs: snap
      ? snap.inputs.slice(0, 80).map((i) => ({
          tag: i.tag,
          type: i.type,
          ariaLabel: i.ariaLabel,
          placeholder: i.placeholder,
          value: i.value,
          disabled: i.disabled,
          readonly: i.readonly,
          id: i.id,
          name: i.name,
          scope: i.scope,
          ctx: i.ctx,
          frameIndex: i.frameIndex,
        }))
      : [],
    fileInputs: snap ? snap.fileInputs.slice(0, 30).map((f) => ({ id: f.id, name: f.name, ariaLabel: f.ariaLabel, accept: f.accept, disabled: f.disabled, inDialog: f.inDialog, frameIndex: f.frameIndex })) : [],
    dialogs: snap ? snap.dialogs.slice(0, 30).map((d) => ({ text: d.text, role: d.role })) : [],
    rows: snap ? snap.rows.slice(0, 80) : [],
    images: snap ? snap.images.slice(0, 60) : [],
    editables: snap ? snap.editables.slice(0, 20).map((e) => ({ tag: e.tag, ariaLabel: e.ariaLabel, placeholder: e.placeholder, text: e.text, inDialog: e.inDialog, frameIndex: e.frameIndex })) : [],
    selects: snap ? snap.selects.slice(0, 30) : [],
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
    await page.goto(CAFE_MAIN_URL(cafe.slug), { waitUntil: "domcontentloaded", timeout: T(45000) });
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
    throw new StageError("cafeId", `카페 ${cafe.slug} 의 cafeId(clubId)를 state.json 과 카페 페이지에서 찾지 못했습니다.`, EXIT.UI_FAILED);
  }
  cs.cafeId = id;
  saveState(state);
  return id;
}

// ------------------------------------------------------------------ 경로 탐색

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
  return new StageError("login", "LOGIN_REQUIRED: 관리 페이지가 네이버 로그인으로 이동했습니다. 기존 프로필의 로그인 세션을 확인해 주세요.", EXIT.LOGIN_REQUIRED);
}

export async function discoverDesignTarget(page, cafe, part, clubId, opts) {
  const queue = designCandidates(part, clubId, cafe.slug).map((c) => Object.assign({}, c));
  const seen = new Set();
  const tried = [];
  let n = 0;
  while (queue.length && n < 12) {
    const c = queue.shift();
    n++;
    if (!c.url || seen.has(c.url)) continue;
    seen.add(c.url);
    info(`[${part}] 후보 페이지 시도 [${n}]: ${c.url} (${c.via})`);
    const first = n === 1;
    const { snap: openSnap, gotoErr } = await gotoAndSnap(page, c.url, first);
    let snap = openSnap;
    let cls = classifyDesignPage(part, snap);
    if (isLoginUrl(snap.url) || isLoginText(snap.text)) throw loginStageError();
    if (!isDecisiveDesignStatus(part, cls.status)) {
      const dwell = candidateDwellMs(c.via);
      const settled = await waitForScan(
        page,
        (s) => isLoginUrl(s.url) || isLoginText(s.text) || isDecisiveDesignStatus(part, classifyDesignPage(part, s).status),
        dwell
      );
      snap = settled || (await scanPage(page));
      cls = classifyDesignPage(part, snap);
      if (isLoginUrl(snap.url) || isLoginText(snap.text)) throw loginStageError();
      info(`  → ${dwell}ms 대기 후 판별: ${cls.status}`);
    }
    tried.push({ url: c.url, via: c.via, finalUrl: snap.url, status: cls.status, gotoErr, title: snap.title });
    info(`  → 판별: ${cls.status}${gotoErr ? " (gotoErr: " + gotoErr + ")" : ""}`);
    if (isDecisiveDesignStatus(part, cls.status) && cls.status !== "login") {
      return { target: c, cls, snap, tried };
    }
    for (const l of cls.links || []) {
      if (!seen.has(l.url) && queue.length < 20) {
        queue.push({ url: l.url, via: `link:${(l.text || "").slice(0, 24)}`, from: c.via });
      }
    }
  }
  return { target: null, tried };
}

// ------------------------------------------------------------------ 공통 흐름 도우미

async function dismissAlert(page) {
  try {
    const s = await scanPage(page);
    if (!alertTexts(s).length) return false;
    const okBtn =
      (s.clickables || []).find((c) => c.inDialog && !c.disabled && /^(확인|닫기|ok|예)$/i.test(compact(c.text || ""))) ||
      (s.clickables || []).find((c) => !c.disabled && /^(확인|닫기)$/.test(compact(c.text || "")));
    if (okBtn) {
      await clickItem(okBtn);
      await sleep(T(200));
      return true;
    }
  } catch (e) {}
  return false;
}

// 결과 알림(alertdialog)이 아닌 일반 확인 대화상자(있으면)만 확인한다 — 결과 알림은 성공/오류 판별 전에 닫지 않는다.
async function confirmDialogIfNeeded(page) {
  try {
    const s = await scanPage(page);
    if (alertTexts(s).length > 0) return false;
    const btns = (s.clickables || []).filter((c) => c.inDialog && !c.disabled && /^(확인|적용|예)$/.test(compact(c.text || "")));
    if (!btns.length) return false;
    await clickItem(btns[0]);
    await sleep(T(200));
    return true;
  } catch (e) {
    return false;
  }
}

async function attachViaButtonOrInput(page, btn, assetPath) {
  let method = "";
  if (btn) {
    let chooserP = null;
    if (typeof page.waitForEvent === "function") {
      chooserP = page.waitForEvent("filechooser", { timeout: T(8000) }).catch(() => null);
    }
    await clickItem(btn);
    const chooser = chooserP ? await chooserP : null;
    if (chooser && typeof chooser.setFiles === "function") {
      await chooser.setFiles(assetPath);
      method = "chooser";
    }
  }
  if (!method) {
    const s2 = await waitForScan(page, (s) => (s.fileInputs || []).length > 0, T(6000));
    const s3 = s2 || (await scanPage(page));
    const fi = (s3.fileInputs || [])[0];
    if (!fi) throw new StageError("file-input", "이미지 파일 입력(input[type=file])을 찾지 못했습니다.", EXIT.UI_FAILED);
    const loc = refLocator(fi);
    if (typeof loc.setInputFiles !== "function") {
      throw new StageError("file-input", "파일 입력에 파일을 넣을 방법이 없습니다.", EXIT.UI_FAILED);
    }
    await loc.setInputFiles(assetPath);
    method = "direct";
  }
  return method;
}

// -------- 사진 업로더(별도 파일 선택 창·팝업) 공통 처리

async function clickAndCatchChooser(page, item, assetPath, timeoutMs) {
  let chooserP = null;
  if (typeof page.waitForEvent === "function") {
    chooserP = page.waitForEvent("filechooser", { timeout: T(timeoutMs || 8000) }).catch(() => null);
  }
  await clickItem(item);
  const chooser = chooserP ? await chooserP : null;
  if (chooser && typeof chooser.setFiles === "function") {
    await chooser.setFiles(assetPath);
    return true;
  }
  return false;
}

// 사진 업로더(팝업) 창의 진행 버튼 탐색 — 실측 2차: 버튼이 <a><img alt="확인"></a> 이미지 링크라
// text 가 비어 있고 ariaLabel(스캔의 img-alt 폴백) 에만 이름이 있다. inDialog 여부도 따지지 않는다(팝업 자체가 창).
const UPLOADER_PROGRESS_RE = /^(올리기|확인|등록|등록하기|첨부|첨부하기|적용|추가|추가하기|저장|완료|삽입|삽입하기|업로드|전송)$/;
export function findUploaderProgressButton(snap) {
  const cl = (snap && snap.clickables) || [];
  const name = (c) => String((c.text || "") + " " + (c.ariaLabel || "")).trim();
  const bad = (c) => /^(취소|닫기|취소하기|close|닫기버튼|prev|next)$/.test(compact(name(c)));
  const list = cl.filter((c) => !c.disabled && !bad(c) && UPLOADER_PROGRESS_RE.test(compact(name(c))));
  if (!list.length) return null;
  const rank = (c) => {
    const t = compact(name(c));
    if (/^(올리기|확인|삽입|등록하기|추가하기|완료)$/.test(t)) return 0;
    if (/^(등록|첨부|첨부하기|추가|저장|적용|업로드|전송|삽입하기)$/.test(t)) return 1;
    return 2;
  };
  list.sort((a, b) => rank(a) - rank(b));
  return list[0];
}

// 레거시 스마트에디터·타이틀 화면의 '사진' 은 파일 선택창을 바로 열지 않고 포토업로더 팝업 창을 여는 경우가 있다(실측 진단: 사진 링크 클릭 후 input[type=file] 없음).
// 팝업 창에서 파일 입력 → '올리기/확인' 등 진행 버튼 → 창 닫힘까지 처리한다.
async function handlePhotoUploaderPopup(popup, asset) {
  const seen = { url: "", files: 0, buttons: [], clicked: [] };
  let snap = await waitForScan(
    popup,
    (s) =>
      (s.fileInputs || []).length > 0 ||
      (s.clickables || []).some((c) => !c.disabled && /(내pc|컴퓨터|찾아보기|사진선택|파일선택|사진첨부|사진추가|파일추가|올리기|확인)/.test(compact((c.text || "") + (c.ariaLabel || "")))),
    T(12000)
  );
  if (!snap) snap = await scanPage(popup).catch(() => null);
  if (!snap) throw new StageError("gate-upload", "사진 업로더 창의 내용을 읽지 못했습니다.", EXIT.UI_FAILED);
  try {
    seen.url = String(snap.url || "").slice(0, 300);
    seen.files = (snap.fileInputs || []).length;
    seen.buttons = (snap.clickables || [])
      .filter((c) => !c.disabled && String(c.text || c.ariaLabel || "").trim())
      .map((c) => String(c.text || c.ariaLabel || "").trim().slice(0, 30))
      .slice(0, 15);
  } catch (e) {}
  let method = "popup";
  const fi = (snap.fileInputs || [])[0];
  if (fi) {
    const loc = refLocator(fi);
    if (typeof loc.setInputFiles !== "function") throw new StageError("gate-upload", "사진 업로더 창에 파일을 넣을 방법이 없습니다.", EXIT.UI_FAILED);
    await loc.setInputFiles(asset.path);
    method = "popup-input";
  } else {
    const btn = (snap.clickables || []).find((c) => !c.disabled && /(내pc|컴퓨터|찾아보기|사진선택|파일선택|사진첨부|사진추가|파일추가)/.test(compact((c.text || "") + (c.ariaLabel || ""))));
    if (!btn) throw new StageError("gate-upload", "사진 업로더 창에서 파일 입력(input[type=file]·'내 PC')을 찾지 못했습니다.", EXIT.UI_FAILED);
    const okChooser = await clickAndCatchChooser(popup, btn, asset.path, 8000);
    if (!okChooser) throw new StageError("gate-upload", "사진 업로더 창에서 파일 선택 창이 열리지 않았습니다.", EXIT.UI_FAILED);
    method = "popup-chooser";
  }
  info(`사진 업로더 창에 파일 넣음 (${method}) — 올리기/확인 진행 대기`);
  const deadline = Date.now() + T(30000);
  let lastClick = 0;
  let lastKey = "";
  while (Date.now() < deadline) {
    if (isPageClosed(popup)) break;
    let s = null;
    try {
      s = await scanPage(popup);
    } catch (e) {
      s = null;
    }
    if (!s) break;
    if (alertErrorText(s)) throw new StageError("gate-upload-fail", "사진 업로더 오류 알림: " + alertErrorText(s), EXIT.UI_FAILED);
    const pb = findUploaderProgressButton(s);
    const pk = pb ? compact((pb.text || "") + (pb.ariaLabel || "")) : "";
    if (pb && (lastClick === 0 || Date.now() - lastClick > T(800) || pk !== lastKey)) {
      info(`업로더 '${String(pb.text || pb.ariaLabel || "").trim()}' 클릭`);
      if (seen.clicked.length < 10) seen.clicked.push(String(pb.text || pb.ariaLabel || "").trim().slice(0, 30));
      try {
        await clickItem(pb);
      } catch (e) {}
      lastClick = Date.now();
      lastKey = pk;
    } else if (lastClick && Date.now() - lastClick > T(8000)) {
      break; // 버튼을 누른 뒤 창이 안 닫혀도 업로드 결과를 메인 화면에서 기다린다
    }
    await sleep(T(250));
  }
  if (!isPageClosed(popup)) {
    try {
      await popup.close();
    } catch (e) {}
  }
  return { method, seen };
}

// 트리거(사진 첨부하기 label/링크/버튼) 클릭 → (1) 파일 선택창(filechooser) (2) 팝업(사진 업로더 창) (3) 현재 페이지의 input[type=file] 순으로 파일을 넣는다.
// 반환: { method, seen? }
async function pickPhotoUpload(page, trigger, asset) {
  let chooserP = null;
  if (typeof page.waitForEvent === "function") {
    chooserP = page.waitForEvent("filechooser", { timeout: T(8000) }).catch(() => null);
  }
  const beforePages = getContextPages(page).slice();
  await clickItem(trigger);
  const deadline = Date.now() + T(10000);
  while (Date.now() < deadline) {
    if (chooserP) {
      const ch = await Promise.race([chooserP, sleep(T(120)).then(() => null)]);
      if (ch && typeof ch.setFiles === "function") {
        await ch.setFiles(asset.path);
        return { method: "chooser" };
      }
    }
    const fresh = getContextPages(page).filter((p) => p !== page && !beforePages.includes(p));
    if (fresh.length) {
      const pop = fresh[fresh.length - 1];
      return await handlePhotoUploaderPopup(pop, asset);
    }
    const s = await scanPage(page);
    const fi = (s.fileInputs || [])[0];
    if (fi) {
      const loc = refLocator(fi);
      if (typeof loc.setInputFiles === "function") {
        await loc.setInputFiles(asset.path);
        return { method: "direct" };
      }
    }
    await sleep(T(200));
  }
  return { method: "" };
}

// ------------------------------------------------------------------ 타이틀 흐름

// 페이지 DOM 전체(HTML · img 속성 · CSS background-image)에서 우리 자산 파일명을 찾는다.
// 실측 2차: 적용된 타이틀의 img.src 가 "https://cafeptthumb-phinf.pstatic.netundefined/" 로 깨져 보여도
// 실제 업로드 URL 이 다른 요소/스크립트 데이터에 남아 있을 수 있다 → '우리 시안' 확인 근거로만 쓴다.
async function probePageForAssetName(page, assetFile) {
  const out = { ok: false, html: false, img: [], bg: [] };
  const base = String(assetFile || "").replace(/\.[a-z0-9]+$/i, "").toLowerCase();
  try {
    const r = await page.evaluate((args) => {
      const low = String((args && args.file) || "").toLowerCase();
      const base = String((args && args.base) || "").toLowerCase();
      const hit = (s) => {
        const v = String(s || "").toLowerCase();
        if (!v) return false;
        return v.includes(low) || v.includes(encodeURIComponent(low)) || (base.length >= 6 && v.includes(base));
      };
      const res = { html: false, img: [], bg: [] };
      try {
        const h = document.documentElement ? document.documentElement.innerHTML || "" : "";
        res.html = hit(h);
      } catch (e) {}
      try {
        document.querySelectorAll("img, source, video").forEach((el) => {
          for (const a of ["src", "srcset", "data-src"]) {
            let v = "";
            try {
              v = el.getAttribute(a) || "";
            } catch (e) {}
            if (hit(v)) res.img.push(String(v).slice(0, 300));
          }
          try {
            if (hit(el.currentSrc)) res.img.push(String(el.currentSrc).slice(0, 300));
          } catch (e) {}
        });
      } catch (e) {}
      try {
        const els = document.querySelectorAll("*");
        const n = Math.min(els.length, 5000);
        for (let i = 0; i < n; i++) {
          let bg = "";
          try {
            bg = window.getComputedStyle(els[i]).backgroundImage || "";
          } catch (e) {}
          if (bg && bg.indexOf("url(") !== -1 && hit(bg)) res.bg.push(String(bg).slice(0, 300));
        }
      } catch (e) {}
      res.img = Array.from(new Set(res.img)).slice(0, 5);
      res.bg = Array.from(new Set(res.bg)).slice(0, 5);
      return res;
    }, { file: assetFile || "", base });
    if (r && typeof r === "object") {
      out.html = !!r.html;
      out.img = Array.isArray(r.img) ? r.img : [];
      out.bg = Array.isArray(r.bg) ? r.bg : [];
      out.ok = out.html || out.img.length > 0 || out.bg.length > 0;
    }
  } catch (e) {}
  return out;
}

// 기존 타이틀의 URL 이 깨져(불투명) 파일명 비교가 안 될 때, '우리 시안'임을 다른 근거로 확인한다:
//  1) 타이틀 화면 DOM/HTML/배경이미지에 우리 파일명
//  2) 카페 메인(공개 화면)의 타이틀 이미지 URL/HTML 에 우리 파일명
//  3) state 에 이 자산(sha)으로 '바로적용' 시도 기록 + 타이틀 화면의 '등록된 사진 있음' 신호
// 어느 것도 확인되지 않으면 ok=false → 기존처럼 차단(교체하지 않음).
async function verifyTitleIsOursByEvidence(page, cafe, clubId, asset, rec, titleSnap, existingSrc) {
  const ev = { ok: false, reason: "unknown-existing", steps: {} };
  const probe1 = await probePageForAssetName(page, asset.file);
  ev.steps.titlePage = probe1;
  if (probe1.ok) {
    ev.ok = true;
    ev.reason = "ours-by-page-dom";
    return ev;
  }
  const imgHit = findTitleImage(titleSnap);
  if (imgHit && srcMatchesAsset(imgHit.src, asset.file)) {
    ev.ok = true;
    ev.reason = "ours-by-image";
    return ev;
  }
  try {
    await page.goto(CAFE_MAIN_URL(cafe.slug), { waitUntil: "domcontentloaded", timeout: T(45000) });
    const s2 = await waitForScan(page, (s) => String(s.text || "").trim().length > 0 || (s.images || []).length > 0, T(15000));
    const snap2 = s2 || (await scanPage(page));
    const hit = (snap2.images || []).find((i) => srcMatchesAsset(i.src, asset.file));
    ev.steps.cafeMain = { imgHit: hit ? String(hit.src).slice(0, 300) : null, images: (snap2.images || []).length };
    if (hit) {
      ev.ok = true;
      ev.reason = "ours-by-cafe-main";
      return ev;
    }
    const probe2 = await probePageForAssetName(page, asset.file);
    ev.steps.cafeMainProbe = probe2;
    if (probe2.ok) {
      ev.ok = true;
      ev.reason = "ours-by-cafe-main-dom";
      return ev;
    }
  } catch (e) {
    ev.steps.cafeMainError = shortErr(e);
  }
  if (isOpaqueTitleSrc(existingSrc) && titleRecordShowsApplyAttempt(rec, asset.sha256) && titlePageShowsRegisteredPhoto(titleSnap)) {
    ev.ok = true;
    ev.reason = "ours-attempted";
    ev.steps.record = { status: rec.status || null, stage: rec.stage || null, failedAt: rec.failedAt || null, blockedAt: rec.blockedAt || null };
    return ev;
  }
  // 확인 실패 → 차단 진단을 타이틀 화면에서 남기도록 원래 화면으로 되돌린다.
  try {
    await page.goto(TITLE_URL(clubId), { waitUntil: "domcontentloaded", timeout: T(45000) });
    await waitForScan(page, (s) => classifyTitlePage(s).status === "title-ready", T(15000));
  } catch (e) {}
  return ev;
}

async function verifyTitleApplied(page, clubId, prevSrc, asset) {
  try {
    await page.goto(TITLE_URL(clubId), { waitUntil: "domcontentloaded", timeout: T(45000) });
    const isOurs = (img) => !!img && (srcMatchesAsset(img.src, asset.file) || (prevSrc ? !sameSrc(img.src, prevSrc) : isStrongTitleImage(img)));
    const snap = await waitForScan(
      page,
      (s) => isLoginUrl(s.url) || isLoginText(s.text) || (classifyTitlePage(s).status === "title-ready" && isOurs(findTitleImage(s))),
      T(20000)
    );
    if (!snap) return { ok: false, detail: "타이틀 관리 화면이 다시 로드되지 않았거나 새 타이틀 이미지가 보이지 않습니다." };
    if (isLoginUrl(snap.url) || isLoginText(snap.text)) return { ok: false, detail: "로그인으로 이동됨" };
    const img = findTitleImage(snap);
    if (!img) return { ok: false, detail: "재조회 화면에서 타이틀 이미지를 찾지 못했습니다." };
    if (!isOurs(img)) return { ok: false, detail: `재조회 타이틀 이미지가 이전과 같습니다(${img.src})` };
    return { ok: true, detail: `appliedSrc=${img.src}`, appliedSrc: img.src };
  } catch (e) {
    return { ok: false, detail: shortErr(e) };
  }
}

async function runTitleFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings, state) {
  let snap = await scanPage(page);
  let cls = classifyTitlePage(snap);
  if (cls.status !== "title-ready") {
    throw new StageError("title-page", "타이틀 관리 화면이 아닙니다: " + cls.status, EXIT.UI_FAILED);
  }
  const existing = findTitleImage(snap);
  const existingSrc = existing ? existing.src : null;
  const rec = getPartRecord(cs, "title");
  const policy = decideTitlePolicy({ existingSrc, record: rec, assetSha: asset.sha256, replaceTitle: !!opts.replaceTitle, assetFile: asset.file });
  diagExtra.stage = "title-policy";
  diagExtra.titlePolicy = policy;
  info(`타이틀 정책 판정: ${policy.action} (${policy.reason}) · 기존 타이틀=${existingSrc || "없음"} · 기존 기록=${rec ? rec.status + " " + String(rec.sha256 || "").slice(0, 12) : "없음"}`);

  if (policy.action === "block") {
    // 실측 2차: 기존 타이틀이 이미 적용돼 있는데 DOM URL 이 깨져(undefined) 파일명 비교가 안 되는 경우 —
    // 페이지 DOM·카페 메인·state 시도 기록으로 '우리 시안' 여부를 확인한다. 확인 안 되면 기존처럼 차단(교체 안 함).
    if (isOpaqueTitleSrc(existingSrc) || titlePageShowsRegisteredPhoto(snap)) {
      const ev = await verifyTitleIsOursByEvidence(page, cafe, clubId, asset, rec, snap, existingSrc);
      diagExtra.titleOursProbe = ev;
      if (ev.ok) {
        ok(`기존 타이틀이 이미 우리 시안(${asset.file})으로 확인되었습니다 (${ev.reason}) — 타이틀은 삭제/미사용 전환이 불가하므로 그대로 둡니다(건너뜀).`);
        return { exitCode: EXIT.OK, skipped: true, existing: true, existingSrc, appliedSrc: existingSrc, policy: { action: "skip", reason: ev.reason } };
      }
    }
    warn("⚠ 타이틀은 네이버 안내상 한 번 적용하면 삭제/미사용 전환이 불가합니다.");
    warn("⚠ 기존 타이틀이 이미 적용되어 있지만 우리가 올린 시안인지 확인할 수 없어 자동 교체하지 않습니다.");
    warn("⚠ 기존 시안이 이미 업로드된 경우에만 교체하도록 막았습니다 — 교체하려면 --replace-title 옵션을 붙여 다시 실행해 주세요.");
    return { exitCode: EXIT.TITLE_BLOCKED, blocked: true, existingSrc, policy };
  }
  if (policy.action === "skip") {
    info(`이미 우리 시안(${asset.file})이 적용되어 있습니다${policy.reason === "ours-by-name" ? "(파일명으로 확인)" : ""} — 건너뜁니다(타이틀은 삭제/미사용 전환 불가).`);
    return { exitCode: EXIT.OK, skipped: true, existing: true, existingSrc, appliedSrc: existingSrc, policy };
  }
  if (policy.action === "replace") {
    if (policy.reason === "forced") warn(`⚠ --replace-title: 기존 타이틀(${existingSrc})을 강제 교체합니다. 한 번 교체하면 되돌릴 수 없습니다.`);
    else info(`기존에 업로드한 시안(${existingSrc})을 새 시안(${asset.file})으로 교체합니다.`);
  } else {
    info(`기존 타이틀이 없어 새 시안(${asset.file})을 적용합니다. (적용 후에는 삭제/미사용 전환 불가)`);
  }

  if (opts.dryRun) {
    info("--dry-run: 타이틀 관리 화면과 업로드/적용 신호를 확인했습니다. 업로드/적용은 하지 않습니다.");
    return {
      exitCode: EXIT.OK,
      dryRun: true,
      status: "planned",
      plan: { part: "title", file: asset.file, policy: policy.action, policyReason: policy.reason, existingTitle: existingSrc, hasAddButton: !!findTitleAddButton(snap), hasApplyButton: !!findTitleApplyButton(snap), fileInputs: (snap.fileInputs || []).length },
    };
  }

  diagExtra.stage = "title-upload";
  const addBtn = findTitleAddButton(snap);
  const photoTrigger = addBtn ? null : findTitlePhotoTrigger(snap);
  diagExtra.titleUpload = { addButton: !!addBtn, photoTrigger: !!photoTrigger, fileInputs: (snap.fileInputs || []).length };
  const baselineImgs = new Set((snap.images || []).map((i) => String(i.src || "")).filter(Boolean));
  const uMark = dialogMark();
  let method = "";
  if (addBtn) method = await attachViaButtonOrInput(page, addBtn, asset.path);
  else if (photoTrigger) {
    const up = await pickPhotoUpload(page, photoTrigger, asset);
    method = up && up.method ? up.method : String(up || "");
    if (up && up.seen) diagExtra.titleUpload.popup = up.seen;
  } else method = await attachViaButtonOrInput(page, null, asset.path);
  diagExtra.titleUpload.method = method || null;
  if (!method) throw new StageError("file-input", "타이틀 사진 첨부를 열지 못했습니다(input[type=file]·트리거 없음).", EXIT.UI_FAILED);
  info(`타이틀 이미지 업로드: ${asset.file} (${method})`);

  // 업로드 반영(미리보기 이미지/파일명/알림)을 기다린다 — 실측 타이틀 화면은 업로드 전에도 '바로적용' 이 활성 상태로 보인다.
  // 버튼 활성 여부만으로 다음 단계를 진행하면 업로드 전에 클릭해 결과 신호를 못 받는다(실측 진단: stage=title-apply, 알림 없음).
  const evidence = (s) => {
    if (alertErrorText(s)) return "err";
    const nd = dialogsSince(uMark);
    if (nd.some((d) => isFailDialogText(d.message))) return "err";
    if (nd.some((d) => isSuccessDialogText(d.message))) return "ok";
    if (String(s.text || "").includes(asset.file)) return "ok";
    for (const i of s.images || []) {
      const src = String(i.src || "");
      if (!src || baselineImgs.has(src)) continue;
      if (/^(blob:|data:)/i.test(src)) return "ok";
      if (srcMatchesAsset(src, asset.file) || /타이틀|title/i.test(String(i.alt || "")) || /title|logo/i.test(src)) return "ok";
    }
    return "";
  };
  const evSnap = await waitForScan(page, (s) => !!evidence(s), T(30000));
  const ev = evSnap ? evidence(evSnap) : "";
  diagExtra.titleUploadEvidence = ev || "none";
  if (ev === "err") {
    const errMsg = alertErrorText(evSnap) || dialogsSince(uMark).map((d) => d.message).find(isFailDialogText) || "업로드 오류";
    throw new StageError("title-upload-fail", "타이틀 업로드 오류 알림: " + String(errMsg).slice(0, 300), EXIT.UI_FAILED);
  }
  if (!ev) warn("타이틀 업로드 미리보기 신호를 확인하지 못했습니다 — '바로적용' 을 계속 진행합니다.");

  // '바로적용' 이 활성화될 때까지 폴링 (disabled 를 즉시 실패로 보지 않는다)
  // 업로드 대화상자 안에 '올리기/추가하기' 같은 진행 버튼이 있으면 눌러 가며 기다린다.
  const applySnap = await waitWithProgressClicks(
    page,
    (s) => !!alertErrorText(s) || !!findTitleApplyButton(s),
    /^(올리기|업로드|추가하기|첨부하기|등록하기|다음|확인)$/,
    T(15000)
  );
  if (!applySnap) {
    throw new StageError("title-apply-disabled", "타이틀 업로드 후 '바로적용' 버튼이 활성화되지 않았습니다(업로드 확인 불가).", EXIT.UI_FAILED);
  }
  const upErr = alertErrorText(applySnap);
  if (upErr) throw new StageError("title-upload-fail", "타이틀 업로드 오류 알림: " + upErr, EXIT.UI_FAILED);
  const applyBtn = findTitleApplyButton(applySnap);
  const aMark = dialogMark();
  info(`'${applyBtn.text || applyBtn.ariaLabel}' 클릭`);
  // 되돌릴 수 없는 '바로적용' 직전에 시도 기록을 state 에 남긴다 — 결과 확인에 실패해 다음 실행이 다시 볼 때
  // "이 자산(sha)으로 적용을 시도했다"는 근거가 된다.
  if (state) {
    try {
      const prev = getPartRecord(cs, "title") || {};
      setPartRecord(cs, "title", Object.assign({}, prev, { status: "applying", stage: "title-apply", via: prev.via || null, file: asset.file, sha256: asset.sha256, applyingAt: nowIso() }));
      saveState(state);
    } catch (e) {}
  }
  await clickItem(applyBtn);
  await sleep(T(200));
  await confirmDialogIfNeeded(page);

  diagExtra.stage = "title-apply";
  // 결과 신호: DOM alertdialog(성공/오류) + 네이티브 alert()/confirm() 대화상자(실측 레거시 화면) + 본문 성공 문구
  const outcome = (s) => {
    if (alertErrorText(s)) return "err";
    if (alertSuccessText(s)) return "ok";
    const nd = dialogsSince(aMark);
    if (nd.some((d) => isFailDialogText(d.message))) return "err";
    if (nd.some((d) => isSuccessDialogText(d.message))) return "ok";
    if (/(타이틀[^.\n]{0,24}(적용|등록)되었습니다|성공적으로\s*적용)/.test(String(s.text || ""))) return "ok";
    return "";
  };
  const okSnap = await waitForScan(page, (s) => !!outcome(s), T(20000));
  const oc = okSnap ? outcome(okSnap) : "";
  if (oc === "err") {
    const apErr = alertErrorText(okSnap) || dialogsSince(aMark).map((d) => d.message).find(isFailDialogText) || "적용 오류";
    throw new StageError("title-apply-fail", "타이틀 적용 오류 알림: " + String(apErr).slice(0, 300), EXIT.UI_FAILED);
  }
  if (oc === "ok") {
    const signalText = alertSuccessText(okSnap) || dialogsSince(aMark).map((d) => d.message).find(isSuccessDialogText) || "적용 신호";
    ok("타이틀 적용 성공 신호: " + signalText);
    await sleep(T(300));
    await dismissAlert(page);
  } else {
    warn("타이틀 적용 결과 알림(DOM/네이티브)을 보지 못했습니다 — 재조회로 실제 적용 여부를 확인합니다.");
  }

  diagExtra.stage = "verify";
  const verified = await verifyTitleApplied(page, clubId, existingSrc, asset);
  if (!verified.ok) {
    if (!oc) throw new StageError("title-apply-result", "타이틀 적용 결과(성공/오류 알림)를 확인하지 못했고 재조회에서도 적용이 확인되지 않았습니다: " + verified.detail, EXIT.UI_FAILED);
    throw new StageError("verify", "적용 후 다시 열어 타이틀 적용을 확인하지 못했습니다: " + verified.detail, EXIT.UNVERIFIED);
  }
  ok(`타이틀 재조회 검증 OK (${verified.detail})`);
  return { exitCode: EXIT.OK, applied: true, appliedSrc: verified.appliedSrc, verified, policy };
}

// ------------------------------------------------------------------ 카페 대문 흐름

async function verifyGateSaved(page, clubId, prevSrc, asset) {
  try {
    await page.goto(GATE_EDITOR_URL(clubId), { waitUntil: "domcontentloaded", timeout: T(45000) });
    const snap = await waitForScan(
      page,
      (s) => isLoginUrl(s.url) || ["gate-editor", "gate-entry"].includes(classifyGatePage(s).status),
      T(20000)
    );
    if (!snap) return { ok: false, detail: "카페 대문 편집 화면이 다시 로드되지 않았습니다." };
    if (isLoginUrl(snap.url) || isLoginText(snap.text)) return { ok: false, detail: "로그인으로 이동됨" };
    let img = findGateImage(snap);
    if (!img && classifyGatePage(snap).status === "gate-entry") {
      // 목록에서 '대문 편집/수정' 진입 후 확인
      const entry = findGateEntryButton(snap);
      if (entry) {
        try {
          await clickItem(entry);
          const ed = await waitForScan(page, (s) => classifyGatePage(s).status === "gate-editor", T(12000));
          if (ed) img = findGateImage(ed);
        } catch (e) {}
      }
    }
    // 편집기(iframe) 콘텐츠가 늦게 로드될 수 있으니 잠시 더 기다린다.
    const isOurs = (i) => !!i && (srcMatchesAsset(i.src, asset.file) || (prevSrc ? !sameSrc(i.src, prevSrc) : true));
    if (!isOurs(img)) {
      const settled = await waitForScan(page, (s) => isOurs(findGateImage(s)), T(15000));
      if (settled) img = findGateImage(settled);
    }
    if (!img) return { ok: false, detail: "재조회 화면에서 대문 이미지를 찾지 못했습니다." };
    if (!isOurs(img)) return { ok: false, detail: `재조회 대문 이미지가 이전과 같습니다(${img.src})` };
    return { ok: true, detail: `appliedSrc=${img.src}`, appliedSrc: img.src };
  } catch (e) {
    return { ok: false, detail: shortErr(e) };
  }
}

async function ensureGateLayout(page, clubId, opts, warnings) {
  const url = LAYOUT_URL(clubId);
  info(`레이아웃(대문 사용) 단계: ${url}`);
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(45000) });
  } catch (e) {}
  let snap = await waitForScan(
    page,
    (s) => isLoginUrl(s.url) || isLoginText(s.text) || classifyLayoutPage(s).status === "layout",
    T(15000)
  );
  if (!snap) snap = await scanPage(page);
  if (isLoginUrl(snap.url) || isLoginText(snap.text)) throw loginStageError();
  let cls = classifyLayoutPage(snap);
  if (cls.status === "loading") {
    const settled = await waitForScan(page, (s) => isLoginUrl(s.url) || isLoginText(s.text) || classifyLayoutPage(s).status === "layout", T(8000));
    if (settled) {
      snap = settled;
      cls = classifyLayoutPage(snap);
    }
  }
  if (cls.status !== "layout") {
    const msg = "레이아웃 화면을 찾지 못해 대문 사용 설정을 건너뜁니다 — 꾸미기 > 레이아웃에서 '대문'을 직접 선택해 주세요.";
    warnings.push({ type: "layout-skipped", message: msg });
    warn("! " + msg);
    return { applied: false, skipped: "not-layout" };
  }
  if (opts.dryRun) {
    const ctl = findGateLayoutControl(snap);
    info(`--dry-run: 레이아웃 화면 확인 · 대문 선택 항목=${ctl ? (ctl.text || ctl.ariaLabel) + "(" + String(ctl.checked) + ")" : "없음"}`);
    return { applied: false, skipped: "dry-run", wouldSelect: !!ctl };
  }
  const ctl = findGateLayoutControl(snap);
  if (!ctl) {
    const msg = "레이아웃 화면에서 '대문' 선택 항목을 찾지 못했습니다 — 꾸미기 > 레이아웃에서 대문을 직접 선택해 주세요.";
    warnings.push({ type: "layout-skipped", message: msg });
    warn("! " + msg);
    return { applied: false, skipped: "no-control" };
  }
  if (String(ctl.checked) !== "true") {
    info(`레이아웃 '${ctl.text || ctl.ariaLabel}' 선택`);
    await clickItem(ctl);
    const on = await waitForScan(page, (s) => {
      const c = findGateLayoutControl(s);
      return !!c && String(c.checked) === "true";
    }, T(6000));
    if (!on) {
      const msg = "레이아웃에서 '대문' 선택이 확인되지 않았습니다 — 꾸미기 > 레이아웃에서 대문을 직접 선택해 주세요.";
      warnings.push({ type: "layout-not-selected", message: msg });
      warn("! " + msg);
      return { applied: false, skipped: "select-failed" };
    }
    snap = on;
  } else {
    info("레이아웃에서 '대문' 선택이 이미 켜져 있습니다.");
  }
  const applyBtn = findLayoutApplyButton(snap);
  if (!applyBtn) {
    const msg = "레이아웃 '바로적용' 버튼을 찾지 못했습니다 — 꾸미기 > 레이아웃에서 대문을 직접 적용해 주세요.";
    warnings.push({ type: "layout-skipped", message: msg });
    warn("! " + msg);
    return { applied: false, skipped: "no-apply" };
  }
  info(`레이아웃 '${applyBtn.text || applyBtn.ariaLabel}' 클릭`);
  await clickItem(applyBtn);
  const okSnap = await waitForScan(
    page,
    (s) => !!alertErrorText(s) || !!alertSuccessText(s) || /(적용되었습니다|저장되었습니다|반영되었습니다|성공적으로)/.test(String(s.text || "")),
    T(15000)
  );
  const errTxt = okSnap ? alertErrorText(okSnap) : "";
  if (!okSnap || errTxt) {
    const msg = `레이아웃 적용 결과를 확인하지 못했습니다${errTxt ? " (" + errTxt + ")" : ""} — 꾸미기 > 레이아웃에서 대문을 직접 확인해 주세요.`;
    warnings.push({ type: "layout-apply-unverified", message: msg });
    warn("! " + msg);
    return { applied: false, skipped: "apply-unverified" };
  }
  await dismissAlert(page);
  ok("레이아웃(대문 사용) 적용 OK");
  return { applied: true };
}

async function runGateFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings) {
  let snap = await scanPage(page);
  let cls = classifyGatePage(snap);
  if (cls.status === "gate-entry") {
    if (opts.dryRun) {
      info(`--dry-run: 카페 대문 목록 화면 확인 — '${cls.entryText}' 버튼이 보입니다. 업로드/저장은 하지 않습니다.`);
      return { exitCode: EXIT.OK, dryRun: true, status: "planned", plan: { part: "gate", file: asset.file, stage: "gate-entry", entryText: cls.entryText } };
    }
    const entry = findGateEntryButton(snap);
    info(`대문 편집 진입: '${entry.text || entry.ariaLabel}'`);
    await clickItem(entry);
    const ed = await waitForScan(page, (s) => classifyGatePage(s).status === "gate-editor", T(15000));
    if (!ed) throw new StageError("gate-editor", "대문 편집 화면이 열리지 않았습니다.", EXIT.UI_FAILED);
    snap = await scanPage(page);
    cls = classifyGatePage(snap);
  }
  if (cls.status !== "gate-editor") {
    throw new StageError("gate-page", "카페 대문 편집 화면이 아닙니다: " + cls.status, EXIT.UI_FAILED);
  }
  const existing = findGateImage(snap);
  const existingSrc = existing ? existing.src : null;
  const rec = getPartRecord(cs, "gate");
  const existingOurs = !!(existingSrc && ((rec && rec.status === "done" && rec.sha256 === asset.sha256 && rec.appliedSrc && sameSrc(existingSrc, rec.appliedSrc)) || srcMatchesAsset(existingSrc, asset.file)));
  if (existingOurs) {
    info(`이미 우리 대문 시안(${asset.file})이 적용되어 있습니다 — 대문 업로드는 건너뜁니다.`);
    const layout = opts.dryRun ? { applied: false, skipped: "dry-run" } : await ensureGateLayout(page, clubId, opts, warnings);
    return { exitCode: EXIT.OK, skipped: true, existing: true, existingSrc, appliedSrc: existingSrc, layoutApplied: layout.applied, layoutSkipped: layout.skipped || null };
  }
  if (existingSrc) info(`기존 대문 이미지(${existingSrc})를 새 시안(${asset.file})으로 교체합니다.`);
  else info(`카페 대문 이미지를 새로 등록합니다: ${asset.file}`);

  if (opts.dryRun) {
    info("--dry-run: 카페 대문 편집 화면과 업로드/저장 신호를 확인했습니다. 업로드/저장은 하지 않습니다.");
    return {
      exitCode: EXIT.OK,
      dryRun: true,
      status: "planned",
      plan: {
        part: "gate",
        file: asset.file,
        existingGate: existingSrc,
        hasPhotoButton: !!findGatePhotoButton(snap),
        hasSaveButton: !!findGateSaveButton(snap),
        fileInputs: (snap.fileInputs || []).length,
        editables: (snap.editables || []).length,
      },
    };
  }

  diagExtra.stage = "gate-upload";
  const photoBtn = findGatePhotoButton(snap);
  const gateTrigger = photoBtn || findTitlePhotoTrigger(snap);
  diagExtra.gateUpload = { photoButton: !!photoBtn, trigger: !!(photoBtn || findTitlePhotoTrigger(snap)), fileInputs: (snap.fileInputs || []).length, frameIndex: photoBtn ? photoBtn.frameIndex : null };
  const baselineImgs = new Set((snap.images || []).map((i) => String(i.src || "")).filter(Boolean));
  const gMark = dialogMark();
  let method = "";
  if (gateTrigger) {
    const up = await pickPhotoUpload(page, gateTrigger, asset);
    method = up && up.method ? up.method : String(up || "");
    if (up && up.seen) diagExtra.gateUpload.popup = up.seen;
  } else method = await attachViaButtonOrInput(page, null, asset.path);
  diagExtra.gateUpload.method = method || null;
  if (!method) throw new StageError("file-input", "대문 사진 첨부를 열지 못했습니다(사진 버튼·파일 선택창·업로더 창을 찾지 못함).", EXIT.UI_FAILED);
  info(`대문 이미지 업로드: ${asset.file} (${method})`);

  // 이미지가 편집 화면에 들어올 때까지 폴링 (새 이미지 src 등장 / 파일명 노출 / 오류 알림)
  // allowAny=true: 삽입 확인 레이어가 role=dialog 없이 뜰 수 있어 같은 이름의 보이는 버튼도 누른다.
  const insSnap = await waitWithProgressClicks(
    page,
    (s) => {
      if (alertErrorText(s)) return true;
      if (dialogsSince(gMark).some((d) => isFailDialogText(d.message))) return true;
      const imgs = s.images || [];
      for (const i of imgs) {
        const src = String(i.src || "");
        if (!src || baselineImgs.has(src)) continue;
        if (/\.svg(\?|$)/i.test(src)) continue;
        if (/(btn_|ico_|quote_layer|ico_smarteditor)/i.test(src)) continue;
        return true;
      }
      if (String(s.text || "").includes(asset.file)) return true;
      const ed = (s.editables || []).some((e) => String(e.text || "").includes(asset.file));
      return ed;
    },
    /^(확인|삽입|추가|추가하기|업로드|등록하기|적용|올리기)$/,
    T(30000),
    4,
    true
  );
  if (!insSnap) throw new StageError("gate-upload-wait", "대문 이미지가 편집 화면에 반영되지 않았습니다: " + asset.file, EXIT.UI_FAILED);
  const insErr = alertErrorText(insSnap) || dialogsSince(gMark).map((d) => d.message).find(isFailDialogText) || "";
  if (insErr) throw new StageError("gate-upload-fail", "대문 이미지 업로드 오류 알림: " + insErr, EXIT.UI_FAILED);

  diagExtra.stage = "gate-save";
  const saveBtn = findGateSaveButton(insSnap) || findGateSaveButton(await scanPage(page));
  if (!saveBtn) throw new StageError("gate-save-button", "카페 대문 저장/적용 버튼('저장'·'바로적용')을 찾지 못했습니다.", EXIT.UI_FAILED);
  const sMark = dialogMark();
  info(`'${saveBtn.text || saveBtn.ariaLabel}' 클릭`);
  await clickItem(saveBtn);
  await sleep(T(200));
  await confirmDialogIfNeeded(page);

  const gateOutcome = (s) => {
    if (alertErrorText(s)) return "err";
    if (alertSuccessText(s)) return "ok";
    const nd = dialogsSince(sMark);
    if (nd.some((d) => isFailDialogText(d.message))) return "err";
    if (nd.some((d) => isSuccessDialogText(d.message))) return "ok";
    if (/(대문이\s*저장|저장되었습니다|등록되었습니다|적용되었습니다|반영되었습니다|성공적으로)/.test(String(s.text || ""))) return "ok";
    return "";
  };
  const okSnap = await waitForScan(page, (s) => !!gateOutcome(s), T(20000));
  const goc = okSnap ? gateOutcome(okSnap) : "";
  if (goc === "err") {
    const saveErr = alertErrorText(okSnap) || dialogsSince(sMark).map((d) => d.message).find(isFailDialogText) || "저장 오류";
    throw new StageError("gate-save-fail", "대문 저장 오류 알림: " + String(saveErr).slice(0, 300), EXIT.UI_FAILED);
  }
  if (goc === "ok") {
    ok("대문 저장 성공 신호 확인: " + (alertSuccessText(okSnap) || dialogsSince(sMark).map((d) => d.message).find(isSuccessDialogText) || "본문 성공 문구"));
    await sleep(T(300));
    await dismissAlert(page);
  } else {
    warn("대문 저장 결과 알림을 보지 못했습니다 — 재조회로 실제 저장 여부를 확인합니다.");
  }

  diagExtra.stage = "verify";
  const verified = await verifyGateSaved(page, clubId, existingSrc, asset);
  if (!verified.ok) {
    if (!goc) throw new StageError("gate-save-result", "대문 저장 성공 신호를 확인하지 못했고 재조회에서도 저장이 확인되지 않았습니다: " + verified.detail, EXIT.UI_FAILED);
    throw new StageError("verify", "저장 후 다시 열어 대문 저장을 확인하지 못했습니다: " + verified.detail, EXIT.UNVERIFIED);
  }
  ok(`대문 재조회 검증 OK (${verified.detail})`);

  diagExtra.stage = "layout";
  const layout = await ensureGateLayout(page, clubId, opts, warnings);
  return { exitCode: EXIT.OK, applied: true, appliedSrc: verified.appliedSrc, verified, layoutApplied: layout.applied, layoutSkipped: layout.skipped || null };
}

// ------------------------------------------------------------------ 대표 아이콘 흐름

async function verifyIconSaved(page, clubId, prevSrc, asset, via) {
  try {
    const url = via === "legacy-base-info" ? LEGACY_BASE_INFO_URL(clubId) : STUDIO_BASE_INFO_URL(clubId);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(45000) });
    const snap = await waitForScan(
      page,
      (s) => isLoginUrl(s.url) || ["studio-base-info", "legacy-base-info"].includes(classifyIconPage(s).status),
      T(20000)
    );
    if (!snap) return { ok: false, detail: "기본 정보 화면이 다시 로드되지 않았습니다." };
    if (isLoginUrl(snap.url) || isLoginText(snap.text)) return { ok: false, detail: "로그인으로 이동됨" };
    const isOurs = (i) =>
      !!i &&
      (srcMatchesAsset(i.src, asset.file) || (!isDefaultIconSrc(i.src) && !(prevSrc && sameSrc(i.src, prevSrc))));
    let img = findIconImage(snap);
    if (!isOurs(img)) {
      const settled = await waitForScan(page, (s) => isOurs(findIconImage(s)), T(15000));
      if (settled) img = findIconImage(settled);
    }
    if (!img) return { ok: false, detail: "재조회 화면에서 카페 아이콘 이미지를 찾지 못했습니다." };
    if (isDefaultIconSrc(img.src)) return { ok: false, detail: `재조회 아이콘이 아직 기본 이미지입니다(${img.src})` };
    if (!isOurs(img)) return { ok: false, detail: `재조회 아이콘이 이전과 같습니다(${img.src})` };
    return { ok: true, detail: `appliedSrc=${img.src}`, appliedSrc: img.src };
  } catch (e) {
    return { ok: false, detail: shortErr(e) };
  }
}

// 카페 데이터(data/<slug>.json)의 한 줄 소개 — Studio 기본 정보의 '카페 소개'(필수 *) 가 비어 저장이 막힐 때만 사용.
// (배포 시 스크립트는 C:\naver-cafe-setup 에만 설치되므로 data 파일이 없을 수 있다 → CAFE_DEFS[...].intro 폴백)
function cafeIntroFromData(cafe) {
  const fb = String((cafe && cafe.intro) || "").trim();
  if (fb) return Array.from(fb).slice(0, 50).join("");
  try {
    const cands = [
      path.join(SCRIPT_DIR, "data", String(cafe.slug) + ".json"),
      path.join(HOME_DIR, "data", String(cafe.slug) + ".json"),
      path.join(SCRIPT_DIR, "..", "data", String(cafe.slug) + ".json"),
    ];
    for (const p of cands) {
      try {
        if (!fs.existsSync(p)) continue;
        const d = JSON.parse(fs.readFileSync(p, "utf8"));
        const s = String((d && (d.summary || d.description)) || "")
          .replace(/<[^>]+>/g, "")
          .replace(/\s+/g, " ")
          .trim();
        if (s) return Array.from(s).slice(0, 50).join("");
      } catch (e) {}
    }
  } catch (e) {}
  return "";
}

// Studio 기본 정보의 필수 소개 칸 판별 — 실측 2차: 페이지 라벨이 '카페 소개 *' 가 아니라 '카페 설명 *'이다
// (진단 본문: "카페 설명 * 카페 설명을 입력해 주세요. 입력하신 내용은 카페 메인, 검색결과등에 카페리스트에 반영됩니다.").
// 예전 코드는 '카페소개' 만 찾아서 실제 페이지에서 이 칸을 못 찾았다.
export function isCafeIntroFieldCtx(ctx, placeholder) {
  const c = compact(ctx || "");
  const p = compact(placeholder || "");
  if (c.includes("카페소개") || c.includes("카페설명")) return true;
  if (c.includes("카페") && (c.includes("소개") || c.includes("설명"))) return true;
  if (p.includes("50자")) return true;
  return false;
}

async function fillEmptyCafeIntro(page, cafe) {
  const val = cafeIntroFromData(cafe);
  if (!val) return false;
  const s = await scanPage(page);
  const tas = (s.inputs || []).filter((i) => i.tag === "textarea");
  const field = tas.find((i) => isCafeIntroFieldCtx(i.ctx, i.placeholder)) || (tas.length === 1 ? tas[0] : null);
  if (!field || String(field.value || "").trim()) return false;
  await fillItem(field, val);
  info(`카페 소개/설명(필수 칸)이 비어 있어 카페 데이터의 한 줄 소개로 채웠습니다: ${val}`);
  return true;
}

async function runStudioIconFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings) {
  const snap = await scanPage(page);
  const before = findIconImage(snap);
  const beforeSrc = before ? before.src : null;
  const rec = getPartRecord(cs, "icon");
  const oursBefore =
    !!beforeSrc &&
    ((rec && rec.status === "done" && rec.sha256 === asset.sha256 && rec.appliedSrc && sameSrc(beforeSrc, rec.appliedSrc)) || srcMatchesAsset(beforeSrc, asset.file));
  if (oursBefore) {
    info(`이미 우리 아이콘 시안(${asset.file})이 적용되어 있습니다 — 건너뜁니다.`);
    return { exitCode: EXIT.OK, skipped: true, existing: true, existingSrc: beforeSrc, appliedSrc: beforeSrc, via: "studio-base-info" };
  }
  if (opts.dryRun) {
    info("--dry-run: Cafe studio 기본 정보 화면과 카페 아이콘 편집 버튼을 확인했습니다. 업로드/저장은 하지 않습니다.");
    return {
      exitCode: EXIT.OK,
      dryRun: true,
      status: "planned",
      plan: { part: "icon", file: asset.file, currentIcon: beforeSrc, hasEditButton: !!findIconEditButton(snap), hasSaveButton: !!findIconSaveButton(snap), via: "studio-base-info" },
    };
  }

  diagExtra.stage = "icon-edit";
  const editBtn = findIconEditButton(snap);
  if (!editBtn) throw new StageError("icon-edit-button", "카페 아이콘 편집 버튼(aria-label '카페 아이콘 편집')을 찾지 못했습니다.", EXIT.UI_FAILED);
  const method = await attachViaButtonOrInput(page, editBtn, asset.path);
  info(`아이콘 이미지 업로드: ${asset.file} (${method})`);

  // 크롭 대화상자("대표사진 편집") + '완료' 버튼 활성화까지 폴링 (disabled 를 즉시 실패로 보지 않는다)
  const cropSnap = await waitForScan(
    page,
    (s) => {
      if (alertErrorText(s)) return true;
      return (s.clickables || []).some((c) => compact(c.text || "") === "완료" && !c.disabled) || (s.dialogs || []).some((d) => /대표\s*사진\s*편집|대표\s*이미지\s*편집/.test(String(d.text || "")));
    },
    T(20000)
  );
  if (!cropSnap) throw new StageError("icon-crop", "대표사진 편집(크롭) 대화상자가 열리지 않았습니다.", EXIT.UI_FAILED);
  const cropErr = alertErrorText(cropSnap);
  if (cropErr) throw new StageError("icon-upload-fail", "아이콘 업로드 오류 알림: " + cropErr, EXIT.UI_FAILED);

  const doneSnap = await waitForScan(
    page,
    (s) => !!alertErrorText(s) || (s.clickables || []).some((c) => compact(c.text || "") === "완료" && !c.disabled),
    T(25000)
  );
  if (!doneSnap) throw new StageError("icon-crop-done", "대표사진 편집 대화상자의 '완료' 버튼이 활성화되지 않았습니다.", EXIT.UI_FAILED);
  const doneErr = alertErrorText(doneSnap);
  if (doneErr) throw new StageError("icon-upload-fail", "아이콘 업로드 오류 알림: " + doneErr, EXIT.UI_FAILED);
  const doneBtn = (doneSnap.clickables || []).find((c) => compact(c.text || "") === "완료" && !c.disabled);
  info("'완료' 클릭 (크롭 확정 → 업로드)");
  await clickItem(doneBtn);

  diagExtra.stage = "icon-uploaded";
  const afterCrop = await waitForScan(
    page,
    (s) => {
      if (alertErrorText(s)) return true;
      const still = (s.clickables || []).some((c) => compact(c.text || "") === "완료");
      return !still;
    },
    T(30000)
  );
  if (!afterCrop) throw new StageError("icon-upload-wait", "아이콘 업로드가 끝나지 않았습니다(크롭 대화상자가 닫히지 않음).", EXIT.UI_FAILED);
  const upErr = alertErrorText(afterCrop);
  if (upErr) throw new StageError("icon-upload-fail", "아이콘 업로드 오류 알림: " + upErr, EXIT.UI_FAILED);
  await dismissAlert(page);

  diagExtra.stage = "icon-save";
  // 실측 2차: '카페 설명 *' 이 필수인데 비어 있으면 저장이 조용히 막혔고(성공/오류 알림 없음) 재조회에도 기본 아이콘 그대로였다.
  // → 저장 직전에 빈 필수 소개 칸을 카페 데이터 한 줄 소개로 미리 채운다(이미 값이 있으면 건드리지 않음).
  let introFilled = false;
  try {
    introFilled = await fillEmptyCafeIntro(page, cafe);
  } catch (e) {}
  diagExtra.iconIntroFilled = introFilled;
  const saveSnap = await waitForScan(page, (s) => !!findIconSaveButton(s), T(10000));
  const saveBtn = saveSnap ? findIconSaveButton(saveSnap) : null;
  if (!saveBtn) throw new StageError("icon-save-button", "기본 정보 '수정하기'(저장) 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
  const iMark0 = dialogMark();
  info(`'${saveBtn.text || saveBtn.ariaLabel}' 클릭`);
  await clickItem(saveBtn);

  const iconOutcome = (mark) => (s) => {
    if (alertErrorText(s)) return "err";
    if (alertSuccessText(s)) return "ok";
    const nd = dialogsSince(mark);
    if (nd.some((d) => isFailDialogText(d.message))) return "err";
    if (nd.some((d) => isSuccessDialogText(d.message))) return "ok";
    if ((s.inputs || []).some((i) => String(i.invalid || "") === "true")) return "err";
    if (/성공적으로\s*반영되었습니다|저장되었습니다|수정되었습니다|변경되었습니다/.test(String(s.text || ""))) return "ok";
    return "";
  };
  let iMark = iMark0;
  let okSnap = null;
  let ioc = "";
  {
    // 신호 대기 — 일반 확인 대화상자(확인/예)는 눌러 주고, '수정하기' 가 편집 모드 전환뿐이어서
    // 새 저장 버튼(저장하기/완료 등)이 나타나면 한 번 더 누른다.
    const deadline = Date.now() + T(20000);
    let clickedSecond = false;
    const clickedName = compact(saveBtn.text || saveBtn.ariaLabel || "");
    while (Date.now() < deadline) {
      const s = await scanPage(page);
      const oc = iconOutcome(iMark)(s);
      if (oc) {
        okSnap = s;
        ioc = oc;
        break;
      }
      const conf = (s.clickables || []).find((c) => !c.disabled && c.inDialog && /^(확인|예|계속)$/.test(compact(c.text || "")));
      if (conf) {
        try {
          await clickItem(conf);
        } catch (e) {}
        await sleep(T(250));
        continue;
      }
      if (!clickedSecond) {
        const b2 = (s.clickables || []).find((c) => !c.disabled && /^(저장하기|저장|완료|등록하기|적용하기)$/.test(compact(c.text || "")) && compact(c.text || "") !== clickedName);
        if (b2) {
          clickedSecond = true;
          info(`추가 저장 버튼 '${b2.text || b2.ariaLabel}' 클릭`);
          try {
            await clickItem(b2);
          } catch (e) {}
        }
      }
      await sleep(T(250));
    }
  }
  if (ioc === "err") {
    let saveErr = alertErrorText(okSnap) || dialogsSince(iMark).map((d) => d.message).find(isFailDialogText) || "";
    // 실측: '카페 소개/설명 *' 칸이 비어 있다 — 필수 입력 안내가 나오면 카페 데이터 한 줄 소개로 채우고 한 번 더 저장한다.
    if (/소개|설명/.test(saveErr) && /입력|주세요|필수/.test(saveErr)) {
      try {
        await dismissAlert(page);
      } catch (e) {}
      const filled = await fillEmptyCafeIntro(page, cafe);
      const sb2 = findIconSaveButton(await scanPage(page));
      if (sb2) {
        iMark = dialogMark();
        info(`소개 입력 ${filled ? "완료" : "(이미 값 있음)"} — '${sb2.text || sb2.ariaLabel}' 재클릭`);
        await clickItem(sb2);
        okSnap = await waitForScan(page, (s) => !!iconOutcome(iMark)(s), T(20000));
        ioc = okSnap ? iconOutcome(iMark)(okSnap) : "";
        saveErr = ioc === "err" ? alertErrorText(okSnap) || dialogsSince(iMark).map((d) => d.message).find(isFailDialogText) || saveErr : "";
      }
    }
    if (ioc === "err") {
      throw new StageError("icon-save-fail", "아이콘 저장 오류 알림: " + String(saveErr || "저장 오류").slice(0, 300), EXIT.UI_FAILED);
    }
  }
  if (ioc === "ok") {
    ok("아이콘 저장 성공 신호 확인: " + (alertSuccessText(okSnap) || dialogsSince(iMark).map((d) => d.message).find(isSuccessDialogText) || "본문 성공 문구"));
    await sleep(T(300));
    await dismissAlert(page);
  } else {
    warn("아이콘 저장 결과 알림을 보지 못했습니다 — 재조회로 실제 저장 여부를 확인합니다.");
    // 다음 진단에 남기도록 저장 직후 화면 흔적을 기록한다(재조회로 넘어가면 사라지므로)
    try {
      const probeSnap = await scanPage(page);
      diagExtra.iconSaveProbe = {
        dialogs: (probeSnap.dialogs || []).slice(0, 5).map((d) => String(d.text || "").slice(0, 200)),
        screenTail: String(probeSnap.text || "").slice(-1200),
        introValue: ((probeSnap.inputs || []).find((i) => i.tag === "textarea") || {}).value || "",
        nativeDialogs: dialogsSince(iMark0).slice(-5).map((d) => String(d.message || "").slice(0, 200)),
      };
    } catch (e) {}
  }

  diagExtra.stage = "verify";
  const verified = await verifyIconSaved(page, clubId, beforeSrc, asset, "studio-base-info");
  if (!verified.ok) {
    if (!ioc) throw new StageError("icon-save-result", "아이콘 저장 성공 신호(성공적으로 반영되었습니다)를 확인하지 못했고 재조회에서도 저장이 확인되지 않았습니다: " + verified.detail, EXIT.UI_FAILED);
    throw new StageError("verify", "저장 후 다시 열어 아이콘 변경을 확인하지 못했습니다: " + verified.detail, EXIT.UNVERIFIED);
  }
  ok(`아이콘 재조회 검증 OK (${verified.detail})`);
  return { exitCode: EXIT.OK, applied: true, appliedSrc: verified.appliedSrc, verified, via: "studio-base-info" };
}

async function runLegacyIconFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings) {
  const snap = await scanPage(page);
  const before = findIconImage(snap);
  const beforeSrc = before ? before.src : null;
  const rec = getPartRecord(cs, "icon");
  if (rec && rec.status === "done" && rec.sha256 === asset.sha256 && beforeSrc && rec.appliedSrc && sameSrc(beforeSrc, rec.appliedSrc)) {
    info(`이미 우리 아이콘 시안(${asset.file})이 적용되어 있습니다 — 건너뜁니다.`);
    return { exitCode: EXIT.OK, skipped: true, existing: true, existingSrc: beforeSrc, via: "legacy-base-info" };
  }
  if (opts.dryRun) {
    info("--dry-run: 레거시 카페 기본 정보 화면과 파일 입력/저장 신호를 확인했습니다. 업로드/저장은 하지 않습니다.");
    return {
      exitCode: EXIT.OK,
      dryRun: true,
      status: "planned",
      plan: { part: "icon", file: asset.file, currentIcon: beforeSrc, fileInputs: (snap.fileInputs || []).length, hasSaveButton: !!findIconSaveButton(snap), via: "legacy-base-info" },
    };
  }
  diagExtra.stage = "icon-upload";
  const attachBtn =
    (snap.clickables || []).find((c) => !c.disabled && /(사진|이미지|아이콘|파일)(변경|등록|첨부|선택|업로드|찾아보기)/.test(compact((c.text || "") + (c.ariaLabel || "")))) || null;
  const method = await attachViaButtonOrInput(page, attachBtn, asset.path);
  info(`레거시 아이콘 업로드: ${asset.file} (${method})`);
  const prevSrcText = beforeSrc || "";
  const insSnap = await waitForScan(
    page,
    (s) => {
      if (alertErrorText(s)) return true;
      if (String(s.text || "").includes(asset.file)) return true;
      const img = (s.images || []).find((i) => String(i.src || "") && !/^(data:|blob:)/i.test(i.src) && !sameSrc(i.src, prevSrcText) && !/\.svg(\?|$)/i.test(i.src));
      return !!img;
    },
    T(30000)
  );
  if (!insSnap) throw new StageError("icon-upload-wait", "레거시 기본 정보 화면에 아이콘 이미지 미리보기가 나타나지 않았습니다.", EXIT.UI_FAILED);
  const insErr = alertErrorText(insSnap);
  if (insErr) throw new StageError("icon-upload-fail", "아이콘 업로드 오류 알림: " + insErr, EXIT.UI_FAILED);

  const saveBtn = findIconSaveButton(insSnap) || findIconSaveButton(await scanPage(page));
  if (!saveBtn) throw new StageError("icon-save-button", "레거시 기본 정보 화면의 저장 버튼을 찾지 못했습니다.", EXIT.UI_FAILED);
  info(`'${saveBtn.text || saveBtn.ariaLabel}' 클릭`);
  await clickItem(saveBtn);
  const okSnap = await waitForScan(
    page,
    (s) => !!alertErrorText(s) || !!alertSuccessText(s) || /(저장되었습니다|변경되었습니다|등록되었습니다|적용되었습니다|성공적으로|반영되었습니다)/.test(String(s.text || "")),
    T(20000)
  );
  if (!okSnap) throw new StageError("icon-save-result", "레거시 아이콘 저장 성공 신호를 확인하지 못했습니다.", EXIT.UI_FAILED);
  const saveErr = alertErrorText(okSnap);
  if (saveErr) throw new StageError("icon-save-fail", "레거시 아이콘 저장 오류 알림: " + saveErr, EXIT.UI_FAILED);
  await dismissAlert(page);

  diagExtra.stage = "verify";
  const verified = await verifyIconSaved(page, clubId, beforeSrc, asset, "legacy-base-info");
  if (!verified.ok) {
    throw new StageError("verify", "저장 후 다시 열어 아이콘 변경을 확인하지 못했습니다: " + verified.detail, EXIT.UNVERIFIED);
  }
  ok(`아이콘(레거시) 재조회 검증 OK (${verified.detail})`);
  return { exitCode: EXIT.OK, applied: true, appliedSrc: verified.appliedSrc, verified, via: "legacy-base-info" };
}

async function runIconFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings) {
  const snap = await scanPage(page);
  const cls = classifyIconPage(snap);
  if (cls.status === "studio-base-info") return runStudioIconFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings);
  if (cls.status === "legacy-base-info") return runLegacyIconFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings);
  throw new StageError("icon-page", "카페 아이콘(기본 정보) 화면이 아닙니다: " + cls.status, EXIT.UI_FAILED);
}

// ------------------------------------------------------------------ 실행 (파트 1개 → 카페 1개)

async function runPart(page, cafe, part, clubId, opts, asset, cs, diagExtra, warnings, state) {
  diagExtra.stage = "discover";
  const disc = await discoverDesignTarget(page, cafe, part, clubId, opts);
  diagExtra.tried = disc.tried;
  if (!disc.target) {
    const lines = disc.tried.map((t) => `${t.via}=${t.status}`).join(", ");
    throw new StageError("discover", `모든 후보 페이지에서 ${part} 작업 화면을 찾지 못했습니다. 시도: ${lines || "(없음)"}`, EXIT.UI_FAILED);
  }
  const target = disc.target;
  diagExtra.targetVia = target.via;
  diagExtra.targetUrl = target.url;
  diagExtra.targetStatus = disc.cls.status;
  info(`[${part}] 작업 화면 발견: via=${target.via} url=${safeUrl(page)} status=${disc.cls.status}`);

  let r;
  if (part === "title") r = await runTitleFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings, state);
  else if (part === "gate") r = await runGateFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings);
  else r = await runIconFlow(page, cafe, clubId, opts, asset, cs, diagExtra, warnings);
  r.via = target.via;
  r.targetUrl = target.url;
  return r;
}

function recordPartSuccess(cs, part, asset, r) {
  const prev = getPartRecord(cs, part) || {};
  const base = {
    via: r.via || prev.via || null,
    file: asset.file,
    sha256: asset.sha256,
    appliedSrc: r.appliedSrc || prev.appliedSrc || null,
    verified: r.skipped ? prev.verified || null : r.verified || null,
    verifiedAt: nowIso(),
  };
  if (part === "gate") {
    base.layoutApplied = r.layoutSkipped ? prev.layoutApplied === true && r.layoutSkipped === "dry-run" : r.layoutApplied === true || (r.dryRun ? prev.layoutApplied === true : false);
    if (r.layoutSkipped) base.layoutSkipped = r.layoutSkipped;
  }
  if (r.skipped) {
    setPartRecord(cs, part, Object.assign({}, prev, base, { status: "done", skipped: true }));
  } else {
    setPartRecord(cs, part, Object.assign({}, prev, base, { status: "done", appliedAt: nowIso() }));
  }
}

async function runCafe(cafe, opts, state, partKeys) {
  const cs = ensureCafeState(state, cafe);
  info(`===== ${cafe.label} 꾸미기(design) 세팅 시작 (parts=${partKeys.join(",")}) =====`);
  const assets = resolveDesignAssets(cafe.key, partKeys);
  for (const k of partKeys) {
    const a = assets[k];
    info(`꾸미기 자산: ${a.file} ${a.width}×${a.height} ${a.bytes}bytes sha256=${a.sha256.slice(0, 16)}…`);
  }

  const chromium = await loadChromium();
  const { context, channel } = await launchBrowser(chromium, cafe.profile);
  info(`브라우저 실행: channel=${channel} profile=${cafe.profile} headless=${process.env.CAFE_DESIGN_HEADLESS === "1"}`);
  const page = context.pages()[0] || (await context.newPage());
  RUN_CTX.context = context;
  RUN_CTX.dialogs = [];
  try {
    page.on("dialog", async (d) => {
      const msg = d.message();
      try {
        info(`[dialog] ${String(msg).slice(0, 200)}`);
        recordNativeDialog(msg);
        await d.accept();
      } catch (e) {}
    });
  } catch (e) {}

  const results = {};
  const codes = [];
  let clubId = null;
  try {
    if (!(await hasNaverLogin(context))) {
      throw new StageError(
        "login",
        "LOGIN_REQUIRED: 기존 프로필(" + cafe.profile + ")에 네이버 로그인 세션(NID_AUT/NID_SES)이 없습니다. 해당 프로필로 로그인된 Chrome 을 한 번 이용한 뒤 다시 실행해 주세요.",
        EXIT.LOGIN_REQUIRED
      );
    }
    info("네이버 로그인 세션 확인 (NID_AUT/NID_SES 있음)");

    clubId = await resolveClubId(page, cafe, state);
    info(`cafeId(clubId)=${clubId}`);

    for (const part of partKeys) {
      const asset = assets[part];
      const warnings = [];
      const diagExtra = {
        stage: "start",
        part,
        clubId,
        tried: [],
        warnings,
        assets: [{ key: part, file: asset.file, width: asset.width, height: asset.height, bytes: asset.bytes, sha256: asset.sha256 }],
      };
      try {
        const r = await runPart(page, cafe, part, clubId, opts, asset, cs, diagExtra, warnings, state);
        const exitCode = r.exitCode || EXIT.OK;
        if (!r.dryRun) {
          if (exitCode === EXIT.TITLE_BLOCKED) {
            setPartRecord(cs, part, Object.assign({}, getPartRecord(cs, part) || {}, {
              status: "blocked",
              reason: r.policy ? r.policy.reason : "existing-title",
              via: r.via || null,
              file: asset.file,
              sha256: asset.sha256,
              existingSrc: r.existingSrc || null,
              blockedAt: nowIso(),
            }));
            saveState(state);
            try {
              const bd = await dumpDesignDiagnostics(page, cafe, part, Object.assign({}, diagExtra, { error: "TITLE_BLOCKED: 기존 타이틀 교체 차단 (기존 시안 여부 확인 불가)", code: EXIT.TITLE_BLOCKED, warnings }));
              r.diagPath = bd.diagPath;
              r.shotPath = bd.shotPath;
            } catch (e2) {}
          } else if (exitCode === EXIT.OK) {
            recordPartSuccess(cs, part, asset, r);
            saveState(state);
          }
        }
        if (exitCode && exitCode !== EXIT.OK) codes.push(exitCode);
        results[part] = Object.assign({ ok: exitCode === EXIT.OK, exitCode, code: exitCode, warnings, diagExtra: { stage: diagExtra.stage, targetVia: diagExtra.targetVia || null, tried: diagExtra.tried } }, r);
        ok(`[${cafe.key}/${part}] exit=${exitCode} via=${r.via || "-"} ${r.dryRun ? "dry-run " : ""}${r.skipped ? "existing(skip) " : r.applied ? "applied " : ""}${r.blocked ? "blocked " : ""}warnings=${warnings.length}`);
      } catch (e) {
        const wrapped = e instanceof StageError ? e : new StageError(diagExtra.stage, shortErr(e), e && e.code ? e.code : EXIT.ERROR);
        let diag = null;
        try {
          diag = await dumpDesignDiagnostics(page, cafe, part, Object.assign({}, diagExtra, { error: shortErr(wrapped), code: wrapped.code || EXIT.ERROR, warnings }));
        } catch (e2) {}
        if (diag) {
          wrapped.diagPath = diag.diagPath;
          wrapped.shotPath = diag.shotPath;
        }
        try {
          const prev = getPartRecord(cs, part) || {};
          if (wrapped.code === EXIT.UNVERIFIED) {
            setPartRecord(cs, part, Object.assign({}, prev, { status: "unverified", stage: wrapped.stage, via: diagExtra.targetVia || null, file: asset.file, sha256: asset.sha256, detail: shortErr(wrapped), unverifiedAt: nowIso() }));
          } else {
            setPartRecord(cs, part, Object.assign({}, prev, { status: "failed", stage: wrapped.stage, lastError: shortErr(wrapped), failedAt: nowIso() }));
          }
          saveState(state);
        } catch (e3) {}
        codes.push(wrapped.code);
        err(`[${cafe.key}/${part}] 실패(${wrapped.code} @ ${wrapped.stage}): ${shortErr(wrapped)}`);
        if (wrapped.diagPath) console.log(`  → 진단 파일: ${wrapped.diagPath}`);
        if (wrapped.shotPath) console.log(`  → 스크린샷: ${wrapped.shotPath}`);
        results[part] = { ok: false, code: wrapped.code, stage: wrapped.stage, error: shortErr(wrapped), diagPath: wrapped.diagPath || null, shotPath: wrapped.shotPath || null, warnings, diagExtra: { stage: diagExtra.stage, targetVia: diagExtra.targetVia || null, tried: diagExtra.tried } };
      }
    }
  } catch (e) {
    const wrapped = e instanceof StageError ? e : new StageError("cafe", shortErr(e), e && e.code ? e.code : EXIT.ERROR);
    err(`[${cafe.key}] 실패(${wrapped.code}): ${shortErr(wrapped)}`);
    const hints = {
      [EXIT.LOGIN_REQUIRED]: "해당 프로필로 로그인된 Chrome 세션을 확인한 뒤 다시 실행해 주세요(스크립트는 재로그인하지 않습니다).",
      [EXIT.BROWSER]: "열려 있는 해당 계정의 Chrome 창을 모두 닫고 다시 실행해 주세요.",
      [EXIT.UI_FAILED]: "logs 폴더의 diag_design_*.json / err_design_*.png 를 확인해 주세요.",
      [EXIT.TITLE_BLOCKED]: "기존 타이틀을 교체하려면 --replace-title 옵션으로 다시 실행해 주세요(되돌릴 수 없음).",
      [EXIT.UNVERIFIED]: "저장은 됐지만 재확인에 실패했습니다. 카페 관리 화면을 직접 확인해 주세요.",
    };
    for (const part of partKeys) {
      if (results[part]) continue;
      let diag = null;
      try {
        diag = await dumpDesignDiagnostics(page, cafe, part, { stage: wrapped.stage, error: shortErr(wrapped), code: wrapped.code, clubId, tried: [] });
      } catch (e2) {}
      codes.push(wrapped.code);
      results[part] = { ok: false, code: wrapped.code, stage: wrapped.stage, error: shortErr(wrapped), diagPath: diag ? diag.diagPath : null, shotPath: diag ? diag.shotPath : null, warnings: [] };
    }
    if (hints[wrapped.code]) console.log("  → " + hints[wrapped.code]);
  } finally {
    try {
      await context.close();
    } catch (e) {}
  }
  return { cafe: cafe.key, slug: cafe.slug, clubId, parts: results, codes };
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

  // 1) 카페 정의 정본
  assert(CAFE_DEFS.myungli.clubId === "31837326" && CAFE_DEFS.savejeong.clubId === "31837305", "clubId 정본 (31837326 / 31837305)");
  assert(CAFE_DEFS.myungli.slug === "moneysidejobnote" && CAFE_DEFS.savejeong.slug === "savejeongins", "slug 정본");
  assert(CAFE_DEFS.myungli.profile === "C:\\myungli-profile" && CAFE_DEFS.savejeong.profile === "C:\\savejeong-profile", "프로필 경로 정본");
  assert(
    !!CAFE_DEFS.myungli.intro && Array.from(CAFE_DEFS.myungli.intro).length <= 50 && !!CAFE_DEFS.savejeong.intro && Array.from(CAFE_DEFS.savejeong.intro).length <= 50,
    "카페 소개 빈 칸 자동 채움 문구 50자 이내"
  );
  assert(PARTS.length === 3 && PARTS.includes("title") && PARTS.includes("gate") && PARTS.includes("icon"), "파트 3종 (title·gate·icon)");

  // 2) 꾸미기 자산 6장 (repo 안 assets/design/)
  const EXPECT = [
    ["myungli", "title", "myungli-title-1080x260.png", 1080, 260],
    ["myungli", "gate", "myungli-gate-860x380.png", 860, 380],
    ["myungli", "icon", "myungli-icon-300.png", 300, 300],
    ["savejeong", "title", "savejeong-title-1080x260.png", 1080, 260],
    ["savejeong", "gate", "savejeong-gate-860x380.png", 860, 380],
    ["savejeong", "icon", "savejeong-icon-300.png", 300, 300],
  ];
  for (const [ck, part, file, w, h] of EXPECT) {
    const def = DESIGN_FILES[ck][part];
    assert(def.file === file && def.width === w && def.height === h, `DEFINITIONS ${ck}/${part} = ${file} ${w}×${h}`);
    const p = resolveDesignPath(file);
    const png = p ? readPngInfo(p) : null;
    assert(!!png, `자산 존재: assets/design/${file}`);
    if (png) {
      assert(png.width === w && png.height === h, `${file} 크기 ${w}×${h} (got ${png.width}×${png.height})`);
      assert(png.bytes > 10000 && png.bytes < 10 * 1024 * 1024, `${file} 용량 10MB 이내 (${png.bytes} bytes)`);
      assert(/^[0-9a-f]{64}$/.test(png.sha256), `${file} sha256 계산`);
    }
  }
  const allAssets = resolveDesignAssets("myungli", ["title", "gate", "icon"]);
  assert(allAssets.title.sha256 !== allAssets.gate.sha256 && allAssets.gate.sha256 !== allAssets.icon.sha256, "myungli 자산 sha256 서로 다름");
  let assetThrew = null;
  try {
    resolveDesignAssets("myungli", ["nope"]);
  } catch (e) {
    assetThrew = e;
  }
  assert(!!assetThrew && assetThrew.code === EXIT.ASSET_MISSING, "없는 파트 자산 요청 → ASSET_MISSING(3)");

  // 3) 후보 경로
  const ct = designCandidates("title", "31837326", "moneysidejobnote");
  assert(ct[0].url === "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837326" && ct[0].via === "legacy-title", "타이틀 1순위 = ManageLogoUserImageView.nhn (실측 Studio 사이드바 링크)");
  assert(ct.some((c) => c.via === "studio-home-links") && ct.some((c) => c.via === "cafe-main-links"), "타이틀 후보: Studio 홈 링크 탐색·카페 메인 링크 탐색 포함");
  const cg = designCandidates("gate", "31837326", "moneysidejobnote");
  assert(cg[0].url === "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837326" && cg[0].via === "legacy-gate-editor", "대문 1순위 = ManageGateEditor.nhn (실측 '카페 대문 꾸미기' 링크)");
  assert(cg.some((c) => c.url === "https://cafe.naver.com/ManageHome.nhn?clubid=31837326"), "대문 후보: ManageHome.nhn 포함");
  const ci = designCandidates("icon", "31837326", "moneysidejobnote");
  assert(ci[0].url === "https://studio.cafe.naver.com/@31837326/operation/base-info" && ci[0].via === "studio-base-info", "아이콘 1순위 = Studio 기본 정보(/operation/base-info)");
  assert(ci[1].url === "https://cafe.naver.com/ManageBaseInformation.nhn?clubid=31837326" && ci[1].via === "legacy-base-info", "아이콘 2순위 = 레거시 ManageBaseInformation.nhn (실측 '카페 프로필 변경하기')");
  assert(ci.some((c) => c.url === "https://studio.cafe.naver.com/@31837326/creator/home-design"), "아이콘 후보: creator/home-design 포함");
  assert(ci.some((c) => c.via === "studio-home-links") && ci.some((c) => c.via === "cafe-main-links"), "아이콘 후보: Studio 홈·카페 메인 링크 탐색 포함");
  for (const list of [ct, cg, ci]) {
    const urls = list.map((c) => c.url);
    assert(new Set(urls).size === urls.length, "후보 URL 중복 없음");
  }
  const ci2 = designCandidates("icon", "31837305", "savejeongins");
  assert(ci2[0].url.includes("/@31837305/") && ci2[1].url.includes("clubid=31837305"), "savejeong 후보 경로에 31837305 반영");
  assert(candidateDwellMs("studio-base-info") >= 15000 && candidateDwellMs("legacy-title") <= 5000, "Studio 기본 정보 후보 대기 > 레거시 후보 대기");

  // 4) 분류기
  const mkSnap = (o) =>
    Object.assign({ url: "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837326", title: "", text: "", clickables: [], inputs: [], fileInputs: [], dialogs: [], rows: [], images: [], editables: [], selects: [], frames: [] }, o);

  // 로그인
  assert(classifyTitlePage(mkSnap({ url: "https://nid.naver.com/nidlogin.login?mode=form" })).status === "login", "분류: 로그인 URL");
  assert(classifyGatePage(mkSnap({ text: "네이버 로그인 아이디 비밀번호 로그인 상태 유지" })).status === "login", "분류: 로그인 화면 텍스트");
  assert(classifyIconPage(mkSnap({ url: "https://nid.naver.com/nidlogin.login?mode=form&url=x" })).status === "login", "분류: 아이콘 후보 로그인 URL");

  // 타이틀
  assert(
    classifyTitlePage(mkSnap({ text: "카페 타이틀 타이틀 이미지 최적 사이즈는 가로 1080px, 세로 50~340px입니다. 등록된 타이틀 이미지가 없습니다.", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "사진 첨부하기", ariaLabel: "", disabled: false, inDialog: false }] })).status === "title-ready",
    "분류: 타이틀 화면(사진 첨부하기)"
  );
  assert(
    classifyTitlePage(mkSnap({ text: "카페 타이틀", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "사진 첨부하기", ariaLabel: "", disabled: true, inDialog: false }] })).status === "loading",
    "분류: 타이틀 로딩(사진 첨부하기 disabled → loading, 즉시 실패 아님)"
  );
  const titleExistingSnap = mkSnap({
    text: "카페 타이틀 등록된 타이틀이 있습니다.",
    images: [{ src: "https://phinf.pstatic.net/cafe_title_31837326/myungli-title-1080x260.png", alt: "카페 타이틀", w: 1080, h: 260 }],
    clickables: [{ ref: "cms-1", tag: "button", role: "", text: "사진 변경", ariaLabel: "", disabled: false, inDialog: false }],
  });
  const cEx = classifyTitlePage(titleExistingSnap);
  assert(cEx.status === "title-ready" && cEx.hasExisting === true && cEx.existingSrc.includes("cafe_title_31837326"), "분류: 기존 타이틀 이미지 감지");
  assert(classifyTitlePage(mkSnap({ text: "카페 타이틀 등록된 타이틀 이미지가 없습니다. 최적 사이즈 1080x260" })).status === "none", "분류: 타이틀 버튼·파일입력·이미지 없음 → none");
  assert(
    classifyTitlePage(mkSnap({ text: "네이버 카페 스튜디오 카페 관리 꾸미기 타이틀 카페 대문", clickables: [{ ref: "cms-1", tag: "a", role: "", text: "타이틀", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837326" }] })).status === "links",
    "분류: 사이드바 링크만 있는 Studio 홈 → links(결정 아님)"
  );
  assert(classifyTitlePage(mkSnap({ text: "네이버 카페 스튜디오 카페 관리 꾸미기 타이틀 카페 대문", images: [{ src: "https://cafe-studio.pstatic.net/static/v26.1221.0/logo.png", alt: "Cafe", w: 16, h: 16 }], clickables: [{ ref: "cms-1", tag: "a", role: "", text: "타이틀", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837326" }] })).status === "links", "분류: Studio 로고(16px)는 타이틀 이미지로 오인하지 않음");
  const tAdd = findTitleAddButton(mkSnap({ clickables: [{ ref: "cms-1", tag: "button", role: "", text: "사진 변경", ariaLabel: "", disabled: false }, { ref: "cms-2", tag: "button", role: "", text: "사진 첨부하기", ariaLabel: "", disabled: true }] }));
  assert(tAdd && tAdd.ref === "cms-1", "타이틀 추가 버튼: disabled 아닌 '사진 변경' 우선");
  const tApply = findTitleApplyButton(mkSnap({ clickables: [{ ref: "cms-1", tag: "button", role: "", text: "바로적용", ariaLabel: "", disabled: true }, { ref: "cms-2", tag: "button", role: "", text: "바로적용", ariaLabel: "", disabled: false }] }));
  assert(tApply && tApply.ref === "cms-2", "타이틀 적용 버튼: 활성화된 '바로적용' 만");
  assert(findTitleImage(mkSnap({ images: [{ src: "data:image/png;base64,xx", alt: "타이틀 미리보기", w: 1080, h: 260 }, { src: "blob:xx", alt: "타이틀 미리보기", w: 1080, h: 260 }] })) === null, "타이틀 이미지 탐색: data/blob 미리보기 제외");

  // 타이틀 정책
  const assetSha = "a".repeat(64);
  assert(decideTitlePolicy({ existingSrc: null, record: null, assetSha, replaceTitle: false }).action === "apply", "타이틀 정책: 기존 없음 → apply");
  assert(
    decideTitlePolicy({ existingSrc: "https://phinf.pstatic.net/cafe_title_31837326/x.png", record: null, assetSha, replaceTitle: false }).action === "block",
    "타이틀 정책: 기존 있는데 기록 없음 → block(교체 차단)"
  );
  assert(
    decideTitlePolicy({ existingSrc: "https://phinf.pstatic.net/cafe_title_31837326/x.png?v=1", record: { status: "done", appliedSrc: "https://phinf.pstatic.net/cafe_title_31837326/x.png", sha256: assetSha }, assetSha, replaceTitle: false }).action === "skip",
    "타이틀 정책: 우리 시안 그대로(쿼리 차이 무시) → skip"
  );
  assert(
    decideTitlePolicy({ existingSrc: "https://phinf.pstatic.net/cafe_title_31837326/x.png", record: { status: "done", appliedSrc: "https://phinf.pstatic.net/cafe_title_31837326/x.png", sha256: "b".repeat(64) }, assetSha, replaceTitle: false }).action === "replace",
    "타이틀 정책: 우리 이전 시안(이미 업로드) → replace"
  );
  assert(
    decideTitlePolicy({ existingSrc: "https://phinf.pstatic.net/cafe_title_31837326/other.png", record: null, assetSha, replaceTitle: true }).action === "replace",
    "타이틀 정책: --replace-title → 강제 replace"
  );
  assert(srcKey("https://phinf.pstatic.net/a/b%20c.png?type=f1080_260#x") === srcKey("https://phinf.pstatic.net/a/b c.png"), "srcKey: 쿼리·해시·인코딩 정규화");
  assert(sameSrc("https://phinf.pstatic.net/a/b.png?x=1", "https://phinf.pstatic.net/a/b.png") === true, "sameSrc: 쿼리 차이 무시");

  // 대문
  assert(
    classifyGatePage(mkSnap({ url: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837326", text: "카페 대문 스마트에디터 대문 편집", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "사진", ariaLabel: "", disabled: false }, { ref: "cms-2", tag: "button", role: "", text: "저장", ariaLabel: "", disabled: false }], fileInputs: [{ ref: "cms-9", ariaLabel: "이미지 파일", accept: "image/*" }], editables: [{ ref: "cms-8", tag: "div", text: "" }] })).status === "gate-editor",
    "분류: 대문 편집 화면"
  );
  assert(
    classifyGatePage(mkSnap({ url: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837326", text: "카페 대문 새 대문을 만들어 보세요.", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "대문 만들기", ariaLabel: "", disabled: false }] })).status === "gate-entry",
    "분류: 대문 목록('대문 만들기' 버튼) → gate-entry"
  );
  assert(
    classifyGatePage(mkSnap({ url: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837326", text: "카페 대문", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "대문 만들기", ariaLabel: "", disabled: true }] })).status === "loading",
    "분류: 대문 로딩(대문 만들기 disabled → loading)"
  );
  assert(
    classifyGatePage(mkSnap({ url: "https://cafe.naver.com/moneysidejobnote", text: "카페 홈 카페 대문 꾸미기 카페관리", clickables: [{ ref: "cms-1", tag: "a", role: "", text: "카페 대문 꾸미기", ariaLabel: "", href: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837326" }, { ref: "cms-2", tag: "a", role: "", text: "대문꾸미기", ariaLabel: "", href: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837326" }] })).status === "links",
    "분류: 카페 메인의 대문 링크(a[href])는 gate-entry 가 아니라 links"
  );
  const gImg = findGateImage(mkSnap({ images: [{ src: "https://postfiles.pstatic.net/cafe_gate_31837326/myungli-gate-860x380.png", alt: "대문 이미지", w: 860, h: 380 }] }));
  assert(gImg && gImg.src.includes("cafe_gate"), "대문 이미지 탐색");
  assert(classifyLayoutPage(mkSnap({ url: "https://cafe.naver.com/ManageLayout.nhn?clubid=31837326", text: "꾸미기 레이아웃 대문 선택 2단 레이아웃", clickables: [{ ref: "cms-1", tag: "button", role: "radio", text: "대문 사용", ariaLabel: "", checked: "false", disabled: false }, { ref: "cms-2", tag: "button", role: "", text: "바로적용", ariaLabel: "", disabled: false }] })).status === "layout", "분류: 레이아웃 화면");
  const lctl = findGateLayoutControl(mkSnap({ clickables: [{ ref: "cms-1", tag: "button", role: "radio", text: "대문 사용", ariaLabel: "", checked: "false" }] }));
  assert(lctl && lctl.ref === "cms-1", "레이아웃 '대문 사용' 컨트롤 탐색");
  assert(classifyLayoutPage(mkSnap({ url: "https://cafe.naver.com/ManageLayout.nhn?clubid=31837326", text: "꾸미기 레이아웃", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "바로적용", ariaLabel: "", disabled: true }] })).status === "loading", "분류: 레이아웃 로딩(바로적용 disabled → loading)");

  // 아이콘
  const studioIconSnap = mkSnap({
    url: "https://studio.cafe.naver.com/@31837326/operation/base-info",
    text: "기본 정보 카페 주소 카페 이름 카페 아이콘 저장하기",
    images: [{ src: "https://phinf.pstatic.net/cafeMobileIcon/old.png", alt: "카페 프로필 이미지", w: 150, h: 150 }],
    clickables: [{ ref: "cms-1", tag: "button", role: "", text: "", ariaLabel: "카페 아이콘 편집", disabled: false, inDialog: false }, { ref: "cms-2", tag: "button", role: "", text: "저장하기", ariaLabel: "", disabled: false }],
  });
  const cIcon = classifyIconPage(studioIconSnap);
  assert(cIcon.status === "studio-base-info" && cIcon.currentSrc.includes("cafeMobileIcon"), "분류: Studio 기본 정보(카페 아이콘 편집)");
  assert(
    classifyIconPage(mkSnap({ url: "https://studio.cafe.naver.com/@31837326/operation/base-info", text: "기본 정보", clickables: [{ ref: "cms-1", tag: "button", role: "", text: "", ariaLabel: "카페 아이콘 편집", disabled: true }] })).status === "loading",
    "분류: Studio 기본 정보 로딩(아이콘 편집 disabled → loading)"
  );
  const legacyIconSnap = mkSnap({
    url: "https://cafe.naver.com/ManageBaseInformation.nhn?clubid=31837326",
    text: "카페 기본 정보 카페 프로필 사진 카페 아이콘 저장",
    images: [{ src: "https://cafeimgs.naver.net/cafe_icon/old.png", alt: "카페 아이콘", w: 150, h: 150 }],
    fileInputs: [{ ref: "cms-9", id: "iconFile", ariaLabel: "카페 아이콘 이미지", accept: "image/*" }],
    clickables: [{ ref: "cms-2", tag: "button", role: "", text: "저장", ariaLabel: "", disabled: false }],
  });
  assert(classifyIconPage(legacyIconSnap).status === "legacy-base-info", "분류: 레거시 카페 기본 정보(ManageBaseInformation.nhn)");
  assert(classifyIconPage(mkSnap({ url: "https://studio.cafe.naver.com/@31837326/operation/base-info", text: "기본 정보 카페 주소 카페 이름 저장하기", images: [{ src: "https://cafe-studio.pstatic.net/static/default-profile.svg", alt: "카페 프로필 이미지", w: 150, h: 150 }], clickables: [{ ref: "cms-2", tag: "button", role: "", text: "저장하기", ariaLabel: "", disabled: false }] })).status === "none", "분류: 아이콘 편집 버튼 없는 기본 정보 → none");
  assert(isDefaultIconSrc("https://cafe-studio.pstatic.net/static/default-profile.svg") === true && isDefaultIconSrc("https://phinf.pstatic.net/cafeMobileIcon/x.png") === false, "기본 아이콘 src 판별");
  const eBtn = findIconEditButton(mkSnap({ clickables: [{ ref: "cms-1", tag: "button", role: "", text: "", ariaLabel: "카페 아이콘 편집", disabled: false }] }));
  assert(eBtn && eBtn.ref === "cms-1", "아이콘 편집 버튼(aria-label '카페 아이콘 편집') 탐색");
  assert(findIconImage(studioIconSnap) && findIconImage(studioIconSnap).alt === "카페 프로필 이미지", "아이콘 이미지(alt '카페 프로필 이미지') 탐색");

  // ---- 실측 진단 3종 회귀 (2026-12-23 diag_design_savejeongins_title/gate/icon)
  const realTitleSnap = mkSnap({
    url: "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837305",
    text: "카페 타이틀 이미지 최적 사이즈는 가로 1080px, 세로 50~340px 입니다. 사진 첨부하기 바로적용 미리보기",
    clickables: [
      { ref: "cms-1", tag: "a", role: "", text: "바로적용", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837305#", id: "submitBtn" },
      { ref: "cms-2", tag: "a", role: "", text: "미리보기", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837305#", id: "" },
    ],
    fileInputs: [{ ref: "cms-9", id: "uploadLogo", name: "", ariaLabel: "", accept: "", disabled: false, inDialog: false }],
    photoTriggers: [{ ref: "cms-10", tag: "label", text: "사진 첨부하기", ariaLabel: "" }],
  });
  const rtCls = classifyTitlePage(realTitleSnap);
  assert(rtCls.status === "title-ready" && rtCls.hasExisting === false, "실측 타이틀: 버튼 없이 input#uploadLogo·바로적용 만으로 title-ready");
  assert(findTitleAddButton(realTitleSnap) === null, "실측 타이틀: '사진 첨부하기' 는 clickables 에 없음(findTitleAddButton null)");
  const rtTrig = findTitlePhotoTrigger(realTitleSnap);
  assert(!!rtTrig && compact(rtTrig.text) === "사진첨부하기", "실측 타이틀: photoTriggers 의 '사진 첨부하기' label 탐색");
  const rtApply = findTitleApplyButton(realTitleSnap);
  assert(!!rtApply && rtApply.id === "submitBtn", "실측 타이틀: '바로적용' 은 a#submitBtn (업로드 전에도 활성)");

  const realGateSnap = mkSnap({
    url: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837305",
    text: "카페 대문 카페 대문 스마트에디터 바로적용 미리보기 파일첨부 사진 html",
    clickables: [
      { ref: "cms-1", tag: "a", role: "", text: "바로적용", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837305#", id: "" },
      { ref: "cms-2", tag: "a", role: "", text: "미리보기", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/ManageGateEditor.nhn?clubid=31837305#", id: "" },
      { ref: "cms-3", tag: "a", role: "", text: "사진", ariaLabel: "", disabled: false, inDialog: false, href: "https://cafe.naver.com/Gate.nhn?gate.clubid=31837305&m=viewEditorIframe#", id: "", frameIndex: 6 },
      { ref: "cms-4", tag: "input", role: "", text: "", ariaLabel: "html", disabled: false, inDialog: false, checked: "false", id: "elHtmlMode", type: "checkbox", frameIndex: 6 },
    ],
    fileInputs: [],
    editables: [],
  });
  const rgCls = classifyGatePage(realGateSnap);
  assert(rgCls.status === "gate-editor", "실측 대문: 프레임6 '사진' 링크만으로 gate-editor");
  const rgPhoto = findGatePhotoButton(realGateSnap);
  assert(!!rgPhoto && compact(rgPhoto.text) === "사진" && rgPhoto.frameIndex === 6, "실측 대문: 사진 버튼 = 프레임6 의 '사진' 링크");
  const rgSave = findGateSaveButton(realGateSnap);
  assert(!!rgSave && compact(rgSave.text) === "바로적용", "실측 대문: '저장' 대신 '바로적용' 이 저장/적용 버튼");

  const realIconSnap = mkSnap({
    url: "https://studio.cafe.naver.com/@31837305/operation/base-info",
    text: "기본 정보 카페 주소 카페 이름 카페 아이콘 카페 프로필 이미지 수정하기",
    images: [{ src: "https://cafethumb.pstatic.net/MjAyNjEyMjNfMjUg/MDAxNzk4MDIzMzg1NzEx.PNG/savejeong-icon-300.png?type=c1", alt: "카페 프로필 이미지", w: 360, h: 360 }],
    clickables: [
      { ref: "cms-1", tag: "button", role: "", text: "", ariaLabel: "카페 아이콘 편집", disabled: false, inDialog: false },
      { ref: "cms-2", tag: "button", role: "", text: "등록", ariaLabel: "", disabled: false, inDialog: false, ctx: "카페 검색어 등록 검색어를 입력해 주세요." },
      { ref: "cms-3", tag: "button", role: "", text: "추가", ariaLabel: "", disabled: false, inDialog: false, ctx: "지정 안내 추가" },
      { ref: "cms-4", tag: "button", role: "", text: "수정하기", ariaLabel: "", disabled: false, inDialog: false, ctx: "수정하기" },
    ],
    fileInputs: [{ ref: "cms-9", id: "", name: "", ariaLabel: "", accept: "image/*", disabled: false, inDialog: false }],
  });
  const riCls = classifyIconPage(realIconSnap);
  assert(riCls.status === "studio-base-info", "실측 아이콘: Studio 기본 정보 분류");
  const riSave = findIconSaveButton(realIconSnap);
  assert(!!riSave && compact(riSave.text) === "수정하기", "실측 아이콘: 저장 버튼은 '수정하기' (검색어 '등록' 함정 아님)");
  assert(!!findIconEditButton(realIconSnap) && compact(findIconEditButton(realIconSnap).ariaLabel) === "카페아이콘편집", "실측 아이콘: 편집 버튼 aria '카페 아이콘 편집'");
  assert(srcMatchesAsset("https://cafethumb.pstatic.net/MjAyNjEyMjNfMjUg/MDAxNzk4MDIzMzg1NzEx.PNG/savejeong-icon-300.png?type=c1", "savejeong-icon-300.png") === true, "업로드 이미지 URL 파일명으로 우리 자산 확인");
  assert(srcMatchesAsset("https://phinf.pstatic.net/cafe_title_31837305/other-2024.png", "savejeong-title-1080x260.png") === false, "다른 파일명은 우리 자산 아님");
  assert(
    decideTitlePolicy({ existingSrc: "https://phinf.pstatic.net/cafe_title_31837305/savejeong-title-1080x260.png", record: null, assetSha, replaceTitle: false, assetFile: "savejeong-title-1080x260.png" }).action === "skip",
    "타이틀 정책: state 없어도 파일명이 우리 자산이면 skip (교체 차단 아님)"
  );
  assert(
    decideTitlePolicy({ existingSrc: "https://phinf.pstatic.net/cafe_title_31837305/savejeong-title-1080x260.png", record: { status: "done", sha256: "b".repeat(64), appliedSrc: "https://phinf.pstatic.net/cafe_title_31837305/old.png" }, assetSha, replaceTitle: false, assetFile: "savejeong-title-1080x260.png" }).action === "replace",
    "타이틀 정책: 파일명은 우리 것·sha 다름 → replace"
  );
  assert(isFailDialogText("사진을 첨부해 주세요.") === true && isSuccessDialogText("타이틀 이미지가 적용되었습니다.") === true && isSuccessDialogText("대문을 적용하시겠습니까?") === false, "네이티브 대화상자 성공/오류 판별");

  // ---- 2차 실측 회귀 (2026-12-23T11:25~11:27Z diag_round2)
  assert(isOpaqueTitleSrc("https://cafeptthumb-phinf.pstatic.netundefined/") === true, "2차 실측: 깨진 타이틀 img src(undefined) → opaque");
  assert(isOpaqueTitleSrc("https://phinf.pstatic.net/cafe_title_31837305/savejeong-title-1080x260.png?type=w1080") === false, "정상 타이틀 이미지 URL 은 opaque 아님");
  assert(isOpaqueTitleSrc("") === true && isOpaqueTitleSrc("https://cafeptthumb-phinf.pstatic.net/") === true, "빈 URL·경로만 있는 URL → opaque");
  const opaqueTitleSnap = mkSnap({
    text: "카페 타이틀 이미지 최적 사이즈는 가로 1080px, 세로 50~340px 입니다. 등록한 사진을 클릭하면 편집할 수 있습니다. 사진변경 바로적용 미리보기",
    images: [{ src: "https://cafeptthumb-phinf.pstatic.netundefined/", alt: "카페로고", w: 955, h: 16 }],
    clickables: [{ ref: "cms-1", tag: "a", text: "사진변경", ariaLabel: "", disabled: false, inDialog: false, id: "newLogoBtn" }],
  });
  assert(classifyTitlePage(opaqueTitleSnap).status === "title-ready", "2차 실측 타이틀 화면 분류(title-ready)");
  const oImg = findTitleImage(opaqueTitleSnap);
  assert(!!oImg && oImg.src === "https://cafeptthumb-phinf.pstatic.netundefined/" && isOpaqueTitleSrc(oImg.src) === true, "2차 실측: findTitleImage 가 깨진 카페로고 img 를 기존 타이틀로 잡음");
  assert(titlePageShowsRegisteredPhoto(opaqueTitleSnap) === true, "2차 실측: '등록한 사진' 문구/사진변경 링크 → 등록된 사진 있음");
  assert(titlePageShowsRegisteredPhoto(realTitleSnap) === false, "1차 실측(사진 첨부하기)은 등록된 사진 없음");
  assert(titleRecordShowsApplyAttempt({ status: "blocked", stage: "title-apply", sha256: assetSha }, assetSha) === true, "2차 실측: blocked 기록에 stage=title-apply 보존 + 같은 sha → 시도 기록 있음");
  assert(titleRecordShowsApplyAttempt({ status: "applying", sha256: assetSha }, assetSha) === true, "applying 기록 + 같은 sha → 시도 기록 있음");
  assert(titleRecordShowsApplyAttempt({ status: "blocked", sha256: assetSha }, assetSha) === false, "stage 없는 blocked 기록은 시도 근거 아님");
  assert(titleRecordShowsApplyAttempt({ status: "blocked", stage: "title-apply", sha256: "b".repeat(64) }, assetSha) === false, "다른 sha 는 시도 근거 아님");

  // 2차 실측: 사진 업로더 팝업 — 확인 버튼이 이미지 링크(<a><img alt="확인"></a>)라 text 가 비어 있고 ariaLabel 에만 이름
  const popupSnap = mkSnap({
    clickables: [
      { ref: "cms-p1", tag: "a", text: "", ariaLabel: "확인", disabled: false, inDialog: false, id: "btn_confirm" },
      { ref: "cms-p2", tag: "a", text: "취소", ariaLabel: "", disabled: false, inDialog: false, id: "btn_cancel" },
    ],
  });
  const pBtn = findUploaderProgressButton(popupSnap);
  assert(!!pBtn && pBtn.ref === "cms-p1" && compact(pBtn.ariaLabel) === "확인", "업로더 진행 버튼: 이미지 링크의 ariaLabel '확인' 탐색(취소 제외)");
  assert(findUploaderProgressButton(mkSnap({ clickables: [{ ref: "cms-p1", tag: "a", text: "취소", ariaLabel: "", disabled: false }] })) === null, "업로더 진행 버튼: 취소만 있으면 null");

  // 2차 실측: Studio 기본 정보 소개 칸 라벨은 '카페 설명 *'
  assert(isCafeIntroFieldCtx("카페 설명 * 카페 설명을 입력해 주세요. 입력하신 내용은 카페 메인, 검색결과등에 카페리스트에 반영됩니다.", "최대 50자까지 입력할 수 있습니다.") === true, "2차 실측: '카페 설명 *' textarea 필드 판별");
  assert(isCafeIntroFieldCtx("카페 소개 * 카페 소개를 입력해 주세요.", "") === true, "기존 '카페 소개 *' textarea 필드 판별");
  assert(isCafeIntroFieldCtx("PC 카페 이름 * 최근 카페 이름 또는 매니지 변경일 기준", "최대 30자까지 입력할 수 있습니다.") === false, "다른 입력 칸(카페 이름)은 소개 필드 아님");

  // 알림 판별
  const alertErr = mkSnap({ dialogs: [{ text: "타이틀 이미지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.", role: "alertdialog" }] });
  assert(!!alertErrorText(alertErr) && alertSuccessText(alertErr) === "", "알림: 실패 alertdialog → 오류");
  const alertOk = mkSnap({ dialogs: [{ text: "성공적으로 반영되었습니다.", role: "alertdialog" }] });
  assert(alertErrorText(alertOk) === "" && !!alertSuccessText(alertOk), "알림: 성공적으로 반영되었습니다 → 성공");
  const cropDlg = mkSnap({ dialogs: [{ text: "대표사진 편집 등록할 수 있는 사진의 크기는 150x150픽셀 이상, 최대용량은 20MB미만 입니다.", role: "dialog" }] });
  assert(alertErrorText(cropDlg) === "", "알림: 크롭 안내 dialog 는 오류로 보지 않음");
  assert(alertTexts(mkSnap({ dialogs: [{ text: "x", role: "dialog" }] })).length === 0, "alertTexts: role=dialog 제외");

  // 5) 로그인 판별
  assert(isLoginUrl("https://nid.naver.com/nidlogin.login?mode=form&url=x") === true, "로그인 URL 판별");
  assert(isLoginUrl("https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=31837326") === false, "레거시 관리 URL 은 로그인 아님");
  assert(isLoginText("네이버 로그인 아이디 비밀번호 로그인 상태 유지") === true, "로그인 텍스트 판별");
  assert(isLoginText("네이버 카페 스튜디오 기본 정보 로그아웃") === false, "일반 페이지 텍스트는 로그인 아님");

  // 6) 인자 파싱
  const po = parseArgs(["--cafe", "all", "--part", "title", "--dry-run", "--replace-title"]);
  assert(po.cafeTokens[0] === "all" && po.partTokens[0] === "title" && po.dryRun === true && po.replaceTitle === true, "인자 파싱");
  assert(JSON.stringify(resolveCafeKeys(["all"])) === JSON.stringify(["myungli", "savejeong"]), "--cafe all → 두 카페");
  assert(JSON.stringify(resolveCafeKeys(["moneysidejobnote"])) === JSON.stringify(["myungli"]), "카페 별칭(moneysidejobnote) → myungli");
  assert(JSON.stringify(resolveCafeKeys(["savejeongins", "myungli"])) === JSON.stringify(["savejeong", "myungli"]), "카페 순서 보존·중복 제거");
  assert(JSON.stringify(resolvePartKeys([])) === JSON.stringify(["title", "gate", "icon"]), "기본 파트 3종(title, gate, icon)");
  assert(JSON.stringify(resolvePartKeys(["all", "gate"])) === JSON.stringify(["title", "gate", "icon"]), "--part all → 3종");
  assert(JSON.stringify(resolvePartKeys(["icon", "icon"])) === JSON.stringify(["icon"]), "--part 중복 제거");
  let threw = false;
  try {
    parseArgs(["--bogus"]);
  } catch (e) {
    threw = true;
  }
  assert(threw, "알 수 없는 인자 → 오류");
  let threw2 = false;
  try {
    resolvePartKeys(["banner"]);
  } catch (e) {
    threw2 = true;
  }
  assert(threw2, "알 수 없는 파트 → 오류");

  // 7) PNG 헤더 리더
  assert(readPngInfo("__not_a_file__") === null, "없는 파일 → null");

  // 8) 상태 구조
  const st = emptyState();
  const cs = ensureCafeState(st, CAFE_DEFS.myungli);
  assert(st.cafes.moneysidejobnote && cs.cafeId === "31837326", "state 기본 구조·cafeId 기본값");
  assert(cs.designSetup && typeof cs.designSetup.parts === "object", "state.designSetup.parts 기본 구조");
  cs.menuSetup = { items: { notice: { status: "created" } } };
  cs.bannerSetup = { status: "done" };
  cs.designSetup.parts.title = { status: "done", sha256: assetSha, appliedSrc: "https://phinf.pstatic.net/cafe_title_31837326/x.png" };
  ensureCafeState(st, CAFE_DEFS.myungli);
  assert(cs.menuSetup && cs.menuSetup.items.notice.status === "created" && cs.bannerSetup.status === "done", "기존 menuSetup·bannerSetup 상태 보존");
  assert(getPartRecord(cs, "title").status === "done" && getPartRecord(cs, "gate") === null, "designSetup 파트 기록 읽기");

  if (errors.length) {
    console.error("SELFTEST FAILED:");
    for (const e of errors) console.error("  - " + e);
    return EXIT.ERROR;
  }
  console.log(`SELFTEST OK: checks=${checks} cafes=2 parts=3 (title/gate/icon) assets=6 candidates(title=${ct.length},gate=${cg.length},icon=${ci.length}) url=exact`);
  return EXIT.OK;
}

// ------------------------------------------------------------------ main

function printHelp() {
  console.log(`네이버 카페 2종(moneysidejobnote / savejeongins) — 꾸미기 풀세트(타이틀 · 카페 대문 · 대표 아이콘) 자동 적용

사용법:
  node cafe_design_setup.mjs --cafe all               두 카페에 타이틀·대문·아이콘 3종 적용
  node cafe_design_setup.mjs --cafe myungli           (프로필 C:\\myungli-profile)
  node cafe_design_setup.mjs --cafe savejeong         (프로필 C:\\savejeong-profile)
  node cafe_design_setup.mjs --cafe all --part title  한 파트만 (all|title|gate|icon)
  node cafe_design_setup.mjs --cafe all --dry-run     경로 탐색·화면 확인까지만 (업로드/저장 안 함)
  node cafe_design_setup.mjs --selftest               정의·URL·분류·후보 경로 자체 검사 (브라우저 안 띄움)
  옵션: --part all|title|gate|icon (기본 all) · --replace-title (기존 타이틀 강제 교체 — 되돌릴 수 없음)

원칙: 기존 Chrome 프로필의 네이버 로그인 세션을 재사용합니다(재로그인·비밀번호 입력 없음).
      타이틀은 한 번 적용하면 삭제/미사용 전환이 불가 — 우리 시안이 이미 업로드된 경우에만 교체하고,
      주인을 확인할 수 없는 기존 타이틀은 건드리지 않고 exit 9 로 멈춥니다(--replace-title 로만 강제 교체).
      실패 시 logs\\diag_design_<slug>_<part>_<ts>.json + logs\\err_design_<slug>_<part>_<ts>.png 를 남기고 exit 7.
      저장 성공 신호 후 재조회에서 확인되지 않으면 exit 8.
`);
}

export function pickWorstCode(codes) {
  if (!codes || !codes.length) return EXIT.OK;
  if (codes.includes(EXIT.UI_FAILED)) return EXIT.UI_FAILED;
  if (codes.includes(EXIT.LOGIN_REQUIRED)) return EXIT.LOGIN_REQUIRED;
  if (codes.includes(EXIT.BROWSER)) return EXIT.BROWSER;
  if (codes.includes(EXIT.ASSET_MISSING)) return EXIT.ASSET_MISSING;
  if (codes.includes(EXIT.TITLE_BLOCKED)) return EXIT.TITLE_BLOCKED;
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
  let partKeys;
  try {
    keys = resolveCafeKeys(opts.cafeTokens);
    partKeys = resolvePartKeys(opts.partTokens);
  } catch (e) {
    console.error(e.message);
    return EXIT.ERROR;
  }

  LOG_TO_FILE = true;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
  CURRENT_LOG = `design-run-${new Date().toISOString().slice(0, 10)}.log`;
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
    let r;
    try {
      r = await runCafe(cafe, opts, state, partKeys);
    } catch (e) {
      const code = e && e.code ? e.code : EXIT.ERROR;
      codes.push(code);
      err(`[${key}] 실패(${code}): ${shortErr(e)}`);
      if (code === EXIT.ASSET_MISSING) {
        console.log("  → assets\\design\\ 폴더에 꾸미기 PNG 6장을 내려받은 뒤 다시 실행해 주세요(run_cafe_design.ps1 이 자동으로 받아 줍니다).");
      }
      r = { cafe: key, slug: cafe.slug, clubId: null, parts: Object.fromEntries(partKeys.map((p) => [p, { ok: false, code, error: shortErr(e) }])), codes: [code] };
    }
    for (const c of r.codes || []) if (c && c !== EXIT.OK) codes.push(c);
    overall.push(r);
  }
  try {
    fs.writeFileSync(
      path.join(LOG_DIR, "last_design_run.json"),
      JSON.stringify({ at: nowIso(), opts, partKeys, results: overall }, null, 2) + "\n",
      "utf8"
    );
  } catch (e) {}

  console.log("\n===== SUMMARY =====");
  for (const r of overall) {
    for (const part of partKeys) {
      const p = r.parts ? r.parts[part] : null;
      if (!p) continue;
      if (p.ok) {
        console.log(
          ` ${r.cafe}/${part}: OK (${p.dryRun ? "dry-run " : ""}via=${p.via || "-"} ${p.skipped ? "existing(skip)" : p.applied ? "applied" : p.status || "-"} warnings=${(p.warnings || []).length})`
        );
        if (part === "gate" && (p.layoutApplied === true || p.layoutSkipped)) console.log(`   · 레이아웃(대문 사용): ${p.layoutApplied ? "적용" : "건너뜀(" + p.layoutSkipped + ")"}`);
        if (p.verified && p.verified.detail) console.log(`   · 검증: ${p.verified.detail}`);
        for (const w of p.warnings || []) console.log(`   ! ${w.type}: ${w.message}`);
      } else if (p.code === EXIT.TITLE_BLOCKED) {
        console.log(` ${r.cafe}/${part}: BLOCKED code=${EXIT.TITLE_BLOCKED} — 기존 타이틀 교체 차단(기존 시안 확인 불가). 필요하면 --replace-title`);
        if (p.diagPath) console.log(`   · 진단: ${p.diagPath}`);
        for (const w of p.warnings || []) console.log(`   ! ${w.type}: ${w.message}`);
      } else {
        console.log(` ${r.cafe}/${part}: FAILED code=${p.code} — ${p.error}`);
        for (const w of p.warnings || []) console.log(`   ! ${w.type}: ${w.message}`);
      }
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
