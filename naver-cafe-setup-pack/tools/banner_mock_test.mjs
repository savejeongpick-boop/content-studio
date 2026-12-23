#!/usr/bin/env node
// tools/banner_mock_test.mjs
// cafe_banner_setup.mjs 를 mock Playwright(tools/banner_mock_browser.mjs)로 검증한다.
//
//   A. fresh        : myungli 카페 → 글양식 > 배너 2장(가로형+정사각) + UTM 링크/alt + 적용 게시판 + 저장·검증
//   A2. rerun       : 같은 home 재실행 → 업로드 0·저장 0 (이미 등록됨, 멱등성)
//   B. savejeong    : savejeong 카페 → savejeongins UTM 링크·프로필 확인
//   C. all          : --cafe all → 두 카페 4장, 카페별 URL 분리
//   D. dry-run      : --dry-run → 업로드/저장 0, 계획만 출력
//   E. noform       : 어느 후보에서도 배너 폼 없음 → exit 7 + diag_banner_*.json + err_banner_*.png
//   F. nosave       : '저장하기' 버튼 없음 → exit 7 + 진단
//   G. savefail     : 저장 오류 알림 → exit 7 + 진단 (가짜 성공 없음)
//   H. phonysuccess : 성공 알림만 뜨고 저장 안 됨 → exit 8 + state unverified
//   I. nologin      : NID_AUT/NID_SES 없음 → exit 2
//   J. loginredirect: 글양식 페이지가 로그인으로 이동 → exit 2
//   K. nofile       : 배너 대화상자에 파일 입력 없음 → exit 7 + 진단
//   L. nourl        : 배너 카드에 URL 입력칸 없음 → exit 7 + 진단
//   M. uploadfail   : 이미지 업로드 실패 알림 → exit 7 + 진단
//   N. nobanner     : '배너' 스위치 없음 → exit 7 + 진단
//   O. partial      : 가로형 1장만 이미 있음 → 정사각 1장만 추가, 2장으로 저장
//   P. legacyform   : 글양식 접근 불가 → ManageLayout.nhn 후보에서 일반 배너 폼으로 2장 등록
//   Q. selftest     : --selftest 통과
//   R. diagslow     : 실측 진단(diag_banner_savejeongins_20261223-183807.json) 재현 — 글양식 목록이 로딩 중(사이드바 링크만 + '글양식 만들기' disabled)이었다가
//                     몇 스캔 뒤 로드 → 결정 상태(article-form-list)까지 기다리는 로직으로 성공
//   S. diagstuck    : 글양식 목록·편집 URL 이 영구히 사이드바 링크만(links) → exit 7 + 진단 JSON 키 구조가 실측 진단과 동일, tried 가 실측과 같은 링크 후보를 시도
//   T. onlynew      : 목록이 로딩 상태로 막혀도 폴백(편집 직접 URL ?tab=general&formId=new)으로 성공
//   U. diagfixture  : 실측 진단 JSON 파일 자체를 읽어 구조·판별·후보 목록 회귀 검증
//
// 사용: node tools/banner_mock_test.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(PACK_ROOT, "cafe_banner_setup.mjs");
const MOCK = path.join(PACK_ROOT, "tools", "banner_mock_browser.mjs");
const DIAG_FIXTURE = path.join(PACK_ROOT, "tools", "fixtures", "diag_banner_savejeongins_20261223-183807.json");
const SETUP_MOD = await import(pathToFileURL(SCRIPT).href);

const MY_URL = "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe";
const SJ_URL = "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe";
const ALT = "[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기";
const FORM_TITLE = "카온다 제휴 배너";
const WIDE = "caronda-banner-wide-v2.png";
const SQUARE = "caronda-banner-square-v2.png";

let failures = 0;
const results = [];

function assert(cond, msg) {
  if (cond) results.push("  PASS " + msg);
  else {
    failures++;
    results.push("  FAIL " + msg);
  }
}

function freshHome(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cafe-banner-mock-" + name + "-"));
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
    CAFE_BANNER_HOME: home,
    CAFE_BANNER_MOCK_BROWSER: MOCK,
    CAFE_BANNER_MOCK_SCENARIO: scenario,
    CAFE_BANNER_MOCK_LOG: logPath,
    CAFE_BANNER_TIMEOUT_SCALE: "0.003",
    CAFE_BANNER_PROFILE_MYUNGLI: path.join(home, "myungli-profile"),
    CAFE_BANNER_PROFILE_SAVEJEONG: path.join(home, "savejeong-profile"),
    CAFE_BANNER_HEADLESS: "1",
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
  let store = null;
  try {
    store = JSON.parse(fs.readFileSync(path.join(home, "banner_mock_store.json"), "utf8"));
  } catch (e) {}
  const diag = listFiles(path.join(home, "logs"), "diag_banner_", ".json");
  const png = listFiles(path.join(home, "logs"), "err_banner_", ".png");
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", events, state, store, home, diag, png, logPath };
}

function countEvents(events, type) {
  return events.filter((e) => e.type === type).length;
}
function uploads(events) {
  return events.filter((e) => e.type === "uploadBanner");
}
function saves(events) {
  return events.filter((e) => e.type === "saveForm");
}
function tailOf(r) {
  return (r.stderr || "").slice(-500) + " | " + (r.stdout || "").slice(-800);
}
function formsOf(r, cafeId) {
  const c = r.store && r.store[String(cafeId)];
  return (c && c.forms) || [];
}

// ---------------- A. fresh myungli
{
  const home = freshHome("A");
  const r = runCase("A", { scenario: "fresh", args: ["--cafe", "myungli"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(uploads(r.events).length === 2, `배너 업로드 2건 (got ${uploads(r.events).length})`);
  assert(JSON.stringify(uploads(r.events).map((e) => e.fileName)) === JSON.stringify([WIDE, SQUARE]), "업로드 순서: 가로형 → 정사각");
  const forms = formsOf(r, "31837326");
  assert(forms.length === 1 && forms[0].title === FORM_TITLE, `글양식 "${FORM_TITLE}" 1개 저장`);
  assert(forms.length === 1 && forms[0].banners.length === 2, `배너 2개 저장 (got ${forms[0] ? forms[0].banners.length : 0})`);
  if (forms.length === 1) {
    const b = forms[0].banners;
    assert(b[0].fileName === WIDE && b[1].fileName === SQUARE, "저장된 파일명: wide → square");
    assert(b.every((x) => x.linkUrl === MY_URL), "두 배너 모두 myungli UTM 링크 정본과 글자까지 일치");
    assert(b.every((x) => x.altText === ALT), "두 배너 모두 대체 텍스트 정본과 글자까지 일치");
    assert(!JSON.stringify(b).includes("savejeongins"), "myungli 배너에 savejeongins URL 없음");
    assert(JSON.stringify(forms[0].menus) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9]), "적용 게시판 9개 전체 선택");
  }
  assert(countEvents(r.events, "fill") >= 4, "제목·URL·대체 텍스트 입력 이벤트");
  assert(home && fs.existsSync(path.join(home, "myungli-profile")), "myungli 프로필 사용");
  const launch = r.events.find((e) => e.type === "launch");
  assert(!!launch && launch.profile.endsWith("myungli-profile"), "launch 프로필 = myungli-profile");
  assert(r.stdout.includes("via=studio-article-form"), "진입 경로 = studio-article-form (실측 글양식 배너)");
  assert(r.state && r.state.cafes && r.state.cafes.moneysidejobnote && r.state.cafes.moneysidejobnote.bannerSetup && r.state.cafes.moneysidejobnote.bannerSetup.status === "done", "state.bannerSetup.status = done");
  assert(r.state.cafes.moneysidejobnote.bannerSetup.formTitle === FORM_TITLE && r.state.cafes.moneysidejobnote.bannerSetup.linkUrl === MY_URL, "state 에 양식 제목·URL 기록");
  assert((r.state.cafes.moneysidejobnote.bannerSetup.appliedBoards || []).length === 9, "state appliedBoards 9개");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
  assert(/SUMMARY/.test(r.stdout) && r.stdout.includes("myungli: OK"), "요약 출력 OK");

  // ---------------- A2. rerun (idempotent)
  const r2 = runCase("A2", { scenario: "fresh", args: ["--cafe", "myungli"], home });
  assert(r2.status === 0, `재실행 exit 0 (got ${r2.status}) ${r2.status !== 0 ? tailOf(r2) : ""}`);
  assert(uploads(r2.events).length === 0, `재실행 업로드 0건 (got ${uploads(r2.events).length})`);
  assert(saves(r2.events).length === 0, `재실행 저장 0건 (got ${saves(r2.events).length})`);
  const forms2 = formsOf(r2, "31837326");
  assert(forms2.length === 1 && forms2[0].banners.length === 2, "재실행 후에도 배너 2개 그대로(중복 0)");
  assert(/existing=2/.test(r2.stdout), "요약에 existing=2 (이미 등록됨)");
}

// ---------------- B. savejeong
{
  const home = freshHome("B");
  const r = runCase("B", { scenario: "fresh", args: ["--cafe", "savejeong"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(uploads(r.events).length === 2, "savejeong 배너 2건 업로드");
  const forms = formsOf(r, "31837305");
  assert(forms.length === 1 && forms[0].banners.length === 2, "savejeong 글양식·배너 2개 저장");
  if (forms.length === 1) {
    assert(forms[0].banners.every((b) => b.linkUrl === SJ_URL), "두 배너 모두 savejeongins UTM 링크 정본 일치");
    assert(forms[0].banners.every((b) => b.altText === ALT), "대체 텍스트 정본 일치");
    assert(!JSON.stringify(forms[0].banners).includes("moneysidejobnote"), "savejeong 배너에 moneysidejobnote URL 없음");
    assert(forms[0].menus.length === 8, `savejeong 적용 게시판 8개 (got ${forms[0].menus.length})`);
  }
  const launch = r.events.find((e) => e.type === "launch");
  assert(!!launch && launch.profile.endsWith("savejeong-profile"), "launch 프로필 = savejeong-profile");
  assert(r.state && r.state.cafes && r.state.cafes.savejeongins && r.state.cafes.savejeongins.bannerSetup.status === "done", "state.cafes.savejeongins.bannerSetup.status = done");
}

// ---------------- C. all
{
  const home = freshHome("C");
  const r = runCase("C", { scenario: "fresh", args: ["--cafe", "all"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(uploads(r.events).length === 4, `두 카페 총 4장 업로드 (got ${uploads(r.events).length})`);
  const launches = r.events.filter((e) => e.type === "launch").map((e) => e.profile);
  assert(launches.length === 2 && launches[0].endsWith("myungli-profile") && launches[1].endsWith("savejeong-profile"), "프로필 2개 각각 사용");
  const my = formsOf(r, "31837326");
  const sj = formsOf(r, "31837305");
  assert(my.length === 1 && my[0].banners.every((b) => b.linkUrl === MY_URL), "myungli 카페 URL 분리");
  assert(sj.length === 1 && sj[0].banners.every((b) => b.linkUrl === SJ_URL), "savejeong 카페 URL 분리");
  assert(saves(r.events).length === 2, "카페별 저장 2건");
}

// ---------------- D. dry-run
{
  const home = freshHome("D");
  const r = runCase("D", { scenario: "fresh", args: ["--cafe", "myungli", "--dry-run"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(uploads(r.events).length === 0 && saves(r.events).length === 0, "--dry-run: 업로드/저장 0");
  assert(countEvents(r.events, "toggleBanner") === 0 && countEvents(r.events, "openBannerDialog") === 0, "--dry-run: 대화상자 열기·스위치 조작 없음");
  assert(!r.state || !r.state.cafes || !r.state.cafes.moneysidejobnote || !r.state.cafes.moneysidejobnote.bannerSetup, "--dry-run: state 에 완료 기록 없음");
  assert(r.stdout.includes("dry-run") && r.stdout.includes("myungli: OK"), "요약에 dry-run 표시");
  assert(r.diag.length === 0, "--dry-run 성공 시 진단 파일 없음");
}

// ---------------- E. noform
{
  const home = freshHome("E");
  const r = runCase("E", { scenario: "noform", args: ["--cafe", "myungli"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && /diag_banner_moneysidejobnote_\d{8}-\d{6}\.json$/.test(r.diag[0]), "logs/diag_banner_<slug>_<ts>.json 생성");
  assert(r.png.length === 1 && /err_banner_moneysidejobnote_\d{8}-\d{6}\.png$/.test(r.png[0]), "logs/err_banner_<slug>_<ts>.png 생성");
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  } catch (e) {}
  assert(!!d && d.cafe && d.cafe.slug === "moneysidejobnote", "diag.cafe.slug 기록");
  const EXPECTED_CANDS = SETUP_MOD.bannerCandidates("31837326", "moneysidejobnote").length;
  assert(!!d && d.info && Array.isArray(d.info.tried) && d.info.tried.length === EXPECTED_CANDS, `diag.info.tried ${EXPECTED_CANDS}개 후보 기록 (got ${d && d.info && d.info.tried ? d.info.tried.length : "-"})`);
  const vias = (d && d.info && d.info.tried ? d.info.tried : []).map((t) => t.via);
  assert(vias.includes("studio-article-form") && vias.includes("studio-decorate-banner") && vias.includes("legacy-manage-layout") && vias.includes("legacy-manage-skin") && vias.includes("legacy-manage-widget"), "후보 경로(Studio decorate·ManageLayout·ManageSkin·ManageWidget) 모두 시도 기록");
  assert(!!d && typeof d.textSample === "string" && Array.isArray(d.clickables) && Array.isArray(d.inputs), "diag 에 화면 스냅샷 기록");
  assert(uploads(r.events).length === 0 && saves(r.events).length === 0, "가짜 성공 없음 (업로드/저장 0)");
  assert(!r.state || !r.state.cafes || !r.state.cafes.moneysidejobnote || !r.state.cafes.moneysidejobnote.bannerSetup || r.state.cafes.moneysidejobnote.bannerSetup.status !== "done", "state 에 done 기록 없음");
}

// ---------------- F. nosave
{
  const home = freshHome("F");
  const r = runCase("F", { scenario: "nosave", args: ["--cafe", "myungli"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.stdout.includes("'저장하기' 버튼을 찾지 못했습니다") || r.stdout.includes("저장하기"), "저장하기 버튼 못 찾음 메시지");
  assert(saves(r.events).length === 0, "저장 0건");
  assert(r.state && r.state.cafes.moneysidejobnote.bannerSetup && r.state.cafes.moneysidejobnote.bannerSetup.status === "failed", "state status failed 기록");
}

// ---------------- G. savefail
{
  const home = freshHome("G");
  const r = runCase("G", { scenario: "savefail", args: ["--cafe", "myungli"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(countEvents(r.events, "saveFail") === 1 && countEvents(r.events, "saveForm") === 0, "저장 실패 알림 1건 · 저장 0건");
  assert(formsOf(r, "31837326").length === 0, "store 에 저장 안 됨(가짜 성공 없음)");
  assert(r.stdout.includes("FAILED code=7") || r.stdout.includes("FAILED"), "요약 FAILED 표시");
  assert(r.state && r.state.cafes.moneysidejobnote.bannerSetup.status === "failed", "state status failed");
}

// ---------------- H. phonysuccess
{
  const home = freshHome("H");
  const r = runCase("H", { scenario: "phonysuccess", args: ["--cafe", "myungli"], home });
  assert(r.status === 8, `exit 8 (got ${r.status}) ${r.status !== 8 ? tailOf(r) : ""}`);
  assert(countEvents(r.events, "savePhonySuccess") === 1 && countEvents(r.events, "saveForm") === 0, "성공 알림만 뜨고 저장 안 됨");
  assert(formsOf(r, "31837326").length === 0, "store 에 글양식 없음");
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.state && r.state.cafes.moneysidejobnote.bannerSetup && r.state.cafes.moneysidejobnote.bannerSetup.status === "unverified", "state status unverified 기록");
  assert(!r.stdout.includes("myungli: OK"), "OK 요약으로 오보하지 않음");
}

// ---------------- I. nologin
{
  const home = freshHome("I");
  const r = runCase("I", { scenario: "nologin", args: ["--cafe", "myungli"], home });
  assert(r.status === 2, `exit 2 (got ${r.status})`);
  assert(r.png.length <= 1, "로그인 단계 실패 시 업로드/저장 없음(진단은 남을 수 있음)");
  assert(countEvents(r.events, "goto") === 0, "로그인 없으면 페이지 이동 안 함");
  assert(r.stdout.includes("LOGIN_REQUIRED"), "LOGIN_REQUIRED 메시지");
}

// ---------------- J. loginredirect
{
  const home = freshHome("J");
  const r = runCase("J", { scenario: "loginredirect", args: ["--cafe", "myungli"], home });
  assert(r.status === 2, `exit 2 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "로그인 리다이렉트 시 진단 저장");
  assert(uploads(r.events).length === 0, "업로드 0건");
}

// ---------------- K. nofile
{
  const home = freshHome("K");
  const r = runCase("K", { scenario: "nofile", args: ["--cafe", "myungli"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(uploads(r.events).length === 0, "업로드 0건");
  assert(r.stdout.includes("파일 입력") || r.stdout.includes("file-input"), "파일 입력 못 찾음 메시지");
}

// ---------------- L. nourl
{
  const home = freshHome("L");
  const r = runCase("L", { scenario: "nourl", args: ["--cafe", "myungli"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.stdout.includes("URL") || r.stdout.includes("url-input"), "URL 입력칸 못 찾음 메시지");
  assert(saves(r.events).length === 0, "저장 0건");
}

// ---------------- M. uploadfail
{
  const home = freshHome("M");
  const r = runCase("M", { scenario: "uploadfail", args: ["--cafe", "myungli"], home });
  assert(r.status === 7, `exit 7 (got ${r.status}) ${r.status !== 7 ? tailOf(r) : ""}`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(countEvents(r.events, "uploadFail") === 1 && uploads(r.events).length === 0, "업로드 실패 1건 · 업로드 성공 0건");
  assert(saves(r.events).length === 0, "저장 0건");
}

// ---------------- N. nobanner
{
  const home = freshHome("N");
  const r = runCase("N", { scenario: "nobanner", args: ["--cafe", "myungli"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  assert(r.stdout.includes("배너") && (r.stdout.includes("스위치") || r.stdout.includes("banner-switch")), "배너 스위치 못 찾음 메시지");
  assert(uploads(r.events).length === 0, "업로드 0건");
}

// ---------------- O. partial
{
  const home = freshHome("O");
  const r = runCase("O", { scenario: "partial", args: ["--cafe", "myungli"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(uploads(r.events).length === 1 && uploads(r.events)[0].fileName === SQUARE, "누락된 정사각 1장만 업로드");
  assert(saves(r.events).length === 1, "저장 1건");
  const forms = formsOf(r, "31837326");
  assert(forms.length === 1 && forms[0].banners.length === 2, "배너 2장으로 저장");
  if (forms.length === 1) {
    assert(forms[0].banners.map((b) => b.fileName).join(",") === [WIDE, SQUARE].join(","), "기존 wide 유지 + square 추가");
    assert(forms[0].banners.every((b) => b.linkUrl === MY_URL && b.altText === ALT), "링크·alt 정본 유지");
  }
  assert(/existing=1/.test(r.stdout) && /added=1/.test(r.stdout), "요약 existing=1 added=1");
}

// ---------------- P. legacyform
{
  const home = freshHome("P");
  const r = runCase("P", { scenario: "legacyform", args: ["--cafe", "myungli"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(r.stdout.includes("via=legacy-manage-layout"), "진입 경로 = legacy-manage-layout (후보 탐색 폴백)");
  assert(countEvents(r.events, "uploadGeneric") === 2 && countEvents(r.events, "genericSave") === 2, "일반 배너 폼 업로드·저장 2건");
  const gen = (r.store && r.store["31837326"] && r.store["31837326"].generic) || [];
  assert(gen.length === 2, "일반 배너 폼 저장 2건");
  assert(gen.every((g) => g.linkUrl === MY_URL && g.altText === ALT), "일반 배너 폼에도 UTM 링크·alt 정본 기록");
  assert(JSON.stringify(gen.map((g) => g.fileName)) === JSON.stringify([WIDE, SQUARE]), "파일명 wide → square");
  assert(r.state && r.state.cafes.moneysidejobnote.bannerSetup.status === "done", "state bannerSetup done");
  assert(r.state.cafes.moneysidejobnote.bannerSetup.via === "legacy-manage-layout", "state via 기록");
}

// ---------------- Q. selftest
{
  const env = { ...process.env };
  const r = spawnSync(process.execPath, [SCRIPT, "--selftest"], { env, encoding: "utf8", timeout: 60000 });
  assert(r.status === 0, `--selftest exit 0 (got ${r.status})`);
  assert(/SELFTEST OK/.test(r.stdout || ""), "--selftest OK 출력");
}

// ---------------- R. diagslow (실측 진단 재현 — 목록 로딩 지연)
{
  const home = freshHome("R");
  const r = runCase("R", { scenario: "diagslow", args: ["--cafe", "savejeong"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(uploads(r.events).length === 2, `로딩 지연 후 배너 2장 업로드 (got ${uploads(r.events).length})`);
  assert(r.stdout.includes("via=studio-article-form ") || r.stdout.includes("via=studio-article-form ") || r.stdout.includes("via=studio-article-form"), "1순위 글양식 목록에서 진입(via=studio-article-form)");
  assert(!r.stdout.includes("via=studio-article-form-new"), "편집 직접 URL 폴백은 쓰지 않음");
  assert(/대기 후 판별: article-form-list/.test(r.stdout), "1차 스캔이 크롬만(loading)이어도 결정 상태까지 대기해 article-form-list 판별");
  const forms = formsOf(r, "31837305");
  assert(forms.length === 1 && forms[0].title === FORM_TITLE && forms[0].banners.length === 2, "savejeong 글양식 1개·배너 2개 저장");
  if (forms.length === 1) {
    assert(forms[0].banners.every((b) => b.linkUrl === SJ_URL && b.altText === ALT), "UTM 링크·alt 정본");
    assert(forms[0].menus.length === 8, `적용 게시판 8개 (got ${forms[0].menus.length})`);
  }
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- S. diagstuck (영구 사이드바 링크만 → exit 7, 진단 구조 회귀)
{
  const home = freshHome("S");
  const r = runCase("S", { scenario: "diagstuck", args: ["--cafe", "savejeong"], home });
  assert(r.status === 7, `exit 7 (got ${r.status})`);
  assert(r.diag.length === 1 && r.png.length === 1, "diag/png 생성");
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(r.diag[0], "utf8"));
  } catch (e) {}
  const fx = JSON.parse(fs.readFileSync(DIAG_FIXTURE, "utf8"));
  assert(!!d && JSON.stringify(Object.keys(d)) === JSON.stringify(Object.keys(fx)), "진단 JSON 최상위 키 = 실측 진단과 동일");
  assert(!!d && d.info && d.info.code === 7 && d.info.stage === "discover", "info.code=7 · stage=discover");
  const t0 = d && d.info && d.info.tried ? d.info.tried[0] : null;
  assert(!!t0 && t0.via === "studio-article-form" && t0.status === "links", `tried[0] studio-article-form=links (got ${t0 && t0.status})`);
  assert(!!t0 && t0.finalUrl === "https://studio.cafe.naver.com/@31837305/article/form?tab=general", `리다이렉트 최종 URL 에 ?tab=general (got ${t0 && t0.finalUrl})`);
  const t1 = d && d.info && d.info.tried ? d.info.tried[1] : null;
  assert(!!t1 && t1.via === "studio-article-form-new" && t1.status === "links", `tried[1] studio-article-form-new=links (got ${t1 && t1.status})`);
  assert(!!d && /studio-article-form=links, studio-article-form-new=links/.test(d.info.error), "오류 메시지에 두 Studio 후보의 links 상태 기록");
  const vias = (d && d.info && d.info.tried ? d.info.tried : []).map((t) => t.via);
  for (const v of ["link:글양식", "link:스킨", "link:타이틀", "link:카페 대문", "link:지난 카페 대문"]) {
    assert(vias.includes(v), `실측 진단과 동일한 후보 시도: ${v}`);
  }
  assert(!!d && Array.isArray(d.clickables) && typeof d.textSample === "string", "진단 스냅샷(textSample·clickables 배열) 기록");
  assert(uploads(r.events).length === 0 && saves(r.events).length === 0, "가짜 성공 없음(업로드/저장 0)");
}

// ---------------- T. onlynew (목록이 안 열릴 때 편집 직접 URL 폴백)
{
  const home = freshHome("T");
  const r = runCase("T", { scenario: "onlynew", args: ["--cafe", "savejeong"], home });
  assert(r.status === 0, `exit 0 (got ${r.status}) ${r.status !== 0 ? tailOf(r) : ""}`);
  assert(r.stdout.includes("via=studio-article-form-new"), "폴백 경로 = studio-article-form-new");
  assert(r.events.some((e) => e.type === "formEditNewOpen"), "?tab=general&formId=new 편집 화면 직접 진입");
  assert(uploads(r.events).length === 2, `배너 2장 업로드 (got ${uploads(r.events).length})`);
  const forms = formsOf(r, "31837305");
  assert(forms.length === 1 && forms[0].banners.length === 2, "글양식 1개·배너 2개 저장");
  if (forms.length === 1) assert(forms[0].banners.every((b) => b.linkUrl === SJ_URL && b.altText === ALT), "UTM 링크·alt 정본");
  assert(r.state && r.state.cafes.savejeongins.bannerSetup.via === "studio-article-form-new", "state via 기록");
  assert(r.diag.length === 0 && r.png.length === 0, "성공 시 진단 파일 없음");
}

// ---------------- U. 실측 진단 JSON(fixture) 자체 회귀
{
  const fx = JSON.parse(fs.readFileSync(DIAG_FIXTURE, "utf8"));
  assert(JSON.stringify(Object.keys(fx)) === JSON.stringify(["at", "cafe", "home", "statePath", "url", "title", "shot", "info", "textSample", "clickables", "inputs", "fileInputs", "dialogs", "rows", "images"]), "fixture 최상위 키 = 실측 진단 구조");
  assert(fx.cafe.slug === "savejeongins" && fx.info.code === 7 && fx.info.stage === "discover", "fixture 카페·코드·단계");
  const fxT0 = fx.info.tried[0];
  assert(fxT0.via === "studio-article-form" && fxT0.status === "links" && fxT0.finalUrl === "https://studio.cafe.naver.com/@31837305/article/form?tab=general", "실측: studio-article-form 은 ?tab=general 까지 진입했지만 links 로 판정");
  assert(fx.info.tried.filter((t) => t.status === "links").length >= 4, "실측: links 판정 후보 4개 이상");
  const snap = { url: fx.url, title: fx.title, text: fx.textSample, clickables: fx.clickables, inputs: fx.inputs, fileInputs: fx.fileInputs, dialogs: fx.dialogs, rows: fx.rows, images: fx.images };
  const cls = SETUP_MOD.classifyBannerPage(snap);
  assert(cls.status === "links" && !SETUP_MOD.isDecisiveStatus(cls.status), "실측 진단 최종 페이지 스냅샷 → links(결정 상태 아님)");
  const cands = SETUP_MOD.bannerCandidates("31837305", "savejeongins");
  assert(cands[0].via === "studio-article-form" && cands[0].url === "https://studio.cafe.naver.com/@31837305/article/form", "후보 1순위 = 글양식 목록");
  assert(cands[1].via === "studio-article-form-new" && cands[1].url === "https://studio.cafe.naver.com/@31837305/article/form?tab=general&formId=new", "후보 2순위 = 글양식 편집 직접 URL");
  assert(SETUP_MOD.candidateDwellMs("studio-article-form") >= 15000 && SETUP_MOD.candidateDwellMs("legacy-manage-layout") < 15000, "글양식 후보 대기 시간 > 레거시 후보 대기 시간");
}

// ---------------- report
console.log("=== cafe_banner_setup.mjs mock test ===");
for (const l of results) console.log(l);
console.log(`\n${failures === 0 ? "MOCK TEST OK (A~U 전체 통과)" : "MOCK TEST FAILED"} — PASS ${results.filter((l) => l.includes("PASS")).length} / FAIL ${failures}`);
process.exit(failures === 0 ? 0 : 1);
