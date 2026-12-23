// tools/menu_mock_browser.mjs
// cafe_menu_setup.mjs 의 흐름을 실제 브라우저/네이버 로그인 없이 검증하는 mock Playwright 모듈.
// 사용(테스트에서만):
//   CAFE_MENU_MOCK_BROWSER=<이 파일> CAFE_MENU_MOCK_SCENARIO=fresh|partial|existing|noadd|nosave|savefail|phonysuccess|
//     addnoform|nograde|nocomment|readhidden|mobile|fallback|nologin|loginredirect|api-fail|nocafeid|altnames
//
// 2026-12-23 Cafe studio 실제 프런트 번들(board.BeLMQUIC.js)에서 확인한 화면 구조를 본떴다:
//   - 데스크톱: 왼쪽 '게시판 추가' 패널의 aria-label="메뉴 추가: 통합 게시판" 버튼
//   - 모바일: '메뉴 추가' 버튼 → 대화상자(data-dialog-scope="board-menu-add") 안의 같은 버튼
//   - 오른쪽 설정 패널: input[aria-label="메뉴명"], button[role=combobox][aria-label="글쓰기|댓글쓰기|읽기"],
//     '저장하기' 버튼, 저장 성공 알림 '성공적으로 반영되었습니다.' + '확인'
//   - 읽기 옵션에는 '전체공개'(값 0) + 등급 목록, 글쓰기/댓글쓰기 옵션은 등급 목록만
//   - 권한 검증: readLevel ≤ commentWriteLevel ≤ writeLevel
// (실제 네이버 화면 대상 DOM 검증은 아직 하지 않았다 — PC 전용 원칙)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SCENARIO = process.env.CAFE_MENU_MOCK_SCENARIO || "fresh";
const LOG_PATH = process.env.CAFE_MENU_MOCK_LOG || "";

const SLUG_TO_ID = { moneysidejobnote: "31837326", savejeongins: "31837305" };
const ID_TO_SLUG = { "31837326": "moneysidejobnote", "31837305": "savejeongins" };
const CAFE_NAMES = { "31837326": "돈이 되는 부업·재테크 노트", "31837305": "알면 아끼는 보험·청구 노트" };

export const MENUS_BY_SLUG = {
  moneysidejobnote: [
    "공지사항·이용규칙",
    "가입인사",
    "출석체크",
    "무료 자료·템플릿",
    "부업·수익화 기록",
    "배당·주식·세금 정리",
    "엑셀·업무 자동화 Q&A",
    "추천 도구·쇼핑커넥트",
  ],
  savejeongins: [
    "공지사항·광고/영업 금지 규칙",
    "가입인사",
    "출석체크",
    "보험금 청구·서류 체크리스트",
    "약관·용어 쉽게 읽기",
    "생활·건강·병원비 정보",
    "자유 질문방",
  ],
};

function emit(ev) {
  if (!LOG_PATH) return;
  try {
    fs.appendFileSync(LOG_PATH, JSON.stringify(Object.assign({ scenario: SCENARIO }, ev)) + "\n", "utf8");
  } catch (e) {}
}

function compact(s) {
  return String(s == null ? "" : s).replace(/\s+/g, "").toLowerCase();
}

function levelsForScenario() {
  if (SCENARIO === "nograde") return [];
  if (SCENARIO === "altnames") {
    return [
      { level: 1, levelName: "새싹멤버" },
      { level: 2, levelName: "일반멤버" },
      { level: 3, levelName: "우수멤버" },
      { level: 4, levelName: "매니저" },
    ];
  }
  return [
    { level: 1, levelName: "새싹회원" },
    { level: 2, levelName: "일반회원" },
    { level: 3, levelName: "우수회원" },
    { level: 4, levelName: "스탭" },
    { level: 5, levelName: "매니저" },
  ];
}

const LEVELS = levelsForScenario();
const SHOW_COMMENT = SCENARIO !== "nocomment" && SCENARIO !== "nograde";
const SHOW_READ = SCENARIO !== "readhidden" && SCENARIO !== "nograde";
const SHOW_WRITE = SCENARIO !== "nograde";
const LOWEST = LEVELS.length ? Math.min(...LEVELS.map((l) => l.level)) : null;

function levelName(v) {
  if (v === 0) return "전체공개";
  const lo = LEVELS.find((l) => l.level === Number(v));
  return lo ? lo.levelName : "";
}
function levelValue(label) {
  if (compact(label) === compact("전체공개")) return 0;
  const lo = LEVELS.find((l) => compact(l.levelName) === compact(label));
  return lo ? lo.level : null;
}

function newStore(cafeId) {
  const slug = ID_TO_SLUG[cafeId] || "moneysidejobnote";
  const menus = [
    { key: "basic-all", menuId: null, menuType: "ALL_ARTICLES", menuName: "전체글보기", draft: false, writeLevel: null, commentWriteLevel: null, readLevel: null },
    { key: "basic-pop", menuId: null, menuType: "POPULAR_ARTICLES", menuName: "인기글", draft: false, writeLevel: null, commentWriteLevel: null, readLevel: null },
    { key: "m1", menuId: 1, menuType: "NORMAL_BOARD", menuName: "자유게시판", draft: false, writeLevel: LOWEST, commentWriteLevel: LOWEST, readLevel: LOWEST },
  ];
  let nextMenuId = 2;
  if (SCENARIO === "partial") {
    for (const name of ["가입인사", "출석체크"]) {
      menus.push({ key: "m" + nextMenuId, menuId: nextMenuId, menuType: "NORMAL_BOARD", menuName: name, draft: false, writeLevel: LOWEST, commentWriteLevel: LOWEST, readLevel: LOWEST });
      nextMenuId++;
    }
  }
  if (SCENARIO === "existing") {
    for (const name of MENUS_BY_SLUG[slug]) {
      menus.push({ key: "m" + nextMenuId, menuId: nextMenuId, menuType: "NORMAL_BOARD", menuName: name, draft: false, writeLevel: LOWEST, commentWriteLevel: LOWEST, readLevel: LOWEST });
      nextMenuId++;
    }
  }
  return { slug, menus, nextMenuId, selectedKey: null, draftSeq: 0, openSelectField: null, alert: null, addDialogOpen: false, paletteCollapsed: false };
}

// 실제 네이버 서버처럼 프로세스가 바뀌어도(재실행) 메뉴 목록이 남아 있도록 HOME 폴더에 저장한다.
const STORE_PATH = process.env.CAFE_MENU_MOCK_STORE || (process.env.CAFE_MENU_HOME ? path.join(process.env.CAFE_MENU_HOME, "menu_mock_store.json") : "");
let stores = {};
try {
  if (STORE_PATH && fs.existsSync(STORE_PATH)) stores = JSON.parse(fs.readFileSync(STORE_PATH, "utf8")) || {};
} catch (e) {
  stores = {};
}
function persistStores() {
  if (!STORE_PATH) return;
  try {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(stores), "utf8");
  } catch (e) {}
}
function getStore(cafeId) {
  const id = String(cafeId || "");
  if (!stores[id]) {
    stores[id] = newStore(id);
    persistStores();
  }
  return stores[id];
}

function currentStore(page) {
  return page && page._currentCafeId ? getStore(page._currentCafeId) : null;
}

function currentSelected(page) {
  const st = currentStore(page);
  if (!st || !st.selectedKey) return null;
  return st.menus.find((m) => m.key === st.selectedKey) || null;
}

function buildScan(page) {
  const refs = new Map();
  let seq = 0;
  const addEl = (obj) => {
    const ref = "cms-" + ++seq;
    const el = Object.assign({ ref }, obj);
    refs.set(ref, el);
    return el;
  };
  const clickables = [];
  const comboboxes = [];
  const inputs = [];
  const dialogs = [];
  const listItems = [];
  const addClick = (obj) => {
    const el = addEl(obj);
    clickables.push({
      ref: el.ref,
      tag: el.tag || "button",
      role: el.role || "",
      text: el.text || "",
      ariaLabel: el.ariaLabel || "",
      disabled: !!el.disabled,
      expanded: null,
      inDialog: !!el.inDialog,
      type: "",
    });
    if (el.kind === "combobox") {
      comboboxes.push({ ref: el.ref, ariaLabel: el.ariaLabel || "", text: el.text || "", disabled: !!el.disabled, expanded: null });
    }
    return el;
  };

  let text = "";
  const mode = page._mode;

  if (mode === "login") {
    text = "네이버 로그인 아이디 비밀번호 로그인 상태 유지";
  } else if (mode === "cafe-public") {
    const slug = page._currentSlug;
    const id = page._lastSlugCafeId;
    text = `${CAFE_NAMES[id] || ""} : 네이버 카페 전체글보기 인기글 자유게시판`;
    addClick({ kind: "cafe-manage-link", tag: "a", text: "카페관리", ariaLabel: "" });
  } else if (mode === "studio-home") {
    text = "네이버 카페 스튜디오 카페 운영 게시판·글 게시판 관리";
    addClick({ kind: "studio-nav-board", tag: "a", text: "게시판 관리", ariaLabel: "" });
  } else if (mode === "studio-board") {
    if (SCENARIO === "nopage") {
      text = "접근 권한이 없습니다. 카페 관리자만 이용할 수 있습니다.";
    } else {
      const st = currentStore(page);
      text = "게시판 관리 게시판 추가 메뉴 추가 게시판·글 통합 게시판 메뉴명 메뉴 설명 권한설정 글쓰기 댓글쓰기 읽기 저장하기";
      for (const m of st.menus) listItems.push({ key: m.key, text: m.menuName, visible: true });

      if (st.alert) {
        dialogs.push({ text: st.alert.text, ref: addEl({ kind: "dialog" }).ref });
        addClick({ kind: "confirm", tag: "button", text: "확인", ariaLabel: "", inDialog: true });
        text += " " + st.alert.text;
      } else {
        if (SCENARIO === "mobile") {
          addClick({ kind: "toolbar-add", tag: "button", text: "메뉴 추가", ariaLabel: "" });
        } else if (SCENARIO === "noadd") {
          // 추가 버튼이 없는 화면
        } else if (st.paletteCollapsed) {
          addClick({ kind: "expand-palette", tag: "button", text: "", ariaLabel: "게시판 추가 패널 열기" });
        } else {
          addClick({ kind: "add-palette", tag: "button", text: "", ariaLabel: "메뉴 추가: 통합 게시판" });
        }
        if (st.addDialogOpen) {
          addClick({ kind: "add-dialog-option", tag: "button", text: "", ariaLabel: "메뉴 추가: 통합 게시판", inDialog: true });
          addClick({ kind: "close-dialog", tag: "button", text: "닫기", ariaLabel: "", inDialog: true });
        }
        const sel = currentSelected(page);
        if (sel) {
          const inp = addEl({ kind: "menu-name-input", tag: "input", ariaLabel: "메뉴명", value: sel.menuName });
          inputs.push({ ref: inp.ref, tag: "input", type: "text", ariaLabel: "메뉴명", placeholder: "메뉴명을 입력해 주세요", value: sel.menuName, disabled: false });
          if (SHOW_WRITE) {
            const cb = addClick({ kind: "combobox", tag: "button", role: "combobox", text: levelName(sel.writeLevel), ariaLabel: "글쓰기", field: "write" });
            void cb;
          }
          if (SHOW_COMMENT) {
            addClick({ kind: "combobox", tag: "button", role: "combobox", text: levelName(sel.commentWriteLevel), ariaLabel: "댓글쓰기", field: "comment" });
          }
          if (SHOW_READ) {
            addClick({ kind: "combobox", tag: "button", role: "combobox", text: levelName(sel.readLevel), ariaLabel: "읽기", field: "read" });
          }
          if (st.openSelectField) {
            const field = st.openSelectField;
            const opts = field === "read" ? ["전체공개", ...LEVELS.map((l) => l.levelName)] : LEVELS.map((l) => l.levelName);
            for (const o of opts) {
              addClick({ kind: "option", tag: "div", role: "option", text: o, ariaLabel: "", field, label: o, inDialog: SCENARIO === "mobile" || true });
            }
          }
          if (SCENARIO !== "nosave") {
            addClick({ kind: "save", tag: "button", text: "저장하기", ariaLabel: "" });
          }
        }
      }
    }
  } else if (mode === "blank") {
    text = SCENARIO === "fallback" ? "페이지를 찾을 수 없습니다." : "페이지를 찾을 수 없습니다.";
  }

  page._refs = refs;
  return {
    url: page._currentUrl,
    title: mode === "login" ? "네이버 로그인" : mode === "studio-board" || mode === "studio-home" ? "네이버 카페 스튜디오" : "네이버 카페",
    text,
    clickables,
    inputs,
    comboboxes,
    dialogs,
    listItems,
  };
}

function addDraft(page) {
  const st = currentStore(page);
  const key = "draft-" + ++st.draftSeq;
  const m = {
    key,
    menuId: 0,
    menuType: "NORMAL_BOARD",
    menuName: "새로운 통합게시판",
    draft: true,
    writeLevel: LOWEST,
    commentWriteLevel: LOWEST,
    readLevel: LOWEST,
  };
  st.menus.push(m);
  st.selectedKey = key;
  st.openSelectField = null;
  persistStores();
  emit({ type: "addMenu", cafeId: page._currentCafeId, key, menuName: m.menuName });
}

function chooseOption(page, field, label) {
  const st = currentStore(page);
  const m = currentSelected(page);
  if (!st || !m) return;
  st.openSelectField = null;
  const val = levelValue(label);
  if (val == null) return;
  const next = Object.assign({}, m);
  const fieldKey = field === "write" ? "writeLevel" : field === "comment" ? "commentWriteLevel" : "readLevel";
  next[fieldKey] = val;
  const hasComment = SHOW_COMMENT && next.commentWriteLevel != null;
  let msg = null;
  if (next.readLevel != null && next.writeLevel != null && next.readLevel > next.writeLevel) {
    msg = "읽기 등급을 글쓰기 등급 이하로 설정해 주세요.";
  } else if (hasComment && next.readLevel > next.commentWriteLevel) {
    msg = "읽기 등급을 댓글쓰기 등급 이하로 설정해 주세요.";
  } else if (hasComment && next.commentWriteLevel > next.writeLevel) {
    msg = "댓글쓰기 권한을 글쓰기 등급 이하로 설정해 주세요.";
  }
  if (msg) {
    st.alert = { type: "error", text: msg };
    emit({ type: "permViolation", field, label, message: msg });
    return;
  }
  m[fieldKey] = val;
  persistStores();
  emit({ type: "selectOption", field, label, value: val, menuName: m.menuName });
}

function handleSave(page) {
  const st = currentStore(page);
  const m = currentSelected(page);
  if (!st || !m) return;
  if (SCENARIO === "savefail") {
    st.alert = { type: "error", text: "저장에 실패했습니다. 잠시 후 다시 시도해 주세요." };
    emit({ type: "saveFail", cafeId: page._currentCafeId, menuName: m.menuName });
    return;
  }
  if (SCENARIO === "phonysuccess") {
    st.selectedKey = null;
    st.alert = { type: "success", text: "성공적으로 반영되었습니다." };
    emit({ type: "savePhonySuccess", cafeId: page._currentCafeId, menuName: m.menuName });
    return;
  }
  if (!String(m.menuName || "").trim()) {
    st.alert = { type: "error", text: "메뉴명을 입력해 주세요." };
    return;
  }
  if (m.draft) {
    m.menuId = st.nextMenuId++;
    m.draft = false;
  }
  const saved = {
    type: "saveMenu",
    cafeId: page._currentCafeId,
    menuId: m.menuId,
    menuName: m.menuName,
    writeLevel: m.writeLevel,
    commentWriteLevel: m.commentWriteLevel,
    readLevel: m.readLevel,
    write: levelName(m.writeLevel),
    comment: levelName(m.commentWriteLevel),
    read: levelName(m.readLevel),
  };
  emit(saved);
  persistStores();
  st.selectedKey = null;
  st.openSelectField = null;
  st.alert = { type: "success", text: "성공적으로 반영되었습니다." };
}

function clickRef(page, selector) {
  const m = String(selector || "").match(/data-cms-ref="([^"]+)"/);
  if (!m) throw new Error("mock: unknown selector " + selector);
  const el = page._refs.get(m[1]);
  if (!el) throw new Error("mock: element not found for ref " + m[1]);
  const st = currentStore(page);
  switch (el.kind) {
    case "add-palette":
    case "add-dialog-option":
      if (SCENARIO === "addnoform") {
        emit({ type: "click", target: "add-noop" });
        return;
      }
      addDraft(page);
      if (st) st.addDialogOpen = false;
      return;
    case "toolbar-add":
      if (st) st.addDialogOpen = true;
      emit({ type: "click", target: "toolbar-add" });
      return;
    case "expand-palette":
      if (st) st.paletteCollapsed = false;
      emit({ type: "click", target: "expand-palette" });
      return;
    case "combobox":
      if (st) st.openSelectField = el.field;
      emit({ type: "openSelect", field: el.field, menuName: currentSelected(page) ? currentSelected(page).menuName : null });
      return;
    case "option":
      chooseOption(page, el.field, el.label);
      return;
    case "save":
      handleSave(page);
      return;
    case "confirm":
      if (st) {
        if (st.alert) emit({ type: "confirmAlert", kind: st.alert.type });
        st.alert = null;
      }
      return;
    case "close-dialog":
      if (st) st.addDialogOpen = false;
      return;
    case "cafe-manage-link":
      page._mode = "studio-home";
      page._currentUrl = "https://studio.cafe.naver.com/";
      page._currentCafeId = page._lastSlugCafeId;
      emit({ type: "click", target: "cafe-manage-link", cafeId: page._currentCafeId });
      return;
    case "studio-nav-board":
      page._mode = "studio-board";
      page._currentUrl = `https://studio.cafe.naver.com/@${page._currentCafeId}/article/board`;
      emit({ type: "board-open", cafeId: page._currentCafeId, via: "fallback" });
      return;
    default:
      emit({ type: "click", target: el.kind });
  }
}

function fillRef(page, selector, value) {
  const m = String(selector || "").match(/data-cms-ref="([^"]+)"/);
  if (!m) throw new Error("mock: unknown selector " + selector);
  const el = page._refs.get(m[1]);
  if (!el) throw new Error("mock: element not found for ref " + m[1]);
  if (el.kind === "menu-name-input") {
    const sel = currentSelected(page);
    if (sel) sel.menuName = String(value);
    persistStores();
    emit({ type: "fill", field: "메뉴명", value: String(value), cafeId: page._currentCafeId });
    return;
  }
  throw new Error("mock: fill not supported for " + el.kind);
}

function apiManageMenus(cafeId) {
  if (SCENARIO === "api-fail") return { status: 500, ok: false, text: JSON.stringify({ message: "mock api failure" }) };
  if (SCENARIO === "nologin") return { status: 401, ok: false, text: JSON.stringify({ errorCode: "0000003", detail: "로그인이 필요합니다." }) };
  const st = getStore(cafeId);
  const body = {
    menus: st.menus.filter((m) => !m.draft).map((m) => ({ menuId: m.menuId, menuName: m.menuName, menuType: m.menuType, depth: 0 })),
    palette: {
      basic: [{ menuType: "ALL_ARTICLES", menuName: "전체글보기", addable: false }],
      normal: [{ menuType: "NORMAL_BOARD", menuName: "통합 게시판", addable: true }],
      manageTool: [],
    },
    cafeConditions: { gradeCafe: SCENARIO !== "nograde", nonGradeCafe: SCENARIO === "nograde", publicCafe: true, privateCafe: false },
  };
  return { status: 200, ok: true, text: JSON.stringify(body) };
}

function apiManagementContext() {
  const body = {
    levelOptions: LEVELS,
    cafeConditions: { gradeCafe: SCENARIO !== "nograde", nonGradeCafe: SCENARIO === "nograde", publicCafe: true, privateCafe: false },
  };
  return { status: 200, ok: true, text: JSON.stringify(body) };
}

function apiMenuSetting(cafeId, menuId) {
  const st = getStore(cafeId);
  const m = st.menus.find((x) => !x.draft && Number(x.menuId) === Number(menuId));
  if (!m) return { status: 404, ok: false, text: JSON.stringify({ message: "not found" }) };
  return {
    status: 200,
    ok: true,
    text: JSON.stringify({
      menuId: m.menuId,
      menuName: m.menuName,
      menuType: m.menuType,
      writeLevel: m.writeLevel,
      commentWriteLevel: SHOW_COMMENT ? m.commentWriteLevel : null,
      readLevel: SHOW_READ ? m.readLevel : null,
      showCommentWriteLevel: SHOW_COMMENT,
    }),
  };
}

class MockLocator {
  constructor(page, selector) {
    this.page = page;
    this.selector = selector;
  }
  async count() {
    const m = this.selector.match(/data-cms-ref="([^"]+)"/);
    return m && this.page._refs.get(m[1]) ? 1 : 0;
  }
  first() {
    return this;
  }
  async scrollIntoViewIfNeeded() {}
  async click() {
    clickRef(this.page, this.selector);
  }
  async fill(value) {
    fillRef(this.page, this.selector, value);
  }
  async isVisible() {
    return true;
  }
  async innerText() {
    const m = this.selector.match(/data-cms-ref="([^"]+)"/);
    const el = m ? this.page._refs.get(m[1]) : null;
    return el ? String(el.text || el.value || "") : "";
  }
  async getAttribute(name) {
    const m = this.selector.match(/data-cms-ref="([^"]+)"/);
    const el = m ? this.page._refs.get(m[1]) : null;
    if (!el) return null;
    return el[name] != null ? String(el[name]) : null;
  }
}

const page = {
  _currentUrl: "about:blank",
  _mode: "blank",
  _currentCafeId: null,
  _lastSlugCafeId: null,
  _currentSlug: null,
  _refs: new Map(),
  _dialogHandlers: [],

  on(event, cb) {
    if (event === "dialog") this._dialogHandlers.push(cb);
  },
  frames() {
    return [this];
  },
  url() {
    return this._currentUrl;
  },
  async title() {
    if (this._mode === "login") return "네이버 로그인";
    if (this._mode === "studio-board" || this._mode === "studio-home") return "네이버 카페 스튜디오";
    return "네이버 카페";
  },
  async goto(url) {
    const u = String(url);
    emit({ type: "goto", url: u });
    this._currentUrl = u;
    if (SCENARIO === "loginredirect" && /studio\.cafe\.naver\.com/.test(u)) {
      this._mode = "login";
      this._currentUrl = "https://nid.naver.com/nidlogin.login?mode=form&url=https%3A%2F%2Fstudio.cafe.naver.com";
      return { status: () => 200 };
    }
    const sm = u.match(/studio\.cafe\.naver\.com\/@(\d+)\/article\/board/);
    if (sm) {
      if (SCENARIO === "fallback") {
        this._mode = "blank";
        return { status: () => 200 };
      }
      this._mode = "studio-board";
      this._currentCafeId = sm[1];
      const st = getStore(this._currentCafeId);
      st.selectedKey = null;
      st.openSelectField = null;
      st.alert = null;
      st.addDialogOpen = false;
      st.paletteCollapsed = false;
      emit({ type: "board-open", cafeId: this._currentCafeId, via: "direct" });
      return { status: () => 200 };
    }
    if (/studio\.cafe\.naver\.com/.test(u)) {
      this._mode = "studio-home";
      return { status: () => 200 };
    }
    const pm = u.match(/cafe\.naver\.com\/(moneysidejobnote|savejeongins)(?:[/?#]|$)/);
    if (pm) {
      this._currentSlug = pm[1];
      this._lastSlugCafeId = SLUG_TO_ID[pm[1]];
      this._currentCafeId = this._lastSlugCafeId;
      getStore(this._lastSlugCafeId);
      this._mode = "cafe-public";
      emit({ type: "public-open", slug: pm[1], cafeId: this._lastSlugCafeId });
      return { status: () => 200 };
    }
    this._mode = "blank";
    return { status: () => 200 };
  },
  async content() {
    if (this._mode === "cafe-public") {
      return `<html><head><title>${CAFE_NAMES[this._lastSlugCafeId] || "네이버 카페"}</title></head><body><div>https://cafe.naver.com/f-e/cafes/${this._lastSlugCafeId}</div><a href="/ArticleList.nhn?search.clubid=${this._lastSlugCafeId}&search.menuid=1">자유게시판</a></body></html>`;
    }
    if (this._mode === "studio-board") {
      const st = currentStore(this);
      const items = st ? st.menus.filter((m) => !m.draft).map((m) => `<li data-menu-key="${m.key}">${m.menuName}</li>`).join("") : "";
      return `<html><head><title>네이버 카페 스튜디오</title></head><body><h1>게시판 관리</h1><div data-dialog-scope="board-menu-settings"></div><ul>${items}</ul></body></html>`;
    }
    if (this._mode === "login") return "<html><body>네이버 로그인</body></html>";
    return "<html><body>페이지를 찾을 수 없습니다.</body></html>";
  },
  async evaluate(fn, arg) {
    if (arg && typeof arg === "object" && typeof arg.kind === "string") {
      const url = String(arg.url || "");
      const cm = url.match(/\/cafes\/(\d+)/);
      const cafeId = cm ? cm[1] : this._currentCafeId;
      if (arg.kind === "cafeMenuApi") return apiManageMenus(cafeId);
      if (arg.kind === "cafeMenuContext") return apiManagementContext(cafeId);
      if (arg.kind === "cafeMenuSetting") {
        const mm = url.match(/manage-menus\/(\d+)\/setting/);
        return apiMenuSetting(cafeId, mm ? mm[1] : 0);
      }
      return null;
    }
    const src = String(fn);
    if (/cmsScanDocument/.test(src)) return buildScan(this);
    return null;
  },
  locator(selector) {
    return new MockLocator(this, String(selector));
  },
  keyboard: {
    press: async (keys) => {
      const st = currentStore(this);
      if (st && /Escape/i.test(keys)) st.openSelectField = null;
      emit({ type: "keyboard", keys });
    },
  },
  async screenshot(opts = {}) {
    if (opts && opts.path) {
      try {
        fs.mkdirSync(path.dirname(opts.path), { recursive: true });
        fs.writeFileSync(
          opts.path,
          Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            "base64"
          )
        );
      } catch (e) {}
    }
    return Buffer.alloc(0);
  },
  async close() {},
  async bringToFront() {},
  waitForTimeout(ms) {
    return new Promise((r) => setTimeout(r, Math.min(ms, 5)));
  },
};

export const chromium = {
  async launchPersistentContext(profileDir) {
    emit({ type: "launch", profile: profileDir });
    page._mode = "blank";
    page._currentUrl = "about:blank";
    page._currentCafeId = null;
    page._refs = new Map();
    return {
      setDefaultTimeout() {},
      async grantPermissions() {},
      async cookies() {
        if (SCENARIO === "nologin") return [];
        return [{ name: "NID_AUT", domain: ".naver.com" }, { name: "NID_SES", domain: ".naver.com" }];
      },
      pages() {
        return [page];
      },
      async newPage() {
        return page;
      },
      async close() {
        emit({ type: "context-close" });
      },
      on() {},
    };
  },
};

export default { chromium };
