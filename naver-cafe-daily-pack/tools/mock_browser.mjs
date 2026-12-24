// tools/mock_browser.mjs
// cafe_daily_publish.mjs 를 실제 브라우저/네이버 없이 검증하는 mock Playwright 모듈 (테스트 전용).
//   CAFE_DAILY_MOCK_BROWSER=<이 파일>
//   CAFE_DAILY_MOCK_SCENARIO=existing | notopened | captcha
//   CAFE_DAILY_MOCK_NOISE=1              → SmartEditor ONE 처럼 \r\n / \u00A0 / \u200B / \uFEFF 를 섞어 저장(+1.2% 내외)
//   CAFE_DAILY_MOCK_DEFAULT_BOARD_ONLY=1 → 카페에 '자유게시판' 하나만 있는 상태 (BOARD_FALLBACK 검증)
//   CAFE_DAILY_MOCK_STATE=<state.json>   → 등록 클릭 순간의 state.json 상태를 기록 (publishing 선기록 검증)
//   CAFE_DAILY_MOCK_SE_ONE_FAIL=1        → 본문 확인 항상 실패(diag.editableInfo 검증용)
//   CAFE_DAILY_MOCK_PREFILL_BODY=1       → 글쓰기 화면에 이전 본문이 남아 있는 상태
//   CAFE_DAILY_MOCK_BOARD_FORCE_DEFAULT=1 → 글쓰기 화면 게시판 버튼이 '자유게시판선택됨'으로 시작
//
// 2026-12-23 두 번째 실측 diag_editor_savejeongins_notice_20261223-154840.json 의 화면 구조 그대로:
//   - top frame 1개 (iframe 없음), .se-main-container 없음
//   - 제목: textarea[placeholder="제목을 입력해주세요"]
//   - 본문: .se-component.se-text .se-text-paragraph (빈 본문이면 .se-placeholder "내용을 입력해주세요")
//   - 화면 밖 div[contenteditable=true] rect[-9999,0,17,889] 함정
//   - 문단을 클릭하면 1px about:blank iframe(body contenteditable=true) 로 포커스 → 그때만 키보드 입력이 본문에 들어간다
//   - 게시판 버튼: aria-label "<게시판>선택됨", 열면 role=option 목록
//   - 등록: button[role=button] "등록"

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");
const PACK_DATA = process.env.CAFE_DAILY_DATA_DIR || path.join(PACK_ROOT, "data");

const SCENARIO = process.env.CAFE_DAILY_MOCK_SCENARIO || "existing";
const LOG_PATH = process.env.CAFE_DAILY_MOCK_LOG || "";
const NOISE = process.env.CAFE_DAILY_MOCK_NOISE === "1";
const DEFAULT_BOARD_ONLY = process.env.CAFE_DAILY_MOCK_DEFAULT_BOARD_ONLY === "1";
const STATE_AT_CLICK_PATH = process.env.CAFE_DAILY_MOCK_STATE || "";
const SE_ONE_FAIL = process.env.CAFE_DAILY_MOCK_SE_ONE_FAIL === "1";
const PREFILL_BODY = process.env.CAFE_DAILY_MOCK_PREFILL_BODY === "1";
const BOARD_FORCE_DEFAULT = process.env.CAFE_DAILY_MOCK_BOARD_FORCE_DEFAULT === "1";
const BOARD_DROPDOWN_DEFAULT_ONLY = process.env.CAFE_DAILY_MOCK_BOARD_DROPDOWN_DEFAULT_ONLY === "1";
const TITLE_DECOY = process.env.CAFE_DAILY_MOCK_SE_ONE_TITLE_DECOY === "1";
// 글쓰기 화면이 "'권한이 없습니다' 안내"로 막히는 게시판 (관리자 전용 게시판 권한 없음 재현용, 쉼표로 여러 개)
const DENY_BOARDS = String(process.env.CAFE_DAILY_MOCK_DENY_BOARD || "").split(",").map((x) => x.trim()).filter(Boolean);

const CAFE_ID = "555000111";
const WRITE_RE = /https:\/\/cafe\.naver\.com\/ca-fe\/cafes\/(\d+)\/menus\/(\d+)\/articles\/write/;

function emit(ev) {
  if (!LOG_PATH) return;
  try {
    fs.appendFileSync(LOG_PATH, JSON.stringify({ ts: new Date().toISOString(), ...ev }) + "\n", "utf8");
  } catch (e) {}
}

const boardCache = new Map();
function boardsFor(slug) {
  if (DEFAULT_BOARD_ONLY) return [{ name: "자유게시판" }];
  if (boardCache.has(slug)) return boardCache.get(slug);
  let list = [{ name: "자유게시판" }];
  try {
    const q = JSON.parse(fs.readFileSync(path.join(PACK_DATA, slug + "-queue.json"), "utf8"));
    const seen = [];
    for (const p of q.posts || []) if (p && p.board && !seen.includes(p.board)) seen.push(p.board);
    if (seen.length) list = seen.map((n) => ({ name: n }));
  } catch (e) {}
  boardCache.set(slug, list);
  return list;
}

const sim = {
  scenario: SCENARIO,
  slug: "moneysidejobnote",
  mode: "blank", // blank | cafe | notfound | write | article
  cafeId: CAFE_ID,
  titleValue: "",
  editorText: "",
  focus: "",
  clipboard: "",
  selectAllAt: null,
  boardSelected: "자유게시판",
  boardDropdownOpen: false,
  captcha: SCENARIO === "captcha",
  currentMenuId: null,
  currentUrl: "about:blank",
  articleId: 7000,
  published: [],
};

function makeNoisy(t) {
  let s = String(t).replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  s = s.replace(/ /g, (m, i) => (i % 29 === 0 ? "\u00a0" : " "));
  s = s.replace(/([\s\S]{110})/g, "$1\u200b");
  return "\uFEFF" + s + "\u200b\r\n";
}

function readStateAtClick() {
  if (!STATE_AT_CLICK_PATH) return null;
  try {
    const st = JSON.parse(fs.readFileSync(STATE_AT_CLICK_PATH, "utf8"));
    const cs = st.cafes && st.cafes[sim.slug];
    if (!cs || !cs.posts) return null;
    const statuses = Object.values(cs.posts).map((r) => r && r.status);
    if (statuses.includes("publishing")) return "publishing";
    return statuses.filter((v) => v && v !== "posted" && v !== "pending")[0] || "none";
  } catch (e) {
    return null;
  }
}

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
  return boardsFor(sim.slug).map((b, i) =>
    el("a", {
      href: `/ca-fe/cafes/${sim.cafeId}/menus/${3000 + i}`,
      attrs: { href: `/ca-fe/cafes/${sim.cafeId}/menus/${3000 + i}` },
      text: b.name,
      menuId: String(3000 + i),
    })
  );
}

// SmartEditor ONE 문단 부모 체인(.se-main-container 없음 — 카페 SE ONE 실측)
// 2026-12-23 16:23 실측(diag_editor_...162312.json): SE ONE 컴포넌트 래퍼에는 data-a11y-title 이 붙는다
//  (제목="제목", 본문="본문", 구분선="구분선" …) → 본문 문단의 조상에 data-a11y-title="본문" 이 있다.
const SE_ONE_PARA_PARENTS = [
  { tag: "div", attrs: { class: "se-module se-module-text" } },
  { tag: "div", attrs: { class: "se-section se-section-text se-layout-normal" } },
  { tag: "div", attrs: { class: "se-component-content" } },
  { tag: "div", attrs: { class: "se-component se-text se-l-default", id: "SE-body", "data-compid": "SE-body", "data-a11y-title": "본문" } },
];
const SE_ONE_PLACEHOLDER_PARENTS = [{ tag: "p", attrs: { class: "se-text-paragraph se-text-paragraph-align-left" } }, ...SE_ONE_PARA_PARENTS];

function writeDom() {
  const els = [
    el("textarea", { attrs: { placeholder: "제목을 입력해주세요" }, titleField: true, rect: [100, 400, 700, 40] }),
    el("div", { attrs: { class: "se-component se-text se-l-default" }, rect: [734, 613, 860, 24], text: "" }),
    el("div", { attrs: { contenteditable: "true" }, offscreenTrap: true, rect: [-9999, 0, 17, 889], text: "" }),
    el("iframe", { attrs: {}, iframeEditor: true, rect: [764, 633, 1273, 1], text: "" }),
  ];
  const pText = sim.editorText ? String(sim.editorText) : "";
  if (TITLE_DECOY) {
    // 제목 영역(data-a11y-title="제목") 안의 문단 — 본문으로 고르면 안 된다(제목 보호 회귀용)
    els.push(
      el("p", {
        attrs: { class: "se-text-paragraph se-text-paragraph-align-left" },
        titleDecoy: true,
        parents: [
          { tag: "div", attrs: { class: "se-module se-module-text" } },
          { tag: "div", attrs: { class: "se-component-content" } },
          { tag: "div", attrs: { class: "se-component se-text se-documentTitle se-l-default", "data-a11y-title": "제목" } },
        ],
        rect: [764, 380, 800, 24],
        text: "제목 자리 문단(본문으로 고르면 안 됨)",
      })
    );
  }
  els.push(
    el("p", {
      attrs: { class: "se-text-paragraph se-text-paragraph-align-left" },
      smartPara: true,
      parents: SE_ONE_PARA_PARENTS,
      rect: [764, 613, 800, 24],
      text: pText || "내용을 입력해주세요",
      emptyPh: !sim.editorText,
    }),
    el("span", {
      attrs: { class: "se-placeholder __se_placeholder se-ff-system se-fs15 se-placeholder-focused" },
      isPlaceholder: true,
      parents: SE_ONE_PLACEHOLDER_PARENTS,
      visible: !sim.editorText,
      rect: [764, 615, 140, 20],
      text: "내용을 입력해주세요",
    })
  );
  // 게시판 버튼 + 열린 목록
  els.push(
    el("button", {
      attrs: { type: "button", role: "button", "aria-label": sim.boardSelected + "선택됨" },
      text: sim.boardSelected,
      boardBtn: true,
      rect: [734, 560, 160, 32],
    })
  );
  if (sim.boardDropdownOpen) {
    for (const b of BOARD_DROPDOWN_DEFAULT_ONLY ? [{ name: "자유게시판" }] : boardsFor(sim.slug)) {
      els.push(el("li", { attrs: { role: "option" }, text: b.name, boardOpt: b.name, rect: [734, 600, 300, 30] }));
    }
  }
  els.push(el("button", { attrs: { type: "button", role: "button" }, text: "등록", publish: true }));
  els.push(el("button", { attrs: { type: "button" }, text: "취소" }));
  return els;
}

function dom() {
  if (sim.mode === "cafe") return menuElements();
  if (sim.mode === "write") return writeDom();
  if (sim.mode === "article") return [el("div", { attrs: { class: "article-title" }, text: sim.titleValue })];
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

function splitTop(sel, sep) {
  const out = [];
  let cur = "",
    depth = 0,
    q = null;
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

function splitChain(sel) {
  const parts = [];
  let cur = "",
    depth = 0,
    q = null;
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

function matchOne(e, sel) {
  let s = sel.trim();
  if (!s) return false;
  const hasT = s.match(/:has-text\((["'])(.*?)\1\)/);
  if (hasT) {
    s = s.replace(hasT[0], "");
    const t = (e.text || e.value || "").toLowerCase();
    if (!t.includes(hasT[2].toLowerCase())) return false;
  }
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
  const classes = (e.attrs.class || "").split(/\s+/).filter(Boolean);
  const classRe = /\.([a-zA-Z0-9_-]+)/g;
  while ((m = classRe.exec(s))) {
    if (!classes.includes(m[1])) return false;
  }
  s = s.replace(classRe, "").trim();
  if (s) {
    const tag = s.toLowerCase();
    if (e.tag.toLowerCase() !== tag) return false;
  }
  return true;
}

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
  async boundingBox() {
    const e = this._els[0];
    if (!e || e.visible === false) return null;
    const r = e.rect || [100, 100, 200, 24];
    return { x: r[0], y: r[1], width: r[2], height: r[3] };
  }
  async innerText() {
    if (!this._els.length) throw new Error("mock: no element for innerText " + this.selector);
    const e = this._els[0];
    if (e.smartPara) {
      if (SE_ONE_FAIL) return "";
      if (!sim.editorText) return "내용을 입력해주세요\n본문 컴포넌트 빈 줄";
      return NOISE ? makeNoisy(sim.editorText) : sim.editorText;
    }
    if (e.isPlaceholder) return String(e.text || "내용을 입력해주세요");
    if (e.titleField) return String(sim.titleValue || "");
    return String(e.text !== undefined ? e.text : e.value || "");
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
    const v = attrOf(this._els[0], name);
    return v === "" ? null : v;
  }
  async scrollIntoViewIfNeeded() {
    return;
  }
  async fill(value) {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for fill " + this.selector);
    e.value = String(value);
    if (e.titleField) {
      sim.titleValue = String(value);
      emit({ type: "fill", field: "title", slug: sim.slug, value: String(value) });
    }
  }
  async click() {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for click " + this.selector);
    if (e.isPlaceholder) {
      sim.focus = "body";
      emit({ type: "click", target: "se-placeholder", slug: sim.slug });
      return;
    }
    if (e.smartPara) {
      // 실측: 문단 클릭 → 1px about:blank iframe(body contenteditable=true)으로 포커스
      sim.focus = "body";
      emit({ type: "click", target: "se-text-paragraph", slug: sim.slug });
      return;
    }
    if (e.boardBtn) {
      sim.boardDropdownOpen = !sim.boardDropdownOpen;
      emit({ type: "click", target: "board-button", selected: sim.boardSelected, slug: sim.slug });
      return;
    }
    if (e.boardOpt) {
      sim.boardSelected = e.boardOpt;
      sim.boardDropdownOpen = false;
      sim.selectAllAt = null;
      emit({ type: "click", target: "board-option", value: e.boardOpt, slug: sim.slug });
      return;
    }
    if (e.titleField) {
      sim.focus = "title";
      return;
    }
    if (e.publish) {
      if (sim.mode !== "write") return;
      if (sim.captcha) {
        emit({ type: "publish", blocked: "captcha", slug: sim.slug });
        return;
      }
      const artId = ++sim.articleId;
      const rec = {
        slug: sim.slug,
        articleId: artId,
        menuId: sim.currentMenuId,
        title: sim.titleValue,
        board: sim.boardSelected,
        bodyLen: sim.editorText.length,
        rawCompactLen: sim.editorText.replace(/\s/g, "").length,
      };
      const stateStatusAtClick = readStateAtClick();
      sim.published.push(rec);
      emit({ type: "publish", ...rec, stateStatusAtClick });
      sim.mode = "article";
      sim.currentUrl = `https://cafe.naver.com/${sim.slug}?iframe_url=/ArticleRead.nhn?clubid=${sim.cafeId}&articleid=${artId}`;
      this.page._currentUrl = sim.currentUrl;
      return;
    }
    emit({ type: "click", target: e.text || e.attrs.id || e.tag, slug: sim.slug });
  }
  async waitFor() {
    return;
  }
  locator(sub) {
    if (this._els.length === 1) {
      const e = this._els[0];
      if (e.smartPara) {
        if (e.emptyPh && String(sub).includes("se-placeholder")) {
          return new MockLocator(this.page, sub, dom().filter((x) => x.isPlaceholder));
        }
        return new MockLocator(this.page, sub, []);
      }
      return new MockLocator(this.page, sub, []);
    }
    return this.page.locator(sub);
  }
  async evaluate(fn, arg) {
    // el.closest(sel) 판정 — MockPage.evaluate 로 넘기면 null → false 가 되어
    //  [data-a11y-title] 같은 부모 속성 제외가 실제로는 한 번도 동작하지 않았다(실제 SE ONE data-a11y-title="본문" 회귀를 놓친 원인).
    if (/closest/.test(String(fn))) {
      const e = this._els[0];
      if (!e) return false;
      const groups = splitTop(String(arg || ""), ",")
        .map((s) => s.trim())
        .filter(Boolean);
      const chain = [e, ...(e.parents || [])];
      return chain.some((n) => groups.some((g) => matchOne(n, g)));
    }
    return this.page.evaluate(fn, arg);
  }
}

class MockPage {
  constructor() {
    this._dialogHandlers = [];
    this.sim = sim;
    this._currentUrl = "about:blank";
  }
  setDefaultTimeout() {}
  on(event, cb) {
    if (event === "dialog") this._dialogHandlers.push(cb);
  }
  frames() {
    return [this];
  }
  url() {
    return this._currentUrl;
  }
  async title() {
    if (sim.mode === "cafe") return "네이버 카페 " + sim.slug;
    if (sim.mode === "notfound") return "네이버 카페";
    if (sim.mode === "write") return "카페 글쓰기 : 네이버 카페";
    return "네이버 카페";
  }
  async goto(url) {
    const u = String(url);
    this._currentUrl = u;
    emit({ type: "goto", url: u, slug: sim.slug });
    const w = u.match(WRITE_RE);
    if (w) {
      sim.cafeId = w[1];
      sim.currentMenuId = w[2];
      sim.mode = "write";
      sim.titleValue = "";
      sim.editorText = PREFILL_BODY ? "이전에 남아 있던 본문 텍스트입니다. 이 문단은 비워져야 합니다." : "";
      sim.focus = "";
      sim.selectAllAt = null;
      sim.boardDropdownOpen = false;
      const idx = Number(sim.currentMenuId) - 3000;
      const list = boardsFor(sim.slug);
      sim.boardSelected = BOARD_FORCE_DEFAULT ? "자유게시판" : idx >= 0 && idx < list.length ? list[idx].name : "자유게시판";
      emit({ type: "write-open", menuId: sim.currentMenuId, boardSelected: sim.boardSelected, slug: sim.slug });
      if (DENY_BOARDS.includes(sim.boardSelected)) {
        sim.mode = "writeDenied";
        emit({ type: "write-denied", board: sim.boardSelected, slug: sim.slug });
        return { status: () => 403 };
      }
      return { status: () => 200 };
    }
    const home = u.match(/^https:\/\/cafe\.naver\.com\/([a-z0-9]+)\/?(?:[?#].*)?$/);
    if (home && !["ca-fe", "f-e", "nidlogin"].includes(home[1])) {
      sim.slug = home[1];
      emit({ type: "home", slug: sim.slug });
      if (SCENARIO === "notopened") {
        sim.mode = "notfound";
        return { status: () => 404 };
      }
      sim.mode = "cafe";
      this._currentUrl = `https://cafe.naver.com/f-e/cafes/${sim.cafeId}`;
      return { status: () => 200 };
    }
    if (/cafe\.naver\.com\/f-e\/cafes\/\d+/.test(u)) {
      sim.mode = "cafe";
      return { status: () => 200 };
    }
    if (/nidlogin|nid\.naver\.com/.test(u)) {
      return { status: () => 200 };
    }
    return { status: () => 200 };
  }
  async content() {
    if (sim.mode === "cafe") {
      const links = menuElements()
        .map((m) => `<a href="${m.attrs.href}">${m.text}</a>`)
        .join("\n");
      return `<html><head><title>${sim.slug}</title></head><body><div>f-e/cafes/${sim.cafeId}</div>${links}</body></html>`;
    }
    if (sim.mode === "notfound") return "<html><body>존재하지 않는 카페입니다.</body></html>";
    if (sim.mode === "write") return "<html><body>카페 글쓰기</body></html>";
    if (sim.mode === "writeDenied") return "<html><body>이 게시판에 글을 쓸 권한이 없습니다.</body></html>";
    return "<html><body></body></html>";
  }
  async evaluate(fn, arg) {
    const src = String(fn);
    if (/readSeOneParagraphs/.test(src)) {
      if (sim.mode !== "write") return { hasPara: false, count: 0, text: null };
      if (SE_ONE_FAIL) return { hasPara: true, count: 1, text: "" };
      // evaluate 안에서 placeholder 문단(.se-placeholder + a11y 문구)은 "" 로 정리된다 — mock 도 같은 결과를 돌려준다.
      const txt = sim.editorText ? (NOISE ? makeNoisy(sim.editorText) : sim.editorText) : "";
      return { hasPara: true, count: 1, text: txt };
    }
    if (/editorActiveElementInfo/.test(src)) {
      if (sim.mode !== "write") {
        return { ok: true, tag: "BODY", cls: "", ce: null, isTitle: false, inEditor: false, onScreen: true, inIframe: false, placeholderVisible: false };
      }
      const phVis = !sim.editorText;
      if (sim.focus === "body") {
        return {
          ok: true,
          tag: "IFRAME",
          cls: "",
          ce: null,
          isTitle: false,
          inEditor: false,
          onScreen: true,
          rect: [764, 633, 1273, 1],
          inIframe: true,
          iframeBodyEditable: true,
          iframeActiveEditable: true,
          iframeActiveIsBody: true,
          iframeActiveTag: "BODY",
          placeholderVisible: phVis,
        };
      }
      if (sim.focus === "title") {
        return { ok: true, tag: "TEXTAREA", cls: "", ce: null, isTitle: true, inEditor: false, onScreen: true, rect: [100, 400, 700, 40], inIframe: false, placeholderVisible: phVis };
      }
      return { ok: true, tag: "BODY", cls: "", ce: null, isTitle: false, inEditor: false, onScreen: true, rect: [0, 0, 1400, 900], inIframe: false, placeholderVisible: phVis };
    }
    if (/collectEditableInFrame/.test(src)) {
      return this._editableInfo();
    }
    if (/clipboard/.test(src)) {
      sim.clipboard = String(arg || "");
      emit({ type: "clipboard-write", len: sim.clipboard.length, slug: sim.slug });
      return true;
    }
    if (/closest/.test(src)) {
      // Locator.evaluate 가 MockLocator.evaluate 에서 요소·parents 로 먼저 판정한다(여기는 page 단위 호출 폴백).
      return false;
    }
    if (/innerText/.test(src)) {
      return this._bodyText();
    }
    return null;
  }
  // diag_*.json.editableInfo 용 — 실측 diag_editor_savejeongins_notice 와 같은 모양
  _editableInfo() {
    if (sim.mode !== "write") return [];
    const pText = sim.editorText ? String(sim.editorText).slice(0, 60) : "내용을 입력해주세요";
    const list = [
      { tag: "DIV", cls: "se-component se-text se-l-default", contenteditable: null, placeholder: null, rect: [734, 613, 860, 24], text: pText, visible: true, offscreen: false, active: false },
      { tag: "P", cls: "se-text-paragraph se-text-paragraph-align-left", contenteditable: null, placeholder: null, rect: [764, 613, 800, 24], text: pText, visible: true, offscreen: false, active: false },
      { tag: "SPAN", cls: "se-placeholder __se_placeholder se-ff-system se-fs15 se-placeholder-focused", contenteditable: null, placeholder: null, rect: [764, 615, 140, 20], text: "내용을 입력해주세요", visible: !sim.editorText, offscreen: false, active: false },
      { tag: "DIV", cls: "", contenteditable: "true", placeholder: null, rect: [-9999, 0, 17, 889], text: "", visible: true, offscreen: true, active: false },
      { tag: "IFRAME", cls: "", contenteditable: null, placeholder: null, rect: [764, 633, 1273, 1], text: "", visible: true, offscreen: false, active: false },
    ];
    if (sim.focus === "body") {
      list.push({ tag: "IFRAME", cls: "", contenteditable: null, placeholder: null, rect: [764, 633, 1273, 1], text: "", visible: true, offscreen: false, activeElement: true, inEditor: false, inIframe: true, iframeBodyEditable: true });
      list.push({ frame: "about:blank", tag: "BODY", cls: "", contenteditable: "true", placeholder: null, rect: [0, 1, 1273, 0], text: "", visible: false, offscreen: false, activeElement: true, active: true });
    }
    if (sim.focus === "title") {
      list.push({ tag: "TEXTAREA", cls: "", contenteditable: null, placeholder: "제목을 입력해주세요", rect: [100, 400, 700, 40], text: "", visible: true, offscreen: false, activeElement: true, inEditor: false, inIframe: false });
    }
    return list;
  }
  _bodyText() {
    if (sim.mode === "cafe") return `${sim.slug} : 네이버 카페`;
    if (sim.mode === "notfound") return "존재하지 않는 카페입니다.";
    if (sim.mode === "write") {
      if (sim.captcha) return "자동입력 방지 문자를 입력하세요. 보안문자 captcha";
      return sim.titleValue + "\n" + sim.editorText;
    }
    if (sim.mode === "writeDenied") return "글쓰기 권한이 없습니다. 접근할 수 없습니다.";
    if (sim.mode === "article") return sim.titleValue;
    return "";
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
      emit({ type: "keyboard", keys, focus: sim.focus, slug: sim.slug });
      if (/Control\+V/i.test(keys)) {
        if (sim.focus === "body") {
          sim.editorText = NOISE ? makeNoisy(sim.clipboard) : sim.clipboard;
        } else if (sim.focus === "title") {
          sim.titleValue = sim.clipboard;
        }
      } else if (/Control\+A/i.test(keys)) {
        sim.selectAllAt = sim.focus || null;
      } else if (/^(Delete|Backspace)$/i.test(keys)) {
        if (sim.selectAllAt === "title" || (sim.focus === "title" && !sim.selectAllAt)) sim.titleValue = "";
        else if (sim.selectAllAt === "body" || (sim.focus === "body" && !sim.selectAllAt)) sim.editorText = "";
        sim.selectAllAt = null;
      } else if (/^Enter$/i.test(keys)) {
        if (sim.focus === "body") sim.editorText += "\n";
      } else if (/^Escape$/i.test(keys)) {
        sim.boardDropdownOpen = false;
      }
    },
    insertText: async (text) => {
      emit({ type: "insertText", len: String(text).length, focus: sim.focus, slug: sim.slug });
      if (sim.focus === "body") sim.editorText += String(text);
      else if (sim.focus === "title") sim.titleValue += String(text);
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
    emit({ type: "launch", profile: profileDir, scenario: SCENARIO });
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
