// tools/pin_banner_mock_browser.mjs
// cafe_pin_banner.mjs 를 실제 브라우저/네이버 없이 검증하는 mock Playwright 모듈 (테스트 전용).
//   CAFE_PIN_MOCK_BROWSER=<이 파일>
//   CAFE_PIN_MOCK_LOG=<jsonl 이벤트 로그 경로>
//   CAFE_PIN_MOCK_EXISTING=none|pinned|unpinned   → 공지 목록에 우리 카온다 [광고/제휴] 글을 미리 둔다
//   CAFE_PIN_MOCK_LIST_PIN=1                      → (unpinned) 목록 행에 '공지' 버튼이 있다
//   CAFE_PIN_MOCK_NO_PIN=1                        → 글쓰기 화면에 '공지로 등록'/'상단 고정' 토글이 없다 (exit 7 경로)
//   CAFE_PIN_MOCK_TOPFIX=after|none|always        → '상단 고정' 토글 노출 방식 (기본 after: 공지로 등록 체크 후 나타남)
//   CAFE_PIN_MOCK_PIN_PRECHECKED=1                → '공지로 등록' 이 이미 체크된 상태로 열림
//   CAFE_PIN_MOCK_NO_EDITOR=1                     → 글쓰기 화면에 에디터가 없다 (exit 7 경로)
//   CAFE_PIN_MOCK_NO_FILEINPUT=1                  → 이미지 file input 이 없다 (exit 7 경로)
//   CAFE_PIN_MOCK_FILE_INPUT_LATE=1               → '사진 추가' 클릭 뒤에만 file input 이 생긴다
//   CAFE_PIN_MOCK_PUBLISH_ERROR=1                 → 등록 클릭 후 오류 안내 (exit 7 경로)
//   CAFE_PIN_MOCK_VERIFY_FAIL=1                   → 등록은 되나 목록/글에 공지 표시가 안 보임 (exit 8 경로)
//   CAFE_PIN_MOCK_NOISE=1                         → SmartEditor ONE 처럼 \r\n / \u00A0 / \u200B / \uFEFF 를 섞어 저장
//   CAFE_PIN_MOCK_BOARD_MISMATCH=1                → 글쓰기 화면 게시판 버튼이 '자유게시판선택됨'
//   CAFE_PIN_MOCK_NOLOGIN=1                       → 네이버 로그인 쿠키 없음 (exit 2 경로)
//   CAFE_PIN_MOCK_OTHER_NOTICE=0                  → 목록의 다른 공지('카페 이용 규칙 안내') 끄기 (기본 켜짐)
//
// 화면 모델: 2026-12-23~24 실측 진단(diag_editor_*) 기준 카페 SmartEditor ONE
//   - top frame 1개, .se-main-container 없음
//   - 제목 textarea[placeholder="제목을 입력해주세요"], 본문 .se-component.se-text .se-text-paragraph
//   - 화면 밖 div[contenteditable=true] rect[-9999,0,17,889] 함정, 문단 클릭 → 1px about:blank iframe 포커스
//   - 하단 "작성글 공지 등록 및 공개여부 설정" · "공지로 등록" 체크박스(+라벨) · "상단 고정" 체크박스(공지로 등록 후) · "공개 설정"
//   - 툴바 "사진" · "사진 추가", 숨은 input[type=file][accept=image/*]
//   - 게시판 버튼 aria-label "<게시판>선택됨", 등록 button "등록"
//   - 공지 목록: 행(li.article-item) + a(article-link) + 공지 배지(span.badge-notice "공지") + (옵션) 행 '공지' 버튼

import fs from "node:fs";
import path from "node:path";

const LOG_PATH = process.env.CAFE_PIN_MOCK_LOG || "";
const EXISTING = process.env.CAFE_PIN_MOCK_EXISTING || "none";
const LIST_PIN = process.env.CAFE_PIN_MOCK_LIST_PIN === "1";
const NO_PIN = process.env.CAFE_PIN_MOCK_NO_PIN === "1";
const TOPFIX = process.env.CAFE_PIN_MOCK_TOPFIX || "after";
const PIN_PRECHECKED = process.env.CAFE_PIN_MOCK_PIN_PRECHECKED === "1";
const NO_EDITOR = process.env.CAFE_PIN_MOCK_NO_EDITOR === "1";
const NO_FILEINPUT = process.env.CAFE_PIN_MOCK_NO_FILEINPUT === "1";
const FILE_INPUT_LATE = process.env.CAFE_PIN_MOCK_FILE_INPUT_LATE === "1";
const PUBLISH_ERROR = process.env.CAFE_PIN_MOCK_PUBLISH_ERROR === "1";
const VERIFY_FAIL = process.env.CAFE_PIN_MOCK_VERIFY_FAIL === "1";
const NOISE = process.env.CAFE_PIN_MOCK_NOISE === "1";
const BOARD_MISMATCH = process.env.CAFE_PIN_MOCK_BOARD_MISMATCH === "1";
const NOLOGIN = process.env.CAFE_PIN_MOCK_NOLOGIN === "1";
const OTHER_NOTICE = process.env.CAFE_PIN_MOCK_OTHER_NOTICE !== "0";

const CAFE_ID_TO_SLUG = { "31837326": "moneysidejobnote", "31837305": "savejeongins" };
const BOARDS = {
  moneysidejobnote: ["공지사항·이용규칙", "가입인사", "출석체크", "무료 자료·템플릿", "부업·수익화 기록", "배당·주식·세금 정리", "엑셀·업무 자동화 Q&A", "추천 도구·쇼핑커넥트"],
  savejeongins: ["공지사항·광고/영업 금지 규칙", "가입인사", "출석체크", "보험금 청구·서류 체크리스트", "약관·용어 쉽게 읽기", "생활·건강·병원비 정보", "자유 질문방"],
};
const TITLE = "[광고/제휴] 신차 장기렌트 비교 안내 — 카온다";
const LINK = {
  moneysidejobnote: "https://caronda.co.kr/?utm_source=moneysidejobnote&utm_medium=banner&utm_campaign=cafe",
  savejeongins: "https://caronda.co.kr/?utm_source=savejeongins&utm_medium=banner&utm_campaign=cafe",
};
const DISCLOSURE = "이 게시물은 제휴(광고) 안내 글이며, 자세한 조건과 견적은 카온다 공식 홈페이지에서 확인하실 수 있습니다.";

const WRITE_RE = /\/ca-fe\/cafes\/(\d+)\/menus\/(\d+)\/articles\/write(?:[/?#]|$)/;
const ARTICLE_RE = /\/ca-fe\/cafes\/(\d+)\/menus\/(\d+)\/articles\/(\d+)(?:[/?#]|$)/;
const LIST_RE = /\/ca-fe\/cafes\/(\d+)\/menus\/(\d+)(?:\/articles)?\/?(?:[?#].*)?$/;
const LEGACY_LIST_RE = /ArticleList\.nhn\?search\.clubid=(\d+)&search\.menuid=(\d+)/;

function emit(ev) {
  if (!LOG_PATH) return;
  try {
    fs.appendFileSync(LOG_PATH, JSON.stringify({ ts: new Date().toISOString(), ...ev }) + "\n", "utf8");
  } catch (e) {}
}

const sim = {
  mode: "blank", // blank | list | write | writeError | writeDenied | article
  cafeId: "",
  slug: "",
  menuId: "",
  notices: [],
  articleSeq: 9000,
  activeArticleId: null,
  titleValue: "",
  editorText: "",
  focus: "",
  clipboard: "",
  selectAllAt: null,
  boardSelected: "",
  boardDropdownOpen: false,
  noticeChecked: false,
  topFixChecked: false,
  photoClicked: false,
  photoMenuOpen: false,
  images: [],
  currentUrl: "about:blank",
  published: [],
  seeded: new Set(),
};

function boardNameFor(slug, menuId) {
  const list = BOARDS[slug] || BOARDS.moneysidejobnote;
  const idx = Number(menuId) - 2;
  return idx >= 0 && idx < list.length ? list[idx] : `게시판${menuId}`;
}

function makeBody(slug) {
  return [
    "카온다 신차 장기렌트 안내",
    "",
    DISCLOSURE,
    "",
    "· 카온다(caronda.co.kr)는 신차 장기렌트 차량과 조건을 비교해 볼 수 있는 공식 홈페이지입니다.",
    "· 차량·이용 기간·지역 등 원하는 조건을 입력하면 해당 조건의 내용을 카온다 공식 홈페이지에서 확인할 수 있습니다.",
    "· 실제 계약 조건과 요금은 카온다 공식 홈페이지에서 확인해 주세요.",
    "",
    "▶ 카온다 공식 홈페이지: " + (LINK[slug] || LINK.savejeongins),
  ].join("\n");
}

function ensureSeed() {
  if (EXISTING === "none") return;
  const key = sim.cafeId + ":" + sim.menuId;
  if (sim.seeded.has(key)) return;
  sim.seeded.add(key);
  const slug = sim.slug || CAFE_ID_TO_SLUG[sim.cafeId] || "savejeongins";
  const id = ++sim.articleSeq;
  sim.notices.push({
    articleId: id,
    cafeId: sim.cafeId,
    menuId: sim.menuId,
    slug,
    title: TITLE,
    body: makeBody(slug),
    images: [{ name: "caronda-banner-wide-v2.png" }],
    isNotice: EXISTING === "pinned",
    topFix: EXISTING === "pinned",
    seeded: true,
    verifyHide: false,
  });
  emit({ type: "seed-existing", slug, cafeId: sim.cafeId, menuId: sim.menuId, isNotice: EXISTING === "pinned" });
}

function noticesFor(cafeId, menuId) {
  const rows = sim.notices.filter((n) => n.cafeId === cafeId && n.menuId === menuId);
  const ordered = rows.filter((n) => shownNotice(n)).concat(rows.filter((n) => !shownNotice(n)));
  return ordered;
}
function shownNotice(n) {
  return !!n.isNotice && !n.verifyHide;
}

// ------------------------------------------------------------------ registry (data-cms-ref / data-pinb-ref)

const registry = new Map();
let refSeq = 0;
function reg(desc) {
  const ref = "cms-" + ++refSeq;
  registry.set(ref, desc);
  return ref;
}
function regPinb(desc) {
  const ref = "pl-" + ++refSeq;
  registry.set(ref, desc);
  return ref;
}

// ------------------------------------------------------------------ scans (page.evaluate 모사)

function buildWriteScan() {
  if (sim.mode !== "write") {
    return { url: sim.currentUrl, docTitle: "", text: "", clickables: [], inputs: [], fileInputs: [], images: [], imageComponents: 0, titleInputs: [], dialogs: [] };
  }
  const clickables = [];
  const inputs = [];
  const fileInputs = [];
  const slug = sim.slug;

  if (!NO_PIN) {
    clickables.push({
      ref: reg({ type: "noticeInput" }),
      tag: "input", role: "", type: "checkbox", text: "", ariaLabel: "", labelText: "공지로 등록",
      id: "notice-toggle", htmlFor: "", checked: !!sim.noticeChecked, associatedChecked: null,
      disabled: false, visible: true, inDialog: false, ctx: "작성글 공지 등록 및 공개여부 설정", rect: [700, 1200, 16, 16],
    });
    clickables.push({
      ref: reg({ type: "noticeLabel" }),
      tag: "label", role: "", type: "", text: "공지로 등록", ariaLabel: "", labelText: "공지로 등록",
      id: "", htmlFor: "notice-toggle", checked: null, associatedChecked: !!sim.noticeChecked,
      disabled: false, visible: true, inDialog: false, ctx: "작성글 공지 등록 및 공개여부 설정", rect: [720, 1200, 90, 20],
    });
    const topfixShown = TOPFIX === "always" || (TOPFIX === "after" && sim.noticeChecked);
    if (topfixShown) {
      clickables.push({
        ref: reg({ type: "topfixInput" }),
        tag: "input", role: "", type: "checkbox", text: "", ariaLabel: "", labelText: "상단 고정",
        id: "topfix-toggle", htmlFor: "", checked: !!sim.topFixChecked, associatedChecked: null,
        disabled: false, visible: true, inDialog: false, ctx: "작성글 공지 등록 및 공개여부 설정", rect: [830, 1200, 16, 16],
      });
      clickables.push({
        ref: reg({ type: "topfixLabel" }),
        tag: "label", role: "", type: "", text: "상단 고정", ariaLabel: "", labelText: "상단 고정",
        id: "", htmlFor: "topfix-toggle", checked: null, associatedChecked: !!sim.topFixChecked,
        disabled: false, visible: true, inDialog: false, ctx: "작성글 공지 등록 및 공개여부 설정", rect: [852, 1200, 70, 20],
      });
    }
  }
  clickables.push({
    ref: reg({ type: "photoBtn" }),
    tag: "button", role: "button", type: "button", text: "사진", ariaLabel: "사진", labelText: "",
    id: "", htmlFor: "", checked: null, associatedChecked: null, disabled: false, visible: true, inDialog: false, ctx: "사진 사진 추가", rect: [760, 500, 40, 32],
  });
  clickables.push({
    ref: reg({ type: "photoAdd" }),
    tag: "button", role: "button", type: "button", text: "사진 추가", ariaLabel: "사진 추가", labelText: "",
    id: "", htmlFor: "", checked: null, associatedChecked: null, disabled: false, visible: true, inDialog: false, ctx: "사진 사진 추가", rect: [760, 540, 80, 32],
  });
  clickables.push({
    ref: reg({ type: "publish" }),
    tag: "button", role: "button", type: "button", text: "등록", ariaLabel: "", labelText: "",
    id: "", htmlFor: "", checked: null, associatedChecked: null, disabled: false, visible: true, inDialog: false, ctx: "임시등록 0 등록", rect: [1300, 1240, 60, 36],
  });
  clickables.push({
    ref: reg({ type: "cancel" }),
    tag: "button", role: "button", type: "button", text: "취소", ariaLabel: "", labelText: "",
    id: "", htmlFor: "", checked: null, associatedChecked: null, disabled: false, visible: true, inDialog: false, ctx: "취소", rect: [1240, 1240, 60, 36],
  });

  inputs.push({
    ref: reg({ type: "titleInput" }),
    tag: "textarea", type: "", placeholder: "제목을 입력해주세요", ariaLabel: "", value: sim.titleValue, id: "", maxLength: null,
  });

  const fileInputShown = !NO_FILEINPUT && (!FILE_INPUT_LATE || sim.photoClicked);
  if (fileInputShown) {
    fileInputs.push({
      ref: reg({ type: "fileInput" }),
      id: "image-file-input", name: "image", ariaLabel: "사진 파일 선택", accept: "image/*", multiple: false, disabled: false, inDialog: false,
    });
  }

  const images = sim.images.map((i) => ({ src: "blob:mock/" + i.name, alt: "", w: 1080, h: 240 }));
  const text = [
    "NAVER", "카페 글쓰기", "임시등록 0 등록", sim.boardSelected, "말머리 선택", "사진", "사진 추가",
    sim.editorText || "내용을 입력해주세요", "전체 글감", "본문 컴포넌트 빈 줄",
    "작성글 공지 등록 및 공개여부 설정", NO_PIN ? "" : "공지로 등록", TOPFIX === "always" || (TOPFIX === "after" && sim.noticeChecked) ? "상단 고정" : "", "공개 설정",
    "멤버공개", "댓글 허용", "CCL 사용",
  ].filter(Boolean).join("\n");

  return {
    url: sim.currentUrl,
    docTitle: "카페 글쓰기 : 네이버 카페",
    text,
    clickables,
    inputs,
    fileInputs,
    images,
    imageComponents: sim.images.length,
    titleInputs: [{ ref: reg({ type: "titleInput" }), tag: "textarea", placeholder: "제목을 입력해주세요", value: sim.titleValue }],
    dialogs: [],
  };
}

function buildListScan() {
  if (sim.mode !== "list") {
    return { url: sim.currentUrl, docTitle: "", text: "", cards: [], clickables: [], anchorCount: 0, articleLinkCount: 0, hasListMarker: false };
  }
  const rows = noticesFor(sim.cafeId, sim.menuId);
  const cards = [];
  if (OTHER_NOTICE) {
    cards.push({
      ref: regPinb({ type: "otherRow" }),
      title: "[공지] 카페 이용 규칙 안내",
      href: `https://cafe.naver.com/ca-fe/cafes/${sim.cafeId}/menus/${sim.menuId}/articles/1`,
      articleId: "1",
      rowText: "[공지] 카페 이용 규칙 안내 공지",
      isNotice: true,
      visible: true,
      pinCandidates: [],
    });
  }
  for (const n of rows) {
    const title = n.title;
    const href = `https://cafe.naver.com/ca-fe/cafes/${n.cafeId}/menus/${n.menuId}/articles/${n.articleId}`;
    const isNotice = shownNotice(n);
    const pinCandidates = [];
    if (!isNotice && LIST_PIN && /카온다/.test(title)) {
      pinCandidates.push({
        ref: regPinb({ type: "listPin", noteId: n.articleId }),
        tag: "button", role: "button", text: "공지", ariaLabel: "공지로 지정", labelText: "", checked: null, visible: true,
      });
    }
    cards.push({
      ref: regPinb({ type: "row", noteId: n.articleId }),
      title,
      href,
      articleId: String(n.articleId),
      rowText: (isNotice ? "공지 " : "") + title,
      isNotice,
      visible: true,
      pinCandidates,
    });
  }
  const text = ["네이버 카페", sim.slug, boardNameFor(sim.slug, sim.menuId), "전체글 게시글 목록 글쓰기", ...cards.map((c) => (c.isNotice ? "공지 " : "") + c.title)].join("\n");
  return {
    url: sim.currentUrl,
    docTitle: "카페 : 네이버 카페",
    text,
    cards,
    clickables: [{ ref: regPinb({ type: "generic" }), tag: "button", role: "button", text: "글쓰기", ariaLabel: "" }],
    anchorCount: cards.length,
    articleLinkCount: cards.length,
    hasListMarker: true,
  };
}

function buildArticleScan() {
  if (sim.mode !== "article") {
    return { url: sim.currentUrl, docTitle: "", text: "", titleText: "", imageCount: 0, images: [], anchors: [], hasNoticeBadge: false };
  }
  const rec = sim.notices.find((n) => n.articleId === sim.activeArticleId) || null;
  if (!rec) {
    return { url: sim.currentUrl, docTitle: "네이버 카페", text: "", titleText: "", imageCount: 0, images: [], anchors: [], hasNoticeBadge: false };
  }
  const badge = shownNotice(rec);
  const text = [badge ? "공지" : "", rec.title, "", rec.body].filter(Boolean).join("\n");
  const anchors = [];
  const m = String(rec.body).match(/https:\/\/caronda\.co\.kr\/[^\s]+/);
  if (m) anchors.push({ href: m[0], text: m[0] });
  return {
    url: sim.currentUrl,
    docTitle: rec.title + " : 네이버 카페",
    text,
    titleText: rec.title,
    imageCount: (rec.images || []).length,
    images: (rec.images || []).map((i) => ({ src: "blob:mock/" + i.name, alt: "", w: 1080, h: 240, naturalW: 1080 })),
    anchors,
    hasNoticeBadge: badge,
  };
}

function bodyText() {
  if (sim.mode === "list") return buildListScan().text;
  if (sim.mode === "write") {
    return [sim.titleValue, sim.editorText || "내용을 입력해주세요", "공지로 등록", "공개 설정"].join("\n");
  }
  if (sim.mode === "writeError") return "게시글 등록에 실패했습니다. 다시 시도해 주세요.";
  if (sim.mode === "writeDenied") return "이 게시판에 글을 쓸 권한이 없습니다.";
  if (sim.mode === "article") return buildArticleScan().text;
  return "";
}

// ------------------------------------------------------------------ 팝업/업로드/게시 동작

function handleUpload(filePath) {
  const name = path.basename(String(filePath || ""));
  sim.images.push({ name, path: String(filePath || "") });
  emit({ type: "file-upload", file: name, path: String(filePath || ""), slug: sim.slug, cafeId: sim.cafeId });
}

function handlePublish() {
  if (sim.mode !== "write") return;
  if (PUBLISH_ERROR) {
    sim.mode = "writeError";
    emit({ type: "publish-error", slug: sim.slug, cafeId: sim.cafeId });
    return;
  }
  const artId = ++sim.articleSeq;
  const rec = {
    articleId: artId,
    cafeId: sim.cafeId,
    menuId: sim.menuId,
    slug: sim.slug,
    title: sim.titleValue,
    body: sim.editorText,
    images: sim.images.slice(),
    isNotice: !!sim.noticeChecked,
    topFix: !!sim.topFixChecked,
    verifyHide: !!VERIFY_FAIL,
    board: sim.boardSelected,
  };
  sim.notices.push(rec);
  sim.published.push(rec);
  const normBody = String(sim.editorText)
    .replace(/[\uFEFF\u200B\u200C\u200D]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/\r\n?/g, "\n");
  emit({
    type: "publish",
    slug: sim.slug,
    cafeId: sim.cafeId,
    menuId: sim.menuId,
    articleId: artId,
    title: sim.titleValue,
    bodyLen: normBody.length,
    bodyHasDisclosure: normBody.includes(DISCLOSURE),
    bodyHasLink: /caronda\.co\.kr/.test(normBody),
    images: rec.images.map((i) => i.name),
    noticeChecked: rec.isNotice,
    topFixChecked: rec.topFix,
    board: sim.boardSelected,
  });
  sim.mode = "article";
  sim.activeArticleId = artId;
  sim.currentUrl = `https://cafe.naver.com/ca-fe/cafes/${sim.cafeId}/menus/${sim.menuId}/articles/${artId}`;
  sim.focus = "";
}

function handleRefAction(desc, action) {
  if (!desc) return false;
  switch (desc.type) {
    case "noticeLabel":
    case "noticeInput": {
      sim.noticeChecked = action === "check" ? true : !sim.noticeChecked;
      emit({ type: "pin-toggle", which: "notice", checked: !!sim.noticeChecked, via: action, slug: sim.slug });
      return true;
    }
    case "topfixLabel":
    case "topfixInput": {
      sim.topFixChecked = action === "check" ? true : !sim.topFixChecked;
      emit({ type: "pin-toggle", which: "topfix", checked: !!sim.topFixChecked, via: action, slug: sim.slug });
      return true;
    }
    case "photoAdd":
      sim.photoClicked = true;
      sim.photoMenuOpen = false;
      emit({ type: "photo-add-click", slug: sim.slug });
      return true;
    case "photoBtn":
      sim.photoMenuOpen = true;
      emit({ type: "photo-btn-click", slug: sim.slug });
      return true;
    case "publish":
      handlePublish();
      return true;
    case "fileInput":
      return true;
    case "listPin": {
      const rec = sim.notices.find((n) => n.articleId === desc.noteId);
      if (rec) {
        rec.isNotice = true;
        rec.topFix = true;
        emit({ type: "list-pin-click", slug: sim.slug, articleId: rec.articleId });
      }
      return true;
    }
    case "generic":
      emit({ type: "click", target: "generic", slug: sim.slug });
      return true;
    default:
      emit({ type: "click", target: desc.type || "ref", slug: sim.slug });
      return true;
  }
}

// ------------------------------------------------------------------ 아주 작은 가짜 DOM (구조 셀렉터용)

const el = (tag, props = {}) => ({
  tag,
  attrs: {},
  text: "",
  value: "",
  visible: true,
  ...props,
  attrs: { ...(props.attrs || {}) },
});

const SE_ONE_PARA_PARENTS = [
  { tag: "div", attrs: { class: "se-module se-module-text" } },
  { tag: "div", attrs: { class: "se-section se-section-text se-layout-normal" } },
  { tag: "div", attrs: { class: "se-component-content" } },
  { tag: "div", attrs: { class: "se-component se-text se-l-default", id: "SE-body", "data-compid": "SE-body", "data-a11y-title": "본문" } },
];
const SE_ONE_PLACEHOLDER_PARENTS = [{ tag: "p", attrs: { class: "se-text-paragraph se-text-paragraph-align-left" } }, ...SE_ONE_PARA_PARENTS];

function makeNoisy(t) {
  let s = String(t).replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  s = s.replace(/ /g, (m, i) => (i % 29 === 0 ? "\u00a0" : " "));
  s = s.replace(/([\s\S]{110})/g, "$1\u200b");
  return "\uFEFF" + s + "\u200b\r\n";
}

function writeDom() {
  const els = [
    el("textarea", { attrs: { placeholder: "제목을 입력해주세요" }, titleField: true, rect: [100, 400, 700, 40] }),
  ];
  if (!NO_EDITOR) {
    els.push(el("div", { attrs: { class: "se-component se-text se-l-default" }, rect: [734, 613, 860, 24], text: "" }));
    els.push(el("div", { attrs: { contenteditable: "true" }, offscreenTrap: true, rect: [-9999, 0, 17, 889], text: "" }));
    els.push(el("iframe", { attrs: {}, iframeEditor: true, rect: [764, 633, 1273, 1], text: "" }));
    const pText = sim.editorText ? String(sim.editorText) : "";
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
  }
  els.push(
    el("button", {
      attrs: { type: "button", role: "button", "aria-label": (sim.boardSelected || "자유게시판") + "선택됨" },
      text: sim.boardSelected || "자유게시판",
      boardBtn: true,
      rect: [734, 560, 160, 32],
    })
  );
  els.push(el("button", { attrs: { type: "button", role: "button" }, text: "등록", publish: true, rect: [1300, 1240, 60, 36] }));
  els.push(el("button", { attrs: { type: "button" }, text: "취소", rect: [1240, 1240, 60, 36] }));
  return els;
}

function articleDom() {
  const rec = sim.notices.find((n) => n.articleId === sim.activeArticleId);
  if (!rec) return [];
  const els = [
    el("h3", { attrs: { class: "article-title" }, text: rec.title, rect: [100, 100, 600, 30] }),
    el("div", { attrs: { class: "article-body" }, text: rec.body, rect: [100, 140, 800, 300] }),
  ];
  if (shownNotice(rec)) els.push(el("span", { attrs: { class: "badge badge-notice" }, text: "공지", rect: [60, 100, 40, 20] }));
  for (const img of rec.images || []) els.push(el("img", { attrs: { src: "blob:mock/" + img.name, alt: "" }, rect: [100, 200, 1080, 240] }));
  return els;
}

function dom() {
  if (sim.mode === "write") return writeDom();
  if (sim.mode === "article") return articleDom();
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
  let cur = "", depth = 0, q = null;
  for (const ch of String(sel)) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === "[") depth++;
    if (ch === "]") depth = Math.max(0, depth - 1);
    if (ch === sep && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function splitChain(sel) {
  const parts = [];
  let cur = "", depth = 0, q = null;
  for (const ch of String(sel).trim()) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === "[") depth++;
    if (ch === "]") depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) { if (cur) { parts.push(cur); cur = ""; } continue; }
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
    if (!op) { if (actual === "") return false; }
    else if (op === "=") { if (actual !== val) return false; }
    else if (op === "*=") { if (!actual.includes(val)) return false; }
    else if (op === "$=") { if (!actual.endsWith(val)) return false; }
    else if (op === "^=") { if (!actual.startsWith(val)) return false; }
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
    if (String(e.tag).toLowerCase() !== tag) return false;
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
      if (matchOne(p, ancParts[i])) { found = true; break; }
    }
    if (!found) return false;
  }
  return true;
}

function query(selector) {
  const groups = splitTop(selector, ",").map((s) => s.trim()).filter(Boolean);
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

// ------------------------------------------------------------------ Playwright 모사 (Locator / Page / Context)

class MockLocator {
  constructor(page, selector, elements, opts = {}) {
    this.page = page;
    this.selector = selector;
    this._els = elements;
    this._opts = opts;
  }
  _wrap(els) { return new MockLocator(this.page, this.selector, els, this._opts); }
  async count() { return this._els.length; }
  first() { return this._wrap(this._els.slice(0, 1)); }
  nth(i) { return this._wrap(this._els.slice(i, i + 1)); }
  filter(opts = {}) {
    let els = this._els;
    if (opts.hasText) {
      const n = String(opts.hasText).toLowerCase();
      els = els.filter((e) => (e.text || e.value || "").toLowerCase().includes(n));
    }
    return this._wrap(els);
  }
  async all() { return this._els.map((e) => this._wrap([e])); }
  async isVisible() {
    if (!this._els.length) return false;
    const e = this._els[0];
    if (e.refDesc) return e.refDesc.visible !== false;
    return e.visible !== false;
  }
  async boundingBox() {
    const e = this._els[0];
    if (!e || e.visible === false) return null;
    if (e.refDesc) {
      if (e.refDesc.visible === false) return null;
      return { x: 700, y: 1200, width: 90, height: 20 };
    }
    const r = e.rect || [100, 100, 200, 24];
    return { x: r[0], y: r[1], width: r[2], height: r[3] };
  }
  async innerText() {
    if (!this._els.length) throw new Error("mock: no element for innerText " + this.selector);
    const e = this._els[0];
    if (e.smartPara) {
      if (!sim.editorText) return "내용을 입력해주세요\n본문 컴포넌트 빈 줄";
      return NOISE ? makeNoisy(sim.editorText) : sim.editorText;
    }
    if (e.isPlaceholder) return String(e.text || "내용을 입력해주세요");
    if (e.titleField) return String(sim.titleValue || "");
    if (e.refDesc) return String(e.refDesc.text || "");
    return String(e.text !== undefined ? e.text : e.value || "");
  }
  async textContent() { return this.innerText(); }
  async inputValue() {
    const e = this._els[0];
    if (!e) return "";
    if (e.titleField || (e.refDesc && e.refDesc.type === "titleInput")) return String(sim.titleValue || "");
    return String(e.value || "");
  }
  async getAttribute(name) {
    if (!this._els.length) return null;
    const v = attrOf(this._els[0], name);
    return v === "" ? null : v;
  }
  async scrollIntoViewIfNeeded() { return; }
  async waitFor() { return; }
  async fill(value) {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for fill " + this.selector);
    if (e.titleField || (e.refDesc && e.refDesc.type === "titleInput")) {
      sim.titleValue = String(value);
      emit({ type: "fill", field: "title", slug: sim.slug, value: String(value) });
      return;
    }
    e.value = String(value);
  }
  async click() {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for click " + this.selector);
    if (e.refDesc) {
      handleRefAction(e.refDesc, "click");
      return;
    }
    if (e.isPlaceholder) { sim.focus = "body"; emit({ type: "click", target: "se-placeholder", slug: sim.slug }); return; }
    if (e.smartPara) { sim.focus = "body"; emit({ type: "click", target: "se-text-paragraph", slug: sim.slug }); return; }
    if (e.boardBtn) { sim.boardDropdownOpen = !sim.boardDropdownOpen; emit({ type: "click", target: "board-button", selected: sim.boardSelected, slug: sim.slug }); return; }
    if (e.titleField) { sim.focus = "title"; return; }
    if (e.publish) { handlePublish(); return; }
    emit({ type: "click", target: e.text || e.attrs.id || e.tag, slug: sim.slug });
  }
  async check() {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for check " + this.selector);
    if (e.refDesc) { handleRefAction(e.refDesc, "check"); return; }
    e.checked = true;
  }
  async setInputFiles(filePath) {
    const e = this._els[0];
    if (!e) throw new Error("mock: no element for setInputFiles " + this.selector);
    if (e.refDesc && e.refDesc.type !== "fileInput") throw new Error("mock: not a file input");
    handleUpload(filePath);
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
    if (/closest/.test(String(fn))) {
      const e = this._els[0];
      if (!e) return false;
      const groups = splitTop(String(arg || ""), ",").map((s) => s.trim()).filter(Boolean);
      const chain = [e, ...(e.parents || [])];
      return chain.some((n) => groups.some((g) => matchOne(n, g)));
    }
    if (/el\.click|el => el\.click/.test(String(fn))) {
      const e = this._els[0];
      if (e && e.refDesc) return handleRefAction(e.refDesc, "click");
      return true;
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
  on(event, cb) { if (event === "dialog") this._dialogHandlers.push(cb); }
  frames() { return [this]; }
  url() { return sim.currentUrl; }
  async title() {
    if (sim.mode === "write") return "카페 글쓰기 : 네이버 카페";
    if (sim.mode === "article") return "카페 : 네이버 카페";
    return "네이버 카페";
  }
  framesReady() { return true; }
  async waitForEvent() { return null; }
  async goto(url) {
    const u = String(url);
    sim.currentUrl = u;
    emit({ type: "goto", url: u, slug: sim.slug });
    let m = u.match(WRITE_RE);
    if (m) {
      sim.cafeId = m[1];
      sim.slug = CAFE_ID_TO_SLUG[m[1]] || "unknown";
      sim.menuId = m[2];
      sim.mode = "write";
      sim.titleValue = "";
      sim.editorText = "";
      sim.focus = "";
      sim.selectAllAt = null;
      sim.images = [];
      sim.photoClicked = false;
      sim.photoMenuOpen = false;
      sim.noticeChecked = PIN_PRECHECKED;
      sim.topFixChecked = false;
      sim.boardSelected = BOARD_MISMATCH ? "자유게시판" : boardNameFor(sim.slug, sim.menuId);
      ensureSeed();
      emit({ type: "write-open", slug: sim.slug, cafeId: sim.cafeId, menuId: sim.menuId, boardSelected: sim.boardSelected });
      return { status: () => 200 };
    }
    m = u.match(ARTICLE_RE);
    if (m) {
      sim.cafeId = m[1];
      sim.slug = CAFE_ID_TO_SLUG[m[1]] || sim.slug || "unknown";
      sim.menuId = m[2];
      sim.activeArticleId = Number(m[3]);
      sim.mode = "article";
      ensureSeed();
      return { status: () => 200 };
    }
    m = u.match(LIST_RE) || u.match(LEGACY_LIST_RE);
    if (m) {
      sim.cafeId = m[1];
      sim.slug = CAFE_ID_TO_SLUG[m[1]] || "unknown";
      sim.menuId = m[2];
      sim.mode = "list";
      ensureSeed();
      emit({ type: "list-open", slug: sim.slug, cafeId: sim.cafeId, menuId: sim.menuId });
      return { status: () => 200 };
    }
    if (/nidlogin|nid\.naver\.com/.test(u)) return { status: () => 200 };
    return { status: () => 200 };
  }
  async content() {
    if (sim.mode === "list") return `<html><body>${buildListScan().cards.map((c) => `<a href="${c.href}">${c.title}</a>`).join("\n")}</body></html>`;
    if (sim.mode === "write") return `<html><body>카페 글쓰기</body></html>`;
    if (sim.mode === "writeError") return `<html><body>게시글 등록에 실패했습니다.</body></html>`;
    if (sim.mode === "writeDenied") return `<html><body>이 게시판에 글을 쓸 권한이 없습니다.</body></html>`;
    if (sim.mode === "article") return `<html><body>${buildArticleScan().text}</body></html>`;
    return "<html><body></body></html>";
  }
  async evaluate(fn, arg) {
    const src = String(fn);
    if (/clipboard/.test(src)) {
      sim.clipboard = String(arg || "");
      emit({ type: "clipboard-write", len: sim.clipboard.length, slug: sim.slug });
      return true;
    }
    if (/pinWriteScanDocument/.test(src)) return buildWriteScan();
    if (/pinNoticeListScanDocument/.test(src)) return buildListScan();
    if (/pinArticleScanDocument/.test(src)) return buildArticleScan();
    if (/pinCountEditorImagesDocument/.test(src)) return sim.mode === "write" ? sim.images.length : 0;
    if (/pageBodyInnerText/.test(src)) return bodyText();
    if (/readSeOneParagraphs/.test(src)) {
      if (sim.mode !== "write") return { hasPara: false, count: 0, text: null };
      if (!sim.editorText) return { hasPara: true, count: 1, text: "" };
      return { hasPara: true, count: 1, text: NOISE ? makeNoisy(sim.editorText) : sim.editorText };
    }
    if (/editorActiveElementInfo/.test(src)) {
      if (sim.mode !== "write") return { ok: true, tag: "BODY", cls: "", ce: null, isTitle: false, inEditor: false, onScreen: true, inIframe: false, placeholderVisible: false };
      const phVis = !sim.editorText;
      if (sim.focus === "body") {
        return {
          ok: true, tag: "IFRAME", cls: "", ce: null, isTitle: false, inEditor: false, onScreen: true,
          rect: [764, 633, 1273, 1], inIframe: true, iframeBodyEditable: true, iframeActiveEditable: true,
          iframeActiveIsBody: true, iframeActiveTag: "BODY", placeholderVisible: phVis,
        };
      }
      if (sim.focus === "title") {
        return { ok: true, tag: "TEXTAREA", cls: "", ce: null, isTitle: true, inEditor: false, onScreen: true, rect: [100, 400, 700, 40], inIframe: false, placeholderVisible: phVis };
      }
      return { ok: true, tag: "BODY", cls: "", ce: null, isTitle: false, inEditor: false, onScreen: true, rect: [0, 0, 1400, 900], inIframe: false, placeholderVisible: phVis };
    }
    if (/closest/.test(src)) return false;
    if (/innerText/.test(src)) return bodyText();
    return null;
  }
  locator(selector) {
    const s = String(selector);
    const m = s.match(/\[data-cms-ref="([^"]+)"\]/);
    if (m) {
      const desc = registry.get(m[1]);
      if (desc) return new MockLocator(this, s, [{ refDesc: desc, ref: m[1], attrs: {}, parents: [], text: desc.text || "" }]);
      return new MockLocator(this, s, []);
    }
    const p = s.match(/\[data-pinb-ref="([^"]+)"\]/);
    if (p) {
      const desc = registry.get(p[1]);
      if (desc) return new MockLocator(this, s, [{ refDesc: desc, ref: p[1], attrs: {}, parents: [], text: desc.text || "" }]);
      return new MockLocator(this, s, []);
    }
    return new MockLocator(this, s, query(s));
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
        if (sim.focus === "body") sim.editorText = NOISE ? makeNoisy(sim.clipboard) : sim.clipboard;
        else if (sim.focus === "title") sim.titleValue = sim.clipboard;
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
  waitForTimeout(ms) { return new Promise((r) => setTimeout(r, Math.min(ms, 5))); }
}

const sharedPage = new MockPage();

export const chromium = {
  async launchPersistentContext(profileDir, opts) {
    emit({ type: "launch", profile: profileDir, existing: EXISTING });
    return {
      setDefaultTimeout() {},
      async grantPermissions() {},
      async cookies() {
        if (NOLOGIN) return [];
        return [{ name: "NID_AUT" }, { name: "NID_SES" }];
      },
      pages() { return [sharedPage]; },
      async newPage() { return sharedPage; },
      async close() {},
      on() {},
    };
  },
};

export default { chromium };
