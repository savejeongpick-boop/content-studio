// tools/mock_browser.mjs
// cafe_daily_publish.mjs 를 실제 브라우저/네이버 없이 검증하는 mock Playwright 모듈 (테스트 전용).
//   CAFE_DAILY_MOCK_BROWSER=<이 파일>
//   CAFE_DAILY_MOCK_SCENARIO=existing | notopened | captcha
//   CAFE_DAILY_MOCK_NOISE=1              → SmartEditor ONE 처럼 \r\n / \u00A0 / \u200B / \uFEFF 를 섞어 저장(+1.2% 내외)
//   CAFE_DAILY_MOCK_DEFAULT_BOARD_ONLY=1 → 카페에 '자유게시판' 하나만 있는 상태 (BOARD_FALLBACK 검증)
//   CAFE_DAILY_MOCK_STATE=<state.json>   → 등록 클릭 순간의 state.json 상태를 기록 (publishing 선기록 검증)
//
// 2026-12-23 실제 diag_body_savejeongins_notice 기준 화면 구조를 흉내 낸다:
//   - top frame 1개 (iframe 없음)
//   - 제목: textarea[placeholder="제목을 입력해주세요"]
//   - 본문: .se-main-container > .se-component.se-text > .se-text-paragraph
//   - 빈 본문: .se-placeholder ("내용을 입력해주세요")
//   - 등록: button[role=button] "등록"

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_ROOT = path.resolve(__dirname, "..");

const SCENARIO = process.env.CAFE_DAILY_MOCK_SCENARIO || "existing";
const LOG_PATH = process.env.CAFE_DAILY_MOCK_LOG || "";
const NOISE = process.env.CAFE_DAILY_MOCK_NOISE === "1";
const DEFAULT_BOARD_ONLY = process.env.CAFE_DAILY_MOCK_DEFAULT_BOARD_ONLY === "1";
const STATE_AT_CLICK_PATH = process.env.CAFE_DAILY_MOCK_STATE || "";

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
    const q = JSON.parse(fs.readFileSync(path.join(PACK_ROOT, "data", slug + "-queue.json"), "utf8"));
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

function writeDom() {
  const els = [
    el("textarea", { attrs: { placeholder: "제목을 입력해주세요" }, titleField: true }),
    el("div", { attrs: { class: "se-main-container" }, isSmartRoot: true }),
  ];
  if (sim.editorText === "") {
    // 빈 본문 — placeholder 문단
    els.push(el("p", { attrs: { class: "se-component se-text se-text-paragraph" }, smartPara: true, emptyPh: true, text: "내용을 입력해주세요" }));
    els.push(el("span", { attrs: { class: "se-placeholder" }, isPlaceholder: true, text: "내용을 입력해주세요" }));
  } else {
    const lines = sim.editorText.split(/\r?\n/);
    for (const ln of lines) els.push(el("p", { attrs: { class: "se-component se-text se-text-paragraph" }, smartPara: true, text: ln }));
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

function matchOne(e, sel) {
  let s = sel.trim();
  if (!s) return false;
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

function matchPart(p, e) {
  const s = p.trim();
  // SmartEditor ONE 전용(자식 결합자) 셀렉터
  if (s.includes("se-placeholder")) return e.isPlaceholder === true;
  if (s.includes("se-text-paragraph")) return e.smartPara === true;
  if (s === ".se-main-container") return e.isSmartRoot === true;
  return matchOne(e, s);
}

function query(selector) {
  const parts = String(selector).split(",").map((s) => s.trim()).filter(Boolean);
  const all = dom();
  const out = [];
  for (const e of all) {
    if (parts.some((p) => matchPart(p, e))) out.push(e);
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
    if (e.smartPara) return String(e.text || "");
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
      sim.focus = "body";
      emit({ type: "click", target: "se-text-paragraph", slug: sim.slug });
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
      sim.editorText = "";
      sim.focus = "";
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
    return "<html><body></body></html>";
  }
  async evaluate(fn, arg) {
    const src = String(fn);
    if (/clipboard/.test(src)) {
      sim.clipboard = String(arg || "");
      emit({ type: "clipboard-write", len: sim.clipboard.length, slug: sim.slug });
      return true;
    }
    if (/activeElement/.test(src)) {
      return sim.mode === "write" && sim.focus === "body";
    }
    if (/innerText/.test(src)) {
      return this._bodyText();
    }
    return null;
  }
  _bodyText() {
    if (sim.mode === "cafe") return `${sim.slug} : 네이버 카페`;
    if (sim.mode === "notfound") return "존재하지 않는 카페입니다.";
    if (sim.mode === "write") {
      if (sim.captcha) return "자동입력 방지 문자를 입력하세요. 보안문자 captcha";
      return sim.titleValue + "\n" + sim.editorText;
    }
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
      emit({ type: "keyboard", keys, slug: sim.slug });
      if (/Control\+V/i.test(keys)) {
        if (sim.mode === "write" && sim.focus === "body") {
          sim.editorText = NOISE ? makeNoisy(sim.clipboard) : sim.clipboard;
        }
      } else if (/Control\+A/i.test(keys)) {
        // noop
      } else if (/^Delete$/i.test(keys)) {
        if (sim.focus === "body") sim.editorText = "";
      } else if (/^Enter$/i.test(keys)) {
        if (sim.focus === "body") sim.editorText += "\n";
      } else if (/^Escape$/i.test(keys)) {
        // noop
      }
    },
    insertText: async (text) => {
      emit({ type: "insertText", len: String(text).length, slug: sim.slug });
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
