#!/usr/bin/env node
// tools/mock_site.mjs — 로컬 모의 티스토리 서버 (테스트 전용, 의존성 0)
//   - /auth/login → "카카오계정으로 로그인" 링크 → /auth/kakao 로그인 → TSSESSION 쿠키 → /manage/
//   - /manage/newpost : 제목(#post-title-inp) / 모드(기본모드 TinyMCE iframe#editor-tistory_ifr, HTML CodeMirror .cm-s-tistory-html)
//                       / 카테고리(#category-btn → #category-list) / 태그(#tagText, 10개에서 닫힘)
//                       / 완료(#publish-layer-btn) → #open20(공개) → #publish-btn
//   - /api/publish 에 기록, /rss 로 발행 결과 확인
//   실제 티스토리 에디터의 "화면값만 바꾸고 저장 상태(React)는 안 바뀌는 CodeMirror setValue 함정"을 그대로 흉내낸다.

import http from "node:http";
import { URL } from "node:url";

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const EDITOR_HTML = (opts) => `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>글쓰기 — 세픽기획</title>
<style>
  body{font-family:sans-serif;margin:18px}
  .hidden{display:none!important}
  #post-title-inp{width:90%;font-size:18px}
  .CodeMirror{border:1px solid #bbb;width:90%;min-height:160px;background:#fafafa}
  .CodeMirror textarea{width:100%;height:160px;border:0}
  #publish-layer{border:1px solid #888;padding:10px;margin-top:10px;width:420px}
  #editor-mode-layer ul{list-style:none;padding-left:0}
  #category-list{list-style:none;padding-left:0;border:1px solid #ccc;width:220px}
</style></head>
<body>
<h1>세픽기획 · 글쓰기 (mock)</h1>
<div id="editorContainer" class="kakao-editor">
  <div id="editor-mode-layer">
    <button id="editor-mode-layer-btn-open" type="button">쓰기모드</button>
    <ul id="mode-menu" class="hidden">
      <li><button id="editor-mode-kakao-tistory" type="button">기본모드</button></li>
      <li><button id="editor-mode-markdown-tistory" type="button">마크다운</button></li>
      <li><button id="editor-mode-html-tistory" type="button">HTML</button></li>
    </ul>
  </div>
  <div><textarea id="post-title-inp" rows="2" placeholder="제목을 입력하세요"></textarea></div>
  <div id="basic-editor">
    <iframe id="editor-tistory_ifr" name="editor-tistory_ifr" style="width:90%;height:260px;border:1px solid #bbb"></iframe>
  </div>
  <div id="html-editor-wrap" class="hidden">
    <div class="CodeMirror cm-s-tistory-html"><textarea aria-label="HTML code"></textarea></div>
  </div>
  <div id="category-wrap">
    <button id="category-btn" type="button">카테고리 선택</button>
    <ul id="category-list" class="hidden">
      <li><button type="button">보험</button></li>
      <li><button type="button">사기·피해예방</button></li>
      <li><button type="button">생활비·고지서</button></li>
      <li><button type="button">세금·연말정산</button></li>
      <li><button type="button">지난 기록</button></li>
      <li><button type="button">직장인 제도</button></li>
      <li><button type="button">짠테크·가계부</button></li>
    </ul>
  </div>
  <div id="tag-wrap">
    <div class="editor_tag"><ul id="tagList"></ul></div>
    <input id="tagText" type="text" placeholder="태그입력">
  </div>
  <button id="publish-layer-btn" type="button">완료</button>
  <div id="publish-layer" class="hidden">
    <label><input type="radio" name="open" id="open0" value="0"> 비공개</label>
    <label><input type="radio" name="open" id="open20" value="20"> 공개</label>
    <label><input type="radio" name="open" id="open10" value="10"> 보호</label>
    <div style="margin-top:8px"><button id="publish-btn" type="button">공개 발행</button></div>
  </div>
</div>
<script>
(function(){
  var MOCK = ${JSON.stringify(opts)};
  var state = { mode: "basic", html: "", category: "", tags: [] };

  if (MOCK.breakClipboard) {
    try { Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }); } catch (e) {}
  }

  var titleEl = document.getElementById("post-title-inp");
  var basicWrap = document.getElementById("basic-editor");
  var htmlWrap = document.getElementById("html-editor-wrap");
  var ifr = document.getElementById("editor-tistory_ifr");
  var cmEl = document.querySelector(".CodeMirror.cm-s-tistory-html");
  var cmVal = "";

  // ---- TinyMCE (기본모드) ----
  ifr.srcdoc = '<!doctype html><html><body id="tinymce" contenteditable="true" style="min-height:220px;margin:8px"></body></html>';
  ifr.addEventListener("load", function(){
    try {
      var b = ifr.contentDocument.getElementById("tinymce");
      var sync = function(){ state.html = b.innerHTML; };
      b.addEventListener("input", sync);
      try { new MutationObserver(sync).observe(b, { childList: true, subtree: true, characterData: true }); } catch (e) {}
    } catch (e) {}
  });
  function tinyBody(){ try { return ifr.contentDocument.getElementById("tinymce"); } catch (e) { return null; } }
  function loadBasic(html){
    var b = tinyBody();
    if (b) b.innerHTML = html || "";
    state.html = html || "";
  }

  // ---- CodeMirror (HTML 모드) ----
  // 실제 티스토리처럼 setValue 는 화면값만 바꾸고 저장 상태(React)는 갱신하지 않는다.
  // origin === '+input' 인 replaceRange 만 저장 상태(state.html)를 갱신한다.
  var cm = {
    getValue: function(){ return cmVal; },
    setValue: function(v){ cmVal = String(v); },
    lastLine: function(){ return Math.max(0, cmVal.split("\\n").length - 1); },
    getLine: function(n){ return cmVal.split("\\n")[n] || ""; },
    replaceRange: function(text, from, to, origin){
      if (text === "" && to && from && from.line === 0 && from.ch === 0) { cmVal = ""; return; }
      if (from && from.line === 0 && from.ch === 0 && !to) { cmVal = String(text) + cmVal; }
      else { cmVal = String(text); }
      if (origin === "+input") state.html = cmVal;
    },
    focus: function(){}
  };
  cmEl.CodeMirror = cm;

  var modeMenu = document.getElementById("mode-menu");
  document.getElementById("editor-mode-layer-btn-open").addEventListener("click", function(){
    modeMenu.classList.toggle("hidden");
  });
  function updateModeClasses(){
    modeMenu.classList.add("hidden");
  }
  document.getElementById("editor-mode-kakao-tistory").addEventListener("click", function(){
    updateModeClasses();
    if (state.mode === "basic") return;
    if (!window.confirm("에디터 모드를 변경하시겠습니까? 기본모드로 전환합니다.")) return;
    state.html = cmVal;
    loadBasic(state.html);
    state.mode = "basic";
    htmlWrap.classList.add("hidden");
    basicWrap.classList.remove("hidden");
  });
  document.getElementById("editor-mode-html-tistory").addEventListener("click", function(){
    updateModeClasses();
    if (state.mode === "html") return;
    if (MOCK.breakHtmlMode) return; // 모드 전환이 조용히 실패하는 상황
    if (!window.confirm("에디터 모드를 변경하시겠습니까? HTML 모드로 전환합니다.")) return;
    cmVal = state.html;
    state.mode = "html";
    basicWrap.classList.add("hidden");
    htmlWrap.classList.remove("hidden");
  });

  // ---- 카테고리 ----
  var catBtn = document.getElementById("category-btn");
  var catList = document.getElementById("category-list");
  catBtn.addEventListener("click", function(){ catList.classList.toggle("hidden"); });
  Array.prototype.forEach.call(catList.querySelectorAll("button"), function(b){
    b.addEventListener("click", function(){
      state.category = (b.textContent || "").replace(/\\s+/g, " ").trim();
      catBtn.textContent = state.category;
      catList.classList.add("hidden");
    });
  });

  // ---- 태그 (10개에서 입력칸이 닫힘) ----
  var tagInput = document.getElementById("tagText");
  tagInput.addEventListener("keydown", function(e){
    if (e.key !== "Enter") return;
    e.preventDefault();
    var v = String(tagInput.value || "").trim();
    if (!v) return;
    if (state.tags.length >= 10) return;
    state.tags.push(v);
    var li = document.createElement("li");
    li.className = "txt_tag";
    li.textContent = v;
    document.getElementById("tagList").appendChild(li);
    tagInput.value = "";
    if (state.tags.length >= 10) { tagInput.parentNode.removeChild(tagInput); }
  });

  // ---- 완료 → 발행 설정 창 ----
  document.getElementById("publish-layer-btn").addEventListener("click", function(){
    if (!String(titleEl.value || "").trim()) { window.alert("제목을 입력해 주세요."); return; }
    var txt = String(state.html || "").replace(/<[^>]+>/g, "").replace(/\\s+/g, "");
    if (txt.length < 50) { window.alert("내용을 입력해 주세요."); return; }
    document.getElementById("publish-layer").classList.remove("hidden");
  });

  // ---- 공개 발행 ----
  document.getElementById("publish-btn").addEventListener("click", function(){
    var pub = document.getElementById("open20").checked;
    var priv = document.getElementById("open0").checked;
    var prot = document.getElementById("open10").checked;
    var body = {
      title: String(titleEl.value || ""),
      category: state.category,
      tags: state.tags.slice(),
      html: state.html,
      mode: state.mode,
      visibility: pub ? "public" : priv ? "private" : prot ? "protected" : "none"
    };
    fetch("/api/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function(r){ return r.json(); })
      .then(function(j){
        if (j && j.ok) { window.location.href = "/manage/posts/?published=" + j.id; }
        else { window.alert("발행 실패: " + ((j && j.error) || "unknown")); }
      })
      .catch(function(e){ window.alert("발행 오류: " + e); });
  });

  // ---- 임시저장 이어쓰기 확인창 (있으면 취소해야 새 글) ----
  if (MOCK.draftPrompt) {
    setTimeout(function(){
      if (window.confirm("저장된 글이 있습니다. 이어서 작성하시겠습니까?")) {
        titleEl.value = "이전 임시저장 제목(덮어쓰면 안 됨)";
        loadBasic("<p>이전 임시저장 본문</p>");
      }
    }, 300);
  }
})();
</script>
</body></html>`;

export async function startMockSite(options = {}) {
  const state = {
    opts: Object.assign({ breakHtmlMode: false, breakClipboard: false, draftPrompt: false }, options),
    published: [],
    nextId: 100,
    hits: [],
  };

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    const p = u.pathname;
    const cookie = String(req.headers.cookie || "");
    const authed = /(?:^|;\s*)TSSESSION=valid-session(?:;|$)/.test(cookie);
    state.hits.push({ at: new Date().toISOString(), method: req.method, path: p, authed });

    const send = (code, body, type, headers) => {
      res.writeHead(code, Object.assign({ "Content-Type": type || "text/html; charset=utf-8", "Cache-Control": "no-store" }, headers || {}));
      res.end(body);
    };
    const redirect = (loc, headers) => {
      res.writeHead(302, Object.assign({ Location: loc }, headers || {}));
      res.end();
    };

    if (p === "/auth/login") {
      return send(
        200,
        '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>TISTORY 로그인</title></head><body><h2>로그인</h2><a href="/auth/kakao?next=' +
          encodeURIComponent("/manage/newpost") +
          '">카카오계정으로 로그인</a></body></html>'
      );
    }
    if (p === "/auth/kakao") {
      const next = u.searchParams.get("next") || "/manage/newpost";
      return redirect(next, { "Set-Cookie": "TSSESSION=valid-session; Path=/; HttpOnly; SameSite=Lax" });
    }
    if (p === "/manage" || p === "/manage/") {
      if (!authed) return redirect("/auth/login?redirectUrl=" + encodeURIComponent(p));
      return send(200, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>세픽기획 블로그 관리</title></head><body><h1>세픽기획 블로그 관리 (mock)</h1><p>dodoapple0331.tistory.com</p><a href="/manage/newpost">글쓰기</a></body></html>');
    }
    if (p === "/manage/newpost" || p === "/manage/newpost/") {
      if (!authed) return redirect("/auth/login?redirectUrl=" + encodeURIComponent("/manage/newpost"));
      return send(200, EDITOR_HTML(state.opts));
    }
    if (p === "/manage/posts" || p === "/manage/posts/") {
      if (!authed) return redirect("/auth/login?redirectUrl=" + encodeURIComponent(p));
      const rows = state.published
        .slice()
        .reverse()
        .map((x) => '<li><a href="/' + x.id + '">' + esc(x.title) + "</a> (" + x.visibility + ", " + x.html.length + " chars)</li>")
        .join("");
      return send(200, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>글 목록</title></head><body><h1>발행된 글 목록 (mock)</h1><p>발행이 완료되었습니다.</p><ul>' + rows + "</ul></body></html>");
    }
    if (p === "/rss") {
      const items = state.published
        .slice()
        .reverse()
        .map(
          (x) =>
            "<item>\n<title>" +
            esc(x.title) +
            "</title>\n<link>http://" +
            String(req.headers.host || "") +
            "/" +
            x.id +
            "</link>\n<pubDate>" +
            new Date(x.publishedAt).toUTCString() +
            "</pubDate>\n</item>"
        )
        .join("\n");
      return send(
        200,
        '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>세픽기획</title><link>http://' +
          String(req.headers.host || "") +
          "/</link><language>ko</language>\n" +
          items +
          "\n</channel></rss>",
        "application/xml; charset=utf-8"
      );
    }
    if (p === "/api/publish" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => {
        body += c;
        if (body.length > 5 * 1024 * 1024) req.destroy();
      });
      req.on("end", () => {
        try {
          const j = JSON.parse(body || "{}");
          if (!j.title || !j.html) return send(400, JSON.stringify({ ok: false, error: "title/html required" }), "application/json");
          const id = state.nextId++;
          state.published.push({
            id: id,
            title: String(j.title),
            category: String(j.category || ""),
            tags: Array.isArray(j.tags) ? j.tags : [],
            html: String(j.html),
            mode: String(j.mode || ""),
            visibility: String(j.visibility || "none"),
            publishedAt: new Date().toISOString(),
            url: "http://" + String(req.headers.host || "") + "/" + id,
          });
          send(200, JSON.stringify({ ok: true, id: id, url: "http://" + String(req.headers.host || "") + "/" + id }), "application/json");
        } catch (e) {
          send(500, JSON.stringify({ ok: false, error: String(e && e.message) }), "application/json");
        }
      });
      return;
    }
    if (/^\/\d+$/.test(p)) {
      const id = Number(p.slice(1));
      const x = state.published.find((y) => y.id === id);
      if (!x) return send(404, "not found", "text/plain; charset=utf-8");
      return send(200, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + esc(x.title) + "</title></head><body><h1>" + esc(x.title) + "</h1>" + x.html + "</body></html>");
    }
    return send(404, "mock 404: " + p, "text/plain; charset=utf-8");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const host = "127.0.0.1:" + port;
  return {
    port: port,
    host: host,
    url: "http://" + host,
    state: state,
    published: () => state.published,
    setOption: (k, v) => {
      state.opts[k] = v;
    },
    reset: () => {
      state.published = [];
      state.nextId = 100;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// node tools/mock_site.mjs 로 단독 실행하면 8899 포트에서 계속 대기(수동 디버깅용)
const isMain = process.argv[1] && process.argv[1].endsWith("mock_site.mjs");
if (isMain) {
  const s = await startMockSite({});
  console.log("mock tistory site: " + s.url + " (Ctrl+C to stop)");
}
