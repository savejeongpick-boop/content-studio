// tools/design_mock_browser.mjs
// cafe_design_setup.mjs 의 흐름을 실제 브라우저/네이버 로그인 없이 검증하는 mock Playwright 모듈.
// 사용(테스트에서만):
//   CAFE_DESIGN_MOCK_BROWSER=<이 파일> CAFE_DESIGN_MOCK_SCENARIO=fresh|spaslow|titleslow|iconslow|cropslow|
//     titleexists|titleold|titleapplydisabled|titleuploadfail|notitlebtn|titlefail|
//     gateentry|gatefail|gateuploadfail|nogatesave|nolayout|
//     iconuploadfail|iconsavefail|iconphony|noiconbtn|legacyicon|
//     nologin|loginredirect|diagstuck
//
// 화면 구조 근거(2026-12-23 — 실화면 미검증, 아래 소스 기준 mock):
//   · 타이틀: https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=<id>
//       text "카페 타이틀 …", 버튼 "사진 첨부하기"(타이틀 없음) / "사진 변경"(있음) → 파일 선택 → 미리보기 + "바로적용" → 알림 "타이틀이 적용되었습니다."
//       (로딩 중 disabled "사진 첨부하기" → loading, SPA 대기)
//   · 대문: https://cafe.naver.com/ManageGateEditor.nhn?clubid=<id>
//       text "카페 대문 …", 버튼 "사진"(이미지 첨부) + input[type=file] + contenteditable 편집영역 + "저장" → 알림 "카페 대문이 저장되었습니다."
//       (gateentry 시나리오: 목록에 "대문 만들기" 버튼 → 클릭 후 편집 화면)
//   · 레이아웃: https://cafe.naver.com/ManageLayout.nhn?clubid=<id>
//       radio "대문 사용" + "바로적용" → 알림 "레이아웃이 적용되었습니다."
//   · 무제한: realtitle / realtitleours / realgate / realicon — 2026-12-23 실측 진단(diag_design_savejeongins_*.json) 3종 재현
//       realtitle : 타이틀 화면 — 버튼 '사진 첨부하기' 가 clickables 에 없고(label), input#uploadLogo, '바로적용' 은 업로드 전에도 활성,
//                   업로드 반영 지연(2스캔), 결과는 DOM alertdialog 가 아닌 네이티브 alert().
//       realgate  : 대문 편집기 — 프레임6(Gate.nhn?...viewEditorIframe)의 '사진' 링크 + #elHtmlMode, 클릭 시 포토업로더 팝업 창(별도 page),
//                   프레임9(common/editor/default.html) 에 삽입 이미지, 저장은 '저장' 이 아니라 메인 프레임의 '바로적용'.
//       realicon  : Studio 기본 정보 — 저장 버튼은 '수정하기', 그 외에 검색어 '등록' 버튼(함정)과 아이콘 편집 버튼(aria '카페 아이콘 편집').
//
//    · 아이콘(Studio 기본 정보): https://studio.cafe.naver.com/@<id>/operation/base-info
//       img[alt="카페 프로필 이미지"] + button[aria-label="카페 아이콘 편집"] + "저장하기"
//       → 숨은 input[type=file][accept=image/*] → 대화상자 "대표사진 편집" + "완료"(이미지 로딩 중 disabled 가능)
//       → 업로드(cafeMobileIcon) → "저장하기" → 알림(role=alertdialog) "성공적으로 반영되었습니다."
//   · 레거시 아이콘: https://cafe.naver.com/ManageBaseInformation.nhn?clubid=<id> (legacyicon 시나리오에서만 동작)
//       text "카페 기본 정보 … 카페 아이콘 … 저장", input[type=file] + "저장" → 알림 "저장되었습니다."
//   · Studio 홈(/@<id>): 좌측 메뉴 링크(타이틀·카페 대문·기본 정보·레이아웃) 수집용
//   · 카페 메인(cafe.naver.com/<slug>): "카페 대문 꾸미기"/"대문꾸미기"/"카페 프로필 변경하기" 링크 + 카페관리 링크

import fs from "node:fs";
import path from "node:path";

const SCENARIO = process.env.CAFE_DESIGN_MOCK_SCENARIO || "fresh";
const LOG_PATH = process.env.CAFE_DESIGN_MOCK_LOG || "";
const STORE_PATH = process.env.CAFE_DESIGN_HOME ? path.join(process.env.CAFE_DESIGN_HOME, "design_mock_store.json") : "";

const DEFAULT_PROFILE = "https://cafe-studio.pstatic.net/static/v26.1221.0/default-profile.svg";
const SLUG_BY_ID = { "31837326": "moneysidejobnote", "31837305": "savejeongins" };

// 2026-12-23 실측 진단 3종 재현 시나리오
const IS_REALTITLE = SCENARIO === "realtitle" || SCENARIO === "realtitleours";
const IS_REALGATE = SCENARIO === "realgate" || SCENARIO === "realgate2";
const IS_REALICON = SCENARIO === "realicon" || SCENARIO === "realiconintro" || SCENARIO === "realiconr2";
// 실측 기본 정보: textarea '카페 소개 *' 값이 빈 상태 → 저장이 이 칸을 필수로 요구하는 경우를 별도 시나리오로 검증
const REAL_ICON_REQUIRED_INTRO = SCENARIO === "realiconintro";
// 2026-12-23 2차 실측(11:25~11:27Z)
//  · titleopaque: 라운드1에서 이미 우리 타이틀이 적용된 뒤 — 타이틀 화면 img src 가 깨져(undefined) 나오고
//    "등록한 사진을 클릭하면 편집할 수 있습니다" + '사진변경'(newLogoBtn) + '바로적용' 만 있다.
const IS_TITLE_OPAQUE = SCENARIO === "titleopaque" || SCENARIO === "titleopaquenoimg" || SCENARIO === "titleopaqueunknown";
//  · realgate2: 포토업로더 팝업의 확인 버튼이 <a><img alt="확인"></a> 이미지 링크(스캔에 ariaLabel='확인'으로만 잡힘)
//  · realiconr2: Studio 기본 정보의 소개 칸 라벨이 '카페 설명 *' 이고, 빈 채로 저장하면 알림 없이 반영 안 됨
const REAL_ICON_R2 = SCENARIO === "realiconr2";

// 팝업(포토업로더) 페이지 — realgate 시나리오에서만
let popupPage = null;

// 레거시 화면의 네이티브 alert() — DOM alertdialog 가 아니다.
function nativeAlert(pageObj, message) {
  emit({ type: "nativeDialog", message });
  const ev = { message: () => message, accept: async () => {}, dismiss: async () => {} };
  for (const cb of (pageObj._dialogHandlers || []).slice()) {
    try {
      cb(ev);
    } catch (e) {}
  }
}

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
  const st = {
    title: { applied: false, fileName: "", src: "" },
    gate: { created: false, fileName: "", src: "", layoutOn: false },
    icon: { src: "", fileName: "" },
  };
  if (SCENARIO === "titleexists") {
    st.title = { applied: true, fileName: "legacy-title-2024.png", src: `https://phinf.pstatic.net/cafe_title_${cafeId}/legacy-title-2024.png` };
  }
  if (SCENARIO === "titleold") {
    st.title = { applied: true, fileName: "old-design.png", src: `https://phinf.pstatic.net/cafe_title_${cafeId}/old-design.png` };
  }
  if (SCENARIO === "realtitleours") {
    // 이전 실행에서 이미 적용됐지만 state.json 기록이 없는 상황(파일명으로 우리 자산 확인)
    const fname = cafeId === "31837326" ? "myungli-title-1080x260.png" : "savejeong-title-1080x260.png";
    st.title = { applied: true, fileName: fname, src: `https://phinf.pstatic.net/cafe_title_${cafeId}/${fname}` };
  }
  if (IS_TITLE_OPAQUE) {
    // 실측 2차 그대로: 적용된 타이틀 이미지의 src 가 "https://cafeptthumb-phinf.pstatic.netundefined/" 로 깨져 있다(alt 카페로고, 955x16)
    st.title = { applied: true, fileName: "", src: "https://cafeptthumb-phinf.pstatic.netundefined/" };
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
function buildScan(page, frameKind) {
  const refs = new Map();
  let seq = 0;
  const prefix = frameKind === "gate-editor-toolbar" ? "t" : frameKind === "gate-content" ? "c" : "";
  const add = (kind, extra) => {
    const ref = "cms-" + prefix + ++seq;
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
  const editables = [];
  const selects = [];
  const photoTriggers = [];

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
      type: el.type || "",
      scope: el.scope || "",
      ctx: el.ctx || "",
    });
    return el;
  };
  const addPTrigger = (o) => {
    const el = add("title-photo-trigger", Object.assign({ tag: "label" }, o || {}));
    photoTriggers.push({ ref: el.ref, tag: el.tag || "label", text: el.text || "", ariaLabel: el.ariaLabel || "" });
    return el;
  };
  const addFile = (kind, o) => {
    const el = add(kind, o);
    fileInputs.push({
      ref: el.ref,
      id: el.id || "",
      name: el.name || "",
      ariaLabel: el.ariaLabel || "",
      accept: el.accept || "image/*",
      disabled: !!el.disabled,
      inDialog: !!el.inDialog,
      scope: el.scope || "",
    });
    return el;
  };
  const addImg = (o) => images.push({ src: o.src || "", alt: o.alt || "", w: o.w || 0, h: o.h || 0 });
  const addDlg = (text, role, kind) => {
    const el = add(kind || "dialog", {});
    dialogs.push({ text, role: role || "dialog", ref: el.ref });
    return el;
  };
  const addEditable = (kind, o) => {
    const el = add(kind, o);
    editables.push({ ref: el.ref, tag: "div", ariaLabel: el.ariaLabel || "", placeholder: "", text: el.text || "", inDialog: false, ctx: "" });
    return el;
  };

  let text = "";
  const mode = page._mode;
  const cafeId = page._cafeId ? String(page._cafeId) : "";
  const slug = SLUG_BY_ID[cafeId] || "cafe";
  const st = getStore(cafeId);

  const flushRefs = () => {
    if (!page._refs) page._refs = new Map();
    for (const [k, v] of refs) page._refs.set(k, v);
  };

  // ---- 실측 대문 편집기 프레임 2종 (realgate)
  if (frameKind === "gate-editor-toolbar") {
    // Gate.nhn?gate.clubid=<id>&m=viewEditorIframe — toolbar: "파일첨부 사진 html"(실측 textLen 22)
    addClick("realgate-photo", {
      tag: "a",
      text: "사진",
      href: `https://cafe.naver.com/Gate.nhn?gate.clubid=${cafeId}&m=viewEditorIframe#`,
    });
    addClick("noop-htmlmode", {
      tag: "input",
      type: "checkbox",
      id: "elHtmlMode",
      ariaLabel: "html",
      checked: "false",
      text: "",
    });
    flushRefs();
    return {
      url: `https://cafe.naver.com/Gate.nhn?gate.clubid=${cafeId}&m=viewEditorIframe`,
      title: "네이버 카페",
      text: "파일첨부 사진 html",
      clickables,
      inputs,
      fileInputs,
      dialogs,
      rows,
      images,
      editables,
      selects,
      photoTriggers,
    };
  }
  if (frameKind === "gate-content") {
    // common/editor/default.html — 삽입 이미지가 들어가는 내용 프레임
    const fname = page._gateUploadFile || (st && st.gate && st.gate.created ? st.gate.fileName : "");
    if (fname) {
      const src = page._gateUploadFile
        ? `https://cafefiles.pstatic.net/cafe_gate_${cafeId}/${fname}`
        : st.gate.src;
      addImg({ src, alt: "", w: 860, h: 380 });
    }
    flushRefs();
    return {
      url: "https://cafe.naver.com/common/editor/default.html",
      title: "",
      text: "",
      clickables,
      inputs,
      fileInputs,
      dialogs,
      rows,
      images,
      editables,
      selects,
      photoTriggers,
    };
  }

  const slowFor = (m) => SCENARIO === "spaslow" || (m === "title" && SCENARIO === "titleslow") || (m === "studio-baseinfo" && SCENARIO === "iconslow");

  if (mode === "login") {
    text = "네이버 로그인 아이디 비밀번호 로그인 상태 유지";
  } else if (mode === "blank") {
    text = "페이지를 찾을 수 없습니다.";
  } else if (mode === "forbidden") {
    text = "접근 권한이 없습니다. 카페 관리자만 이용할 수 있습니다.";
  } else if (mode === "stuck") {
    text = "네이버 카페 스튜디오 카페 관리 홈";
  } else if (mode === "studio-home") {
    text = "네이버 카페 스튜디오 카페 관리 홈 게시판·글 꾸미기 레이아웃 스킨 타이틀 카페 대문 지난 카페 대문 기본 정보";
    addClick("link", { tag: "a", text: "타이틀", href: `https://cafe.naver.com/ManageLogoUserImageView.nhn?clubid=${cafeId}` });
    addClick("link", { tag: "a", text: "카페 대문", href: `https://cafe.naver.com/ManageGateEditor.nhn?clubid=${cafeId}` });
    addClick("link", { tag: "a", text: "기본 정보", href: `https://studio.cafe.naver.com/@${cafeId}/operation/base-info` });
    addClick("link", { tag: "a", text: "레이아웃", href: `https://cafe.naver.com/ManageLayout.nhn?clubid=${cafeId}` });
  } else if (mode === "cafemain") {
    text = "카페 홈 공지사항 가입인사 카페관리 카페 대문 꾸미기 대문꾸미기 카페 프로필 변경하기";
    addClick("link", { tag: "a", text: "카페관리", href: `https://studio.cafe.naver.com/@${cafeId}` });
    addClick("link", { tag: "a", text: "카페 대문 꾸미기", href: `https://cafe.naver.com/ManageGateEditor.nhn?clubid=${cafeId}` });
    addClick("link", { tag: "a", text: "대문꾸미기", href: `https://cafe.naver.com/ManageGateEditor.nhn?clubid=${cafeId}` });
    addClick("link", { tag: "a", text: "카페 프로필 변경하기", href: `https://cafe.naver.com/ManageBaseInformation.nhn?clubid=${cafeId}` });
    if (SCENARIO === "titleopaque") {
      // 공개 카페 메인에는 우리 타이틀 이미지 URL(파일명 포함)이 정상으로 렌더된다
      addImg({ src: `https://cafeptthumb-phinf.pstatic.net/MjAyNjEyMjNfMS9NREF4/savejeong-title-1080x260.png?type=w1080`, alt: "카페 타이틀", w: 1080, h: 260 });
    } else if (SCENARIO === "titleopaquenoimg" || SCENARIO === "titleopaqueunknown") {
      addImg({ src: `https://cafeptthumb-phinf.pstatic.net/MjAyNDAxMDFfMS9NREF4/other-title-2024.png?type=w1080`, alt: "카페 타이틀", w: 1080, h: 260 });
    }
  } else if (mode === "title") {
    if (slowFor("title") && !page._slowDone.title) {
      page._titleScans = (page._titleScans || 0) + 1;
      if (page._titleScans <= 4) {
        text = "카페관리 꾸미기 레이아웃 스킨 타이틀 카페 대문";
        addClick("title-add-disabled", { text: "사진 첨부하기", disabled: true });
      } else {
        page._slowDone.title = true;
      }
    }
    if (!text) {
      if (IS_TITLE_OPAQUE) {
        // 2026-12-23 2차 실측 그대로: 적용된 타이틀이 있는 화면 — "등록한 사진을 클릭하면 편집할 수 있습니다."
        // + '사진변경'(newLogoBtn) · '바로적용'(submitBtn) · '미리보기' · 깨진 <img alt="카페로고"> · file input 없음
        text = "카페 타이틀 이미지 최적 사이즈는 가로 1080px, 세로 50~340px 입니다. 등록한 사진을 클릭하면 편집할 수 있습니다. 사진변경 바로적용 미리보기";
        addImg({ src: "https://cafeptthumb-phinf.pstatic.netundefined/", alt: "카페로고", w: 955, h: 16 });
        addClick("newlogo-btn", { tag: "a", text: "사진변경", id: "newLogoBtn", href: `${page._currentUrl}#` });
        addClick("real-title-apply", { tag: "a", text: "바로적용", id: "submitBtn", href: `${page._currentUrl}#` });
        addClick("noop-preview", { tag: "a", text: "미리보기", href: `${page._currentUrl}#` });
      } else if (IS_REALTITLE) {
        // 2026-12-23 실측 그대로: '사진 첨부하기' 는 clickables 에 없음(label) · input#uploadLogo · '바로적용' 은 업로드 전에도 활성
        text = "메뉴 바로가기 본문 바로가기 NAVER카페관리 카페 꾸미기 레이아웃 스킨 타이틀 카페 대문 타이틀 이미지 최적 사이즈는 가로 1080px, 세로 50~340px 입니다. 사진 첨부하기 바로적용 미리보기";
        const applied = !!(st && st.title.applied);
        if (applied) {
          addImg({ src: st.title.src, alt: "카페 타이틀", w: 1080, h: 260 });
          text += " 등록된 타이틀이 있습니다.";
        } else {
          text += " 등록된 타이틀 이미지가 없습니다.";
        }
        addClick("real-title-apply", { tag: "a", text: "바로적용", href: `${page._currentUrl}#` });
        addClick("noop-preview", { tag: "a", text: "미리보기", href: `${page._currentUrl}#` });
        addPTrigger({ tag: "label", text: "사진 첨부하기" });
        addFile("title-file", { id: "uploadLogo", accept: "" });
        if (page._titleDraft) {
          // 업로드 반영 지연(살짝 기다려야 미리보기 이미지가 뜼다)
          page._titleUploadScans = (page._titleUploadScans || 0) + 1;
          if (page._titleUploadScans >= 2) {
            page._titleUploaded = true;
            addImg({
              src: `https://phinf.pstatic.net/cafe_title_${cafeId}/${page._titleDraft.fileName}`,
              alt: "타이틀 이미지 미리보기",
              w: 1080,
              h: 260,
            });
          }
        }
      } else if (SCENARIO === "notitlebtn") {
        text = "카페 타이틀 타이틀 이미지 최적 사이즈는 가로 1080px, 세로 50~340px입니다. 등록된 타이틀 이미지가 없습니다.";
      } else {
        text = "카페 타이틀 타이틀 이미지 최적 사이즈는 가로 1080px, 세로 50~340px입니다.";
        const applied = !!(st && st.title.applied);
        if (applied) addImg({ src: st.title.src, alt: "카페 타이틀", w: 1080, h: 260 });
        if (page._titleDraft) {
          text += " 미리보기 " + page._titleDraft.fileName;
          addImg({ src: `blob:title-preview/${page._titleDraft.fileName}`, alt: "타이틀 미리보기", w: 1080, h: 260 });
          addClick("title-apply", { text: "바로적용", disabled: SCENARIO === "titleapplydisabled" });
          addClick("title-cancel", { text: "취소" });
        } else if (applied) {
          text += " 등록된 타이틀이 있습니다.";
          addClick("title-add", { text: "사진 변경" });
        } else {
          text += " 등록된 타이틀 이미지가 없습니다.";
          addClick("title-add", { text: "사진 첨부하기" });
        }
        addFile("title-file", { ariaLabel: "타이틀 이미지 파일", accept: "image/*" });
      }
    }
  } else if (mode === "gate") {
    if (slowFor("gate") && !page._slowDone.gate) {
      page._gateScans = (page._gateScans || 0) + 1;
      if (page._gateScans <= 4) {
        text = "카페 대문";
        addClick("gate-entry-disabled", { text: "대문 만들기", disabled: true });
      } else {
        page._slowDone.gate = true;
      }
    }
    if (!text) {
      if (IS_REALGATE) {
        // 2026-12-23 실측 그대로: 메인 프레임에는 '바로적용'·'미리보기' 만, 편집기·내용은 iframe(프레임6·프레임9)
        text = "메뉴 바로가기 본문 바로가기 NAVER카페관리 카페 대문 카페 대문 지금 카페 대문 스마트에디터 바로적용 미리보기";
        addClick("realgate-apply", { tag: "a", text: "바로적용", href: `${page._currentUrl}#` });
        addClick("noop-preview", { tag: "a", text: "미리보기", href: `${page._currentUrl}#` });
      } else if (SCENARIO === "gateentry" && !page._gateEntered) {
        text = "카페 대문 새 대문을 만들어 보세요.";
        addClick("gate-entry", { text: "대문 만들기" });
      } else {
        text = "카페 대문 스마트에디터 대문 편집 글쓰기 영역";
        const draftFile = page._gateDraft ? page._gateDraft.fileName : "";
        if (draftFile) addImg({ src: `https://postfiles.pstatic.net/cafe_gate_${cafeId}_${draftFile}`, alt: "대문 이미지", w: 860, h: 380 });
        else if (st && st.gate.created) addImg({ src: st.gate.src, alt: "대문 이미지", w: 860, h: 380 });
        addClick("gate-photo", { text: "사진", ariaLabel: "사진 첨부" });
        addFile("gate-file", { ariaLabel: "이미지 파일 선택", accept: "image/*" });
        if (SCENARIO !== "nogatesave") addClick("gate-save", { text: "저장" });
        addEditable("editable", { text: draftFile ? draftFile : st && st.gate.created ? st.gate.fileName : "" });
      }
    }
  } else if (mode === "layout") {
    if (SCENARIO === "nolayout") {
      text = "꾸미기 레이아웃 2단 레이아웃 3단 레이아웃";
      addClick("layout-width", { role: "radio", text: "2단 레이아웃", checked: "true" });
      addClick("layout-apply", { text: "바로적용" });
    } else {
      const checked = page._layoutChecked != null ? page._layoutChecked : !!(st && st.gate.layoutOn);
      text = "꾸미기 레이아웃 대문 대문 선택 2단 레이아웃 3단 레이아웃";
      addClick("layout-gate-radio", { role: "radio", text: "대문 사용", checked: checked ? "true" : "false" });
      addClick("layout-apply", { text: "바로적용" });
    }
  } else if (mode === "studio-baseinfo") {
    if (slowFor("studio-baseinfo") && !page._slowDone.base) {
      page._baseScans = (page._baseScans || 0) + 1;
      if (page._baseScans <= 4) {
        text = "네이버 카페 스튜디오 카페 관리 홈 게시판·글 꾸미기";
        addClick("link", { tag: "a", text: "기본 정보", href: `https://studio.cafe.naver.com/@${cafeId}/operation/base-info` });
      } else {
        page._slowDone.base = true;
      }
    }
    if (!text) {
      if (IS_REALICON) {
        // 2026-12-23 실측 그대로: 저장 버튼은 '수정하기' · 그 외에 검색어 '등록' 버튼(함정) · 아이콘 편집 버튼(aria '카페 아이콘 편집')
        // 2차 실측(realiconr2): 소개 칸 라벨은 '카페 설명 *' 이다.
        text = REAL_ICON_R2
          ? "기본 정보 카페 주소 PC 카페 이름 모바일 카페 이름 카페 설명 카페 태그 카페 아이콘 카페 프로필 이미지 수정하기"
          : "기본 정보 카페 주소 PC 카페 이름 모바일 카페 이름 카페 소개 카페 태그 카페 아이콘 카페 프로필 이미지 수정하기";
        const src = page._iconPending ? page._iconPending.src : (st && st.icon.src) || DEFAULT_PROFILE;
        addImg({ src, alt: "카페 프로필 이미지", w: 360, h: 360 });
        addClick("icon-edit", { tag: "button", ariaLabel: "카페 아이콘 편집", text: "" });
        addClick("decoy-keyword-register", { text: "등록", ctx: "카페 검색어 등록 검색어를 입력해 주세요." });
        addClick("decoy-add", { text: "추가", ctx: "지정 안내 추가" });
        addClick("icon-save", { text: "수정하기", ctx: "수정하기" });
        addFile("icon-file", { ariaLabel: "", accept: "image/*" });
        const introEl = add("intro-textarea", {});
        inputs.push({
          ref: introEl.ref,
          tag: "textarea",
          type: "",
          ariaLabel: "",
          placeholder: "최대 50자까지 입력할 수 있습니다.",
          value: page._introValue || "",
          disabled: false,
          readonly: false,
          id: "form-control-_r_16_",
          name: "",
          scope: "",
          ctx: REAL_ICON_R2
            ? "카페 설명 * 카페 설명을 입력해 주세요. 입력하신 내용은 카페 메인, 검색결과등에 카페리스트에 반영됩니다."
            : "카페 소개 * 카페 소개를 입력해 주세요. 입력하신 내용은 카페 메인, 검색결과 등에 카페리스트에 반영됩니다.",
        });
        if (page._cropOpen) {
          addDlg(
            "대표사진 편집 등록할 수 있는 사진의 크기는 150x150픽셀 이상, 최대용량은 20MB미만 입니다. 영역을 드래그해 위치를, 모서리를 드래그해 크기를 조정하세요.",
            "dialog",
            "crop-dialog"
          );
          addClick("crop-done", { text: "완료", inDialog: true, disabled: false });
          addClick("crop-close", { text: "닫기", ariaLabel: "닫기", inDialog: true });
        }
      } else if (SCENARIO === "legacyicon") {
        text = "접근 권한이 없습니다. 카페 관리자만 이용할 수 있습니다.";
      } else if (SCENARIO === "noiconbtn") {
        text = "기본 정보 카페 주소 카페 이름 저장하기";
        addImg({ src: (st && st.icon.src) || DEFAULT_PROFILE, alt: "카페 프로필 이미지", w: 150, h: 150 });
        addClick("icon-save", { text: "저장하기" });
      } else {
        text = "기본 정보 카페 주소 카페 이름 카페 아이콘 카페 프로필 이미지 저장하기";
        const src = page._iconPending ? page._iconPending.src : (st && st.icon.src) || DEFAULT_PROFILE;
        addImg({ src, alt: "카페 프로필 이미지", w: 150, h: 150 });
        addClick("icon-edit", { tag: "button", ariaLabel: "카페 아이콘 편집", text: "" });
        addClick("icon-save", { text: "저장하기" });
        addFile("icon-file", { ariaLabel: "", accept: "image/*" });
        if (page._cropOpen) {
          addDlg(
            "대표사진 편집 등록할 수 있는 사진의 크기는 150x150픽셀 이상, 최대용량은 20MB미만 입니다. 영역을 드래그해 위치를, 모서리를 드래그해 크기를 조정하세요.",
            "dialog",
            "crop-dialog"
          );
          let cropslow = false;
          if (SCENARIO === "cropslow") {
            page._cropScans = (page._cropScans || 0) + 1;
            cropslow = page._cropScans <= 3;
          }
          addClick("crop-done", { text: "완료", inDialog: true, disabled: cropslow });
          addClick("crop-close", { text: "닫기", ariaLabel: "닫기", inDialog: true });
        }
      }
    }
  } else if (mode === "legacyicon") {
    text = "카페 기본 정보 카페 프로필 사진 카페 아이콘 저장";
    const src = page._iconPending ? page._iconPending.src : (st && st.icon.src) || "https://cafeimgs.naver.net/cafe_icon/default.png";
    addImg({ src, alt: "카페 아이콘", w: 150, h: 150 });
    addClick("icon-save", { text: "저장" });
    addFile("icon-file", { ariaLabel: "카페 아이콘 이미지", accept: "image/*" });
  }

  if (page._alert) {
    addDlg(page._alert, "alertdialog", "alert");
    addClick("alert-confirm", { text: "확인", inDialog: true });
    text += " " + page._alert;
  }

  flushRefs();
  return {
    url: page._currentUrl,
    title:
      mode === "login"
        ? "네이버 로그인"
        : mode === "studio-home" || mode === "studio-baseinfo" || mode === "stuck"
        ? "네이버 카페 스튜디오"
        : "네이버 카페",
    text,
    clickables,
    inputs,
    fileInputs,
    dialogs,
    rows,
    images,
    editables,
    selects,
    photoTriggers,
  };
}

// ---- 팝엥(포토업로더) 창 스캔/동작 (realgate / realgate2)
function buildPopupScan(p) {
  const refs = new Map();
  let seq = 0;
  const ref = (kind) => {
    const r = "cms-p" + ++seq;
    refs.set(r, { ref: r, kind });
    return r;
  };
  // realgate2: 확인 버튼이 <a><img alt="확인"></a> 이미지 링크 — 스캔에는 text='' / ariaLabel='확인' 으로만 잡힌다.
  const uploadBtn =
    SCENARIO === "realgate2"
      ? { ref: ref("popup-upload-btn"), tag: "a", role: "", text: "", ariaLabel: "확인", disabled: false, inDialog: false, checked: null, href: "#", id: "btn_confirm", type: "", scope: "", ctx: "" }
      : { ref: ref("popup-upload-btn"), tag: "button", role: "", text: "올리기", ariaLabel: "", disabled: false, inDialog: false, checked: null, href: "", id: "", type: "button", scope: "", ctx: "" };
  const clickables = [uploadBtn];
  if (SCENARIO === "realgate2") {
    clickables.push({ ref: ref("popup-cancel"), tag: "a", role: "", text: "취소", ariaLabel: "", disabled: false, inDialog: false, checked: null, href: "#", id: "btn_cancel", type: "", scope: "", ctx: "" });
  }
  const fileInputs = [
    { ref: ref("popup-file"), id: "uploadInputBox", name: "", ariaLabel: "사진 파일", accept: "image/*", disabled: false, inDialog: false, scope: "", frameIndex: 0 },
  ];
  const images = p._pendingPhotoFile ? [{ src: `blob:popup/${p._pendingPhotoFile}`, alt: "", w: 0, h: 0, frameIndex: 0 }] : [];
  p._refs = refs;
  p._upBtnKind = "popup-upload-btn";
  return {
    url: p.url(),
    title: "사진 첨부",
    text: SCENARIO === "realgate2" ? "사진 첨부 내 PC 확인 취소" : "사진 첨부 내 PC 올리기",
    clickables,
    inputs: [],
    fileInputs,
    dialogs: p._alert ? [{ text: p._alert, role: "alertdialog", ref: "cms-palert" }] : [],
    rows: [],
    images,
    editables: [],
    selects: [],
    photoTriggers: [],
  };
}

function createPopupPage(owner) {
  const p = {
    _isPopup: true,
    _owner: owner,
    _closed: false,
    _refs: new Map(),
    _pendingPhotoFile: "",
    _alert: null,
    url: () => `https://cafe.naver.com/PhotoUploader.nhn?clubid=${owner._cafeId}`,
    title: async () => "사진 첨부",
    frames() {
      return [this];
    },
    async evaluate(fn) {
      const src = String(fn);
      if (/designScanDocument/.test(src)) return buildPopupScan(p);
      return null;
    },
    locator(selector) {
      return {
        count: async () => {
          const m = String(selector).match(/data-cms-ref="([^"]+)"/);
          return m && p._refs.get(m[1]) ? 1 : 0;
        },
        first() {
          return this;
        },
        async scrollIntoViewIfNeeded() {},
        async click() {
          const m = String(selector).match(/data-cms-ref="([^"]+)"/);
          const el = m ? p._refs.get(m[1]) : null;
          if (!el) throw new Error("mock: popup element not found " + selector);
          if (el.kind === "popup-upload-btn") {
            if (!p._pendingPhotoFile) {
              p._alert = "파일을 선택해 주세요.";
              return;
            }
            owner._gateUploadFile = p._pendingPhotoFile;
            owner._gateUploaded = true;
            emit({ type: "uploadGate", cafeId: owner._cafeId, fileName: p._pendingPhotoFile, via: "popup" });
            p._closed = true;
          } else {
            emit({ type: "click", target: el.kind });
          }
        },
        async fill() {},
        async setInputFiles(filePath) {
          const m = String(selector).match(/data-cms-ref="([^"]+)"/);
          const el = m ? p._refs.get(m[1]) : null;
          if (!el) throw new Error("mock: popup element not found " + selector);
          p._pendingPhotoFile = path.basename(String(filePath));
          emit({ type: "chooseGatePhoto", cafeId: owner._cafeId, fileName: p._pendingPhotoFile });
        },
        async isVisible() {
          return true;
        },
        async innerText() {
          return "";
        },
        async getAttribute() {
          return null;
        },
      };
    },
    async waitForEvent(event, opts) {
      return new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error("mock: popup no event " + event)), (opts && opts.timeout) || 3000);
      });
    },
    isClosed: () => p._closed,
    async close() {
      p._closed = true;
    },
    async screenshot() {
      return Buffer.alloc(0);
    },
  };
  return p;
}

function makeChildFrame(owner, kind) {
  // ⚠ owner 를 속성으로 붙이면 page ↔ frame 순환이 생겨 진단 JSON.stringify 가 깨진다(함수 클로저로만 참조).
  return {
    _frameKind: kind,
    url() {
      if (kind === "gate-editor-toolbar") return `https://cafe.naver.com/Gate.nhn?gate.clubid=${owner._cafeId}&m=viewEditorIframe`;
      if (kind === "gate-content") return "https://cafe.naver.com/common/editor/default.html";
      return owner._currentUrl;
    },
    title: async () => "",
    async evaluate(fn) {
      const src = String(fn);
      if (/designScanDocument/.test(src)) return buildScan(owner, kind);
      return null;
    },
    locator(selector) {
      return new MockLocator(owner, String(selector));
    },
  };
}

// ---------------------------------------------------------------- actions

function resetPageState(page, cafeId) {
  page._cafeId = cafeId ? String(cafeId) : page._cafeId;
  page._alert = null;
  page._titleDraft = null;
  page._titleUploaded = false;
  page._titleUploadScans = 0;
  page._gateDraft = null;
  page._gateEntered = false;
  page._gateUploaded = false;
  page._gateUploadFile = "";
  page._cropOpen = false;
  page._cropDraft = null;
  page._iconPending = null;
  page._iconDraft = null;
  page._layoutChecked = null;
  page._titleScans = 0;
  page._gateScans = 0;
  page._baseScans = 0;
  page._cropScans = 0;
  page._chooserKind = null;
  page._frameKinds = null;
  page._introValue = "";
  page._introValidationDone = false;
  popupPage = null;
}

function emitChooser(page, kind) {
  const chooser = {
    setFiles: async (filePath) => {
      handleChosenFile(page, kind, filePath);
    },
  };
  if (page._chooserWaiters.length) {
    const w = page._chooserWaiters.shift();
    w.resolve(chooser);
  } else {
    page._pendingChooser = chooser;
  }
}

function handleChosenFile(page, kind, filePath) {
  const base = path.basename(String(filePath));
  if (kind === "title") {
    if (SCENARIO === "titleuploadfail") {
      page._alert = "타이틀 이미지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.";
      emit({ type: "uploadFail", part: "title", fileName: base });
      return;
    }
    page._titleDraft = { fileName: base };
    page._titleUploaded = false;
    page._titleUploadScans = 0;
    emit({ type: "uploadTitle", cafeId: page._cafeId, fileName: base });
    return;
  }
  if (kind === "gate") {
    if (SCENARIO === "gateuploadfail") {
      page._alert = "이미지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.";
      emit({ type: "uploadFail", part: "gate", fileName: base });
      return;
    }
    page._gateDraft = { fileName: base };
    emit({ type: "uploadGate", cafeId: page._cafeId, fileName: base });
    return;
  }
  if (kind === "icon") {
    // Studio: 파일 선택 → 크롭 대화상자("대표사진 편집") → '완료' 에서 업로드
    page._cropDraft = { fileName: base };
    page._cropOpen = true;
    page._cropScans = 0;
    emit({ type: "chooseIconFile", cafeId: page._cafeId, fileName: base });
    return;
  }
  if (kind === "legacy-icon") {
    if (SCENARIO === "iconuploadfail") {
      page._alert = "이미지 업로드에 실패했습니다.";
      emit({ type: "uploadFail", part: "icon", fileName: base });
      return;
    }
    page._iconPending = { fileName: base, src: `https://phinf.pstatic.net/cafeMobileIcon_${page._cafeId}/${base}` };
    emit({ type: "uploadIcon", cafeId: page._cafeId, fileName: base, via: "legacy" });
    return;
  }
}

function handleFileChosenDirect(page, filePath) {
  const base = path.basename(String(filePath));
  if (page._mode === "title") handleChosenFile(page, "title", filePath);
  else if (page._mode === "gate") handleChosenFile(page, "gate", filePath);
  else if (page._mode === "studio-baseinfo") handleChosenFile(page, "icon", filePath);
  else if (page._mode === "legacyicon") handleChosenFile(page, "legacy-icon", filePath);
  else emit({ type: "fileIgnored", fileName: base });
}

function clickRef(page, selector) {
  const m = String(selector || "").match(/data-cms-ref="([^"]+)"/);
  if (!m) throw new Error("mock: unknown selector " + selector);
  const el = page._refs.get(m[1]);
  if (!el) throw new Error("mock: element not found for ref " + m[1]);
  const st = getStore(page._cafeId);
  switch (el.kind) {
    case "title-photo-trigger":
      // 실측: '사진 첨부하기' 는 label(for=uploadLogo) → 파일 선택창
      page._chooserKind = "title";
      emitChooser(page, "title");
      emit({ type: "clickTitlePhotoTrigger", cafeId: page._cafeId });
      return;
    case "real-title-apply": {
      // 실측: 업로드 전에도 활성인 '바로적용' — 사진이 없으면 네이티브 alert('사진을 첨부해 주세요.')
      if (!page._titleUploaded) {
        emit({ type: "titleApplyBlocked", reason: "no-photo", cafeId: page._cafeId });
        nativeAlert(page, "사진을 첨부해 주세요.");
        return;
      }
      const fileName = page._titleDraft ? page._titleDraft.fileName : "";
      st.title = { applied: true, fileName, src: `https://phinf.pstatic.net/cafe_title_${page._cafeId}/${fileName}` };
      persistStores();
      page._titleDraft = null;
      page._titleUploaded = false;
      page._titleUploadScans = 0;
      emit({ type: "applyTitle", cafeId: page._cafeId, fileName, via: "native-dialog" });
      nativeAlert(page, "타이틀 이미지가 적용되었습니다.");
      return;
    }
    case "realgate-photo": {
      // 실측: '사진' 클릭 → 파일 선택창이 아니라 포토업로더 팝업 창
      popupPage = createPopupPage(page);
      emit({ type: "photoPopupOpen", cafeId: page._cafeId });
      return;
    }
    case "realgate-apply": {
      if (!page._gateUploaded) {
        emit({ type: "gateApplyBlocked", reason: "no-photo", cafeId: page._cafeId });
        nativeAlert(page, "대문 내용을 입력해 주세요.");
        return;
      }
      const fileName = page._gateUploadFile || "";
      st.gate.created = true;
      st.gate.fileName = fileName;
      st.gate.src = `https://cafefiles.pstatic.net/cafe_gate_${page._cafeId}/${fileName}`;
      persistStores();
      emit({ type: "saveGate", cafeId: page._cafeId, fileName, via: "바로적용" });
      nativeAlert(page, "카페 대문이 적용되었습니다.");
      return;
    }
    case "decoy-keyword-register": {
      // 함정: 카페 검색어 '등록' 버튼 (저장 버튼이 아니다). 실측 진단처럼 클릭해도 아무 일도 일어나지 않는다(성공 알림 없음).
      emit({ type: "clickDecoy", target: "검색어-등록", cafeId: page._cafeId });
      return;
    }
    case "decoy-add":
    case "noop-preview":
    case "noop-htmlmode":
      emit({ type: "click", target: el.kind, cafeId: page._cafeId });
      return;
    case "title-add":
      page._chooserKind = "title";
      emitChooser(page, "title");
      emit({ type: "clickTitleAdd", cafeId: page._cafeId });
      return;
    case "title-apply": {
      if (SCENARIO === "titleapplyfail") {
        page._alert = "타이틀 적용에 실패했습니다. 잠시 후 다시 시도해 주세요.";
        emit({ type: "titleApplyFail", cafeId: page._cafeId });
        return;
      }
      const fileName = page._titleDraft ? page._titleDraft.fileName : "";
      if (SCENARIO !== "titlephony") {
        st.title = { applied: true, fileName, src: `https://phinf.pstatic.net/cafe_title_${page._cafeId}/${fileName}` };
        persistStores();
      }
      page._titleDraft = null;
      page._alert = "타이틀이 적용되었습니다.";
      emit({ type: "applyTitle", cafeId: page._cafeId, fileName, phony: SCENARIO === "titlephony" });
      return;
    }
    case "title-cancel":
      page._titleDraft = null;
      return;
    case "gate-entry":
      page._gateEntered = true;
      emit({ type: "gateEntry", cafeId: page._cafeId });
      return;
    case "gate-photo":
      page._chooserKind = "gate";
      emitChooser(page, "gate");
      emit({ type: "clickGatePhoto", cafeId: page._cafeId });
      return;
    case "gate-save": {
      const fileName = page._gateDraft ? page._gateDraft.fileName : st.gate.created ? st.gate.fileName : "";
      if (!fileName) {
        page._alert = "대문 내용을 입력해 주세요.";
        return;
      }
      if (SCENARIO === "gatefail") {
        page._alert = "대문 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.";
        emit({ type: "gateSaveFail", cafeId: page._cafeId });
        return;
      }
      if (SCENARIO !== "gatephony") {
        st.gate.created = true;
        st.gate.fileName = fileName;
        st.gate.src = `https://postfiles.pstatic.net/cafe_gate_${page._cafeId}/${fileName}`;
        persistStores();
      }
      page._gateDraft = null;
      page._alert = "카페 대문이 저장되었습니다.";
      emit({ type: "saveGate", cafeId: page._cafeId, fileName, phony: SCENARIO === "gatephony" });
      return;
    }
    case "layout-gate-radio":
      page._layoutChecked = true;
      emit({ type: "selectLayoutGate", cafeId: page._cafeId });
      return;
    case "layout-apply": {
      const checked = page._layoutChecked != null ? page._layoutChecked : !!(st && st.gate.layoutOn);
      if (!checked) {
        page._alert = "변경된 내용이 없습니다.";
        return;
      }
      if (st) {
        st.gate.layoutOn = true;
        persistStores();
      }
      page._alert = "레이아웃이 적용되었습니다.";
      emit({ type: "layoutApplied", cafeId: page._cafeId });
      return;
    }
    case "icon-edit":
      page._chooserKind = "icon";
      emitChooser(page, "icon");
      emit({ type: "clickIconEdit", cafeId: page._cafeId });
      return;
    case "crop-done": {
      if (SCENARIO === "iconuploadfail") {
        page._cropOpen = false;
        page._alert = "업로드 불가\n이미지 업로드에 실패했습니다.";
        emit({ type: "uploadFail", part: "icon", fileName: page._cropDraft ? page._cropDraft.fileName : "" });
        return;
      }
      const fileName = page._cropDraft ? page._cropDraft.fileName : "";
      page._iconPending = { fileName, src: `https://phinf.pstatic.net/cafeMobileIcon_${page._cafeId}/${fileName}` };
      page._cropOpen = false;
      emit({ type: "uploadIcon", cafeId: page._cafeId, fileName, via: "studio" });
      return;
    }
    case "crop-close":
      page._cropOpen = false;
      return;
    case "icon-save": {
      const isStudio = page._mode === "studio-baseinfo";
      if (SCENARIO === "iconsavefail") {
        page._alert = "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.";
        emit({ type: "iconSaveFail", cafeId: page._cafeId });
        return;
      }
      if (!page._iconPending) {
        page._alert = "변경된 내용이 없습니다.";
        return;
      }
      if (REAL_ICON_REQUIRED_INTRO && !page._introValidationDone) {
        // 실측 재현: 첫 저장에서 소개 필수 검증 알림 1회 → 소개를 채우고 재저장하면 통과
        page._introValidationDone = true;
        page._alert = "카페 소개를 입력해 주세요.";
        emit({ type: "iconSaveValidation", field: "intro", cafeId: page._cafeId });
        return;
      }
      if (SCENARIO === "realiconr2" && !String(page._introValue || "").trim()) {
        // 실측 2차: '카페 설명 *' 이 비어 있으면 알림 없이(성공·오류 신호 없이) 저장이 반영되지 않는다 — 조용한 실패
        emit({ type: "iconSaveValidationSilent", field: "intro", cafeId: page._cafeId });
        return;
      }
      const { fileName, src } = page._iconPending;
      if (SCENARIO !== "iconphony") {
        if (st) {
          st.icon = { src, fileName };
          persistStores();
        }
      }
      page._iconPending = null;
      page._alert = isStudio ? "성공적으로 반영되었습니다." : "저장되었습니다.";
      emit({ type: "saveIcon", cafeId: page._cafeId, fileName, via: isStudio ? "studio" : "legacy", button: el.text || "", phony: SCENARIO === "iconphony" });
      return;
    }
    case "alert-confirm":
      page._alert = null;
      emit({ type: "alertConfirm", cafeId: page._cafeId });
      return;
    default:
      emit({ type: "click", target: el.kind });
  }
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
    const m = this.selector.match(/data-cms-ref="([^"]+)"/);
    const el = m ? this.page._refs.get(m[1]) : null;
    if (!el) return;
    if (el.kind === "intro-textarea") {
      this.page._introValue = String(value == null ? "" : value);
      emit({ type: "fillIntro", value: this.page._introValue });
    }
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
    return el ? String(el.text || "") : "";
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
  _chooserKind: null,
  _alert: null,
  _titleDraft: null,
  _gateDraft: null,
  _gateEntered: false,
  _cropOpen: false,
  _cropDraft: null,
  _iconPending: null,
  _layoutChecked: null,
  _titleScans: 0,
  _gateScans: 0,
  _baseScans: 0,
  _cropScans: 0,
  _slowDone: {},
  _dialogHandlers: [],

  on(event, cb) {
    if (event === "dialog") this._dialogHandlers.push(cb);
  },
  frames() {
    if (!this._frameKinds || !this._frameKinds.length) return [this];
    return [this].concat(this._frameKinds.map((k) => makeChildFrame(this, k)));
  },
  url() {
    return this._currentUrl;
  },
  async title() {
    if (this._mode === "login") return "네이버 로그인";
    if (this._mode === "studio-home" || this._mode === "studio-baseinfo" || this._mode === "stuck") return "네이버 카페 스튜디오";
    return "네이버 카페";
  },
  async goto(url) {
    const u = String(url);
    emit({ type: "goto", url: u });
    this._currentUrl = u;
    this._alert = null;
    this._pendingChooser = null;

    if (SCENARIO === "loginredirect" && !/nidlogin/.test(u) && /cafe\.naver\.com/.test(u)) {
      this._mode = "login";
      this._currentUrl = "https://nid.naver.com/nidlogin.login?mode=form&url=" + encodeURIComponent(u);
      return { status: () => 200 };
    }
    if (SCENARIO === "diagstuck") {
      const mId = u.match(/clubid=(\d+)|@(\d+)/);
      if (mId) resetPageState(this, mId[1] || mId[2]);
      this._mode = "stuck";
      return { status: () => 200 };
    }

    let m;
    if ((m = u.match(/studio\.cafe\.naver\.com\/@(\d+)\/operation\/base-info/))) {
      resetPageState(this, m[1]);
      this._mode = "studio-baseinfo";
      this._currentUrl = `https://studio.cafe.naver.com/@${m[1]}/operation/base-info`;
      emit({ type: "openBaseInfo", cafeId: this._cafeId });
      return { status: () => 200 };
    }
    if ((m = u.match(/studio\.cafe\.naver\.com\/@(\d+)\/creator\/home-design/))) {
      resetPageState(this, m[1]);
      this._mode = "forbidden";
      this._currentUrl = `https://studio.cafe.naver.com/@${m[1]}/creator/home-design`;
      return { status: () => 200 };
    }
    if ((m = u.match(/studio\.cafe\.naver\.com\/@(\d+)(?:\/)?(?:\?|#|$)/))) {
      resetPageState(this, m[1]);
      this._mode = "studio-home";
      this._currentUrl = `https://studio.cafe.naver.com/@${m[1]}`;
      return { status: () => 200 };
    }
    if ((m = u.match(/cafe\.naver\.com\/ManageLogoUserImageView\.nhn\?clubid=(\d+)/))) {
      resetPageState(this, m[1]);
      this._mode = "title";
      emit({ type: "openTitle", cafeId: this._cafeId });
      return { status: () => 200 };
    }
    if ((m = u.match(/cafe\.naver\.com\/ManageGateEditor\.nhn\?clubid=(\d+)/))) {
      resetPageState(this, m[1]);
      this._mode = "gate";
      if (IS_REALGATE) {
        // 실측: 편집기·내용 iframe 2개 (프레임6 · 프레임9)
        this._frameKinds = ["gate-editor-toolbar", "gate-content"];
      }
      emit({ type: "openGate", cafeId: this._cafeId });
      return { status: () => 200 };
    }
    if ((m = u.match(/cafe\.naver\.com\/ManageLayout\.nhn\?clubid=(\d+)/))) {
      resetPageState(this, m[1]);
      this._mode = "layout";
      emit({ type: "openLayout", cafeId: this._cafeId });
      return { status: () => 200 };
    }
    if ((m = u.match(/cafe\.naver\.com\/ManageBaseInformation\.nhn\?clubid=(\d+)/))) {
      resetPageState(this, m[1]);
      this._mode = SCENARIO === "legacyicon" ? "legacyicon" : "forbidden";
      emit({ type: "openLegacyBaseInfo", cafeId: this._cafeId });
      return { status: () => 200 };
    }
    if ((m = u.match(/cafe\.naver\.com\/ManageHome\.nhn\?clubid=(\d+)/))) {
      resetPageState(this, m[1]);
      this._mode = "forbidden";
      return { status: () => 200 };
    }
    if ((m = u.match(/cafe\.naver\.com\/(moneysidejobnote|savejeongins)(?:\?|#|$)/))) {
      const id = m[1] === "moneysidejobnote" ? "31837326" : "31837305";
      resetPageState(this, id);
      this._mode = "cafemain";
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
    if (/designScanDocument/.test(src)) return buildScan(this);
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
      emit({ type: "keyboard", keys });
    },
  },
  async screenshot(opts = {}) {
    if (opts && opts.path) {
      try {
        fs.mkdirSync(path.dirname(opts.path), { recursive: true });
        fs.writeFileSync(
          opts.path,
          Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")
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
    page._slowDone = {};
    resetPageState(page, null);
    return {
      setDefaultTimeout() {},
      async grantPermissions() {},
      async cookies() {
        if (SCENARIO === "nologin") return [];
        return [{ name: "NID_AUT", domain: ".naver.com" }, { name: "NID_SES", domain: ".naver.com" }];
      },
      pages() {
        const list = [page];
        if (popupPage && !popupPage._closed) list.push(popupPage);
        return list;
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
