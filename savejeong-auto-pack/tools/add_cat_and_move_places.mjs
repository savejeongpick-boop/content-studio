#!/usr/bin/env node
// C:\savejeong-publisher\tools\add_cat_and_move_places.mjs
// ---------------------------------------------------------------------------
// 세픽기획(savejeong) 네이버 블로그 — 1회용 "카테고리 신설 + 장소글 4편 이동" 스크립트
//
//   1) 카테고리 관리 화면(https://admin.blog.naver.com/savejeong/config/blog, iframe[name=papermain])에서
//      '여행·명소·행사' 카테고리가 있는지 확인하고, 없으면 추가 → 확인(저장) → 새로고침으로 재확인.
//   2) 4편(2026-12-22 라이브 RSS 기준, 현재 '생활비·고지서')을 PostUpdateForm 수정 화면의
//      발행 설정 패널에서 카테고리만 '여행·명소·행사' 로 바꿔 저장한다.
//      제목·본문·이미지·태그는 건드리지 않는다(글자 그대로 다시 붙여넣거나 지우지 않음).
//      * 네이버 공식 안내(블로그 고객센터)의 "게시글 수정 페이지 내 카테고리 변경" 경로.
//      * 글 관리 → 이동(일괄) 대신 이 경로를 쓰는 이유: 글 번호 단위로 제목을 대조해 대상 글을 확인할 수 있고,
//        이 저장소의 2026-12-22 실사용 스크립트(replace_dup_sc2.mjs)가 같은 셀렉터로 검증되어 있다.
//   3) https://rss.blog.naver.com/savejeong.xml 에서 4편의 <category> 가 '여행·명소·행사' 인지 라이브 확인.
//
// 사용:
//   node add_cat_and_move_places.mjs                     실제 실행 (카테고리 생성 + 4편 이동 + RSS 확인)
//   node add_cat_and_move_places.mjs --dry-run           점검만 (아무것도 저장/이동하지 않음, 단계별 스크린샷)
//   node add_cat_and_move_places.mjs --no-sungsimdang    성심당 글(224522510833)만 제외
//   node add_cat_and_move_places.mjs --ids=224521639434,224521657827   지정한 글만 이동 (아는 4편 중에서)
//   node add_cat_and_move_places.mjs --selftest          브라우저 없이 정적 자체 점검
//   node add_cat_and_move_places.mjs --help
//   (--dry-run / --no-sungsimdang / --ids 는 서로 함께 쓸 수 있음)
//
// 종료 코드:
//   0 = 정상(카테고리 확인/생성 + 이동 + RSS 확인 / dry-run OK / selftest OK)
//   1 = 인자/일반 오류
//   2 = 로그인 필요(또는 로그인 대기 시간 초과)
//   3 = 다른 계정(myungli 등)으로 로그인되어 있음 → 즉시 중단
//   4 = 브라우저 실행 실패 / 프로필이 이미 열려 있음(PROFILE_BUSY)
//   5 = 저장·이동을 눌렀지만 RSS 에서 새 카테고리를 확인하지 못함(UNCONFIRMED)
//   6 = CAPTCHA 감지
//   7 = 예상치 못한 DOM / 안전 중단 (일부 변경이 이미 반영되었을 수 있음 — 로그·스크린샷 확인)
//
// 프로필/런처/로그/종료코드는 savejeong-auto-pack/publish_savejeong.mjs 와 동일한 규칙을 쓴다.
//   - 프로필: C:\savejeong-profile (savejeong 전용, myungli/클립 프로필과 분리)
//   - 로그  : C:\savejeong-publisher\logs\addcat_*.png / addcat_dump_* / add_cat_move_result.json
//   - 로그아웃 상태면 눈에 보이는 Chrome 창에서 savejeong 로그인을 최대 180초 기다렸다가 계속한다.
//
// 테스트용 환경변수(운영에서는 쓰지 않음):
//   SAVEJEONG_HOME, SAVEJEONG_PROFILE, SAVEJEONG_HEADLESS, SAVEJEONG_CHANNEL, SAVEJEONG_TEST_NO_SANDBOX,
//   SAVEJEONG_TIMEOUT_SCALE, SAVEJEONG_LOGIN_WAIT_SEC, SAVEJEONG_RSS_WAIT_SEC,
//   SAVEJEONG_ADMIN_CATEGORY_URL, SAVEJEONG_ADMIN_MAIN_URL, SAVEJEONG_ADMIN_LEGACY_URL,
//   SAVEJEONG_PROBE_URL, SAVEJEONG_LOGIN_URL, SAVEJEONG_COOKIE_URL, SAVEJEONG_RSS_URL,
//   SAVEJEONG_EDIT_URL, SAVEJEONG_POST_URL

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

// ------------------------------------------------------------------ 설정

const BLOG_ID = "savejeong";
const TARGET_CATEGORY = "여행·명소·행사";
const FROM_CATEGORY = "생활비·고지서";

// 2026-12-22 라이브 RSS(https://rss.blog.naver.com/savejeong.xml)에서 확인한 4편 — 제목 그대로.
const POSTS = [
  { logNo: "224521639434", key: "sunrise", title: "차 놓고 가는 게 이득입니다, 2027 해돋이 명소 5곳 일출시각·맛집까지" },
  { logNo: "224521657827", key: "travel-rank", title: `"12개월 내내 1위 일본, 2위 베트남" 2025년 월별 한국인 해외여행지 순위` },
  { logNo: "224521620254", key: "xmas-events", title: `"입장료 0원인데 팥죽·회전목마까지?" 이번 주말 서울·경기 크리스마스 무료 행사 5곳` },
  { logNo: "224522510833", key: "sungsimdang", title: `"21일부터 막내 풀린다" 성심당 딸기시루 43,000원, 본점·롯데·DCC 헷갈리면 빈손인 이유` },
];

const HOME_DIR = process.env.SAVEJEONG_HOME || "C:\\savejeong-publisher";
const PROFILE_DIR = process.env.SAVEJEONG_PROFILE || "C:\\savejeong-profile";
const LOG_DIR = path.join(HOME_DIR, "logs");
// Windows Chrome 샌드박스: true 여야 Playwright 가 --no-sandbox 를 붙이지 않는다(운영 기본 true).
const CHROMIUM_SANDBOX = process.env.SAVEJEONG_TEST_NO_SANDBOX !== "1";

const RAW_SCALE = Number(process.env.SAVEJEONG_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(120, Math.round(ms * SCALE));
}
function envNum(name, def, min, max) {
  const raw = process.env[name];
  const n = raw == null || raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.round(n)));
}
const AUTO_LOGIN_WAIT_SEC = envNum("SAVEJEONG_LOGIN_WAIT_SEC", 180, 1, 900);
const RSS_WAIT_SEC = envNum("SAVEJEONG_RSS_WAIT_SEC", 45, 0, 300);
const EDITOR_WAIT_MS = T(45000);

const URLS = {
  // 카테고리 관리 화면(실측: 2026-11/12, iframe[name=papermain]). AdminMain.naver?Redirect=CategoryManage 는 기본설정으로 가므로 쓰지 않는다.
  adminCategory: process.env.SAVEJEONG_ADMIN_CATEGORY_URL || "https://admin.blog.naver.com/" + BLOG_ID + "/config/blog",
  adminMain: process.env.SAVEJEONG_ADMIN_MAIN_URL || "https://admin.blog.naver.com/" + BLOG_ID,
  adminLegacy: process.env.SAVEJEONG_ADMIN_LEGACY_URL || "https://admin.blog.naver.com/AdminMain.naver?blogId=" + BLOG_ID,
  probe: process.env.SAVEJEONG_PROBE_URL || "https://blog.naver.com/MyBlog.naver",
  login: process.env.SAVEJEONG_LOGIN_URL || "https://nid.naver.com/nidlogin.login",
  logout: process.env.SAVEJEONG_LOGOUT_URL || "https://nid.naver.com/nidlogin.logout",
  cookieUrl: process.env.SAVEJEONG_COOKIE_URL || "https://www.naver.com",
  rss: process.env.SAVEJEONG_RSS_URL || "https://rss.blog.naver.com/" + BLOG_ID + ".xml",
};
function editUrl(logNo) {
  const tmpl = process.env.SAVEJEONG_EDIT_URL || "https://blog.naver.com/PostUpdateForm.naver?blogId=" + BLOG_ID + "&logNo={logNo}";
  return tmpl.includes("{logNo}") ? tmpl.replace("{logNo}", encodeURIComponent(logNo)) : tmpl + encodeURIComponent(logNo);
}
function postUrl(logNo) {
  const tmpl = process.env.SAVEJEONG_POST_URL || "https://blog.naver.com/" + BLOG_ID + "/{logNo}";
  return tmpl.includes("{logNo}") ? tmpl.replace("{logNo}", encodeURIComponent(logNo)) : tmpl + encodeURIComponent(logNo);
}

// SmartEditor ONE / 수정 화면 셀렉터 (publish_savejeong.mjs·replace_dup_sc2.mjs 실측값 재사용)
const S = {
  editorFrame: ["#mainFrame", 'iframe[name="mainFrame"]', 'iframe[title*="에디터"]', "iframe#se2_iframe"],
  title: ["[data-a11y-title='제목']", ".se-documentTitle .se-text-paragraph", ".se-documentTitle", ".se-placeholder.__se_placeholder.se-fs32"],
  bodyModule: ["[data-a11y-title='본문']", ".se-component.se-text .se-text-paragraph", ".se-component-content .se-text-paragraph", ".se-module.se-module-text"],
  publishOpen: ["button[data-click-area='tpb.publish']", "button[class*='publish_btn']"],
  publishLayer: ["div[class*='layer_publish']", "[class*='layer_publish']", "[class*='publish_layer']"],
  categoryOpen: ["button[data-click-area='tpb*i.category']", "button[aria-label='카테고리 목록 버튼']", "button[class*='selectbox_button']"],
  categoryItems: [
    "div[class*='option_category'] li[class*='item__']",
    "div[class*='option_category'] label[class*='radio_label']",
    "li[class*='item__'] label[class*='radio_label']",
    "[class*='selectbox'] li",
    "[class*='selectbox'] label",
    "label[class*='radio_label']",
    "li[class*='item__']",
  ],
  tagInput: ["input#tag-input", "input[placeholder*='태그']"],
  publishConfirm: ["button[data-testid='seOnePublishBtn']", "button[data-click-area='tpb*i.publish']", "button[class*='confirm_btn']"],
  helpClose: ["button.se-help-panel-close-button", "[class*='se-help-panel'] button[class*='close']"],
  draftCancel: [".se-popup-button-cancel", ".se-popup-button.se-popup-button-cancel", ".se-popup-container button.se-popup-button-cancel"],
  editorOrTitle: ".se-documentTitle, [data-a11y-title='제목'], .se-main-container, .se-component, .se-text-paragraph",
};

const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  WRONG_ACCOUNT: 3,
  BROWSER: 4,
  UNCONFIRMED: 5,
  CAPTCHA: 6,
  UNEXPECTED_DOM: 7,
};

const USAGE = [
  "add_cat_and_move_places.mjs — 세픽기획 카테고리 '여행·명소·행사' 확인/생성 + 장소글 4편 이동",
  "  node add_cat_and_move_places.mjs                           실제 실행 (카테고리 생성 + 4편 이동 + RSS 확인)",
  "  node add_cat_and_move_places.mjs --dry-run                 점검만 (저장/이동 안 함, 단계별 스크린샷)",
  "  node add_cat_and_move_places.mjs --no-sungsimdang          성심당 글(224522510833) 제외하고 3편만",
  "  node add_cat_and_move_places.mjs --ids=224521639434,224521657827   지정한 글만 이동",
  "  node add_cat_and_move_places.mjs --ids 224521620254        (공백 형식도 허용)",
  "  node add_cat_and_move_places.mjs --selftest                브라우저 없이 정적 자체 점검",
  "  node add_cat_and_move_places.mjs --help",
  "",
  "  이동 대상(기본 4편, 현재 카테고리 " + FROM_CATEGORY + " → " + TARGET_CATEGORY + "):",
].concat(POSTS.map((p) => "    - " + p.logNo + "  " + p.title)).join("\n");

// ------------------------------------------------------------------ 로그 / 유틸

let SHOT_SEQ = 0;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function pad2(n) {
  return String(n).padStart(2, "0");
}
function kstParts(ms) {
  const d = new Date(ms + 9 * 3600 * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes(), ss: d.getUTCSeconds() };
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

function ensureLogsDir() {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (e) {}
}

function event(code, message) {
  const line = "[" + stampKst() + "] [" + code + "] " + String(message == null ? "" : message);
  try {
    console.log("[savejeong] " + line);
  } catch (e) {}
  try {
    ensureLogsDir();
    fs.appendFileSync(path.join(LOG_DIR, "add_cat_move.log"), line + "\n", "utf8");
  } catch (e) {}
}

function shortErr(e) {
  const s = String(e && e.message ? e.message : e);
  return s.split("\n")[0].slice(0, 280);
}

class StageError extends Error {
  constructor(stage, message, exitCode) {
    super(message);
    this.stage = stage;
    this.exitCode = exitCode == null ? EXIT.ERROR : exitCode;
  }
}

async function shot(page, name) {
  if (!page) return null;
  try {
    ensureLogsDir();
    SHOT_SEQ += 1;
    const safe = String(name || "step").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60);
    const file = path.join(LOG_DIR, "addcat_" + String(SHOT_SEQ).padStart(2, "0") + "_" + safe + ".png");
    await page.screenshot({ path: file, timeout: Math.min(T(8000), 5000) });
    event("SHOT", file);
    return file;
  } catch (e) {
    event("WARN", "스크린샷 실패(" + name + "): " + shortErr(e));
    return null;
  }
}

async function dumpHtml(page, tag) {
  if (!page) return;
  try {
    ensureLogsDir();
    const stamp = fileStamp();
    const out = { at: isoKst(Date.now()), url: null, frames: [] };
    try {
      out.url = page.url();
    } catch (e) {}
    let i = 0;
    let frames = [];
    try {
      frames = page.frames();
    } catch (e) {}
    for (const fr of frames) {
      i += 1;
      let html = "";
      let fu = "";
      let sample = "";
      try {
        fu = fr.url();
      } catch (e) {}
      try {
        html = await fr.content();
      } catch (e) {}
      try {
        sample = await fr.evaluate(() => (document.body ? String(document.body.innerText || "").slice(0, 600) : ""));
      } catch (e) {}
      const file = path.join(LOG_DIR, "addcat_dump_" + stamp + "_" + String(tag || "x").replace(/[^a-zA-Z0-9_-]+/g, "_") + "_f" + i + ".html");
      try {
        await fsp.writeFile(file, html, "utf8");
      } catch (e) {}
      out.frames.push({ index: i, url: fu, htmlFile: file, htmlBytes: Buffer.byteLength(html || "", "utf8"), textSample: sample });
    }
    const jf = path.join(LOG_DIR, "addcat_dump_" + stamp + "_" + String(tag || "x").replace(/[^a-zA-Z0-9_-]+/g, "_") + ".json");
    try {
      await fsp.writeFile(jf, JSON.stringify(out, null, 2), "utf8");
      event("DIAG", "HTML 덤프 " + jf);
    } catch (e) {}
  } catch (e) {}
}

async function writeResult(obj) {
  try {
    ensureLogsDir();
    const file = path.join(LOG_DIR, "add_cat_move_result.json");
    const text = JSON.stringify(obj, null, 2) + "\n";
    const tmp = file + ".tmp-" + process.pid;
    try {
      await fsp.writeFile(tmp, text, "utf8");
      await fsp.rename(tmp, file);
    } catch (e) {
      await fsp.writeFile(file, text, "utf8").catch(() => {});
      await fsp.rm(tmp, { force: true }).catch(() => {});
    }
  } catch (e) {}
}

// ------------------------------------------------------------------ 문자열 정규화

function flat(s) {
  return String(s == null ? "" : s).replace(/\s+/g, "");
}
function norm(s) {
  return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
}
// 카테고리 비교용: '하위 카테고리' 접두, 공백, 가운뎃점 종류(·ㆍ•・), 끝 글자수 (12), 슬래시를 제거.
function canonCat(s) {
  return norm(
    String(s == null ? "" : s)
      .replace(/하위\s*카테고리/g, " ")
      .replace(/\(\s*\d+\s*\)\s*$/, " ")
  )
    .replace(/[\s·ㆍ•・\/()]+/g, "")
    .toLowerCase();
}
// 제목 비교용: 공백·각종 따옴표 제거, 소문자화.
function titleKey(s) {
  return String(s == null ? "" : s)
    .replace(/[\s"'“”‘’`]+/g, "")
    .toLowerCase();
}
function decodeXml(s) {
  return String(s == null ? "" : s)
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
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

// ------------------------------------------------------------------ 인자

function parseArgs(argv) {
  const a = { dryRun: false, noSungsimdang: false, ids: null, selftest: false, help: false, unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--dry-run" || x === "--dryrun") a.dryRun = true;
    else if (x === "--no-sungsimdang" || x === "--no-sungsim-dang" || x === "--skip-sungsimdang") a.noSungsimdang = true;
    else if (x === "--ids") {
      a.ids = argv[i + 1] != null ? String(argv[i + 1]) : "";
      i += 1;
    } else if (x.startsWith("--ids=")) a.ids = x.slice(6);
    else if (x === "--selftest") a.selftest = true;
    else if (x === "--help" || x === "-h") a.help = true;
    else a.unknown.push(x);
  }
  return a;
}

function selectTargets(args) {
  let list = POSTS.slice();
  if (args.ids != null) {
    const ids = String(args.ids)
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!ids.length) throw new StageError("args", "--ids 에 logNo 가 비어 있습니다. 예: --ids=224521639434,224521657827", EXIT.ERROR);
    const known = new Map(POSTS.map((p) => [p.logNo, p]));
    const bad = ids.filter((id) => !known.has(id));
    if (bad.length) {
      throw new StageError(
        "args",
        "--ids 에 이 스크립트가 모르는 logNo 가 있습니다: " + bad.join(", ") + " (허용: " + POSTS.map((p) => p.logNo).join(", ") + ")",
        EXIT.ERROR
      );
    }
    const want = new Set(ids);
    list = POSTS.filter((p) => want.has(p.logNo)); // 항상 정본 순서 유지
  }
  if (args.noSungsimdang) list = list.filter((p) => p.logNo !== "224522510833");
  if (!list.length) throw new StageError("args", "이동할 글이 0편입니다 (--no-sungsimdang / --ids 조합 확인).", EXIT.ERROR);
  return list;
}

// ------------------------------------------------------------------ 정적 자체 점검

function runSelftest() {
  const problems = [];
  const ok = (cond, msg) => {
    if (!cond) problems.push(msg);
  };
  ok(POSTS.length === 4, "POSTS must have 4 entries");
  ok(new Set(POSTS.map((p) => p.logNo)).size === 4, "logNo values must be unique");
  ok(new Set(POSTS.map((p) => p.key)).size === 4, "key values must be unique");
  for (const p of POSTS) {
    ok(/^\d{12}$/.test(p.logNo), "logNo must be 12 digits: " + p.logNo);
    ok(typeof p.title === "string" && p.title.length > 15, "title too short: " + p.logNo);
    ok(/^[a-z0-9-]+$/.test(p.key), "bad key: " + p.key);
  }
  ok(
    POSTS.map((p) => p.logNo).join(",") === "224521639434,224521657827,224521620254,224522510833",
    "logNo list/order mismatch"
  );
  ok(TARGET_CATEGORY === "여행·명소·행사", "TARGET_CATEGORY mismatch");
  ok(FROM_CATEGORY === "생활비·고지서", "FROM_CATEGORY mismatch");
  ok(POSTS[0].title.includes("해돋이 명소 5곳"), "title1 key phrase missing");
  ok(POSTS[1].title.includes("2025년 월별 한국인 해외여행지 순위"), "title2 key phrase missing");
  ok(POSTS[2].title.includes("크리스마스 무료 행사 5곳"), "title3 key phrase missing");
  ok(POSTS[3].title.includes("성심당 딸기시루 43,000원"), "title4 key phrase missing");
  // 정규화
  ok(canonCat("여행 · 명소 · 행사") === canonCat("여행·명소·행사"), "canonCat dot/space");
  ok(canonCat("생활비·고지서 (12)") === canonCat("생활비·고지서"), "canonCat count suffix");
  ok(canonCat("하위 카테고리\n여행·명소·행사") === canonCat("여행·명소·행사"), "canonCat 하위 카테고리 prefix");
  ok(canonCat("여행·명소·행사") !== canonCat("생활비·고지서"), "canonCat must distinguish categories");
  ok(titleKey('"12개월 내내 1위 일본"') === titleKey("12개월 내내 1위 일본"), "titleKey quotes/spaces");
  // 인자
  const t1 = selectTargets(parseArgs(["--no-sungsimdang"]));
  ok(t1.length === 3 && !t1.some((t) => t.logNo === "224522510833"), "--no-sungsimdang should drop 224522510833");
  const t2 = selectTargets(parseArgs(["--ids=224521639434,224522510833"]));
  ok(t2.length === 2 && t2[0].logNo === "224521639434" && t2[1].logNo === "224522510833", "--ids= filter/order");
  const t3 = selectTargets(parseArgs(["--ids", "224521657827"]));
  ok(t3.length === 1 && t3[0].logNo === "224521657827", "--ids <space> form");
  const t4 = selectTargets(parseArgs(["--no-sungsimdang", "--ids=224522510833,224521620254"]));
  ok(t4.length === 1 && t4[0].logNo === "224521620254", "--no-sungsimdang + --ids combination");
  let threw = false;
  try {
    selectTargets(parseArgs(["--ids=999999999999"]));
  } catch (e) {
    threw = true;
  }
  ok(threw, "unknown --ids must throw");
  let threw2 = false;
  try {
    selectTargets(parseArgs(["--ids="]));
  } catch (e) {
    threw2 = true;
  }
  ok(threw2, "empty --ids must throw");
  let threw3 = false;
  try {
    selectTargets(parseArgs(["--no-sungsimdang", "--ids=224522510833"]));
  } catch (e) {
    threw3 = true;
  }
  ok(threw3, "combination yielding 0 targets must throw");
  // URL
  ok(editUrl("224521639434").includes("logNo=224521639434"), "editUrl logNo");
  ok(editUrl("224521639434").includes("PostUpdateForm.naver"), "editUrl PostUpdateForm");
  ok(postUrl("224521639434").includes("224521639434"), "postUrl logNo");
  ok(URLS.rss.includes("rss.blog.naver.com/savejeong.xml"), "rss url");
  ok(URLS.adminCategory === "https://admin.blog.naver.com/savejeong/config/blog", "adminCategory url");
  if (problems.length) {
    console.log("SELFTEST FAIL: " + problems.join(" | "));
    return EXIT.ERROR;
  }
  console.log(
    "SELFTEST OK: posts=4 category=" + TARGET_CATEGORY + " from=" + FROM_CATEGORY + " logNos=" + POSTS.map((p) => p.logNo).join(",")
  );
  return EXIT.OK;
}

// ------------------------------------------------------------------ 브라우저 / 계정 확인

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

async function loadPlaywright() {
  try {
    const pw = await import("playwright-core");
    if (pw && pw.chromium) return pw;
  } catch (e) {}
  try {
    const { createRequire } = await import("node:module");
    const req = createRequire(path.join(HOME_DIR, "publish_savejeong.mjs"));
    const pw = req("playwright-core");
    if (pw && pw.chromium) return pw;
  } catch (e) {}
  throw new StageError(
    "browser",
    "playwright-core 를 불러오지 못했습니다. C:\\savejeong-publisher\\node_modules\\playwright-core 확인(필요 시 setup_savejeong.ps1 재실행).",
    EXIT.BROWSER
  );
}

async function launchBrowser(chromium) {
  try {
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
  } catch (e) {}
  if (profileOwnerWin()) {
    throw new StageError(
      "browser",
      "PROFILE_BUSY: " + PROFILE_DIR + " 프로필이 이미 다른 창에서 열려 있습니다. 열려 있는 savejeong Chrome 창을 모두 닫고 다시 실행해 주세요.",
      EXIT.BROWSER
    );
  }
  const headless = process.env.SAVEJEONG_HEADLESS === "1";
  let primary = "chrome";
  if (Object.prototype.hasOwnProperty.call(process.env, "SAVEJEONG_CHANNEL")) primary = process.env.SAVEJEONG_CHANNEL || "";
  const list = [];
  if (primary) {
    list.push(primary);
    if (primary === "chrome") list.push("msedge");
  } else {
    list.push(null); // 번들 chromium (로컬 모의 테스트 전용)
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
    opts.args = opts.args.filter((a) => a !== "--start-maximized");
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
      try {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      } catch (e) {}
      return { context: context, channel: ch || "bundled-chromium" };
    } catch (e) {
      lastErr = e;
      const msg = String(e && e.message ? e.message : e);
      if (/ProcessSingleton|SingletonLock|already in use|existing browser session|user data directory is already in use/i.test(msg)) {
        throw new StageError(
          "browser",
          "PROFILE_BUSY: " + PROFILE_DIR + " 프로필이 이미 다른 창에서 열려 있습니다. 열려 있는 savejeong Chrome 창을 모두 닫고 다시 실행해 주세요.",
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

async function getAuthCookies(context) {
  let cookies = [];
  try {
    cookies = await context.cookies(URLS.cookieUrl);
  } catch (e) {
    try {
      cookies = await context.cookies();
    } catch (e2) {
      cookies = [];
    }
  }
  if (!cookies || !cookies.length) {
    try {
      cookies = await context.cookies();
    } catch (e3) {}
  }
  const names = new Set((cookies || []).map((c) => c.name));
  const aut = (cookies || []).find((c) => c.name === "NID_AUT") || null;
  const ses = (cookies || []).find((c) => c.name === "NID_SES") || null;
  return { hasAut: names.has("NID_AUT"), hasSes: names.has("NID_SES"), autExpires: aut ? aut.expires : -1, sesExpires: ses ? ses.expires : -1 };
}

const RESERVED_BLOG_IDS = /^(PostList|PostView|MyBlog|Main|GoBlogWrite|PostWriteForm|PostUpdateForm|api|static|naver)$/i;

async function detectBlogId(context) {
  const page = await context.newPage();
  try {
    await page.goto(URLS.probe, { waitUntil: "domcontentloaded", timeout: T(30000) }).catch(() => {});
    await sleep(T(1500));
    const url = page.url();
    if (isLoginUrl(url)) return { loggedIn: false, blogId: null, url: url };
    let blogId = null;
    let m = url.match(/[?&]blogId=([A-Za-z0-9_]+)/i);
    if (m) blogId = m[1];
    if (!blogId) {
      m = url.match(/blog\.naver\.com\/([A-Za-z0-9_]+)/i);
      if (m && !RESERVED_BLOG_IDS.test(m[1])) blogId = m[1];
    }
    if (!blogId) {
      const html = await page.content().catch(() => "");
      const m2 = String(html).match(/"(?:blogId|blogIdNo)"\s*:\s*"([A-Za-z0-9_]+)"/);
      if (m2 && !RESERVED_BLOG_IDS.test(m2[1])) blogId = m2[1];
    }
    if (!blogId) {
      // 2차 확인: 관리 메인 주소로 이동했을 때 html 에 blogId 가 드러날 수 있다.
      await page.goto(URLS.adminMain, { waitUntil: "domcontentloaded", timeout: T(30000) }).catch(() => {});
      await sleep(T(1200));
      const u2 = page.url();
      if (isLoginUrl(u2)) return { loggedIn: false, blogId: null, url: u2 };
      const m3 = u2.match(/[?&]blogId=([A-Za-z0-9_]+)/i) || u2.match(/admin\.blog\.naver\.com\/([A-Za-z0-9_]+)(?:[/?#]|$)/i);
      if (m3 && !RESERVED_BLOG_IDS.test(m3[1]) && m3[1].length >= 3) blogId = m3[1];
      if (!blogId) {
        const html2 = await page.content().catch(() => "");
        const m4 = String(html2).match(/"(?:blogId|blogIdNo)"\s*:\s*"([A-Za-z0-9_]+)"/);
        if (m4 && !RESERVED_BLOG_IDS.test(m4[1])) blogId = m4[1];
      }
    }
    return { loggedIn: true, blogId: blogId, url: url };
  } finally {
    await page.close().catch(() => {});
  }
}

async function verifyAccountOrThrow(context) {
  const auth = await getAuthCookies(context);
  if (!auth.hasAut || !auth.hasSes) {
    throw new StageError("login", "LOGIN_REQUIRED: 네이버 로그인 쿠키(NID_AUT/NID_SES)가 없습니다. 로그인 후 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
  }
  const det = await detectBlogId(context);
  if (!det.loggedIn) {
    throw new StageError("login", "LOGIN_REQUIRED: 세션이 만료되어 로그인 화면으로 이동했습니다. 로그인 후 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
  }
  if (det.blogId !== BLOG_ID) {
    const who = det.blogId || "UNKNOWN";
    throw new StageError(
      "account",
      "WRONG_ACCOUNT: 현재 로그인된 계정이 '" + who + "' 입니다" + (who === "myungli" ? " (myungli — 다른 블로그 계정!)" : "") + ". 이 스크립트는 '" + BLOG_ID + "' 전용이며 절대 진행하지 않습니다.",
      EXIT.WRONG_ACCOUNT
    );
  }
  return { auth: auth, det: det };
}

async function ensureStaySignedIn(page) {
  try {
    await page.waitForSelector("#loginStay", { timeout: T(10000) });
    const checked = await page.isChecked("#loginStay").catch(() => false);
    if (checked) return true;
    await page.click("label[for='loginStay']", { timeout: T(4000) }).catch(() => {});
    await sleep(300);
    return await page.isChecked("#loginStay").catch(() => false);
  } catch (e) {
    return false;
  }
}

async function waitForInteractiveLogin(context, page, reason) {
  event("LOGIN", "로그인 필요(" + (reason || "session") + ") — 화면에서 " + BLOG_ID + " 로그인을 기다립니다. 최대 " + AUTO_LOGIN_WAIT_SEC + "초");
  try {
    await page.bringToFront();
  } catch (e) {}
  try {
    let cur = "";
    try {
      cur = page.url();
    } catch (e) {}
    if (!isLoginUrl(cur)) {
      await page.goto(URLS.login, { waitUntil: "domcontentloaded", timeout: T(45000) }).catch(() => {});
    }
  } catch (e) {}
  const stay = await ensureStaySignedIn(page);
  event("LOGIN", "'로그인 상태 유지' 자동 설정: " + (stay ? "OK" : "실패 — 화면에서 직접 체크해 주세요"));
  console.log("[savejeong] 네이버 로그인이 필요합니다. 열린 Chrome 창에서 savejeong 계정으로 로그인(또는 QR 로그인)해 주세요.");
  console.log("[savejeong] 로그인이 확인되면 자동으로 계속 진행합니다. 최대 " + AUTO_LOGIN_WAIT_SEC + "초 기다립니다.");
  const deadline = Date.now() + AUTO_LOGIN_WAIT_SEC * 1000;
  let ok = false;
  while (Date.now() < deadline) {
    await sleep(1000);
    const a = await getAuthCookies(context);
    if (a.hasAut && a.hasSes) {
      ok = true;
      break;
    }
  }
  if (!ok) {
    try {
      ensureLogsDir();
      const shotP = path.join(LOG_DIR, "addcat_login-timeout-" + fileStamp() + ".png");
      await page.screenshot({ path: shotP, timeout: T(8000) }).catch(() => {});
      event("DIAG", "로그인 대기 화면 캡처 저장 " + shotP);
    } catch (e0) {}
    throw new StageError("login", "LOGIN_TIMEOUT: " + AUTO_LOGIN_WAIT_SEC + "초 안에 네이버 로그인이 확인되지 않았습니다. 로그인 후 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
  }
  await sleep(1200);
  const auth = await getAuthCookies(context);
  if (auth.hasAut && !(auth.autExpires > 0)) {
    event("WARN", "NID_AUT 쿠키에 만료 시각이 없습니다(세션 쿠키). '로그인 상태 유지'를 켜고 로그인하면 다음 실행에서도 유지됩니다.");
  }
  event("LOGIN", "로그인 확인됨 — 같은 창으로 계속 진행합니다.");
}

async function ensureLoggedIn(context, page) {
  const auth = await getAuthCookies(context);
  if (auth.hasAut && auth.hasSes) {
    const det = await detectBlogId(context);
    if (det.loggedIn && det.blogId === BLOG_ID) return { auth: auth, det: det, via: "cookie" };
    if (det.loggedIn && det.blogId && det.blogId !== BLOG_ID) {
      throw new StageError(
        "account",
        "WRONG_ACCOUNT: 현재 로그인된 계정이 '" + det.blogId + "' 입니다. 이 스크립트는 '" + BLOG_ID + "' 전용입니다. savejeong 계정으로 로그인한 프로필에서 실행해 주세요.",
        EXIT.WRONG_ACCOUNT
      );
    }
    await waitForInteractiveLogin(context, page, "세션 만료 또는 계정 미확인");
  } else {
    await waitForInteractiveLogin(context, page, "로그인 쿠키 없음");
  }
  const res = await verifyAccountOrThrow(context);
  return { auth: res.auth, det: res.det, via: "interactive-login" };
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

// 눈에 보이는 버튼/링크/라벨 중 정규식에 맞는 것 하나를 찾아 클릭한다(가장 아래/작은 요소 우선 옵션).
async function clickByLabel(scope, src, flags, opts) {
  const o = opts || {};
  let found = null;
  try {
    found = await scope.evaluate(
      (arg) => {
        const rx = new RegExp(arg.src, arg.flags);
        const ex = arg.excludeSrc ? new RegExp(arg.excludeSrc, "i") : null;
        const normT = (s) => String(s || "").replace(/\s+/g, " ").trim();
        const nodes = Array.from(document.querySelectorAll(arg.sel));
        const hits = [];
        for (const el of nodes) {
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
          const lb = normT(
            el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("alt") || el.innerText || el.value || ""
          );
          if (!lb || lb.length > arg.maxLen) continue;
          if (!rx.test(lb)) continue;
          if (ex && ex.test(lb)) continue;
          hits.push({ el: el, lb: lb, top: r.top, area: r.width * r.height });
        }
        if (!hits.length) return null;
        if (arg.preferBottom) hits.sort((a, b) => b.top - a.top || a.area - b.area);
        else hits.sort((a, b) => a.area - b.area);
        document.querySelectorAll("[data-sepick-click]").forEach((x) => x.removeAttribute("data-sepick-click"));
        hits[0].el.setAttribute("data-sepick-click", "1");
        return { label: hits[0].lb, count: hits.length };
      },
      {
        src: src,
        flags: flags || "i",
        maxLen: o.maxLen || 30,
        excludeSrc: o.excludeSrc || "",
        preferBottom: !!o.preferBottom,
        sel: o.sel || "button, a, [role='button'], input[type='button'], input[type='submit'], input[type='image'], label",
      }
    );
  } catch (e) {
    return null;
  }
  if (!found) return null;
  const loc = scope.locator("[data-sepick-click='1']").first();
  const ok = await clickLoc(loc, T(4000));
  return ok ? found : null;
}

async function frameText(frame) {
  try {
    return await frame.evaluate(() => (document.body ? document.body.innerText || "" : ""));
  } catch (e) {
    return "";
  }
}

function isLoginUrl(u) {
  return /nidlogin|nid\.naver\.com\/nidlogin/i.test(String(u || ""));
}

async function detectCaptcha(page) {
  let scopes = [];
  try {
    scopes.push(page.mainFrame());
  } catch (e) {}
  try {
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

async function frameLooksLikeEditor(frame) {
  try {
    return await frame.evaluate((sel) => {
      try {
        if (document.querySelector(sel)) return true;
      } catch (e) {}
      return false;
    }, S.editorOrTitle);
  } catch (e) {
    return false;
  }
}

async function getEditorFrame(page) {
  // 수정 화면(PostUpdateForm)은 최상위 문서에 에디터가 있고, 글쓰기 화면은 iframe#mainFrame 안에 있다.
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
  const deadline = Date.now() + (timeoutMs == null ? EDITOR_WAIT_MS : timeoutMs);
  while (Date.now() < deadline) {
    let u = "";
    try {
      u = page.url();
    } catch (e) {}
    if (isLoginUrl(u)) {
      throw new StageError("login", "LOGIN_REQUIRED: 수정 화면이 네이버 로그인 페이지로 이동했습니다.", EXIT.LOGIN_REQUIRED);
    }
    if (await detectCaptcha(page)) {
      throw new StageError("captcha", "CAPTCHA_DETECTED: 보안문자가 감지되어 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
    }
    const fr = await getEditorFrame(page);
    if (fr) {
      try {
        await dismissPopups(fr);
      } catch (e) {}
      const t = await firstVisible(fr, S.title, 0);
      if (t) return fr;
      const b = await firstVisible(fr, S.bodyModule, 0);
      if (b) return fr;
    }
    await sleep(T(400));
  }
  return null;
}

async function editorStats(frame) {
  try {
    return await frame.evaluate(() => {
      const pick = (sels) => {
        for (const s of sels) {
          const el = document.querySelector(s);
          if (el) return el;
        }
        return null;
      };
      const titleEl = pick([".se-documentTitle .se-text-paragraph", ".se-documentTitle", "[data-a11y-title='제목']"]);
      const title = titleEl ? String(titleEl.innerText || titleEl.textContent || "").trim() : "";
      return {
        title: title,
        components: document.querySelectorAll(".se-component").length,
        images: document.querySelectorAll("img.se-image-resource, .se-component.se-image").length,
      };
    });
  } catch (e) {
    return { title: "", components: -1, images: -1 };
  }
}

function titleMatches(post, got) {
  const g = titleKey(got);
  const e = titleKey(post.title);
  if (!g) return false;
  if (g === e) return true;
  const probe = e.slice(0, 12);
  if (probe.length < 6) return g.includes(e);
  return g.includes(probe);
}

async function gotoPage(ctx, page, url) {
  event("NAV", "opening " + url);
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: T(35000) });
  } catch (e) {
    event("WARN", "goto 오류(계속 진행): " + shortErr(e));
  }
  await sleep(T(1000));
}

function attachDialogHandler(page, ctx) {
  page.on("dialog", async (d) => {
    const msg = String(d.message() || "").replace(/\s+/g, " ").slice(0, 200);
    const rec = { type: d.type(), message: msg, at: Date.now() };
    ctx.dialogs.push(rec);
    event("DIALOG", d.type() + ": " + msg);
    try {
      await d.accept();
    } catch (e) {}
  });
}

// ------------------------------------------------------------------ 카테고리 관리 화면

async function probeCategoryScope(frame) {
  try {
    return await frame.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll("input.cat_input"));
      const add = document.querySelector("img._addCategoryView, [class*='_addCategoryView']");
      const nameEl = document.querySelector("#category_name");
      const txt = (document.body ? document.body.innerText : "") || "";
      const hasWhole = /카테고리\s*전체보기/.test(txt);
      const hasAddTxt = /카테고리\s*추가/.test(txt);
      let score = 0;
      if (inputs.length) score += 10;
      if (add) score += 6;
      if (nameEl) score += 3;
      if (hasWhole) score += 4;
      if (hasAddTxt) score += 2;
      return { score: score, inputs: inputs.map((i) => i.value), hasAdd: !!add, hasName: !!nameEl, hasWhole: hasWhole, hasAddTxt: hasAddTxt, url: location.href };
    });
  } catch (e) {
    return null;
  }
}

async function waitForCategoryScope(page, timeoutMs) {
  const deadline = Date.now() + Math.max(0, timeoutMs || 0);
  let best = null;
  for (;;) {
    try {
      if (isLoginUrl(page.url())) return { login: true };
    } catch (e) {}
    let frames = [];
    try {
      frames = page.frames();
    } catch (e) {}
    for (const fr of frames) {
      const p = await probeCategoryScope(fr);
      if (p && p.score > (best ? best.score : 0)) best = { frame: fr, score: p.score, probe: p };
    }
    if (best && best.score >= 4) return best;
    if (Date.now() >= deadline) return best && best.score >= 3 ? best : null;
    await sleep(T(400));
  }
}

async function clickAdminMenuToCategory(ctx, page) {
  // 새 관리자(admin.blog.naver.com/<blogId>)에서 '메뉴·글·동영상 관리' → '블로그' 로 이동 시도(폴백).
  const scopes = () => {
    const out = [];
    try {
      out.push(page.mainFrame());
      for (const f of page.frames()) if (!out.includes(f)) out.push(f);
    } catch (e) {}
    return out;
  };
  for (const s of scopes()) {
    const hit = await clickByLabel(s, "메뉴\\s*[·ㆍ•・]?\\s*글\\s*[·ㆍ•・]?\\s*동영상\\s*관리", "i", {
      maxLen: 30,
      sel: "a, button, [role='button'], li, span, strong, div",
    });
    if (hit) {
      event("MENU", "clicked '" + hit.label + "'");
      await sleep(1500);
      break;
    }
  }
  for (const s of scopes()) {
    const hit = await clickByLabel(s, "^블로그$|^블로그\\s*\\(?카테고리\\s*관리\\)?$", "i", {
      maxLen: 20,
      excludeSrc: "프롤로그|상단|지도|서재|태그|이웃",
      sel: "a, button, [role='button'], li, span, strong",
    });
    if (hit) {
      event("MENU", "clicked '" + hit.label + "'");
      await sleep(1800);
      break;
    }
  }
}

async function openCategoryPage(ctx, page) {
  const attempts = [
    { url: URLS.adminCategory, via: "config/blog", menu: false },
    { url: URLS.adminMain, via: "admin-main-menu", menu: true },
    { url: URLS.adminLegacy, via: "AdminMain.naver", menu: true },
  ];
  for (const a of attempts) {
    await gotoPage(ctx, page, a.url);
    await sleep(T(600));
    if (isLoginUrl(page.url())) {
      await waitForInteractiveLogin(ctx.context, page, "관리 화면 로그인 필요");
      await gotoPage(ctx, page, a.url);
      await sleep(T(800));
    }
    if (a.menu) await clickAdminMenuToCategory(ctx, page);
    let scope = await waitForCategoryScope(page, T(a.menu ? 8000 : 15000));
    if (scope && scope.login) {
      // 관리 페이지가 스크립트로 nidlogin 으로 넘긴 경우: 로그인 창 대기 후 같은 주소를 다시 연다.
      await waitForInteractiveLogin(ctx.context, page, "관리 화면 로그인 필요");
      await gotoPage(ctx, page, a.url);
      await sleep(T(800));
      if (a.menu) await clickAdminMenuToCategory(ctx, page);
      scope = await waitForCategoryScope(page, T(a.menu ? 8000 : 15000));
    }
    if (scope && scope.frame) {
      event("CATEGORY_PAGE", "found via=" + a.via + " score=" + scope.score + " iframe=" + (scope.frame === page.mainFrame() ? "top" : scope.probe.url));
      return { frame: scope.frame, probe: scope.probe, via: a.via, url: page.url() };
    }
    await shot(page, "diag_category_not_found_" + a.via);
    await dumpHtml(page, "category_not_found_" + a.via.replace(/[^a-z0-9]+/gi, "_"));
  }
  throw new StageError(
    "category-page",
    "카테고리 관리 화면(iframe[name=papermain] / input.cat_input / img._addCategoryView)을 찾지 못했습니다. logs\\addcat_dump_* 를 확인해 주세요.",
    EXIT.UNEXPECTED_DOM
  );
}

async function readCategoryNames(frame) {
  try {
    return await frame.evaluate(() => {
      const out = [];
      const seen = new Set();
      const push = (s) => {
        const t = String(s || "").replace(/\s+/g, " ").trim();
        if (t && !seen.has(t)) {
          seen.add(t);
          out.push(t);
        }
      };
      for (const i of document.querySelectorAll("input.cat_input")) push(i.value);
      if (out.length === 0) {
        const sels = ["li", "[class*='category'] li", ".cat_list li", "#categoryList li", "[class*='cat_list'] li"];
        let list = [];
        for (const s of sels) {
          try {
            list = Array.from(document.querySelectorAll(s));
          } catch (e) {
            list = [];
          }
          if (list.length) break;
        }
        for (const el of list) {
          const t = String(el.innerText || "").replace(/\(\s*\d+\s*\)/g, " ").replace(/\s+/g, " ").trim();
          if (t && t.length < 40) push(t);
        }
      }
      return out;
    });
  } catch (e) {
    return [];
  }
}

function countCategory(names, target) {
  const c = canonCat(target);
  return (names || []).filter((n) => canonCat(n) === c).length;
}
function hasCategory(names, target) {
  return countCategory(names, target) > 0;
}

async function discardUnsavedCategory(ctx, page) {
  // 저장하지 않은 편집은 페이지를 다시 열어 버린다(문서 권장 절차). beforeunload 대화상자는 핸들러가 수락한다.
  try {
    await gotoPage(ctx, page, URLS.adminCategory);
  } catch (e) {}
}

async function addCategory(ctx, page, frame, name) {
  event("CAT", "추가 시작: '" + name + "'");
  // 1) '카테고리 전체보기' 선택 (다른 카테고리를 선택한 채 추가하면 그 하위 카테고리가 된다)
  const whole = await clickByLabel(frame, "카테고리\\s*전체보기", "i", {
    maxLen: 20,
    sel: "a, button, li, span, strong, em, div, dt, dd, h3, h4, p",
  });
  if (whole) {
    event("CAT", "'카테고리 전체보기' 클릭 (" + whole.label + ")");
    await sleep(T(500));
  } else {
    event("WARN", "'카테고리 전체보기' 를 찾지 못했습니다 — 현재 선택 상태 그대로 진행합니다.");
  }
  await shot(page, "03_before_add_click");

  // 2) 추가 버튼
  const beforeCount = await frame.locator("input.cat_input").count().catch(() => 0);
  let add = await firstVisible(frame, ["img._addCategoryView", "[class*='_addCategoryView']"], T(3000));
  if (add) {
    await clickLoc(add.loc, T(4000));
    event("CAT", "추가 버튼 클릭 (" + add.selector + ")");
  } else {
    const c = await clickByLabel(frame, "카테고리\\s*추가", "i", {
      maxLen: 20,
      excludeSrc: "삭제|구분선|순서",
      sel: "a, button, li, span, strong, em, div",
    });
    if (!c) throw new StageError("category-add", "카테고리 추가 버튼(img._addCategoryView / '카테고리 추가')을 찾지 못했습니다.", EXIT.UNEXPECTED_DOM);
    event("CAT", "추가 버튼(label) 클릭: " + c.label);
  }
  await sleep(T(700));

  // 3) 새 input.cat_input 이 생길 때까지 대기
  let inputs = frame.locator("input.cat_input");
  let n2 = 0;
  const deadline = Date.now() + T(6000);
  while (Date.now() < deadline) {
    n2 = await inputs.count().catch(() => 0);
    if (n2 > beforeCount) break;
    await sleep(200);
  }
  if (n2 <= beforeCount) {
    await shot(page, "error_category_no_new_input");
    await dumpHtml(page, "category_no_new_input");
    await discardUnsavedCategory(ctx, page);
    throw new StageError("category-add", "추가 버튼 클릭 후 새 input.cat_input 이 생기지 않았습니다 (before=" + beforeCount + ", after=" + n2 + ").", EXIT.UNEXPECTED_DOM);
  }
  const newInput = inputs.nth(n2 - 1);
  await newInput.scrollIntoViewIfNeeded({ timeout: T(3000) }).catch(() => {});
  await newInput.click({ timeout: T(4000) }).catch(() => {});
  await newInput.fill(name).catch(() => {});
  await sleep(250);
  await newInput.press("Enter").catch(() => {});
  await sleep(450);
  let val = await newInput.inputValue().catch(() => "");
  if (canonCat(val) !== canonCat(name)) {
    event("WARN", "input.cat_input 값이 다릅니다('" + val + "') — 타이핑으로 재시도");
    await newInput.click({ timeout: T(3000) }).catch(() => {});
    await newInput.press("Control+A").catch(() => {});
    await newInput.press("Backspace").catch(() => {});
    await newInput.pressSequentially(name, { delay: 25 }).catch(() => {});
    await sleep(250);
    await newInput.press("Enter").catch(() => {});
    await sleep(450);
    val = await newInput.inputValue().catch(() => "");
  }
  if (canonCat(val) !== canonCat(name)) {
    await shot(page, "error_category_name_not_entered");
    await dumpHtml(page, "category_name_not_entered");
    await discardUnsavedCategory(ctx, page);
    throw new StageError("category-name", "카테고리 이름 입력이 확인되지 않았습니다: '" + val + "'", EXIT.UNEXPECTED_DOM);
  }
  event("CAT", "이름 입력 확인: '" + val + "'");

  // 4) 오른쪽 #category_name 동기화 확인 (있을 때만)
  let rightVal = null;
  try {
    if ((await frame.locator("#category_name").count()) > 0) rightVal = await frame.locator("#category_name").first().inputValue();
  } catch (e) {}
  if (rightVal != null) {
    event("CAT", "#category_name=" + rightVal);
    if (canonCat(rightVal) !== canonCat(name)) {
      await newInput.evaluate((el) => {
        try {
          el.dispatchEvent(new Event("change", { bubbles: true }));
          el.blur();
        } catch (e) {}
      }).catch(() => {});
      await sleep(400);
      rightVal = await frame.locator("#category_name").first().inputValue().catch(() => "");
      if (canonCat(rightVal) !== canonCat(name)) {
        await shot(page, "error_category_name_mismatch");
        await dumpHtml(page, "category_name_mismatch");
        await discardUnsavedCategory(ctx, page);
        throw new StageError("category-name", "오른쪽 카테고리명(#category_name)이 '" + rightVal + "' 로 입력값과 다릅니다. 저장하지 않고 중단했습니다.", EXIT.UNEXPECTED_DOM);
      }
    }
  }
  await shot(page, "04_category_name_entered");

  // 5) 저장(확인) — 프레임 안, 없으면 바깥 관리 페이지에서 찾음
  let saveHit = await clickByLabel(frame, "^(확인|저장|적용)$", "i", {
    maxLen: 6,
    preferBottom: true,
    excludeSrc: "취소|삭제|닫기",
    sel: "a, button, input[type='button'], input[type='submit'], input[type='image'], [role='button'], span, strong",
  });
  if (!saveHit) {
    try {
      saveHit = await clickByLabel(page.mainFrame(), "^(확인|저장|적용)$", "i", {
        maxLen: 6,
        preferBottom: true,
        excludeSrc: "취소|삭제|닫기",
        sel: "a, button, input[type='button'], input[type='submit'], input[type='image'], [role='button'], span, strong",
      });
    } catch (e) {}
  }
  if (!saveHit) {
    await shot(page, "error_category_no_save_button");
    await dumpHtml(page, "category_no_save_button");
    await discardUnsavedCategory(ctx, page);
    throw new StageError("category-save", "카테고리 저장(확인) 버튼을 찾지 못했습니다.", EXIT.UNEXPECTED_DOM);
  }
  event("CAT", "저장 버튼 클릭: '" + saveHit.label + "'");
  await sleep(T(1200));
  try {
    await page.waitForLoadState("networkidle", { timeout: T(6000) });
  } catch (e) {}
  await sleep(T(800));
  await shot(page, "05_after_save_click");
}

async function ensureCategory(ctx, page, args) {
  const open = await openCategoryPage(ctx, page);
  const names = await readCategoryNames(open.frame);
  event("CATEGORY", "현재 카테고리 " + names.length + "개: " + names.join(" | "));
  await shot(page, "02_category_before");
  if (hasCategory(names, TARGET_CATEGORY)) {
    const cnt = countCategory(names, TARGET_CATEGORY);
    event("CATEGORY", "EXISTS: '" + TARGET_CATEGORY + "' (count=" + cnt + ")");
    if (cnt > 1) event("WARN", "같은 이름 카테고리가 " + cnt + "개 보입니다 — 중복 확인 필요");
    return { existed: true, created: false, verified: true, before: names };
  }
  event("CATEGORY", "NOT_FOUND: '" + TARGET_CATEGORY + "' — 새로 만듭니다.");
  if (args.dryRun) {
    event("DRY-RUN", "카테고리 '" + TARGET_CATEGORY + "' 가 없습니다. 실제 실행이면 여기서 추가합니다. (dry-run: 저장하지 않음)");
    return { existed: false, created: false, verified: false, wouldCreate: true, before: names };
  }
  await addCategory(ctx, page, open.frame, TARGET_CATEGORY);

  // 새로고침(재이동)으로 실제 저장 확인
  const again = await openCategoryPage(ctx, page);
  const names2 = await readCategoryNames(again.frame);
  const cnt = countCategory(names2, TARGET_CATEGORY);
  await shot(page, "06_category_after_reload");
  if (cnt < 1) {
    throw new StageError(
      "category-verify",
      "카테고리 저장 후 새로고침에서 '" + TARGET_CATEGORY + "' 를 확인하지 못했습니다. names=" + names2.join(" | "),
      EXIT.UNCONFIRMED
    );
  }
  if (cnt > 1) event("WARN", "동일 이름 카테고리 " + cnt + "개 감지 — 중복 확인 필요");
  event("CATEGORY", "ADDED & VERIFIED: '" + TARGET_CATEGORY + "' (count=" + cnt + ")");
  return { existed: false, created: true, verified: true, before: names, after: names2 };
}

// ------------------------------------------------------------------ 발행 설정 패널 / 카테고리 변경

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
  let opened = false;
  const opener = await firstVisible(frame, S.publishOpen, T(8000));
  if (opener) {
    await clickLoc(opener.loc, T(6000));
    event("PANEL", "clicked publish opener (" + opener.selector + ")");
    opened = true;
  } else {
    const c = await clickByLabel(frame, "^(발행|발행하기|수정|수정하기|수정\\s*완료)$", "i", {
      maxLen: 12,
      excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정",
    });
    if (c) {
      event("PANEL", "opened via label fallback: " + c.label);
      opened = true;
    }
  }
  if (!opened) {
    try {
      const cm = await clickByLabel(page.mainFrame(), "^(발행|발행하기|수정|수정하기|수정\\s*완료)$", "i", {
        maxLen: 12,
        excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정",
      });
      if (cm) {
        event("PANEL", "opened via main-frame label: " + cm.label);
        opened = true;
      }
    } catch (e) {}
  }
  if (!opened) throw new StageError("publish-panel", "발행(수정) 버튼을 찾지 못했습니다.", EXIT.UNEXPECTED_DOM);
  await sleep(T(700));
  const deadline = Date.now() + T(15000);
  while (Date.now() < deadline) {
    if (await layerOpen(frame)) {
      await sleep(T(500));
      return true;
    }
    const cat = await firstVisible(frame, S.categoryOpen, 0);
    if (cat) {
      await sleep(T(300));
      return true;
    }
    await sleep(T(250));
  }
  throw new StageError("publish-panel", "발행 설정 패널(layer_publish)이 열리지 않았습니다.", EXIT.UNEXPECTED_DOM);
}

async function closePublishPanel(page, frame) {
  for (let i = 0; i < 4; i++) {
    if (!(await layerOpen(frame))) return true;
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(T(450));
  }
  return !(await layerOpen(frame));
}

async function readSelectedCategory(frame) {
  try {
    return await frame.evaluate((sels) => {
      const normT = (s) => String(s || "").replace(/\s+/g, " ").trim();
      for (const sel of sels) {
        let els = [];
        try {
          els = Array.from(document.querySelectorAll(sel));
        } catch (e) {
          continue;
        }
        for (const el of els) {
          const r = el.getBoundingClientRect();
          if (r.width > 2 && r.height > 2) {
            const t = normT(el.innerText || el.getAttribute("title") || el.textContent || "");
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

async function readCategoryLists(frame) {
  // 후보 셀렉터 그룹별로 목록을 읽는다.
  // (글쓰기 에디터: div.option_category li.item__ / 수정 화면: [class*='selectbox'] li)
  const lists = [];
  const seenSig = new Set();
  for (const sel of S.categoryItems) {
    let loc = null;
    let n = 0;
    try {
      loc = frame.locator(sel);
      n = await loc.count();
    } catch (e) {
      continue;
    }
    if (!n) continue;
    const names = [];
    for (let i = 0; i < Math.min(n, 80); i++) {
      const t = await loc.nth(i).innerText().catch(() => "");
      names.push(norm(t));
    }
    const sig = names.join("|");
    if (seenSig.has(sig)) continue;
    seenSig.add(sig);
    lists.push({ sel: sel, names: names, loc: loc });
  }
  return lists;
}

async function selectTargetCategory(page, frame, target) {
  const tc = canonCat(target);
  const findIdx = (names) => {
    let idx = names.findIndex((x) => norm(x) === norm(target));
    if (idx >= 0) return idx;
    const hits = [];
    names.forEach((x, i) => {
      if (canonCat(x) === tc) hits.push(i);
    });
    if (hits.length === 1) return hits[0];
    const part = [];
    names.forEach((x, i) => {
      const cx = canonCat(x);
      if (cx && tc && (cx.indexOf(tc) >= 0 || tc.indexOf(cx) >= 0) && cx.length >= 4) part.push(i);
    });
    if (part.length === 1) return part[0];
    return -1;
  };
  try {
    const btn = await firstVisible(frame, S.categoryOpen, T(5000));
    if (!btn) return { selected: false, shown: "", names: [], reason: "no-category-button" };
    const expanded = await btn.loc.getAttribute("aria-expanded").catch(() => null);
    if (expanded !== "true") {
      await clickLoc(btn.loc);
      await sleep(T(800));
    }
    let lists = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      lists = await readCategoryLists(frame);
      if (lists.length) break;
      await sleep(T(500));
    }
    if (!lists.length) {
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(T(300));
      return { selected: false, shown: "", names: [], reason: "no-items" };
    }
    // 정확 일치가 있는 목록을 우선, 없으면 포함 일치가 있는 목록, 그래도 없으면 첫 목록.
    const hasExact = (l) => l.names.some((x) => canonCat(x) === tc);
    const hasPart = (l) => l.names.some((x) => { const cx = canonCat(x); return cx && tc && (cx.includes(tc) || tc.includes(cx)) && cx.length >= 4; });
    const chosen = lists.find(hasExact) || lists.find(hasPart) || lists[0];
    const names = chosen.names;
    const idx = findIdx(names);
    if (idx < 0) {
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(T(300));
      return { selected: false, shown: "", names: names, reason: "not-found" };
    }
    const loc = chosen.loc;
    try {
      await loc.nth(idx).click({ timeout: T(4000) });
    } catch (e) {
      await loc.nth(idx).evaluate((el) => el.click()).catch(() => {});
    }
    await sleep(T(800));
    const shown = await readSelectedCategory(frame);
    return { selected: canonCat(shown) === tc, shown: shown, name: names[idx], names: names };
  } catch (e) {
    event("WARN", "카테고리 선택 중 오류: " + shortErr(e));
    try {
      await page.keyboard.press("Escape");
    } catch (e2) {}
    return { selected: false, shown: "", names: [], reason: "error:" + shortErr(e) };
  }
}

function looksPublished(u) {
  if (!u) return false;
  const s = String(u);
  if (/PostUpdateForm|PostWriteForm|Redirect=Write/i.test(s)) return false;
  if (/[?&]logNo=\d+/.test(s)) return true;
  const noProto = s.replace(/^https?:\/\//i, "");
  try {
    return new RegExp("(?:^|/)" + BLOG_ID + "/\\d{6,}").test(noProto);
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

async function clickConfirmUpdate(ctx, page, frame) {
  const btn = await firstVisible(frame, S.publishConfirm, T(8000));
  if (btn) {
    await clickLoc(btn.loc, T(6000));
    return btn.selector;
  }
  const c = await clickByLabel(frame, "^(발행|발행하기|수정|수정하기|수정\\s*완료|수정\\s*발행)$", "i", {
    maxLen: 12,
    preferBottom: true,
    excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기|발행\\s*설정",
  });
  if (c) return "label:" + c.label;
  throw new StageError("update", "최종 발행/수정(확인) 버튼을 찾지 못했습니다.", EXIT.UNEXPECTED_DOM);
}

async function waitForUpdateDone(ctx, page, frame, post) {
  // 주의: 클릭 직후 바로 이동이 끝나 있을 수 있으므로 '시작 URL 과 달라짐' 조건을 쓰지 않는다.
  // looksPublished() 는 PostUpdateForm/수정 URL 을 이미 제외하므로 현재 URL 이 공개 글이면 완료로 본다.
  const dialogStart = ctx.dialogs.length;
  const deadline = Date.now() + T(90000);
  let confirmClicks = 0;
  let sawCompletionText = false;
  while (Date.now() < deadline) {
    await sleep(T(400));
    for (let i = dialogStart; i < ctx.dialogs.length; i++) {
      const m = (ctx.dialogs[i] && ctx.dialogs[i].message) || "";
      if (/(수정|변경|발행|등록|저장)\s*이?\s*완료|(수정|변경|발행|등록)되었습니다/.test(m)) {
        return { via: "dialog", url: page.url(), message: m };
      }
    }
    let url = "";
    try {
      url = page.url();
    } catch (e) {}
    if (url && looksPublished(url)) return { via: "url", url: url };

    const scopes = [];
    try {
      scopes.push(frame);
    } catch (e) {}
    try {
      const mf = page.mainFrame();
      if (!scopes.includes(mf)) scopes.push(mf);
    } catch (e) {}
    try {
      for (const f of page.frames()) if (!scopes.includes(f)) scopes.push(f);
    } catch (e) {}
    for (const f of scopes) {
      let txt = "";
      try {
        txt = await f.evaluate(() => (document.body ? document.body.innerText || "" : ""));
      } catch (e) {
        continue;
      }
      if (!txt) continue;
      if (confirmClicks < 4 && /(수정|변경|발행|등록|저장)\s*하시겠|정말\s*(수정|발행|저장)/.test(txt)) {
        let c = await clickByLabel(f, "^(확인|예|네|계속)$", "i", { maxLen: 8, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기" });
        if (!c) {
          c = await clickByLabel(f, "^(수정|발행|완료|저장|수정\\s*발행|발행하기)$", "i", {
            maxLen: 12,
            preferBottom: true,
            excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기",
          });
        }
        if (c) {
          confirmClicks += 1;
          event("MOVE", post.logNo + " confirm dialog clicked: " + c.label);
          await sleep(T(1000));
          break;
        }
      }
      if (/(수정|변경|발행|등록)\s*이?\s*완료|(수정|변경|발행|등록)되었습니다|블로그\s*보기|글\s*보기/.test(txt)) {
        sawCompletionText = true;
        try {
          const hrefs = await f.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map((a) => a.href));
          const h = (hrefs || []).find((x) => looksPublished(x));
          if (h) return { via: "completion-link", url: h };
        } catch (e) {}
        const d = await clickByLabel(f, "블로그\\s*보기|글\\s*보기|^확인$", "i", { maxLen: 16, excludeSrc: "예약|취소|삭제" });
        if (d) {
          event("MOVE", post.logNo + " completion button clicked: " + d.label);
          await sleep(T(1200));
        }
        return { via: "completion-text", url: page.url() };
      }
    }
  }
  return { via: sawCompletionText ? "text-timeout" : "timeout", url: "" };
}

// ------------------------------------------------------------------ 글 1편 이동 / dry-run

async function clickEditInPostView(ctx, page) {
  // 폴백: 공개 글 화면(iframe#mainFrame 포함)에서 '수정' 버튼을 찾아 클릭한다.
  const scopes = [];
  try {
    scopes.push(page.mainFrame());
    for (const f of page.frames()) if (!scopes.includes(f)) scopes.push(f);
  } catch (e) {}
  for (const s of scopes) {
    const hit = await clickByLabel(s, "^(수정|수정하기|글\\s*수정)$", "i", {
      maxLen: 12,
      excludeSrc: "삭제|복사|이동|비공개|댓글|신고|취소",
    });
    if (hit) {
      event("FALLBACK", "공개 글 화면에서 '" + hit.label + "' 버튼 클릭");
      await sleep(T(2000));
      return true;
    }
  }
  return false;
}

async function pickEditorPage(ctx, page, waitMs) {
  // 클릭으로 새 탭이 열렸을 수 있으니 컨텍스트의 모든 페이지에서 에디터를 찾는다. 없으면 page 에서 대기.
  let pages = [];
  try {
    pages = ctx.context.pages();
  } catch (e) {}
  for (const p of pages) {
    try {
      if (isLoginUrl(p.url())) continue;
      const fr = await getEditorFrame(p);
      if (fr) return { page: p, frame: fr };
    } catch (e) {}
  }
  const fr = await waitForEditor(page, waitMs == null ? T(25000) : waitMs);
  return fr ? { page: page, frame: fr } : null;
}

async function openEditForPost(ctx, page, post) {
  await gotoPage(ctx, page, editUrl(post.logNo));
  if (isLoginUrl(page.url())) {
    await waitForInteractiveLogin(ctx.context, page, "수정 화면 로그인 필요");
    await gotoPage(ctx, page, editUrl(post.logNo));
  }
  let frame = await waitForEditor(page, EDITOR_WAIT_MS);
  if (!frame) {
    // 폴백: 공개 글 주소로 이동해 '수정' 버튼 클릭 → 에디터가 열린 페이지(새 탭 포함) 찾기
    event("FALLBACK", "PostUpdateForm 직접 열기에서 에디터가 없음 → 공개 글 " + postUrl(post.logNo) + " 의 수정 버튼 클릭 시도");
    await gotoPage(ctx, page, postUrl(post.logNo));
    const clicked = await clickEditInPostView(ctx, page);
    if (clicked) {
      const picked = await pickEditorPage(ctx, page, T(25000));
      if (picked) {
        page = picked.page;
        frame = picked.frame;
        ctx.page = page;
        event("FALLBACK", "수정 버튼 경유 에디터 열림 url=" + String(page.url()).slice(0, 140));
      }
    }
  }
  if (!frame) {
    await shot(page, "error_" + post.key + "_no_editor");
    await dumpHtml(page, "no_editor_" + post.key);
    throw new StageError("edit-open", "수정 화면(에디터)을 열지 못했습니다: " + post.logNo + " url=" + String(page.url()).slice(0, 140), EXIT.UNEXPECTED_DOM);
  }
  await sleep(T(500));
  const stats = await editorStats(frame);
  if (!titleMatches(post, stats.title)) {
    await shot(page, "error_" + post.key + "_title_mismatch");
    await dumpHtml(page, "title_mismatch_" + post.key);
    throw new StageError(
      "edit-target",
      "수정 화면 제목이 대상 글과 다릅니다. 다른 글을 건드리지 않기 위해 중단합니다. got='" + String(stats.title).slice(0, 60) + "' expected='" + post.title.slice(0, 60) + "'",
      EXIT.UNEXPECTED_DOM
    );
  }
  return { page: page, frame: frame, stats: stats };
}

async function dryRunOne(ctx, page, post, idx, total) {
  const tag = "[" + idx + "/" + total + "] " + post.logNo;
  event("DRY-RUN", tag + " 수정 화면 읽기 전용 점검");
  const opened = await openEditForPost(ctx, page, post);
  page = opened.page;
  const frame = opened.frame;
  event("DRY-RUN", tag + " 제목 확인 OK components=" + opened.stats.components + " images=" + opened.stats.images);
  await shot(page, "dry_" + post.key + "_loaded");

  await openPublishPanel(page, frame);
  const cur = await readSelectedCategory(frame);
  await shot(page, "dry_" + post.key + "_panel");
  let listHasTarget = null;
  let listCount = 0;
  try {
    const btn = await firstVisible(frame, S.categoryOpen, T(3000));
    if (btn) {
      const exp = await btn.loc.getAttribute("aria-expanded").catch(() => null);
      if (exp !== "true") {
        await clickLoc(btn.loc);
        await sleep(700);
      }
      const lists = await readCategoryLists(frame);
      listCount = lists.reduce((m, l) => Math.max(m, l.names.length), 0);
      listHasTarget = lists.some((l) => l.names.some((x) => canonCat(x) === canonCat(TARGET_CATEGORY)));
    }
  } catch (e) {}
  await closePublishPanel(page, frame);
  await shot(page, "dry_" + post.key + "_closed");
  event("DRY-RUN", tag + " panel category='" + cur + "' targetInList=" + listHasTarget + " listCount=" + listCount);
  return {
    logNo: post.logNo,
    key: post.key,
    title: post.title,
    action: "dry-run",
    ok: true,
    panelCategory: cur,
    alreadyTarget: canonCat(cur) === canonCat(TARGET_CATEGORY),
    targetInList: listHasTarget,
  };
}

async function moveOne(ctx, page, post, idx, total) {
  const tag = "[" + idx + "/" + total + "] " + post.logNo;
  event("MOVE", tag + " 시작 title=" + post.title.slice(0, 60));
  const opened = await openEditForPost(ctx, page, post);
  page = opened.page;
  const frame = opened.frame;
  const beforeStats = opened.stats;
  event("MOVE", tag + " 에디터 로드·제목 확인 OK components=" + beforeStats.components + " images=" + beforeStats.images);
  await shot(page, "10_" + post.key + "_loaded");

  await openPublishPanel(page, frame);
  await shot(page, "11_" + post.key + "_panel");
  const currentCat = await readSelectedCategory(frame);
  event("CATEGORY", tag + " 현재 패널 카테고리='" + currentCat + "'");
  if (canonCat(currentCat) === canonCat(TARGET_CATEGORY)) {
    await closePublishPanel(page, frame);
    event("MOVE", tag + " 이미 '" + TARGET_CATEGORY + "' — 변경 없이 건너뜁니다.");
    return { logNo: post.logNo, key: post.key, title: post.title, action: "already-in-target", ok: true, panelCategory: currentCat };
  }

  const sel = await selectTargetCategory(page, frame, TARGET_CATEGORY);
  if (!sel.selected) {
    await shot(page, "error_" + post.key + "_category_select");
    await dumpHtml(page, "category_select_" + post.key);
    await closePublishPanel(page, frame);
    throw new StageError(
      "category-select",
      tag + " 발행 패널에서 '" + TARGET_CATEGORY + "' 를 선택하지 못했습니다. reason=" + (sel.reason || "") + " shown='" + (sel.shown || "") + "' have=" + (sel.names || []).join(" | "),
      EXIT.UNEXPECTED_DOM
    );
  }
  event("CATEGORY", tag + " 선택됨: '" + sel.name + "' (표시값='" + sel.shown + "')");
  await shot(page, "12_" + post.key + "_selected");

  // 안전 확인: 제목·컴포넌트 수가 그대로인지 (본문·이미지를 건드리지 않았는지)
  const afterStats = await editorStats(frame);
  if (beforeStats.components >= 0 && afterStats.components !== beforeStats.components) {
    await closePublishPanel(page, frame);
    throw new StageError("safety", tag + " 카테고리 선택 중 에디터 컴포넌트 수가 바뀌었습니다(" + beforeStats.components + "→" + afterStats.components + "). 저장하지 않고 중단합니다.", EXIT.UNEXPECTED_DOM);
  }
  if (titleKey(afterStats.title) !== titleKey(beforeStats.title)) {
    await closePublishPanel(page, frame);
    throw new StageError("safety", tag + " 제목이 바뀌었습니다. 저장하지 않고 중단합니다.", EXIT.UNEXPECTED_DOM);
  }

  const clicked = await clickConfirmUpdate(ctx, page, frame);
  event("MOVE", tag + " 최종 확인 클릭: " + clicked);
  await shot(page, "13_" + post.key + "_confirm_clicked");

  const done = await waitForUpdateDone(ctx, page, frame, post);
  event("MOVE", tag + " 완료 신호 via=" + done.via + (done.url ? " url=" + String(done.url).slice(0, 120) : ""));
  await shot(page, "14_" + post.key + "_done");
  return {
    logNo: post.logNo,
    key: post.key,
    title: post.title,
    action: "moved",
    ok: true,
    panelCategoryBefore: currentCat,
    selected: sel.name,
    confirmClicked: true,
    completionVia: done.via,
    completionUrl: done.url || null,
  };
}

// ------------------------------------------------------------------ RSS 확인

function tagOf(block, tag) {
  const m = block.match(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i"));
  if (!m) return "";
  let v = m[1].trim();
  const c = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (c) v = c[1];
  else v = decodeXml(v);
  return String(v).trim();
}

function parseRss(xml) {
  const items = [];
  const byLogNo = new Map();
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml))) {
    const b = m[1];
    const link = tagOf(b, "link");
    const lm = link.match(/\/(\d{6,})(?:[?#]|$)/);
    const it = {
      title: decodeXml(tagOf(b, "title")),
      category: decodeXml(tagOf(b, "category")),
      link: link,
      logNo: lm ? lm[1] : "",
      pubDate: tagOf(b, "pubDate"),
    };
    items.push(it);
    if (it.logNo) byLogNo.set(it.logNo, it);
  }
  return { items: items, byLogNo: byLogNo };
}

async function fetchRss() {
  const url = URLS.rss + (URLS.rss.includes("?") ? "&" : "?") + "t=" + Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) savejeong-addcat/1.0", "Cache-Control": "no-cache" },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error("HTTP " + res.status);
  return parseRss(await res.text());
}

async function waitForRssVerified(targets, waitSec) {
  const deadline = Date.now() + Math.max(0, waitSec) * 1000;
  let statuses = {};
  let lastErr = null;
  let lastCount = 0;
  for (;;) {
    try {
      const rss = await fetchRss();
      lastCount = rss.items.length;
      statuses = {};
      let allOk = true;
      for (const p of targets) {
        const it = rss.byLogNo.get(p.logNo);
        if (!it) {
          statuses[p.logNo] = { exists: false, ok: false, category: null, reason: "NOT_IN_RSS" };
          allOk = false;
          continue;
        }
        const catOk = canonCat(it.category) === canonCat(TARGET_CATEGORY);
        const tk = titleKey(p.title);
        const rk = titleKey(it.title);
        const titleOk = rk === tk || rk.includes(tk.slice(0, 24)) || tk.includes(rk.slice(0, 24));
        statuses[p.logNo] = { exists: true, ok: catOk && titleOk, category: it.category, catOk: catOk, titleOk: titleOk };
        if (!(catOk && titleOk)) allOk = false;
      }
      lastErr = null;
      if (allOk) return { allOk: true, statuses: statuses, items: lastCount };
    } catch (e) {
      lastErr = shortErr(e);
    }
    if (Date.now() >= deadline) return { allOk: false, statuses: statuses, items: lastCount, error: lastErr };
    await sleep(3000);
  }
}

// ------------------------------------------------------------------ 요약/출력

function printSummary(ctx, args, results, verified, cat) {
  console.log("===== ADD_CAT_AND_MOVE_PLACES RESULT (" + ctx.mode + ") =====");
  console.log(
    "category: " + TARGET_CATEGORY + " | existed=" + cat.existed + " created=" + cat.created + " verified=" + cat.verified + (cat.wouldCreate ? " wouldCreate=1" : "")
  );
  for (const r of results) {
    console.log(
      "  " +
        r.logNo +
        " | " +
        (r.ok ? "OK" : "FAIL") +
        " | action=" +
        r.action +
        " | rss=" +
        (r.rssCategoryAfter || "-") +
        (r.rssVerified === undefined ? "" : " | rssVerified=" + (r.rssVerified ? "1" : "0")) +
        " | " +
        String(r.title || "").slice(0, 60)
    );
    if (r.error) console.log("      error: " + r.error);
    if (r.panelCategory !== undefined) console.log("      panelCategory: " + r.panelCategory + " | targetInList=" + r.targetInList);
  }
  if (verified) console.log("rss allOk=" + (verified.allOk ? "1" : "0") + (verified.error ? " error=" + verified.error : ""));
  console.log("logs: " + LOG_DIR + " | result: " + path.join(LOG_DIR, "add_cat_move_result.json"));
  console.log("======================================================");
}

// ------------------------------------------------------------------ 실행 흐름

async function run(ctx) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return EXIT.OK;
  }
  if (args.selftest) return runSelftest();
  if (args.unknown && args.unknown.length) {
    console.log(USAGE);
    throw new StageError("args", "알 수 없는 인자: " + args.unknown.join(" "), EXIT.ERROR);
  }
  const targets = selectTargets(args);
  ctx.mode = args.dryRun ? "dry-run" : "live";
  ensureLogsDir();
  event(
    "RUN",
    "start mode=" + ctx.mode + " category=" + TARGET_CATEGORY + " posts=" + targets.map((t) => t.logNo).join(",") + " home=" + HOME_DIR + " profile=" + PROFILE_DIR
  );

  // 0) 공개 RSS 사전 점검(읽기 전용)
  let rssBefore = null;
  try {
    rssBefore = await fetchRss();
    event("RSS", "pre-check items=" + rssBefore.items.length);
    for (const p of targets) {
      const it = rssBefore.byLogNo.get(p.logNo);
      event(
        "RSS",
        "before " + p.logNo + " category=" + (it ? it.category : "(NOT_IN_RSS)") + " titleMatch=" + (it ? (titleMatches(p, it.title) ? "1" : "0") : "-")
      );
    }
  } catch (e) {
    event("WARN", "RSS 사전 조회 실패(계속 진행): " + shortErr(e));
  }

  // 1) 브라우저 + 로그인 확인
  const pw = await loadPlaywright();
  const { context, channel } = await launchBrowser(pw.chromium);
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    attachDialogHandler(page, ctx);
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    const login = await ensureLoggedIn(context, page);
    event("LOGIN", "OK blogId=" + BLOG_ID + " via=" + login.via);
    await shot(page, "01_login_ok");

    // 2) 카테고리 확인/생성
    const cat = await ensureCategory(ctx, page, args);
    ctx.summary = { category: TARGET_CATEGORY, categoryResult: cat, posts: [] };

    // 3) 글 이동
    const results = [];
    let moveAbort = null;
    for (let i = 0; i < targets.length; i++) {
      const post = targets[i];
      const idx = i + 1;
      const pre = rssBefore ? rssBefore.byLogNo.get(post.logNo) : null;
      if (pre && canonCat(pre.category) === canonCat(TARGET_CATEGORY)) {
        event("MOVE", "[" + idx + "/" + targets.length + "] " + post.logNo + " 는 이미 '" + TARGET_CATEGORY + "' (RSS) — 건너뜁니다.");
        results.push({ logNo: post.logNo, key: post.key, title: post.title, action: "already-in-target", ok: true });
        continue;
      }
      try {
        if (args.dryRun) results.push(await dryRunOne(ctx, page, post, idx, targets.length));
        else results.push(await moveOne(ctx, page, post, idx, targets.length));
      } catch (e) {
        const err = e instanceof StageError ? e : new StageError("unknown", shortErr(e), EXIT.ERROR);
        event("ERROR", "[" + idx + "/" + targets.length + "] " + post.logNo + " stage=" + err.stage + " : " + String(err.message).split("\n")[0]);
        results.push({ logNo: post.logNo, key: post.key, title: post.title, action: "error", ok: false, error: String(err.message).slice(0, 500), stage: err.stage });
        moveAbort = err;
        try {
          await shot(page, "error_move_" + post.key);
          await dumpHtml(page, "move_" + post.key);
        } catch (e2) {}
        break;
      }
    }
    ctx.summary.posts = results;

    // 4) RSS 라이브 확인
    let verified = null;
    if (!args.dryRun) {
      event("RSS", "waiting for RSS to reflect '" + TARGET_CATEGORY + "' (max " + RSS_WAIT_SEC + "s)...");
      verified = await waitForRssVerified(targets, RSS_WAIT_SEC);
      for (const p of targets) {
        const st = (verified.statuses && verified.statuses[p.logNo]) || {};
        event(
          "RSS",
          "after " + p.logNo + " category=" + (st.category || "(NOT_IN_RSS)") + " ok=" + (st.ok ? "1" : "0") + (st.titleOk === false ? " TITLE_DIFF" : "")
        );
        const r = results.find((x) => x.logNo === p.logNo);
        if (r) {
          r.rssCategoryAfter = st.category || null;
          r.rssVerified = !!st.ok;
        }
      }
      await shot(page, "99_final_state");
    } else {
      try {
        const rss = await fetchRss();
        for (const p of targets) {
          const it = rss.byLogNo.get(p.logNo);
          const r = results.find((x) => x.logNo === p.logNo);
          if (r) r.rssCategoryAfter = it ? it.category : null;
          event("DRY-RUN", p.logNo + " current RSS category=" + (it ? it.category : "(NOT_IN_RSS)"));
        }
      } catch (e) {
        event("WARN", "RSS 조회 실패: " + shortErr(e));
      }
    }

    printSummary(ctx, args, results, verified, cat);

    let code = EXIT.OK;
    if (args.dryRun) code = EXIT.OK;
    else if (verified && verified.allOk) code = EXIT.OK;
    else if (moveAbort) code = moveAbort.exitCode || EXIT.ERROR;
    else code = EXIT.UNCONFIRMED;

    ctx.summary.exitCode = code;
    ctx.summary.outcome = code === EXIT.OK ? "ok" : "unconfirmed";
    await writeResult(Object.assign({ at: isoKst(Date.now()), mode: ctx.mode }, ctx.summary));
    return code;
  } catch (e) {
    // finally 에서 창을 닫기 전에 현재 화면을 캡처·덤프해 남긴다(로그인/계정 오류 포함).
    try {
      if (ctx.page && !ctx.diagDone) {
        const st = (e && e.stage) || "unknown";
        await shot(ctx.page, "error_" + st);
        await dumpHtml(ctx.page, "error_" + st);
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
  const ctx = { mode: "live", page: null, frame: null, context: null, dialogs: [], diagDone: false, summary: null };
  let code = EXIT.OK;
  try {
    code = await run(ctx);
  } catch (e) {
    const err = e instanceof StageError ? e : new StageError("unknown", shortErr(e), EXIT.ERROR);
    code = err.exitCode || EXIT.ERROR;
    event("ERROR", "stage=" + err.stage + " exit=" + code + " : " + String(err.message).split("\n")[0]);
    if (err.stage === "unknown") event("ERROR_STACK", String(e && e.stack ? e.stack : e).slice(0, 1200));
    try {
      if (ctx.page && !ctx.diagDone) {
        await shot(ctx.page, "error_" + (err.stage || "unknown"));
        await dumpHtml(ctx.page, "error_" + (err.stage || "unknown"));
        ctx.diagDone = true;
      }
    } catch (e2) {}
    try {
      await writeResult(
        Object.assign({}, ctx.summary || {}, {
          at: isoKst(Date.now()),
          mode: ctx.mode,
          outcome: "error",
          exitCode: code,
          stage: err.stage || null,
          message: String(err.message).slice(0, 1000),
        })
      );
    } catch (e3) {}
    if (err.stage === "browser" && /PROFILE_BUSY/.test(String(err.message))) {
      try {
        ensureLogsDir();
        const sp = path.join(LOG_DIR, "addcat_profile_busy-" + fileStamp() + ".png");
        if (captureDesktopWin(sp)) event("DIAG", "PROFILE_BUSY 화면 캡처 저장 " + sp);
      } catch (e0) {}
    }
  }
  event("DONE", "exit=" + code + " elapsed=" + ((Date.now() - t0) / 1000).toFixed(1) + "s");
  process.exit(code);
}

main();
