// tools/mock_browser.mjs
// cafe_setup.mjs 의 Playwright 흐름을 실제 브라우저/네이버 없이 검증하는 mock 모듈.
// 사용(테스트에서만): CAFE_SETUP_MOCK_BROWSER=<이 파일> CAFE_SETUP_MOCK_SCENARIO=existing|notexists|captcha
//
// 시나리오:
//   existing  — 카페가 이미 존재 → 바로 초기 글 등록(재실행 시 전부 skip)
//   notexists — 카페 없음 → 개설 폼 자동 입력 확인 → (mock 사람이 만들기 완료) → 초기 글 등록
//   captcha   — 글쓰기 화면에 캡차 문구 → 즉시 exit 6
//   manualform — 카페 만들기 화면에 폼이 안 떠도 exit 7로 죽지 않고 수동 안내 후 개설 감지 → 글 5편

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");

const SCENARIO = process.env.CAFE_SETUP_MOCK_SCENARIO || "existing";
const SLUG = process.env.CAFE_SETUP_MOCK_SLUG || "moneysidejobnote";
const LOG_PATH = process.env.CAFE_SETUP_MOCK_LOG || "";
const DATA_PATH = process.env.CAFE_SETUP_MOCK_DATA || path.join(PACK_ROOT, "data", SLUG + ".json");

let data = null;
try {
  data = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
} catch (e) {}
const BOARDS =
  process.env.CAFE_SETUP_MOCK_DEFAULT_BOARD_ONLY === "1"
    ? [{ name: "자유게시판" }]
    : (data && data.boards) || [{ name: "자유게시판" }];

const CAFE_ID = "555000111";

// 2026-12-23 실제 savejeongins 글쓰기 화면의 페이지 전체 innerText (625자 / 공백 제외 450자) —
// diag_body_savejeongins_notice_20261223-152457.json 의 textSample 그대로.
// CAFE_SETUP_MOCK_SE_ONE=1 이면 이 텍스트가 document.body.innerText 로 읽힌다(이전 코드가 이걸 본문으로 읽어 450/1,339 실패).
const SE_ONE_PAGE_TEXT =
  "NAVER\n카페홈\n이웃\n가입카페 \n새글 \n내소식 \n채팅 \n사용자 링크\n세픽기획\n내정보 보기\n네이버톡 새 창 알림\n서비스 더보기\n알면 아끼는 보험·청구 노트\nhttps://cafe.naver.com/savejeongins\n카페 글쓰기\n임시등록 0등록\n자유게시판\n말머리 선택\n사진\n사진 추가\nMYBOX\nMYBOX 추가\n동영상\n동영상 추가\n스티커\n스티커 추가\n인용구 추가\n인용구 선택\n인용구 선택\n인용구\n구분선 추가\n구분선 선택\n구분선 선택\n구분선\n파일\n파일 추가\n링크\n링크 추가\n장소\n장소 추가\n글감\n글감 검색 열기\n투표\n투표첨부\n일정\n일정첨부\n표\n표 추가\n소스코드\n소스코드 추가\n수식\n수식 추가\n본문\n문단 서식 변경\n기본서체\n서체 변경\n15\n글자 크기 변경\n굵게\n굵기 적용\n기울이기\n기울이기 적용\n밑줄\n밑줄 적용\n취소선\n취소선 적용\n글자색\n글자색 변경\n배경색\n글자 배경색 변경\n정렬\n정렬 열기\n줄간격\n줄간격 열기\n특수문자\n특수문자 열기\n링크\n링크 입력 열기\n\n내용을 입력해주세요\n\n전체 글감\n카테고리 열기\n닫기\n본문 컴포넌트 빈 줄\n작성글 공지 등록 및 공개여부 설정\n공지로 등록\n공개 설정\n\n멤버공개\n\n검색 · 네이버 서비스 공개\n\n댓글 허용\n카페 · 블로그 스크랩 허용\n복사 · 저장 허용\n자동출처 사용\nCCL 사용";
const CREATE_URL = "https://cafe.naver.com/ca-fe/home/create";
const WRITE_RE = /https:\/\/cafe\.naver\.com\/ca-fe\/cafes\/(\d+)\/menus\/(\d+)\/articles\/write/;

function emit(ev) {
  if (!LOG_PATH) return;
  try {
    fs.appendFileSync(LOG_PATH, JSON.stringify(ev) + "\n", "utf8");
  } catch (e) {}
}

// CAFE_SETUP_MOCK_BODY_ZWSP=1: 실제 SmartEditor ONE innerText 처럼 문단 앞뒤에 \u200b 를 끼우고
// 줄바꿈을 \r\n 으로 바꿔 본문 길이를 부풀린다(1,339자 → ~1,377자). 본문 검증 오탐 수정 회귀 테스트용.
function editorInnerText(s) {
  const raw = String(s || "");
  if (process.env.CAFE_SETUP_MOCK_BODY_ZWSP !== "1") return raw;
  return "\u200b" + raw.split("\n").map((l) => (l ? "\u200b" + l : l)).join("\r\n") + "\u200b\u200b";
}

const sim = {
  scenario: SCENARIO,
  exists: SCENARIO !== "notexists" && SCENARIO !== "manualform",
  mode: "blank", // blank | cafe | create | write | article
  articleId: 7000,
  creationPolls: 0,
  parentTheme: "",
  childTheme: "",
  openTypeText: process.env.CAFE_SETUP_MOCK_OPENTYPE_INITIAL || "공개(바로 가입)",
  childThemesPending: 0,
  openSelect: null, // parent | child | openType
  prefillDone: false,
  titleValue: "",
  editorText: "",
  clipboard: "",
  focus: "",
  captcha: SCENARIO === "captcha",
  // CAFE_SETUP_MOCK_SE_ONE=1: 실제 savejeongins 글쓰기 화면(SmartEditor ONE) 구조를 흉내낸다.
  //  - 페이지 전체 innerText = SE_ONE_PAGE_TEXT(625자/공백제외 450자, GNB·툴바·placeholder·a11y)
  //  - 본문은 .se-main-container .se-component.se-text .se-text-paragraph 뿐(빈 상태엔 그 안에 .se-placeholder)
  //  - 앞에 잘못된 contenteditable 함정(se-component-content[contenteditable=true])을 둔다
  // CAFE_SETUP_MOCK_SE_ONE_FAIL=1: 문단 innerText 가 항상 빈 문자열 → 본문 확인 실패(diag 검증용)
  seOne: process.env.CAFE_SETUP_MOCK_SE_ONE === "1",
  seOneFail: process.env.CAFE_SETUP_MOCK_SE_ONE_FAIL === "1",
  published: [],
  currentMenuId: null,
  currentUrl: "",
  version: 0,
};

// SmartEditor ONE 문단의 부모 체인(가깝습니다→루트). mock 셀렉터의 자손 결합자(.a .b) 매칭용.
const SE_ONE_PARA_PARENTS = [
  { tag: "div", attrs: { class: "se-module se-module-text" } },
  { tag: "div", attrs: { class: "se-section se-section-text se-layout-normal" } },
  { tag: "div", attrs: { class: "se-component-content" } },
  { tag: "div", attrs: { class: "se-component se-text se-l-default" } },
  { tag: "div", attrs: { class: "se-main-container" } },
];
const SE_ONE_PLACEHOLDER_PARENTS = [{ tag: "p", attrs: { class: "se-text-paragraph se-text-paragraph-align-left" } }, ...SE_ONE_PARA_PARENTS];

// ---- 아주 작은 가짜 DOM ------------------------------------------------

const el = (tag, props = {}) => ({
  tag,
  attrs: {},
  text: "",
  value: "",
  visible: true,
  ...props,
  attrs: { ...(props.attrs || {}) },
});

function menuElements() {
  return BOARDS.map((b, i) =>
    el("a", {
      href: `/ca-fe/cafes/${CAFE_ID}/menus/${3000 + i}`,
      attrs: { href: `/ca-fe/cafes/${CAFE_ID}/menus/${3000 + i}` },
      text: b.name,
      menuId: String(3000 + i),
    })
  );
}

function optionElements() {
  let texts = [];
  // 2026-12-23 실제 네이버 테마 API 이름 그대로: 경제/금융 → [증권, 보험, 재테크, 부동산, ...]
  if (sim.openSelect === "parent") texts = ["경제/금융", "생활", "건강/다이어트", "취미"];
  else if (sim.openSelect === "child") {
    // 소분류는 대분류를 고른 뒤 API 로딩이 끝나야 붙는다(그동안 disabled) → CAFE_SETUP_MOCK_CHILD_DELAY 폴링 수만큼 지연
    if (sim.childThemesPending > 0) texts = [];
    else if (sim.parentTheme === "경제/금융") texts = ["증권", "보험", "재테크", "부동산"];
    else if (sim.parentTheme === "생활") texts = ["맛집", "요리", "인테리어", "생활정보"];
    else if (sim.parentTheme === "건강/다이어트") texts = ["운동", "다이어트", "질병/증상"];
    else texts = ["기타"];
  } else if (sim.openSelect === "openType") {
    // 실제 사이트 DOM: li[role=option] 안에 .option_text(라벨) + .option_description 이 들어 있어 innerText 가 길다.
    return [
      ["공개 카페(바로 가입)", "누구나 바로 가입할 수 있습니다."],
      ["공개 카페(가입 승인)", "매니저 승인 후 가입할 수 있습니다."],
      ["비공개 카페(초대 승인)", "초대를 통해 가입할 수 있습니다."],
    ].map(([label, desc]) => el("li", { attrs: { role: "option" }, text: `${label} ${desc}`, visible: true, optionText: label }));
  }
  return texts.map((t) => el("li", { attrs: { role: "option" }, text: t, visible: true, optionText: t }));
}

function dom() {
  if (sim.mode === "cafe") return menuElements();
  if (sim.mode === "create") {
    // manualform: 폼 자동 탐색 실패(수동 개설 안내 폴백) 시나리오 — 화면에 아무 입력칸도 없음
    if (SCENARIO === "manualform") return [];
    const els = [
      el("input", { attrs: { id: "cafe-create-1-name", placeholder: "카페 이름을 입력해 주세요." }, name: true }),
      el("input", { attrs: { id: "cafe-create-1-url", placeholder: "카페 주소" }, url: true }),
      el("button", { attrs: { role: "combobox", "aria-label": "대분류" }, text: sim.parentTheme || "대분류 선택", trigger: "parent" }),
      el("button", { attrs: { role: "combobox", "aria-label": "소분류" }, text: sim.childTheme || "소분류 선택", trigger: "child" }),
      el("button", {
        attrs: { role: "combobox", "aria-labelledby": "cafe-create-1-open-type-label" },
        text: sim.openTypeText,
        trigger: "openType",
      }),
      el("button", { attrs: { type: "button" }, text: "만들기" }),
    ];
    if (sim.prefillName) els.push(el("div", { attrs: { id: "cafe-create-1-name-message" }, text: "사용 가능한 이름입니다." }));
    if (sim.prefillUrl) els.push(el("div", { attrs: { id: "cafe-create-1-url-message" }, text: "사용 가능한 주소입니다." }));
    const opts = optionElements();
    if (opts.length) els.push(...opts);
    return els;
  }
  if (sim.mode === "write") {
    const els = [el("textarea", { attrs: { placeholder: "제목을 입력해주세요" }, titleField: true })];
    if (sim.seOne) {
      els.push(
        el("div", { attrs: { class: "se-main-container" }, text: "" }),
        el("div", { attrs: { class: "se-component se-text se-l-default" }, text: "" }),
        // 함정: 이전 코드가 먼저 잡던 contenteditable(빈 innerText → 읽기 실패 시 document.body.innerText 450자로 폴백)
        el("div", { attrs: { class: "se-component-content", contenteditable: "true", role: "textbox" }, decoy: true, text: "" }),
        el("p", {
          attrs: { class: "se-text-paragraph se-text-paragraph-align-left" },
          editor: true,
          seOneParagraph: true,
          parents: SE_ONE_PARA_PARENTS,
          text: "",
        }),
        el("span", {
          attrs: { class: "se-placeholder", placeholder: "내용을 입력해주세요" },
          seOnePlaceholder: true,
          visible: !sim.editorText,
          text: "내용을 입력해주세요",
          parents: SE_ONE_PLACEHOLDER_PARENTS,
        })
      );
    } else {
      els.push(el("div", { attrs: { class: "se-component-content", contenteditable: "true", role: "textbox" }, editor: true }));
    }
    els.push(
      el("button", { attrs: { type: "button", role: "button" }, text: "등록", publish: true }),
      el("button", { attrs: { type: "button" }, text: "취소" })
    );
    return els;
  }
  if (sim.mode === "article") {
    return [el("div", { attrs: { class: "article-title" }, text: sim.titleValue })];
  }
  return [];
}

function attrOf(e, name) {
  if (name === "id") return e.attrs.id || "";
  if (name === "class") return e.attrs.class || "";
  if (name === "href") return e.href || e.attrs.href || "";
  if (name === "placeholder") return e.attrs.placeholder || "";
  if (name === "aria-label") return e.attrs["aria-label"] || "";
  if (name === "aria-labelledby") return e.attrs["aria-labelledby"] || "";
  if (name === "role") return e.attrs.role || "";
  if (name === "type") return e.attrs.type || "";
  return e.attrs[name] || "";
}

// 셀렉터를 최상위 구분자(,)로 나눈다 — []·"" 안의 문자는 구분자로 보지 않는다.
function splitTop(sel, sep) {
  const out = [];
  let cur = "", depth = 0, q = null;
  for (const ch of String(sel)) {
    if (q) {
      cur += ch;
      if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === "[") depth++;
    if (ch === "]") depth = Math.max(0, depth - 1);
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

// 자손 결합자(공백)로 나눈다: ".se-main-container .se-component.se-text .se-text-paragraph" → 3조각
function splitChain(sel) {
  const parts = [];
  let cur = "", depth = 0, q = null;
  for (const ch of String(sel).trim()) {
    if (q) {
      cur += ch;
      if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === "[") depth++;
    if (ch === "]") depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) {
      if (cur) {
        parts.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

// 조상 체인 매칭 — parents 는 가까운 순서. ancParts 순서(바깥→안쪽)대로 subsequence 로 찾는다.
function ancestorsMatch(e, ancParts) {
  const parents = e.parents || [];
  let idx = 0;
  for (let i = ancParts.length - 1; i >= 0; i--) {
    let found = false;
    while (idx < parents.length) {
      const p = parents[idx++];
      if (matchOne(p, ancParts[i])) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

function matchOne(e, sel) {
  let s = sel.trim();
  if (!s) return false;
  // :has-text("...")
  const hasT = s.match(/:has-text\((["'])(.*?)\1\)/);
  if (hasT) {
    s = s.replace(hasT[0], "");
    const t = (e.text || e.value || "").toLowerCase();
    if (!t.includes(hasT[2].toLowerCase())) return false;
  }
  // attr selectors
  const attrRe = /\[([a-zA-Z0-9_-]+)([*^$~|]?=)?(?:"([^"]*)"|'([^']*)'|([^\]]*))?\]/g;
  let m;
  while ((m = attrRe.exec(s))) {
    const name = m[1];
    const op = m[2] || "";
    const val = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5] || "";
    const actual = String(attrOf(e, name));
    if (!op) {
      if (actual === "") return false;
    } else if (op === "=") {
      if (actual !== val) return false;
    } else if (op === "*=") {
      if (!actual.includes(val)) return false;
    } else if (op === "$=") {
      if (!actual.endsWith(val)) return false;
    } else if (op === "^=") {
      if (!actual.startsWith(val)) return false;
    }
  }
  s = s.replace(attrRe, "");
  // classes
  const classes = (e.attrs.class || "").split(/\s+/).filter(Boolean);
  const classRe = /\.([a-zA-Z0-9_-]+)/g;
  while ((m = classRe.exec(s))) {
    if (!classes.includes(m[1])) return false;
  }
  s = s.replace(classRe, "").trim();
  // tag
  if (s) {
    const tag = s.toLowerCase();
    if (e.tag.toLowerCase() !== tag) return false;
  }
  return true;
}

function query(selector) {
  const groups = splitTop(selector, ",")
    .map((s) => s.trim())
    .filter(Boolean);
  const all = dom();
  const out = [];
  for (const group of groups) {
    const chain = splitChain(group);
    if (!chain.length) continue;
    const target = chain[chain.length - 1];
    const anc = chain.slice(0, -1);
    for (const e of all) {
      if (out.indexOf(e) >= 0) continue;
      if (!matchOne(e, target)) continue;
      if (anc.length && !ancestorsMatch(e, anc)) continue;
      out.push(e);
    }
  }
  return out;
}

class MockLocator {
  constructor(page, selector, elements, opts = {}) {
    this.page = page;
    this.selector = selector;
    this._els = elements;
    this._opts = opts;
  }
  _wrap(els) {
    return new MockLocator(this.page, this.selector, els, this._opts);
  }
  async count() {
    return this._els.length;
  }
  first() {
    return this._wrap(this._els.slice(0, 1));
  }
  nth(i) {
    return this._wrap(this._els.slice(i, i + 1));
  }
  filter(opts = {}) {
    let els = this._els;
    if (opts.hasText) {
      const needle = String(opts.hasText).toLowerCase();
      els = els.filter((e) => (e.text || e.value || "").toLowerCase().includes(needle));
    }
    return this._wrap(els);
  }
  async all() {
    return this._els.map((e) => this._wrap([e]));
  }
  async isVisible() {
    return this._els.length > 0 && this._els[0].visible !== false;
  }
  async innerText() {
    if (!this._els.length) throw new Error("mock: no element for innerText " + this.selector);
    const e = this._els[0];
    if (e.seOneParagraph) {
      if (sim.seOneFail) return "";
      // 빈 본문에서는 실제 화면처럼 placeholder + 스크린리더 안내가 문단 안에 보인다(본문 내용이 아님)
      if (!sim.editorText) return "내용을 입력해주세요\n본문 컴포넌트 빈 줄";
      return editorInnerText(sim.editorText);
    }
    if (e.editor) return editorInnerText(sim.editorText);
    if (e.titleField) return String(sim.titleValue || "");
    return String(e.text !== undefined ? e.text : e.value || "");
  }
  async scrollIntoViewIfNeeded() {
    return;
  }
  async textContent() {
    return this.innerText();
  }
  async inputValue() {
    const e = this._els[0];
    if (e.titleField) return String(sim.titleValue || "");
    return String(e.value || "");
  }
  async getAttribute(name) {
    if (!this._els.length) return null;
    const e = this._els[0];
    // 소분류 콤보박스는 대분류 선택 직후 API 로딩이 끝날 때까지 disabled 상태 (폴링할 때마다 하나씩 줄어든다)
    if (name === "disabled" && e.trigger === "child") {
      if (sim.childThemesPending > 0) {
        sim.childThemesPending--;
        emit({ type: "child-disabled-poll", remaining: sim.childThemesPending });
        return "";
      }
      return null;
    }
    const v = attrOf(e, name);
    return v === "" ? null : v;
  }
  async isChecked() {
    return false;
  }
  async fill(value) {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for fill " + this.selector);
    e.value = String(value);
    if (e.name) {
      sim.prefillName = String(value);
      emit({ type: "fill", field: "name", value: String(value) });
    } else if (e.url) {
      sim.prefillUrl = String(value);
      emit({ type: "fill", field: "url", value: String(value) });
    } else if (e.titleField) {
      sim.titleValue = String(value);
      emit({ type: "fill", field: "title", value: String(value) });
    }
    if (sim.prefillName && sim.prefillUrl) sim.prefillDone = true;
  }
  async click() {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for click " + this.selector);
    if (e.trigger === "parent") {
      sim.openSelect = "parent";
      emit({ type: "click", target: "theme-parent-trigger" });
    } else if (e.trigger === "child") {
      sim.openSelect = "child";
      emit({ type: "click", target: "theme-child-trigger" });
    } else if (e.trigger === "openType") {
      sim.openSelect = "openType";
      emit({ type: "click", target: "opentype-trigger" });
    } else if (e.attrs.role === "option") {
      if (sim.openSelect === "parent") {
        sim.parentTheme = e.optionText;
        sim.childTheme = "";
        sim.childThemesPending = Number(process.env.CAFE_SETUP_MOCK_CHILD_DELAY || 0);
      } else if (sim.openSelect === "child") sim.childTheme = e.optionText;
      else if (sim.openSelect === "openType") sim.openTypeText = e.optionText;
      emit({ type: "option", select: sim.openSelect, value: e.optionText });
      sim.openSelect = null;
    } else if (e.publish) {
      if (sim.mode !== "write") return;
      if (sim.captcha) {
        emit({ type: "publish", blocked: "captcha" });
        return;
      }
      const artId = ++sim.articleId;
      sim.published.push({ articleId: artId, menuId: sim.currentMenuId, title: sim.titleValue, body: sim.editorText });
      emit({ type: "publish", articleId: artId, menuId: sim.currentMenuId, title: sim.titleValue, bodyLen: sim.editorText.length, bodyHead: sim.editorText.slice(0, 40) });
      sim.mode = "article";
      sim.currentUrl = `https://cafe.naver.com/${SLUG}?iframe_url=/ArticleRead.nhn?clubid=${CAFE_ID}&articleid=${artId}`;
      this.page._currentUrl = sim.currentUrl;
    } else if (e.editor) {
      sim.focus = "body";
    } else if (e.titleField) {
      sim.focus = "title";
    } else {
      emit({ type: "click", target: e.text || e.attrs.id || e.tag });
    }
  }
  async waitFor() {
    return;
  }
  locator(sub) {
    // frame.locator 와 동일 (mock 페이지는 frame=page)
    return this.page.locator(sub);
  }
  async evaluate(fn, arg) {
    return this.page.evaluate(fn, arg);
  }
}

class MockPage {
  constructor() {
    this._dialogHandlers = [];
    this.sim = sim;
    this._currentUrl = "about:blank";
    this.sim.mode = "blank";
  }
  setDefaultTimeout() {}
  on(event, cb) {
    if (event === "dialog") this._dialogHandlers.push(cb);
  }
  frames() {
    return [this];
  }
  url() {
    if (sim.mode === "create" && (sim.prefillDone || SCENARIO === "manualform")) {
      sim.creationPolls++;
      if (sim.creationPolls >= (SCENARIO === "manualform" ? 8 : 2)) {
        // 사람이 만들기를 완료했다고 가정
        sim.exists = true;
        sim.mode = "cafe";
        this._currentUrl = `https://cafe.naver.com/${SLUG}`;
        emit({ type: "human-create-complete" });
      }
    }
    return this._currentUrl;
  }
  async title() {
    if (sim.mode === "cafe") return (data && data.name) || "네이버 카페";
    if (sim.mode === "create") return "카페 만들기 : 네이버 카페";
    if (sim.mode === "write") return "카페 글쓰기 : 네이버 카페";
    return "네이버 카페";
  }
  async goto(url) {
    this._currentUrl = String(url);
    emit({ type: "goto", url: String(url) });
    if (/\/ca-fe\/(home\/)?create/.test(url)) {
      sim.mode = "create";
      sim.openSelect = null;
      return { status: () => 200 };
    }
    const w = String(url).match(WRITE_RE);
    if (w) {
      sim.currentMenuId = w[2];
      sim.mode = "write";
      sim.titleValue = "";
      sim.editorText = "";
      sim.focus = "";
      return { status: () => 200 };
    }
    const slugRe = new RegExp("^https://cafe\\.naver\\.com/" + SLUG + "/?(\\?.*)?$");
    if (slugRe.test(String(url)) || /cafe\.naver\.com\/f-e\/cafes\/\d+/.test(String(url))) {
      if (sim.exists) {
        sim.mode = "cafe";
        this._currentUrl = `https://cafe.naver.com/f-e/cafes/${CAFE_ID}`;
        return { status: () => 200 };
      }
      sim.mode = "blank";
      return { status: () => 404 };
    }
    return { status: () => 200 };
  }
  async content() {
    if (sim.mode === "cafe") {
      const links = menuElements()
        .map((m) => `<a href="${m.attrs.href}">${m.text}</a>`)
        .join("\n");
      return `<html><head><title>${(data && data.name) || ""}</title></head><body><div>f-e/cafes/${CAFE_ID}</div>${links}</body></html>`;
    }
    if (sim.mode === "blank") return "<html><body>존재하지 않는 카페입니다.</body></html>";
    return "<html><body></body></html>";
  }
  async evaluate(fn, arg) {
    const src = String(fn);
    if (/collectEditableInFrame/.test(src)) {
      return this._editableInfo();
    }
    if (/editorActiveElementInfo/.test(src)) {
      if (sim.focus === "body") {
        return {
          ok: true,
          tag: "P",
          cls: "se-text-paragraph se-text-paragraph-align-left",
          ce: null,
          inEditor: true,
          rect: [100, 260, 600, 40],
        };
      }
      return { ok: true, tag: "BODY", cls: "", ce: null, inEditor: false, rect: [0, 0, 1400, 900] };
    }
    if (/clipboard/.test(src)) {
      sim.clipboard = String(arg || "");
      emit({ type: "clipboard-write", len: sim.clipboard.length });
      return true;
    }
    if (/innerText/.test(src)) {
      return this._bodyText();
    }
    return null;
  }
  // diag_*.json.editableInfo 용 — collectEditableInfo() 의 evaluate 안에서만 쓰인다.
  _editableInfo() {
    if (sim.mode !== "write") return [];
    if (sim.seOne) {
      const list = [
        { tag: "DIV", cls: "se-main-container", contenteditable: null, placeholder: null, rect: [0, 0, 1200, 700], text: "", visible: true, active: false },
        { tag: "DIV", cls: "se-component se-text se-l-default", contenteditable: null, placeholder: null, rect: [0, 0, 1200, 60], text: "", visible: true, active: false },
        { tag: "DIV", cls: "se-component-content", contenteditable: "true", placeholder: null, rect: [100, 200, 600, 20], text: "", visible: true, active: false },
        {
          tag: "P",
          cls: "se-text-paragraph se-text-paragraph-align-left",
          contenteditable: null,
          placeholder: null,
          rect: [100, 260, 600, 40],
          text: String(sim.editorText || "").slice(0, 40),
          visible: true,
          active: sim.focus === "body",
        },
        {
          tag: "SPAN",
          cls: "se-placeholder",
          contenteditable: null,
          placeholder: "내용을 입력해주세요",
          rect: [100, 260, 200, 20],
          text: "내용을 입력해주세요",
          visible: !sim.editorText,
          active: false,
        },
      ];
      if (sim.focus === "body") {
        list.push({
          tag: "P",
          cls: "se-text-paragraph se-text-paragraph-align-left",
          contenteditable: null,
          rect: [100, 260, 600, 40],
          text: String(sim.editorText || "").slice(0, 40),
          visible: true,
          activeElement: true,
          inEditor: true,
        });
      }
      return list;
    }
    return [
      {
        tag: "DIV",
        cls: "se-component-content",
        contenteditable: "true",
        placeholder: null,
        rect: [100, 200, 600, 400],
        text: String(sim.editorText || "").slice(0, 40),
        visible: true,
        active: sim.focus === "body",
      },
    ];
  }
  _bodyText() {
    if (sim.mode === "cafe") return `${(data && data.name) || "카페"} : 네이버 카페`;
    if (sim.mode === "create") return "카페 만들기 카페 이름 카페 주소 카페 주제 카페 타입 카페 공개 설정";
    if (sim.mode === "write") {
      if (sim.captcha) return "자동입력 방지 문자를 입력하세요. 보안문자 captcha";
      // 실제 savejeongins 글쓰기 화면: 페이지 전체 innerText 가 GNB·툴바·placeholder 450자(공백 제외) → 이걸 본문으로 읽었면 실패한다.
      if (sim.seOne) return SE_ONE_PAGE_TEXT + "\n" + sim.titleValue + "\n" + sim.editorText;
      return sim.titleValue + "\n" + sim.editorText;
    }
    if (sim.mode === "article") return sim.titleValue;
    return "존재하지 않는 카페입니다.";
  }
  locator(selector) {
    return new MockLocator(this, selector, query(selector));
  }
  getByRole(role, opts = {}) {
    const name = opts.name ? String(opts.name) : "";
    const exact = !!opts.exact;
    const els = dom().filter((e) => {
      const r = e.attrs.role || (e.tag === "button" ? "button" : "");
      if (r !== role) return false;
      if (!name) return true;
      const t = String(e.text || e.attrs["aria-label"] || "").trim();
      return exact ? t === name : t.includes(name);
    });
    return new MockLocator(this, `role=${role}[name=${name}]`, els);
  }
  keyboard = {
    press: async (keys) => {
      emit({ type: "keyboard", keys });
      if (/Control\+V/i.test(keys)) {
        if (sim.focus === "body" || sim.mode === "write") sim.editorText = sim.clipboard;
      } else if (/Control\+A/i.test(keys)) {
        // noop
      } else if (/^Delete$/i.test(keys)) {
        if (sim.focus === "body") sim.editorText = "";
      } else if (/^Enter$/i.test(keys)) {
        if (sim.focus === "body") sim.editorText += "\n";
      } else if (/^Escape$/i.test(keys)) {
        sim.openSelect = null;
      }
    },
    insertText: async (text) => {
      emit({ type: "insertText", len: String(text).length });
      if (sim.mode === "write") sim.editorText += String(text);
    },
  };
  async screenshot(opts = {}) {
    if (opts.path) {
      try {
        fs.mkdirSync(path.dirname(opts.path), { recursive: true });
        fs.writeFileSync(opts.path, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
      } catch (e) {}
    }
    return Buffer.alloc(0);
  }
  async close() {}
  async bringToFront() {}
  waitForTimeout(ms) {
    return new Promise((r) => setTimeout(r, Math.min(ms, 5)));
  }
}

const sharedPage = new MockPage();

export const chromium = {
  async launchPersistentContext(profileDir, opts) {
    emit({ type: "launch", profile: profileDir, scenario: SCENARIO, slug: SLUG });
    return {
      setDefaultTimeout() {},
      async grantPermissions() {},
      async cookies() {
        return [{ name: "NID_AUT" }, { name: "NID_SES" }];
      },
      pages() {
        return [sharedPage];
      },
      async newPage() {
        return sharedPage;
      },
      async close() {},
      on() {},
    };
  },
};

export default { chromium };
