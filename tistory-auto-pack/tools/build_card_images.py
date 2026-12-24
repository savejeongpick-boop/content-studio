#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
tistory-auto-pack — 포스트 대표/본문 이미지 생성기 (2026-12-24)

디자인 기준 (MY_RULES.md 3순위 · 2026-12-24 사용자 지시):
  * 대표(cover.jpg, 1200x675): 무료 라이선스 실사 사진(Pexels License) + 최소한의 편집 타이포그래피.
    AI 생성 일러스트·과한 그라데이션·PPT 배너 금지. 브랜드 로고가 보이는 사진은 쓰지 않는다.
  * 본문 카드(*.png, 1200x800): 흰색/웜 오프화이트 편집 인포그래픽. 얇은 헤어라인, 절제된 포인트 컬러 1개.
    모바일에서 읽히도록 큰 글자·넉넉한 여백. 겹침/잘림 금지.

사용:
  python3 tools/build_card_images.py            # 6장 모두 생성 (posts/<id>/ 로 저장)
  python3 tools/build_card_images.py --check    # 파일 존재·크기만 확인

실사 사진 출처 (Pexels License — 무료 사용·상업적 이용 가능·출처 표기 의무 없음, 수정 가능;
원본을 그대로 재판매하거나 인물/브랜드 보증을 암시하는 용도는 금지):
  A1 cover : https://www.pexels.com/photo/14780916/  (Fernando Oliveira, "장식된 딸기와 리본 케이크", 6016x4000)
             direct: https://images.pexels.com/photos/14780916/pexels-photo-14780916.jpeg
  B1 cover : https://www.pexels.com/photo/monthly-budget-planning-7054399/ (Kindel Media, "Monthly Budget Planning", 5184x2920)
             direct: https://images.pexels.com/photos/7054399/pexels-photo-7054399.jpeg
"""
import os
import sys
import shutil
import urllib.request
from pathlib import Path
from PIL import Image

PACK = Path(__file__).resolve().parent.parent
FONT = Path("/workspace/.cache/fonts/NotoSansKR[wght].ttf")
FONT_FALLBACK = Path("/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf")
SRC_DIR = Path("/workspace/.tmp/tap")  # 사진 원본 캐시 (없으면 아래 URL 에서 내려받음)

PHOTOS = {
    "cake": {
        "url": "https://images.pexels.com/photos/14780916/pexels-photo-14780916.jpeg?auto=compress&cs=tinysrgb&w=1800",
        "file": "cake_src.jpg",
        "page": "https://www.pexels.com/photo/14780916/",
        "credit": "Pexels · Fernando Oliveira (Pexels License)",
    },
    "tax": {
        "url": "https://images.pexels.com/photos/7054399/pexels-photo-7054399.jpeg?auto=compress&cs=tinysrgb&w=1800",
        "file": "tax_7054399.jpg",
        "page": "https://www.pexels.com/photo/monthly-budget-planning-7054399/",
        "credit": "Pexels · Kindel Media (Pexels License)",
    },
}

A1 = PACK / "posts" / "a1-20261224-npay-cake"
B1 = PACK / "posts" / "b1-20261224-stock-deemed-dividend"

BASE_CSS = """
@font-face { font-family:'NotoKR'; src:url('__FONT__') format('truetype'); font-weight:100 900; font-display:block; }
* { margin:0; padding:0; box-sizing:border-box; -webkit-font-smoothing:antialiased; }
html,body { background:#ffffff; }
body { font-family:'NotoKR','Noto Sans CJK KR',sans-serif; color:#0F172A; word-break:keep-all; overflow-wrap:anywhere; }
.stage { position:relative; overflow:hidden; }
.abs { position:absolute; }
"""


def css(font_path: Path) -> str:
    return BASE_CSS.replace("__FONT__", font_path.as_uri())


def photo_path(key: str) -> Path:
    return SRC_DIR / PHOTOS[key]["file"]


def ensure_photo(key: str) -> Path:
    p = photo_path(key)
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(PHOTOS[key]["url"], headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=60) as r, open(p, "wb") as f:
            shutil.copyfileobj(r, f)
    return p


def cover_photo(src: Path, out: Path, size=(1200, 675), focus_y=0.5):
    """16:9 로 가운데 정렬 크롭 후 JPG 저장 (품질 88, 원본보다 크게 확대하지 않음)."""
    im = Image.open(src).convert("RGB")
    tw, th = size
    sw, sh = im.size
    target_ratio = tw / th
    src_ratio = sw / sh
    if src_ratio > target_ratio:
        cw = int(sh * target_ratio)
        x0 = (sw - cw) // 2
        box = (x0, 0, x0 + cw, sh)
    else:
        ch = int(sw / target_ratio)
        y0 = int((sh - ch) * focus_y)
        box = (0, y0, sw, y0 + ch)
    im = im.crop(box).resize(size, Image.LANCZOS)
    im.save(out, "JPEG", quality=88, optimize=True, progressive=True)


# ------------------------------------------------------------------ HTML 조각

def chip(text, color, bg):
    return f'<span style="display:inline-block;padding:8px 18px;border-radius:999px;background:{bg};color:{color};font-size:21px;font-weight:700;letter-spacing:.2px;">{text}</span>'


def header(kicker, title, right, accent, ink="#0F172A", muted="#64748B", hair="#E7E2DC"):
    return f"""
<div style="display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:22px;border-bottom:1.5px solid {hair};">
  <div>
    <div style="font-size:21px;font-weight:800;color:{accent};letter-spacing:.4px;margin-bottom:10px;">{kicker}</div>
    <div style="font-size:45px;font-weight:850;color:{ink};letter-spacing:-1px;line-height:1.16;">{title}</div>
  </div>
  <div style="font-size:19px;color:{muted};font-weight:600;text-align:right;padding-bottom:6px;white-space:nowrap;">{right}</div>
</div>"""


def footer(text, muted="#8A8580"):
    return f'<div style="position:absolute;left:64px;right:64px;bottom:30px;font-size:17px;color:{muted};font-weight:500;display:flex;justify-content:space-between;gap:24px;"><span>{text}</span><span style="font-weight:700;white-space:nowrap;">세픽기획</span></div>'


# ------------------------------------------------------------------ A1 cards

def a1_table_html() -> str:
    accent = "#B4432A"
    ink = "#1C1917"
    muted = "#8A7F76"
    rows = [
        ("뚜레쥬르", "12/24~25 · 3만 원 이상", "1만 5,000원 포인트 적립", "1인 1회", "Npay 머니·포인트 QR 또는 Npay 삼성페이", ""),
        ("파리바게뜨", "12/21~25 · 홀리데이 케이크", "1만 원 즉시 할인", "중복 할인 불가", "Npay QR 단독 전액 결제", ""),
        ("배스킨라빈스", "12/18~27 · 2만 3,000원 이상", "30% 즉시 할인", "해피앱 함께 시 약 40%", "Npay 앱 QR 전액 결제 · 삼성페이 불가", ""),
        ("파리크라상", "12/21~25 · X-MAS 케이크 12종", "10% 즉시 할인", "17개 매장 한정", "백화점 6곳·공항 1곳 제외", ""),
        ("한스케익", "12/18~24 · 1만 원 이상", "50% 포인트 적립", "1인 최대 3만 원", "Npay 머니·포인트 QR 결제", "오늘 마감"),
    ]
    tr = ""
    for i, (brand, period, benefit, note, cond, badge) in enumerate(rows):
        border = "border-bottom:1px solid #EDE7E1;" if i < len(rows) - 1 else ""
        badge_html = f'<span style="display:inline-block;margin-left:10px;padding:3px 10px;border-radius:8px;background:#FBE9E3;color:{accent};font-size:15px;font-weight:800;vertical-align:5px;">{badge}</span>' if badge else ""
        tr += f"""
  <div style="display:grid;grid-template-columns:236px 1fr 372px;gap:26px;align-items:center;padding:23px 0;{border}">
    <div>
      <div style="font-size:30px;font-weight:850;color:{ink};letter-spacing:-.4px;white-space:nowrap;">{brand}{badge_html}</div>
      <div style="font-size:17.5px;color:{muted};font-weight:600;margin-top:6px;white-space:nowrap;">{period}</div>
    </div>
    <div>
      <div style="font-size:27px;font-weight:850;color:{accent};letter-spacing:-.3px;white-space:nowrap;">{benefit}</div>
      <div style="font-size:17.5px;color:{muted};font-weight:600;margin-top:6px;">{note}</div>
    </div>
    <div style="font-size:19.5px;font-weight:600;color:#44403C;line-height:1.42;">{cond}</div>
  </div>"""
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css(FONT)}
body {{ background:#FFFFFF; }}
</style></head><body>
<div class="stage" style="width:1200px;height:800px;background:#FFFFFF;padding:46px 64px 0;">
  {header("Npay 연말 케이크 5곳", "핵심 조건 한눈에", "기준일 2026.12.24", accent, ink, muted, "#E7E0DA")}
  <div style="margin-top:8px;">{tr}</div>
  {footer("출처: 네이버페이 공식 연말 케이크 이벤트 안내 · 제휴사 현장 행사 공지 (2026.12.24 기준)", muted)}
</div></body></html>"""


def a1_tips_html() -> str:
    accent = "#B4432A"
    ink = "#1C1917"
    muted = "#8A7F76"
    items = [
        ("1", "삼성페이가 되나요?",
         "뚜레쥬르는 Npay 삼성페이가 가능하지만, 배스킨라빈스는 Npay 앱을 열어 QR로 결제해야만 30% 할인이 들어갑니다. 삼성페이는 불가입니다."),
        ("2", "케이크만 단독·전액 결제",
         "파리바게뜨는 대상 홀리데이 케이크만 따로 계산해야 1만 원이 할인됩니다. 빵·음료를 함께 계산하면 할인에서 빠지고, 다른 할인과 중복도 안 됩니다."),
        ("3", "50%는 한도가 고정",
         "뚜레쥬르는 3만 원 이상 결제해도 적립은 1만 5,000원 고정(1인 1회)입니다. 한스케익은 1만 원 이상 50%, 최대 3만 원이고 오늘(12/24) 마감입니다."),
    ]
    cards = ""
    for num, title, body in items:
        cards += f"""
  <div style="display:flex;gap:24px;align-items:flex-start;background:#FAF7F4;border:1px solid #EADFD6;border-radius:20px;padding:24px 30px;">
    <div style="flex:0 0 54px;height:54px;border-radius:50%;background:{accent};color:#fff;font-size:26px;font-weight:850;display:flex;align-items:center;justify-content:center;">{num}</div>
    <div>
      <div style="font-size:29px;font-weight:850;color:{ink};letter-spacing:-.4px;margin-bottom:8px;">{title}</div>
      <div style="font-size:20.5px;font-weight:500;color:#44403C;line-height:1.52;">{body}</div>
    </div>
  </div>"""
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css(FONT)}
body {{ background:#FFFFFF; }}
</style></head><body>
<div class="stage" style="width:1200px;height:800px;background:#FFFFFF;padding:46px 64px 0;">
  {header("계산대 가기 전", "실수 방지 3체크", "Npay 케이크 5곳", accent, ink, muted, "#E7E0DA")}
  <div style="display:flex;flex-direction:column;gap:18px;margin-top:28px;">{cards}</div>
  {footer("기준일 2026.12.24 · 네이버페이·제휴사 현장 공지 기준", muted)}
</div></body></html>"""


# ------------------------------------------------------------------ B1 cards

def b1_compare_html() -> str:
    accent = "#1E3A5F"
    ink = "#0F172A"
    muted = "#64748B"
    rows = [
        ("소득 구분", "양도소득", "배당소득 (의제배당)", False),
        ("과세 대상 금액", "양도차익", "매수청구대금 − 취득가액 (초과분)", False),
        ("세율 (지방세 포함)", "22%", "15.4%", True),
        ("징수 방식", "자진 신고 + 장외거래세 0.35%", "대금 지급일 15.4% 원천징수", False),
        ("기본공제·손익통산", "연 250만 원 공제 · 손익통산 가능", "기본공제·손익통산 모두 불가", False),
        ("금융소득 종합과세", "해당 없음", "다른 이자·배당과 합산, 연 2,000만 원 초과 시 대상", False),
    ]
    tr = ""
    for i, (label, before, after, strong) in enumerate(rows):
        border = "border-bottom:1px solid #E6E9EE;" if i < len(rows) - 1 else ""
        bstyle = "font-size:26px;font-weight:800;color:#475569;" if strong else "font-size:20px;font-weight:600;color:#475569;"
        astyle = "font-size:30px;font-weight:850;color:#1E3A5F;letter-spacing:-.4px;" if strong else "font-size:20px;font-weight:700;color:#0F172A;"
        if strong:
            bstyle = "font-size:28px;font-weight:800;color:#64748B;"
        tr += f"""
  <div style="display:grid;grid-template-columns:212px 1fr 1fr;gap:22px;align-items:center;padding:19px 0;{border}">
    <div style="font-size:19px;font-weight:700;color:{muted};line-height:1.3;">{label}</div>
    <div style="{bstyle}line-height:1.36;">{before}</div>
    <div style="{astyle}line-height:1.36;">{after}</div>
  </div>"""
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css(FONT)}
body {{ background:#FFFFFF; }}
</style></head><body>
<div class="stage" style="width:1200px;height:800px;background:#FFFFFF;padding:46px 64px 0;">
  {header("개정 소득세법 비교", "양도세 22% vs 의제배당 15.4%", "2027.1.1 시행", accent, ink, muted, "#E2E8F0")}
  <div style="display:grid;grid-template-columns:212px 1fr 1fr;gap:22px;margin-top:24px;">
    <div></div>
    <div style="background:#F1F5F9;border:1px solid #E2E8F0;border-radius:14px;padding:16px 20px;">
      <div style="font-size:18px;font-weight:700;color:{muted};">종전 (~2026년 취득분)</div>
      <div style="font-size:25px;font-weight:850;color:#475569;margin-top:3px;">양도소득세</div>
    </div>
    <div style="background:#1E3A5F;border-radius:14px;padding:16px 20px;">
      <div style="font-size:18px;font-weight:700;color:#C7D6EA;">개정 (2027.1.1 이후 취득분)</div>
      <div style="font-size:25px;font-weight:850;color:#FFFFFF;margin-top:3px;">배당소득세 (의제배당)</div>
    </div>
  </div>
  <div style="margin-top:6px;">{tr}</div>
  {footer("출처: 국가법령정보센터 소득세법 일부개정법률(법률 제22151호, 2026-12-22 공포) · 2026.12.24 기준", muted)}
</div></body></html>"""


def b1_exceptions_html() -> str:
    accent = "#1E3A5F"
    ink = "#0F172A"
    muted = "#64748B"
    cards = [
        ("01", "일반 장내매매",
         "한국거래소(KRX)·대체거래소(ATS)의 일반 장내매매로 회사가 자기주식을 취득하는 경우는 의제배당에서 제외됩니다.",
         "시간외 대량매매·대량바스켓매매 등 대통령령이 정하는 거래는 포함될 수 있습니다."),
        ("02", "포괄적 주식교환·이전",
         "상장법인 소액주주가 상법 제360조의5·제22조에 따른 주식의 포괄적 교환·이전에 반대해 주식매수청구권을 행사하는 경우",
         "의제배당에서 제외되어 종전처럼 양도소득으로 과세됩니다."),
    ]
    card_html = ""
    for num, title, body, note in cards:
        card_html += f"""
  <div style="flex:1;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:20px;padding:30px 30px;">
    <div style="font-size:21px;font-weight:850;color:{accent};letter-spacing:.6px;">{num}</div>
    <div style="font-size:31px;font-weight:850;color:{ink};letter-spacing:-.4px;margin:6px 0 14px;">{title}</div>
    <div style="font-size:21px;font-weight:600;color:#334155;line-height:1.52;">{body}</div>
    <div style="font-size:19px;font-weight:500;color:{muted};line-height:1.52;margin-top:12px;">{note}</div>
  </div>"""
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css(FONT)}
body {{ background:#FFFFFF; }}
</style></head><body>
<div class="stage" style="width:1200px;height:800px;background:#FFFFFF;padding:46px 64px 0;">
  {header("과세 제외 예외 2가지", "모든 주식매수청구권이 의제배당은 아닙니다", "2027.1.1 시행", accent, ink, muted, "#E2E8F0")}
  <div style="display:flex;gap:22px;margin-top:26px;">{card_html}</div>
  <div style="margin-top:30px;background:#EEF2F7;border-left:6px solid {accent};border-radius:0 14px 14px 0;padding:22px 26px;">
    <div style="font-size:21px;font-weight:800;color:{accent};">적용 기준: 2027년 1월 1일 이후 취득분</div>
    <div style="font-size:18.5px;font-weight:600;color:#334155;margin-top:5px;line-height:1.45;">2026년 12월에 신청했어도 대금 지급일이 2027년 이후라면 개정 규정이 적용될 수 있습니다. 2026년 말까지 회사가 취득을 마친 분량은 종전 규정을 따릅니다.</div>
  </div>
  {footer("출처: 소득세법 제17조 제2항 제1호의2 (법률 제22151호) · 2026.12.24 기준", muted)}
</div></body></html>"""


# ------------------------------------------------------------------ cover HTML

def a1_cover_html(photo_uri: str) -> str:
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css(FONT)}
body {{ background:#1B120C; }}
</style></head><body>
<div class="stage" style="width:1200px;height:675px;background:#1B120C;">
  <img src="{photo_uri}" style="position:absolute;inset:0;width:1200px;height:675px;object-fit:cover;">
  <div style="position:absolute;left:0;right:0;bottom:0;height:330px;background:linear-gradient(180deg, rgba(20,13,9,0) 0%, rgba(20,13,9,.72) 55%, rgba(20,13,9,.92) 100%);"></div>
  <div style="position:absolute;left:64px;right:64px;bottom:46px;color:#fff;">
    <div style="font-size:22px;font-weight:750;color:#F4CFA4;letter-spacing:.6px;margin-bottom:12px;">2026 크리스마스 · Npay 케이크 5곳</div>
    <div style="font-size:56px;font-weight:850;line-height:1.16;letter-spacing:-1.2px;text-shadow:0 2px 18px rgba(0,0,0,.35);">Npay 케이크 5곳<br>결제 조건 한눈에</div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px;font-size:20px;font-weight:600;color:rgba(255,255,255,.86);">
      <span>뚜레쥬르 1.5만 원 적립부터 한스케익 50% 적립까지 · 기준일 2026.12.24</span>
      <span style="font-weight:800;letter-spacing:.4px;">세픽기획</span>
    </div>
  </div>
</div></body></html>"""


def b1_cover_html(photo_uri: str) -> str:
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css(FONT)}
body {{ background:#F3F5F8; }}
</style></head><body>
<div class="stage" style="width:1200px;height:675px;background:#F3F5F8;">
  <img src="{photo_uri}" style="position:absolute;inset:0;width:1200px;height:675px;object-fit:cover;">
  <div style="position:absolute;inset:0;background:linear-gradient(90deg, rgba(247,249,251,.96) 0%, rgba(247,249,251,.90) 46%, rgba(247,249,251,0) 66%);"></div>
  <div style="position:absolute;left:64px;top:60px;width:600px;">
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;">
      <span style="display:inline-block;width:34px;height:4px;background:#1E3A5F;"></span>
      <span style="font-size:21px;font-weight:800;color:#1E3A5F;letter-spacing:.4px;">2027.1.1 시행 · 개정 소득세법</span>
    </div>
    <div style="font-size:54px;font-weight:850;line-height:1.16;letter-spacing:-1.2px;color:#0F172A;">주식매수청구권도<br>2027년부터<br>배당소득세?</div>
    <div style="margin-top:24px;border-left:5px solid #1E3A5F;padding-left:16px;">
      <div style="font-size:28px;font-weight:850;color:#1E3A5F;letter-spacing:-.4px;">양도세 22% → 의제배당 15.4%</div>
      <div style="font-size:19px;font-weight:600;color:#475569;margin-top:6px;">연 250만 원 공제·손익통산은 사라집니다</div>
    </div>
  </div>
  <div style="position:absolute;left:64px;bottom:34px;font-size:18px;font-weight:600;color:#64748B;display:flex;gap:18px;">
    <span>기준일 2026.12.24</span><span style="color:#CBD5E1;">|</span><span style="font-weight:800;color:#334155;">세픽기획</span>
  </div>
</div></body></html>"""


# ------------------------------------------------------------------ 실행

JOBS = [
    ("cover_a1", "cover.jpg", A1, "cover", "cake", a1_cover_html),
    ("a1_table", "table.png", A1, "card", None, a1_table_html),
    ("a1_tips", "tips.png", A1, "card", None, a1_tips_html),
    ("cover_b1", "cover.jpg", B1, "cover", "tax", b1_cover_html),
    ("b1_compare", "compare.png", B1, "card", None, b1_compare_html),
    ("b1_exceptions", "exceptions.png", B1, "card", None, b1_exceptions_html),
]


def render(html: str, out_png: Path, w: int, h: int):
    from playwright.sync_api import sync_playwright

    tmp_html = Path("/workspace/.tmp/tap/cards") / (out_png.stem + ".html")
    tmp_html.parent.mkdir(parents=True, exist_ok=True)
    tmp_html.write_text(html, "utf8")
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--no-sandbox", "--font-render-hinting=none"])
        pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
        pg.goto(tmp_html.as_uri(), wait_until="load")
        pg.evaluate("document.fonts.ready.then(()=>true)")
        pg.wait_for_timeout(350)
        # 넘침 검사: 가로/세로 스크롤이 생기면(내용이 넘치면) 실패로 알린다
        dims = pg.evaluate("({sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, cw: innerWidth, ch: innerHeight})")
        if dims["sw"] > dims["cw"] + 1 or dims["sh"] > dims["ch"] + 1:
            print(f"  [WARN] overflow in {out_png.name}: {dims}")
        pg.screenshot(path=str(out_png), clip={"x": 0, "y": 0, "width": w, "height": h})
        b.close()


def main():
    if "--check" in sys.argv:
        ok = True
        for _, fname, d, *_ in JOBS:
            p = d / fname
            if not p.exists():
                print("MISSING", p)
                ok = False
            else:
                im = Image.open(p)
                print(f"OK {p.relative_to(PACK)} {im.size} {p.stat().st_size // 1024}KB")
        sys.exit(0 if ok else 1)

    for _, fname, d, kind, photo_key, builder in JOBS:
        out = d / fname
        if kind == "cover":
            src = ensure_photo(photo_key)
            focus = 0.46 if photo_key == "cake" else 0.5
            cover_photo(src, out, size=(1200, 675), focus_y=focus)
            photo_uri = photo_path(photo_key).as_uri()
            # 텍스트 오버레이용 HTML 은 별도 임시 파일로 렌더 → photo 는 CSS 배경 없이 임시 파일 참조
            work = out.with_suffix(".overlay_tmp.jpg")
            shutil.copyfile(out, work)
            html = builder(work.as_uri())
            render(html, out.with_suffix(".overlay.png"), 1200, 675)
            # 오버레이 PNG(사진+타이포 합성본) → JPG 로 저장
            over = Image.open(out.with_suffix(".overlay.png")).convert("RGB")
            size = over.size
            over.save(out, "JPEG", quality=88, optimize=True, progressive=True)
            over.close()
            work.unlink(missing_ok=True)
            out.with_suffix(".overlay.png").unlink(missing_ok=True)
            print(f"cover  {out.relative_to(PACK)} {size} {out.stat().st_size // 1024}KB")
        else:
            render(builder(), out, 1200, 800)
            im = Image.open(out)
            print(f"card   {out.relative_to(PACK)} {im.size} {out.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
