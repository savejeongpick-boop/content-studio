// tools/banner_mock_browser.mjs
// cafe_banner_setup.mjs 의 흐름을 실제 브라우저/네이버 로그인 없이 검증하는 mock Playwright 모듈.
// 사용(테스트에서만):
//   CAFE_BANNER_MOCK_BROWSER=<이 파일> CAFE_BANNER_MOCK_SCENARIO=fresh|noform|nosave|savefail|phonysuccess|
//     nologin|loginredirect|nofile|nourl|uploadfail|nobanner|partial|legacyform|diagslow|diagstuck|onlynew
//
// 2026-12-23 실측 진단(diag_banner_savejeongins_20261223-183807.json) 반영:
//   - 편집 화면은 FullPageDialog(role="dialog") 안 → 편집 버튼·입력칸 inDialog=true, 편집 dialog 도 dialogs 에 포함
//   - 알림은 role="alertdialog" (저장 성공/오류 판별은 alertdialog 만 봄)
//   - '적용 게시판' 선택 버튼은 text '추가' + ctx '적용 게시판 0 추가' (실제 FormRow 구조)
//   - 목록 URL 은 ?tab=general 로 정규화, 편집 직접 URL ?tab=general&formId=new → 글양식 만들기 편집 화면
//   - diagslow: 목록 첫 4스캔은 사이드바 링크+disabled '글양식 만들기'만(로딩) → 이후 목록
//   - diagstuck: 목록·편집 URL 둘 다 사이드바 레거시 링크 5개만(links) → 실측 진단과 같은 tried 모양
//   - onlynew: 양식이 생길 때까지 목록은 로딩 상태, 편집 URL 은 열림(폴백 검증)
//
// 2026-12-23 Cafe studio v26.1221.0 프런트 번들(form.Cq7gjHSW.js)에서 확인한 '글양식 > 배너' 화면 구조를 본떴다:
//   - 목록: '글양식 만들기' 버튼, 글양식 행(제목 버튼 + '수정'/'삭제')
//   - 편집: 양식 제목 input(placeholder '제목을 입력해 주세요.'), button[role="switch"][aria-label="배너"]
//           → ON 이면 '이미지 추가'(배너 없음) / '이미지 수정'(배너 있음) 버튼, '적용 게시판 선택', '저장하기'
//   - 배너 대화상자('이미지 추가'): '배너 추가'(최대 6), 카드 data-testid="article-form-banner-card-<id>",
//           input[type=file][aria-label="배너 이미지 파일 선택"](sr-only), 버튼 '선택'(파일 선택기),
//           input#banner-url-<id>(placeholder 'http:// 또는 https://로 시작하는 URL'),
//           input#banner-alt-<id>(placeholder '배너 내용과 동일한 텍스트 문구 입력'), '추가하기'
//   - 적용 게시판 선택: 체크박스(role=checkbox) + '확인'
//   - 저장 성공 알림: '글양식이 저장되었습니다.' + '확인'
//   - 레거시(legacyform 시나리오): cafe.naver.com/ManageLayout.nhn?clubid=<id> 에 단순 배너 업로드 폼(파일+URL+설명+'저장')
// (실제 네이버 화면 대상 DOM 검증은 아직 하지 않았다 — PC 전용 원칙)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SCENARIO = process.env.CAFE_BANNER_MOCK_SCENARIO || "fresh";
const LOG_PATH = process.env.CAFE_BANNER_MOCK_LOG || "";
const STORE_PATH = process.env.CAFE_BANNER_HOME ? path.join(process.env.CAFE_BANNER_HOME, "banner_mock_store.json") : "";

const FORM_TITLE = "카온다 제휴 배너";
const ALT_TEXT = "[광고·제휴] 카온다 신차 장기렌트 — 홈페이지 바로가기";
const LINK_BY_ID = {
  "31837326": "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe",
  "31837305": "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe",
};
const SLUG_BY_ID = { "31837326": "moneysidejobnote", "31837305": "savejeongins" };

// 실측 진단(diag_banner_savejeongins_20261223-183807.json)의 info.tried 에 기록된 Studio 사이드바 레거시 링크 5개 그대로.
function studioChromeLinks(cafeId) {
  const slug = SLUG_BY_ID[cafeId] || "cafe";
  return [
    { text: "글양식", href: `https://cafe.naver.com/ManageArticleForm.nhn?clubid=${cafeId}&type=seone&boardType=L` },
    { text: "스킨", href: `https://cafe.naver.com/ManageSkin.nhn?clubid=${cafeId}` },
    { text: "타이틀", href: `https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=${cafeId}` },
    { text: "카페 대문", href: `https://cafe.naver.com/ManageGateEditor.nhn?clubid=${cafeId}` },
    { text: "지난 카페 대문", href: `https://cafe.naver.com/${slug}.cafe?iframe_url=/CafeGateHistory.nhn?clubid=${cafeId}` },
  ];
}
const STUDIO_CHROME_TEXT = "네이버 카페 스튜디오 카페 관리 홈 게시판·글 꾸미기 레이아웃 스킨 타이틀 카페 대문 지난 카페 대문 글양식";

export const MENUS_BY_ID = {
  "31837326": [
    { menuId: 1, menuName: "공지사항·이용규칙" },
    { menuId: 2, menuName: "가입인사" },
    { menuId: 3, menuName: "출석체크" },
    { menuId: 4, menuName: "무료 자료·템플릿" },
    { menuId: 5, menuName: "부업·수익화 기록" },
    { menuId: 6, menuName: "배당·주식·세금 정리" },
    { menuId: 7, menuName: "엑셀·업무 자동화 Q&A" },
    { menuId: 8, menuName: "추천 도구·쇼핑커넥트" },
    { menuId: 9, menuName: "자유게시판" },
  ],
  "31837305": [
    { menuId: 1, menuName: "공지사항·광고/영업 금지 규칙" },
    { menuId: 2, menuName: "가입인사" },
    { menuId: 3, menuName: "출석체크" },
    { menuId: 4, menuName: "보험금 청구·서류 체크리스트" },
    { menuId: 5, menuName: "약관·용어 쉽게 읽기" },
    { menuId: 6, menuName: "생활·건강·병원비 정보" },
    { menuId: 7, menuName: "자유 질문방" },
    { menuId: 8, menuName: "자유게시판" },
  ],
};

function emit(ev) {
  if (!LOG_PATH) return;
  try {
    fs.appendFileSync(LOG_PATH, JSON.stringify(Object.assign({ scenario: SCENARIO }, ev)) + "\n", "utf8");
  } catch (e) {}
}

// ---------------------------------------------------------------- store (프로세스가 바뀌어도 유지)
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
function newCafeStore(cafeId) {
  const st = { forms: [], nextFormId: 1, nextBannerId: 1, generic: [] };
  if (SCENARIO === "partial") {
    st.forms.push({
      formId: 1,
      title: FORM_TITLE,
      banners: [{ bannerId: 1, fileName: "caronda-banner-wide-v2.png", linkUrl: LINK_BY_ID[cafeId] || "", altText: ALT_TEXT }],
      menus: [1, 2, 3],
    });
    st.nextFormId = 2;
    st.nextBannerId = 2;
  }
  return st;
}
function getStore(cafeId) {
  const id = String(cafeId || "");
  if (!id) return null;
  if (!stores[id]) {
    stores[id] = newCafeStore(id);
    persistStores();
  }
  return stores[id];
}

// ---------------------------------------------------------------- scan snapshot
function buildScan(page) {
  const refs = new Map();
  let seq = 0;
  const add = (kind, extra) => {
    const ref = "cms-" + ++seq;
    const el = Object.assign({ ref, kind }, extra || {});
    refs.set(ref, el);
    return el;
  };
  const clickables = [];
  const inputs = [];
  const fileInputs = [];
  const dialogs = [];
  const rows = [];
  const images = [];
  const addClick = (kind, o) => {
    const el = add(kind, o);
    clickables.push({
      ref: el.ref,
      tag: el.tag || "button",
      role: el.role || "",
      text: el.text || "",
      ariaLabel: el.ariaLabel || "",
      disabled: !!el.disabled,
      inDialog: !!el.inDialog,
      checked: el.checked === undefined ? null : el.checked,
      href: el.href || "",
      id: el.id || "",
      scope: el.scope || "",
      ctx: el.ctx || "",
    });
    return el;
  };
  const addInput = (kind, o) => {
    const el = add(kind, o);
    inputs.push({
      ref: el.ref,
      tag: "input",
      type: el.type || "text",
      ariaLabel: el.ariaLabel || "",
      placeholder: el.placeholder || "",
      value: el.value == null ? "" : String(el.value),
      disabled: !!el.disabled,
      readonly: !!el.readonly,
      maxLength: el.maxLength == null ? null : el.maxLength,
      id: el.id || "",
      name: el.name || "",
      scope: el.scope || "",
      ctx: el.ctx || "",
    });
    return el;
  };

  let text = "";
  const mode = page._mode;
  const cafeId = page._cafeId ? String(page._cafeId) : "";
  const st = getStore(cafeId);

  if (mode === "login") {
    text = "네이버 로그인 아이디 비밀번호 로그인 상태 유지";
  } else if (mode === "blank") {
    text = "페이지를 찾을 수 없습니다.";
  } else if (mode === "forbidden") {
    text = "접근 권한이 없습니다. 카페 관리자만 이용할 수 있습니다.";
  } else if (mode === "form-list") {
    const forms = st ? st.forms : [];
    // 실측 진단 재현용: diagslow = 첫 4스캔은 사이드바 크롬만(글양식 만들기 disabled=로딩), diagstuck = 영구히 사이드바 링크만(status links),
    // onlynew = 양식이 생기기 전까지 목록 대신 로딩 상태, 양식이 저장된 뒤 재방문하면 목록이 뜸.
    let chromeOnly = false;
    if (SCENARIO === "diagstuck") chromeOnly = true;
    if (SCENARIO === "diagslow") {
      chromeOnly = (page._listBootScans || 0) < 4;
      page._listBootScans = (page._listBootScans || 0) + 1;
    }
    if (SCENARIO === "onlynew" && (!st || !st.forms || st.forms.length === 0)) chromeOnly = true;
    if (chromeOnly) {
      text = STUDIO_CHROME_TEXT;
      for (const l of studioChromeLinks(cafeId)) addClick("sidebar-link", { tag: "a", text: l.text, href: l.href });
      if (SCENARIO !== "diagstuck") addClick("create-form-disabled", { tag: "button", text: "글양식 만들기", disabled: true });
    } else {
      text = "글양식 스마트에디터 ONE으로 게시글을 작성할 때 적용됩니다. 양식 제목 적용 게시판 관리" + (forms.length ? "" : " 설정된 글양식이 없습니다.");
      for (const f of forms) text += " " + f.title;
      if (SCENARIO !== "noform") {
        addClick("tab-chip", { tag: "button", role: "tab", text: "통합게시판", checked: "true" });
        addClick("tab-chip", { tag: "button", role: "tab", text: "상품등록게시판", checked: "false" });
        addClick("create-form", { tag: "button", text: "글양식 만들기" });
        for (const f of forms) {
          const scope = `article-form-row-${f.formId}`;
          const ctx = `${f.title} 적용 게시판 수정 삭제`;
          addClick("edit-form", { tag: "button", text: f.title, scope, ctx, formId: f.formId });
          addClick("edit-form", { tag: "button", text: "수정", scope, ctx, formId: f.formId });
          addClick("delete-form", { tag: "button", text: "삭제", scope, ctx, formId: f.formId });
          rows.push({ key: scope, text: f.title, visible: true });
        }
      }
    }
  } else if (mode === "studio-chrome") {
    text = STUDIO_CHROME_TEXT;
    for (const l of studioChromeLinks(cafeId)) addClick("sidebar-link", { tag: "a", text: l.text, href: l.href });
    if (page._chromeLoading) addClick("create-form-disabled", { tag: "button", text: "글양식 만들기", disabled: true });
  } else if (mode === "form-edit") {
    const d = page._draft;
    // 실제 Studio 편집 화면은 FullPageDialog(role=dialog) 안에 렌더링된다 → 편집 화면의 버튼·입력칸은 inDialog=true.
    text = `글양식 ${d.formId == null ? "글양식 만들기" : "글양식 수정"} 양식 제목 적용 게시판 추가`;
    add("dialog");
    dialogs.push({ text: `글양식 ${d.formId == null ? "글양식 만들기" : "글양식 수정"} 양식 제목 적용 게시판 배너`, role: "dialog", ref: "cms-" + seq });
    addInput("title-input", { ariaLabel: "", placeholder: "제목을 입력해 주세요.", value: d.title || "", maxLength: 31, inDialog: true });
    if (SCENARIO !== "nobanner") {
      addClick("banner-switch", { tag: "button", role: "switch", ariaLabel: "배너", checked: d.bannerOn ? "true" : "false", inDialog: true });
    }
    text += d.bannerOn ? " 배너를 사용합니다." : " 배너를 사용하지 않습니다.";
    if (d.bannerOn) {
      const entryText = d.banners.length ? "이미지 수정" : "이미지 추가";
      addClick("banner-entry", { tag: "button", text: entryText, inDialog: true });
      text += " " + entryText;
      for (const b of d.banners) text += " 배너 이미지 등록 " + (b.fileName || "배너");
    }
    addClick("board-select-open", { tag: "button", text: "추가", ctx: "적용 게시판 0 추가", inDialog: true });
    if (SCENARIO !== "nosave") addClick("save-form", { tag: "button", text: "저장하기", inDialog: true });
    addClick("cancel-form", { tag: "button", text: "목록", inDialog: true });

    if (page._dialogOpen) {
      add("dialog");
      dialogs.push({ text: "이미지 추가 배너 이미지와 URL을 설정합니다. 배너 이미지를 등록합니다.", role: "dialog", ref: "cms-" + seq });
      const cards = page._dialogBanners || [];
      if (cards.length < 6) addClick("add-banner-card", { tag: "button", text: "배너 추가", inDialog: true });
      for (const b of cards) {
        const scope = `article-form-banner-card-${b.bannerId}`;
        text += ` 배너 이미지 등록 이미지 URL 입력 대체 텍스트 배너 ${b.bannerId} 삭제`;
        addInput("banner-image", { ariaLabel: "이미지", placeholder: "이미지 추가", value: b.fileName || "", readonly: true, scope, id: `banner-image-${b.bannerId}`, bannerId: b.bannerId });
        addClick("choose-file", { tag: "button", text: "선택", inDialog: true, scope, bannerId: b.bannerId });
        if (SCENARIO !== "nourl") {
          addInput("banner-url", { ariaLabel: "URL 입력", placeholder: "http:// 또는 https://로 시작하는 URL", value: b.linkUrl || "", scope, id: `banner-url-${b.bannerId}`, bannerId: b.bannerId });
          addInput("banner-alt", { ariaLabel: "대체 텍스트", placeholder: "배너 내용과 동일한 텍스트 문구 입력", value: b.altText || "", scope, id: `banner-alt-${b.bannerId}`, bannerId: b.bannerId });
        }
        addClick("remove-banner", { tag: "button", text: "", ariaLabel: `배너 ${b.bannerId} 삭제`, inDialog: true, scope, bannerId: b.bannerId });
      }
      addClick("dialog-confirm", { tag: "button", text: "추가하기", inDialog: true });
      if (SCENARIO !== "nofile") {
        add("file-input");
        fileInputs.push({
          ref: "cms-" + seq,
          id: "",
          name: "",
          ariaLabel: "배너 이미지 파일 선택",
          accept: ".jpg,.jpeg,.png,image/*",
          disabled: false,
          inDialog: true,
          scope: "",
        });
      }
    }

    if (page._boardDialogOpen) {
      add("dialog");
      dialogs.push({ text: "적용 게시판 선택 최대 20개까지 선택할 수 있습니다. 글양식을 적용할 게시판을 선택합니다.", role: "dialog", ref: "cms-" + seq });
      for (const m of MENUS_BY_ID[cafeId] || []) {
        const other = (st ? st.forms : []).some((f) => f.formId !== d.formId && (f.menus || []).includes(m.menuId));
        const ctx = m.menuName + (other ? " (다른 글양식 적용중)" : "");
        addClick("board-checkbox", {
          tag: "button",
          role: "checkbox",
          ariaLabel: m.menuName,
          text: "",
          checked: page._boardChecked.has(m.menuId) ? "true" : "false",
          inDialog: true,
          ctx,
          menuId: m.menuId,
        });
        text += " " + ctx;
      }
      addClick("board-confirm", { tag: "button", text: "확인", inDialog: true });
    }
  } else if (mode === "generic-banner") {
    const gf = page._genericForm;
    text = "꾸미기 레이아웃 배너 관리 배너 이미지 링크 URL 설명 대체 텍스트 저장";
    for (const g of (st && st.generic) || []) text += " " + (g.linkUrl || "") + " " + (g.fileName || "");
    if (gf.fileName) text += " " + gf.fileName;
    add("file-input");
    fileInputs.push({ ref: "cms-" + seq, id: "generic-file", name: "bannerFile", ariaLabel: "배너 이미지", accept: "image/*", disabled: false, inDialog: false, scope: "" });
    addInput("generic-url", { ariaLabel: "링크 URL", placeholder: "http:// 또는 https://로 시작하는 URL", value: gf.linkUrl || "", id: "generic-url" });
    addInput("generic-alt", { ariaLabel: "설명", placeholder: "대체 텍스트", value: gf.altText || "", id: "generic-alt" });
    addClick("generic-save", { tag: "button", text: "저장" });
  }

  if (page._alert) {
    add("dialog");
    dialogs.push({ text: page._alert, role: "alertdialog", ref: "cms-" + seq });
    addClick("alert-confirm", { tag: "button", text: "확인", inDialog: true });
    text += " " + page._alert;
  }

  page._refs = refs;
  return {
    url: page._currentUrl,
    title: mode === "login" ? "네이버 로그인" : mode === "form-list" || mode === "form-edit" || mode === "studio-chrome" ? "네이버 카페 스튜디오" : "네이버 카페",
    text,
    clickables,
    inputs,
    fileInputs,
    dialogs,
    rows,
    images,
  };
}

// ---------------------------------------------------------------- actions

function resetPageState(page, cafeId) {
  page._cafeId = cafeId ? String(cafeId) : page._cafeId;
  page._dialogOpen = false;
  page._boardDialogOpen = false;
  page._boardChecked = new Set();
  page._alert = null;
  page._afterAlert = null;
  page._dialogBanners = [];
  page._draft = { formId: null, title: "", banners: [], menus: [], bannerOn: false };
  page._genericForm = { fileName: "", linkUrl: "", altText: "" };
  page._chooserTarget = null;
}

function startNewForm(page) {
  resetPageState(page);
  page._mode = "form-edit";
  page._draft = { formId: null, title: "", banners: [], menus: [], bannerOn: false };
  emit({ type: "createForm", cafeId: page._cafeId });
}

function openForm(page, formId) {
  const st = getStore(page._cafeId);
  const f = st ? st.forms.find((x) => Number(x.formId) === Number(formId)) : null;
  if (!f) return;
  resetPageState(page);
  page._mode = "form-edit";
  page._draft = {
    formId: f.formId,
    title: f.title,
    banners: (f.banners || []).map((b) => Object.assign({}, b)),
    menus: (f.menus || []).slice(),
    bannerOn: (f.banners || []).length > 0,
  };
  emit({ type: "editForm", cafeId: page._cafeId, formId: f.formId, title: f.title });
}

function openBannerDialog(page) {
  const st = getStore(page._cafeId);
  const d = page._draft;
  page._dialogOpen = true;
  if (d.banners.length) {
    page._dialogBanners = d.banners.map((b) => Object.assign({}, b));
  } else {
    page._dialogBanners = [{ bannerId: st.nextBannerId++, fileName: "", linkUrl: "", altText: "" }];
    persistStores();
  }
  emit({ type: "openBannerDialog", cafeId: page._cafeId, cards: page._dialogBanners.length });
}

function emitChooser(page) {
  const chooser = {
    setFiles: async (filePath) => {
      const targetId = page._chooserTarget;
      if (SCENARIO === "uploadfail") {
        page._alert = "일시적으로 이미지 등록에 실패했습니다. 잠시 후에 다시 등록해 주세요.";
        emit({ type: "uploadFail", cafeId: page._cafeId, bannerId: targetId });
        return;
      }
      const base = path.basename(String(filePath));
      const card = (page._dialogBanners || []).find((b) => b.bannerId === targetId);
      if (!card) return;
      card.fileName = base;
      card.path = String(filePath);
      if (!card.altText) card.altText = ""; // AI 추천은 실제 화면에서 비동기로 채워짐 — 우리가 바로 정본 alt로 덮어쓴다
      emit({ type: "uploadBanner", cafeId: page._cafeId, bannerId: targetId, fileName: base });
    },
  };
  if (page._chooserWaiters.length) {
    const w = page._chooserWaiters.shift();
    w.resolve(chooser);
  } else {
    page._pendingChooser = chooser;
  }
}

function handleFileChosenDirect(page, filePath) {
  const base = path.basename(String(filePath));
  if (page._mode === "generic-banner") {
    if (SCENARIO === "uploadfail") {
      page._alert = "일시적으로 이미지 등록에 실패했습니다. 잠시 후에 다시 등록해 주세요.";
      return;
    }
    page._genericForm.fileName = base;
    emit({ type: "uploadGeneric", cafeId: page._cafeId, fileName: base });
    return;
  }
  if (page._mode === "form-edit" && page._dialogOpen) {
    if (SCENARIO === "uploadfail") {
      page._alert = "일시적으로 이미지 등록에 실패했습니다. 잠시 후에 다시 등록해 주세요.";
      return;
    }
    const blank = (page._dialogBanners || []).find((b) => !b.fileName);
    const card = blank || (page._dialogBanners || [])[0];
    if (card) {
      card.fileName = base;
      card.path = String(filePath);
      emit({ type: "uploadBanner", cafeId: page._cafeId, bannerId: card.bannerId, fileName: base });
    }
  }
}

function dialogConfirm(page) {
  const cards = page._dialogBanners || [];
  if (!cards.length) {
    page._alert = "이미지를 추가해 주세요.";
    return;
  }
  for (const c of cards) {
    if (!c.fileName) {
      page._alert = "이미지를 추가해 주세요.";
      return;
    }
    if (!c.linkUrl || !/^https?:\/\//i.test(c.linkUrl)) {
      page._alert = "http://, https://로 시작하는 URL을 입력해 주세요.";
      return;
    }
    if (!String(c.altText || "").trim()) {
      page._alert = "대체 텍스트를 입력해 주세요.";
      return;
    }
  }
  page._draft.banners = cards.map((b) => ({ bannerId: b.bannerId, fileName: b.fileName, linkUrl: b.linkUrl, altText: b.altText }));
  page._draft.bannerOn = page._draft.banners.length > 0;
  page._dialogOpen = false;
  page._dialogBanners = [];
  emit({ type: "dialogConfirmed", cafeId: page._cafeId, banners: page._draft.banners.map((b) => ({ bannerId: b.bannerId, fileName: b.fileName, linkUrl: b.linkUrl, altText: b.altText })) });
}

function boardConfirm(page) {
  if (!page._boardChecked.size) {
    page._alert = "게시판을 선택하세요.";
    return;
  }
  page._draft.menus = [...page._boardChecked].sort((a, b) => a - b);
  page._boardDialogOpen = false;
  emit({ type: "boardApplied", cafeId: page._cafeId, menus: page._draft.menus });
}

function saveForm(page) {
  const d = page._draft;
  const st = getStore(page._cafeId);
  if (!String(d.title || "").trim()) {
    page._alert = "제목을 입력해 주세요.";
    return;
  }
  if (d.bannerOn && (!d.banners || !d.banners.length)) {
    page._alert = "배너를 추가하시거나 사용 안 함으로 설정을 변경해 주세요.";
    return;
  }
  if (SCENARIO === "savefail") {
    page._alert = "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.";
    emit({ type: "saveFail", cafeId: page._cafeId, title: d.title });
    return;
  }
  if (SCENARIO === "phonysuccess") {
    page._alert = "글양식이 저장되었습니다.";
    page._afterAlert = "to-list";
    emit({ type: "savePhonySuccess", cafeId: page._cafeId, title: d.title });
    return;
  }
  const banners = (d.banners || []).map((b) => ({ bannerId: b.bannerId, fileName: b.fileName, linkUrl: b.linkUrl, altText: b.altText }));
  let formId = d.formId;
  if (formId == null) {
    formId = st.nextFormId++;
    st.forms.push({ formId, title: d.title, banners, menus: d.menus.slice() });
  } else {
    const f = st.forms.find((x) => Number(x.formId) === Number(formId));
    if (f) {
      f.title = d.title;
      f.banners = banners;
      f.menus = d.menus.slice();
    }
  }
  d.formId = formId;
  persistStores();
  page._alert = "글양식이 저장되었습니다.";
  page._afterAlert = "to-list";
  emit({ type: "saveForm", cafeId: page._cafeId, formId, title: d.title, banners, menus: d.menus.slice() });
}

function genericSave(page) {
  const st = getStore(page._cafeId);
  const gf = page._genericForm;
  if (!gf.fileName) {
    page._alert = "배너 이미지를 추가해 주세요.";
    return;
  }
  if (!gf.linkUrl || !/^https?:\/\//i.test(gf.linkUrl)) {
    page._alert = "http://, https://로 시작하는 URL을 입력해 주세요.";
    return;
  }
  st.generic.push({ fileName: gf.fileName, linkUrl: gf.linkUrl, altText: gf.altText || "" });
  persistStores();
  page._genericForm = { fileName: "", linkUrl: "", altText: "" };
  page._alert = "저장되었습니다.";
  page._afterAlert = "generic";
  emit({ type: "genericSave", cafeId: page._cafeId, linkUrl: st.generic[st.generic.length - 1].linkUrl, fileName: st.generic[st.generic.length - 1].fileName });
}

function clickRef(page, selector) {
  const m = String(selector || "").match(/data-cms-ref="([^"]+)"/);
  if (!m) throw new Error("mock: unknown selector " + selector);
  const el = page._refs.get(m[1]);
  if (!el) throw new Error("mock: element not found for ref " + m[1]);
  switch (el.kind) {
    case "create-form":
      startNewForm(page);
      return;
    case "edit-form":
      openForm(page, el.formId);
      return;
    case "delete-form":
      emit({ type: "deleteForm", cafeId: page._cafeId, formId: el.formId });
      return;
    case "banner-switch":
      page._draft.bannerOn = !page._draft.bannerOn;
      emit({ type: "toggleBanner", cafeId: page._cafeId, on: page._draft.bannerOn });
      return;
    case "banner-entry":
      openBannerDialog(page);
      return;
    case "add-banner-card": {
      const st = getStore(page._cafeId);
      if ((page._dialogBanners || []).length >= 6) {
        page._alert = "배너는 최대 6개까지 등록할 수 있습니다.";
        return;
      }
      page._dialogBanners.push({ bannerId: st.nextBannerId++, fileName: "", linkUrl: "", altText: "" });
      persistStores();
      emit({ type: "addBannerCard", cafeId: page._cafeId, cards: page._dialogBanners.length });
      return;
    }
    case "choose-file":
      if (SCENARIO === "nofile") {
        emit({ type: "chooseIgnored", cafeId: page._cafeId });
        return;
      }
      page._chooserTarget = el.bannerId;
      page._pendingChooser = null;
      emitChooser(page);
      emit({ type: "chooseFile", cafeId: page._cafeId, bannerId: el.bannerId });
      return;
    case "remove-banner":
      page._dialogBanners = (page._dialogBanners || []).filter((b) => b.bannerId !== el.bannerId);
      return;
    case "dialog-confirm":
      dialogConfirm(page);
      return;
    case "board-select-open":
      page._boardDialogOpen = true;
      page._boardChecked = new Set(page._draft.menus || []);
      emit({ type: "openBoardDialog", cafeId: page._cafeId });
      return;
    case "board-checkbox":
      if (page._boardChecked.has(el.menuId)) page._boardChecked.delete(el.menuId);
      else page._boardChecked.add(el.menuId);
      emit({ type: "checkBoard", cafeId: page._cafeId, menuId: el.menuId });
      return;
    case "board-confirm":
      boardConfirm(page);
      return;
    case "save-form":
      saveForm(page);
      return;
    case "cancel-form":
      page._mode = "form-list";
      resetPageState(page);
      return;
    case "generic-save":
      genericSave(page);
      return;
    case "alert-confirm": {
      const after = page._afterAlert;
      page._alert = null;
      page._afterAlert = null;
      if (after === "to-list") {
        page._mode = "form-list";
        page._editFormId = null;
        resetPageState(page);
      }
      emit({ type: "alertConfirm", cafeId: page._cafeId, after: after || null });
      return;
    }
    default:
      emit({ type: "click", target: el.kind });
  }
}

function fillRef(page, selector, value) {
  const m = String(selector || "").match(/data-cms-ref="([^"]+)"/);
  if (!m) throw new Error("mock: unknown selector " + selector);
  const el = page._refs.get(m[1]);
  if (!el) throw new Error("mock: element not found for ref " + m[1]);
  if (el.kind === "title-input") {
    page._draft.title = String(value);
    emit({ type: "fill", field: "title", value: String(value), cafeId: page._cafeId });
    return;
  }
  if (el.kind === "banner-url") {
    const c = (page._dialogBanners || []).find((b) => b.bannerId === el.bannerId);
    if (c) c.linkUrl = String(value);
    emit({ type: "fill", field: "bannerUrl", bannerId: el.bannerId, value: String(value), cafeId: page._cafeId });
    return;
  }
  if (el.kind === "banner-alt") {
    const c = (page._dialogBanners || []).find((b) => b.bannerId === el.bannerId);
    if (c) c.altText = String(value);
    emit({ type: "fill", field: "bannerAlt", bannerId: el.bannerId, value: String(value), cafeId: page._cafeId });
    return;
  }
  if (el.kind === "generic-url") {
    page._genericForm.linkUrl = String(value);
    emit({ type: "fill", field: "genericUrl", value: String(value), cafeId: page._cafeId });
    return;
  }
  if (el.kind === "generic-alt") {
    page._genericForm.altText = String(value);
    emit({ type: "fill", field: "genericAlt", value: String(value), cafeId: page._cafeId });
    return;
  }
  emit({ type: "fill", field: el.kind, value: String(value), cafeId: page._cafeId });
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
  async setInputFiles(filePath) {
    const m = this.selector.match(/data-cms-ref="([^"]+)"/);
    const el = m ? this.page._refs.get(m[1]) : null;
    if (!el) throw new Error("mock: element not found for ref " + this.selector);
    handleFileChosenDirect(this.page, filePath);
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
  _cafeId: null,
  _refs: new Map(),
  _chooserWaiters: [],
  _pendingChooser: null,
  _chooserTarget: null,
  _dialogOpen: false,
  _boardDialogOpen: false,
  _boardChecked: new Set(),
  _alert: null,
  _afterAlert: null,
  _dialogBanners: [],
  _draft: { formId: null, title: "", banners: [], menus: [], bannerOn: false },
  _genericForm: { fileName: "", linkUrl: "", altText: "" },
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
    if (this._mode === "form-list" || this._mode === "form-edit" || this._mode === "studio-chrome") return "네이버 카페 스튜디오";
    return "네이버 카페";
  },
  async goto(url) {
    const u = String(url);
    emit({ type: "goto", url: u });
    this._currentUrl = u;
    this._alert = null;
    this._afterAlert = null;
    if (SCENARIO === "loginredirect" && /studio\.cafe\.naver\.com/.test(u)) {
      this._mode = "login";
      this._currentUrl = "https://nid.naver.com/nidlogin.login?mode=form&url=https%3A%2F%2Fstudio.cafe.naver.com";
      return { status: () => 200 };
    }
    const fm = u.match(/studio\.cafe\.naver\.com\/@(\d+)\/article\/form(?:\?([^#]*))?/);
    if (fm) {
      if (SCENARIO === "legacyform") {
        this._cafeId = fm[1];
        this._mode = "forbidden";
        return { status: () => 200 };
      }
      resetPageState(this, fm[1]);
      this._listBootScans = 0;
      this._chromeLoading = false;
      const query = fm[2] || "";
      // noform: 글양식 접근 자체가 안 되는 상황 — 목록·편집 URL 모두 '글양식 만들기' 없는 화면
      if (SCENARIO === "noform") {
        this._mode = "form-list";
        this._currentUrl = `https://studio.cafe.naver.com/@${fm[1]}/article/form?tab=general`;
        emit({ type: "formListOpen", cafeId: this._cafeId });
        return { status: () => 200 };
      }
      // 실측 진단 재현 시나리오: diagstuck = 목록·편집 URL 모두 사이드바 크롬만(links), slowload/onlynew = 목록만 로딩 지연
      if (SCENARIO === "diagstuck") {
        this._mode = "studio-chrome";
        this._chromeLoading = false;
        this._currentUrl = /formId=new/.test(query) ? u : `https://studio.cafe.naver.com/@${fm[1]}/article/form?tab=general`;
        return { status: () => 200 };
      }
      if (/formId=new/.test(query)) {
        // Studio 라우트 validateSearch: ?tab=general&formId=new → 글양식 만들기 편집 화면(FullPageDialog)
        this._mode = "form-edit";
        this._draft = { formId: null, title: "", banners: [], menus: [], bannerOn: false };
        emit({ type: "formEditNewOpen", cafeId: this._cafeId });
        return { status: () => 200 };
      }
      this._mode = SCENARIO === "loginredirect" ? "login" : "form-list";
      // 실제 라우트는 tab 없는 진입을 ?tab=general 로 정규화한다(실측: finalUrl = .../article/form?tab=general).
      this._currentUrl = `https://studio.cafe.naver.com/@${fm[1]}/article/form?tab=general`;
      emit({ type: "formListOpen", cafeId: this._cafeId });
      return { status: () => 200 };
    }
    const lm = u.match(/cafe\.naver\.com\/ManageLayout\.nhn\?clubid=(\d+)/);
    if (lm && SCENARIO === "legacyform") {
      resetPageState(this, lm[1]);
      this._mode = "generic-banner";
      emit({ type: "genericOpen", cafeId: this._cafeId });
      return { status: () => 200 };
    }
    this._mode = "blank";
    return { status: () => 200 };
  },
  async content() {
    return `<html><head><title>${await this.title()}</title></head><body><div>${this._mode}</div></body></html>`;
  },
  async evaluate(fn) {
    const src = String(fn);
    if (/bannerScanDocument/.test(src)) return buildScan(this);
    return null;
  },
  locator(selector) {
    return new MockLocator(this, String(selector));
  },
  waitForEvent(event, opts) {
    if (event !== "filechooser") return Promise.resolve(null);
    if (this._pendingChooser) {
      const c = this._pendingChooser;
      this._pendingChooser = null;
      return Promise.resolve(c);
    }
    return new Promise((resolve, reject) => {
      const ms = Math.max(30, (opts && opts.timeout) || 5000);
      const timer = setTimeout(() => reject(new Error("mock: filechooser timeout")), ms);
      this._chooserWaiters.push({
        resolve: (c) => {
          clearTimeout(timer);
          resolve(c);
        },
      });
    });
  },
  keyboard: {
    press: async (keys) => {
      if (/Escape/i.test(String(keys))) {
        this._dialogOpen = false;
        this._boardDialogOpen = false;
      }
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
    page._cafeId = null;
    page._refs = new Map();
    page._chooserWaiters = [];
    page._pendingChooser = null;
    resetPageState(page, null);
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
