#!/usr/bin/env node
// C:\savejeong-publisher\publish_savejeong.mjs
// savejeong 네이버 블로그 전용 독립 Playwright 자동 발행기
//   - 브라우저 프로필: C:\savejeong-profile  (launchPersistentContext, channel:'chrome', headless:false)
//   - 설치 폴더     : C:\savejeong-publisher  (queue.json / state.json / posts\ / logs\)
//   - savejeong 프로필(C:\savejeong-profile)·savejeong 발행기·ego-browser(클립)와 100% 분리되어 있다.
//   - savejeong 의 publish_savejeong.mjs(df2e931) 매거진 HTML 서식을 그대로 재사용한다.
//
// 사용법 (보통은 run_savejeong.ps1 래퍼로 실행):
//   node publish_savejeong.mjs --login        최초 1회: savejeong 로그인 창을 띄우고 로그인 완료를 기다림(+계정 확인)
//   node publish_savejeong.mjs --check-login  로그인 상태만 확인. 풀렸으면 로그인 창을 열어 최대 180초 대기 후 계속
//   node publish_savejeong.mjs --publish-now  예약 시각과 무관하게 다음 1편을 지금 바로 발행(오늘 이미 발행했으면 건너뜀)
//   node publish_savejeong.mjs --dry-run      발행 전 점검: 로그인/다음 글/이미지 파일 확인 + 글쓰기 화면 열어 DOM 덤프 (발행 안 함)
//   node publish_savejeong.mjs --dry-run --rehearse   위 + 제목·본문 붙여넣기까지 리허설 (발행 안 함)
//   node publish_savejeong.mjs                (기본) 예약된 다음 글 1편만 발행. 조건 미충족이면 SKIP 로그 후 종료
//   node publish_savejeong.mjs --selftest     queue.json/posts/이미지/금지어 자체 검사
//   node publish_savejeong.mjs --plan         지금 시각 기준 선택 결과만 출력 (브라우저 안 띄움)
//
// 종료 코드:
//   0 = 정상(발행 성공 / SKIP / dry-run OK / selftest OK / login OK)
//   1 = 일반 오류
//   2 = 로그인이 필요하거나 세션이 만료됨 → --login 재실행 필요
//   3 = 다른 계정(savejeong 등)이 로그인되어 있음 → 즉시 중단 (발행 안 함)
//   4 = 브라우저 실행 실패 / 프로필이 이미 열려 있음(PROFILE_BUSY)
//   5 = 발행 결과가 확인되지 않음(중복 방지용 잠금) → 수동 확인 필요
//   6 = CAPTCHA 감지 → 수동 확인 필요
//
// 사람형 입력 모드 (기본 ON): 제목·태그는 1자씩 insertText(한글 깨짐 없음) + 50~130ms 랜덤 지연,
//   본문은 문단 청크(4블록/~420자) 단위로 붙여넣기 + 청크 사이 0.8~2.2s 휴지 + 미세 스크롤,
//   이미지 사이 1.5~3.0s, 최종 발행 버튼 클릭 전 2.0~4.0s 검토 대기. HUMAN_TYPING=0 으로 끄면 기존 즉시 입력 경로.
//   HUMAN_TYPING_SCALE (기본 1) 은 대기 배율(테스트에서 0.01 등으로 축소).
//
// 테스트용 환경변수(운영에서는 쓰지 않음): SAVEJEONG_HOME, SAVEJEONG_PROFILE, SAVEJEONG_HEADLESS, SAVEJEONG_CHANNEL,
//   SAVEJEONG_WRITE_URL, SAVEJEONG_PROBE_URL, SAVEJEONG_LOGIN_URL, SAVEJEONG_LOGOUT_URL, SAVEJEONG_COOKIE_URL,
//   SAVEJEONG_RSS_URL, SAVEJEONG_PUBLISHED_HOST, SAVEJEONG_FAKE_NOW, SAVEJEONG_TIMEOUT_SCALE, SAVEJEONG_LOGIN_TIMEOUT_SEC,
//   SAVEJEONG_AUTO_LOGIN_WAIT_SEC, HUMAN_TYPING, HUMAN_TYPING_SCALE

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright-core";

// ------------------------------------------------------------------ 설정

const BLOG_ID = "savejeong";
const FORBIDDEN_TAG = "내돈내산";
const DISCLOSURE_TEXT = "이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.";
// 여행 커넥트(Naver Travel Connect) 글 전용: 공식 고지 첫 블록 + 발급된 naver.me 링크 + 비경험 고지.
const TRAVEL_KIND = "travel-connect";
const TRAVEL_DISCLOSURE_TEXT = "이 포스팅은 네이버 여행 커넥트 활동의 일환으로, 예약 발생 시 수수료를 제공받습니다.";
const TRAVEL_HONEST_LINE = "직접 다녀온 후기는 아닙니다";
const TRAVEL_LINK_ONE_RE = /https:\/\/naver\.me\/[A-Za-z0-9]+/;
const TRAVEL_LINK_RE = /https:\/\/naver\.me\/[A-Za-z0-9]+/g;
// 직접 다녀온 듯한 후기·체험 표현은 여행 커넥트 글에서 금지한다(공개 상품 정보만 정리).
const FAKE_EXPERIENCE_RE = /다녀왔|먹어보니|가보니|체험해보니|직접\s*가본|직접\s*먹어본|실제로\s*가서/;
// 기준과 출처 블록 헤더: '■ 이 글의 기준과 출처' / '■ 기준과 출처' / '이 글의 기준과 출처' 모두 인식.
const SOURCE_HEAD_RE = /^■?\s*(이 글의\s*)?기준과 출처/;
// Windows Chrome 샌드박스: true 여야 Playwright 가 --no-sandbox 를 붙이지 않아
// "지원되지 않는 명령줄 플래그(--no-sandbox)" 경고 배너가 뜨지 않는다.
// 운영 기본값은 항상 true. 로컬 모의 테스트에서만 SAVEJEONG_TEST_NO_SANDBOX=1 사용.
const CHROMIUM_SANDBOX = process.env.SAVEJEONG_TEST_NO_SANDBOX !== "1";

const HOME_DIR = process.env.SAVEJEONG_HOME || "C:\\savejeong-publisher";
const PROFILE_DIR = process.env.SAVEJEONG_PROFILE || "C:\\savejeong-profile";

const URLS = {
  write: process.env.SAVEJEONG_WRITE_URL || "https://blog.naver.com/" + BLOG_ID + "?Redirect=Write",
  probe: process.env.SAVEJEONG_PROBE_URL || "https://blog.naver.com/MyBlog.naver",
  login: process.env.SAVEJEONG_LOGIN_URL || "https://nid.naver.com/nidlogin.login",
  logout: process.env.SAVEJEONG_LOGOUT_URL || "https://nid.naver.com/nidlogin.logout",
  cookieUrl: process.env.SAVEJEONG_COOKIE_URL || "https://www.naver.com",
  rss: process.env.SAVEJEONG_RSS_URL || "https://rss.blog.naver.com/" + BLOG_ID + ".xml",
};
const PUBLISHED_HOST = process.env.SAVEJEONG_PUBLISHED_HOST || "blog.naver.com";

const RAW_SCALE = Number(process.env.SAVEJEONG_TIMEOUT_SCALE || 1);
const SCALE = Number.isFinite(RAW_SCALE) && RAW_SCALE > 0 ? RAW_SCALE : 1;
function T(ms) {
  return Math.max(120, Math.round(ms * SCALE));
}
const LOGIN_TIMEOUT_MS = T(Math.max(30, Number(process.env.SAVEJEONG_LOGIN_TIMEOUT_SEC || 600)) * 1000);
// 발행 중/--check-login 중 로그인이 풀렸을 때: 눈에 보이는 Chrome 창을 열어 두고 원영님이 직접 로그인할 때까지 기다리는 시간(기본 180초)
const RAW_AUTO_LOGIN_WAIT_SEC = Number(process.env.SAVEJEONG_AUTO_LOGIN_WAIT_SEC || 180);
const AUTO_LOGIN_WAIT_SEC = Number.isFinite(RAW_AUTO_LOGIN_WAIT_SEC) && RAW_AUTO_LOGIN_WAIT_SEC > 0 ? Math.round(RAW_AUTO_LOGIN_WAIT_SEC) : 180;
const AUTO_LOGIN_WAIT_MS = T(Math.max(5, AUTO_LOGIN_WAIT_SEC) * 1000);
// savejeong 은 순수 정보글 전용: 대가성·광고 문구가 본문에 들어가면 발행하지 않는다(애드포스트 보류·쇼핑커넥트 미사용).
// 예외는 kind="travel-connect" 글 하나뿐 — 첫 블록에 네이버 여행 커넥트 공식 고지(TRAVEL_DISCLOSURE_TEXT)를
// 정확히 그 문구로 넣은 경우에만 이 문구를 허용하고, 그 밖의 대가성·광고 문구는 여전히 차단한다(loadPost).
const AD_PHRASE_RE = /수수료를?\s*제공받|대가\s*받고|대가성|광고\s*포함|제휴\s*수수료|내돈내산/;

const EXIT = {
  OK: 0,
  ERROR: 1,
  LOGIN_REQUIRED: 2,
  WRONG_ACCOUNT: 3,
  BROWSER: 4,
  UNCONFIRMED: 5,
  CAPTCHA: 6,
};

// SmartEditor ONE 셀렉터 (2026-08 실측 오픈소스 구현 2종에서 교차 확인한 값을 후보 순서대로)
// 주의: 여기 들어가는 문자열은 page.evaluate 안에서도 document.querySelectorAll 로 쓰이므로 :has-text() 금지.
const S = {
  editorFrame: ["#mainFrame", 'iframe[name="mainFrame"]', 'iframe[title*="에디터"]', "iframe#se2_iframe"],
  title: ["[data-a11y-title='제목']", ".se-documentTitle .se-text-paragraph", ".se-placeholder.__se_placeholder.se-fs32"],
  bodyModule: ["[data-a11y-title='본문']", ".se-component.se-text .se-text-paragraph", ".se-component-content .se-text-paragraph", ".se-module.se-module-text"],
  imageButton: ["button[data-name='image'].se-image-toolbar-button", "button.se-image-toolbar-button", "button[data-name='image']"],
  publishOpen: ["button[data-click-area='tpb.publish']", "button[class*='publish_btn']"],
  publishLayer: ["div[class*='layer_publish']"],
  categoryOpen: ["button[data-click-area='tpb*i.category']", "button[aria-label='카테고리 목록 버튼']", "button[class*='selectbox_button']"],
  categoryItems: ["div[class*='option_category'] li[class*='item__']", "div[class*='option_category'] label[class*='radio_label']", "li[class*='item__'] label[class*='radio_label']"],
  tagInput: ["input#tag-input", "input[placeholder*='태그']"],
  publishConfirm: ["button[data-testid='seOnePublishBtn']", "button[data-click-area='tpb*i.publish']", "button[class*='confirm_btn']"],
  helpClose: ["button.se-help-panel-close-button", "[class*='se-help-panel'] button[class*='close']"],
  draftCancel: [".se-popup-button-cancel", ".se-popup-button.se-popup-button-cancel", ".se-popup-container button.se-popup-button-cancel"],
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
    console.log("[savejeong] " + line);
  } catch (e) {}
  try {
    ensureLogsDir();
    fs.appendFileSync(path.join(HOME_DIR, "logs", "savejeong_events.log"), line + "\n", "utf8");
  } catch (e) {}
}
// ------------------------------------------------------------------ 사람형 입력 모드 (Human-like typing & pacing)
// 사람이 직접 쓴 것처럼 1자/문단 청크 단위로 나눠 넣고 사이마다 랜덤한 호흡을 둔다.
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
  dwell: [1200, 2500], // 본문 붙여넣기 전 체류 대기
  block: [800, 2200], // 본문 청크 사이 휴지
  image: [1500, 3000], // 이미지 업로드 사이 대기
  review: [2000, 4000], // 발행 버튼 클릭 전 최종 검토 대기
  chunkBlocks: 4, // 한 청크 최대 문단(블록) 수
  chunkChars: 420, // 한 청크 최대 글자 수(대략)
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
    " chunk=" + HUMAN_CFG.chunkBlocks + "blocks/" + HUMAN_CFG.chunkChars + "chars pause=" + HUMAN_CFG.block[0] + "~" + HUMAN_CFG.block[1] + "ms dwell=" + HUMAN_CFG.dwell[0] + "~" + HUMAN_CFG.dwell[1] + "ms image=" + HUMAN_CFG.image[0] + "~" + HUMAN_CFG.image[1] + "ms review=" + HUMAN_CFG.review[0] + "~" + HUMAN_CFG.review[1] + "ms"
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

// 사람이 화면을 살짝 훑어 내리는 듯한 미세 스크롤 (에디터 iframe 안 포함)
async function humanMicroScroll(page, frame) {
  if (!HUMAN_ON) return;
  const dy = Math.round(humanDelay(120, 420)) * (Math.random() < 0.15 ? -1 : 1);
  try {
    const vp = page.viewportSize ? page.viewportSize() : null;
    if (vp) await page.mouse.move(Math.round(vp.width * 0.5), Math.round(vp.height * 0.55));
    await page.mouse.wheel(0, dy);
  } catch (e) {}
  try {
    await frame.evaluate((d) => { try { window.scrollBy(0, d); } catch (e) {} }, Math.round(dy / 2));
  } catch (e) {}
}

// 본문 블록을 사람이 한 섹션씩 쓰듯 안전한 청크로 나눈다 (4블록 또는 ~420자 단위).
function chunkBlocksHuman(blocks) {
  const chunks = [];
  let cur = [];
  let len = 0;
  for (const b of blocks) {
    const bl = String(b.text || "").length + 30;
    if (cur.length && (cur.length >= HUMAN_CFG.chunkBlocks || len + bl > HUMAN_CFG.chunkChars)) {
      chunks.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(b);
    len += bl;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

// 사람형 본문 삽입: 청크 단위 pasteRich → 청크 사이 0.8~2.2s 휴지 + 가벼운 미세 스크롤.
// 다음 청크는 직전에 붙여넣은 마지막 문단 끝으로 커서를 옮긴 뒤 이어 쓴다.
async function pasteBlocksHuman(page, frame, blocks, label) {
  const chunks = chunkBlocksHuman(blocks);
  for (let ci = 0; ci < chunks.length; ci++) {
    if (ci > 0) {
      const placed = await placeCaretAtEndOfLastParagraph(frame);
      if (!placed) await focusTail(page, frame);
      await sleep(120);
    }
    await pasteRich(page, frame, chunks[ci], label + "-chunk-" + (ci + 1) + "/" + chunks.length);
    humanStats.chunks += 1;
    humanStats.blocks += chunks[ci].length;
    if (ci < chunks.length - 1) {
      await humanMicroScroll(page, frame);
      await humanSleep(HUMAN_CFG.block[0], HUMAN_CFG.block[1]);
    }
  }
  return chunks.length;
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
  return s.split("\n")[0].slice(0, 240);
}

// ------------------------------------------------------------------ 인자 / queue / state

function parseArgs(argv) {
  const a = { login: false, checkLogin: false, publishNow: false, dryRun: false, rehearse: false, selftest: false, plan: false, post: "", help: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--login") a.login = true;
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
  "savejeong 자동 발행기 사용법",
  "  node publish_savejeong.mjs --login              savejeong 로그인(1회, Chrome 창에서 직접 로그인)",
  "  node publish_savejeong.mjs --check-login        로그인 상태 확인(풀렸으면 로그인 창 열어 최대 " + AUTO_LOGIN_WAIT_SEC + "초 대기)",
  "  node publish_savejeong.mjs --publish-now        예약 시각과 무관하게 다음 1편을 지금 바로 발행(오늘 이미 발행했으면 건너뜀)",
  "  node publish_savejeong.mjs --dry-run            발행 전 점검(글쓰기 화면 열어 DOM 덤프, 발행 안 함)",
  "  node publish_savejeong.mjs --dry-run --rehearse 제목·본문 리허설까지(발행 안 함)",
  "  node publish_savejeong.mjs                      예약 큐에서 지금 발행할 1편 발행",
  "  node publish_savejeong.mjs --dry-run --post <id> 특정 글 미리 점검",
  "  node publish_savejeong.mjs --selftest           큐/이미지/금지어 검사",
  "  node publish_savejeong.mjs --plan               선택 결과만 출력(브라우저 실행 안 함)",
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
    const init = { blogId: BLOG_ID, lastPublishedAt: null, published: [] };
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
  if (!st.blogId) st.blogId = BLOG_ID;
  return st;
}

async function saveState(state) {
  state.updatedAt = isoKst(Date.now());
  await writeJsonAtomic(path.join(HOME_DIR, "state.json"), state);
}

function hardGapHoursFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.minGapHardMinHours != null ? queue.defaults.minGapHardMinHours : 6;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 6;
  return Math.max(1, Math.min(24 * 30, Math.round(n)));
}

function gapHoursFor(post, queue) {
  const hard = hardGapHoursFor(queue);
  const raw = post && post.minGapHours != null ? post.minGapHours : (queue && queue.defaults && queue.defaults.minGapHours != null ? queue.defaults.minGapHours : 7);
  const n = Number(raw);
  if (!Number.isFinite(n)) return Math.max(hard, 7);
  return Math.max(hard, Math.min(24 * 30, Math.round(n)));
}

function dailyLimitFor(queue) {
  const raw = queue && queue.defaults && queue.defaults.dailyLimit != null ? queue.defaults.dailyLimit : 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(10, Math.round(n)));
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
    // 하드 갭 가드: "마지막 발행 시각 이후 minGapHours(하한 minGapHardMinHours=6h) 경과"만 본다.
    gapOk = elapsed >= requiredMs;
    nextGapMs = lastPubMs + requiredMs;
  }
  // 하루 1편 기본(dailyLimit): 오늘(KST) 이미 dailyLimit 편을 발행했으면 --publish-now 에서도 건너뛴다(중복 방지 가드).
  const dayCount = publishedCountOnDay(state, nowMs);
  const dailyLimit = dailyLimitFor(queue);
  const dailyOk = dayCount < dailyLimit;
  const afterOk = ignoreSchedule ? true : nowMs >= candMs;
  const result = {
    post: cand,
    eligible: afterOk && gapOk && dailyOk,
    minGapHours: minGap,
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

async function loadPost(entry) {
  const dir = postDir(entry);
  const blocksPath = path.join(dir, entry.blocksFile || "post.json");
  let doc;
  try {
    doc = JSON.parse((await fsp.readFile(blocksPath, "utf8")).replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new StageError("assets", "post.json 을 읽지 못했습니다: " + blocksPath + " — " + shortErr(e), EXIT.ERROR);
  }
  const blocks = Array.isArray(doc.blocks) ? doc.blocks : [];
  if (!blocks.length) throw new StageError("assets", "post.json 에 blocks 가 없습니다: " + blocksPath, EXIT.ERROR);
  for (const b of blocks) {
    if (!b || !["paragraph", "quote", "image", "notice"].includes(b.type)) {
      throw new StageError("assets", "알 수 없는 block type: " + JSON.stringify(b && b.type) + " (" + blocksPath + ")", EXIT.ERROR);
    }
  }
  // savejeong 은 순수 정보글 전용(애드포스트 보류·쇼핑커넥트 미사용): 쇼핑커넥트 글은 발행하지 않는다.
  if (String(entry.id || doc.id || "").indexOf("shopping-") === 0) {
    throw new StageError("compliance", "savejeong 팩은 순수 정보글 전용입니다 — 쇼핑커넥트(shopping-) 글은 발행하지 않습니다 (" + entry.id + ")", EXIT.ERROR);
  }
  const kind = String(entry.kind || doc.kind || "").trim();
  const isTravelConnect = kind === TRAVEL_KIND;
  if (String(entry.id || doc.id || "").indexOf("travel-") === 0 && !isTravelConnect) {
    throw new StageError("compliance", "travel- 글로 시작하는 글은 kind=\"" + TRAVEL_KIND + "\" 가 있어야 합니다 (" + entry.id + ")", EXIT.ERROR);
  }
  const images = blocks.filter((b) => b.type === "image").map((b) => String(b.file || ""));
  for (const f of images) {
    if (!f) throw new StageError("assets", "image block 에 file 이 없습니다 (" + blocksPath + ")", EXIT.ERROR);
    const p = path.join(dir, f);
    const st = await fsp.stat(p).catch(() => null);
    if (!st || !st.isFile() || st.size < 1000) {
      throw new StageError("assets", "이미지 파일이 없거나 비어 있습니다: " + p, EXIT.ERROR);
    }
  }
  const title = String(entry.title || doc.title || "").trim();
  const tags = Array.isArray(entry.tags) ? entry.tags.map((t) => String(t).trim()).filter(Boolean) : [];
  if (!title) throw new StageError("assets", "제목이 비어 있습니다: " + entry.id, EXIT.ERROR);
  const allText = [title].concat(tags).concat(blocks.map((b) => (b.type === "image" ? "" : String(b.text || "")))).join("\n");
  if (allText.indexOf(FORBIDDEN_TAG) >= 0) {
    throw new StageError("compliance", "FORBIDDEN: #" + FORBIDDEN_TAG + " 문구가 들어 있어 발행하지 않습니다 (" + entry.id + ").", EXIT.ERROR);
  }
  const entryAff = String(entry.affiliateUrl || "").trim();
  const docAff = String(doc.affiliateUrl || "").trim();
  if (entryAff && docAff && entryAff !== docAff) {
    throw new StageError("compliance", "affiliateUrl 이 queue 와 post.json 에서 다릅니다 (" + entry.id + ")", EXIT.ERROR);
  }
  const affiliateUrl = entryAff || docAff;
  if (isTravelConnect) {
    // 1) 공정위·네이버 여행 커넥트 공식 고지: 반드시 첫 블록(notice)에 정확히 이 문구. 다른 notice 블록 금지.
    const first = blocks[0];
    if (!first || first.type !== "notice" || String(first.text || "").trim() !== TRAVEL_DISCLOSURE_TEXT) {
      throw new StageError(
        "compliance",
        "여행 커넥트 글은 첫 블록이 공식 고지여야 합니다: \"" + TRAVEL_DISCLOSURE_TEXT + "\" (" + entry.id + ")",
        EXIT.ERROR
      );
    }
    for (let i = 1; i < blocks.length; i++) {
      if (blocks[i].type === "notice") throw new StageError("compliance", "notice(고지) 블록은 첫 블록 하나만 둘 수 있습니다 (" + entry.id + ")", EXIT.ERROR);
    }
    // 2) 발급된 제휴 링크(naver.me)를 변형 없이 그대로 담아야 하고, 다른 naver.me 링크가 섞이면 안 된다.
    if (!/^https:\/\/naver\.me\/[A-Za-z0-9]+$/.test(affiliateUrl)) {
      throw new StageError("compliance", "여행 커넥트 글에는 발급된 https://naver.me/ 링크(affiliateUrl)가 필요합니다 (" + entry.id + ")", EXIT.ERROR);
    }
    const links = allText.match(TRAVEL_LINK_RE) || [];
    if (links.indexOf(affiliateUrl) < 0) {
      throw new StageError("compliance", "본문에 발급된 제휴 링크가 없습니다: " + affiliateUrl + " (" + entry.id + ")", EXIT.ERROR);
    }
    for (const l of links) {
      if (l !== affiliateUrl) throw new StageError("compliance", "발급 링크 외의 naver.me 링크가 들어 있습니다: " + l + " (" + entry.id + ")", EXIT.ERROR);
    }
    // 3) 직접 다녀온 듯한 후기·체험 표현 금지 + 비경험 고지 문구 필수.
    if (FAKE_EXPERIENCE_RE.test(allText)) {
      throw new StageError("compliance", "여행 커넥트 글에는 직접 다녀온 듯한 후기·체험 표현을 쓰지 않습니다 (" + entry.id + ")", EXIT.ERROR);
    }
    if (allText.indexOf(TRAVEL_HONEST_LINE) < 0) {
      throw new StageError("compliance", "여행 커넥트 글에는 \"" + TRAVEL_HONEST_LINE + "\" 문구가 필요합니다 (" + entry.id + ")", EXIT.ERROR);
    }
    // 4) 공식 고지 문구를 뺀 나머지에는 대가성·광고 문구가 여전히 금지.
    const restText = allText.split(TRAVEL_DISCLOSURE_TEXT).join("\n");
    if (restText.indexOf(DISCLOSURE_TEXT) >= 0 || AD_PHRASE_RE.test(restText)) {
      throw new StageError("compliance", "FORBIDDEN: 여행 커넥트 공식 고지 외의 대가성·광고 문구가 들어 있습니다 (" + entry.id + ")", EXIT.ERROR);
    }
  } else if (allText.indexOf(DISCLOSURE_TEXT) >= 0 || AD_PHRASE_RE.test(allText)) {
    throw new StageError("compliance", "FORBIDDEN: savejeong 은 순수 정보글 전용이라 대가성·광고 문구를 넣지 않습니다 (" + entry.id + ").", EXIT.ERROR);
  }
  return {
    entry: entry,
    dir: dir,
    doc: doc,
    blocks: blocks,
    images: images,
    title: title,
    category: String(entry.category || doc.category || "").trim(),
    tags: tags,
    kind: kind,
    isTravelConnect: isTravelConnect,
    affiliateUrl: affiliateUrl,
  };
}

function blocksStatsLocal(blocks) {
  let charsNoSpace = 0;
  let quotes = 0;
  let images = 0;
  for (const b of blocks) {
    if (b.type === "image") images += 1;
    else {
      if (b.type === "quote") quotes += 1;
      charsNoSpace += String(b.text || "").replace(/\s/g, "").length;
    }
  }
  return { charsNoSpace: charsNoSpace, quotes: quotes, images: images };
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
  if (queue.blogId !== BLOG_ID) problems.push("queue.blogId=" + String(queue.blogId));
  if (queue.defaults && queue.defaults.categoryFallbacks != null && !Array.isArray(queue.defaults.categoryFallbacks)) {
    problems.push("queue.defaults.categoryFallbacks must be an array");
  }
  const posts = Array.isArray(queue.posts) ? queue.posts : [];
  if (!posts.length) problems.push("queue.posts is empty");
  const ids = new Set();
  let imageTotal = 0;
  for (const p of posts) {
    const tag = p && p.id ? p.id : "(no-id)";
    if (!p.id) problems.push(tag + ": missing id");
    if (ids.has(p.id)) problems.push(tag + ": duplicate id");
    ids.add(p.id);
    if (!p.title || !String(p.title).trim()) problems.push(tag + ": empty title");
    else if (String(p.title).length > 100) problems.push(tag + ": title too long (" + String(p.title).length + ")");
    if (!Number.isFinite(Date.parse(p.publishAfter))) problems.push(tag + ": bad publishAfter");
    const gh = gapHoursFor(p, queue);
    const hardGh = hardGapHoursFor(queue);
    if (!(gh >= hardGh)) problems.push(tag + ": minGapHours < hard floor (" + hardGh + "h)");
    if (Array.isArray(p.tags)) {
      if (p.tags.length > 30) problems.push(tag + ": too many tags (" + p.tags.length + ")");
      for (const t of p.tags) {
        if (!t || String(t).indexOf("#") >= 0) problems.push(tag + ": bad tag " + JSON.stringify(t));
        if (String(t).indexOf(FORBIDDEN_TAG) >= 0) problems.push(tag + ": forbidden tag " + FORBIDDEN_TAG);
      }
    }
    try {
      const post = await loadPost(p);
      const imgBlocks = post.blocks.filter((b) => b.type === "image").map((b) => b.file);
      for (const f of imgBlocks) if (post.images.indexOf(f) < 0) problems.push(tag + ": block image not in images list: " + f);
      const listed = Array.isArray(p.images) ? p.images : [];
      for (const f of listed) if (imgBlocks.indexOf(f) < 0) problems.push(tag + ": listed image unused in blocks: " + f);
      imageTotal += post.images.length;
      const st = blocksStatsLocal(post.blocks);
      if (st.charsNoSpace < 300) problems.push(tag + ": text too short (" + st.charsNoSpace + ")");
      if (st.quotes < 1) problems.push(tag + ": no quote blocks");
      // 네이버 홈판 길이: 공백 제외 1,000~1,300자 (기준과 출처·고지 블록 포함, blocksStatsLocal 과 동일 계산)
      if (st.charsNoSpace < 1000 || st.charsNoSpace > 1300) problems.push(tag + ": naver length out of 1000~1300 (" + st.charsNoSpace + ")");
      const html = blocksToHtml(post.blocks);
      // 기준과 출처 블록은 반드시 차분한 회색 <p> 로만 렌더링된다 (blockquote 금지 · ■ 제거 · 헤더 strong #4b5563)
      const srcBlocks = post.blocks.filter((b) => b.type !== "image" && SOURCE_HEAD_RE.test(String(b.text || "").trim()));
      if (srcBlocks.length !== 1) problems.push(tag + ": source block(기준과 출처) must appear exactly once (" + srcBlocks.length + ")");
      for (const sb of srcBlocks) {
        const srcHtml = blocksToHtml([sb]);
        if (srcHtml.indexOf("<blockquote") >= 0) problems.push(tag + ": source block rendered as blockquote");
        if (srcHtml.indexOf('<p style="margin:26px 0 8px 0;padding-top:14px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:13px;line-height:1.65;">') !== 0) {
          problems.push(tag + ": source block <p> style mismatch");
        }
        if (srcHtml.indexOf('<strong style="color:#4b5563;">') < 0) problems.push(tag + ": source header strong style missing");
        if (srcHtml.indexOf("■") >= 0) problems.push(tag + ": source block must strip ■ in rendered HTML");
      }
      // 기준과 출처를 뺀 모든 인용구(blockquote)는 소제목 용구만 허용 — 기준과 출처가 blockquote 로 섞이면 안 된다.
      const allQuotes = (html.match(/<blockquote /g) || []).length;
      if (allQuotes !== st.quotes) problems.push(tag + ": blockquote count mismatch (" + allQuotes + " vs quotes " + st.quotes + ")");
      if (post.isTravelConnect) {
        // 여행 커넥트: 최상단 앰버 고지 박스 1개 + 클릭 가능한 발급 링크 + 비경험 고지
        if (!/^<p style="margin:0 0 18px 0;padding:12px 14px;border:1px solid #e6b450;border-radius:8px;background-color:#fff8e1;"><strong style="color:#9a4d00;font-size:18px;font-weight:700;line-height:1.6;">/.test(html)) {
          problems.push(tag + ": travel-connect top amber disclosure box missing");
        }
        if ((html.match(/background-color:#fff8e1/g) || []).length !== 1) problems.push(tag + ": travel-connect must have exactly one disclosure box");
        if (html.indexOf('<a href="' + post.affiliateUrl + '"') < 0) problems.push(tag + ": affiliate anchor missing in html");
        if (html.indexOf("직접 다녀온 후기는 아닙니다") < 0) problems.push(tag + ": honest non-experience line missing in html");
      } else {
        if (html.indexOf("#fff8e1") >= 0) problems.push(tag + ": notice/disclosure box only allowed for travel-connect");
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
    "SELFTEST OK: posts=" + posts.length + " images=" + imageTotal +
      " gap=" + gapHoursFor(null, queue) + "h/hard=" + hardGapHoursFor(queue) + "h" +
      " dailyLimit=" + dailyLimitFor(queue) +
      " catFallback=" + (queue.defaults && Array.isArray(queue.defaults.categoryFallbacks) ? queue.defaults.categoryFallbacks.length : 0) +
      " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "OFF") +
      " state=" + path.join(HOME_DIR, "state.json") + " next=" + nextInfo
  );
  await writeLastRun({ mode: "selftest", outcome: "ok", message: "selftest ok" });
  return EXIT.OK;
}

// ------------------------------------------------------------------ 브라우저 / 계정 확인

// Windows: C:\savejeong-profile 을 쥬고 있는 chrome.exe 가 이미 있으면 미리 PROFILE_BUSY 로 멈춘다(런처 오류 메시지 매칭의 보강).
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

async function launchBrowser() {
  await fsp.mkdir(PROFILE_DIR, { recursive: true });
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
    // 만약을 대비해 --no-sandbox 계열 플래그는 기본 인자에서도 명시적으로 제외한다.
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
  let lastErr = null;
  for (const ch of list) {
    try {
      const launchOpts = Object.assign({}, opts);
      if (ch) launchOpts.channel = ch;
      const context = await chromium.launchPersistentContext(PROFILE_DIR, launchOpts);
      context.setDefaultTimeout(T(15000));
      // 클립보드 폴백(OS 클립보드 Ctrl+V)을 위해 권한 부여 (실패해도 치명적이지 않음)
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
  return {
    hasAut: names.has("NID_AUT"),
    hasSes: names.has("NID_SES"),
    autExpires: aut ? aut.expires : -1,
    sesExpires: ses ? ses.expires : -1,
  };
}

async function detectBlogId(context) {
  const page = await context.newPage();
  try {
    await page.goto(URLS.probe, { waitUntil: "domcontentloaded", timeout: T(30000) }).catch(() => {});
    await sleep(T(2500));
    const url = page.url();
    if (/nidlogin|nid\.naver\.com\/nidlogin/i.test(url)) return { loggedIn: false, blogId: null, url: url };
    let blogId = null;
    let m = url.match(/[?&]blogId=([A-Za-z0-9_]+)/i);
    if (m) blogId = m[1];
    if (!blogId) {
      m = url.match(/blog\.naver\.com\/([A-Za-z0-9_]+)/i);
      if (m && !/^(PostList|PostView|MyBlog|Main|GoBlogWrite|PostWriteForm|api|static)$/i.test(m[1])) blogId = m[1];
    }
    if (!blogId) {
      m = url.match(/\/([A-Za-z0-9_]+)\/?(?:[?#].*)?$/);
      if (m && !/^(PostList|PostView|MyBlog|Main|GoBlogWrite|PostWriteForm|api|static|naver)$/i.test(m[1]) && m[1].length >= 3) blogId = m[1];
    }
    if (!blogId) {
      const html = await page.content().catch(() => "");
      const m2 = String(html).match(/"blogId"\s*:\s*"([A-Za-z0-9_]+)"/);
      if (m2) blogId = m2[1];
    }
    if (!blogId) {
      // 2차 확인: 글쓰기 주소(Redirect=Write)로 이동했을 때 최종 주소에 blogId 가 드러난다.
      await page.goto(URLS.write, { waitUntil: "domcontentloaded", timeout: T(30000) }).catch(() => {});
      await sleep(T(1500));
      const u2 = page.url();
      if (!/nidlogin|nid\.naver\.com\/nidlogin/i.test(u2)) {
        const m3 = u2.match(/[?&]blogId=([A-Za-z0-9_]+)/i) || u2.match(/blog\.naver\.com\/([A-Za-z0-9_]+)/i);
        if (m3 && !/^(PostList|PostView|MyBlog|Main|GoBlogWrite|PostWriteForm|api|static)$/i.test(m3[1])) blogId = m3[1];
        if (!blogId) {
          const html2 = await page.content().catch(() => "");
          const m4 = String(html2).match(/"blogId"\s*:\s*"([A-Za-z0-9_]+)"/);
          if (m4) blogId = m4[1];
        }
      }
    }
    return { loggedIn: true, blogId: blogId, url: url };
  } finally {
    await page.close().catch(() => {});
  }
}

async function verifyAccountOrThrow(context, opts) {
  const o = opts || {};
  const auth = await getAuthCookies(context);
  if (!auth.hasAut || !auth.hasSes) {
    throw new StageError(
      "login",
      "LOGIN_REQUIRED: 네이버 로그인 쿠키(NID_AUT/NID_SES)가 없습니다. 먼저 --login 으로 savejeong 로그인을 해 주세요.",
      EXIT.LOGIN_REQUIRED
    );
  }
  const det = await detectBlogId(context);
  if (!det.loggedIn) {
    throw new StageError(
      "login",
      "LOGIN_REQUIRED: 세션이 만료되어 로그인 화면으로 이동했습니다. --login 을 다시 실행해 주세요.",
      EXIT.LOGIN_REQUIRED
    );
  }
  if (det.blogId !== BLOG_ID) {
    let loggedOut = false;
    if (o.logoutOnWrong) {
      try {
        const p = await context.newPage();
        await p.goto(URLS.logout, { timeout: T(15000) }).catch(() => {});
        await sleep(800);
        await p.close().catch(() => {});
        loggedOut = true;
      } catch (e) {}
    }
    const who = det.blogId || "UNKNOWN";
    const isMyungli = who === "myungli";
    throw new StageError(
      "account",
      "WRONG_ACCOUNT: 현재 로그인된 계정이 '" + who + "' 입니다" +
        (isMyungli ? " (myungli — 메인 수익 블로그 계정!)" : "") +
        ". 이 스크립트는 '" + BLOG_ID + "' 전용이며 절대 발행하지 않습니다." +
        (loggedOut ? " 이 프로필에서 로그아웃했습니다. --login 을 다시 실행해 savejeong 로 로그인해 주세요." : " 로그인 계정을 확인해 주세요."),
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

async function doLogin(ctx) {
  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    page.on("dialog", async (d) => {
      event("DIALOG", d.type() + ": " + String(d.message()).replace(/\s+/g, " ").slice(0, 120));
      try {
        await d.dismiss();
      } catch (e) {}
    });
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    await page.goto(URLS.login, { waitUntil: "domcontentloaded", timeout: T(45000) });
    const stay = await ensureStaySignedIn(page);
    event("LOGIN", "체크박스 '로그인 상태 유지' 자동 설정: " + (stay ? "OK" : "실패 — 로그인 화면에서 직접 체크해 주세요"));
    console.log("[savejeong] Chrome 창에서 savejeong 아이디로 로그인(+2단계 인증)을 완료해 주세요.");
    console.log("[savejeong] 로그인이 확인되면 자동으로 닫힙니다. 최대 " + Math.round(LOGIN_TIMEOUT_MS / 60000) + "분 대기합니다.");
    const deadline = Date.now() + LOGIN_TIMEOUT_MS;
    let ok = false;
    while (Date.now() < deadline) {
      await sleep(2000);
      const a = await getAuthCookies(context);
      if (a.hasAut && a.hasSes) {
        ok = true;
        break;
      }
    }
    if (!ok) {
      throw new StageError("login", "LOGIN_TIMEOUT: 제한 시간 안에 로그인이 확인되지 않았습니다. --login 을 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    await sleep(2000);
    const auth = await getAuthCookies(context);
    if (auth.hasAut && !(auth.autExpires > 0)) {
      event("WARN", "NID_AUT 쿠키에 만료 시각이 없습니다(세션 쿠키). '로그인 상태 유지'가 꺼진 채 로그인했을 수 있습니다 — 브라우저를 닫으면 로그인이 풀립니다. 다시 --login 해서 '로그인 상태 유지'를 켜고 로그인해 주세요.");
    }
    await verifyAccountOrThrow(context, { logoutOnWrong: true });
    await writeJsonAtomic(path.join(HOME_DIR, "logs", "login-result.json"), {
      ok: true,
      blogId: BLOG_ID,
      checkedAt: isoKst(Date.now()),
      authCookieExpires: auth.autExpires > 0 ? new Date(auth.autExpires * 1000).toISOString() : null,
    });
    event("LOGIN", "OK blogId=" + BLOG_ID + " cookieExpires=" + (auth.autExpires > 0 ? new Date(auth.autExpires * 1000).toISOString() : "session-cookie"));
    await writeLastRun({ mode: "login", outcome: "ok", postId: null, message: "login ok as " + BLOG_ID });
    return EXIT.OK;
  } finally {
    try {
      await context.close();
    } catch (e) {}
  }
}

// 로그인이 풀렸을 때: 에러로 튕기지 않고 눈에 보이는(headed) Chrome 창에 네이버 로그인/QR 화면을 띄워
// 원영님이 직접 로그인할 때까지 최대 AUTO_LOGIN_WAIT_MS(기본 180초) 기다린다.
// 로그인(NID_AUT + NID_SES)이 확인되면 프로필에 저장된 그 창으로 계속 진행한다.
async function waitForInteractiveLogin(context, page, reason) {
  event("LOGIN", "로그인 필요(" + (reason || "session") + ") — 화면에서 savejeong 로그인을 기다립니다. 최대 " + AUTO_LOGIN_WAIT_SEC + "초");
  try {
    await page.bringToFront();
  } catch (e) {}
  try {
    let cur = "";
    try { cur = page.url(); } catch (e) {}
    if (!/nidlogin|nid\.naver\.com\/nidlogin/i.test(cur)) {
      await page.goto(URLS.login, { waitUntil: "domcontentloaded", timeout: T(45000) }).catch(() => {});
    }
  } catch (e) {}
  const stay = await ensureStaySignedIn(page);
  event("LOGIN", "'로그인 상태 유지' 자동 설정: " + (stay ? "OK" : "실패 — 화면에서 직접 체크해 주세요"));
  console.log("[savejeong] 네이버 로그인이 풀렸거나 필요합니다. 열린 Chrome 창에서 savejeong 계정으로 로그인(또는 QR 로그인)해 주세요.");
  console.log("[savejeong] 로그인이 확인되면 자동으로 계속 진행합니다. 최대 " + AUTO_LOGIN_WAIT_SEC + "초 기다립니다.");
  const deadline = Date.now() + AUTO_LOGIN_WAIT_MS;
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
    // 안전 종료 전에 지금 화면(로그인 페이지)을 스크린샷으로 남긴다.
    try {
      ensureLogsDir();
      const shot = path.join(HOME_DIR, "logs", "login-timeout-" + fileStamp() + ".png");
      await page.screenshot({ path: shot, timeout: T(8000) }).catch(() => {});
      event("DIAG", "로그인 대기 화면 캡처 저장 " + shot);
    } catch (e0) {}
    throw new StageError(
      "login",
      "LOGIN_TIMEOUT: " + AUTO_LOGIN_WAIT_SEC + "초 안에 네이버 로그인이 확인되지 않았습니다. 화면을 캡처해 저장했으니 로그인 후 다시 실행해 주세요.",
      EXIT.LOGIN_REQUIRED
    );
  }
  await sleep(1500);
  const auth = await getAuthCookies(context);
  if (auth.hasAut && !(auth.autExpires > 0)) {
    event("WARN", "NID_AUT 쿠키에 만료 시각이 없습니다(세션 쿠키). '로그인 상태 유지'를 켜고 로그인해야 다음 실행에서도 유지됩니다.");
  }
  await writeJsonAtomic(path.join(HOME_DIR, "logs", "login-result.json"), {
    ok: true,
    blogId: BLOG_ID,
    checkedAt: isoKst(Date.now()),
    authCookieExpires: auth.autExpires > 0 ? new Date(auth.autExpires * 1000).toISOString() : null,
    via: "interactive-login",
  });
  event("LOGIN", "로그인 확인됨 — 같은 창으로 계속 진행합니다.");
}

// 현재 로그인 상태 확인. 쿠키가 없거나 세션이 만료됐으면 로그인 창을 띄워 대기한다.
async function ensureLoggedIn(context, page) {
  const auth = await getAuthCookies(context);
  if (auth.hasAut && auth.hasSes) {
    const det = await detectBlogId(context);
    if (det.loggedIn && det.blogId === BLOG_ID) return { auth: auth, det: det, via: "cookie" };
    if (det.loggedIn && det.blogId && det.blogId !== BLOG_ID) {
      const who = det.blogId || "UNKNOWN";
      throw new StageError(
        "account",
        "WRONG_ACCOUNT: 현재 로그인된 계정이 '" + who + "' 입니다. 이 스크립트는 '" + BLOG_ID + "' 전용이며 절대 발행하지 않습니다. 열린 Chrome 창에서 로그아웃한 뒤 savejeong 계정으로 로그인해 주세요.",
        EXIT.WRONG_ACCOUNT
      );
    }
    await waitForInteractiveLogin(context, page, "세션 만료 또는 계정 미확인");
  } else {
    await waitForInteractiveLogin(context, page, "로그인 쿠키 없음");
  }
  const res = await verifyAccountOrThrow(context, { logoutOnWrong: false });
  return { auth: res.auth, det: res.det, via: "interactive-login" };
}

// --check-login: 로그인 상태만 확인한다. 풀렸으면 로그인 창을 열어 직접 로그인할 때까지 기다린다.
async function doCheckLogin(ctx) {
  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    page.on("dialog", async (d) => {
      event("DIALOG", d.type() + ": " + String(d.message()).replace(/\s+/g, " ").slice(0, 120));
      try {
        await d.dismiss();
      } catch (e) {}
    });
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    const res = await ensureLoggedIn(context, page);
    event("LOGIN", "OK blogId=" + BLOG_ID + " via=" + res.via);
    console.log("CHECK-LOGIN OK: blogId=" + BLOG_ID + " via=" + res.via);
    await writeLastRun({ mode: "check-login", outcome: "ok", postId: null, message: "login ok as " + BLOG_ID + " via=" + res.via });
    return EXIT.OK;
  } catch (e) {
    // finally 에서 창을 닫기 전에 현재 화면을 캡처해 남긴다.
    try { await dumpDiag(ctx, e); ctx.diagDone = true; } catch (e2) {}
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

async function getEditorFrame(page) {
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
    const fr = page.frames().find((f) => f !== page.mainFrame() && /PostWrite|Redirect=Write|PostUpdate/i.test(f.url()));
    if (fr) return fr;
  } catch (e) {}
  return null;
}

async function frameText(frame) {
  try {
    return await frame.evaluate(() => (document.body ? document.body.innerText || "" : ""));
  } catch (e) {
    return "";
  }
}

async function frameContains(frame, probeNoSpace) {
  if (!probeNoSpace) return false;
  const txt = await frameText(frame);
  return txt.replace(/\s+/g, "").includes(probeNoSpace);
}

async function detectCaptcha(page) {
  try {
    const hit = await page.evaluate(() => {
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
    return hit;
  } catch (e) {
    return null;
  }
}

async function dismissPopups(frame) {
  const groups = [
    ["help-panel", S.helpClose],
    ["draft-restore", S.draftCancel],
  ];
  for (const g of groups) {
    const hit = await firstVisible(frame, g[1], 0);
    if (hit) {
      event("POPUP", "closing " + g[0] + " (" + hit.selector + ")");
      await clickLoc(hit.loc, T(2500));
      await sleep(400);
    }
  }
}

async function waitForEditor(page, ctx) {
  const deadline = Date.now() + T(60000);
  while (Date.now() < deadline) {
    let u = "";
    try {
      u = page.url();
    } catch (e) {}
    if (/nidlogin|nid\.naver\.com\/nidlogin/i.test(u)) {
      throw new StageError("login", "LOGIN_REQUIRED: 글쓰기 화면이 로그인 페이지로 이동했습니다. --login 을 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
    }
    if (await detectCaptcha(page)) {
      throw new StageError("captcha", "CAPTCHA_DETECTED: 글쓰기 화면에서 보안문자가 감지되었습니다. 자동 발행을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
    }
    const fr = await getEditorFrame(page);
    if (fr) {
      if (ctx) ctx.frame = fr;
      await dismissPopups(fr);
      const t = await firstVisible(fr, S.title, 0);
      if (t) return fr;
      const b = await firstVisible(fr, S.bodyModule, 0);
      if (b) return fr;
    }
    await sleep(500);
  }
  throw new StageError("editor", "스마트에디터 화면이 열리지 않았습니다 (60초 초과). 로그인/네트워크/팝업 상태를 확인해 주세요.", EXIT.ERROR);
}

// ------------------------------------------------------------------ 에디터 조작

async function docState(frame) {
  try {
    return await frame.evaluate(() => {
      const comps = Array.from(document.querySelectorAll(".se-component"));
      const texts = comps.map((c) => c.innerText || "");
      return {
        count: comps.length,
        len: texts.reduce((a, s) => a + s.length, 0),
        images: document.querySelectorAll("img.se-image-resource").length,
        imageComps: document.querySelectorAll(".se-component.se-image").length,
        quotes: document.querySelectorAll(".se-component.se-quotation, .se-section-quotation, .se-quotation-container").length,
      };
    });
  } catch (e) {
    return null;
  }
}

async function waitDocChange(frame, before, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    await sleep(250);
    last = await docState(frame);
    if (!last || !before) return last;
    if (last.count > before.count || last.len > before.len + 5) return last;
  }
  return last || (await docState(frame));
}

function docChanged(before, after) {
  if (!before || !after) return false;
  return after.count > before.count || after.len > before.len + 5;
}

async function imageCount(frame) {
  try {
    return await frame.evaluate(() => document.querySelectorAll("img.se-image-resource").length);
  } catch (e) {
    return null;
  }
}

// 본문 셀렉터(2026-12-21 실 Windows SmartEditor ONE 수리):
// 실제 Windows Chrome(sandbox=on)에서는 .se-main-container 가 본문 노드를 감싸지 않는 경우가 있어
// 기존 .se-main-container 경로만으로는 lastBodyInfo() 가 null 을 돌려줬다(제목 입력 뒤 stage=body exit=1).
// → .se-main-container 경로를 먼저 보고, 없으면 S.bodyModule 전체를 .se-documentTitle(제목) 밖에서 찾는다.
const BODY_EXACT_SELECTORS = [
  ".se-main-container .se-component.se-text .se-module.se-module-text .se-text-paragraph",
  ".se-main-container .se-module.se-module-text .se-text-paragraph",
  ".se-main-container .se-text-paragraph",
  ".se-main-container .se-module.se-module-text",
];
// S.bodyModule 의 [data-a11y-title='본문']·.se-module-text 는 래퍼(컴포넌트/모듈)일 수 있으므로
// 문단(.se-text-paragraph)을 먼저 보고, 래퍼·.se-content·placeholder 순으로 폴백한다.
const BODY_FALLBACK_SELECTORS = (() => {
  const out = [];
  const add = (s) => {
    if (s && out.indexOf(s) < 0) out.push(s);
  };
  for (const s of S.bodyModule) if (s !== "[data-a11y-title='본문']") add(s);
  add(".se-content .se-text-paragraph");
  add("[data-a11y-title='본문']");
  add(".se-component.se-text .se-placeholder");
  add(".se-module.se-module-text .se-placeholder");
  add(".se-placeholder.__se_placeholder");
  add("[contenteditable='true']");
  return out;
})();
const BODY_CARET_SELECTORS = BODY_EXACT_SELECTORS.concat(BODY_FALLBACK_SELECTORS);

// 후보 선택자 순서대로 '제목(.se-documentTitle / data-a11y-title=제목) 밖의 마지막 보이는 요소'를 찾는다.
// 제목 문단은 절대 본문으로 고르지 않는다.
async function findLastBodyElement(frame, selectors) {
  try {
    return await frame.evaluate((sels) => {
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      for (const sel of sels) {
        let els = [];
        try {
          els = Array.from(document.querySelectorAll(sel));
        } catch (e) {
          continue;
        }
        for (let i = els.length - 1; i >= 0; i--) {
          const el = els[i];
          if (inTitle(el) || !vis(el)) continue;
          return { selector: sel, index: i, count: els.length, text: String(el.innerText || "").trim() };
        }
      }
      return null;
    }, selectors);
  } catch (e) {
    return null;
  }
}

async function lastBodyInfo(frame) {
  let hit = await findLastBodyElement(frame, BODY_EXACT_SELECTORS);
  if (!hit) hit = await findLastBodyElement(frame, BODY_FALLBACK_SELECTORS);
  if (!hit) return null;
  try {
    const loc = frame.locator(hit.selector).nth(hit.index);
    return { loc: loc, selector: hit.selector, text: hit.text };
  } catch (e) {
    return null;
  }
}

async function placeCaretAtEndOfLastParagraph(frame) {
  try {
    return await frame.evaluate((sels) => {
      const inTitle = (el) => !!(el && el.closest && (el.closest(".se-documentTitle") || el.closest("[data-a11y-title='제목']")));
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
      };
      let el = null;
      for (const s of sels) {
        let els = [];
        try {
          els = Array.from(document.querySelectorAll(s));
        } catch (e) {
          continue;
        }
        for (let i = els.length - 1; i >= 0; i--) {
          if (inTitle(els[i]) || !vis(els[i])) continue;
          el = els[i];
          break;
        }
        if (el) break;
      }
      if (!el) return false;
      // pasteViaEvent 는 document.activeElement 로 이벤트를 보내므로 편집 영역에 포커스를 먼저 준다.
      const editable = (el.closest && el.closest("[contenteditable='true']")) || (el.isContentEditable ? el : null);
      try {
        if (editable && editable.focus) editable.focus({ preventScroll: true });
      } catch (e) {}
      el.scrollIntoView({ block: "center" });
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    }, BODY_CARET_SELECTORS);
  } catch (e) {
    return false;
  }
}

async function focusTail(page, frame) {
  for (let i = 0; i < 12; i++) {
    const info = await lastBodyInfo(frame);
    if (info) {
      const clean = info.text.replace(/[\u200b\s]+/g, "");
      if (clean === "") {
        await clickLoc(info.loc);
        await sleep(300);
        return "clicked-empty";
      }
    }
    await sleep(350);
  }
  const placed = await placeCaretAtEndOfLastParagraph(frame);
  event("WARN", "새 빈 문단을 찾지 못해 마지막 문단 끝으로 커서를 옮겼습니다 (placed=" + placed + ").");
  await sleep(250);
  return placed ? "caret-end" : "none";
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ------------------------------------------------------------------ 매거진 서식 HTML 템플릿
// 2026-12-21 확정 톤 (publish_sc1_final.mjs 1736ee0 / publish_sc_queue.mjs 4242901 와 동일 계열)
//   1) notice  : 대가성 고지 전용 앰버 박스 (#fff8e1 / #e6b450 / #9a4d00) — 기존 스타일 그대로 유지
//   2) source  : '■ 이 글의 기준과 출처' — 차분한 회색 문단 <p> (#6b7280 / 13px / 상단 구분선 #e5e7eb, 헤더 strong #4b5563, ■ 제거). blockquote 금지!
//   3) quote   : 소제목 인용구 — 딥네이비 좌측 바(#1b365d) + 연한 배경(#eef3f9) + 18px 굵게
//   4) link    : 'naver.me/...' 제휴 링크 한 줄 — 연한 파랑 박스 + 클릭 가능한 <a href> (URL 변형 금지)
//   5) 체크 포인트(첫째,·둘째,·셋째,) — 연한 카드(#fafbfc) + 앰버 좌측 바(#d97706)
//   6) 본문    : 16px · line-height 1.85 · 아래 여백 15px + 핵심 숫자 딥네이비 굵게
const HL_NUM = "(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?";
const HL_SCALE = "(?:조|억|천|백|십|만)";
const HL_UNIT = "(?:%p?|원|년|월|일|건|명|세(?!대)|개월|개|시간|호|주(?!택))";
const HL_RANGE = HL_NUM + " ?[~～–] ?" + HL_NUM + " ?" + HL_UNIT;
const HL_AMOUNT = HL_NUM + "(?: ?" + HL_SCALE + ")* ?" + HL_UNIT + "|" + HL_NUM + "(?: ?" + HL_SCALE + ")+";
// 앞이 숫자·쉼표·점·하이픈인 조각(예: 2026-60호, 3.3%의 소수부)은 따로 잡지 않는다.
const HIGHLIGHT_RE = new RegExp("(?<![\\d,.\\-])(?:" + HL_RANGE + "|" + HL_AMOUNT + ")", "g");
// URL 조각은 숫자 강조 대상에서 제외한다 — 링크·주소는 절대 훼손하지 않는다.
const URL_SPLIT_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|(?:[A-Za-z0-9가-힣-]+\.)+(?:com|net|org|co\.kr|go\.kr|or\.kr|ac\.kr|re\.kr|kr|me|io|ai|app|dev)(?:\/[^\s<>"']*)?)/g;

function highlightNums(html) {
  return String(html)
    .split(URL_SPLIT_RE)
    .map((seg, i) => (i % 2 === 1 ? seg : seg.replace(HIGHLIGHT_RE, '<strong style="color:#1b365d;font-weight:700;">$&</strong>')))
    .join("");
}

function blocksToHtml(blocks) {
  return blocks
    .map((b) => {
      if (b.type === "image") return "";
      const raw = String(b.text || "").trim();
      // 1) 공식 대가성 고지 (FTC notice) — 기존 앰버 강조 박스 스타일 그대로 유지
      if (b.type === "notice") {
        const lines = raw.split("\n").map(escHtml);
        return (
          '<p style="margin:0 0 18px 0;padding:12px 14px;border:1px solid #e6b450;border-radius:8px;background-color:#fff8e1;">' +
          '<strong style="color:#9a4d00;font-size:18px;font-weight:700;line-height:1.6;">' +
          lines.join("<br>") +
          "</strong></p>"
        );
      }
      // 2) 기준과 출처: 차분한 회색 문단 <p> (숫자 강조 없음 · blockquote 사용 금지 · 헤더의 ■ 제거)
      //    ^■?\s*(이 글의\s*)?기준과 출처 — '■ 이 글의 기준과 출처' / '■ 기준과 출처' / '이 글의 기준과 출처' 모두 같은 서식.
      if (SOURCE_HEAD_RE.test(raw)) {
        const lines = raw.split("\n");
        const head = lines[0].replace(/^\s*■\s*/, "").trim();
        const rest = lines.slice(1).map((ln) => escHtml(ln));
        const body = ['<strong style="color:#4b5563;">' + escHtml(head) + "</strong>"].concat(rest).join("<br>");
        return (
          '<p style="margin:26px 0 8px 0;padding-top:14px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:13px;line-height:1.65;">' +
          body +
          "</p>"
        );
      }
      // 3) 소제목 인용구 헤더 (딥네이비 좌측 바)
      if (b.type === "quote") {
        return (
          '<blockquote style="margin:26px 0 12px 0;padding:11px 14px;background:#eef3f9;border-left:4px solid #1b365d;color:#1b365d;font-size:18px;font-weight:700;line-height:1.45;">' +
          escHtml(raw) +
          "</blockquote>"
        );
      }
      // 4) 제휴 링크 한 줄: 클릭 가능한 링크 박스 (발급된 naver.me URL 은 절대 변형하지 않는다)
      if (TRAVEL_LINK_ONE_RE.test(raw)) {
        const ll = raw.split("\n").map((ln) =>
          ln
            .split(/(https:\/\/naver\.me\/[A-Za-z0-9]+)/g)
            .map((seg, i) =>
              i % 2 === 1
                ? '<a href="' + seg + '" target="_blank" rel="noopener noreferrer" style="color:#1b365d;font-weight:700;text-decoration:underline;">' + seg + "</a>"
                : escHtml(seg)
            )
            .join("")
        );
        return (
          '<p style="margin:20px 0;padding:12px 14px;background:#f0f6ff;border:1px solid #bfdbfe;border-radius:8px;font-size:15px;font-weight:700;color:#1b365d;line-height:1.7;">' +
          ll.join("<br>") +
          "</p>"
        );
      }
      // 5) 체크 포인트 문단 (첫째, / 둘째, / 셋째,)
      if (/^(첫째|둘째|셋째),/.test(raw)) {
        const styled = highlightNums(escHtml(raw)).replace(
          /^(첫째,|둘째,|셋째,)/,
          '<strong style="color:#b45309;font-weight:700;">$1</strong>'
        );
        return (
          '<p style="margin:0 0 12px 0;padding:10px 12px;background:#fafbfc;border-left:3px solid #d97706;font-size:16px;line-height:1.85;color:#222222;">' +
          styled +
          "</p>"
        );
      }
      // 5) 일반 본문: 넉넉한 행간 + 핵심 숫자 굵게
      const plines = raw.split("\n").map((ln) => highlightNums(escHtml(ln)));
      return '<p style="margin:0 0 15px 0;font-size:16px;line-height:1.85;color:#222222;">' + plines.join("<br>") + "</p>";
    })
    .join("");
}

function blocksToPlain(blocks) {
  return blocks.map((b) => String(b.text || "")).join("\n");
}

function probeOfBlocks(blocks) {
  for (const b of blocks) {
    // 기준과 출처 블록은 렌더링 때 맨 앞 '■' 가 제거되므로 probe 에서도 빼고 확인한다.
    const flat = String(b.text || "").replace(/^\s*■\s*/, "").replace(/\s+/g, "");
    if (flat.length >= 6) return flat.slice(0, 12);
  }
  return "";
}

function buildOps(blocks) {
  const ops = [];
  let cur = [];
  const flush = () => {
    if (cur.length) {
      ops.push({ kind: "text", blocks: cur });
      cur = [];
    }
  };
  for (const b of blocks) {
    if (b.type === "image") {
      flush();
      ops.push({ kind: "image", file: b.file });
    } else {
      cur.push(b);
    }
  }
  flush();
  return ops;
}

// OS 클립보드 없이 paste 이벤트로 HTML 을 넣는다 (화면 잠금 상태에서도 동작).
// 주의: Playwright evaluate 에는 문자열이 아니라 실제 함수를 넘겨야 page 안에서 실행된다.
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
    await sleep(700);
    return true;
  } catch (e) {
    return false;
  }
}

async function pasteRich(page, frame, blocks, label) {
  const html = blocksToHtml(blocks);
  const plain = blocksToPlain(blocks);
  const probe = probeOfBlocks(blocks);
  const before = await docState(frame);

  // 1) OS 클립보드 없이 paste 이벤트로 먼저 시도 (화면 잠금 상태에서도 동작 — 2026-10 실측 근거)
  const handled = await pasteViaEvent(frame, html, plain);
  if (handled) {
    await sleep(450);
    const after = await waitDocChange(frame, before, T(4000));
    if (docChanged(before, after)) {
      event("PASTE", label + ": paste-event OK (components " + (before ? before.count : "?") + "→" + (after ? after.count : "?") + ")");
      if (probe && !(await frameContains(frame, probe))) event("WARN", label + ": 붙여넣은 뒤 본문에서 문구를 확인하지 못했습니다 (probe=" + probe + ")");
      return "paste-event";
    }
  }
  // 2) OS 클립보드 기록 후 Ctrl+V
  const ok = await pasteViaClipboard(page, html, plain);
  if (ok) {
    const after = await waitDocChange(frame, before, T(4000));
    if (docChanged(before, after)) {
      event("PASTE", label + ": clipboard Ctrl+V OK (components " + (before ? before.count : "?") + "→" + (after ? after.count : "?") + ")");
      if (probe && !(await frameContains(frame, probe))) event("WARN", label + ": 붙여넣은 뒤 본문에서 문구를 확인하지 못했습니다 (probe=" + probe + ")");
      return "clipboard";
    }
  }
  throw new StageError(
    "body-paste",
    "본문 붙여넣기 실패 (" + label + "): 에디터가 붙여넣기를 받지 않았습니다. 화면 잠금/클립보드/에디터 변경 여부를 확인해 주세요.",
    EXIT.ERROR
  );
}

async function readTitleText(frame) {
  try {
    return await frame.evaluate(() => {
      const els = document.querySelectorAll("[data-a11y-title='제목'], .se-documentTitle .se-text-paragraph");
      for (const el of els) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden") return String(el.innerText || el.textContent || "");
      }
      return "";
    });
  } catch (e) {
    return "";
  }
}

async function fillTitle(page, frame, title) {
  const t = await firstVisible(frame, S.title, T(30000));
  if (!t) throw new StageError("title", "제목 입력 영역을 찾지 못했습니다 ([data-a11y-title='제목']).", EXIT.ERROR);
  await clickLoc(t.loc);
  await sleep(300);
  const probe = title.replace(/\s+/g, "").slice(0, 12);
  if (HUMAN_ON) {
    // 사람형: 1자씩 insertText + 50~130ms 랜덤 지연 → 제목 값 정확 일치 검증(불일치 시 안전한 insertText 폴백)
    const norm = (s) => String(s || "").replace(/[\s\u200b]+/g, "");
    const preTitle = norm(await readTitleText(frame));
    if (preTitle.length > 0) {
      // 제목칸에 이미 뭔가 들어 있을 때만 비운다 (빈 에디터에서 전체선택/삭제가 에디터로 새지 않게)
      try { await page.keyboard.press("Control+A"); } catch (e) {}
      try { await page.keyboard.press("Backspace"); } catch (e) {}
    }
    const beforeKeys = humanStats.keys;
    await humanTypeText(page, title);
    await sleep(300);
    let got = await readTitleText(frame);
    let exact = norm(got) === norm(title);
    if (!exact) {
      humanStats.fallbacks += 1;
      event("HUMAN", "title mismatch → insertText fallback (got=" + norm(got).length + " want=" + norm(title).length + ")");
      await clickLoc(t.loc);
      await page.keyboard.press("Control+A").catch(() => {});
      await page.keyboard.press("Backspace").catch(() => {});
      await page.keyboard.insertText(title).catch(() => {});
      await sleep(600);
      got = await readTitleText(frame);
      exact = norm(got) === norm(title);
    }
    let ok = exact || (await frameContains(frame, probe));
    for (let i = 0; i < 8 && !ok; i++) {
      await sleep(400);
      ok = await frameContains(frame, probe);
    }
    if (!ok) throw new StageError("title", "제목을 입력했지만 에디터에서 확인되지 않았습니다.", EXIT.ERROR);
    event("HUMAN", "title typed chars=" + (humanStats.keys - beforeKeys) + " exact=" + (exact ? "OK" : "NG") + " valueLen=" + norm(got).length);
    event("TITLE", "filled len=" + title.length + " human=1 exact=" + (exact ? "OK" : "NG"));
    return;
  }
  await page.keyboard.type(title, { delay: 15 });
  await sleep(600);
  let ok = await frameContains(frame, probe);
  for (let i = 0; i < 8 && !ok; i++) {
    await sleep(400);
    ok = await frameContains(frame, probe);
  }
  if (!ok) {
    event("WARN", "제목 입력이 확인되지 않아 insertText 로 재시도합니다.");
    await clickLoc(t.loc);
    await page.keyboard.press("Control+A").catch(() => {});
    await page.keyboard.press("Backspace").catch(() => {});
    await page.keyboard.insertText(title).catch(() => {});
    await sleep(600);
    ok = await frameContains(frame, probe);
  }
  if (!ok) throw new StageError("title", "제목을 입력했지만 에디터에서 확인되지 않았습니다.", EXIT.ERROR);
  event("TITLE", "filled len=" + title.length);
}

async function insertImage(page, frame, absPath, expectedTotal, nth) {
  const btn = await firstVisible(frame, S.imageButton, T(10000));
  if (!btn) throw new StageError("image", "사진 추가 버튼(se-image-toolbar-button)을 찾지 못했습니다.", EXIT.ERROR);
  const before = await imageCount(frame);
  const waitChooser = page.waitForEvent("filechooser", { timeout: T(15000) }).catch(() => null);
  await clickLoc(btn.loc);
  const chooser = await waitChooser;
  if (!chooser) {
    throw new StageError("image", "사진 선택창(file chooser)이 열리지 않았습니다: " + path.basename(absPath), EXIT.ERROR);
  }
  await chooser.setFiles(absPath);
  let ok = false;
  let last = before == null ? 0 : before;
  const deadline = Date.now() + T(90000);
  while (Date.now() < deadline) {
    await sleep(500);
    const n = await imageCount(frame);
    if (n != null) last = n;
    if (before != null && last > before) {
      ok = true;
      break;
    }
  }
  if (!ok) {
    const st = await docState(frame);
    throw new StageError(
      "image",
      "이미지 업로드가 확인되지 않았습니다 (" + path.basename(absPath) + ", before=" + before + ", after=" + last + ", imageComps=" + (st ? st.imageComps : "?") + ").",
      EXIT.ERROR
    );
  }
  await sleep(800);
  event("IMAGE", path.basename(absPath) + " uploaded (" + last + "/" + expectedTotal + ")");
  const how = await focusTail(page, frame);
  return how;
}

async function fillBodyAndImages(page, frame, post) {
  const ops = buildOps(post.blocks);
  const expectedImages = post.images.length;
  const first = await lastBodyInfo(frame);
  if (!first) {
    event("BODY", "matched=none tried=" + BODY_CARET_SELECTORS.join(" | "));
    throw new StageError("body", "본문 입력 영역을 찾지 못했습니다.", EXIT.ERROR);
  }
  event("BODY", "matched=" + first.selector + " textLen=" + first.text.length);
  await clickLoc(first.loc);
  await sleep(350);
  if (HUMAN_ON) await humanSleep(HUMAN_CFG.dwell[0], HUMAN_CFG.dwell[1]); // 제목 뒤 본문으로 넘어가기 전 체류 대기
  let imgDone = 0;
  let textSegs = 0;
  let humanChunks = 0;
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (op.kind === "image") {
      const abs = path.join(post.dir, op.file);
      if (HUMAN_ON) await humanSleep(700, 1500); // 사진 버튼 누르기 전 숨 고르기
      await insertImage(page, frame, abs, expectedImages, imgDone + 1);
      imgDone += 1;
      if (HUMAN_ON) {
        humanStats.images += 1;
        await humanMicroScroll(page, frame);
        if (i < ops.length - 1) await humanSleep(HUMAN_CFG.image[0], HUMAN_CFG.image[1]); // 이미지 업로드 사이 1.5~3.0s
      }
    } else {
      textSegs += 1;
      if (HUMAN_ON) {
        // 사람형: 섹션/문단 청크 단위로 나눠 붙여넣고 청크 사이 0.8~2.2s 휴지 + 미세 스크롤
        const n = await pasteBlocksHuman(page, frame, op.blocks, "segment-" + textSegs);
        humanChunks += n;
        event("HUMAN", "body textSegment=" + textSegs + " blocks=" + op.blocks.length + " chunks=" + n);
        if (i < ops.length - 1) await humanSleep(HUMAN_CFG.block[0], HUMAN_CFG.block[1]);
      } else {
        await pasteRich(page, frame, op.blocks, "segment-" + textSegs);
      }
    }
  }
  const st = await docState(frame);
  if (HUMAN_ON) event("HUMAN", "images uploaded=" + imgDone + "/" + expectedImages + " chunks=" + humanChunks);
  event(
    "BODY",
    "ops=" + ops.length + " images=" + imgDone + "/" + expectedImages + " textSegments=" + textSegs + (HUMAN_ON ? " humanChunks=" + humanChunks : "") + " doc=" + JSON.stringify(st)
  );
  if (!st || st.images < expectedImages) {
    throw new StageError("body", "본문 이미지 개수가 부족합니다 (" + (st ? st.images : "?") + "/" + expectedImages + ").", EXIT.ERROR);
  }
  return st;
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

async function openPublishPanel(page, frame) {
  if (await layerOpen(frame)) return true;
  const opener = await firstVisible(frame, S.publishOpen, T(10000));
  if (!opener) throw new StageError("publish-panel", "발행 버튼(publish_btn)을 찾지 못했습니다.", EXIT.ERROR);
  await clickLoc(opener.loc);
  const deadline = Date.now() + T(15000);
  while (Date.now() < deadline) {
    if (await layerOpen(frame)) {
      await sleep(600);
      return true;
    }
    const cat = await firstVisible(frame, S.categoryOpen, 0);
    if (cat) {
      await sleep(300);
      return true;
    }
    await sleep(250);
  }
  throw new StageError("publish-panel", "발행 설정 패널이 열리지 않았습니다 (layer_publish 없음).", EXIT.ERROR);
}

async function closePublishPanel(page, frame) {
  for (let i = 0; i < 4; i++) {
    if (!(await layerOpen(frame))) return true;
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(500);
  }
  return !(await layerOpen(frame));
}

async function setVisibilityPublic(frame) {
  try {
    const loc = frame.locator("#open_public").first();
    if ((await loc.count()) > 0) {
      await loc.evaluate((el) => el.click());
      await sleep(350);
      const checked = await loc.evaluate((el) => el.checked === true || el.getAttribute("aria-checked") === "true");
      event("VISIBILITY", "open_public 클릭 checked=" + checked);
      return checked === true;
    }
  } catch (e) {}
  event("WARN", "공개 설정 라디오(#open_public)를 찾지 못했습니다 — 에디터 기본 설정으로 진행합니다.");
  return false;
}

async function selectCategory(page, frame, category, fallbacks) {
  if (!category) return "skipped";
  const norm = (s) => String(s || "").replace(/하위\s*카테고리/g, "").replace(/\s+/g, " ").trim();
  const canon = (s) => norm(s).replace(/[·ㆍ\/\s]/g, "").toLowerCase();
  try {
    const btn = await firstVisible(frame, S.categoryOpen, T(5000));
    if (!btn) {
      event("WARN", "카테고리 버튼을 찾지 못했습니다 — 기본 카테고리로 진행합니다.");
      return "no-button";
    }
    const expanded = await btn.loc.getAttribute("aria-expanded").catch(() => null);
    if (expanded !== "true") {
      await clickLoc(btn.loc);
      await sleep(900);
    }
    const loc = await locateAllFirst(frame, S.categoryItems);
    if (!loc) {
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(300);
      event("WARN", "카테고리 목록 항목을 찾지 못했습니다.");
      return "no-items";
    }
    const n = Math.min(await loc.count(), 40);
    const names = [];
    for (let i = 0; i < n; i++) {
      const t = await loc.nth(i).innerText().catch(() => "");
      names.push(norm(t));
    }
    // 블로그에 실제로 있는 카테고리만 고른다: 요청 카테고리 → queue.defaults.categoryFallbacks 순서로 시도(정확일치 → 구분자무시 일치 → 1건만 포함).
    // 끝까지 없으면 에러를 내지 않고 에디터 기본 카테고리를 그대로 둔다(CATEGORY_NOT_FOUND 로 발행이 멈추지 않게).
    const findIdx = (target) => {
      if (!target) return -1;
      const tn = norm(target);
      let idx = names.findIndex((x) => x === tn);
      if (idx >= 0) return idx;
      const c = canon(target);
      if (!c) return -1;
      const hits = [];
      names.forEach((x, i) => {
        if (canon(x) === c) hits.push(i);
      });
      if (hits.length === 1) return hits[0];
      const part = [];
      names.forEach((x, i) => {
        const cx = canon(x);
        if (cx && cx.indexOf(c) >= 0) part.push(i);
      });
      if (part.length === 1) return part[0];
      return -1;
    };
    const wants = [category].concat(Array.isArray(fallbacks) ? fallbacks : []).filter(Boolean);
    let idx = -1;
    let usedTarget = null;
    for (const cand of wants) {
      idx = findIdx(cand);
      if (idx >= 0) {
        usedTarget = cand;
        break;
      }
    }
    if (idx < 0) {
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(300);
      event("WARN", "CATEGORY_NOT_FOUND target=" + category + " fallback=keep-default(기본 카테고리 유지) have=" + names.join(" | "));
      return "default-kept";
    }
    try {
      await loc.nth(idx).click({ timeout: T(4000) });
    } catch (e) {
      await loc.nth(idx).evaluate((el) => el.click()).catch(() => {});
    }
    await sleep(800);
    if (usedTarget && norm(usedTarget) !== norm(category) && canon(usedTarget) !== canon(category)) {
      event("CATEGORY", "FALLBACK selected " + names[idx] + " (requested=" + category + ")");
    } else {
      event("CATEGORY", "selected " + names[idx]);
    }
    return names[idx];
  } catch (e) {
    event("WARN", "카테고리 선택 중 오류: " + shortErr(e));
    try {
      await page.keyboard.press("Escape");
    } catch (e2) {}
    return "error";
  }
}

async function setTags(page, frame, tags) {
  if (!tags || !tags.length) return 0;
  const ti = await firstVisible(frame, S.tagInput, T(5000));
  if (!ti) {
    event("WARN", "태그 입력칸(#tag-input)을 찾지 못했습니다 — 태그 없이 진행합니다.");
    return 0;
  }
  let n = 0;
  const entered = [];
  const beforeKeys = humanStats.keys;
  for (const raw of tags.slice(0, 30)) {
    const t = String(raw).trim().replace(/^#/, "");
    if (!t) continue;
    try {
      await ti.loc.click();
      if (HUMAN_ON) {
        // 사람형: 태그도 1자씩 insertText + 랜덤 지연, 입력값 일치 확인(불일치 시 fill 폴백)
        try {
          await ti.loc.fill("");
        } catch (e) {}
        await humanTypeText(page, t);
        let val = "";
        try {
          val = await ti.loc.inputValue();
        } catch (e) {}
        if (String(val).trim() !== t) {
          humanStats.fallbacks += 1;
          event("HUMAN", "tag mismatch → fill fallback (" + t + ")");
          try {
            await ti.loc.fill(t, { timeout: T(2000) });
          } catch (e) {}
        }
        await humanSleep(140, 360);
      } else {
        await ti.loc.pressSequentially(t, { delay: 20 });
      }
      await page.keyboard.press("Enter");
      await sleep(350);
      if (HUMAN_ON) await humanSleep(220, 520);
      n += 1;
      entered.push(t);
    } catch (e) {
      event("WARN", "태그 입력 실패 (" + t + "): " + shortErr(e));
    }
  }
  if (HUMAN_ON) event("HUMAN", "tags entered=" + n + "/" + tags.length + " keys=" + (humanStats.keys - beforeKeys));
  let visible = 0;
  try {
    const txt = await frame.evaluate(() => (document.body ? document.body.innerText || "" : ""));
    visible = entered.filter((t) => txt.indexOf(t) >= 0).length;
  } catch (e) {}
  event("TAGS", "entered=" + n + "/" + tags.length + " visible=" + visible + "/" + tags.length);
  return n;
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
        document.querySelectorAll("[data-savejeong-click]").forEach((x) => x.removeAttribute("data-savejeong-click"));
        hits[0].el.setAttribute("data-savejeong-click", "1");
        return { label: hits[0].lb, count: hits.length };
      },
      { src: src, flags: flags || "i", maxLen: o.maxLen || 30, excludeSrc: o.excludeSrc || "", preferBottom: !!o.preferBottom }
    );
  } catch (e) {
    return null;
  }
  if (!found) return null;
  const loc = frame.locator("[data-savejeong-click='1']").first();
  const ok = await clickLoc(loc, T(4000));
  return ok ? found : null;
}

function looksPublished(u) {
  if (typeof u !== "string" || !u) return false;
  if (u.indexOf(PUBLISHED_HOST) < 0) return false;
  if (u.indexOf("Redirect=Write") >= 0) return false;
  if (/[?&]logNo=\d+/.test(u)) return true;
  try {
    const hostEsc = PUBLISHED_HOST.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(hostEsc + "/" + BLOG_ID + "/\\d{6,}").test(u);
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

function decodeXml(s) {
  return String(s)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function normalizeTitle(s) {
  return String(s || "")
    .replace(/["'“”‘’\s\u00a0]+/g, "")
    .trim();
}

async function findTitleInRss(title) {
  const want = normalizeTitle(title);
  if (!want) return null;
  let xml = "";
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(URLS.rss, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) savejeong-publisher/1.0" },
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
    if (t === want || t.indexOf(want) >= 0 || want.indexOf(t) >= 0) {
      const lm = it.match(/<link>([\s\S]*?)<\/link>/i) || it.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i);
      const rawLink = lm ? lm[1].replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "").trim() : "";
      const link = decodeXml(rawLink);
      const logNo = extractLogNo(link);
      const url = looksPublished(link) ? link : logNo ? "https://blog.naver.com/" + BLOG_ID + "/" + logNo : link;
      return { title: t, url: url, logNo: logNo };
    }
  }
  return null;
}

async function titleIsEmpty(frame) {
  try {
    return await frame.evaluate(() => {
      const sels = ["[data-a11y-title='제목'] .se-placeholder", ".se-documentTitle .se-placeholder", ".se-placeholder.__se_placeholder.se-fs32"];
      for (const s of sels) {
        const els = document.querySelectorAll(s);
        for (const el of els) {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden") return true;
        }
      }
      const els = document.querySelectorAll("[data-a11y-title='제목'], .se-documentTitle .se-text-paragraph");
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) return (el.innerText || "").trim().length === 0;
      }
      return true;
    });
  } catch (e) {
    return false;
  }
}

async function clickPublishAndWait(page, frame, post) {
  const btn = await firstVisible(frame, S.publishConfirm, T(10000));
  if (!btn) throw new StageError("publish", "최종 발행 버튼(seOnePublishBtn / confirm_btn)을 찾지 못했습니다.", EXIT.ERROR);
  if (HUMAN_ON) {
    // 사람형: 최종 발행 버튼 클릭 전 2.0~4.0s 최종 검토 대기
    const rv = await humanSleep(HUMAN_CFG.review[0], HUMAN_CFG.review[1]);
    event("HUMAN", "review wait=" + Math.round(rv) + "ms before 최종 발행 클릭");
  }
  event("PUBLISH", "clicking final publish button (" + btn.selector + ")");
  await clickLoc(btn.loc, T(6000));
  const deadline = Date.now() + T(90000);
  let confirmClicks = 0;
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
    const hit = urls.find(looksPublished);
    if (hit) {
      event("PUBLISH", "result url detected: " + hit);
      return { url: hit, logNo: extractLogNo(hit), via: "url" };
    }
    const scan = [];
    scan.push(frame);
    for (const f of frames) if (f !== frame && scan.indexOf(f) < 0) scan.push(f);
    for (const f of scan) {
      let txt = "";
      try {
        txt = await f.evaluate(() => (document.body ? document.body.innerText || "" : ""));
      } catch (e) {
        continue;
      }
      if (!txt) continue;
      if (confirmClicks < 3 && /발행\s*하시겠|등록\s*하시겠|정말\s*발행/.test(txt)) {
        const c = await clickByLabel(f, "^(확인|발행|예|네)$", "i", { maxLen: 10, excludeSrc: "예약|임시\\s*저장|취소|삭제|닫기" });
        if (c) {
          confirmClicks += 1;
          event("PUBLISH", "confirm dialog button clicked: " + c.label);
          await sleep(1200);
          break;
        }
      }
      if (/발행이?\s*완료|발행되었습니다|등록이\s*완료|등록되었습니다|블로그\s*보기|글\s*보기/.test(txt)) {
        let hrefs = [];
        try {
          hrefs = await f.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map((a) => a.href));
        } catch (e) {}
        const h = (hrefs || []).find(looksPublished);
        if (h) return { url: h, logNo: extractLogNo(h), via: "completion-link" };
        const c = await clickByLabel(f, "블로그\\s*보기|글\\s*보기|^확인$", "i", { maxLen: 14, excludeSrc: "예약|취소|삭제" });
        if (c) {
          event("PUBLISH", "completion button clicked: " + c.label);
          await sleep(1500);
          break;
        }
      }
    }
  }
  const rss = await findTitleInRss(post.title);
  if (rss) {
    event("PUBLISH", "RSS 에서 발행 확인: " + rss.url);
    return { url: rss.url, logNo: rss.logNo, via: "rss-after-timeout" };
  }
  throw new StageError(
    "publish-wait",
    "발행 버튼을 눌렀지만 발행 완료(글 주소)를 확인하지 못했습니다. logs\\diag-*.json 과 스크린샷을 확인해 주세요.",
    EXIT.UNCONFIRMED
  );
}

// ------------------------------------------------------------------ 미리보기 점검 (dry-run)

async function probeEditorDom(frame) {
  try {
    return await frame.evaluate(
      (sel) => {
        const vis = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 1 && r.height > 1 && cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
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
          .map((b) => (b.getAttribute("aria-label") || b.getAttribute("data-name") || b.getAttribute("data-click-area") || b.innerText || "").replace(/\s+/g, " ").trim())
          .filter(Boolean);
        const main = document.querySelector(".se-main-container");
        return {
          titleSel: firstVis(sel.title),
          bodySel: firstVis(sel.body),
          photoSel: firstVis(sel.imageButton),
          publishSel: firstVis(sel.publishOpen),
          components: document.querySelectorAll(".se-component").length,
          images: document.querySelectorAll("img.se-image-resource").length,
          quotes: document.querySelectorAll(".se-component.se-quotation, .se-section-quotation, .se-quotation-container").length,
          toolbarButtons: Array.from(new Set(buttons)).slice(0, 60),
          mainTextSample: main ? (main.innerText || "").replace(/\s+/g, " ").slice(0, 160) : "",
        };
      },
      { title: S.title, body: S.bodyModule, imageButton: S.imageButton, publishOpen: S.publishOpen }
    );
  } catch (e) {
    return { error: shortErr(e) };
  }
}

async function probePublishPanel(page, frame) {
  await openPublishPanel(page, frame);
  const panel = await frame.evaluate(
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
      let layer = null;
      const layers = document.querySelectorAll("div[class*='layer_publish']");
      for (const l of layers) if (vis(l)) layer = l;
      return {
        layerVisible: !!layer,
        categorySel: firstVis(sel.categoryOpen),
        tagSel: firstVis(sel.tagInput),
        confirmSel: firstVis(sel.publishConfirm),
        visibilityPublic: !!document.querySelector("#open_public"),
        layerSample: layer ? (layer.innerText || "").replace(/\s+/g, " ").slice(0, 220) : "",
      };
    },
    { categoryOpen: S.categoryOpen, tagInput: S.tagInput, publishConfirm: S.publishConfirm }
  );
  await closePublishPanel(page, frame);
  return panel;
}

async function rehearseTitleBody(page, frame, post) {
  await fillTitle(page, frame, post.title);
  const b = await lastBodyInfo(frame);
  if (!b) throw new StageError("body", "본문 입력 영역을 찾지 못했습니다.", EXIT.ERROR);
  await clickLoc(b.loc);
  await sleep(300);
  const blocks = post.blocks.filter((x) => x.type !== "image");
  const before = await docState(frame);
  let how;
  if (HUMAN_ON) {
    await humanSleep(HUMAN_CFG.dwell[0], HUMAN_CFG.dwell[1]);
    const n = await pasteBlocksHuman(page, frame, blocks, "rehearse-all");
    event("HUMAN", "rehearse body blocks=" + blocks.length + " chunks=" + n);
    how = "chunks-" + n;
  } else {
    how = await pasteRich(page, frame, blocks, "rehearse-all");
  }
  const after = await docState(frame);
  event(
    "REHEARSE",
    "title + body paste OK via " + how + " (components " + (before ? before.count : "?") + "→" + (after ? after.count : "?") + ", quotes=" + (after ? after.quotes : "?") + ")"
  );
}

async function doDryRun(ctx, page, frame, post, sel, args) {
  logHumanMode();
  const probe = await probeEditorDom(frame);
  // SmartEditor ONE 은 제목·본문이 비어 있는 화면에서 발행 버튼을 눌러도 발행 설정 패널(layer_publish)을 열지 않는다.
  // 그래서 --dry-run 단독 실행에서는 패널 점검을 건너뛰고(panel=skipped(empty-editor)),
  // --dry-run --rehearse (또는 실제 발행) 에서만 제목·본문 입력 뒤 패널을 점검한다.
  let panel = { skipped: "empty-editor" };
  let rehearse = "";
  if (args.rehearse) {
    try {
      await rehearseTitleBody(page, frame, post);
      rehearse = " | rehearse=TITLE+BODY OK";
      try {
        panel = await probePublishPanel(page, frame);
      } catch (e) {
        panel = { error: shortErr(e) };
      }
    } catch (e) {
      rehearse = " | rehearse=FAIL(" + shortErr(e) + ")";
      event("DRY-RUN", "REHEARSE FAIL: " + shortErr(e));
      await writeLastRun({ mode: "dry-run", outcome: "rehearse-failed", postId: post.entry.id, message: shortErr(e) });
      return e instanceof StageError ? e.exitCode : EXIT.ERROR;
    }
  }
  const stamp = fileStamp();
  const dumpDir = path.join(HOME_DIR, "logs", "dom-" + stamp);
  try {
    await fsp.mkdir(dumpDir, { recursive: true });
    const frameHtml = await frame.content().catch(() => "");
    const topHtml = await page.content().catch(() => "");
    await fsp.writeFile(path.join(dumpDir, "mainFrame.html"), frameHtml || "", "utf8");
    await fsp.writeFile(path.join(dumpDir, "top.html"), String(topHtml || "").slice(0, 3000000), "utf8");
    await fsp.writeFile(
      path.join(dumpDir, "probe.json"),
      JSON.stringify({ time: isoKst(Date.now()), url: page.url(), postId: post.entry.id, eligible: !!sel.eligible, probe: probe, panel: panel }, null, 2),
      "utf8"
    );
    await page.screenshot({ path: path.join(dumpDir, "screen.png"), timeout: T(8000) }).catch(() => {});
  } catch (e) {
    event("WARN", "DOM 덤프 저장 중 오류: " + shortErr(e));
  }
  let panelSummary;
  if (panel && panel.skipped) {
    panelSummary = " | panel=skipped(" + panel.skipped + ")";
  } else {
    panelSummary =
      " | panel: category=" +
      (panel && panel.categorySel ? "OK" : "-") +
      " tag=" +
      (panel && panel.tagSel ? "OK" : "-") +
      " finalBtn=" +
      (panel && panel.confirmSel ? "OK" : "-") +
      (panel && panel.error ? " err=" + panel.error : "");
  }
  const summary =
    "DRY-RUN OK post=" +
    post.entry.id +
    (sel.eligible ? " (eligible now)" : " (preview — 아직 발행 시각 전)") +
    " | title=" +
    (probe.titleSel ? "OK" : "MISSING") +
    " body=" +
    (probe.bodySel ? "OK" : "MISSING") +
    " photoBtn=" +
    (probe.photoSel ? "OK" : "MISSING") +
    " publishBtn=" +
    (probe.publishSel ? "OK" : "MISSING") +
    panelSummary +
    " | images=" +
    post.images.length +
    " | human=" +
    (HUMAN_ON ? "on" : "off") +
    " | sandbox=" +
    (CHROMIUM_SANDBOX ? "on" : "off") +
    rehearse +
    " | dump=" +
    dumpDir;
  event("DRY-RUN", summary);
  await writeLastRun({ mode: "dry-run", outcome: "ok", postId: post.entry.id, message: summary });
  return EXIT.OK;
}

// ------------------------------------------------------------------ 실제 발행

async function doLive(ctx, page, frame, post, queue, state) {
  logHumanMode();
  await fillTitle(page, frame, post.title);
  const docAfter = await fillBodyAndImages(page, frame, post);

  // 사람형: 본문을 다 쓴 뒤 발행 설정을 열기 전 잠깐 화면을 훑는 호흡
  if (HUMAN_ON) await humanSleep(1200, 2400);
  await openPublishPanel(page, frame);
  await setVisibilityPublic(frame);
  const catFallbacks = queue && queue.defaults && Array.isArray(queue.defaults.categoryFallbacks) ? queue.defaults.categoryFallbacks : null;
  const catResult = await selectCategory(page, frame, post.category, catFallbacks);
  event("CATEGORY", "result=" + catResult + " requested=" + (post.category || "(none)"));
  await setTags(page, frame, post.tags);

  if (await detectCaptcha(page)) {
    throw new StageError("captcha", "CAPTCHA_DETECTED: 보안문자가 감지되어 발행을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
  }
  if (await titleIsEmpty(frame)) {
    throw new StageError("verify", "제목이 비어 있어 발행을 중단했습니다.", EXIT.ERROR);
  }
  const pre = await docState(frame);
  if (!pre || pre.images < post.images.length) {
    throw new StageError("verify", "발행 전 검증 실패: 이미지 " + (pre ? pre.images : "?") + "/" + post.images.length, EXIT.ERROR);
  }
  event("VERIFY", "pre-publish doc=" + JSON.stringify(pre) + " (afterBody=" + JSON.stringify(docAfter) + ")");
  if (HUMAN_ON) event("HUMAN", humanStatsLine("done"));

  const pendingFile = path.join(HOME_DIR, "logs", "pending-publish.json");
  await writeJsonAtomic(pendingFile, { id: post.entry.id, title: post.title, startedAt: isoKst(Date.now()) });

  const res = await clickPublishAndWait(page, frame, post);

  const nowIso = isoKst(Date.now());
  const url = res.url && /^https?:/i.test(res.url) ? res.url : "https://blog.naver.com/" + BLOG_ID + "/" + (res.logNo || "");
  state.published = (state.published || []).filter((p) => p.id !== post.entry.id);
  state.published.push({
    id: post.entry.id,
    title: post.title,
    url: url,
    logNo: res.logNo || extractLogNo(url) || null,
    publishedAt: nowIso,
    via: res.via || "ui",
  });
  state.lastPublishedAt = nowIso;
  state.blogId = BLOG_ID;
  await saveState(state);
  await fsp.rm(pendingFile, { force: true }).catch(() => {});
  try {
    await page.screenshot({ path: path.join(HOME_DIR, "logs", "published-" + post.entry.id + "-" + fileStamp() + ".png"), timeout: T(8000) });
  } catch (e) {}
  event("PUBLISHED", "OK id=" + post.entry.id + " url=" + url + " via=" + (res.via || "ui"));
  await writeLastRun({ mode: "live", outcome: "published", postId: post.entry.id, url: url, message: "published " + post.entry.id + " → " + url });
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
    const url = found.url || (found.logNo ? "https://blog.naver.com/" + BLOG_ID + "/" + found.logNo : "");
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
    "MANUAL_CHECK: 이전 실행이 '" + id + "' 발행을 시도한 기록(logs\\pending-publish.json)이 있지만 RSS 에서 확인되지 않았습니다. 중복 발행을 막기 위해 자동 발행을 멈춥니다. 네이버 savejeong 블로그에 직접 로그인해 글이 올라갔는지 확인한 뒤 logs\\pending-publish.json 과 state.json 을 정리해 주세요.",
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
    if (ctx.frame) {
      out.editor = await ctx.frame.evaluate(() => {
        const txt = document.body ? document.body.innerText || "" : "";
        return {
          textSample: txt.slice(0, 800),
          components: document.querySelectorAll(".se-component").length,
          images: document.querySelectorAll("img.se-image-resource").length,
          quotes: document.querySelectorAll(".se-component.se-quotation, .se-section-quotation, .se-quotation-container").length,
          buttons: Array.from(document.querySelectorAll("button"))
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return r.width > 1 && r.height > 1;
            })
            .map((b) => (b.innerText || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .slice(0, 60),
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

// ------------------------------------------------------------------ 실행 흐름

// PROFILE_BUSY 처럼 브라우저를 열기 전에 끝나는 경우: Windows 바탕화면을 캡처해 logs\profile_busy-*.png 로 남긴다(실패해도 계속).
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
  const mode = args.login ? "login" : args.checkLogin ? "check-login" : args.dryRun ? "dry-run" : args.selftest ? "selftest" : args.plan ? "plan" : "live";
  ctx.mode = mode;
  ensureLogsDir();
  if (args.help) {
    console.log(USAGE);
    return EXIT.OK;
  }
  event("RUN", "start mode=" + mode + " home=" + HOME_DIR + (args.rehearse ? " rehearse=1" : "") + (args.publishNow ? " publishNow=1" : "") + (args.post ? " post=" + args.post : ""));
  if (mode === "selftest") return await selftest();
  if (mode === "login") return await doLogin(ctx);
  if (mode === "check-login") return await doCheckLogin(ctx);

  const queue = await loadQueue();
  validateAllQueueEntries(queue);
  const state = await loadState();
  let nowMs = Date.now();
  if (process.env.SAVEJEONG_FAKE_NOW) {
    const t = Date.parse(process.env.SAVEJEONG_FAKE_NOW);
    if (Number.isFinite(t)) nowMs = t;
  }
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
  const post = await loadPost(entry);
  event(
    "SELECTED",
    "post=" + entry.id + " publishAfter=" + entry.publishAfter + (sel.eligible ? " eligible=1" : " eligible=0 preview") + (args.publishNow ? " via=publish-now" : "") + " title=" + post.title
  );

  const { context, channel } = await launchBrowser();
  ctx.context = context;
  try {
    const page = context.pages()[0] || (await context.newPage());
    ctx.page = page;
    page.on("dialog", async (d) => {
      const msg = String(d.message() || "");
      event("DIALOG", d.type() + ": " + msg.replace(/\s+/g, " ").slice(0, 120));
      try {
        if (/이어서\s*작성|작성\s*중인\s*글|임시\s*저장/.test(msg)) await d.dismiss();
        else if (/발행|등록|게시/.test(msg)) await d.accept();
        else await d.dismiss();
      } catch (e) {}
    });
    event("BROWSER", "launched channel=" + channel + " profile=" + PROFILE_DIR + " sandbox=" + (CHROMIUM_SANDBOX ? "on" : "off"));
    // 로그인 상태 먼저 확인. 풀렸으면 에러로 튕기지 않고 headed 로그인 창을 열어 최대 180초 대기 후 계속 진행한다.
    const loginInfo = await ensureLoggedIn(context, page);
    event("LOGIN", "OK blogId=" + BLOG_ID + " via=" + loginInfo.via);

    await page.goto(URLS.write, { waitUntil: "domcontentloaded", timeout: T(60000) });
    let u0 = "";
    try {
      u0 = page.url();
    } catch (e) {}
    if (/nidlogin|nid\.naver\.com\/nidlogin/i.test(u0)) {
      await waitForInteractiveLogin(context, page, "글쓰기 화면이 로그인 페이지로 이동");
      await verifyAccountOrThrow(context, { logoutOnWrong: false });
      await page.goto(URLS.write, { waitUntil: "domcontentloaded", timeout: T(60000) });
      u0 = "";
      try {
        u0 = page.url();
      } catch (e) {}
      if (/nidlogin|nid\.naver\.com\/nidlogin/i.test(u0)) {
        throw new StageError("login", "LOGIN_REQUIRED: 글쓰기 화면이 로그인 페이지로 이동했습니다. --login 을 다시 실행해 주세요.", EXIT.LOGIN_REQUIRED);
      }
    }
    const cap0 = await detectCaptcha(page);
    if (cap0) throw new StageError("captcha", "CAPTCHA_DETECTED: " + cap0 + " — 자동 발행을 중단했습니다. PC에서 직접 확인해 주세요.", EXIT.CAPTCHA);
    const frame = await waitForEditor(page, ctx);
    ctx.frame = frame;

    if (mode === "dry-run") return await doDryRun(ctx, page, frame, post, sel, args);
    return await doLive(ctx, page, frame, post, queue, state);
  } catch (e) {
    // finally 에서 창을 닫기 전에 현재 화면을 캡처해 남긴다.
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
    if (err.stage === "unknown") event("ERROR_STACK", String(e && e.stack ? e.stack : e).slice(0, 1200));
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
