#!/usr/bin/env node
// tools/menu_mock_test.mjs
// cafe_menu_setup.mjs 를 mock Playwright(tools/menu_mock_browser.mjs)로 검증한다.
//
//   A. fresh      : myungli 카페(빈 상태) → 8개 메뉴 생성·이름/순서/권한/state 확인
//   B. rerun      : 같은 home 재실행 → 전부 SKIP, 추가/저장 0 (멱등성)
//   C. partial    : 가입인사·출석체크가 이미 있음 → 6개만 생성
//   D. existing   : 8개 모두 이미 있음 → 0개 생성
//   E. savejeong  : savejeong 카페 → 7개 메뉴·프로필·권한 확인
//   F. all        : --cafe all → 두 카페 15개, 프로필 2개 각각 사용
//   G. dry-run    : --dry-run → 추가/저장 0, 계획만 출력
//   H. noadd      : 메뉴 추가 버튼 없음 → exit 7 + diag_menu_*.json + err_menu_*.png
//   I. nosave     : 저장하기 버튼 없음 → exit 7 + 진단
//   J. savefail   : 저장 오류 알림 → exit 7 + 진단 (가짜 성공 없음)
//   K. phonysuccess: 성공 알림만 뜨고 목록에 없음 → exit 8 + state unverified (가짜 성공 금지)
//   L. addnoform  : 추가 클릭 후 메뉴명 입력칸 없음 → exit 7 + 진단
//   M. nograde    : 등급 미사용(권한 선택칸 없음) → 메뉴 8개 생성 + exit 8 경고
//   N. readhidden : 읽기 선택칸만 없음 → write 적용, read 경고 → exit 8
//   O. nocomment  : 댓글쓰기 선택칸 없음 → write/read만 적용 → exit 0
//   P. altnames   : 등급명 새싹멤버/일반멤버/매니저 → 일반멤버·매니저 매핑
//   Q. mobile     : 데스크톱 패널 없이 '메뉴 추가' 대화상자 경로로 8개 생성
//   R. fallback   : studio/@id 직접 경로 실패 → 카페 메인 '카페관리' → '게시판 관리' → 8개 생성
//   S. nologin    : 프로필에 NID_AUT/NID_SES 없음 → exit 2 (재로그인 시도 없음)
//   T. loginredirect: 관리 페이지가 로그인으로 이동 → exit 2
//   U. api-fail   : 관리 API 500 → DOM 목록으로 읽기/생성/검증 + 재실행 SKIP
//   V. selftest   : --selftest 통과
//
// 사용: node tools/menu_mock_test.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(PACK_ROOT, "cafe_menu_setup.mjs");
const MOCK = path.join(PACK_ROOT, "tools", "menu_mock_browser.mjs");

const MY_NAMES = [
  "공지사항·이용규칙",
  "가입인사",
  "출석체크",
  "무료 자료·템플릿",
  "부업·수익화 기록",
  "배당·주식·세금 정리",
  "엑셀·업무 자동화 Q&A",
  "추천 도구·쇼핑커넥트",
];
const SJ_NAMES = [
  "공지사항·광고/영업 금지 규칙",
  "가입인사",
  "출석체크",
  "보험금 청구·서류 체크리스트",
  "약관·용어 쉽게 읽기",
  "생활·건강·병원비 정보",
  "자유 질문방",
];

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cafe-menu-mock-" + name + "-"));
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true });
  return dir;
}

function listFiles(dir, prefix, ext) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(prefix) && (!ext || f.endsWith(ext)))
      .map((f) => path.join(dir, f));
  } catch (e) {
    return [];
  }
}

function runCase(name, { scenario, args, home, extraEnv }) {
  const logPath = path.join(home, "mock_events_" + name + ".jsonl");
  const env = {
    ...process.env,
    ...(extraEnv || {}),
    CAFE_MENU_HOME: home,
    CAFE_MENU_MOCK_BROWSER: MOCK,
    CAFE_MENU_MOCK_SCENARIO: scenario,
    CAFE_MENU_MOCK_LOG: logPath,
    CAFE_MENU_TIMEOUT_SCALE: "0.003",
    CAFE_MENU_PROFILE_MYUNGLI: path.join(home, "myungli-profile"),
    CAFE_MENU_PROFILE_SAVEJEONG: path.join(home, "savejeong-profile"),
    CAFE_MENU_HEADLESS: "1",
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
  const diag = listFiles(path.join(home, "logs"), "diag_menu_", ".json");
  const png = listFiles(path.join(home, "logs"), "err_menu_", ".png");
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", events, state, home, diag, png, logPath };
}

function countEvents(events, type) {
  return events.filter((e) => e.type === type).length;
}
function saves(events) {
  return events.filter((e) => e.type === "saveMenu");
}
function tailOf(r) {
  return (r.stderr || "").slice(-300) + " | " + (r.stdout || "").slice(-500);
}

// ---------------- A. fresh myungli: 8개 생성 + 권한/state
{
  const home = freshHome("A");
  const r = runCase("A", { scenario: "fresh", args: ["--cafe", "myungli"], home });
  results.push("[A] fresh myungli → 8개 생성·권한·state");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "addMenu") === 8, `addMenu 8건 (got ${countEvents(r.events, "addMenu")})`);
  const sv = saves(r.events);
  assert(sv.length === 8, `saveMenu 8건 (got ${sv.length})`);
  assert(JSON.stringify(sv.map((s) => s.menuName)) === JSON.stringify(MY_NAMES), "저장된 메뉴 이름·순서가 정본과 100% 일치");
  assert(countEvents(r.events, "permViolation") === 0, "권한 순서 위반 0건");
  const by = Object.fromEntries(sv.map((s) => [s.menuName, s]));
  assert(by["공지사항·이용규칙"].read === "전체공개" && by["공지사항·이용규칙"].write === "스탭", "공지: 읽기 전체공개 / 쓰기 스탭(매니저·스탭)");
  assert(by["가입인사"].read === "전체공개" && by["가입인사"].write === "새싹회원", "가입인사: 읽기 전체공개 / 쓰기 최저등급(전체)");
  assert(by["출석체크"].write === "새싹회원", "출석체크: 쓰기 최저등급(전체)");
  assert(by["무료 자료·템플릿"].read === "일반회원" && by["무료 자료·템플릿"].write === "스탭", "무료 자료: 읽기 일반회원 / 쓰기 스탭");
  assert(by["무료 자료·템플릿"].comment === "일반회원", "무료 자료: 댓글쓰기=읽기 등급(일반회원) 정책");
  assert(["부업·수익화 기록", "배당·주식·세금 정리", "엑셀·업무 자동화 Q&A", "추천 도구·쇼핑커넥트"].every((n) => by[n].read === "일반회원" && by[n].write === "일반회원"), "나머지 4개: 읽기·쓰기 일반회원");
  const launches = r.events.filter((e) => e.type === "launch");
  assert(launches.length === 1 && launches[0].profile.endsWith("myungli-profile"), "myungli 프로필(C:\\myungli-profile) 재사용");
  assert(r.stdout.includes("관리 페이지 진입: https://studio.cafe.naver.com/@31837326/article/board"), "실제 Cafe studio 게시판 관리 경로 진입");
  const st = r.state && r.state.cafes && r.state.cafes.moneysidejobnote;
  assert(st && st.cafeId === "31837326", "state.cafeId 자동 조회·저장 (31837326)");
  assert(st && st.menuSetup && Object.keys(st.menuSetup.items).length === 8 && Object.values(st.menuSetup.items).every((x) => x.status === "created" && x.menuId >= 2), "state.menuSetup 8개 created + menuId 기록");
  assert(st.menuSetup.items.notice.permissions.status === "applied" && st.menuSetup.items.free.permissions.appliedLabels.write === "스탭", "state 권한 appliedLabels 기록");
  assert(r.stdout.includes("created=8") && r.stdout.includes("warnings=0"), "요약 created=8 warnings=0");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");

  // ---------------- B. rerun → 전부 skip (멱등)
  const r2 = runCase("A2", { scenario: "fresh", args: ["--cafe", "myungli"], home });
  results.push("[B] rerun → 전부 skip (멱등성)");
  assert(r2.status === 0, `재실행 exit 0 (got ${r2.status})`);
  assert(countEvents(r2.events, "addMenu") === 0 && countEvents(r2.events, "saveMenu") === 0, "재실행 추가/저장 0건");
  assert(r2.stdout.includes("created=0 skipped=8"), "재실행 created=0 skipped=8");
  assert(r2.stdout.includes("현재 메뉴 11개"), "재실행 시 서버(목) 메뉴 11개 인식");
  assert(countEvents(r2.events, "public-open") === 0, "state.json 의 cafeId 를 먼저 읽어 카페 페이지 재조회 없음");
}

// ---------------- C. partial
{
  const home = freshHome("C");
  const r = runCase("C", { scenario: "partial", args: ["--cafe", "myungli"], home });
  results.push("[C] partial → 이미 있는 가입인사·출석체크 SKIP, 6개만 생성");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const sv = saves(r.events);
  assert(sv.length === 6, `saveMenu 6건 (got ${sv.length})`);
  assert(!sv.some((s) => s.menuName === "가입인사" || s.menuName === "출석체크"), "가입인사·출석체크는 다시 만들지 않음");
  assert(r.stdout.includes("created=6 skipped=2"), "요약 created=6 skipped=2");
}

// ---------------- D. existing
{
  const home = freshHome("D");
  const r = runCase("D", { scenario: "existing", args: ["--cafe", "myungli"], home });
  results.push("[D] existing → 0개 생성, 전부 skip");
  assert(r.status === 0, `exit 0 (got ${r.status})`);
  assert(countEvents(r.events, "addMenu") === 0 && countEvents(r.events, "saveMenu") === 0, "추가/저장 0건");
  assert(r.stdout.includes("created=0 skipped=8"), "created=0 skipped=8");
}

// ---------------- E. savejeong
{
  const home = freshHome("E");
  const r = runCase("E", { scenario: "fresh", args: ["--cafe", "savejeong"], home });
  results.push("[E] fresh savejeong → 7개 생성");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const sv = saves(r.events);
  assert(sv.length === 7, `saveMenu 7건 (got ${sv.length})`);
  assert(JSON.stringify(sv.map((s) => s.menuName)) === JSON.stringify(SJ_NAMES), "savejeong 메뉴 이름·순서 정본 일치 (공지의 '/' 포함)");
  assert(sv.every((s) => s.cafeId === "31837305"), "savejeong cafeId 31837305");
  assert(sv[0].read === "전체공개" && sv[0].write === "스탭", "savejeong 공지: 읽기 전체공개 / 쓰기 스탭");
  assert(sv.slice(3).every((s) => s.read === "일반회원" && s.write === "일반회원"), "savejeong 4~7: 읽기·쓰기 일반회원");
  const launches = r.events.filter((e) => e.type === "launch");
  assert(launches.length === 1 && launches[0].profile.endsWith("savejeong-profile"), "savejeong 프로필(C:\\savejeong-profile) 재사용");
  assert(r.state && r.state.cafes && r.state.cafes.savejeongins && r.state.cafes.savejeongins.cafeId === "31837305", "state.cafes.savejeongins.cafeId 기록");
  assert(r.stdout.includes("created=7"), "요약 created=7");
}

// ---------------- F. --cafe all
{
  const home = freshHome("F");
  const r = runCase("F", { scenario: "fresh", args: ["--cafe", "all"], home });
  results.push("[F] --cafe all → 두 카페 15개 생성");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const sv = saves(r.events);
  assert(sv.length === 15, `saveMenu 15건 (got ${sv.length})`);
  assert(sv.filter((s) => s.cafeId === "31837326").length === 8 && sv.filter((s) => s.cafeId === "31837305").length === 7, "카페별 8 + 7");
  const profiles = r.events.filter((e) => e.type === "launch").map((e) => e.profile);
  assert(profiles.length === 2 && profiles[0].endsWith("myungli-profile") && profiles[1].endsWith("savejeong-profile"), "카페별 프로필 2개 각각 사용");
  assert(r.state && r.state.cafes.moneysidejobnote.menuSetup.items.notice.status === "created" && r.state.cafes.savejeongins.menuSetup.items.qa.status === "created", "state 두 카페 모두 기록");
  assert(r.stdout.includes("myungli: OK (created=8") && r.stdout.includes("savejeong: OK (created=7"), "요약 두 카페 OK");
}

// ---------------- G. dry-run
{
  const home = freshHome("G");
  const r = runCase("G", { scenario: "partial", args: ["--cafe", "myungli", "--dry-run"], home });
  results.push("[G] --dry-run → 추가/저장 0");
  assert(r.status === 0, `exit 0 (got ${r.status})`);
  assert(countEvents(r.events, "addMenu") === 0 && countEvents(r.events, "saveMenu") === 0, "추가/저장 0건");
  assert(r.stdout.includes("[CREATE] 공지사항·이용규칙") && r.stdout.includes("[SKIP] 가입인사"), "계획(CREATE/SKIP) 출력");
  assert(r.stdout.includes("--dry-run: 메뉴를 추가/저장하지 않고 종료"), "dry-run 종료 로그");
  const st = r.state && r.state.cafes && r.state.cafes.moneysidejobnote;
  assert(!st || !st.menuSetup || Object.keys(st.menuSetup.items).length === 0, "state.menuSetup 에 생성 기록 없음");
}

// ---------------- H. noadd
{
  const home = freshHome("H");
  const r = runCase("H", { scenario: "noadd", args: ["--cafe", "myungli"], home });
  results.push("[H] 메뉴 추가 버튼 없음 → exit 7 + 진단");
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && /diag_menu_moneysidejobnote_\d{8}-\d{6}\.json$/.test(r.diag[0]), "logs/diag_menu_<slug>_<ts>.json 생성");
  assert(r.png.length === 1 && /err_menu_moneysidejobnote_\d{8}-\d{6}\.png$/.test(r.png[0]), "logs/err_menu_<slug>_<ts>.png 생성");
  const d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  assert(d.info && /add-button|메뉴 추가 버튼/.test(JSON.stringify(d.info)), "diag.info 에 실패 단계·원인 기록");
  assert(d.info && d.info.stage === "add:공지사항·이용규칙", "diag.info.stage 기록");
  assert(Array.isArray(d.clickables) && d.clickables.length >= 0 && typeof d.textSample === "string", "diag 에 화면 스냅샷(클릭요소·텍스트) 기록");
  assert(countEvents(r.events, "addMenu") === 0 && countEvents(r.events, "saveMenu") === 0, "가짜 성공 없음 (추가/저장 0)");
  assert(!r.state || !r.state.cafes || !r.state.cafes.moneysidejobnote || !r.state.cafes.moneysidejobnote.menuSetup || Object.keys(r.state.cafes.moneysidejobnote.menuSetup.items).length === 0, "state 에 created 기록 없음");
}

// ---------------- I. nosave
{
  const home = freshHome("I");
  const r = runCase("I", { scenario: "nosave", args: ["--cafe", "myungli"], home });
  results.push("[I] 저장하기 버튼 없음 → exit 7 + 진단");
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  const d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  assert(d.info && /저장하기/.test(String(d.info.error || "")), "diag.info.error 에 저장하기 버튼 없음 기록");
  assert(countEvents(r.events, "saveMenu") === 0, "저장 0건");
}

// ---------------- J. savefail
{
  const home = freshHome("J");
  const r = runCase("J", { scenario: "savefail", args: ["--cafe", "myungli"], home });
  results.push("[J] 저장 오류 알림 → exit 7 + 진단 (가짜 성공 없음)");
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.stdout.includes("저장에 실패했습니다"), "오류 알림 문구 로그");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(countEvents(r.events, "saveMenu") === 0, "saveMenu 0건");
  assert(r.stdout.includes("warnings=0") === false || !r.stdout.includes("created=8"), "성공 요약으로 오보하지 않음");
}

// ---------------- K. phonysuccess (성공 알림만 뜨고 목록에 없음)
{
  const home = freshHome("K");
  const r = runCase("K", { scenario: "phonysuccess", args: ["--cafe", "myungli"], home });
  results.push("[K] 성공 알림만 뜨고 목록에 없음 → exit 8 + unverified (가짜 성공 금지)");
  assert(r.status === 8, `exit 8 (got ${r.status})`);
  assert(countEvents(r.events, "savePhonySuccess") === 1 && countEvents(r.events, "saveMenu") === 0, "목(mock)은 저장 안 됨");
  assert(r.stdout.includes("확인하지 못했습니다"), "검증 실패 로그");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  const st = r.state && r.state.cafes && r.state.cafes.moneysidejobnote && r.state.cafes.moneysidejobnote.menuSetup.items.notice;
  assert(st && st.status === "unverified", "state 에 unverified 기록(created 아님)");
}

// ---------------- L. addnoform
{
  const home = freshHome("L");
  const r = runCase("L", { scenario: "addnoform", args: ["--cafe", "myungli"], home });
  results.push("[L] 추가 클릭 후 메뉴명 입력칸 없음 → exit 7 + 진단");
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.stdout.includes("메뉴명") || r.stdout.includes("입력칸"), "원인 로그에 입력칸 없음");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(countEvents(r.events, "saveMenu") === 0, "저장 0건");
}

// ---------------- M. nograde
{
  const home = freshHome("M");
  const r = runCase("M", { scenario: "nograde", args: ["--cafe", "myungli"], home });
  results.push("[M] 등급 미사용(권한 선택칸 없음) → 메뉴 8개 생성 + exit 8 경고");
  assert(r.status === 8, `exit 8 (got ${r.status})`);
  assert(saves(r.events).length === 8, "메뉴 8개는 생성");
  assert(countEvents(r.events, "openSelect") === 0, "권한 선택 동작 없음");
  assert(r.stdout.includes("권한 미확인/미적용") && r.stdout.includes("field-missing"), "권한 미확인 경고 출력");
  const st = r.state && r.state.cafes.moneysidejobnote.menuSetup.items.notice;
  assert(st && st.status === "created" && st.permissions.status === "unverified", "state: created + permissions unverified");
  assert(r.stdout.includes("created=8, skipped=0, warnings=8"), "요약 warnings=8");
  assert(r.diag.length === 0, "예외 아님 — 진단 파일은 만들지 않음");
}

// ---------------- N. readhidden
{
  const home = freshHome("N");
  const r = runCase("N", { scenario: "readhidden", args: ["--cafe", "myungli"], home });
  results.push("[N] 읽기 선택칸만 없음 → write 적용·read 경고 → exit 8");
  assert(r.status === 8, `exit 8 (got ${r.status})`);
  assert(saves(r.events).length === 8, "메뉴 8개 생성");
  const sv = saves(r.events);
  assert(sv[0].write === "스탭" && sv[0].read === "새싹회원", "쓰기는 지정대로(스탭), 읽기는 기본값 남음");
  assert(r.stdout.includes("read:field-missing"), "read field-missing 경고");
  const st = r.state && r.state.cafes.moneysidejobnote.menuSetup.items.notice;
  assert(st && st.permissions.appliedLabels.write === "스탭" && !st.permissions.appliedLabels.read, "state appliedLabels: write 만 적용");
}

// ---------------- O. nocomment
{
  const home = freshHome("O");
  const r = runCase("O", { scenario: "nocomment", args: ["--cafe", "myungli"], home });
  results.push("[O] 댓글쓰기 선택칸 없음 → write/read만 적용 → exit 0");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const sv = saves(r.events);
  assert(sv.length === 8 && sv[0].read === "전체공개" && sv[0].write === "스탭", "8개 생성·공지 권한 정상");
  assert(r.events.filter((e) => e.type === "openSelect" && e.field === "comment").length === 0, "댓글쓰기 선택 동작 없음");
  const st = r.state && r.state.cafes.moneysidejobnote.menuSetup.items.notice;
  assert(st && st.permissions.commentFieldPresent === false && st.permissions.status === "applied", "state commentFieldPresent=false, applied");
}

// ---------------- P. altnames (새싹멤버/일반멤버/매니저)
{
  const home = freshHome("P");
  const r = runCase("P", { scenario: "altnames", args: ["--cafe", "myungli"], home });
  results.push("[P] 등급명 새싹멤버/일반멤버/매니저 → 일반멤버·매니저 매핑");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  const by = Object.fromEntries(saves(r.events).map((s) => [s.menuName, s]));
  assert(by["공지사항·이용규칙"].write === "매니저" && by["공지사항·이용규칙"].read === "전체공개", "스탭 없이 매니저 → 공지 쓰기 매니저");
  assert(by["무료 자료·템플릿"].read === "일반멤버" && by["무료 자료·템플릿"].write === "매니저", "일반멤버·매니저 매핑");
  assert(by["부업·수익화 기록"].read === "일반멤버" && by["부업·수익화 기록"].write === "일반멤버", "일반멤버 읽기·쓰기");
}

// ---------------- Q. mobile
{
  const home = freshHome("Q");
  const r = runCase("Q", { scenario: "mobile", args: ["--cafe", "myungli"], home });
  results.push("[Q] 모바일 '메뉴 추가' 대화상자 경로 → 8개 생성");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(saves(r.events).length === 8, "saveMenu 8건");
  assert(r.events.filter((e) => e.type === "click" && e.target === "toolbar-add").length === 8, "툴바 '메뉴 추가' 8회 클릭");
}

// ---------------- R. fallback
{
  const home = freshHome("R");
  const r = runCase("R", { scenario: "fallback", args: ["--cafe", "myungli"], home });
  results.push("[R] 카페 메인 '카페관리' 폴백 → 8개 생성");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(saves(r.events).length === 8, "saveMenu 8건");
  assert(r.events.some((e) => e.type === "board-open" && e.via === "fallback"), "폴백 경로로 게시판 관리 진입");
  assert(r.events.some((e) => e.type === "click" && e.target === "cafe-manage-link"), "'카페관리' 버튼 클릭");
}

// ---------------- S. nologin
{
  const home = freshHome("S");
  const r = runCase("S", { scenario: "nologin", args: ["--cafe", "myungli"], home });
  results.push("[S] 로그인 세션 없음 → exit 2 (재로그인 시도 없음)");
  assert(r.status === 2, `exit 2 (got ${r.status})`);
  assert(r.stdout.includes("LOGIN_REQUIRED"), "LOGIN_REQUIRED 메시지");
  assert(countEvents(r.events, "goto") === 0, "로그인 페이지로 이동하지 않음(아이디·비밀번호 입력 없음)");
  assert(countEvents(r.events, "addMenu") === 0 && countEvents(r.events, "saveMenu") === 0, "추가/저장 0건");
}

// ---------------- T. loginredirect
{
  const home = freshHome("T");
  const r = runCase("T", { scenario: "loginredirect", args: ["--cafe", "myungli"], home });
  results.push("[T] 관리 페이지가 로그인으로 이동 → exit 2");
  assert(r.status === 2, `exit 2 (got ${r.status})`);
  assert(r.stdout.includes("LOGIN_REQUIRED"), "LOGIN_REQUIRED 메시지");
  assert(countEvents(r.events, "addMenu") === 0 && countEvents(r.events, "saveMenu") === 0, "추가/저장 0건");
}

// ---------------- U. api-fail (DOM fallback) + rerun skip
{
  const home = freshHome("U");
  const r = runCase("U", { scenario: "api-fail", args: ["--cafe", "myungli"], home });
  results.push("[U] 관리 API 500 → DOM 목록 대체 + 생성 + 재실행 SKIP");
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(r.stdout.includes("메뉴 목록 API 읽기 실패") && r.stdout.includes("source=dom"), "API 실패 → DOM 대체 로그");
  assert(saves(r.events).length === 8, "8개 생성");
  const r2 = runCase("U2", { scenario: "api-fail", args: ["--cafe", "myungli"], home });
  assert(r2.status === 0 && saves(r2.events).length === 0 && r2.stdout.includes("skipped=8"), "재실행 DOM 목록에서 8개 skip");
}

// ---------------- V. selftest
{
  const r = spawnSync(process.execPath, [SCRIPT, "--selftest"], { encoding: "utf8", timeout: 30000 });
  results.push("[V] --selftest");
  assert(r.status === 0 && /SELFTEST OK/.test(r.stdout) && /dailyCrossCheck=yes/.test(r.stdout), "--selftest exit 0 + dailyCrossCheck=yes");
}

console.log(results.join("\n"));
console.log("");
console.log(failures === 0 ? "MOCK TEST OK (A~V 전체 통과)" : `MOCK TEST FAILED: ${failures}건`);
process.exit(failures === 0 ? 0 : 1);
