#!/usr/bin/env node
// tools/selftest_mock.mjs — tistory-auto-pack 테스트 스위트
//   A. HTML 변환 테스트 (마크다운 표 → <table>, FAQ, 기준과 출처, 금지어)
//   B. 큐/간격 가드/멱등성 테스트 (--selftest / --plan, 브라우저 없음)
//   C. 로컬 모의 티스토리 사이트 + 실제 headless Chromium E2E
//      (모의 로그인 → 세션 쿠키 저장/복원 → dry-run → 리허설 → 발행 → RSS 확인 → 재실행 SKIP → 폴백 경로)
//
// 사용: node tools/selftest_mock.mjs
//   필요: playwright-core (저장소 설치 node_modules 또는 NODE_PATH) + Chromium. 실제 티스토리에는 접속하지 않는다.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mdToHtml, analyzeHtml, validatePostDoc, htmlToPlain, MIN_CHARS_NO_SPACE } from "./md2tistory.mjs";
import { startMockSite } from "./mock_site.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(PACK_ROOT, "publish_tistory.mjs");

const results = [];
let failures = 0;
let passCount = 0;
function assert(cond, msg) {
  if (cond) {
    passCount += 1;
    results.push("  PASS " + msg);
  } else {
    failures += 1;
    results.push("  FAIL " + msg);
  }
}
function section(name) {
  results.push("\n== " + name + " ==");
}

const DRAFTS = {
  a1: "/workspace/downloads/daily-blog-20261224/a1-tistory-npay-cake.md",
  b1: "/workspace/downloads/daily-blog-20261224/b1-tistory-stock-deemed-dividend.md",
};
const POST_A1 = path.join(PACK_ROOT, "posts", "a1-20261224-npay-cake", "post.json");
const POST_B1 = path.join(PACK_ROOT, "posts", "b1-20261224-stock-deemed-dividend", "post.json");

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
}

// ------------------------------------------------------------------ A. HTML 변환
function testHtml() {
  section("A. HTML 변환 테스트");
  const sample = [
    "# 테스트 제목 — 표·목록 변환",
    "",
    "첫 문단입니다. **굵게** 와 `코드` 도 들어갑니다.",
    "",
    "## 비교표",
    "",
    "| 항목 | A | B |",
    "| --- | --- | --- |",
    "| 금액 | 1만 원 | 2만 원 |",
    "| 기간 | 1일 | 2일 |",
    "",
    "1. 첫째 항목",
    "2. 둘째 항목",
    "",
    "- 기준일: 2026-12-24",
    "- 출처: 공식 안내",
  ].join("\n");
  const r = mdToHtml(sample);
  assert(r.title === "테스트 제목 — 표·목록 변환", "sample 제목 추출");
  assert(r.html.includes("<table>") && r.html.includes("<thead>") && r.html.includes("<td><strong>항목</strong></td>"), "sample 표 → <table><thead><td><strong> 변환");
  assert(!/\|\s*---/.test(r.html) && !/<th[\s>]/.test(r.html) && !/<caption/.test(r.html), "sample 표: 파이프/ th / caption 없음");
  assert(r.html.includes("<ol>") && r.html.includes("<li>첫째 항목</li>"), "sample 번호 목록 → <ol><li>");
  assert(r.html.includes("<ul>") && r.html.includes("<li>기준일: 2026-12-24</li>"), "sample 글머리 목록 → <ul><li>");
  assert(r.html.includes("<strong>굵게</strong>") && r.html.includes("<code>코드</code>"), "sample 인라인 **굵게** / `코드`");
  const st = analyzeHtml(r.html);
  assert(st.tables === 1 && st.tableRows === 3, "sample 표 1개·행 3개");

  for (const key of ["a1", "b1"]) {
    const committed = readJson(key === "a1" ? POST_A1 : POST_B1);
    const s = analyzeHtml(committed.html);
    assert(s.tables === 1, key + ": 표 1개 <table>");
    assert(s.faq === 3, key + ": FAQ 3개 (Q1~Q3)");
    assert(s.hasSource === true, key + ": '이 글의 기준과 출처' 유지");
    assert(s.charsNoSpace >= MIN_CHARS_NO_SPACE, key + ": 공백 제외 " + s.charsNoSpace + "자 ≥ " + MIN_CHARS_NO_SPACE);
    assert(s.forbidden.length === 0, key + ": 금지어(무조건/100%) 없음");
    assert(!s.rawMdTable && !s.rawMdHeading && !s.rawMdBold, key + ": 마크다운 기호 잔존 없음");
    assert(s.thCount === 0 && s.captionCount === 0, key + ": th/caption 없음");
    assert(committed.expected && committed.expected.charsNoSpace === s.charsNoSpace, key + ": expected.charsNoSpace 일치");
    const plain = htmlToPlain(committed.html);
    assert(plain.includes("이 글의 기준과 출처") && plain.includes("기준일: 2026년 12월 24일"), key + ": 기준일·출처 2줄 유지");
    assert(committed.tags.length === 10, key + ": 태그 10개 (티스토리 한도)");
    if (fs.existsSync(DRAFTS[key])) {
      // 원고(.md)가 있는 작업 환경에서는 변환 결과와 post.json 이 같은지까지 확인 (재현성)
      const md = fs.readFileSync(DRAFTS[key], "utf8");
      const conv = mdToHtml(md);
      assert(committed.html === conv.html, key + ": posts/*/post.json html == 현재 원고 변환 결과 (동기화)");
      assert(committed.title === conv.title, key + ": post.json title == 원고 제목");
      assert(analyzeHtml(conv.html).charsNoSpace === s.charsNoSpace, key + ": 변환 글자 수 일치");
    }
  }
  // B1 순서 목록 확인 (본문에 1./2./3. 이 있음)
  const b1 = readJson(POST_B1);
  assert(b1.html.includes("<ol>") && (b1.html.match(/<li>/g) || []).length >= 5, "B1: 번호 목록 <ol><li> 변환");

  // validatePostDoc: 나쁜 문서 검출
  const bad = {
    id: "bad",
    title: "나쁜 문서",
    tags: ["#tag", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j"],
    html: "<h2>제목</h2><p>무조건 100% 됩니다</p>\n| 항목 | 값 |\n| --- | --- |\n| 가 | 나 |\n<table><tr><th>x</th></tr></table><caption>c</caption>",
  };
  const probs = validatePostDoc(bad, { minChars: 10 });
  assert(probs.some((p) => p.includes("금지어")), "validatePostDoc: 금지어 검출");
  assert(probs.some((p) => p.includes("마크다운 표")), "validatePostDoc: 원문 마크다운 표 검출");
  assert(probs.some((p) => p.includes("<th>")), "validatePostDoc: <th> 검출");
  assert(probs.some((p) => p.includes("caption")), "validatePostDoc: <caption> 검출");
  assert(probs.some((p) => p.includes("태그가 10개를 넘음")), "validatePostDoc: 태그 10개 초과 검출");
  const okA = validatePostDoc(readJson(POST_A1), {});
  const okB = validatePostDoc(readJson(POST_B1), {});
  assert(okA.length === 0 && okB.length === 0, "validatePostDoc: A1·B1 통과");
}

// ------------------------------------------------------------------ 공통: 임시 HOME
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tistory-pack-test-"));
let homeSeq = 0;
function freshHome(name, opts = {}) {
  const dir = path.join(tmpRoot, (++homeSeq) + "-" + name);
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true });
  fs.copyFileSync(path.join(PACK_ROOT, "queue.json"), path.join(dir, "queue.json"));
  fs.cpSync(path.join(PACK_ROOT, "posts"), path.join(dir, "posts"), { recursive: true });
  if (opts.base) {
    // 이미 로그인된 프로필 + 세션 쿠키 복사
    fs.cpSync(path.join(opts.base, "profile"), path.join(dir, "profile"), { recursive: true });
    if (fs.existsSync(path.join(opts.base, "session-cookies.json"))) {
      fs.copyFileSync(path.join(opts.base, "session-cookies.json"), path.join(dir, "session-cookies.json"));
    }
  }
  return dir;
}
function setState(home, state) {
  fs.writeFileSync(path.join(home, "state.json"), JSON.stringify(state, null, 2) + "\n", "utf8");
}
function getState(home) {
  return readJson(path.join(home, "state.json"));
}

function baseEnv(home, site, extra = {}) {
  const env = Object.assign({}, process.env, {
    TISTORY_HOME: home,
    TISTORY_PROFILE: path.join(home, "profile"),
    TISTORY_WRITE_URL: site ? site.url + "/manage/newpost" : "http://127.0.0.1:1/manage/newpost",
    TISTORY_WRITE_FALLBACK_URL: site ? site.url + "/manage/newpost" : "http://127.0.0.1:1/manage/newpost",
    TISTORY_PROBE_URL: site ? site.url + "/manage/" : "http://127.0.0.1:1/manage/",
    TISTORY_LOGIN_URL: site ? site.url + "/auth/login?redirectUrl=" + encodeURIComponent("/manage/newpost") : "http://127.0.0.1:1/auth/login",
    TISTORY_RSS_URL: site ? site.url + "/rss" : "http://127.0.0.1:1/rss",
    TISTORY_BLOG_HOST: site ? site.host : "dodoapple0331.tistory.com",
    TISTORY_SESSION_DOMAINS: "127\\.0\\.0\\.1|localhost",
    TISTORY_HEADLESS: "1",
    TISTORY_CHANNEL: "",
    TISTORY_TIMEOUT_SCALE: "0.3",
    TISTORY_AUTO_LOGIN_WAIT_SEC: "20",
    TISTORY_LOGIN_TIMEOUT_SEC: "60",
    TISTORY_TEST_NO_SANDBOX: "1",
  });
  return Object.assign(env, extra);
}

function runScript(args, env, timeoutMs = 120000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch (e) {}
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out, err, all: out + "\n" + err });
    });
  });
}

function parsePlan(out) {
  try {
    return JSON.parse(out.trim());
  } catch (e) {
    const m = out.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch (e2) {}
    }
    return null;
  }
}

// ------------------------------------------------------------------ B. 큐/간격/멱등성
async function testQueueLogic() {
  section("B. 큐·간격 가드·멱등성 테스트");
  const home = freshHome("logic");
  const env = baseEnv(home, null);

  let r = await runScript(["--selftest"], env);
  assert(r.code === 0 && r.out.includes("SELFTEST OK"), "B1 --selftest exit 0 + SELFTEST OK");
  assert(/gap=4\.5h\/hard=4h/.test(r.out) && /dailyLimit=2/.test(r.out), "B1 selftest: gap 4.5h / hard 4h / dailyLimit 2");
  assert(/posts=2/.test(r.out) && /tables=2/.test(r.out), "B1 selftest: posts=2 tables=2");

  const planAt = async (now, extraArgs = []) => {
    const rr = await runScript(["--plan", ...extraArgs], Object.assign({}, env, { TISTORY_FAKE_NOW: now }));
    return { rr, p: parsePlan(rr.out) };
  };

  let x = await planAt("2026-12-24T09:00:00+09:00");
  assert(x.rr.code === 0 && x.p && x.p.action === "skip" && x.p.reason === "WAIT_PUBLISH_AFTER" && x.p.postId === "a1-20261224-npay-cake", "B2 09:00 → WAIT_PUBLISH_AFTER (slot1 09:30)");

  x = await planAt("2026-12-24T09:30:00+09:00");
  assert(x.p && x.p.action === "publish" && x.p.postId === "a1-20261224-npay-cake" && x.p.eligible === true, "B3 09:30 → slot1 발행 가능");
  assert(x.p && x.p.minGapHours === 4.5 && x.p.hardGapHours === 4 && x.p.dailyLimit === 2, "B3 plan: minGap 4.5 / hard 4 / daily 2");

  // 간격 가드: slot1 09:30 발행 후
  setState(home, { blogHost: "dodoapple0331.tistory.com", lastPublishedAt: "2026-12-24T09:30:00+09:00", published: [{ id: "a1-20261224-npay-cake", title: "x", url: "https://dodoapple0331.tistory.com/101", publishedAt: "2026-12-24T09:30:00+09:00" }] });
  x = await planAt("2026-12-24T13:30:00+09:00");
  assert(x.p && x.p.action === "skip" && x.p.reason === "WAIT_PUBLISH_AFTER" && x.p.postId === "b1-20261224-stock-deemed-dividend", "B4 09:30 발행 후 13:30 → 아직 slot2 시각(14:30) 전이라 WAIT_PUBLISH_AFTER");
  x = await planAt("2026-12-24T14:29:00+09:00");
  assert(x.p && x.p.action === "skip" && x.p.reason === "WAIT_PUBLISH_AFTER" && x.p.postId === "b1-20261224-stock-deemed-dividend", "B5 14:29 → WAIT_PUBLISH_AFTER (slot2 14:30)");
  x = await planAt("2026-12-24T14:30:00+09:00");
  assert(x.p && x.p.action === "publish" && x.p.postId === "b1-20261224-stock-deemed-dividend", "B5b 14:30 (5h 경과) → slot2 발행 가능");

  // 간격 가드 전용: slot2 publishAfter 가 지금 지났는데 slot1 발행(09:30) 후 4.5h 미달인 경우 → WAIT_MIN_GAP
  const homeGap = freshHome("logic-gap");
  const qg = readJson(path.join(homeGap, "queue.json"));
  qg.posts[1].publishAfter = "2026-12-24T12:30:00+09:00"; // 12:30 에는 간격(4.5h) 미달, 14:00 부터 가능
  fs.writeFileSync(path.join(homeGap, "queue.json"), JSON.stringify(qg, null, 2), "utf8");
  setState(homeGap, { blogHost: "dodoapple0331.tistory.com", lastPublishedAt: "2026-12-24T09:30:00+09:00", published: [{ id: "a1-20261224-npay-cake", title: "x", url: "https://dodoapple0331.tistory.com/101", publishedAt: "2026-12-24T09:30:00+09:00" }] });
  const envGap = baseEnv(homeGap, null);
  let rg = await runScript(["--plan"], Object.assign({}, envGap, { TISTORY_FAKE_NOW: "2026-12-24T13:30:00+09:00" }));
  let pg = parsePlan(rg.out);
  assert(pg && pg.action === "skip" && pg.reason === "WAIT_MIN_GAP" && pg.postId === "b1-20261224-stock-deemed-dividend", "B5c slot1 09:30 후 13:30(4h) → publishAfter 지났어도 WAIT_MIN_GAP (4.5h 미달)");
  assert(pg && pg.nextEligibleAt && pg.nextEligibleAt.indexOf("2026-12-24T14:00:00") === 0, "B5d nextEligibleAt = 14:00 (09:30 + 4.5h)");
  rg = await runScript(["--plan"], Object.assign({}, envGap, { TISTORY_FAKE_NOW: "2026-12-24T14:00:00+09:00" }));
  pg = parsePlan(rg.out);
  assert(pg && pg.action === "publish" && pg.postId === "b1-20261224-stock-deemed-dividend", "B5e 14:00(정확히 4.5h) → 발행 가능");

  // 멱등성: 둘 다 발행 후
  setState(home, {
    blogHost: "dodoapple0331.tistory.com",
    lastPublishedAt: "2026-12-24T14:30:00+09:00",
    published: [
      { id: "a1-20261224-npay-cake", title: "a1", url: "https://dodoapple0331.tistory.com/101", publishedAt: "2026-12-24T09:30:00+09:00" },
      { id: "b1-20261224-stock-deemed-dividend", title: "b1", url: "https://dodoapple0331.tistory.com/102", publishedAt: "2026-12-24T14:30:00+09:00" },
    ],
  });
  x = await planAt("2026-12-24T15:00:00+09:00");
  assert(x.p && x.p.action === "skip" && x.p.reason === "ALL_PUBLISHED", "B8 둘 다 발행 후 → ALL_PUBLISHED (재발행 없음)");
  x = await planAt("2026-12-24T15:00:00+09:00", ["--publish-now"]);
  assert(x.p && x.p.action === "skip" && x.p.reason === "ALL_PUBLISHED", "B8b --publish-now 도 ALL_PUBLISHED (멱등성 유지)");

  // --publish-now: 예약 시각 무시
  setState(home, { blogHost: "dodoapple0331.tistory.com", lastPublishedAt: null, published: [] });
  x = await planAt("2026-12-24T08:00:00+09:00", ["--publish-now"]);
  assert(x.p && x.p.action === "publish" && x.p.postId === "a1-20261224-npay-cake", "B9 08:00 --publish-now → publishAfter 무시하고 slot1");

  // --publish-now: 오늘 이미 2편(다른 글) 발행 → DAILY_LIMIT
  setState(home, {
    blogHost: "dodoapple0331.tistory.com",
    lastPublishedAt: "2026-12-24T07:00:00+09:00",
    published: [
      { id: "other-1", title: "o1", url: "https://dodoapple0331.tistory.com/90", publishedAt: "2026-12-24T01:00:00+09:00" },
      { id: "other-2", title: "o2", url: "https://dodoapple0331.tistory.com/91", publishedAt: "2026-12-24T02:00:00+09:00" },
    ],
  });
  x = await planAt("2026-12-24T08:30:00+09:00", ["--publish-now"]);
  assert(x.p && x.p.action === "skip" && x.p.reason === "DAILY_LIMIT", "B10 오늘 2편 발행됨 → --publish-now 도 DAILY_LIMIT");

  // --publish-now: slot1 만 이미 발행 → slot2 선택 (slot1 재발행 없음)
  setState(home, {
    blogHost: "dodoapple0331.tistory.com",
    lastPublishedAt: "2026-12-24T09:30:00+09:00",
    published: [{ id: "a1-20261224-npay-cake", title: "a1", url: "https://dodoapple0331.tistory.com/101", publishedAt: "2026-12-24T09:30:00+09:00" }],
  });
  x = await planAt("2026-12-24T11:00:00+09:00", ["--publish-now"]);
  assert(x.p && x.p.action === "publish" && x.p.postId === "b1-20261224-stock-deemed-dividend", "B11 slot1 발행 후 --publish-now → slot2 (slot1 건너뜀)");

  // 하한(하드 갭) 클램프: queue minGapHours 를 2 로 낮춰도 4h 하한 유지
  const home2 = freshHome("logic-floor");
  const q = readJson(path.join(home2, "queue.json"));
  q.defaults.minGapHours = 2;
  q.posts[0].minGapHours = 1.5;
  fs.writeFileSync(path.join(home2, "queue.json"), JSON.stringify(q, null, 2), "utf8");
  const env2 = baseEnv(home2, null);
  const r2 = await runScript(["--plan"], Object.assign({}, env2, { TISTORY_FAKE_NOW: "2026-12-24T09:30:00+09:00" }));
  const p2 = parsePlan(r2.out);
  assert(p2 && p2.minGapHours === 4 && p2.hardGapHours === 4, "B12 minGapHours 를 1.5~2 로 낮춰도 하한 4h 로 클램프");
  const r3 = await runScript(["--selftest"], env2);
  assert(r3.code === 0 && /gap=4h\/hard=4h/.test(r3.out), "B12b 클램프 후 selftest gap=4h/hard=4h");

  // 깨진 큐(금지어) → selftest 실패
  const home3 = freshHome("logic-bad");
  const pj = readJson(path.join(home3, "posts", "a1-20261224-npay-cake", "post.json"));
  pj.html = pj.html.replace("</h2>", "</h2><p>무조건 100%</p>");
  fs.writeFileSync(path.join(home3, "posts", "a1-20261224-npay-cake", "post.json"), JSON.stringify(pj, null, 2), "utf8");
  const r4 = await runScript(["--selftest"], baseEnv(home3, null));
  assert(r4.code === 1 && r4.out.includes("SELFTEST FAIL") && r4.out.includes("금지어"), "B13 금지어가 든 post.json → SELFTEST FAIL");

  // 원문 마크다운 표가 그대로 든 post.json → selftest 실패
  const home4 = freshHome("logic-rawmd");
  const pj2 = readJson(path.join(home4, "posts", "b1-20261224-stock-deemed-dividend", "post.json"));
  pj2.html = pj2.html.replace("</table>", "</table>\n| a | b |\n| --- | --- |\n| c | d |");
  fs.writeFileSync(path.join(home4, "posts", "b1-20261224-stock-deemed-dividend", "post.json"), JSON.stringify(pj2, null, 2), "utf8");
  const r5 = await runScript(["--selftest"], baseEnv(home4, null));
  assert(r5.code === 1 && r5.out.includes("마크다운 표"), "B14 원문 마크다운 표 잔존 post.json → SELFTEST FAIL");
}

// ------------------------------------------------------------------ C. 모의 사이트 E2E
async function testMockE2E() {
  section("C. 모의 티스토리 사이트 + headless Chromium E2E");
  const site = await startMockSite({ breakHtmlMode: false, breakClipboard: false, draftPrompt: false });
  try {
    // C1) 첫 실행: 세션 없음 → --check-login 이 로그인 페이지에서 '카카오계정으로 로그인' 을 눌러 로그인 → 세션 쿠키 저장
    const loginHome = freshHome("login");
    let r = await runScript(["--check-login"], baseEnv(loginHome, site));
    assert(r.code === 0 && r.out.includes("CHECK-LOGIN OK"), "C1 --check-login (세션 없음 → 모의 카카오 로그인 → 확인) exit 0");
    assert(fs.existsSync(path.join(loginHome, "session-cookies.json")), "C1 세션 쿠키 파일(session-cookies.json) 저장됨");
    let ck = {};
    try {
      const j = readJson(path.join(loginHome, "session-cookies.json"));
      ck = j.cookies || j;
    } catch (e) {}
    assert(Array.isArray(ck) && ck.some((c) => c.name === "TSSESSION"), "C1 저장된 쿠키에 TSSESSION 포함");

    // C2) 저장된 세션 쿠키로 dry-run (새 프로필이지만 쿠키 파일 복원 → 로그인 없이 진입해야 함)
    const home = freshHome("e2e", { base: loginHome });
    // 프로필 복사 후에는 쿠키가 프로필에도 남을 수 있으므로, 쿠키 파일 복원만으로 되는지도 나중에 따로 본다.
    r = await runScript(["--dry-run"], baseEnv(home, site));
    assert(r.code === 0 && r.all.includes("DRY-RUN OK"), "C2 --dry-run exit 0 + DRY-RUN OK");
    assert(site.published().length === 0, "C2 dry-run 은 발행하지 않음 (published=0)");
    let dumpDirs = fs.readdirSync(path.join(home, "logs")).filter((d) => d.startsWith("dom-"));
    assert(dumpDirs.length === 1, "C2 logs/dom-*/ 덤프 폴더 생성");
    let probe = null;
    try {
      probe = readJson(path.join(home, "logs", dumpDirs[0], "probe.json"));
    } catch (e) {}
    assert(probe && probe.probe && probe.probe.titleSel === "#post-title-inp", "C2 probe: titleSel=#post-title-inp");
    assert(probe && probe.probe.modeBtnSel === "#editor-mode-layer-btn-open" && probe.probe.modeBasicPresent === true && probe.probe.modeHtmlPresent === true, "C2 probe: 모드 버튼 + 기본모드/HTML 항목 (숨김 상태 포함 감지)");
    assert(probe && probe.probe.tinyIframePresent === true && probe.probe.htmlCodeMirrorPresent === true, "C2 probe: TinyMCE iframe + HTML CodeMirror 존재 감지");
    assert(probe && Array.isArray(probe.probe.codemirrors) && probe.probe.codemirrors.some((c) => String(c.className || "").includes("cm-s-tistory-html")), "C2 probe: CodeMirror cm-s-tistory-html 클래스 확인");
    assert(probe && probe.probe.categoryBtnSel === "#category-btn" && probe.probe.tagInputSel === "#tagText" && probe.probe.publishLayerBtnSel === "#publish-layer-btn", "C2 probe: 카테고리/태그/완료 버튼 감지");
    assert(probe && probe.probe.publishBtnPresent === true && probe.probe.openPublicPresent === true, "C2 probe: 발행 버튼/공개 옵션(#open20) 존재 감지");
    assert(fs.existsSync(path.join(home, "logs", dumpDirs[0], "screen.png")), "C2 dry-run 스크린샷 저장");
    assert(r.all.includes("published=NO"), "C2 dry-run 요약에 published=NO");

    // C3) --dry-run --rehearse (제목+본문 입력 리허설, 발행 안 함)
    r = await runScript(["--dry-run", "--rehearse"], baseEnv(home, site));
    assert(r.code === 0 && r.all.includes("rehearse=TITLE+BODY OK"), "C3 --dry-run --rehearse exit 0 + TITLE+BODY OK");
    assert(site.published().length === 0, "C3 리허설은 발행하지 않음 (published=0)");
    dumpDirs = fs.readdirSync(path.join(home, "logs")).filter((d) => d.startsWith("dom-")).sort();
    const lastDump = dumpDirs[dumpDirs.length - 1];
    let probe2 = null;
    try {
      probe2 = readJson(path.join(home, "logs", lastDump, "probe.json"));
    } catch (e) {}
    const rb = probe2 && probe2.rehearseBody;
    assert(rb && rb.charsNoSpace >= 2200 && rb.tables === 1, "C3 리허설 본문 검증: charsNoSpace=" + (rb ? rb.charsNoSpace : "?") + " tables=" + (rb ? rb.tables : "?"));
    assert(!fs.existsSync(path.join(home, "logs", "pending-publish.json")), "C3 리허설 후 pending-publish.json 없음");

    // C4) 실제 발행 (09:30, slot1)
    r = await runScript([], baseEnv(home, site, { TISTORY_FAKE_NOW: "2026-12-24T09:30:00+09:00" }));
    assert(r.code === 0, "C4 live 09:30 exit 0" + (r.code !== 0 ? " :: " + r.all.slice(-400) : ""));
    assert(site.published().length === 1, "C4 slot1 발행 1건 기록");
    const p1 = site.published()[0] || {};
    const a1 = readJson(POST_A1);
    assert(p1.title === a1.title, "C4 발행 제목 == A1 원고 제목");
    assert(p1.visibility === "public", "C4 공개 범위 = public (#open20 직접 선택)");
    assert(p1.category === "짠테크·가계부", "C4 카테고리 = 짠테크·가계부 (실제 선택: " + p1.category + ")");
    assert(Array.isArray(p1.tags) && p1.tags.length === 10 && p1.tags[0] === "뚜레쥬르네이버페이", "C4 태그 10개 입력 (첫 태그=" + (p1.tags || [])[0] + ")");
    assert(p1.html && p1.html.includes("<table") && p1.html.includes("<thead") && p1.html.includes("<h2") && p1.html.includes("Q1."), "C4 발행 본문 HTML: 표·소제목·FAQ 유지");
    assert(p1.html && !/\|\s*---/.test(p1.html) && !p1.html.includes("<caption"), "C4 발행 본문에 마크다운 파이프/caption 없음");
    assert((p1.html.match(/<table\b/g) || []).length === 1, "C4 발행 본문 표 1개");
    assert(p1.html.includes("&lt;") || p1.html.includes("&quot;") || p1.html.includes('"'), "C4 본문 이스케이프 정상");
    assert(p1.html.includes("이 글의 기준과 출처"), "C4 '이 글의 기준과 출처' 섹션 포함");
    const st1 = getState(home);
    assert(st1.published.length === 1 && st1.published[0].id === "a1-20261224-npay-cake", "C4 state.json 에 a1 기록");
    assert(st1.published[0].url === site.url + "/100" && st1.published[0].logNo === "100", "C4 state URL = RSS 확인 주소 (" + st1.published[0].url + ")");
    assert(!fs.existsSync(path.join(home, "logs", "pending-publish.json")), "C4 성공 후 pending-publish.json 정리");
    const lr1 = readJson(path.join(home, "logs", "last-run.json"));
    assert(lr1.outcome === "published" && lr1.postId === "a1-20261224-npay-cake", "C4 last-run.json outcome=published");
    assert(r.err.includes("[BODY]") && r.err.includes("OK via"), "C4 본문 입력 경로 로그 기록");
    assert(/OK via (html-mode|tinymce-paste|tinymce-direct)/.test(r.err), "C4 본문 입력 성공 경로 기록됨");

    // C5) 같은 날 09:31 재실행 → slot2 는 아직 publishAfter 전 → SKIP
    r = await runScript([], baseEnv(home, site, { TISTORY_FAKE_NOW: "2026-12-24T09:31:00+09:00" }));
    assert(r.code === 0 && r.out.includes("SKIP: WAIT_PUBLISH_AFTER"), "C5 09:31 재실행 → WAIT_PUBLISH_AFTER SKIP");
    assert(site.published().length === 1, "C5 재실행으로 중복 발행 없음");

    // C6) 13:30 → 아직 slot2(14:30) 전 → SKIP
    r = await runScript([], baseEnv(home, site, { TISTORY_FAKE_NOW: "2026-12-24T13:30:00+09:00" }));
    assert(r.code === 0 && r.out.includes("SKIP: WAIT_PUBLISH_AFTER"), "C6 13:30 → WAIT_PUBLISH_AFTER SKIP (slot2 14:30 전)");
    assert(site.published().length === 1, "C6 발행 없음");

    // C6b) 간격 가드 실사용 시나리오: slot1 이 늦게(10:30) 발행됐으면 14:30 에는 4h < 4.5h → SKIP WAIT_MIN_GAP
    const homeLate = freshHome("late", { base: loginHome });
    setState(homeLate, {
      blogHost: site.host,
      lastPublishedAt: "2026-12-24T10:30:00+09:00",
      published: [{ id: "a1-20261224-npay-cake", title: readJson(POST_A1).title, url: site.url + "/100", publishedAt: "2026-12-24T10:30:00+09:00" }],
    });
    r = await runScript([], baseEnv(homeLate, site, { TISTORY_FAKE_NOW: "2026-12-24T14:30:00+09:00" }));
    assert(r.code === 0 && r.out.includes("SKIP: WAIT_MIN_GAP"), "C6b slot1 늦은 발행(10:30) 후 14:30(4h) → WAIT_MIN_GAP SKIP");
    assert(site.published().length === 1, "C6b 간격 미달 시 발행 없음");

    // C7) 14:30 → slot2 발행
    r = await runScript([], baseEnv(home, site, { TISTORY_FAKE_NOW: "2026-12-24T14:30:00+09:00" }));
    assert(r.code === 0, "C7 live 14:30 exit 0" + (r.code !== 0 ? " :: " + r.all.slice(-400) : ""));
    assert(site.published().length === 2, "C7 slot2 발행 (총 2건)");
    const p2 = site.published()[1] || {};
    const b1 = readJson(POST_B1);
    assert(p2.title === b1.title, "C7 두 번째 글 제목 == B1");
    assert(p2.category === "세금·연말정산", "C7 카테고리 = 세금·연말정산 (실제: " + p2.category + ")");
    assert(p2.tags.length === 10 && p2.tags.includes("주식매수청구권"), "C7 B1 태그 10개");
    assert((p2.html.match(/<table\b/g) || []).length === 1 && p2.html.includes("<ol>") && p2.html.includes("Q3."), "C7 B1 본문: 표 1개·번호목록·FAQ");
    assert(p2.visibility === "public", "C7 B1 공개 발행");
    const st2 = getState(home);
    assert(st2.published.length === 2 && st2.published[1].id === "b1-20261224-stock-deemed-dividend" && st2.published[1].url === site.url + "/101", "C7 state.json 에 B1 기록 (url=" + st2.published[1].url + ")");

    // C8) 15:00 → ALL_PUBLISHED
    r = await runScript([], baseEnv(home, site, { TISTORY_FAKE_NOW: "2026-12-24T15:00:00+09:00" }));
    assert(r.code === 0 && r.out.includes("ALL_PUBLISHED"), "C8 15:00 재실행 → ALL_PUBLISHED SKIP");
    r = await runScript(["--publish-now"], baseEnv(home, site, { TISTORY_FAKE_NOW: "2026-12-24T15:00:00+09:00" }));
    assert(r.code === 0 && r.out.includes("ALL_PUBLISHED") && site.published().length === 2, "C8b --publish-now 도 ALL_PUBLISHED (중복 발행 0)");

    // C9) 폴백 경로: HTML 모드 전환이 실패해도 기본모드(TinyMCE)로 발행된다
    site.reset();
    site.setOption("breakHtmlMode", true);
    site.setOption("breakClipboard", false);
    const homeFb = freshHome("fallback", { base: loginHome });
    r = await runScript([], baseEnv(homeFb, site, { TISTORY_FAKE_NOW: "2026-12-24T09:30:00+09:00" }));
    assert(r.code === 0, "C9 HTML 모드 실패 → 기본모드 폴백 발행 exit 0" + (r.code !== 0 ? " :: " + r.all.slice(-400) : ""));
    assert(site.published().length === 1 && site.published()[0].html.includes("<table"), "C9 폴백 발행 본문 표 유지");
    const fbLog = r.err;
    assert(/OK via tinymce-paste/.test(fbLog), "C9 폴백 경로: HTML 모드 실패 → 기본모드 TinyMCE 클립보드 붙여넣기 사용");

    // C10) 폴백 2단: HTML 모드 실패 + 클립보드 불가 → TinyMCE 직접 주입으로 발행
    site.reset();
    site.setOption("breakHtmlMode", true);
    site.setOption("breakClipboard", true);
    const homeFb2 = freshHome("fallback2", { base: loginHome });
    r = await runScript([], baseEnv(homeFb2, site, { TISTORY_FAKE_NOW: "2026-12-24T09:30:00+09:00" }));
    assert(r.code === 0, "C10 HTML 모드+클립보드 모두 실패 → 직접 주입 폴백 exit 0" + (r.code !== 0 ? " :: " + r.all.slice(-400) : ""));
    assert(site.published().length === 1 && site.published()[0].html.includes("<table"), "C10 직접 주입 폴백 본문 표 유지");
    assert(/tinymce-direct/.test(r.err), "C10 tinymce-direct 경로 사용 로그");
    site.setOption("breakHtmlMode", false);
    site.setOption("breakClipboard", false);

    // C11) 임시저장 이어쓰기 confirm 이 떠도 '취소'하고 새 글을 쓴다
    site.reset();
    site.setOption("draftPrompt", true);
    const homeDraft = freshHome("draft", { base: loginHome });
    r = await runScript([], baseEnv(homeDraft, site, { TISTORY_FAKE_NOW: "2026-12-24T09:30:00+09:00" }));
    assert(r.code === 0, "C11 임시저장 confirm 상황에서도 발행 exit 0" + (r.code !== 0 ? " :: " + r.all.slice(-400) : ""));
    const pd = site.published()[0] || {};
    assert(pd.title === readJson(POST_A1).title, "C11 이어쓰기 제목이 아니라 새 제목으로 발행됨");
    assert(!String(pd.html || "").includes("이전 임시저장"), "C11 이전 임시저장 본문이 덮어쓰지 않음");
    assert(r.err.includes("draft") || r.err.includes("DIALOG"), "C11 임시저장 confirm 대화상자 처리 로그");
    site.setOption("draftPrompt", false);

    // C12) 카테고리 폴백: 없는 카테고리 → categoryFallbacks 첫 항목으로 대체
    site.reset();
    const homeCat = freshHome("catfallback", { base: loginHome });
    const qc = readJson(path.join(homeCat, "queue.json"));
    qc.posts[0].category = "없는카테고리";
    fs.writeFileSync(path.join(homeCat, "queue.json"), JSON.stringify(qc, null, 2), "utf8");
    r = await runScript([], baseEnv(homeCat, site, { TISTORY_FAKE_NOW: "2026-12-24T09:30:00+09:00" }));
    assert(r.code === 0 && (site.published()[0] || {}).category === "짠테크·가계부", "C12 없는 카테고리 → fallback 짠테크·가계부 선택");
    assert(r.err.includes('result=SELECTED:짠테크·가계부'), "C12 CATEGORY 로그에 SELECTED:");

    // C13) --publish-now (08:00) → 예약 전이어도 즉시 발행
    site.reset();
    const homeNow = freshHome("publishnow", { base: loginHome });
    r = await runScript(["--publish-now"], baseEnv(homeNow, site, { TISTORY_FAKE_NOW: "2026-12-24T08:00:00+09:00" }));
    assert(r.code === 0 && site.published().length === 1 && (site.published()[0] || {}).id, "C13 08:00 --publish-now → 즉시 발행");
    r = await runScript(["--publish-now"], baseEnv(homeNow, site, { TISTORY_FAKE_NOW: "2026-12-24T08:05:00+09:00" }));
    assert(r.code === 0 && site.published().length === 2, "C13b --publish-now 연속 실행 → slot2 1편 추가 (slot1 재발행 없음)");

    // C14) pending 복구: 이전 실행이 발행 도중 끝난 기록이 있고 RSS 에 있으면 중복 발행 없이 state 복구
    site.reset();
    const homePend = freshHome("pending", { base: loginHome });
    // 먼저 a1 을 사이트에 발행해 RSS 에 존재하게 만든다 (다른 홈에서 발행)
    site.state.published.push({
      id: 55,
      title: readJson(POST_A1).title,
      category: "짠테크·가계부",
      tags: [],
      html: "<h2>x</h2>",
      visibility: "public",
      publishedAt: new Date().toISOString(),
      url: site.url + "/55",
    });
    fs.writeFileSync(path.join(homePend, "logs", "pending-publish.json"), JSON.stringify({ id: "a1-20261224-npay-cake", title: readJson(POST_A1).title, startedAt: "2026-12-24T09:30:00+09:00" }), "utf8");
    r = await runScript([], baseEnv(homePend, site, { TISTORY_FAKE_NOW: "2026-12-24T09:40:00+09:00" }));
    assert(r.code === 0 && r.err.includes("RECOVERED"), "C14 pending 기록 + RSS 확인 → RECOVERED 복구");
    const stP = getState(homePend);
    assert(stP.published.length === 1 && stP.published[0].via === "rss-recovery" && stP.published[0].url === site.url + "/55", "C14 state 에 rss-recovery 로 기록");
    assert(site.published().length === 1, "C14 복구 시 중복 발행 없음");

    // C15) 세션 쿠키 파일만으로 새 프로필에서 로그인 없이 진행되는지 (프로필을 복사하지 않은 새 프로필 + 쿠키 파일만 복사)
    site.reset();
    const homeCookieOnly = freshHome("cookieonly");
    fs.copyFileSync(path.join(loginHome, "session-cookies.json"), path.join(homeCookieOnly, "session-cookies.json"));
    r = await runScript(["--check-login"], baseEnv(homeCookieOnly, site));
    assert(r.code === 0 && r.out.includes("CHECK-LOGIN OK"), "C15 새 프로필 + 저장된 쿠키 파일만으로 로그인 유지 (세션 쿠키 복원)");
    assert(r.err.includes("세션 쿠키 복원"), "C15 세션 쿠키 복원 로그");
  } finally {
    await site.close();
  }
}

// node 의 --check (문법) 는 별도 스텝에서 실행; 여기서는 전체 테스트만
async function main() {
  testHtml();
  await testQueueLogic();
  await testMockE2E();
  console.log(results.join("\n"));
  console.log("\n=======================================");
  console.log("TISTORY MOCK SELFTEST: " + passCount + " PASS / " + failures + " FAIL");
  console.log("=======================================");
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch (e) {}
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error("TEST CRASH:", e && e.stack ? e.stack : e);
  console.log(results.join("\n"));
  console.log("TISTORY MOCK SELFTEST: " + passCount + " PASS / " + (failures + 1) + " FAIL (crash)");
  process.exit(1);
});
