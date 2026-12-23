#!/usr/bin/env node
// tools/mock_test.mjs
// cafe_setup.mjs 를 mock Playwright(tools/mock_browser.mjs)로 검증한다.
//   A. existing  : 카페가 이미 있음 → 초기 글 5편 등록 → 재실행 시 전부 skip
//   B. notexists : 카페 없음 → 개설 폼 자동 입력(name/url/대분류/소분류/공개설정) → (mock 사람이 만들기 완료) → 글 5편
//   C. seed-only : 카페 없음 + --seed-only → 개설하지 않고 오류 종료
//   D. captcha   : 글쓰기 화면 캡차 → exit 6 + state failed(CAPTCHA) + 진단 파일
//   E. savejeong : 두 번째 카페(existing) 흐름 확인
//   H. manualform : 카페 만들기 폼 미발견 → exit 7 대신 수동 개설 안내 → 개설 감지 → 5편 등록
//   I. savejeong notexists : 경제/금융 > 보험 소분류 · 자동승인 · slug savejeongins
//   J. opentype-wrong : '공개(가입 승인)' 로 돼 있으면 '공개 카페(바로 가입)' 를 클릭해 바꾼다
//   K. child-delay : 소분류 목록 로딩 지연(disabled) → 기다렸다가 소분류 선택
//   L. body-zwsp   : SmartEditor ONE 처럼 본문 innerText에 \u200b·\u00a0·\r 이 섞여 길이가 부풀어도(1,339→1,361 오탐) 통과
//   M. se-one      : 2026-12-23 두 번째 실측 그대로 — .se-main-container 없음 + rect[-9999] contenteditable 함정 + 1px about:blank iframe 포커스 + 페이지 전체 450자 함정
//   N. se-one-fail : 본문 확인 실패 시 diag_body_*.json 에 editableInfo·bodySelector·bodyKind 기록
//   O. prefill     : 글쓰기 화면에 이전 본문이 남아 있어도 Control+A→Backspace 는 숨은 iframe 본문만 지우고 제목은 유지
//   P. board-select: URL 메뉴가 아니라 화면 기본 게시판('자유게시판')이 선택돼 있으면 게시판 버튼을 눌러 목표 게시판을 클릭
//   Q. trap-only   : 문단이 없고 .se-component.se-text 안 contenteditable 함정(rect -9999)만 있을 때 함정을 고르지 않고 placeholder 로 감
//   R. board-fb    : 글쓰기 화면 게시판 목록에 목표 게시판이 없음 → 현재 선택된 자유게시판으로 BOARD_FALLBACK 안전 등록
//   S. a11y-title  : 2026-12-23 16:23 진단(diag_editor_savejeongins_notice_20261223-162312.json — hasBody:false, bodySelector:null) 재현 —
//                    SE ONE 본문 컴포넌트 래퍼에 data-a11y-title="본문" 이 붙어 있고 제목 영역(data-a11y-title="제목")에 문단 decoy 가 있어도
//                    제목 문단은 건너뛰고 본문 문단(.se-component.se-text .se-text-paragraph)을 본문으로 골라 5편 게시해야 한다.
//                    (값 없는 [data-a11y-title] 로 제외하던 이전 코드에서는 전부 걸러져 exit 7 editor-not-found 가 난다)
//
// 사용: node tools/mock_test.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(PACK_ROOT, "cafe_setup.mjs");
const MOCK = path.join(PACK_ROOT, "tools", "mock_browser.mjs");

let failures = 0;
const results = [];

function assert(cond, msg) {
  if (cond) {
    results.push("  PASS " + msg);
  } else {
    failures++;
    results.push("  FAIL " + msg);
  }
}

function freshHome(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cafe-mock-" + name + "-"));
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true });
  return dir;
}

function runCase(name, { scenario, slug, dataFile, args, home, extraEnv }) {
  const logPath = path.join(home, "mock_events_" + name + ".jsonl");
  const env = {
    ...process.env,
    ...(extraEnv || {}),
    CAFE_SETUP_HOME: home,
    CAFE_SETUP_MOCK_BROWSER: MOCK,
    CAFE_SETUP_MOCK_SCENARIO: scenario,
    CAFE_SETUP_MOCK_SLUG: slug || "moneysidejobnote",
    CAFE_SETUP_MOCK_DATA: path.join(PACK_ROOT, "data", dataFile || (slug === "savejeongins" ? "savejeongins.json" : "moneysidejobnote.json")),
    CAFE_SETUP_MOCK_LOG: logPath,
    CAFE_SETUP_TIMEOUT_SCALE: "0.003",
    CAFE_SETUP_PROFILE_MYUNGLI: path.join(home, "myungli-profile"),
    CAFE_SETUP_PROFILE_SAVEJEONG: path.join(home, "savejeong-profile"),
    CAFE_SETUP_HEADLESS: "1",
  };
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8", timeout: 60000 });
  let events = [];
  try {
    events = fs
      .readFileSync(logPath, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch (e) {}
  let state = null;
  try {
    state = JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8"));
  } catch (e) {}
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", events, state, home };
}

function countEvents(events, type) {
  return events.filter((e) => e.type === type).length;
}

function dataOf(slug) {
  return JSON.parse(fs.readFileSync(path.join(PACK_ROOT, "data", slug + ".json"), "utf8"));
}

// ---------------- A. existing → seed → rerun skip
{
  const home = freshHome("A");
  const data = dataOf("moneysidejobnote");
  const r1 = runCase("A1", { scenario: "existing", args: ["--cafe", "myungli"], home });
  results.push("[A] existing → seed");
  assert(r1.status === 0, `exit 0 (got ${r1.status}) ${r1.status !== 0 ? r1.stderr.slice(-300) : ""}`);
  const pub1 = r1.events.filter((e) => e.type === "publish");
  assert(pub1.length === 5, `publish 5건 (got ${pub1.length})`);
  const titlesOk = data.posts.every((p, i) => pub1[i] && pub1[i].title === p.title);
  assert(titlesOk, "등록된 제목 5편이 정본과 일치");
  const bodiesOk = data.posts.every((p, i) => pub1[i] && pub1[i].bodyLen === p.body.replace(/\s/g, "").length + (p.body.match(/\n/g) || []).length * 0);
  // mock editor text 는 공백 그대로 보관하므로 원문 길이와 같아야 한다(앞뒤 trim 제외)
  const bodiesMatch = data.posts.every((p, i) => pub1[i] && pub1[i].bodyLen === p.body.length);
  assert(bodiesMatch, "본문 5편 길이가 정본 원문과 일치");
  const st = r1.state && r1.state.cafes && r1.state.cafes.moneysidejobnote;
  assert(st && st.created === true, "state.created=true");
  assert(st && ["notice", "welcome", "seed1", "seed2", "seed3"].every((id) => st.posts[id].status === "posted"), "state 5편 모두 posted");
  assert(pub1.every((e) => /articleId/.test(e.articleId) || e.articleId > 7000), "articleId 기록");
  assert(r1.stdout.includes("posted=5"), "요약에 posted=5");

  const r2 = runCase("A2", { scenario: "existing", args: ["--cafe", "myungli"], home });
  results.push("[A] rerun → skip posted");
  assert(r2.status === 0, `재실행 exit 0 (got ${r2.status})`);
  assert(countEvents(r2.events, "publish") === 0, "재실행 시 publish 0건(전부 skip)");
  assert(!r2.events.some((e) => e.type === "goto" && /articles\/write/.test(e.url)), "재실행 시 글쓰기 화면 진입 없음");
  assert(r2.stdout.includes("SKIP(이미 게시 완료)"), "SKIP 로그 출력");
}

// ---------------- B. not exists → create prefill → seed
{
  const home = freshHome("B");
  const data = dataOf("moneysidejobnote");
  const r1 = runCase("B1", { scenario: "notexists", args: ["--cafe", "myungli"], home });
  results.push("[B] not exists → create prefill → seed");
  assert(r1.status === 0, `exit 0 (got ${r1.status}) ${r1.status !== 0 ? r1.stdout.slice(-600) + r1.stderr.slice(-400) : ""}`);
  const fills = r1.events.filter((e) => e.type === "fill");
  assert(r1.events.some((e) => e.type === "goto" && e.url === "https://cafe.naver.com/ca-fe/home/create"), "카페 만들기 실제 라우트 /ca-fe/home/create 로 이동");
  assert(fills.some((f) => f.field === "name" && f.value === data.name), "카페 이름 자동 입력");
  assert(fills.some((f) => f.field === "url" && f.value === "moneysidejobnote"), "카페 주소(slug) 자동 입력(밑줄 없음)");
  assert(!fills.some((f) => /_/.test(String(f.value))), "입력값에 밑줄(_) 없음");
  const opts = r1.events.filter((e) => e.type === "option");
  assert(opts.some((o) => o.select === "parent" && o.value === "경제/금융"), "대분류 선택(경제/금융 — 실제 네이버 테마 이름)");
  assert(opts.some((o) => o.select === "child" && o.value === "재테크"), "소분류 선택(재테크)");
  const openOpts = opts.filter((o) => o.select === "openType");
  assert(
    openOpts.length === 0
      ? /공개설정=OK\(이미 선택됨\)/.test(r1.stdout) && /공개\(바로 가입\)/.test(r1.stdout)
      : openOpts.every((o) => /바로 가입/.test(o.value) && !/가입 승인/.test(o.value)),
    "가입 설정 자동승인(공개(바로 가입)) — 기본값이면 클릭 없이 already, 아니면 '바로 가입' 옵션 선택"
  );
  assert(!/가입 승인/.test(r1.stdout), "로그에 '가입 승인' 없음");
  assert(r1.events.some((e) => e.type === "human-create-complete"), "개설 완료 감지 후 자동 진행");
  const pubs = r1.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `개설 후 글 5편 등록 (got ${pubs.length})`);
  // menuId 가 정본 게시판 순서와 맞는지(첫 글 공지사항·이용규칙 → 3000)
  assert(pubs[0] && pubs[0].menuId === "3000", "첫 글(공지)이 '공지사항·이용규칙' 메뉴(3000)로 감");
  const st = r1.state && r1.state.cafes && r1.state.cafes.moneysidejobnote;
  assert(st && st.created === true && st.cafeId === "555000111", "state.created / cafeId 기록");
  assert(st && st.posts.notice.boardFallback === false, "게시판 정확 매칭(boardFallback=false)");

  const r2 = runCase("B2", { scenario: "existing", args: ["--cafe", "myungli"], home });
  assert(r2.status === 0 && countEvents(r2.events, "publish") === 0, "재실행 시 개설·게시 모두 skip");
}

// ---------------- C. seed-only + not exists → error, no create
{
  const home = freshHome("C");
  const r = runCase("C", { scenario: "notexists", args: ["--cafe", "myungli", "--seed-only"], home });
  results.push("[C] seed-only + not exists → 개설 안 함");
  assert(r.status === 1, `exit 1 (got ${r.status})`);
  assert(countEvents(r.events, "fill") === 0, "개설 폼 자동 입력 없음");
  assert(countEvents(r.events, "publish") === 0, "게시 시도 없음");
  assert(!r.events.some((e) => e.type === "goto" && /ca-fe\/(home\/)?create/.test(e.url)), "개설 화면 진입 없음");
}

// ---------------- D. captcha → exit 6 + diagnostics
{
  const home = freshHome("D");
  const r = runCase("D", { scenario: "captcha", args: ["--cafe", "myungli"], home });
  results.push("[D] captcha → 즉시 중단");
  assert(r.status === 6, `exit 6 (got ${r.status})`);
  const st = r.state && r.state.cafes && r.state.cafes.moneysidejobnote;
  assert(st && st.posts.notice.status === "failed" && st.posts.notice.lastError === "CAPTCHA", "state notice failed(CAPTCHA)");
  assert(st && st.posts.welcome.status === "pending", "다음 글은 시도하지 않음(pending)");
  const logs = fs.readdirSync(path.join(home, "logs"));
  assert(logs.some((f) => /^err_captcha_.*\.png$/.test(f)), "err_captcha_*.png 저장");
  assert(logs.some((f) => /^diag_captcha_.*\.json$/.test(f)), "diag_captcha_*.json 저장");
  assert(countEvents(r.events, "publish") === 0, "등록 클릭 없음");
}

// ---------------- E. savejeong existing
{
  const home = freshHome("E");
  const data = dataOf("savejeongins");
  const r = runCase("E", { scenario: "existing", slug: "savejeongins", dataFile: "savejeongins.json", args: ["--cafe", "savejeong"], home });
  results.push("[E] savejeong existing → seed");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `publish 5건 (got ${pubs.length})`);
  assert(pubs.every((p, i) => p.title === data.posts[i].title), "savejeong 제목 5편 일치");
  const st = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(st && st.posts.seed3.status === "posted", "savejeong seed3 posted");
}

// ---------------- G. default-board fallback (keepDefaultBoardIfMissing)
{
  const home = freshHome("G");
  const logPath = path.join(home, "mock_events_G.jsonl");
  const env = {
    ...process.env,
    CAFE_SETUP_HOME: home,
    CAFE_SETUP_MOCK_BROWSER: MOCK,
    CAFE_SETUP_MOCK_SCENARIO: "existing",
    CAFE_SETUP_MOCK_SLUG: "moneysidejobnote",
    CAFE_SETUP_MOCK_DATA: path.join(PACK_ROOT, "data", "moneysidejobnote.json"),
    CAFE_SETUP_MOCK_LOG: logPath,
    CAFE_SETUP_MOCK_DEFAULT_BOARD_ONLY: "1",
    CAFE_SETUP_TIMEOUT_SCALE: "0.003",
    CAFE_SETUP_PROFILE_MYUNGLI: path.join(home, "myungli-profile"),
    CAFE_SETUP_HEADLESS: "1",
  };
  const r = spawnSync(process.execPath, [SCRIPT, "--cafe", "myungli"], { env, encoding: "utf8", timeout: 60000 });
  let events = [];
  try {
    events = fs.readFileSync(logPath, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  } catch (e) {}
  let state = null;
  try {
    state = JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8"));
  } catch (e) {}
  results.push("[G] default board fallback (keepDefaultBoardIfMissing)");
  assert(r.status === 0, `exit 0 (got ${r.status})`);
  const pubs = events.filter((e) => e.type === "publish");
  assert(pubs.length === 5 && pubs.every((p) => p.menuId === "3000"), "기본 게시판(자유게시판) 5편 모두 등록");
  const st = state && state.cafes && state.cafes.moneysidejobnote;
  assert(st && st.posts.notice.boardFallback === true && st.posts.notice.boardUsed === "자유게시판", "state.boardFallback=true / boardUsed=자유게시판");
  assert(/BOARD_FALLBACK/.test(r.stdout), "BOARD_FALLBACK 로그 안내");
  assert(/임시 등록된 글/.test(r.stdout), "수동 안내(기본 게시판 임시 등록) 출력");
}

// ---------------- H. manualform: 폼 미발견 → exit 7 로 죽지 않고 수동 안내 폴백 → 개설 감지 → 글 5편
{
  const home = freshHome("H");
  const r = runCase("H", { scenario: "manualform", args: ["--cafe", "myungli"], home });
  results.push("[H] 폼 미발견 → 수동 개설 안내 폴백(방탄) → 개설 감지 → seed");
  assert(r.status === 0, `exit 7 이 아니라 exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  assert(/입력 폼을 자동으로 찾지 못했습니다/.test(r.stdout), "수동 개설 안내 배너 출력");
  assert(/카페 이름: /.test(r.stdout) && /카페 주소: moneysidejobnote/.test(r.stdout), "카페 이름·주소 수동 입력 안내 출력");
  assert(/ca-fe\/home\/create/.test(r.stdout), "직접 열 주소 안내(/ca-fe/home/create)");
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `수동 개설 감지 후 글 5편 등록 (got ${pubs.length})`);
  const st = r.state && r.state.cafes && r.state.cafes.moneysidejobnote;
  assert(st && st.created === true, "state.created=true");
  assert(r.events.some((e) => e.type === "human-create-complete"), "개설 완료 감지 이벤트");
}

// ---------------- I. savejeong not exists → 경제/금융 > 보험 소분류까지 실제 이름으로 선택
{
  const home = freshHome("I");
  const data = dataOf("savejeongins");
  const r = runCase("I", { scenario: "notexists", slug: "savejeongins", dataFile: "savejeongins.json", args: ["--cafe", "savejeong"], home });
  results.push("[I] savejeong notexists → 경제/금융 > 보험 소분류 · 자동승인 · slug=savejeongins");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const fills = r.events.filter((e) => e.type === "fill");
  assert(fills.some((f) => f.field === "url" && f.value === "savejeongins"), "savejeong 주소(slug) 자동 입력(savejeongins)");
  const opts = r.events.filter((e) => e.type === "option");
  assert(opts.some((o) => o.select === "parent" && o.value === "경제/금융"), "savejeong 대분류 경제/금융");
  assert(opts.some((o) => o.select === "child" && o.value === "보험"), "savejeong 소분류 보험(미입력 아님)");
  assert(/소분류=OK/.test(r.stdout), "로그 소분류=OK");
  assert(/공개설정=OK/.test(r.stdout) && !/가입 승인/.test(r.stdout), "savejeong 가입 설정 공개(바로 가입)");
  assert(r.events.filter((e) => e.type === "publish").length === 5, "savejeong 개설 후 글 5편 등록");
}

// ---------------- J. openType 이 '공개(가입 승인)' 로 돼 있으면 '바로 가입' 을 클릭해 바꾼다
{
  const home = freshHome("J");
  const r = runCase("J", {
    scenario: "notexists",
    args: ["--cafe", "myungli"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_OPENTYPE_INITIAL: "공개(가입 승인)" },
  });
  results.push("[J] 가입 설정이 '공개(가입 승인)'면 → '공개 카페(바로 가입)' 옵션을 클릭해 변경");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  const openOpts = r.events.filter((e) => e.type === "option" && e.select === "openType");
  assert(openOpts.length === 1 && /바로 가입/.test(openOpts[0].value) && !/가입 승인/.test(openOpts[0].value), `openType 옵션 '공개 카페(바로 가입)' 선택 (got ${JSON.stringify(openOpts)})`);
  assert(/공개설정=OK/.test(r.stdout) && /공개 카페\(바로 가입\)|공개\(바로 가입\)/.test(r.stdout), "로그 공개설정=OK [공개(바로 가입)]");
  assert(r.events.filter((e) => e.type === "publish").length === 5, "이후 글 5편 등록");
}

// ---------------- K. 소분류 목록 로딩 지연(disabled 폴링) → 활성화 기다렸다가 재테크 선택
{
  const home = freshHome("K");
  const r = runCase("K", {
    scenario: "notexists",
    args: ["--cafe", "myungli"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_CHILD_DELAY: "3" },
  });
  results.push("[K] 소분류 로딩 지연(disabled 3회) → 기다렸다가 소분류 선택");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  const disabledPolls = r.events.filter((e) => e.type === "child-disabled-poll");
  assert(disabledPolls.length === 3, `소분류 disabled 폴링 3회 관찰 (got ${disabledPolls.length})`);
  const opts = r.events.filter((e) => e.type === "option");
  assert(opts.some((o) => o.select === "child" && o.value === "재테크"), "지연 후 소분류 재테크 선택");
  assert(/소분류=OK/.test(r.stdout), "로그 소분류=OK");
  assert(r.events.filter((e) => e.type === "publish").length === 5, "이후 글 5편 등록");
}

// ---------------- L. SmartEditor ONE 본문 \u200b 팽창(1361/1339) → 오탐 없이 5편 등록
{
  const home = freshHome("L");
  const r = runCase("L", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_BODY_ZWSP: "1" },
  });
  results.push("[L] SmartEditor ONE \u200b\u00a0\r 팽창(본문 1,339자→1,361자 오탐) → 5편 모두 등록");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  assert(!/본문 입력을 확인하지 못했습니다/.test(r.stdout + r.stderr), "본문 검증 오탐 없음");
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `publish 5건 (got ${pubs.length})`);
}

// ---------------- M. 실제 savejeongins 글쓰기 화면 재현(2026-12-23 diag 기준)
//   · 페이지 전체 innerText = GNB·툴바·placeholder 450자(공백 제외) — 이전 코드는 이걸 본문으로 읽어 450/1,339 실패
//   · 앞에 잘못된 contenteditable 함정(se-component-content[contenteditable=true])
//   · 본문은 .se-main-container .se-component.se-text .se-text-paragraph 뿐(빈 상태엔 .se-placeholder[placeholder="내용을 입력해주세요"])
{
  const home = freshHome("M");
  const data = dataOf("savejeongins");
  const r = runCase("M", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_SE_ONE: "1" },
  });
  results.push("[M] SmartEditor ONE 실측 구조 + 페이지 전체 450자 함정 → .se-text-paragraph 만 읽고 써서 5편 등록");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `publish 5건 (got ${pubs.length})`);
  assert(
    pubs.every((p, i) => p.title === data.posts[i].title && p.bodyLen === data.posts[i].body.length),
    "등록된 제목·본문 5편이 정본 원문과 일치"
  );
  assert(
    r.stdout.includes("본문=.se-component.se-text .se-text-paragraph (se-one)"),
    "본문 타깃이 SmartEditor ONE 문단 셀렉터(.se-component.se-text .se-text-paragraph, se-one)로 고정"
  );
  assert(!/\.se-main-container .se-component/.test(r.stdout), "로그·타깃에 .se-main-container 접두사 없음");
  assert(
    pubs.every((p, i) => p.board === data.posts[i].board),
    "글쓰기 화면 게시판 버튼이 게시글별 목표 게시판으로 맞춰짐"
  );
  assert(!/본문 입력을 확인하지 못했습니다/.test(r.stdout + r.stderr), "본문 검증 실패 없음(450자 페이지 텍스트를 읽지 않음)");
  assert(r.stdout.includes("본문 입력 완료 (paste"), "클립보드 붙여넣기 경로로 본문 입력");
  assert(r.events.some((e) => e.type === "clipboard-write" && e.len === data.posts[0].body.length), "클립보드에 본문 전체 기록");
  assert(!r.events.some((e) => e.type === "keyboard" && /Control\+A/i.test(e.keys)), "빈 본문에서는 Control+A 를 누르지 않음");
}

// ---------------- N. SE ONE 본문 확인 실패 → diag 에 editableInfo·bodySelector·bodyKind 기록
{
  const home = freshHome("N");
  const r = runCase("N", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_SE_ONE: "1", CAFE_SETUP_MOCK_SE_ONE_FAIL: "1" },
  });
  results.push("[N] SE ONE 본문 확인 실패 → exit 7 + diag(editableInfo·bodySelector·bodyKind)");
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  const logs = fs.readdirSync(path.join(home, "logs"));
  const diagFile = logs.find((f) => /^diag_body_savejeongins_notice_.*\.json$/.test(f));
  assert(!!diagFile, "diag_body_savejeongins_notice_*.json 저장");
  let diag = null;
  if (diagFile) {
    try {
      diag = JSON.parse(fs.readFileSync(path.join(home, "logs", diagFile), "utf8"));
    } catch (e) {}
  }
  assert(!!diag, "diag JSON 파싱");
  const info = (diag && diag.editableInfo) || [];
  assert(Array.isArray(info) && info.length > 0, "diag.editableInfo 비어있지 않음");
  assert(info.some((x) => /se-text-paragraph/.test(String(x.cls || ""))), "editableInfo 에 .se-text-paragraph 요소 포함");
  assert(info.some((x) => /se-component se-text/.test(String(x.cls || "")) && !/se-main-container/.test(String(x.cls || ""))), "editableInfo 에 .se-component.se-text 포함(.se-main-container 없음)");
  assert(info.some((x) => x.activeElement && x.tag === "IFRAME" && x.inIframe === true), "editableInfo.activeElement = 1px about:blank IFRAME(iframeBodyEditable=true)");
  assert(info.some((x) => x.tag === "IFRAME" && x.activeElement && x.iframeBodyEditable === true), "activeElement IFRAME 안 body contenteditable=true 기록");
  assert(info.some((x) => x.contenteditable === "true" && x.offscreen === true && x.rect && x.rect[0] === -9999), "editableInfo 에 rect[-9999] 오프스크린 contenteditable 함정(offscreen=true) 기록");
  assert(diag && diag.extra && diag.extra.bodySelector === ".se-component.se-text .se-text-paragraph", `diag.extra.bodySelector 고정 (got ${diag && diag.extra && diag.extra.bodySelector})`);
  assert(diag && diag.extra && diag.extra.bodyKind === "se-one", "diag.extra.bodyKind=se-one");
  assert(diag && diag.extra && diag.extra.bodyRes && diag.extra.bodyRes.ok === false, "diag.extra.bodyRes.ok=false");
}

// ---------------- O. 이전 본문이 남아 있는 글쓰기 화면 → Control+A+Backspace 는 숨은 iframe 본문만 지우고 제목은 유지
{
  const home = freshHome("O");
  const data = dataOf("savejeongins");
  const r = runCase("O", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_SE_ONE: "1", CAFE_SETUP_MOCK_PREFILL_BODY: "1" },
  });
  results.push("[O] 이전 본문 남음 + SE ONE → Control+A+Backspace 는 iframe 본문만 비우고 제목 유지");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `publish 5건 (got ${pubs.length})`);
  assert(pubs.every((p, i) => p.title === data.posts[i].title), "제목 5편이 정본과 일치(Control+A+Backspace 가 제목을 지우지 않음)");
  assert(pubs.every((p, i) => p.bodyLen === data.posts[i].body.length), "본문 5편이 정본과 일치(이전 본문은 지워지고 새 본문만 남음)");
  const ctrlA = r.events.filter((e) => e.type === "keyboard" && /Control\+A/i.test(e.keys));
  assert(ctrlA.length > 0, "Control+A 가 실행됨");
  assert(ctrlA.every((e) => e.focus === "body"), "Control+A 는 항상 본문 포커스(focus=body, 숨은 iframe)에서만 눌림");
  const backspace = r.events.filter((e) => e.type === "keyboard" && /^Backspace$/i.test(e.keys));
  assert(backspace.length > 0 && backspace.every((e) => e.focus === "body"), "Backspace 도 본문 포커스에서만 눌림");
}

// ---------------- P. 글쓰기 화면 게시판 버튼이 기본 '자유게시판'으로 돼 있으면 → 목록을 열어 목표 게시판을 클릭
{
  const home = freshHome("P");
  const data = dataOf("savejeongins");
  const r = runCase("P", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_SE_ONE: "1", CAFE_SETUP_MOCK_BOARD_FORCE_DEFAULT: "1" },
  });
  results.push("[P] 글쓰기 화면 게시판 버튼(자유게시판선택됨) → 버튼 클릭 후 목표 게시판 옵션 선택");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `publish 5건 (got ${pubs.length})`);
  assert(pubs.every((p, i) => p.board === data.posts[i].board), "5편 모두 목표 게시판(공지사항·가입인사·보험금 청구·약관·용어·생활·건강)으로 게시");
  const boardClicks = r.events.filter((e) => e.type === "click" && (e.target === "board-button" || e.target === "board-option"));
  assert(boardClicks.some((e) => e.target === "board-button") && boardClicks.some((e) => e.target === "board-option"), "게시판 버튼 클릭 → 옵션 클릭 발생");
  assert(/글쓰기 화면 게시판 확인: 목표='.*' 선택='.*' matched=true changed=true/.test(r.stdout), "게시판 확인 로그 matched=true changed=true");
  const st = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(st && st.posts.notice.boardUsed === data.posts[0].board && st.posts.notice.boardFallback === false, "state boardUsed=목표 게시판 · boardFallback=false");
}

// ---------------- Q. 문단이 없고 .se-component.se-text 안 contenteditable 함정(rect -9999)만 있을 때 → 함정 말고 placeholder 로
{
  const home = freshHome("Q");
  const r = runCase("Q", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_SE_ONE: "1", CAFE_SETUP_MOCK_SE_ONE_TRAP_CHILD: "1", CAFE_SETUP_MOCK_SE_ONE_TRAP_ONLY: "1" },
  });
  results.push("[Q] 문단 없이 오프스크린 contenteditable 함정(rect -9999)만 있음 → 함정을 고르지 않고 placeholder 로");
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  const logs = fs.readdirSync(path.join(home, "logs"));
  const diagFile = logs.find((f) => /^diag_body_savejeongins_notice_.*\.json$/.test(f));
  let diag = null;
  if (diagFile) {
    try {
      diag = JSON.parse(fs.readFileSync(path.join(home, "logs", diagFile), "utf8"));
    } catch (e) {}
  }
  assert(!!diag, "diag_body_*.json 저장");
  assert(diag && diag.extra && diag.extra.bodyKind === "se-one-placeholder", `bodyKind=se-one-placeholder (got ${diag && diag.extra && diag.extra.bodyKind})`);
  assert(diag && diag.extra && /se-placeholder/.test(String(diag.extra.bodySelector)), `bodySelector 가 placeholder (got ${diag && diag.extra && diag.extra.bodySelector})`);
  assert(diag && diag.extra && !/contenteditable/.test(String(diag.extra.bodySelector)), "오프스크린 contenteditable 함정을 본문으로 고르지 않음");
}

// ---------------- R. 글쓰기 화면 게시판 목록에 목표 게시판이 없음 → 현재 선택된 자유게시판으로 BOARD_FALLBACK 안전 등록
{
  const home = freshHome("R");
  const r = runCase("R", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: {
      CAFE_SETUP_MOCK_SE_ONE: "1",
      CAFE_SETUP_MOCK_BOARD_FORCE_DEFAULT: "1",
      CAFE_SETUP_MOCK_BOARD_DROPDOWN_DEFAULT_ONLY: "1",
    },
  });
  results.push("[R] 글쓰기 화면 게시판 목록에 목표 게시판 없음 → 자유게시판으로 BOARD_FALLBACK 안전 등록");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? r.stdout.slice(-600) + r.stderr.slice(-300) : ""}`);
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `publish 5건 (got ${pubs.length})`);
  assert(pubs.every((p) => p.board === "자유게시판"), "5편 모두 화면에 선택된 자유게시판으로 게시");
  assert(/BOARD_FALLBACK\(글쓰기 화면\)/.test(r.stdout), "BOARD_FALLBACK(글쓰기 화면) 경고 로그");
  const st = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(st && st.posts.notice.boardFallback === true && st.posts.notice.boardUsed === "자유게시판", "state boardFallback=true · boardUsed=자유게시판");
}

// ---------------- S. 2026-12-23 16:23 진단 재현: data-a11y-title="본문" 래퍼 + 제목 영역 문단 decoy → 본문 문단을 골라 5편 게시
{
  const home = freshHome("S");
  const data = dataOf("savejeongins");
  const r = runCase("S", {
    scenario: "existing",
    slug: "savejeongins",
    dataFile: "savejeongins.json",
    args: ["--cafe", "savejeong"],
    home,
    extraEnv: { CAFE_SETUP_MOCK_SE_ONE: "1", CAFE_SETUP_MOCK_SE_ONE_TITLE_DECOY: "1" },
  });
  results.push("[S] SE ONE data-a11y-title=\"본문\" 래퍼 + 제목 영역 문단 decoy → 본문 문단만 골라 5편 등록(제목 보호 유지)");
  assert(r.status === 0, `exit 0 (got ${r.status} — 값 없는 [data-a11y-title] 이면 여기서 exit 7) ${r.status !== 0 ? r.stdout.slice(-500) + r.stderr.slice(-300) : ""}`);
  const pubs = r.events.filter((e) => e.type === "publish");
  assert(pubs.length === 5, `publish 5건 (got ${pubs.length})`);
  assert(pubs.every((p, i) => p.title === data.posts[i].title), "제목 5편이 정본과 일치(제목 영역 보호 유지)");
  assert(pubs.every((p, i) => p.bodyLen === data.posts[i].body.length), "본문 5편이 정본 원문과 일치(decoy 문단이 아니라 본문 문단에 입력)");
  assert(r.stdout.includes("본문=.se-component.se-text .se-text-paragraph (se-one)"), "본문 타컷 = .se-component.se-text .se-text-paragraph (se-one)");
  assert(!/본문 입력을 확인하지 못했습니다/.test(r.stdout + r.stderr), "본문 검증 실패 없음");
  const st = r.state && r.state.cafes && r.state.cafes.savejeongins;
  assert(st && st.posts.notice.status === "posted" && st.posts.seed3.status === "posted", "state 5편 모두 posted");
}

// ---------------- F. selftest / plan
{
  const r = spawnSync(process.execPath, [SCRIPT, "--selftest"], { encoding: "utf8", timeout: 30000 });
  results.push("[F] --selftest / --plan");
  assert(r.status === 0 && /SELFTEST OK/.test(r.stdout), "--selftest exit 0 + SELFTEST OK");
  const home = freshHome("F");
  const p = spawnSync(process.execPath, [SCRIPT, "--plan", "--cafe", "all"], {
    encoding: "utf8",
    timeout: 30000,
    env: { ...process.env, CAFE_SETUP_HOME: home },
  });
  assert(p.status === 0 && p.stdout.includes("다음 실행") && p.stdout.includes("savejeongins"), "--plan 출력 정상");
}

console.log(results.join("\n"));
console.log("");
console.log(failures === 0 ? "MOCK TEST OK (A~S 전체 통과)" : `MOCK TEST FAILED: ${failures}건`);
process.exit(failures === 0 ? 0 : 1);
