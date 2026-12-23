#!/usr/bin/env node
// C:\social-ai-publisher\publish_social_ai.mjs
// AI 제작 영상 전용 인스타그램 릴스 · 스레드 · X 자동 업로더 (Playwright)
//   - 설치 폴더     : C:\social-ai-publisher  (queue.json / state.json / media\ / logs\)
//   - 브라우저 프로필: C:\social-ai-profile    (전용 — C:\myungli-profile, C:\savejeong-profile 과 100% 분리)
//   - 기존 정상 패턴(savejeong-auto-pack / naver-clip-pack)의 프로필 락 점검·로그인 대기·state.json 중복 방지·스크린샷 저장 방식을 재사용한다.
//   - 2026-12-23 UI 대응: 인스타 좌측 '새로 만들기' 그룹(게시물/라이브 방송/광고 — <a href="#"><svg aria-label="게시물"> 링크) → '새 게시물 만들기' 다이얼로그의 숨김 input[type=file],
//     filechooser('컴퓨터에서 선택') 폴백, 스레드 '새로운 스레드' 다이얼로그('미디어 첨부' svg title), X /compose/post 다이얼로그(tweetButton) 우선을 반영.
//
// 사용법 (보통은 run_social_ai.ps1 래퍼로 실행):
//   node publish_social_ai.mjs                       예약 큐에서 지금 올릴 1건을 선택해 미발행 플랫폼만 업로드
//   node publish_social_ai.mjs --now                 예약 시각/간격과 무관하게 지금 바로 업로드(이미 published 인 플랫폼은 건너뜀)
//   node publish_social_ai.mjs --platform ig         특정 플랫폼만 (ig | threads | x | all, 쉼표 목록 가능: ig,x)
//   node publish_social_ai.mjs --login-only          플랫폼별 로그인 상태 확인(풀렸으면 눈에 보이는 Chrome 창에서 최대 180초 직접 로그인 대기)
//   node publish_social_ai.mjs --dry-run             업로드 없이 각 플랫폼 화면 열어 로그인/셀렉터 점검 + DOM 덤프
//   node publish_social_ai.mjs --plan                지금 시각 기준 선택 결과만 출력(브라우저 실행 안 함)
//   node publish_social_ai.mjs --selftest            queue/media/캡션(AI 표기·금지 문구·글자수) 자체 검사
//   node publish_social_ai.mjs --post <id>           특정 항목 지정
//   node publish_social_ai.mjs --force               state.json 에서 unconfirmed 로 막힌 플랫폼도 재시도(수동 확인 후에만!)
//
// 종료 코드:
//   0 = 정상(업로드 성공 / SKIP / dry-run OK / selftest OK / login OK)
//   1 = 일반 오류
//   2 = 로그인이 필요하거나 세션이 만료됨(180초 대기 후에도 미확인)
//   3 = 다른 계정이 로그인되어 있음 → 즉시 중단(업로드 안 함)
//   4 = 브라우저 실행 실패 / 프로필이 이미 열려 있음(PROFILE_BUSY)
//   5 = 업로드 결과 미확인(중복 방지를 위해 자동 재시도 잠금 → 수동 확인 필요)
//   6 = CAPTCHA/보안 확인 감지 → 수동 확인 필요
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   SOCIAL_AI_HOME, SOCIAL_AI_PROFILE, SOCIAL_AI_HEADLESS, SOCIAL_AI_CHANNEL, SOCIAL_AI_TIMEOUT_SCALE,
//   SOCIAL_AI_LOGIN_WAIT_SEC, SOCIAL_AI_TEST_NO_SANDBOX, SOCIAL_AI_TEST_PROFILE_BUSY, SOCIAL_AI_FAKE_NOW,
//   SOCIAL_AI_IG_HOME_URL, SOCIAL_AI_IG_LOGIN_URL, SOCIAL_AI_IG_PROFILE_URL, SOCIAL_AI_IG_REELS_URL,
//   SOCIAL_AI_THREADS_HOME_URL, SOCIAL_AI_THREADS_LOGIN_URL, SOCIAL_AI_THREADS_PROFILE_URL,
//   SOCIAL_AI_X_HOME_URL, SOCIAL_AI_X_LOGIN_URL, SOCIAL_AI_X_COMPOSE_URL, SOCIAL_AI_X_PROFILE_URL

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright-core";

// ------------------------------------------------------------------ 설정

const PACK = "social-ai-video-pack";
const PLATFORMS = ["ig", "threads", "x"];
const PLATFORM_LABEL = { ig: "인스타그램 릴스", threads: "스레드", x: "X" };
const DEFAULT_ACCOUNTS = { ig: "@savejeong.pick", threads: "@savejeong.pick", x: "@Savejeong3" };

// Windows Chrome 샌드박스: true 여야 Playwright 가 --no-sandbox 를 붙이지 않는다.
// 운영 기본값은 항상 true. 로컬 모의 테스트에서만 SOCIAL_AI_TEST_NO_SANDBOX=1 사용.
const CHROMIUM_SANDBOX = process.env.SOCIAL_AI_TEST_NO_SANDBOX !== "1";

const HOME_DIR = process.env.SOCIAL_AI_HOME || "C:\\social-ai-publisher";
const PROFILE_DIR = process.env.SOCIAL_AI_PROFILE || "C:\\social-ai-profile";

const URLS = {
  ig: {
    home: process.env.SOCIAL_AI_IG_HOME_URL || "https://www.instagram.com/",
    login: process.env.SOCIAL_AI_IG_LOGIN_URL || "https://www.instagram.com/accounts/login/",
    profile: process.env.SOCIAL_AI_IG_PROFILE_URL || "https://www.instagram.com/savejeong.pick/",
    reels: process.env.SOCIAL_AI_IG_REELS_URL || "https://www.instagram.com/savejeong.pick/reels/",
  },
  threads: {
    home: process.env.SOCIAL_AI_THREADS_HOME_URL || "https://www.threads.com/",
    login: process.env.SOCIAL_AI_THREADS_LOGIN_URL || "https://www.threads.com/login",
    profile: process.env.SOCIAL_AI_THREADS_PROFILE_URL || "https://www.threads.com/@savejeong.pick",
  },
  x: {
    home: process.env.SOCIAL_AI_X_HOME_URL || "https://x.com/home",
    login: process.env.SOCIAL_AI_X_LOGIN_URL || "https://x.com/i/flow/login",
    compose: process.env.SOCIAL_AI_X_COMPOSE_URL || "https://x.com/compose/post",
    profile: process.env.SOCIAL_AI_X_PROFILE_URL || "https://x.com/Savejeong3",
  },
};

const RAW_SCALE = Number(process.env.SOCIAL_AI_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(120, Math.round(ms * SCALE));
}

// 로그인이 풀렸을 때: 눈에 보이는 Chrome 창을 열어 직접 로그인할 때까지 기다리는 시간(기본 180초)
const RAW_LOGIN_WAIT = Number(process.env.SOCIAL_AI_LOGIN_WAIT_SEC || 180);
const LOGIN_WAIT_SEC = Number.isFinite(RAW_LOGIN_WAIT) && RAW_LOGIN_WAIT > 0 ? Math.round(RAW_LOGIN_WAIT) : 180;
const LOGIN_WAIT_MS = T(Math.max(2, LOGIN_WAIT_SEC) * 1000);

// 실제 영상과 맞지 않는 금지 문구(예전 Muse 팩 문구 등) — 캡션에 들어가면 selftest 실패
const FAKE_PHRASES = ["손이 지나간 자리만", "교복 소녀"];

const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  WRONG_ACCOUNT: 3,
  BROWSER: 4,
  UNCONFIRMED: 5,
  CAPTCHA: 6,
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

function fmtKstDateTime(ms) {
  const p = kstParts(ms);
  return p.y + "-" + pad2(p.m) + "-" + pad2(p.d) + " " + pad2(p.hh) + ":" + pad2(p.mm);
}

function ensureLogsDir() {
  try {
    fs.mkdirSync(path.join(HOME_DIR, "logs"), { recursive: true });
  } catch (e) {}
}

function event(code, message) {
  const line = "[" + stampKst() + "] [" + code + "] " + String(message == null ? "" : message);
  try {
    console.log("[social-ai] " + line);
  } catch (e) {}
  try {
    ensureLogsDir();
    fs.appendFileSync(path.join(HOME_DIR, "logs", "social_ai_events.log"), line + "\n", "utf8");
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
    { at: isoKst(Date.now()), mode: null, outcome: null, itemId: null, platform: null, url: null, message: "" },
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
  return s.split("\n")[0].slice(0, 240);
}

function sha256File(file) {
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(file));
  return h.digest("hex");
}

// X(트위터) 가중 글자수: 한글·CJK·이모지 = 2, ASCII = 1, URL = 23
function xWeightedLength(text) {
  let t = String(text || "");
  const urls = t.match(/https?:\/\/\S+/g) || [];
  for (const u of urls) t = t.replace(u, "x".repeat(23));
  let w = 0;
  for (const ch of t) {
    const cp = ch.codePointAt(0);
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe4f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f300 && cp <= 0x1faff) ||
      (cp >= 0x20000 && cp <= 0x3fffd);
    w += wide ? 2 : 1;
  }
  return w;
}

function normHandle(h) {
  return String(h || "")
    .replace(/^@/, "")
    .trim()
    .toLowerCase();
}

// ------------------------------------------------------------------ 인자 / queue / state

function parseArgs(argv) {
  const a = {
    platform: "all",
    post: "",
    plan: false,
    selftest: false,
    now: false,
    loginOnly: false,
    dryRun: false,
    force: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--platform") {
      a.platform = argv[i + 1] || "all";
      i += 1;
    } else if (x.startsWith("--platform=")) a.platform = x.slice(11);
    else if (x === "--post") {
      a.post = argv[i + 1] || "";
      i += 1;
    } else if (x.startsWith("--post=")) a.post = x.slice(7);
    else if (x === "--plan") a.plan = true;
    else if (x === "--selftest") a.selftest = true;
    else if (x === "--now" || x === "--publish-now") a.now = true;
    else if (x === "--login-only" || x === "--loginonly" || x === "--check-login") a.loginOnly = true;
    else if (x === "--dry-run" || x === "--dryrun") a.dryRun = true;
    else if (x === "--force") a.force = true;
    else if (x === "--help" || x === "-h") a.help = true;
  }
  return a;
}

function parsePlatforms(raw) {
  const s = String(raw == null ? "all" : raw)
    .trim()
    .toLowerCase();
  if (!s || s === "all") return PLATFORMS.slice();
  const parts = Array.from(new Set(s.split(/[,\s+]+/).filter(Boolean)));
  if (!parts.length) return null;
  const out = [];
  for (const p of parts) {
    const k = p === "instagram" || p === "reels" || p === "ig" ? "ig" : p === "thread" || p === "threads" ? "threads" : p === "twitter" || p === "x" ? "x" : null;
    if (!k) return null;
    if (out.indexOf(k) < 0) out.push(k);
  }
  return PLATFORMS.filter((p) => out.indexOf(p) >= 0);
}

const USAGE = [
  "social-ai-video-pack — AI 제작 영상 인스타 릴스 · 스레드 · X 자동 업로더",
  "  node publish_social_ai.mjs                      예약 큐에서 지금 올릴 1건을 선택해 미발행 플랫폼만 업로드",
  "  node publish_social_ai.mjs --now                예약 시각/간격 무관하게 지금 바로 업로드(이미 published 인 플랫폼은 건너뜀)",
  "  node publish_social_ai.mjs --platform ig,x      특정 플랫폼만 (ig | threads | x | all, 쉼표 목록 가능)",
  "  node publish_social_ai.mjs --login-only         플랫폼별 로그인 확인(풀렸으면 Chrome 창에서 최대 " + LOGIN_WAIT_SEC + "초 직접 로그인 대기)",
  "  node publish_social_ai.mjs --dry-run            업로드 없이 화면/로그인/셀렉터 점검 + DOM 덤프",
  "  node publish_social_ai.mjs --post <id>          특정 항목 지정",
  "  node publish_social_ai.mjs --force              unconfirmed 로 막힌 플랫폼도 재시도(수동 확인 후에만)",
  "  node publish_social_ai.mjs --plan               선택 결과만 JSON 으로 출력(브라우저 실행 안 함)",
  "  node publish_social_ai.mjs --selftest           queue/media/캡션 자체 검사",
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
  if (!q || typeof q !== "object" || !Array.isArray(q.items)) {
    throw new StageError("queue", "queue.json 형식 오류(items 배열 없음): " + file, EXIT.ERROR);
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
    const init = { schema: 1, pack: PACK, updatedAt: null, lastPublishedAt: null, items: {}, history: [] };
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
  if (!st.items || typeof st.items !== "object") st.items = {};
  if (!Array.isArray(st.history)) st.history = [];
  if (!st.pack) st.pack = PACK;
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
  return Math.max(1, Math.min(24 * 30, Math.round(n)));
}

function gapHoursFor(item, queue) {
  const hard = hardGapHoursFor(queue);
  const raw = item && item.minGapHours != null ? item.minGapHours : queue && queue.defaults && queue.defaults.minGapHours != null ? queue.defaults.minGapHours : 4;
  const n = Number(raw);
  if (!Number.isFinite(n)) return Math.max(hard, 4);
  return Math.max(hard, Math.min(24 * 30, Math.round(n)));
}

function dailyLimitFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.dailyLimit != null ? queue.defaults.dailyLimit : 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(10, Math.round(n)));
}

function itemFileAbs(item) {
  const rel = String(item.file || "")
    .replace(/[\\/]+/g, path.sep)
    .replace(/^[\\/]+/, "");
  const abs = path.resolve(HOME_DIR, rel);
  const homeAbs = path.resolve(HOME_DIR);
  if (abs !== homeAbs && !abs.startsWith(homeAbs + path.sep)) {
    throw new StageError("file", "item.file 경로가 작업 폴더 밖입니다: " + item.file, EXIT.ERROR);
  }
  return abs;
}

function validateQueue(queue) {
  const seen = new Set();
  for (const it of queue.items) {
    if (!it || typeof it !== "object") throw new StageError("queue", "queue.items 항목이 잘못되었습니다.", EXIT.ERROR);
    if (!it.id) throw new StageError("queue", "queue.items 항목에 id 가 없습니다.", EXIT.ERROR);
    if (seen.has(it.id)) throw new StageError("queue", "queue.items 에 중복 id: " + it.id, EXIT.ERROR);
    seen.add(it.id);
    if (!it.title || !String(it.title).trim()) throw new StageError("queue", "제목이 비어 있습니다: " + it.id, EXIT.ERROR);
    if (!Number.isFinite(Date.parse(it.publishAfter))) throw new StageError("queue", "publishAfter 날짜가 잘못되었습니다: " + it.id + " → " + String(it.publishAfter), EXIT.ERROR);
    if (!it.file) throw new StageError("queue", "file 이 비어 있습니다: " + it.id, EXIT.ERROR);
    if (!it.captions || typeof it.captions !== "object") throw new StageError("queue", "captions 가 없습니다: " + it.id, EXIT.ERROR);
  }
}

function lastPublishedMs(state) {
  let last = null;
  const bump = (v) => {
    const t = Date.parse(v);
    if (Number.isFinite(t) && (!last || t > last)) last = t;
  };
  if (state && state.lastPublishedAt) bump(state.lastPublishedAt);
  for (const id of Object.keys((state && state.items) || {})) {
    const box = state.items[id] || {};
    for (const p of Object.keys(box)) {
      const ps = box[p];
      if (ps && ps.status === "published") bump(ps.publishedAt);
    }
  }
  return last;
}

function publishedItemsOnDay(state, dayIndex) {
  const out = new Map();
  for (const id of Object.keys((state && state.items) || {})) {
    const box = state.items[id] || {};
    for (const p of Object.keys(box)) {
      const ps = box[p];
      if (ps && ps.status === "published") {
        const t = Date.parse(ps.publishedAt);
        if (Number.isFinite(t) && kstDayIndex(t) === dayIndex) out.set(id, true);
      }
    }
  }
  return out;
}

function selectNext(queue, state, nowMs, opts) {
  const o = opts || {};
  const requested = o.platforms && o.platforms.length ? o.platforms : PLATFORMS;
  const items = Array.isArray(queue.items) ? queue.items.slice() : [];
  const consider = (item) => {
    const itemP = Array.isArray(item.platforms) && item.platforms.length ? item.platforms : PLATFORMS;
    const plats = requested.filter((p) => itemP.indexOf(p) >= 0);
    const box = (state.items && state.items[item.id]) || {};
    const done = plats.filter((p) => box[p] && box[p].status === "published");
    const todoAll = plats.filter((p) => !(box[p] && box[p].status === "published"));
    const blocked = todoAll.filter((p) => box[p] && box[p].status === "unconfirmed" && !o.force);
    const todo = todoAll.filter((p) => blocked.indexOf(p) < 0);
    return { item, plats, done, todo, blocked };
  };
  const hasWork = (c) => c.todo.length > 0;

  let candidates = items.map(consider).filter(hasWork);
  if (o.onlyId) {
    const all = items.map(consider).find((c) => c.item.id === o.onlyId);
    if (!all) return { action: "skip", reason: "ITEM_NOT_FOUND", message: "ITEM_NOT_FOUND: 큐에 없는 id 입니다: " + o.onlyId };
    if (!hasWork(all)) {
      const blockedMsg = all.blocked.length ? " (unconfirmed: " + all.blocked.join(",") + " — 수동 확인 필요)" : "";
      return {
        action: "skip",
        reason: all.blocked.length ? "BLOCKED_UNCONFIRMED" : "ALREADY_PUBLISHED",
        item: all.item,
        platforms: all.plats,
        todoPlatforms: [],
        donePlatforms: all.done,
        blockedPlatforms: all.blocked,
        message: (all.blocked.length ? "BLOCKED_UNCONFIRMED" : "ALREADY_PUBLISHED") + ": 이미 처리된 항목입니다: " + o.onlyId + blockedMsg,
      };
    }
    candidates = [all];
  }
  if (!candidates.length) {
    const blocked = items.map(consider).filter((c) => c.blocked.length > 0);
    if (blocked.length) {
      const c0 = blocked[0];
      return {
        action: "skip",
        reason: "BLOCKED_UNCONFIRMED",
        item: c0.item,
        platforms: c0.plats,
        todoPlatforms: [],
        donePlatforms: c0.done,
        blockedPlatforms: c0.blocked,
        message:
          "BLOCKED_UNCONFIRMED: " + c0.item.id + " 의 " + c0.blocked.join(",") + " 는 결과 미확인으로 잠겨 있습니다. 앱에서 게시 여부를 확인한 뒤 state.json 을 정리하거나 --force 로 재시도해 주세요.",
      };
    }
    return { action: "skip", reason: "ALL_DONE", message: "ALL_DONE: 업로드할 항목이 남아 있지 않습니다. (모든 큐 항목 발행 완료)" };
  }
  const orderIdx = new Map(items.map((it, i) => [it.id, i]));
  candidates.sort((a, b) => Date.parse(a.item.publishAfter) - Date.parse(b.item.publishAfter) || orderIdx.get(a.item.id) - orderIdx.get(b.item.id));
  const c = candidates[0];

  const lastMs = lastPublishedMs(state);
  const minGap = gapHoursFor(c.item, queue);
  const hardGap = hardGapHoursFor(queue);
  const requiredMs = Math.max(minGap, hardGap) * 3600 * 1000;
  const ignoreSchedule = !!o.ignoreSchedule;
  const nowDay = kstDayIndex(nowMs);
  const today = publishedItemsOnDay(state, nowDay);
  const dailyLimit = dailyLimitFor(queue);
  const candToday = today.has(c.item.id);
  const gapOk = ignoreSchedule || !lastMs || nowMs - lastMs >= requiredMs;
  const afterOk = ignoreSchedule || nowMs >= Date.parse(c.item.publishAfter);
  const dailyOk = ignoreSchedule || candToday || today.size < dailyLimit;
  const result = {
    item: c.item,
    requestedPlatforms: requested,
    platforms: c.plats,
    todoPlatforms: c.todo,
    donePlatforms: c.done,
    blockedPlatforms: c.blocked,
    minGapHours: minGap,
    dailyLimit: dailyLimit,
    publishedToday: today.size,
    lastPublishedAt: lastMs ? isoKst(lastMs) : null,
    eligible: false,
    action: "skip",
  };
  if (afterOk && gapOk && dailyOk) {
    result.action = "publish";
    result.eligible = true;
    return result;
  }
  if (!afterOk) {
    const afterMs = Date.parse(c.item.publishAfter);
    result.reason = "WAIT_PUBLISH_AFTER";
    result.nextEligibleAt = isoKst(afterMs);
    result.message = "SKIP: WAIT_PUBLISH_AFTER — 예약 시각 " + fmtKstDateTime(afterMs) + " 이후에 실행됩니다 (item=" + c.item.id + ")";
    return result;
  }
  if (!gapOk) {
    const nextMs = lastMs + requiredMs;
    result.reason = "WAIT_MIN_GAP";
    result.nextEligibleAt = isoKst(nextMs);
    result.message = "SKIP: WAIT_MIN_GAP — 직전 발행 " + fmtKstDateTime(lastMs) + " 후 " + minGap + "시간 간격이 필요합니다. 다음 가능 시각 " + fmtKstDateTime(nextMs) + " (item=" + c.item.id + ")";
    return result;
  }
  result.reason = "DAILY_LIMIT";
  result.nextEligibleAt = null;
  result.message = "SKIP: DAILY_LIMIT — 오늘(KST) 이미 " + today.size + "건 처리 (하루 " + dailyLimit + "건 제한, item=" + c.item.id + ")";
  return result;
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
  if (queue.schema !== 1) problems.push("queue.schema=" + String(queue.schema));
  for (const p of PLATFORMS) {
    if (!queue.accounts || !queue.accounts[p]) problems.push("queue.accounts." + p + " missing");
  }
  const items = Array.isArray(queue.items) ? queue.items : [];
  if (!items.length) problems.push("queue.items is empty");
  const ids = new Set();
  for (const it of items) {
    const tag = it && it.id ? it.id : "(no-id)";
    if (!it.id) problems.push(tag + ": missing id");
    if (ids.has(it.id)) problems.push(tag + ": duplicate id");
    ids.add(it.id);
    if (!it.title || !String(it.title).trim()) problems.push(tag + ": empty title");
    if (!Number.isFinite(Date.parse(it.publishAfter))) problems.push(tag + ": bad publishAfter");
    const plats = Array.isArray(it.platforms) ? it.platforms : [];
    if (!plats.length) problems.push(tag + ": platforms empty");
    for (const p of plats) if (PLATFORMS.indexOf(p) < 0) problems.push(tag + ": unknown platform " + p);
    const gh = gapHoursFor(it, queue);
    if (gh < hardGapHoursFor(queue)) problems.push(tag + ": minGapHours < hard floor");
    try {
      const fileAbs = itemFileAbs(it);
      const st = fs.statSync(fileAbs);
      if (!st.isFile() || st.size < 10000) problems.push(tag + ": media missing/too small (" + fileAbs + ")");
      else {
        if (it.expected && it.expected.bytes && st.size !== Number(it.expected.bytes)) problems.push(tag + ": media size mismatch got=" + st.size + " expected=" + it.expected.bytes);
        if (it.expected && it.expected.sha256) {
          const sha = sha256File(fileAbs);
          if (sha !== String(it.expected.sha256).toLowerCase()) problems.push(tag + ": media sha256 mismatch " + sha);
        }
      }
    } catch (e) {
      problems.push(tag + ": media error " + shortErr(e));
    }
    const caps = it.captions || {};
    for (const p of plats) {
      const c = String(caps[p] || "").trim();
      if (!c) {
        problems.push(tag + ": empty caption for " + p);
        continue;
      }
      if (!/AI/.test(c)) problems.push(tag + ": caption " + p + " missing honest AI disclosure");
      for (const bad of FAKE_PHRASES) if (c.indexOf(bad) >= 0) problems.push(tag + ": caption " + p + " contains forbidden phrase: " + bad);
      if (c.indexOf("내돈내산") >= 0) problems.push(tag + ": caption " + p + " contains forbidden phrase: 내돈내산");
      if (p === "ig" && c.length > 2200) problems.push(tag + ": ig caption too long " + c.length);
      if (p === "threads" && c.length > 500) problems.push(tag + ": threads caption too long " + c.length);
      if (p === "x") {
        const w = xWeightedLength(c);
        if (w > 280) problems.push(tag + ": x caption too long (weighted " + w + " > 280)");
      }
    }
  }
  if (problems.length) {
    console.log("SELFTEST FAIL: " + problems.join(" | "));
    return EXIT.ERROR;
  }
  const sel = selectNext(queue, state, Date.now(), {});
  const nextInfo = sel.item ? sel.item.id + " publishAfter=" + sel.item.publishAfter + (sel.eligible ? " (eligible now)" : " (" + (sel.reason || "skip") + ")") : "(none)";
  console.log(
    "SELFTEST OK: items=" + items.length + " gap=" + gapHoursFor(null, queue) + "h/hard=" + hardGapHoursFor(queue) + "h dailyLimit=" + dailyLimitFor(queue) + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "OFF") + " state=" + path.join(HOME_DIR, "state.json") + " next=" + nextInfo
  );
  await writeLastRun({ mode: "selftest", outcome: "ok", message: "selftest ok" });
  return EXIT.OK;
}

// ------------------------------------------------------------------ 브라우저 / 로그인

// Windows: C:\social-ai-profile 을 쥐고 있는 chrome.exe 가 이미 있으면 미리 PROFILE_BUSY 로 멈춘다.
function profileOwnerWin() {
  if (process.env.SOCIAL_AI_TEST_PROFILE_BUSY === "1") return true; // 로컬 모의 테스트 전용 (운영에서는 쓰지 않음)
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

async function launchBrowser() {
  await fsp.mkdir(PROFILE_DIR, { recursive: true });
  if (profileOwnerWin()) {
    throw new StageError("browser", "PROFILE_BUSY: " + PROFILE_DIR + " 프로필이 이미 다른 창에서 열려 있습니다. 열려 있는 Chrome 창을 모두 닫고 다시 실행해 주세요.", EXIT.BROWSER);
  }
  const headless = process.env.SOCIAL_AI_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "SOCIAL_AI_CHANNEL")) primary = process.env.SOCIAL_AI_CHANNEL || "";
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
      const context = await chromium.launchPersistentContext(PROFILE_DIR, launchOpts);
      context.setDefaultTimeout(T(15000));
      return { context, channel: ch || "bundled-chromium" };
    } catch (e) {
      lastErr = e;
      const msg = String(e && e.message ? e.message : e);
      if (/ProcessSingleton|SingletonLock|already in use|existing browser session|user data directory is already in use/i.test(msg)) {
        throw new StageError("browser", "PROFILE_BUSY: " + PROFILE_DIR + " 프로필이 이미 다른 창에서 열려 있습니다. 열려 있는 Chrome 창을 모두 닫고 다시 실행해 주세요.", EXIT.BROWSER);
      }
    }
  }
  throw new StageError("browser", "브라우저를 실행하지 못했습니다. Google Chrome 설치(https://www.google.com/chrome/) 후 다시 실행해 주세요. (Edge 로도 자동 시도합니다) 원인: " + shortErr(lastErr), EXIT.BROWSER);
}

async function cookiesFor(context, url) {
  try {
    return await context.cookies(url);
  } catch (e) {
    try {
      return await context.cookies();
    } catch (e2) {
      return [];
    }
  }
}

async function detectLogin(context, page, platform) {
  let url = "";
  try {
    url = page.url();
  } catch (e) {}
  let dom = { loggedOutHint: false, loggedInHint: false };
  try {
    dom = await page.evaluate((p) => {
      const txt = ((document.body && document.body.innerText) || "").replace(/\s+/g, " ");
      const has = (s) => !!document.querySelector(s);
      const out = { loggedOutHint: false, loggedInHint: false };
      if (p === "ig") {
        const loginForm = has('input[name="username"]') || has('input[name="password"]');
        out.loggedOutHint = loginForm || /\/accounts\/login|\/accounts\/emailsignup|\/challenge|\/accounts\/suspended/i.test(location.pathname);
        out.loggedInHint = has('[aria-label="새 게시물 만들기"], [aria-label="Create"], a[href="/create/select/"], a[href^="/direct/"], a[href^="/explore/"], a[href^="/reels/"], svg[aria-label="홈"], div[role="group"] svg[aria-label="게시물"]');
        if (!out.loggedOutHint && !loginForm && /Instagram에 로그인|Log in to Instagram|Create new account/i.test(txt) && txt.length < 2500) out.loggedOutHint = true;
      } else if (p === "threads") {
        const loginCta = Array.from(document.querySelectorAll("button, a, div[role='button'], [role='button']")).some((el) => /Instagram으로 계속|Continue with Instagram|Log in with Instagram/i.test((el.innerText || "") + " " + (el.getAttribute("aria-label") || "")));
        out.loggedOutHint = /\/login/i.test(location.pathname) || loginCta;
        out.loggedInHint = has('[aria-label*="새 스레드"]') || has('[data-pressable-container="true"]') || /Start a thread|새 스레드 시작/i.test(txt);
      } else {
        const loginForm = has('input[autocomplete="username"]') || has('input[name="text"]') || has('input[name="password"]');
        out.loggedOutHint = /\/i\/flow\/login|\/login|\/i\/flow\/signup|\/account\/access/i.test(location.pathname) || loginForm;
        out.loggedInHint = has('[data-testid="SideNav_AccountSwitcher_Button"]') || has('a[data-testid="AppTabBar_Profile_Link"]') || has('[data-testid="SideNav_NewTweet_Button"]') || has('a[href="/compose/post"]');
      }
      return out;
    }, platform);
  } catch (e) {}

  const cookies = await cookiesFor(context, URLS[platform].home);
  const names = new Set((cookies || []).map((c) => c.name));
  let cookieOk = false;
  if (platform === "ig") cookieOk = names.has("sessionid");
  else if (platform === "threads") cookieOk = names.has("sessionid") || names.has("ds_user_id");
  else cookieOk = names.has("auth_token");

  const u = String(url).toLowerCase();
  let loggedIn = false;
  if (dom.loggedOutHint) loggedIn = false;
  else if (dom.loggedInHint) loggedIn = true;
  else if (cookieOk && !/\/login|\/accounts\/login|\/i\/flow\/login/i.test(u)) loggedIn = true;
  return { loggedIn, url, cookieOk, dom };
}

async function detectHandle(page, platform) {
  // 홈 피드의 게시물 작성자 링크(누군가의 /username/)를 내 계정으로 오인하지 않도록,
  // "프로필" 표시가 붙은 링크나 nav 영역에서만 핸들을 읽는다.
  return await page
    .evaluate((p) => {
      const reserved = new Set(["explore", "reels", "reel", "direct", "accounts", "stories", "create", "about", "developer", "legal", "privacy", "terms", "p", "tv", "emailsignup", "challenge", "login", "home", "search", "notifications", "messages", "compose", "i", "settings", "bookmarks", "jobs", "download", "help", "web", "hashtag", "topics", "saved", "signup"]);
      const igHandle = (h) => {
        const m = String(h || "").match(/^\/([A-Za-z0-9._]{2,30})\/?$/);
        if (!m) return null;
        return reserved.has(m[1].toLowerCase()) ? null : m[1];
      };
      const thHandle = (h) => {
        const m = String(h || "").match(/^\/@([A-Za-z0-9._]{2,30})\/?$/);
        return m ? m[1] : null;
      };
      if (p === "ig") {
        const labeled = Array.from(document.querySelectorAll('a[aria-label="프로필"], a[aria-label="Profile"]'));
        for (const a of labeled) {
          const h = igHandle(a.getAttribute("href"));
          if (h) return h;
        }
        // 신버전 좌측 레일: <nav> 밖에 있고 <a href="/username/"><img alt="username님의 프로필 사진"></a> 구조.
        // 메인 피드의 글쓴이/스토리 링크는 제외하고 좌측 레일(x<220, main 밖)만 본다.
        for (const img of Array.from(document.querySelectorAll("a[href] img[alt]"))) {
          const a2 = img.closest ? img.closest("a[href]") : null;
          if (!a2) continue;
          const r = a2.getBoundingClientRect();
          if (r.left > 220 || r.width < 1 || r.height < 1) continue;
          if (a2.closest("main")) continue;
          const m = String(img.getAttribute("alt") || "").match(/^@?([A-Za-z0-9._]{2,30})(님의 프로필 사진|'s profile picture|의 프로필 사진)/);
          if (m) return m[1];
        }
        for (const a of Array.from(document.querySelectorAll("nav a[href]"))) {
          const t = ((a.innerText || a.textContent || "") + " " + (a.getAttribute("aria-label") || "")).replace(/\s+/g, " ").trim();
          if (!/프로필|Profile/i.test(t)) continue;
          const h = igHandle(a.getAttribute("href"));
          if (h) return h;
        }
        for (const img of Array.from(document.querySelectorAll("nav img[alt]"))) {
          const m = String(img.getAttribute("alt") || "").match(/^@?([A-Za-z0-9._]{2,30})(님의 프로필 사진|'s profile picture|의 프로필 사진)/);
          if (m) return m[1];
        }
        return null;
      }
      if (p === "threads") {
        for (const a of Array.from(document.querySelectorAll("a[href^='/@']"))) {
          const t = ((a.innerText || a.textContent || "") + " " + (a.getAttribute("aria-label") || "")).replace(/\s+/g, " ").trim();
          if (!/프로필|Profile/i.test(t)) continue;
          const h = thHandle(a.getAttribute("href"));
          if (h) return h;
        }
        for (const a of Array.from(document.querySelectorAll("nav a[href^='/@']"))) {
          const h = thHandle(a.getAttribute("href"));
          if (h) return h;
        }
        return null;
      }
      const prof = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
      if (prof) {
        const m = (prof.getAttribute("href") || "").match(/^\/([A-Za-z0-9_]{2,30})$/);
        if (m) return m[1];
      }
      const sw = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
      if (sw) {
        const m = (sw.innerText || "").match(/@([A-Za-z0-9_]{2,30})/);
        if (m) return m[1];
      }
      return null;
    }, platform)
    .catch(() => null);
}

async function verifyHandle(page, platform, expectedAccount) {
  const expected = expectedAccount || DEFAULT_ACCOUNTS[platform];
  const exp = normHandle(expected);
  let got = null;
  for (let i = 0; i < 3 && !got; i++) {
    got = await detectHandle(page, platform);
    if (!got) await sleep(T(800));
  }
  if (!got) {
    event("WARN", PLATFORM_LABEL[platform] + ": 로그인 계정 핸들을 화면에서 확인하지 못했습니다(계속 진행).");
    return { handle: null, verified: false };
  }
  if (normHandle(got) !== exp) {
    throw new StageError("account", "WRONG_ACCOUNT: " + PLATFORM_LABEL[platform] + " 에 '" + got + "' 계정으로 로그인되어 있습니다(기대: " + expected + "). 다른 계정에 올라가지 않도록 중단합니다.", EXIT.WRONG_ACCOUNT);
  }
  event("ACCOUNT", PLATFORM_LABEL[platform] + " 계정 확인: @" + got);
  return { handle: got, verified: true };
}

async function detectCaptcha(page, platform) {
  const r = await page
    .evaluate(() => {
      const txt = ((document.body && document.body.innerText) || "").replace(/\s+/g, " ");
      if (/\/challenge\b|checkpoint/i.test(location.href)) return "challenge-url";
      const m = txt.match(/사람임을 확인|본인이 맞는지 확인|Confirm it's you|Security verification|보안 확인|로봇이 아닌지|Verify you are human|보안문자|CAPTCHA/i);
      if (m) return "text:" + m[0];
      return null;
    })
    .catch(() => null);
  return r;
}

async function gotoPlatformHome(page, platform) {
  try {
    await page.goto(URLS[platform].home, { waitUntil: "domcontentloaded", timeout: T(60000) });
  } catch (e) {
    throw new StageError("network", PLATFORM_LABEL[platform] + " 접속 실패: " + shortErr(e), EXIT.ERROR);
  }
  await sleep(T(2500));
}

async function waitForLogin(context, page, platform) {
  const label = PLATFORM_LABEL[platform];
  event("LOGIN", label + " 로그인이 필요합니다 — 열린 Chrome 창에서 직접 로그인해 주세요 (최대 " + LOGIN_WAIT_SEC + "초)");
  console.log("[social-ai] " + label + " (" + DEFAULT_ACCOUNTS[platform] + ") 로그인이 필요합니다. 열린 Chrome 창에서 직접 로그인해 주세요. 최대 " + LOGIN_WAIT_SEC + "초 기다립니다.");
  if (platform === "threads") {
    console.log("[social-ai] 스레드: 'Instagram으로 계속'을 눌러 인스타그램 계정으로 로그인하면 됩니다.");
  }
  try {
    await page.bringToFront();
  } catch (e) {}
  const deadline = Date.now() + LOGIN_WAIT_MS;
  let ok = false;
  while (Date.now() < deadline) {
    await sleep(T(1500));
    const st = await detectLogin(context, page, platform);
    if (st.loggedIn) {
      ok = true;
      break;
    }
  }
  if (!ok) {
    throw new StageError("login", "LOGIN_TIMEOUT: " + label + " 로그인이 " + LOGIN_WAIT_SEC + "초 안에 확인되지 않았습니다. 화면을 캡처해 저장했으니 로그인 후 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
  }
  await sleep(T(1500));
  event("LOGIN", label + " 로그인 확인됨");
}

async function ensureLoggedInForPlatform(context, page, platform, opts) {
  const o = opts || {};
  await gotoPlatformHome(page, platform);
  const cap0 = await detectCaptcha(page, platform);
  if (cap0) {
    throw new StageError("captcha", "CAPTCHA_DETECTED: " + PLATFORM_LABEL[platform] + " 보안 확인 화면이 감지되어 중단했습니다(" + cap0 + "). PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
  }
  let st = await detectLogin(context, page, platform);
  if (st.loggedIn) {
    await verifyHandle(page, platform, o.expected);
    return { via: "session" };
  }
  if (platform === "threads") {
    const igCookies = await cookiesFor(context, URLS.ig.home);
    const igHasSession = (igCookies || []).some((c) => c.name === "sessionid");
    if (igHasSession) {
      const igProfile = await context.newPage();
      let igLogged = false;
      try {
        await igProfile.goto(URLS.ig.home, { waitUntil: "domcontentloaded", timeout: T(45000) }).catch(() => {});
        await sleep(T(2000));
        const ig2 = await detectLogin(context, igProfile, "ig");
        igLogged = ig2.loggedIn;
      } finally {
        await igProfile.close().catch(() => {});
      }
      if (igLogged) {
        try {
          await page.bringToFront();
        } catch (e) {}
        const clicked = await clickLabels(page, ["^Instagram으로 계속$", "^Continue with Instagram$", "Instagram으로 계속하기", "Log in with Instagram", "Instagram으로 계속"]);
        if (clicked.clicked) {
          event("LOGIN", "스레드: 'Instagram으로 계속' 클릭 — 인스타그램 세션으로 자동 연결 시도");
          await sleep(T(3000));
          st = await detectLogin(context, page, platform);
          if (st.loggedIn) {
            await verifyHandle(page, platform, o.expected);
            return { via: "ig-sso" };
          }
        }
      }
    }
  }
  if (o.noWait) {
    throw new StageError("login", "LOGIN_REQUIRED: " + PLATFORM_LABEL[platform] + " 로그인이 필요합니다. --login-only 로 먼저 로그인해 주세요.", EXIT.LOGIN_REQUIRED);
  }
  await waitForLogin(context, page, platform);
  st = await detectLogin(context, page, platform);
  if (!st.loggedIn) {
    throw new StageError("login", "LOGIN_REQUIRED: " + PLATFORM_LABEL[platform] + " 로그인이 확인되지 않았습니다.", EXIT.LOGIN_REQUIRED);
  }
  await verifyHandle(page, platform, o.expected);
  return { via: "interactive" };
}

// ------------------------------------------------------------------ DOM 헬퍼

async function newPlatformPage(context) {
  const page = await context.newPage();
  page.on("dialog", async (d) => {
    event("DIALOG", d.type() + ": " + String(d.message()).replace(/\s+/g, " ").slice(0, 120));
    try {
      await d.dismiss();
    } catch (e) {}
  });
  return page;
}

// 텍스트/aria-label 이 패턴과 일치하는 보이는 버튼을 눌러준다. (정확 일치 기본, contains:true 면 부분 일치)
// opts.scopeSelector: 예) '[role="dialog"]' — 먼저 그 범위 안에서만 찾는다(피드의 같은 이름 버튼 오클릭 방지).
// opts.scopeVisibleDialog: true — 문서에 여러 [role=dialog] 가 공존할 때(예: '게시물을 삭제하시겠어요?' 확인 오버레이가 메인 다이얼로그 위에 뜬 경우)
//   문서 순서상 마지막 = 화면 맨 위의 보이는 다이얼로그 안에서만 찾는다. 보이는 다이얼로그가 없으면 아무것도 누르지 않는다.
// opts.scopeFallback: 범위 안에 못 찾으면 문서 전체로 폴백(true). 기본 false.
async function clickLabels(page, patternSources, opts) {
  const o = opts || {};
  const selectors = o.selectors || ["button", '[role="button"]', "a", '[role="link"]', "span", "div", "li"];
  const res = await page
    .evaluate(
      ({ patternSources, selectors, contains, maxTextLen, scopeSelector, scopeFallback, scopeVisibleDialog }) => {
        const res = [];
        for (const src of patternSources) {
          try {
            res.push({ src, full: new RegExp("^(?:" + src + ")$", "i"), part: new RegExp(src, "i") });
          } catch (e) {}
        }
        const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return false;
          const cs = getComputedStyle(el);
          return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        const scan = (root) => {
          const seen = new Set();
          const cands = [];
          for (const sel of selectors) {
            let els = [];
            try {
              els = Array.from(root.querySelectorAll(sel));
            } catch (e) {
              continue;
            }
            for (const el of els) {
              if (seen.has(el)) continue;
              seen.add(el);
              if (!vis(el)) continue;
              if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") continue;
              if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;
              if (el.closest && el.closest('[aria-disabled="true"], button[disabled]')) continue;
              let t = norm(el.innerText || el.textContent);
              if (!t) t = norm(el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("placeholder") || "");
              if (!t || t.length > maxTextLen) continue;
              let hit = false;
              for (const r of res) {
                if (contains ? r.part.test(t) : r.full.test(t)) {
                  hit = true;
                  break;
                }
              }
              if (!hit) continue;
              const rect = el.getBoundingClientRect();
              cands.push({ el, t, area: rect.width * rect.height });
            }
          }
          return cands;
        };
        let scopeRoot = null;
        if (scopeVisibleDialog) {
          const dlgs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter(vis);
          scopeRoot = dlgs.length ? dlgs[dlgs.length - 1] : null;
          if (!scopeRoot) return { clicked: false, reason: "no-visible-dialog" };
        } else if (scopeSelector) {
          scopeRoot = document.querySelector(scopeSelector);
        }
        let cands = scopeRoot ? scan(scopeRoot) : scan(document);
        if (!cands.length && scopeRoot && scopeFallback) cands = scan(document);
        if (!cands.length) return { clicked: false };
        cands.sort((a, b) => a.area - b.area);
        const c = cands[0];
        try {
          c.el.scrollIntoView({ block: "center" });
        } catch (e) {}
        try {
          c.el.click();
        } catch (e) {}
        return { clicked: true, text: c.t.slice(0, 60), count: cands.length, scoped: !!(scopeRoot && scopeRoot.contains(c.el)) };
      },
      { patternSources, selectors, contains: !!o.contains, maxTextLen: o.maxTextLen || 80, scopeSelector: o.scopeSelector || "", scopeFallback: !!o.scopeFallback, scopeVisibleDialog: !!o.scopeVisibleDialog }
    )
    .catch(() => null);
  return res || { clicked: false };
}

// input[type=file] 중 영상 업로드에 쓸 수 있는 것을 고른다.
//  - 다이얼로그([role=dialog]) 안의 input 우선, accept 에 video 가 있는 것 우선, 이미지 전용(accept=image/...) input 은 제외(프로필 사진 등)
async function findFileInputHandle(page, opts) {
  const o = opts || {};
  const handles = await page.$$("input[type=file]").catch(() => []);
  let best = null;
  let bestScore = -1;
  for (const h of handles) {
    const info = await h
      .evaluate((el) => {
        const dlg = el.closest ? el.closest('[role="dialog"]') : null;
        let dlgVis = false;
        if (dlg) {
          const r = dlg.getBoundingClientRect();
          const cs = getComputedStyle(dlg);
          dlgVis = r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden";
        }
        return {
          accept: String(el.getAttribute("accept") || ""),
          testid: String(el.getAttribute("data-testid") || ""),
          disabled: !!el.disabled,
          inDialog: !!dlg && dlgVis,
          multiple: !!el.multiple,
        };
      })
      .catch(() => null);
    if (!info || info.disabled) continue;
    const acc = info.accept.toLowerCase();
    const hasVideo = acc.indexOf("video") >= 0;
    const generic = !acc || acc.indexOf("*") >= 0;
    const imageOnly = !hasVideo && !generic && acc.indexOf("image") >= 0;
    if (imageOnly && o.allowImageOnly !== true) continue; // 프로필 사진/이미지 전용 input 제외
    let score = 0;
    if (info.inDialog) score += 4;
    if (hasVideo) score += 3;
    if (generic) score += 1;
    if (info.multiple) score += 1;
    if (o.preferTestId && info.testid === o.preferTestId) score += 10;
    if (score > bestScore) {
      bestScore = score;
      best = h;
    }
  }
  return best;
}

// 플랫폼별 입력란을 찾아 data-sai-fld 속성을 붙이고 셀렉터를 돌려준다.
// opts.preferDialog !== false 이면 보이는 [role=dialog] 안을 먼저 본다(뒤에 깔린 인라인 컴포저보다 모달 우선).
async function findField(page, platform, opts) {
  const preferDialog = !(opts && opts.preferDialog === false);
  const res = await page
    .evaluate(
      ({ p, preferDialog }) => {
        const isVis = (el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 8) return false;
          const cs = getComputedStyle(el);
          return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        let list = [];
        if (p === "ig") {
          list = [
            "textarea[aria-label*='캡션']",
            "textarea[placeholder*='문구']",
            "textarea[aria-label*='caption' i]",
            "textarea[placeholder*='caption' i]",
            "[contenteditable='true'][aria-label*='캡션']",
            "[contenteditable='true'][aria-label*='caption' i]",
            "div[role='textbox'][contenteditable='true']",
            "textarea",
          ];
        } else if (p === "threads") {
          list = ["div[role='dialog'] [contenteditable='true'][role='textbox']", "div[role='dialog'] [contenteditable='true']", "[contenteditable='true'][role='textbox']", "div[role='textbox'][contenteditable='true']", "textarea", "[contenteditable='true']"];
        } else {
          list = ["div[data-testid='tweetTextarea_0'][contenteditable='true']", "div[data-testid^='tweetTextarea_'][contenteditable='true']", "div[role='textbox'][contenteditable='true']", "textarea"];
        }
        const scopes = [];
        if (preferDialog) {
          for (const dlg of Array.from(document.querySelectorAll('[role="dialog"]'))) {
            if (isVis(dlg)) scopes.push(dlg);
          }
        }
        scopes.push(document);
        document.querySelectorAll("[data-sai-fld]").forEach((e) => e.removeAttribute("data-sai-fld"));
        for (const root of scopes) {
          for (const sel of list) {
            let els = [];
            try {
              els = Array.from(root.querySelectorAll(sel));
            } catch (e) {
              continue;
            }
            for (const el of els) {
              if (!isVis(el)) continue;
              if (el.disabled) continue;
              el.setAttribute("data-sai-fld", "1");
              return {
                found: true,
                sel: sel,
                tag: el.tagName,
                inDialog: root !== document,
                label: el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("data-placeholder") || el.getAttribute("data-testid") || "",
              };
            }
          }
        }
        return { found: false };
      },
      { p: platform, preferDialog: preferDialog }
    )
    .catch(() => ({ found: false }));
  return res && res.found ? { selector: "[data-sai-fld='1']", info: res } : null;
}

// ------------------------------------------------------------------ 업로드 UI 공통 헬퍼 (신버전 다이얼로그/파일선택 대응)

// filechooser 이벤트를 기다리며 '컴퓨터에서 선택' 같은 버튼을 눌러 영상 파일을 고른다. (input[type=file] 이 없을 때의 폴백)
async function pickVideoViaChooser(page, videoPath, opts) {
  const o = opts || {};
  const patterns = o.patterns || ["컴퓨터에서 선택", "Select from computer", "파일 선택", "Choose file", "파일 업로드", "Upload from computer"];
  const chooserPromise = page.waitForEvent("filechooser", { timeout: T(o.timeoutMs || 8000) }).catch(() => null);
  const c = await clickLabels(page, patterns, {
    selectors: o.selectors || ["button", 'div[role="button"]', '[role="button"]', "label", "span", "div", "a"],
    contains: true,
    maxTextLen: o.maxTextLen || 40,
    scopeSelector: o.scopeSelector || "",
    scopeFallback: true,
  });
  if (!c.clicked) {
    chooserPromise.catch(() => {});
    return { ok: false, clicked: false, how: "chooser" };
  }
  const chooser = await chooserPromise;
  if (!chooser) return { ok: false, clicked: true, how: "chooser" };
  await chooser.setFiles(videoPath);
  return { ok: true, clicked: true, how: "chooser", text: c.text || "" };
}

// svg title / aria-label / img alt 로만 이름이 붙은 아이콘 버튼(예: Threads '미디어 첨부')을 누른다.
async function clickIconButton(page, nameReSource, scopeSelector) {
  const res = await page
    .evaluate(
      ({ nameReSource, scopeSelector }) => {
        const re = new RegExp(nameReSource, "i");
        const root = (scopeSelector && document.querySelector(scopeSelector)) || document;
        const vis = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return false;
          const cs = getComputedStyle(el);
          return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        for (const s of Array.from(root.querySelectorAll("svg[aria-label], svg, img[alt], [role='img']"))) {
          let nm = s.getAttribute("aria-label") || s.getAttribute("alt") || "";
          if (!nm && s.querySelector) {
            const t = s.querySelector("title");
            if (t) nm = t.textContent || "";
          }
          nm = String(nm || "").replace(/\s+/g, " ").trim();
          if (!nm || !re.test(nm)) continue;
          const b = s.closest ? s.closest("button, [role='button'], [role='link'], a") : null;
          if (!b || !vis(b)) continue;
          try {
            b.scrollIntoView({ block: "center" });
          } catch (e) {}
          try {
            b.click();
          } catch (e) {}
          return { clicked: true, name: nm.slice(0, 40) };
        }
        return { clicked: false };
      },
      { nameReSource, scopeSelector: scopeSelector || "" }
    )
    .catch(() => null);
  return res || { clicked: false };
}

// 영상 파일 첨부: input[type=file] 직접 우선 → 아이콘 버튼 + filechooser → '컴퓨터에서 선택' 버튼 + filechooser → 늦게 생기는 input.
async function attachVideoFile(page, videoPath, opts) {
  const o = opts || {};
  const inputOpts = { preferTestId: o.preferTestId || "", allowImageOnly: false };
  let fileInput = await findFileInputHandle(page, inputOpts);
  if (fileInput) {
    await fileInput.setInputFiles(videoPath);
    return { ok: true, how: "input" };
  }
  if (o.iconRe) {
    const chooserPromise = page.waitForEvent("filechooser", { timeout: T(o.chooserTimeoutMs || 6000) }).catch(() => null);
    const ic = await clickIconButton(page, o.iconRe, o.scopeSelector || '[role="dialog"]');
    if (ic.clicked) {
      const chooser = await chooserPromise;
      if (chooser) {
        await chooser.setFiles(videoPath);
        return { ok: true, how: "chooser-icon", text: ic.name };
      }
    } else {
      chooserPromise.catch(() => {});
    }
  }
  const ch = await pickVideoViaChooser(page, videoPath, { patterns: o.choosePatterns, scopeSelector: o.scopeSelector || '[role="dialog"]', timeoutMs: o.chooserTimeoutMs });
  if (ch.ok) return { ok: true, how: "chooser-button", text: ch.text };
  // 클릭 뒤에야 input[type=file] 이 생기는 UI 도 대비
  for (let i = 0; i < 5; i++) {
    fileInput = await findFileInputHandle(page, inputOpts);
    if (fileInput) {
      await fileInput.setInputFiles(videoPath);
      return { ok: true, how: "input-late" };
    }
    await sleep(T(500));
  }
  return { ok: false, how: "none", clicked: !!ch.clicked };
}

// 인스타그램 만들기 흐름의 현재 화면 상태(진단 로그 · 다음 단계 전환 감지 · 고지 팝업 감지용).
// 실제 IG DOM(2026-12-23 원격 브라우저 실측):
//   - 업로드 대기: <div role="dialog" aria-label="새 게시물 만들기"> "사진과 동영상을 여기에 끌어다 놓으세요" + button "컴퓨터에서 선택" (영상 첨부 직후 ~6초간 이 화면)
//   - 자르기     : <div role="dialog" aria-label="자르기"><h1>자르기</h1> ⌷ 상단 우측 <div role="button" tabindex="0">다음</div>
//   - 편집       : <div role="dialog" aria-label="편집"><h1>편집</h1> ⌷ <div role="button" tabindex="0">다음</div> (커버 사진/다듬기/소리 켜기 switch)
//   - 캡션       : <div role="dialog" aria-label="새 게시물 만들기"><h1>새 릴스</h1>
//                  <div contenteditable="true" role="textbox" aria-label="캡션 추가..." data-lexical-editor="true"> (textarea 아님!)
//                  <input role="switch" aria-label="AI 레이블 추가" aria-checked="false"> (캡션 화면에 바로 보임)
//                  아코디언 div[role=button][aria-expanded] "공유" / "접근성" / "고급 설정"(좋아요·조회수 숨기기, 댓글 기능 해제 switch 2개 — Threads 공유 토글은 없음)
//                  상단 우측 <div role="button" tabindex="0">공유하기</div>
//   - 고지 팝업   : "이제 동영상 게시물이 릴스로 공유됩니다" + 파란 '확인' 버튼 — 2026-12-23 14:01 PC 실행 실패 스크린샷으로 확정.
//                  자르기 다이얼로그 위에 겹쳐 뜨며(자르기보다 먼저/나중 어느 순서든) 반드시 먼저 확인을 누르고 사라질 때까지 기다려야 한다.
const IG_NOTICE_RE_SRC = "이제 동영상 게시물이 릴스로 공유됩니다|동영상 게시물이 이제 릴스로|이제 릴스로 공유됩니다|동영상 게시물은 이제 릴스로|Video posts are now shared as reels";
async function igScreenState(page) {
  const res = await page
    .evaluate((noticeSrc) => {
      const isVis = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
      const noticeRe = new RegExp(noticeSrc, "i");
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter(isVis);
      const out = dialogs.map((d) => {
        const aria = norm(d.getAttribute("aria-label") || "");
        const headingEl = d.querySelector("h1, h2, h3, [role='heading']");
        const heading = norm(headingEl ? headingEl.innerText || headingEl.textContent : "");
        const text = norm(d.innerText || "").slice(0, 300);
        const buttons = [];
        for (const b of Array.from(d.querySelectorAll("button, [role='button']"))) {
          if (!isVis(b)) continue;
          const label = norm(b.innerText || b.getAttribute("aria-label") || "");
          if (!label) continue;
          const disabled = !!b.disabled || b.getAttribute("aria-disabled") === "true" || !!b.closest('[aria-disabled="true"], button[disabled]');
          buttons.push({ label: label.slice(0, 24), disabled });
        }
        const capEl = d.querySelector("[contenteditable='true'][role='textbox'], textarea");
        const hasCaption = !!(capEl && isVis(capEl));
        const notice = noticeRe.test(text) && !hasCaption;
        let stage = "other";
        if (/자르기/.test(aria) || heading === "자르기") stage = "crop";
        else if (/편집/.test(aria) || heading === "편집") stage = "edit";
        else if (hasCaption) stage = "caption";
        else if (notice) stage = "notice";
        else if (/사진과 동영상을|컴퓨터에서 선택|Select from computer|Drag photos/i.test(text)) stage = "upload";
        return { aria, heading, stage, notice, hasCaption, buttons: buttons.slice(0, 12), text: text.slice(0, 160) };
      });
      // 고지 팝업은 [role=dialog] 가 아닌 오버레이(div)로 뜰 수도 있어 본문 전체 텍스트로도 감지한다.
      const bodyText = norm(document.body ? document.body.innerText : "");
      const pageNotice = noticeRe.test(bodyText);
      // 본문 어디든 보이는 확인/OK 버튼(고지 팝업 전용) — 문서 전체에서 찾는다.
      const okRe = /^(확인|알겠습니다|OK|Got it|Continue|계속|계속하기)$/i;
      let okButtons = 0;
      for (const b of Array.from(document.querySelectorAll("button, [role='button']"))) {
        if (!isVis(b)) continue;
        if (b.disabled || b.getAttribute("aria-disabled") === "true") continue;
        const label = norm(b.innerText || b.getAttribute("aria-label") || "");
        if (okRe.test(label)) okButtons++;
      }
      return { count: out.length, dialogs: out, top: out.length ? out[out.length - 1] : null, pageNotice, okButtons };
    }, IG_NOTICE_RE_SRC)
    .catch(() => ({ count: 0, dialogs: [], top: null, pageNotice: false, okButtons: 0 }));
  return res || { count: 0, dialogs: [], top: null, pageNotice: false, okButtons: 0 };
}

function igStateDesc(top) {
  if (!top) return "다이얼로그 없음";
  const btns = (top.buttons || []).map((b) => (b.disabled ? b.label + "(비활성)" : b.label)).join(",");
  return top.stage + (top.aria ? " '" + top.aria + "'" : "") + (top.heading ? " / " + top.heading : "") + " / 버튼=" + (btns || "없음");
}

// 인스타그램 '새 게시물 만들기' 다이얼로그가 떠 있는지 (신버전: aria-label='새 게시물 만들기' + '사진과 동영상을 여기에 끌어다 놓으세요'/'컴퓨터에서 선택')
async function instagramCreateDialogOpen(page) {
  return await page
    .evaluate(() => {
      for (const d of Array.from(document.querySelectorAll('[role="dialog"]'))) {
        const r = d.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const cs = getComputedStyle(d);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
        const t = (d.innerText || "").replace(/\s+/g, " ");
        const isCreate =
          /새 게시물 만들기|게시물 만들기|사진과 동영상을|Create new post|Drag photos and videos|Select from computer|컴퓨터에서 선택/i.test(t) ||
          !!d.querySelector('input[type="file"]');
        if (isCreate) return true;
      }
      return false;
    })
    .catch(() => false);
}

// 인스타그램 생성 진입점 클릭: 구버전 '만들기' 버튼 → 신버전 좌측 '새로 만들기' 그룹(게시물/라이브 방송/광고)의 '게시물' 링크.
// 신버전 링크는 <a href="#" role="link"><svg aria-label="게시물"><title>게시물</title></svg></a> 라서 innerText/aria-label 이 비어 있다 → svg title/aria-label 로 이름을 읽는다.
async function clickInstagramCreateEntry(page) {
  const res = await page
    .evaluate(() => {
      const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      const clickEl = (el) => {
        try {
          el.scrollIntoView({ block: "center" });
        } catch (e) {}
        try {
          el.click();
        } catch (e) {}
      };
      const names = (el) => {
        const out = [];
        const al = el.getAttribute && (el.getAttribute("aria-label") || "");
        if (al) out.push(al);
        const tx = norm(el.innerText || el.textContent);
        if (tx) out.push(tx);
        for (const s of el.querySelectorAll ? Array.from(el.querySelectorAll("svg[aria-label], img[alt], title")) : []) {
          const v = s.getAttribute("aria-label") || s.getAttribute("alt") || s.getAttribute("title") || s.textContent || "";
          if (v) out.push(v);
        }
        return norm(out.join(" "));
      };
      // 1) 구버전: /create 링크
      for (const sel of ['a[href="/create/select/"]', 'a[href="/create/"]', 'a[href*="/create"]']) {
        for (const el of Array.from(document.querySelectorAll(sel))) {
          if (!vis(el)) continue;
          clickEl(el);
          return { clicked: true, how: "href", name: names(el).slice(0, 40) };
        }
      }
      // 2) aria-label 이 '새 게시물 만들기 / 만들기 / Create' 인 요소 (구버전·모의 테스트 포함)
      const ariaRe = /^(새 게시물 만들기|게시물 만들기|만들기|새로 만들기|Create|Create new post|New post)$/i;
      for (const el of Array.from(document.querySelectorAll("[aria-label], button, [role='button']"))) {
        if (!vis(el)) continue;
        const al = norm(el.getAttribute("aria-label") || "");
        if (al && ariaRe.test(al)) {
          clickEl(el);
          return { clicked: true, how: "aria", name: al };
        }
      }
      // 3) 신버전 좌측 메뉴: role=group('새로 만들기'/'Create') 안의 '게시물' 링크
      const groupLabel = (g) => {
        let t = g.getAttribute("aria-label") || "";
        for (const id of String(g.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)) {
          const n = document.getElementById(id);
          if (n) t += " " + (n.innerText || n.textContent || "");
        }
        t += " " + norm(g.innerText || "");
        return norm(t);
      };
      const postRe = /^(게시물|게시물 만들기|Post|Create|Create post|New post)$/i;
      for (const g of Array.from(document.querySelectorAll("[role='group']"))) {
        const gl = groupLabel(g);
        if (!/새로 만들기|만들기|Create/i.test(gl)) continue;
        // 3a) 그룹 안의 '게시물/Post' 아이콘(svg title/aria-label)을 품은 링크 — 실제 신버전 구조
        for (const s of Array.from(g.querySelectorAll("svg[aria-label], svg title"))) {
          const al = norm(s.getAttribute("aria-label") ? s.getAttribute("aria-label") : s.textContent);
          if (!/^(게시물|게시물 만들기|Post|Create post)$/i.test(al)) continue;
          const a = s.closest ? s.closest("a, [role='link'], button, [role='button']") : null;
          if (a && vis(a) && g.contains(a)) {
            clickEl(a);
            return { clicked: true, how: "group-svg", name: al };
          }
        }
        // 3b) 그룹 안 링크 중 이름이 정확히 '게시물/Post' 인 것 (텍스트 링크인 변형)
        for (const a of Array.from(g.querySelectorAll("a, button, [role='button']"))) {
          if (!vis(a)) continue;
          const nm = names(a);
          if (nm.length <= 20 && postRe.test(nm)) {
            clickEl(a);
            return { clicked: true, how: "group", name: nm };
          }
        }
      }
      // 4) 문서 어디든 보이는 '게시물' 아이콘을 품은 링크(좌측 레일)
      for (const s of Array.from(document.querySelectorAll("svg[aria-label]"))) {
        const al = norm(s.getAttribute("aria-label"));
        if (!/^(게시물|게시물 만들기|Post|Create post)$/i.test(al)) continue;
        const a = s.closest ? s.closest("a, [role='link'], button, [role='button']") : null;
        if (a && vis(a)) {
          clickEl(a);
          return { clicked: true, how: "svg", name: al };
        }
      }
      return { clicked: false };
    })
    .catch(() => null);
  return res || { clicked: false };
}

// 인스타그램 만들기 다이얼로그 열기. 실패해도 예외를 던지지 않고 {opened} 반환.
async function openInstagramCreate(page, log) {
  const L = log || (() => {});
  if (await instagramCreateDialogOpen(page)) return { opened: true, how: "already-open" };
  let c = await clickInstagramCreateEntry(page);
  if (c.clicked) {
    L("만들기 진입 클릭: " + c.how + (c.name ? " (" + c.name + ")" : ""));
  } else {
    // hover/클릭으로 펼쳐지는 '만들기' 버튼 변형
    const nav = await clickLabels(page, ["새로 만들기", "만들기", "Create"], { selectors: ["[aria-label]", "button", 'div[role="button"]', "a"], maxTextLen: 20 });
    if (nav.clicked) {
      L("만들기 버튼 클릭: " + nav.text);
      await sleep(T(800));
      c = await clickInstagramCreateEntry(page);
      if (c.clicked) L("만들기 진입 클릭(2차): " + c.how + (c.name ? " (" + c.name + ")" : ""));
    }
  }
  // 다이얼로그 대기. DOM click 으로 안 열리면 Playwright 네이티브 클릭으로 한 번 더 시도한다.
  let nativeTried = false;
  for (let i = 0; i < 16; i++) {
    await sleep(T(600));
    if (await instagramCreateDialogOpen(page)) return { opened: true, how: c.how || "clicked" };
    const fi = await findFileInputHandle(page, { preferDialog: true });
    if (fi) return { opened: true, how: c.how || "file-input" };
    if (!nativeTried && i >= 3) {
      nativeTried = true;
      try {
        const loc = page.locator('div[role="group"] a:has(svg[aria-label="게시물"]), a:has(svg[aria-label="게시물"]), svg[aria-label="게시물"]').first();
        if (await loc.count().catch(() => 0)) {
          L("만들기 링크 네이티브 클릭 재시도");
          await loc.click({ timeout: T(3000) }).catch(() => {});
        }
      } catch (e) {}
    }
  }
  return { opened: await instagramCreateDialogOpen(page), how: c.clicked ? c.how : "none" };
}

// 입력란에 줄바꿈 포함 텍스트를 입력한다. (키보드 입력 우선, 실패 시 입력 이벤트 폴백)
async function typeIntoField(page, selector, text) {
  const loc = page.locator(selector).first();
  if (!(await loc.count().catch(() => 0))) return { ok: false, err: "no-field" };
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  await loc.click({ timeout: T(5000) }).catch(async () => {
    try {
      await loc.focus();
    } catch (e) {}
  });
  await sleep(T(200));
  await page.keyboard.press("Control+A").catch(() => {});
  await page.keyboard.press("Backspace").catch(() => {});
  const lines = String(text).split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]) await page.keyboard.insertText(lines[i]);
    if (i < lines.length - 1) await page.keyboard.press("Shift+Enter");
  }
  await sleep(T(400));
  const readBack = async () =>
    loc
      .evaluate((el) => (el.tagName === "TEXTAREA" || el.tagName === "INPUT" ? String(el.value || "") : String(el.innerText || el.textContent || "")))
      .catch(() => "");
  const want = String(text).replace(/\s+/g, " ").trim();
  const probe = want.slice(0, Math.min(24, want.length));
  let got = (await readBack()).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (got && got.indexOf(probe) >= 0) return { ok: true, len: got.length, how: "keyboard" };
  // 폴백: 입력 이벤트 직접 발생
  try {
    await loc.evaluate((el, t) => {
      if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const d = Object.getOwnPropertyDescriptor(proto, "value");
        if (d && d.set) d.set.call(el, t);
        else el.value = t;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      }
      el.focus();
      try {
        document.execCommand("selectAll", false, null);
      } catch (e) {}
      try {
        document.execCommand("insertText", false, t);
      } catch (e) {}
    }, text);
  } catch (e) {}
  got = (await readBack()).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (got && got.indexOf(probe) >= 0) return { ok: true, len: got.length, how: "fallback" };
  return { ok: false, len: got.length, sample: got.slice(0, 80), want: probe };
}

// 특정 문구 근처의 스위치/체크박스를 원하는 상태(true=ON, false=OFF)로 만든다.
// 라벨-스위치 연결: (1) closest('label') → (2) 바로 옆 형제 → (3) 부모의 직계 자식 스위치가 1개일 때만 사용.
async function setNearbySwitch(page, patternSource, wantOn) {
  const SWITCH_HELPER = ({ patternSource, wantOn, probeOnly }) => {
    const re = new RegExp(patternSource, "i");
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility !== "hidden";
    };
    const stateOf = (sw) => (sw.checked === true ? true : sw.getAttribute("aria-checked") === "true" ? true : false);
    const SW_SEL = 'input[type="checkbox"], [role="switch"], [role="checkbox"]';
    const applyTo = (sw, via, label) => {
      const before = stateOf(sw);
      if (probeOnly) return { found: true, before, after: before, label: String(label || "").slice(0, 60), via };
      if (before !== wantOn) {
        try {
          sw.click();
        } catch (e) {}
        const after = stateOf(sw);
        return { found: true, changed: after !== before, before, after, label: String(label || "").slice(0, 60), via };
      }
      return { found: true, changed: false, before, after: before, label: String(label || "").slice(0, 60), via };
    };
    // (0) 실제 IG(2026-12-23): 스위치 자체에 aria-label — <input type="checkbox" role="switch" aria-label="AI 레이블 추가" aria-checked="false">
    //     라벨 표기가 '레이블' 이라 일반 라벨 문구만 보던 기존 패턴이 놓칠 수 있어 스위치 aria-label 을 먼저 본다.
    for (const sw of Array.from(document.querySelectorAll(SW_SEL))) {
      if (!vis(sw)) continue;
      const al = String(sw.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      if (al && re.test(al)) return applyTo(sw, "switch-aria", al);
    }
    const findSwitchFor = (el) => {
      const lab = el.closest ? el.closest("label") : null;
      if (lab && lab !== el) {
        const sw = lab.querySelector(SW_SEL) || (lab.control || null);
        if (sw) return sw;
      }
      if (el.matches && el.matches("label")) {
        const sw2 = el.querySelector(SW_SEL) || el.control || null;
        if (sw2) return sw2;
      }
      const sib = el.nextElementSibling;
      if (sib) {
        if (sib.matches && sib.matches(SW_SEL)) return sib;
        if (sib.querySelector) {
          const sw3 = sib.querySelector(SW_SEL);
          if (sw3) return sw3;
        }
      }
      const par = el.parentElement;
      if (par) {
        const sws = Array.from(par.querySelectorAll(SW_SEL)).filter((x) => {
          let p = x.parentElement;
          for (let d = 0; d < 2 && p; d++) {
            if (p === par) return true;
            p = p.parentElement;
          }
          return false;
        });
        if (sws.length === 1) return sws[0];
      }
      return null;
    };
    const nodes = Array.from(document.querySelectorAll("label, span, div, p, legend, h2, h3, strong"));
    const cands = [];
    for (const el of nodes) {
      if (!vis(el)) continue;
      const t = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
      if (!t || t.length > 120) continue;
      if (!re.test(t)) continue;
      const sw = findSwitchFor(el);
      if (!sw) continue;
      cands.push({ el, sw, len: t.length, isLabel: el.tagName === "LABEL" ? 0 : 1, text: t });
    }
    cands.sort((a, b) => a.len - b.len || a.isLabel - b.isLabel);
    if (!cands.length) return { found: false };
    const c = cands[0];
    const before = stateOf(c.sw);
    if (probeOnly) return { found: true, before, after: before, label: c.text.slice(0, 60) };
    if (before !== wantOn) {
      if (vis(c.sw)) {
        try {
          c.sw.click();
        } catch (e) {}
      } else {
        try {
          c.el.click();
        } catch (e) {}
      }
      const after = stateOf(c.sw);
      return { found: true, changed: after !== before, before, after, label: c.text.slice(0, 60) };
    }
    return { found: true, changed: false, before, after: before, label: c.text.slice(0, 60) };
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await page.evaluate(SWITCH_HELPER, { patternSource, wantOn, probeOnly: false }).catch(() => null);
    if (!res || !res.found) {
      if (attempt === 0) {
        await sleep(T(500));
        continue;
      }
      break;
    }
    if (res.after === wantOn) return wantOn ? "on" : "off";
    await sleep(T(300));
  }
  const chk = await page.evaluate(SWITCH_HELPER, { patternSource, wantOn, probeOnly: true }).catch(() => null);
  if (!chk || !chk.found) return "not-found";
  return chk.after === true ? "on" : "off";
}

function countHrefs(page, regexSource) {
  return page
    .evaluate((src) => {
      const re = new RegExp(src);
      const out = [];
      for (const a of Array.from(document.querySelectorAll("a[href]"))) {
        const h = a.getAttribute("href") || "";
        if (re.test(h)) out.push(h);
      }
      return Array.from(new Set(out));
    }, regexSource)
    .catch(() => []);
}

async function latestUrlFromProfile(context, platform) {
  const page = await context.newPage();
  try {
    const target = platform === "ig" ? URLS.ig.reels : platform === "threads" ? URLS.threads.profile : URLS.x.profile;
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: T(45000) }).catch(() => {});
    await sleep(T(2500));
    const src = platform === "ig" ? "\\/(reel|p)\\/[A-Za-z0-9_-]+" : platform === "threads" ? "\\/post\\/[A-Za-z0-9_-]+" : "\\/status\\/\\d+";
    const hrefs = await countHrefs(page, src);
    if (!hrefs.length) return "";
    try {
      return new URL(hrefs[0], target).href;
    } catch (e) {
      return "";
    }
  } finally {
    await page.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ 인스타그램 릴스

async function publishInstagram(context, page, item, caption, videoPath) {
  const log = (m) => event("IG", m);
  const DLG = '[role="dialog"]';
  await gotoPlatformHome(page, "ig");
  const cap0 = await detectCaptcha(page, "ig");
  if (cap0) throw new StageError("captcha", "CAPTCHA_DETECTED: 인스타그램 보안 확인 화면이 감지되어 중단했습니다(" + cap0 + "). PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);

  // 1) 만들기 화면 열기 — input[type=file] 이 이미 있으면 바로, 없으면 좌측 메뉴 '만들기 → 게시물'(신버전: '새로 만들기' 그룹) 클릭
  let fileInput = await findFileInputHandle(page, { preferDialog: true });
  if (!fileInput) {
    const opened = await openInstagramCreate(page, log);
    if (!opened.opened) log("만들기 화면이 열리지 않음 (how=" + opened.how + ")");
    // 구버전 다이얼로그의 '릴스' 탭(있을 때만, 다이얼로그 안에서)
    await clickLabels(page, ["^릴스$", "^Reel$", "^Reels$"], { selectors: ["button", 'div[role="button"]', '[role="tab"]', "span", "div"], scopeSelector: DLG }).catch(() => {});
    await sleep(T(800));
    for (let i = 0; i < 12 && !fileInput; i++) {
      fileInput = await findFileInputHandle(page, { preferDialog: true });
      if (!fileInput) await sleep(T(1000));
    }
  }
  // 2) 영상 선택 — 숨김 input[type=file] 에 직접 넣거나, 없으면 filechooser('컴퓨터에서 선택' 버튼) 로 폴백
  let attached = { ok: false, how: "none" };
  if (fileInput) {
    await fileInput.setInputFiles(videoPath);
    attached = { ok: true, how: "input" };
  } else {
    attached = await attachVideoFile(page, videoPath, {
      scopeSelector: DLG,
      choosePatterns: ["컴퓨터에서 선택", "Select from computer", "파일 선택", "Choose file", "파일 업로드", "Upload from computer"],
    });
  }
  if (!attached.ok) throw new StageError("ig", "인스타그램 만들기 화면에서 파일 선택 입력(input[type=file])을 찾지 못했습니다. 웹 UI가 바뀌었을 수 있습니다.", EXIT.ERROR);
  log("영상 선택됨(" + attached.how + "): " + path.basename(videoPath));
  await sleep(T(2500));

  // 3) 자르기 → 편집 → 캡션(새 릴스) 단계 전환 — 시간 기준 대기(기본 180초…15MB 영상 처리 지연 대비).
  //    실제 IG DOM(2026-12-23 원격 브라우저 실측):
  //      영상 첨부 직후 ~6초간 '새 게시물 만들기' 업로드 대기 화면(버튼: 컴퓨터에서 선택)
  //      → 자르기 (aria-label="자르기", h1 자르기, 상단 우측 <div role="button" tabindex="0">다음</div>)
  //      → 편집   (aria-label="편집", h1 편집, <div role="button" tabindex="0">다음</div>)
  //      → 새 릴스 (aria-label="새 게시물 만들기", h1 "새 릴스", 캡션 div[contenteditable=true][role=textbox][aria-label="캡션 추가..."])
  //    단계 버튼은 '맨 위 보이는 다이얼로그' 안의 활성화된 것만 누르고(aria-disabled=true 는 건너뜀=활성화 대기),
  //    화면이 바뀔 때마다 로그를 남긴다.
  //    ★ 최우선: '이제 동영상 게시물이 릴스로 공유됩니다' 고지 팝업(+ 파란색 '확인' 버튼)이 자르기 화면 위에 겹쳐 뜬다
  //      (2026-12-23 14:01 실패 스크린샷으로 확정 — 이 팝업을 못 누르면 자르기 '다음'이 영원히 진행되지 않는다).
  //      다이얼로그의 role/순서와 무관하게 본문 전체에서 문구를 찾고, 문서 전체에서 보이는 '확인' 버튼을 누른 뒤
  //      문구가 사라질 때까지 기다린다(사라질 때까지 다음 버튼은 누르지 않는다).
  let field = null;
  const stepDeadline = Date.now() + T(180000);
  const stageTrail = [];
  let lastSig = "";
  let nextWaitLogAt = 0;
  let noticeClicks = 0;
  while (Date.now() < stepDeadline) {
    field = await findField(page, "ig");
    if (field) break;
    const state = await igScreenState(page);
    const top = state.top;
    const sig = (state.pageNotice ? "NOTICE!|" : "") + (top ? top.stage + "|" + (top.aria || "") + "|" + (top.buttons || []).map((b) => b.label + (b.disabled ? "(d)" : "")).join(",") : "none");
    if (sig !== lastSig) {
      lastSig = sig;
      const desc = (state.pageNotice && !(top && top.stage === "notice") ? "고지팝업(문서) / " : "") + igStateDesc(top);
      stageTrail.push(desc);
      log("화면: " + desc);
      nextWaitLogAt = Date.now() + T(20000);
    } else if (Date.now() >= nextWaitLogAt) {
      nextWaitLogAt = Date.now() + T(20000);
      log("대기 중… 화면: " + igStateDesc(top));
    }
    // ---- 1순위: 고지 팝업 확인 ----
    if (state.pageNotice || (top && top.notice)) {
      // 문서 전체에서 보이는 '확인' 버튼 탐색(다이얼로그가 자르기보다 먼저든 나중이든, role=dialog 가 아니든 상관없이)
      let ok = await clickLabels(page, ["^확인$", "^알겠습니다$", "^OK$", "^Got it$", "^Continue$", "^계속$", "^계속하기$"], { selectors: ["button", 'div[role="button"]', '[role="button"]'], maxTextLen: 24 });
      if (!ok.clicked) {
        ok = await clickLabels(page, ["^확인$", "^알겠습니다$", "^OK$", "^Got it$", "^Continue$", "^계속$", "^계속하기$"], { selectors: ["span", "div"], maxTextLen: 12 });
      }
      if (ok.clicked) {
        noticeClicks++;
        log("고지 팝업 확인 클릭: " + ok.text);
        // 문구가 사라질 때까지 확인(최대 15초). 아직 남아 있으면 다음 루프에서 다시 누른다.
        const untilGone = Date.now() + T(15000);
        let gone = false;
        while (Date.now() < untilGone) {
          await sleep(T(400));
          const st2 = await igScreenState(page);
          if (!st2.pageNotice) {
            gone = true;
            break;
          }
        }
        if (gone) log("고지 팝업 사라짐 — 단계 진행 계속");
        else log("고지 팝업이 아직 보임 — 확인 버튼 다시 시도(누적 " + noticeClicks + "회)");
      } else {
        if (!state.okButtons) log("고지 문구는 보이는데 보이는 '확인' 버튼이 없습니다 — 대기 후 재시도");
        await sleep(T(600));
      }
      continue;
    }
    // ---- 2순위: 자르기/편집 '다음' → 캡션 화면 ----
    const next = await clickLabels(page, ["^다음$", "^Next$", "^확인$", "^OK$", "^Continue$"], { selectors: ["button", 'div[role="button"]', '[role="button"]'], maxTextLen: 20, scopeVisibleDialog: true });
    if (next.clicked) {
      log("단계 버튼 클릭: " + next.text + (top ? " (" + top.stage + ")" : ""));
      // 화면이 실제로 넘어갈 때까지(또는 캡션 입력란이 보일 때까지) 최대 8초 지켜본다. 안 넘어가면 다음 루프에서 다시 누른다.
      const prevSig = lastSig;
      const until = Date.now() + T(8000);
      let moved = false;
      while (Date.now() < until) {
        await sleep(T(300));
        if (await findField(page, "ig")) {
          moved = true;
          break;
        }
        const s2 = await igScreenState(page);
        const sig2 = (s2.pageNotice ? "NOTICE!|" : "") + (s2.top ? s2.top.stage + "|" + (s2.top.aria || "") + "|" + (s2.top.buttons || []).map((b) => b.label + (b.disabled ? "(d)" : "")).join(",") : "none");
        if (sig2 !== prevSig) {
          moved = true;
          break;
        }
      }
      if (!moved) log("화면 전환 대기 중(클릭 후 8초 경과)");
    } else {
      await sleep(T(700));
    }
  }
  if (!field) {
    const last = stageTrail.length ? stageTrail.slice(-4).join(" → ") : "없음";
    throw new StageError("ig", "인스타그램 캡션 입력란을 찾지 못했습니다 (마지막 화면: " + last + "). 업로드 처리 지연 또는 UI 변경.", EXIT.ERROR);
  }

  // 캡션 화면이 열릴 때 고지 팝업이 남아 있으면 여기서도 한 번 더 정리(팝업이 입력을 가로막지 않게)
  for (let i = 0; i < 8; i++) {
    const st = await igScreenState(page);
    if (!st.pageNotice) break;
    const ok = await clickLabels(page, ["^확인$", "^알겠습니다$", "^OK$", "^Got it$", "^Continue$", "^계속$", "^계속하기$"], { selectors: ["button", 'div[role="button"]', '[role="button"]'], maxTextLen: 24 });
    if (ok.clicked) log("고지 팝업 확인 클릭(캡션 화면): " + ok.text);
    await sleep(T(500));
  }

  const filled = await typeIntoField(page, field.selector, caption);
  if (!filled.ok) log("캡션 입력 검증 실패 — 계속 진행: " + JSON.stringify(filled));
  else log("캡션 입력 완료 (" + filled.len + "자, " + filled.how + ")");
  await sleep(T(500));

  // 고급 설정/라벨: AI 생성 라벨 ON 시도 / Threads 자동 동시공유 OFF 시도
  //  실제 IG(2026-12-23): 'AI 레이블 추가' 스위치는 캡션 화면에 바로 보이고(<input type="checkbox" role="switch" aria-label="AI 레이블 추가" aria-checked="false">),
  //  '고급 설정' 아코디언 안에는 '이 게시물의 좋아요 수 및 조회수 숨기기'·'댓글 기능 해제' 두 스위치뿐 — Threads 공유 토글은 없다.
  let aiLabel = "not-tried";
  let threadsShare = "not-tried";
  try {
    const adv = await clickLabels(page, ["고급 설정", "Advanced settings"], { selectors: ["button", 'div[role="button"]'], contains: true, maxTextLen: 40, scopeVisibleDialog: true });
    if (adv.clicked) await sleep(T(1200));
    aiLabel = await setNearbySwitch(page, "AI\\s*(로\\s*)?(생성|레이블|라벨|콘텐츠|정보|표시)|AI-generated|AI generated|AI info|label.{0,6}AI", true);
    threadsShare = await setNearbySwitch(page, "Threads", false);
    if (aiLabel === "not-found") {
      event("WARN", "인스타그램 AI 생성 라벨 토글을 찾지 못했습니다 — 캡션의 '* AI 생성 영상' 표기는 그대로 유지됩니다.");
    }
    if (threadsShare === "still-on") {
      event("WARN", "인스타그램 'Threads에 공유' 토글을 끄지 못했습니다 — 스레드 중복 게시 여부를 앱에서 확인해 주세요.");
    } else if (threadsShare === "not-found") {
      log("Threads 동시 공유 토글 없음(현재 IG 캡션 화면에는 해당 토글이 없음 — 끌 것도 없음).");
    }
    log("고급 설정 결과: AI 라벨=" + aiLabel + " / Threads 공유=" + threadsShare);
    // 고급 설정 아코디언을 다시 접기(구버전 UI처럼 '뒤로' 버튼이 있을 때만 동작 — 없으면 무시)
    await clickLabels(page, ["^뒤로$", "^Back$"], { selectors: ["button", 'div[role="button"]', "span"], maxTextLen: 20, scopeVisibleDialog: true }).catch(() => {});
    await sleep(T(500));
  } catch (e) {
    log("고급 설정 처리 중 오류(무시하고 계속): " + shortErr(e));
  }

  // 공유 버튼 (실제 IG: 상단 우측 <div role="button" tabindex="0">공유하기</div> — 아코디언 헤더 '공유' 보다 작은 요소라 '공유하기'가 선택된다)
  let shared = await clickLabels(page, ["^공유$", "^공유하기$", "^Share$", "^게시$", "^Post$"], { selectors: ["button", 'div[role="button"]'], maxTextLen: 20, scopeVisibleDialog: true });
  if (!shared.clicked) {
    // 고급 설정이 열려 공유 버튼이 가려졌을 수 있어 한 번 더 시도
    await clickLabels(page, ["^뒤로$", "^Back$"], { selectors: ["button", 'div[role="button"]', "span"], maxTextLen: 20, scopeVisibleDialog: true }).catch(() => {});
    await sleep(T(600));
    shared = await clickLabels(page, ["^공유$", "^공유하기$", "^Share$", "^게시$", "^Post$"], { selectors: ["button", 'div[role="button"]'], maxTextLen: 20, scopeVisibleDialog: true });
  }
  if (!shared.clicked) throw new StageError("ig", "인스타그램 '공유' 버튼을 찾지 못했습니다.", EXIT.ERROR);
  log("공유 버튼 클릭: " + (shared.text || ""));

  // 확인 대기
  let confirmed = false;
  let url = "";
  const deadline = Date.now() + T(70000);
  while (Date.now() < deadline) {
    await sleep(T(1500));
    const s = await page
      .evaluate(() => {
        const txt = (document.body && document.body.innerText) || "";
        const dlg = document.querySelector('[role="dialog"]');
        const links = [];
        if (dlg) {
          for (const a of Array.from(dlg.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]'))) {
            const rr = a.getBoundingClientRect();
            const cs2 = getComputedStyle(a);
            if (rr.width < 1 || rr.height < 1 || cs2.display === "none" || cs2.visibility === "hidden") continue;
            links.push(a.getAttribute("href") || "");
          }
        }
        return { txt: txt.slice(0, 4000), links };
      })
      .catch(() => ({ txt: "", links: [] }));
    const bad = s.txt.match(/문제가 발생했습니다|다시 시도해 주세요|Something went wrong|Try again/i);
    if (bad) throw new StageError("ig", "인스타그램 공유 오류 메시지: " + bad[0], EXIT.ERROR);
    if (/게시물이 공유되었습니다|공유되었습니다|릴스가 공유|Your post has been shared|Post shared|Shared successfully/i.test(s.txt)) confirmed = true;
    for (const l of s.links) {
      const m = l.match(/\/(reel|p)\/([A-Za-z0-9_-]+)/);
      if (m) {
        confirmed = true;
        url = new URL("/" + m[1] + "/" + m[2] + "/", URLS.ig.home).href;
        break;
      }
    }
    const u = page.url();
    const mu = u.match(/\/(reel|p)\/([A-Za-z0-9_-]+)/);
    if (mu) {
      confirmed = true;
      if (!url) url = new URL("/" + mu[1] + "/" + mu[2] + "/", URLS.ig.home).href;
    }
    if (confirmed) break;
  }
  if (!confirmed) {
    throw new StageError("unconfirmed", "UNCONFIRMED: 인스타그램 '공유' 버튼은 눌렀지만 공유 완료 확인을 못 했습니다. 중복 방지를 위해 자동 재시도는 막습니다. 앱에서 게시 여부를 확인해 주세요.", EXIT.UNCONFIRMED);
  }
  if (!url) url = await latestUrlFromProfile(context, "ig");
  if (!url) url = URLS.ig.profile;
  return { url, extra: { aiLabel, threadsShare } };
}

// ------------------------------------------------------------------ 스레드

async function publishThreads(context, page, item, caption, videoPath) {
  const log = (m) => event("THREADS", m);
  await gotoPlatformHome(page, "threads");
  const cap0 = await detectCaptcha(page, "threads");
  if (cap0) throw new StageError("captcha", "CAPTCHA_DETECTED: 스레드 보안 확인 화면이 감지되어 중단했습니다(" + cap0 + "). PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);

  // 컴포저 열기: 좌측 '새로운 스레드' 버튼(신버전 다이얼로그) → 없으면 인라인 컴포저/'새 스레드 시작' 등
  let field = await findField(page, "threads");
  if (!field) {
    const exact = await clickLabels(page, ["새로운 스레드", "새 스레드", "새 스레드 시작", "Create new thread", "New thread", "Start a thread"], {
      selectors: ["button", 'div[role="button"]', '[role="button"]', '[data-pressable-container="true"]', "a", "span"],
      maxTextLen: 70,
    });
    if (exact.clicked) log("컴포저 열기 클릭: " + exact.text);
    if (!exact.clicked) {
      const opened = await clickLabels(page, ["Start a thread", "새 스레드 시작", "새 스레드", "무슨 일이 일어나고 있나요", "What's new", "새로운 소식을 공유해보세요", "텍스트 필드가 비어 있습니다", "새로운 스레드"], { selectors: ["button", 'div[role="button"]', '[role="button"]', '[data-pressable-container="true"]', "span", "div", "a"], contains: true, maxTextLen: 70 });
      if (!opened.clicked) log("컴포저 버튼 자동 감지 실패 — 입력란 재탐색");
      else log("컴포저 열기 클릭: " + opened.text);
    }
    await sleep(T(1500));
    for (let i = 0; i < 10 && !field; i++) {
      field = await findField(page, "threads");
      if (!field) await sleep(T(1000));
    }
  }
  if (!field) throw new StageError("threads", "스레드 작성 입력란을 찾지 못했습니다.", EXIT.ERROR);

  const filled = await typeIntoField(page, field.selector, caption);
  if (!filled.ok) log("캡션 입력 검증 실패 — 계속 진행: " + JSON.stringify(filled));
  else log("캡션 입력 완료 (" + filled.len + "자, " + filled.how + ")");
  await sleep(T(500));

  // 영상 첨부 — 다이얼로그 안 input[type=file] 우선, 없으면 '미디어 첨부' 아이콘/버튼 + filechooser
  const attached = await attachVideoFile(page, videoPath, {
    scopeSelector: '[role="dialog"]',
    iconRe: "^(미디어\\s*첨부|Add media|Attach media|Media|사진\\s*또는\\s*동영상|동영상 추가)$",
    choosePatterns: ["첨부", "Attach", "Add media", "미디어 추가", "사진 또는 동영상", "동영상 추가", "Media"],
  });
  if (!attached.ok) throw new StageError("threads", "스레드 첨부 파일 입력(input[type=file])을 찾지 못했습니다. (첨부 버튼을 못 찾았거나 UI 변경)", EXIT.ERROR);
  log("영상 선택됨(" + attached.how + "): " + path.basename(videoPath));
  await sleep(T(2000));

  // 게시 버튼 활성화까지 대기 (영상 처리 시간). 다이얼로그 안의 '게시'만 누른다(홈 인라인 컴포저 '게시' 오클릭 방지).
  const clickPost = async () =>
    (
      await clickLabels(page, ["^게시$", "^게시하기$", "^Post$", "^올리기$"], { selectors: ["button", 'div[role="button"]', '[role="button"]', "span"], maxTextLen: 20, scopeSelector: '[role="dialog"]', scopeFallback: true })
    ).clicked;
  let posted = false;
  const deadline = Date.now() + T(120000);
  while (Date.now() < deadline) {
    const ready = await page
      .evaluate(() => {
        const pbs = Array.from(document.querySelectorAll('[role="progressbar"]'));
        return !pbs.some((el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return false;
          const cs = getComputedStyle(el);
          return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        });
      })
      .catch(() => true);
    if (ready) {
      const clicked = await clickPost();
      if (clicked) {
        posted = true;
        break;
      }
    }
    await sleep(T(2000));
  }
  if (!posted) throw new StageError("threads", "스레드 '게시' 버튼을 누르지 못했습니다(영상 처리 지연 또는 버튼명 상이).", EXIT.ERROR);
  log("게시 버튼 클릭");

  // 확인 대기: 컴포저가 닫히거나 성공 문구
  let confirmed = false;
  const deadline2 = Date.now() + T(60000);
  while (Date.now() < deadline2) {
    await sleep(T(1500));
    const s = await page
      .evaluate(() => {
        const txt = (document.body && document.body.innerText) || "";
        const dlg = document.querySelector('[role="dialog"]');
        const fld = document.querySelector("[data-sai-fld]");
        return { txt: txt.slice(0, 3000), dialogOpen: !!dlg, fieldStill: !!fld && fld.getBoundingClientRect().width > 0 };
      })
      .catch(() => ({ txt: "", dialogOpen: false, fieldStill: false }));
    const bad = s.txt.match(/문제가 발생했습니다|다시 시도|Something went wrong|Try again/i);
    if (bad) throw new StageError("threads", "스레드 게시 오류 메시지: " + bad[0], EXIT.ERROR);
    if (/게시물이 게시되었습니다|게시되었습니다|Your thread was posted|Thread posted|게시물을 게시했어요/i.test(s.txt)) {
      confirmed = true;
      break;
    }
    if (!s.dialogOpen && !s.fieldStill) {
      // 컴포저가 닫혔으면 프로필에서 새 글을 확인한다
      confirmed = true;
      break;
    }
  }
  if (!confirmed) {
    throw new StageError("unconfirmed", "UNCONFIRMED: 스레드 '게시' 버튼은 눌렀지만 게시 완료 확인을 못 했습니다. 중복 방지를 위해 자동 재시도는 막습니다. 앱에서 게시 여부를 확인해 주세요.", EXIT.UNCONFIRMED);
  }
  let url = await latestUrlFromProfile(context, "threads");
  if (!url) url = URLS.threads.profile;
  return { url };
}

// ------------------------------------------------------------------ X

async function publishX(context, page, item, caption, videoPath) {
  const log = (m) => event("X", m);
  const DLG = '[role="dialog"]';
  await gotoPlatformHome(page, "x");
  const cap0 = await detectCaptcha(page, "x");
  if (cap0) throw new StageError("captcha", "CAPTCHA_DETECTED: X 보안 확인 화면이 감지되어 중단했습니다(" + cap0 + "). PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);

  // 컴포저 열기: 좌측 '게시하기/Post' 버튼 클릭(→ /compose/post 다이얼로그) → 모달이 안 열리면 /compose/post 로 직접 이동.
  // (홈 타임라인에도 인라인 컴포저(tweetTextarea_0/fileInput)가 있어, 모달이 열렸는지 먼저 확인한다)
  const composeOpen = async () =>
    await page
      .evaluate(() => {
        for (const d of Array.from(document.querySelectorAll('[role="dialog"]'))) {
          const r = d.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          const cs = getComputedStyle(d);
          if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
          if (d.querySelector('[data-testid^="tweetTextarea_"]') || d.querySelector('input[data-testid="fileInput"]')) return true;
        }
        return false;
      })
      .catch(() => false);
  if (!(await composeOpen())) {
    const c = await clickLabels(page, ["^게시하기$", "^Post$", "^Post a post$", "^새 게시물$", "^Create post$"], {
      selectors: ['a[data-testid="SideNav_NewTweet_Button"]', 'a[href="/compose/post"]', "[aria-label='Post']", "[aria-label='게시하기']", "a", "button", 'div[role="button"]'],
      maxTextLen: 30,
    });
    if (c.clicked) log("좌측 게시 버튼 클릭: " + c.text);
    await sleep(T(1200));
    for (let i = 0; i < 10 && !(await composeOpen()); i++) await sleep(T(500));
  }
  if (!(await composeOpen())) {
    await page.goto(URLS.x.compose, { waitUntil: "domcontentloaded", timeout: T(45000) }).catch(() => {});
    await sleep(T(2000));
    for (let i = 0; i < 10 && !(await composeOpen()); i++) await sleep(T(500));
  }
  let fileInput = await findFileInputHandle(page, { preferTestId: "fileInput" });
  if (!fileInput) {
    await clickLabels(page, ["미디어", "Media", "Add photos or video", "사진 또는 동영상 추가"], { selectors: ["button", 'div[role="button"]', "[aria-label]", "span"], contains: true, maxTextLen: 40, scopeSelector: DLG, scopeFallback: true });
    await sleep(T(1200));
    fileInput = await findFileInputHandle(page, { preferTestId: "fileInput" });
  }

  let field = await findField(page, "x");
  for (let i = 0; i < 10 && !field; i++) {
    await sleep(T(1000));
    field = await findField(page, "x");
  }
  if (!field) throw new StageError("x", "X 게시물 텍스트 입력란을 찾지 못했습니다.", EXIT.ERROR);

  let attached = { ok: false, how: "none" };
  if (fileInput) {
    await fileInput.setInputFiles(videoPath);
    attached = { ok: true, how: "input" };
  } else {
    attached = await attachVideoFile(page, videoPath, {
      preferTestId: "fileInput",
      scopeSelector: DLG,
      iconRe: "^(Add photos or video|미디어|Media)$",
      choosePatterns: ["Add photos or video", "사진 또는 동영상 추가", "미디어", "Media"],
    });
  }
  if (!attached.ok) throw new StageError("x", "X 컴포저에서 파일 입력(input[data-testid=fileInput])을 찾지 못했습니다.", EXIT.ERROR);
  log("영상 선택됨(" + attached.how + "): " + path.basename(videoPath));
  await sleep(T(1000));

  const filled = await typeIntoField(page, field.selector, caption);
  if (!filled.ok) log("캡션 입력 검증 실패 — 계속 진행: " + JSON.stringify(filled));
  else log("캡션 입력 완료 (" + filled.len + "자, " + filled.how + ")");
  await sleep(T(500));

  const beforeHrefs = await countHrefs(page, "\\/status\\/\\d+");

  // ★ 2026-12-23 타임아웃 원인(원격 브라우저 실측, x.com/compose/post):
  //   X 컴포저 다이얼로그에는 늘 보이는 [role=progressbar] 두 개가 X 기본 UI 로 박혀 있다.
  //     (1) 상단 로딩바 <div role="progressbar" aria-valuenow="0"><div data-testid="progressBar-bar" style="width:0%"></div></div> (600×3px)
  //     (2) 글자수 카운트 링 <div data-testid="countdown-circle"><div role="progressbar">…</div></div> (20×20px)
  //   예전처럼 "보이는 [role=progressbar] 가 없으면 준비 완료" 로 판정하면 이 둘 때문에 영원히 ready=false → Post 버튼을
  //   한 번도 누르지 못하고 타임아웃(2026-12-23 14:37 실제 실패). 그래서 준비 여부는 Post 버튼 자체의 disabled/aria-disabled,
  //   미디어 전용 진행 표시('Preparing media…' 등 — 상단 바·카운트 링 제외), 첨부 영상 존재로 판정한다.
  //   probeXComposer(false) = 상태 읽기 전용, probeXComposer(true) = 위 조건을 다시 확인한 뒤에만 클릭(원자적).
  const probeXComposer = async (doClick) =>
    page
      .evaluate((doClick) => {
        const isVis = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return false;
          const cs = getComputedStyle(el);
          return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        };
        const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
        // 컴포저 다이얼로그: 보이는 [role=dialog] 중 tweetButton/tweetTextarea/fileInput 을 품은 맨 위(문서 순서상 마지막) 것.
        // (X 는 숨은 role=dialog(height 0)를 앞에 두는 경우가 있어 높이/가시성을 확인하고, 마지막 하나를 고른다)
        let root = null;
        const dlgs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVis);
        for (let i = dlgs.length - 1; i >= 0; i--) {
          const d = dlgs[i];
          if (d.querySelector('[data-testid="tweetButton"], [data-testid^="tweetTextarea_"], input[data-testid="fileInput"]')) {
            root = d;
            break;
          }
        }
        if (!root) {
          // 폴백: role=dialog 없이 /compose/post 페이지에 컴포저가 바로 있는 단순 DOM(구형 모의 테스트·변형 UI)
          const direct = document.querySelector('button[data-testid="tweetButton"], [data-testid="tweetButton"]');
          if (direct && isVis(direct)) root = document;
        }
        if (!root) return { dialog: false, btn: null, mediaCount: 0, busy: [], err: "", status: "" };
        const btn =
          Array.from(root.querySelectorAll('button[data-testid="tweetButton"], [data-testid="tweetButton"], [data-testid="tweetButtonInline"]')).find(isVis) || null;
        const btnInfo = btn
          ? {
              testid: btn.getAttribute("data-testid") || "",
              text: norm(btn.innerText || btn.getAttribute("aria-label")).slice(0, 40),
              disabled: !!btn.disabled || btn.getAttribute("aria-disabled") === "true",
            }
          : null;
        const txt = norm(root.innerText || "");
        const hasVisibleVideo = Array.from(root.querySelectorAll("video")).some(isVis);
        const removeBtn = root.querySelector('button[aria-label="Remove media"], button[aria-label="미디어 제거"]');
        const mediaCount = hasVisibleVideo || (removeBtn && isVis(removeBtn)) || /\.[A-Za-z0-9]{2,5}\s*:\s*Ready/i.test(txt) ? 1 : 0;
        // 미디어 처리 중 표시만 골라낸다 — X 기본 UI 인 상단 로딩바(progressBar-bar)와 글자수 카운트 링(countdown-circle)은 제외
        const busy = [];
        for (const p of Array.from(root.querySelectorAll('[role="progressbar"]'))) {
          if (!isVis(p)) continue;
          if (p.querySelector('[data-testid="progressBar-bar"]')) continue;
          if (p.closest('[data-testid="countdown-circle"]')) continue;
          const label = norm(p.getAttribute("aria-label") || p.getAttribute("data-testid") || "");
          if (/preparing media|uploading|processing|업로드|처리 중|준비 중/i.test(label)) busy.push(label || "media");
          else if (p.getBoundingClientRect().width <= 64) busy.push(label || "media-progress");
        }
        const em = txt.match(/(?:Some of your media failed to upload|media failed to upload|could not upload|couldn't upload|could not be uploaded|could not be processed|unsupported media|파일을 업로드하지 못했습니다|미디어[^ ]* 실패)/i);
        const sm = txt.match(/(?:[^\s]+\.(?:mp4|mov):\s*[A-Za-z가-힣]+|Preparing media\.{0,3}|Uploading|Processing)/);
        const state = { dialog: true, btn: btnInfo, mediaCount, busy: Array.from(new Set(busy)), err: em ? em[0] : "", status: sm ? sm[0].slice(0, 60) : "" };
        if (!doClick) return state;
        if (!btn || !btnInfo) return Object.assign(state, { clicked: false, reason: "button-not-found" });
        if (!/^(게시|게시하기|Post|올리기)$/.test(btnInfo.text)) return Object.assign(state, { clicked: false, reason: "label:" + btnInfo.text });
        if (btnInfo.disabled) return Object.assign(state, { clicked: false, reason: "disabled" });
        try {
          btn.scrollIntoView({ block: "center" });
        } catch (e) {}
        btn.click();
        return Object.assign(state, { clicked: true });
      }, !!doClick)
      .catch(() => null);

  let posted = false;
  let lastLog = "";
  let readyNoMedia = 0;
  const deadline = Date.now() + T(180000);
  while (Date.now() < deadline) {
    const st = await probeXComposer(false);
    if (!st) {
      await sleep(T(1500));
      continue;
    }
    if (st.err) throw new StageError("x", "X 미디어 업로드 오류: " + st.err, EXIT.ERROR);
    if (!st.dialog) {
      await sleep(T(1000));
      continue;
    }
    const desc = st.btn ? (st.btn.disabled ? "Post 버튼 비활성(disabled)" : "Post 버튼 활성") : "Post 버튼 미발견";
    const line = desc + (st.busy.length ? " · 미디어 처리 중(" + st.busy.join(",") + ")" : "") + (st.status ? " · " + st.status : "") + " · 첨부 미디어 " + st.mediaCount + "개";
    if (line !== lastLog) {
      log("대기: " + line);
      lastLog = line;
    }
    if (st.btn && !st.btn.disabled && st.busy.length === 0) {
      if (st.mediaCount < 1) {
        // 렌더 타이밍 한 번으로 단정하지 않고 연속 2회 확인되면 중단(영상 없는 텍스트만 게시되는 것 방지)
        readyNoMedia += 1;
        if (readyNoMedia >= 2) {
          throw new StageError("x", "X 컴포저에서 첨부 영상이 사라졌습니다(업로드 실패 가능). 영상 없는 텍스트만 게시되는 것을 막기 위해 중단합니다.", EXIT.ERROR);
        }
        await sleep(T(1500));
        continue;
      }
      readyNoMedia = 0;
      const c = await probeXComposer(true);
      if (c && c.clicked) {
        posted = true;
        break;
      }
      if (c && c.reason) log("게시 클릭 보류: " + c.reason);
    }
    await sleep(T(1500));
  }
  if (!posted) throw new StageError("x", "X '게시' 버튼을 누르지 못했습니다(180초 안에 활성화되지 않음: " + (lastLog || "컴포저 상태 미확인") + ").", EXIT.ERROR);
  log("게시 버튼 클릭");

  let confirmed = false;
  let url = "";
  const deadline2 = Date.now() + T(60000);
  while (Date.now() < deadline2) {
    await sleep(T(1500));
    const txt = await page
      .evaluate(() => (document.body && document.body.innerText) || "")
      .catch(() => "");
    const bad = txt.match(/문제가 발생했습니다|다시 시도해 주세요|Something went wrong|Try again/i);
    if (bad) throw new StageError("x", "X 게시 오류 메시지: " + bad[0], EXIT.ERROR);
    const hrefs = await countHrefs(page, "\\/status\\/\\d+");
    const fresh = hrefs.find((h) => beforeHrefs.indexOf(h) < 0);
    if (fresh) {
      confirmed = true;
      try {
        url = new URL(fresh, URLS.x.home).href;
      } catch (e) {}
      break;
    }
    if (/게시물이 전송되었습니다|Your post was sent|게시물이 게시되었습니다|Post sent/i.test(txt)) {
      confirmed = true;
      break;
    }
    const mu = page.url().match(/\/([A-Za-z0-9_]{2,30})\/status\/(\d+)/);
    if (mu) {
      confirmed = true;
      url = "https://x.com/" + mu[1] + "/status/" + mu[2];
      break;
    }
  }
  if (!confirmed) {
    throw new StageError("unconfirmed", "UNCONFIRMED: X '게시' 버튼은 눌렀지만 전송 완료 확인을 못 했습니다. 중복 방지를 위해 자동 재시도는 막습니다. 앱에서 게시 여부를 확인해 주세요.", EXIT.UNCONFIRMED);
  }
  if (!url) url = await latestUrlFromProfile(context, "x");
  if (!url) url = URLS.x.profile;
  return { url };
}

// ------------------------------------------------------------------ 플랫폼 공통 래퍼 / 실패 기록

async function captureFailure(ctx, page, platform, err, extra) {
  const stamp = fileStamp();
  const dir = path.join(HOME_DIR, "logs");
  await fsp.mkdir(dir, { recursive: true }).catch(() => {});
  const info = Object.assign(
    {
      time: isoKst(Date.now()),
      platform,
      mode: (ctx && ctx.mode) || null,
      itemId: (ctx && ctx.itemId) || null,
      stage: (err && err.stage) || null,
      exitCode: (err && err.exitCode) || 1,
      message: String(err && err.message ? err.message : err).split("\n")[0].slice(0, 500),
    },
    extra || {}
  );
  try {
    info.url = page.url();
  } catch (e) {}
  try {
    info.dom = await page.evaluate(() => {
      const txt = ((document.body && document.body.innerText) || "").replace(/\s+/g, " ");
      const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
      const btns = Array.from(document.querySelectorAll("button, [role='button'], a, summary"))
        .map((b) => (b.innerText || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      // 실패 시점의 버튼 상태·진행바(비활성 사유 추적용) — 상단 로딩바 같은 X 기본 UI 포함해 그대로 기록
      const disabledBtns = Array.from(document.querySelectorAll("button[disabled], [aria-disabled='true']"))
        .filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 1 && r.height > 1;
        })
        .map((b) => ({ testid: b.getAttribute("data-testid") || "", text: norm(b.innerText || b.getAttribute("aria-label")).slice(0, 40), disabledAttr: !!b.disabled, ariaDisabled: b.getAttribute("aria-disabled") || "" }))
        .slice(0, 25);
      const progressbars = Array.from(document.querySelectorAll('[role="progressbar"]'))
        .filter((p) => {
          const r = p.getBoundingClientRect();
          const cs = getComputedStyle(p);
          return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
        })
        .map((p) => {
          const r = p.getBoundingClientRect();
          return { label: p.getAttribute("aria-label") || "", testid: p.getAttribute("data-testid") || "", valueNow: p.getAttribute("aria-valuenow") || "", w: Math.round(r.width), h: Math.round(r.height), inDialog: !!p.closest('[role="dialog"]'), topBar: !!p.querySelector('[data-testid="progressBar-bar"]'), countRing: !!p.closest('[data-testid="countdown-circle"]') };
        })
        .slice(0, 20);
      return { title: document.title, textSample: txt.slice(0, 1200), buttons: Array.from(new Set(btns)).slice(0, 60), disabledBtns, progressbars };
    });
  } catch (e) {}
  let shot = "";
  try {
    shot = path.join(dir, "err_" + platform + "_" + stamp + ".png");
    await page.screenshot({ path: shot, timeout: T(8000) });
    info.screenshot = shot;
  } catch (e) {}
  const diagFile = path.join(dir, "diag_" + platform + "_" + stamp + ".json");
  try {
    await fsp.writeFile(diagFile, JSON.stringify(info, null, 2) + "\n", "utf8");
    info.diag = diagFile;
  } catch (e) {}
  event("DIAG", "실패 화면/로그 저장: " + shot + (diagFile ? " / " + diagFile : ""));
  return info;
}

function ensureItemState(state, itemId) {
  state.items = state.items || {};
  if (!state.items[itemId]) state.items[itemId] = {};
  return state.items[itemId];
}

async function recordPlatformSuccess(state, itemId, platform, res) {
  const nowIso = isoKst(Date.now());
  const box = ensureItemState(state, itemId);
  box[platform] = Object.assign({ status: "published", url: res.url || "", publishedAt: nowIso, itemTitle: res.title || null }, res.extra || {});
  state.lastPublishedAt = nowIso;
  state.updatedAt = nowIso;
  state.history = Array.isArray(state.history) ? state.history : [];
  state.history.push({ at: nowIso, itemId, platform, outcome: "published", url: res.url || "" });
  await saveState(state);
}

async function recordPlatformFailure(state, itemId, platform, err, shotInfo) {
  const nowIso = isoKst(Date.now());
  const box = ensureItemState(state, itemId);
  const prev = box[platform] || {};
  const code = err && err.exitCode ? err.exitCode : EXIT.ERROR;
  const status = code === EXIT.UNCONFIRMED ? "unconfirmed" : "failed";
  box[platform] = {
    status,
    error: String(err && err.message ? err.message : err).split("\n")[0].slice(0, 400),
    stage: (err && err.stage) || null,
    exitCode: code,
    failedAt: nowIso,
    attempts: (Number(prev.attempts) || 0) + 1,
    screenshot: shotInfo && shotInfo.screenshot ? path.relative(HOME_DIR, shotInfo.screenshot) : prev.screenshot || null,
    diag: shotInfo && shotInfo.diag ? path.relative(HOME_DIR, shotInfo.diag) : prev.diag || null,
  };
  state.updatedAt = nowIso;
  state.history = Array.isArray(state.history) ? state.history : [];
  state.history.push({ at: nowIso, itemId, platform, outcome: status, error: box[platform].error });
  await saveState(state);
}

const PUBLISHERS = { ig: publishInstagram, threads: publishThreads, x: publishX };

// ------------------------------------------------------------------ 미리보기 점검 (dry-run)

async function dryRunPlatform(ctx, context, platform) {
  const page = await newPlatformPage(context);
  ctx.page = page;
  const stamp = fileStamp();
  try {
    await gotoPlatformHome(page, platform);
    const st = await detectLogin(context, page, platform);
    const cap = st.loggedIn ? await detectCaptcha(page, platform) : null;
    const probe = await page
      .evaluate((p) => {
        const has = (sels) => sels.some((s) => { try { return !!document.querySelector(s); } catch (e) { return false; } });
        if (p === "ig") return { createBtn: has(['[aria-label="새 게시물 만들기"]', '[aria-label="Create"]', 'a[href="/create/select/"]', 'a[href*="/create"]', 'div[role="group"] a svg[aria-label="게시물"]', 'svg[aria-label="게시물"]']), createMenu: has(['div[role="group"] a svg[aria-label="게시물"]']), fileInput: has(['input[type="file"]']) };
        if (p === "threads") return { composer: has(['[aria-label*="새 스레드"]', '[aria-label*="새로운 스레드"]', '[data-pressable-container="true"]', '[contenteditable="true"][role="textbox"]']), fileInput: has(['input[type="file"]']) };
        return { composer: has(['a[data-testid="SideNav_NewTweet_Button"]', 'a[href="/compose/post"]', '[data-testid="tweetTextarea_0"]']), fileInput: has(['input[data-testid="fileInput"]', 'input[type="file"]']) };
      }, platform)
      .catch(() => ({}));
    const dir = path.join(HOME_DIR, "logs", "dom-" + stamp);
    await fsp.mkdir(dir, { recursive: true }).catch(() => {});
    const html = await page.content().catch(() => "");
    await fsp.writeFile(path.join(dir, platform + ".html"), html, "utf8").catch(() => {});
    await page.screenshot({ path: path.join(dir, "screen-" + platform + ".png"), timeout: T(8000) }).catch(() => {});
    await fsp.writeFile(path.join(dir, "probe-" + platform + ".json"), JSON.stringify({ at: isoKst(Date.now()), platform, loggedIn: st.loggedIn, captcha: cap || null, url: page.url(), probe }, null, 2) + "\n", "utf8").catch(() => {});
    const summary = "DRY-RUN " + platform + ": login=" + (st.loggedIn ? "OK" : "NO") + " probe=" + JSON.stringify(probe) + " dump=" + dir;
    event("DRY-RUN", summary);
    console.log("[social-ai] " + summary);
    return EXIT.OK;
  } finally {
    await page.close().catch(() => {});
    ctx.page = null;
  }
}

// ------------------------------------------------------------------ 실행 흐름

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

async function run(ctx) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return EXIT.OK;
  }
  const platArg = parsePlatforms(args.platform);
  if (!platArg) throw new StageError("args", "잘못된 --platform 값: " + args.platform + " (ig|threads|x|all)", EXIT.ERROR);
  const mode = args.selftest ? "selftest" : args.plan ? "plan" : args.loginOnly ? "login-only" : args.dryRun ? "dry-run" : "live";
  ctx.mode = mode;
  ensureLogsDir();
  event("RUN", "start mode=" + mode + " platforms=" + platArg.join(",") + " home=" + HOME_DIR + (args.now ? " now=1" : "") + (args.post ? " post=" + args.post : "") + (args.force ? " force=1" : ""));

  if (mode === "selftest") return await selftest();

  const queue = await loadQueue();
  validateQueue(queue);
  const state = await loadState();
  let nowMs = Date.now();
  if (process.env.SOCIAL_AI_FAKE_NOW) {
    const t = Date.parse(process.env.SOCIAL_AI_FAKE_NOW);
    if (Number.isFinite(t)) nowMs = t;
  }
  const sel = selectNext(queue, state, nowMs, { onlyId: args.post || null, ignoreSchedule: !!args.now, platforms: platArg, force: !!args.force });

  if (mode === "plan") {
    const out = {
      now: isoKst(nowMs),
      pack: PACK,
      queueItems: queue.items.length,
      action: sel.action,
      eligible: !!sel.eligible,
      reason: sel.reason || null,
      itemId: sel.item ? sel.item.id : null,
      publishAfter: sel.item ? sel.item.publishAfter : null,
      nextEligibleAt: sel.nextEligibleAt || null,
      requestedPlatforms: platArg,
      platformsTodo: sel.todoPlatforms || [],
      platformsDone: sel.donePlatforms || [],
      blockedPlatforms: sel.blockedPlatforms || [],
      minGapHours: sel.minGapHours || gapHoursFor(null, queue),
      dailyLimit: sel.dailyLimit || dailyLimitFor(queue),
      publishedToday: sel.publishedToday || 0,
      lastPublishedAt: sel.lastPublishedAt || null,
      message: sel.message || null,
    };
    process.stdout.write(JSON.stringify(out, null, 2) + "\n");
    return EXIT.OK;
  }

  if (mode === "login-only") {
    const { context, channel } = await launchBrowser();
    ctx.context = context;
    try {
      event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
      for (const p of platArg) {
        const page = await newPlatformPage(context);
        ctx.page = page;
        try {
          const r = await ensureLoggedInForPlatform(context, page, p, { expected: (queue.accounts && queue.accounts[p]) || DEFAULT_ACCOUNTS[p] });
          console.log("LOGIN OK: " + p + " via=" + r.via);
        } catch (e) {
          await captureFailure(ctx, page, p, e, { mode: "login-only" });
          await writeLastRun({ mode: "login-only", outcome: "error", platform: p, message: shortErr(e), exitCode: e.exitCode || 1 });
          throw e;
        } finally {
          await page.close().catch(() => {});
          ctx.page = null;
        }
      }
      await writeLastRun({ mode: "login-only", outcome: "ok", message: "login ok: " + platArg.join(",") });
      return EXIT.OK;
    } finally {
      await context.close().catch(() => {});
      ctx.context = null;
    }
  }

  if (mode === "live" && sel.action === "skip") {
    event("SKIP", sel.message);
    console.log("SKIP: " + sel.message);
    await writeLastRun({ mode, outcome: "skip", itemId: sel.item ? sel.item.id : null, message: sel.message });
    return EXIT.OK;
  }
  if (mode === "dry-run" && !sel.item) {
    event("DRY-RUN", "미리 볼 항목이 없습니다 (" + (sel.reason || "skip") + ")");
    await writeLastRun({ mode, outcome: "skip", message: sel.message || sel.reason });
    return EXIT.OK;
  }

  const entry = sel.item;
  ctx.itemId = entry.id;
  const fileAbs = itemFileAbs(entry);
  let fileStat = null;
  try {
    fileStat = await fsp.stat(fileAbs);
  } catch (e) {}
  if (!fileStat || !fileStat.isFile() || fileStat.size < 10000) {
    throw new StageError("file", "업로드할 영상 파일이 없거나 너무 작습니다: " + fileAbs, EXIT.ERROR);
  }
  if (entry.expected && entry.expected.bytes && fileStat.size !== Number(entry.expected.bytes)) {
    throw new StageError("file", "영상 파일 크기가 queue.json expected.bytes 와 다릅니다: " + fileStat.size + " != " + entry.expected.bytes, EXIT.ERROR);
  }

  const todoPlatforms = sel.todoPlatforms || [];
  const blockedPlatforms = sel.blockedPlatforms || [];
  event("SELECTED", "item=" + entry.id + " publishAfter=" + entry.publishAfter + (sel.eligible ? " eligible=1" : " eligible=0 preview") + (args.now ? " via=now" : "") + " todo=" + todoPlatforms.join(",") + (blockedPlatforms.length ? " blocked=" + blockedPlatforms.join(",") : "") + " file=" + fileStat.size + "B");
  console.log("[social-ai] 선택: " + entry.id + " | 업로드 대상=" + (todoPlatforms.join(",") || "(없음)") + " | " + (sel.eligible ? "예약조건 충족" : "미리보기") + " | 파일 " + (fileStat.size / 1048576).toFixed(2) + "MB");

  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));

    if (mode === "dry-run") {
      for (const p of platArg) {
        await dryRunPlatform(ctx, context, p);
      }
      await writeLastRun({ mode: "dry-run", outcome: "ok", itemId: entry.id, message: "dry-run ok: " + platArg.join(",") });
      return EXIT.OK;
    }

    if (blockedPlatforms.length) {
      event("WARN", "결과 미확인(unconfirmed)으로 잠긴 플랫폼은 건너뜁니다: " + blockedPlatforms.join(",") + " (앱에서 게시 여부 확인 후 state.json 정리 또는 --force)");
      console.log("[social-ai] ⚠ 결과 미확인으로 잠긴 플랫폼 건너뜀: " + blockedPlatforms.join(","));
    }

    for (const p of todoPlatforms) {
      const caption = String((entry.captions && entry.captions[p]) || "").trim();
      if (!caption) throw new StageError("queue", "캡션이 비어 있습니다: " + entry.id + " / " + p, EXIT.ERROR);
      const page = await newPlatformPage(context);
      ctx.page = page;
      try {
        const expected = (queue.accounts && queue.accounts[p]) || DEFAULT_ACCOUNTS[p];
        const loginInfo = await ensureLoggedInForPlatform(context, page, p, { expected });
        event("LOGIN", PLATFORM_LABEL[p] + " OK via=" + loginInfo.via);
        const pub = PUBLISHERS[p];
        const res = await pub(context, page, entry, caption, fileAbs);
        res.title = entry.title;
        await recordPlatformSuccess(state, entry.id, p, res);
        event("PUBLISHED", PLATFORM_LABEL[p] + " 완료: " + res.url + (res.extra ? " " + JSON.stringify(res.extra) : ""));
        console.log("[social-ai] ✅ " + PLATFORM_LABEL[p] + " 업로드 완료: " + res.url);
      } catch (e) {
        const err = e instanceof StageError ? e : new StageError("unknown", shortErr(e), EXIT.ERROR);
        const shot = await captureFailure(ctx, page, p, err, { itemId: entry.id });
        await recordPlatformFailure(state, entry.id, p, err, shot);
        throw err;
      } finally {
        await page.close().catch(() => {});
        ctx.page = null;
      }
    }

    await writeLastRun({ mode: "live", outcome: "ok", itemId: entry.id, message: "published: " + todoPlatforms.join(",") });
    console.log("[social-ai] 완료: " + entry.id + " (" + todoPlatforms.join(",") + ")");
    return EXIT.OK;
  } finally {
    await context.close().catch(() => {});
    ctx.context = null;
  }
}

async function main() {
  const t0 = Date.now();
  const ctx = { mode: "live", itemId: null, page: null, context: null };
  let code = EXIT.OK;
  try {
    code = await run(ctx);
  } catch (e) {
    const err = e instanceof StageError ? e : new StageError("unknown", shortErr(e), EXIT.ERROR);
    code = err.exitCode || EXIT.ERROR;
    event("ERROR", "stage=" + err.stage + " exit=" + code + " : " + String(err.message).split("\n")[0]);
    if (err.stage === "unknown") event("ERROR_STACK", String(e && e.stack ? e.stack : e).slice(0, 1200));
    if (err.stage === "browser" && /PROFILE_BUSY/.test(String(err.message))) {
      try {
        ensureLogsDir();
        const shot = path.join(HOME_DIR, "logs", "profile_busy-" + fileStamp() + ".png");
        if (captureDesktopWin(shot)) event("DIAG", "PROFILE_BUSY 화면 캡처 저장 " + shot);
      } catch (e0) {}
    }
    try {
      await writeLastRun({ mode: ctx.mode || "live", outcome: "error", itemId: ctx.itemId || null, message: String(err.message), exitCode: code, stage: err.stage || null });
    } catch (e3) {}
  }
  event("DONE", "exit=" + code + " elapsed=" + ((Date.now() - t0) / 1000).toFixed(1) + "s");
  process.exit(code);
}

main();
