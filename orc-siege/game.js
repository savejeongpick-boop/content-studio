/* ==========================================================================
   👹 오크 키우기 공성전 — game.js
   도트 + 클리커 + 방치형 / localStorage 자동 저장 / 외부 라이브러리 없음
   ========================================================================== */
(function () {
'use strict';

/* ────────────────────────── 0. 기본 상수 ────────────────────────── */
var SAVE_KEY = 'orcSiege.save.v1';
var W = 200, H = 150;

var HP_BASE = 10, HP_GROW = 1.45;      /* 성벽 체력 */
var GOLD_BASE = 9, GOLD_GROW = 1.42;   /* 스테이지 보상 */
var BOSS_MULT = 2.5, BOSS_TIME = 35;   /* 보스 성 */
var BOSS_EVERY = 5;
var BOSS_HEAL = 0.4;                   /* 보스 실패 시 성벽 보수 */
var REBIRTH_MIN = 25;                  /* 환생 가능 최고 성 */

var UNITS = [
  { id: 'orc', name: '도끼 오크',   cost: 30,    cmul: 1.14, dps: 1.2,  unlock: 1,  note: '투박하지만 성실한 자동 공격수' },
  { id: 'cat', name: '투석기',      cost: 260,   cmul: 1.14, dps: 11,   unlock: 4,  note: '성벽 너머로 돌을 던진다' },
  { id: 'sha', name: '오크 주술사', cost: 2400,  cmul: 1.14, dps: 75,   unlock: 10, note: '저주로 성벽을 삭힌다' },
  { id: 'gia', name: '공성 거인',   cost: 19000, cmul: 1.14, dps: 520,  unlock: 18, note: '한 방에 성문을 부순다' }
];

var UPS = [
  { id: 'axe',   name: '족장의 도끼',   cost: 8,   cmul: 1.16, unlock: 1 },
  { id: 'pouch', name: '황금 주머니',   cost: 40,  cmul: 1.20, unlock: 2 },
  { id: 'glove', name: '약탈자의 장갑', cost: 120, cmul: 1.24, unlock: 6 },
  { id: 'heart', name: '광기의 심장',   cost: 320, cmul: 1.24, unlock: 12 }
];

var RELICS = [
  { id: 'power', ico: '💥', name: '공격의 뼈',    max: 99, cost: function (l) { return 2 * l + 2; },
    desc: function (l) { return '모든 피해 <b>×' + (Math.pow(1.2, l)).toFixed(2) + '</b> → <b>×' + (Math.pow(1.2, l + 1)).toFixed(2) + '</b>'; } },
  { id: 'greed', ico: '🪙', name: '탐욕의 뼈',    max: 99, cost: function (l) { return 2 * l + 3; },
    desc: function (l) { return '골드 획득 <b>×' + (Math.pow(1.2, l)).toFixed(2) + '</b> → <b>×' + (Math.pow(1.2, l + 1)).toFixed(2) + '</b>'; } },
  { id: 'sleep', ico: '🌙', name: '잠든 오크',    max: 6,  cost: function (l) { return 3 + 2 * l; },
    desc: function (l) { return '오프라인 <b>' + (4 + 2 * l) + '시간</b> → <b>' + (4 + 2 * (l + 1)) + '시간</b>'; } },
  { id: 'horn',  ico: '📯', name: '전쟁의 북소리', max: 6,  cost: function (l) { return 4 + 3 * l; },
    desc: function (l) { return '스킬 쿨다운 <b>-' + (8 * l) + '%</b> → <b>-' + (8 * (l + 1)) + '%</b>'; } },
  { id: 'start', ico: '🚩', name: '선봉대',       max: 10, cost: function (l) { return 3 + 3 * l; },
    desc: function (l) { return '환생 시작 성 <b>' + (1 + 2 * l) + '</b> → <b>' + (1 + 2 * (l + 1)) + '</b>'; } }
];

var SKILLS = {
  berserk: { name: '광폭화',    ico: '🔥', cd: 80,  dur: 10, unlock: 1,  tip: '탭 피해 ×8' },
  fire:    { name: '불화살',    ico: '🏹', cd: 110, dur: 14, unlock: 7,  tip: '모든 피해 ×2.5' },
  loot:    { name: '전리품 2배', ico: '💰', cd: 140, dur: 18, unlock: 13, tip: '골드 ×2' }
};

/* ────────────────────────── 1. 포맷 유틸 ────────────────────────── */
function fmt(n) {
  if (!isFinite(n)) return '∞';
  var neg = n < 0; n = Math.abs(n);
  var s;
  if (n < 10) s = (Math.round(n * 10) / 10).toString();
  else if (n < 1000) s = String(Math.floor(n));
  else if (n < 10000) s = Math.floor(n).toLocaleString('ko-KR');
  else {
    var u = [[1e4, '만'], [1e8, '억'], [1e12, '조'], [1e16, '경'], [1e20, '해'], [1e24, '자']];
    var i = u.length - 1;
    while (i > 0 && n < u[i][0]) i--;
    var v = n / u[i][0];
    s = (v < 100 ? v.toFixed(1) : Math.floor(v).toLocaleString('ko-KR')) + u[i][1];
  }
  return (neg ? '-' : '') + s;
}
function fmtShort(n) {
  if (!isFinite(n)) return '∞';
  if (n < 10) return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
  if (n < 1000) return String(Math.floor(n));
  var u = [[1e3, 'K'], [1e6, 'M'], [1e9, 'B'], [1e12, 'T'], [1e15, 'P'], [1e18, 'E']];
  var i = u.length - 1;
  while (i > 0 && n < u[i][0]) i--;
  var v = n / u[i][0];
  return (v < 10 ? v.toFixed(1) : String(Math.floor(v))) + u[i][1];
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function rnd(a, b) { return a + Math.random() * (b - a); }
function now() { return performance.now() / 1000; }

/* ────────────────────────── 2. 게임 상태 ────────────────────────── */
function newState() {
  return {
    v: 1,
    gold: 0, bones: 0,
    stage: 1, runMax: 1, bestStage: 1, rebirths: 0,
    wall: { hp: 0, max: 0, isBoss: false },
    boss: { active: false, t: 0 },
    up: { axe: 0, pouch: 0, glove: 0, heart: 0 },
    units: { orc: 0, cat: 0, sha: 0, gia: 0 },
    rel: { power: 0, greed: 0, sleep: 0, horn: 0, start: 0 },
    sk: { berserk: 0, fire: 0, loot: 0 },   /* 남은 쿨(초) */
    buff: { berserk: 0, fire: 0, loot: 0 }, /* 남은 지속(초) */
    buyMult: 1,
    muted: false,
    clicks: 0, clicksAt: 0, stageClears: 0,
    lastSeen: Date.now(),
    playedAt: Date.now(),
    seenHint: false
  };
}
var S = newState();

function deepFill(target, src) {
  for (var k in src) {
    if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
    if (target[k] === undefined) {
      target[k] = src[k];
    } else if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) {
      deepFill(target[k], src[k]);
    }
  }
  return target;
}

function save() {
  S.lastSeen = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* 저장 실패 무시 */ }
}
function loadSave() {
  var raw = null;
  try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { raw = null; }
  if (!raw) return false;
  try {
    var o = JSON.parse(raw);
    if (!o || typeof o !== 'object') return false;
    S = deepFill(o, newState());
    return true;
  } catch (e) { return false; }
}

/* ────────────────────────── 3. 계산식 ────────────────────────── */
function relicPower() { return Math.pow(1.2, S.rel.power); }
function relicGreed() { return Math.pow(1.2, S.rel.greed); }
function offlineCapSec() { return (4 + 2 * S.rel.sleep) * 3600; }
function skillCdMul() { return Math.max(0.4, 1 - 0.08 * S.rel.horn); }

function clickDamage() {
  var d = Math.pow(1.10, S.up.axe);
  d *= relicPower();
  if (S.buff.fire > 0) d *= 2.5;
  if (S.buff.berserk > 0) d *= 8;
  return d;
}
function unitDps(u) {
  var lv = S.units[u.id] || 0;
  if (lv <= 0) return 0;
  var d = u.dps * Math.pow(1.11, lv - 1) * relicPower();
  if (S.buff.fire > 0) d *= 2.5;
  return d;
}
function totalDps() {
  var t = 0;
  for (var i = 0; i < UNITS.length; i++) t += unitDps(UNITS[i]);
  return t;
}
function goldMul() {
  var g = (1 + 0.06 * S.up.pouch) * relicGreed();
  if (S.buff.loot > 0) g *= 2;
  return g;
}
function critChance() { return Math.min(0.6, 0.03 + 0.012 * S.up.glove); }
function critMul() { return 2 + 0.25 * S.up.heart; }

function wallHp(stage) { return Math.ceil(HP_BASE * Math.pow(HP_GROW, stage - 1)); }
function stageGold(stage) { return GOLD_BASE * Math.pow(GOLD_GROW, stage - 1); }
function goldPerDamage(stage) { return stageGold(stage) / wallHp(stage); }
function isBossStage(stage) { return stage % BOSS_EVERY === 0; }

function upgradeCost(def, level, count) {
  var total = 0;
  for (var i = 0; i < count; i++) total += def.cost * Math.pow(def.cmul, level + i);
  return total;
}
function maxBuy(def, level, gold) {
  var n = 0, cost = 0;
  while (n < 2000) {
    var c = def.cost * Math.pow(def.cmul, level + n);
    if (cost + c > gold) break;
    cost += c; n++;
  }
  return n;
}
function relicCost(def) {
  var l = S.rel[def.id] || 0;
  return def.cost(l);
}
function pendingBones() {
  if (S.runMax < REBIRTH_MIN) return 0;
  return Math.max(1, Math.floor(Math.pow(S.runMax - 20, 0.9)));
}

/* ────────────────────────── 4. 전투 ────────────────────────── */
var anim = {
  attack: 0,      /* 남은 공격 애니 시간 */
  atkDir: 0,
  shake: 0,
  flash: 0,
  ramSwing: 0,
  crumble: 0,
  bossFailAt: 0
};

function setupStage() {
  var boss = isBossStage(S.stage);
  var hp = wallHp(S.stage) * (boss ? BOSS_MULT : 1);
  S.wall.max = hp;
  S.wall.hp = hp;
  S.wall.isBoss = boss;
  S.boss.active = boss;
  S.boss.t = BOSS_TIME;
}

function damageWall(amount) {
  if (!(amount > 0) || !isFinite(amount)) return;
  var left = amount, guard = 0;
  while (left > 0 && guard++ < 600) {
    var need = S.wall.hp;
    var per = goldPerDamage(S.stage) * goldMul();
    var g = Math.min(left, need) * per;
    S.gold += g;
    if (left >= need) {
      left -= need;
      S.wall.hp = 0;
      clearStage();
    } else {
      S.wall.hp -= left;
      left = 0;
    }
  }
}

function clearStage() {
  var boss = S.wall.isBoss;
  var bonus = stageGold(S.stage) * goldMul() * (boss ? 3 : 1);
  S.gold += bonus;
  S.stageClears++;
  var cleared = S.stage;
  S.stage += 1;
  if (S.stage > S.runMax) S.runMax = S.stage;
  if (S.stage > S.bestStage) S.bestStage = S.stage;
  setupStage();

  anim.crumble = 1;
  anim.shake = boss ? 1 : 0.55;
  burst(160, 96, boss ? 34 : 18, boss ? ['#c9a24a', '#f5c451', '#e8e2cf'] : ['#9a948a', '#c9c3b8', '#6f6a62']);
  popup(160, 90, bonus, '#ffd98a', 1.25, true);

  if (!S._silent) {
    sfx(boss ? 'boss' : 'clear');
    if (boss) toast('👑 보스 성 함락! +' + fmt(bonus) + ' 🪙');
    else if (cleared % 5 === 4) toast('성 ' + (cleared + 1) + ' 도전 — 보스 성이다!');
    if (cleared > 0 && cleared % 10 === 0) toast('🔥 성 ' + cleared + ' 돌파!');
    if (cleared === REBIRTH_MIN - 1 && S.rebirths === 0) toast('🦴 환생이 해금됐어요! (하단 버튼)');
  }
}

function bossFail() {
  /* 성벽이 40% 보수됨 — 완전 리셋 대신 계속 때려서 돌파 */
  S.wall.hp = Math.min(S.wall.max, S.wall.hp + S.wall.max * BOSS_HEAL);
  S.boss.t = BOSS_TIME;
  anim.bossFailAt = now();
  if (!S._silent && now() - (anim.bossFailToast || 0) > 5) {
    anim.bossFailToast = now();
    toast('⏳ 왕이 성벽을 40% 보수했다! 계속 때려라!');
    sfx('fail');
  }
}

function doClick(cx, cy) {
  S.clicks++;
  var d = clickDamage();
  var crit = Math.random() < critChance();
  var dmg = d * (crit ? critMul() : 1);
  damageWall(dmg);
  anim.attack = 0.18;
  anim.shake = Math.max(anim.shake, crit ? 0.55 : 0.28);
  anim.flash = crit ? 1 : 0.6;
  var gy = 100 + rnd(-8, 4);
  popup(158 + rnd(-8, 8), gy, dmg, crit ? '#ffe27a' : '#ffffff', crit ? 1.15 : 0.85, crit);
  burst(158 + rnd(-6, 6), gy, crit ? 12 : 6, ['#ffe27a', '#ffffff', '#e8a33a']);
  sfx(crit ? 'crit' : 'hit');
  if (!S.seenHint) { S.seenHint = true; hideHint(); }
}

/* ────────────────────────── 5. 스킬 ────────────────────────── */
function castSkill(id) {
  var def = SKILLS[id];
  if (!def) return;
  if (S.stage < def.unlock) { toast('성 ' + def.unlock + ' 부터 해금!'); return; }
  if (S.sk[id] > 0) return;
  S.sk[id] = def.cd * skillCdMul();
  S.buff[id] = def.dur;
  sfx('skill');
  toast(def.ico + ' ' + def.name + '!');
  renderSkillBar();
}

/* ────────────────────────── 6. 환생 ────────────────────────── */
function doRebirth() {
  var b = pendingBones();
  if (b < 1) return;
  S.bones += b;
  S.rebirths++;
  S.gold = 0;
  S.up = { axe: 0, pouch: 0, glove: 0, heart: 0 };
  S.units = { orc: 0, cat: 0, sha: 0, gia: 0 };
  S.sk = { berserk: 0, fire: 0, loot: 0 };
  S.buff = { berserk: 0, fire: 0, loot: 0 };
  S.stage = 1 + 2 * S.rel.start;
  S.runMax = S.stage;
  setupStage();
  save(); buildPanels(); updateHud(); renderSkillBar();
  toast('🦴 명예의 뼈 ' + b + '개 획득! 유물에 써 보세요');
}
function openRebirth() {
  var b = pendingBones();
  if (b < 1) { toast('성 ' + REBIRTH_MIN + ' 부터 환생할 수 있어요'); return; }
  showModal('🦴 환생하기',
    '<p>지금까지의 <b>골드·강화·동료</b>를 모두 버리고, 대신 <b>명예의 뼈</b>를 받아 영구히 강해집니다.</p>' +
    '<span class="big">🦴 +' + b + '</span>' +
    '<span class="sub">최고 성 ' + S.runMax + ' 기준</span>' +
    '<table><tr><td>유지</td><td>명예의 뼈 · 유물 · 최고 기록</td></tr>' +
    '<tr><td>초기화</td><td>골드 · 강화 · 동료</td></tr>' +
    '<tr><td>다음 시작</td><td>성 ' + (1 + 2 * S.rel.start) + '</td></tr></table>',
    [{ label: '🦴 환생한다', fn: function () { closeModal(); doRebirth(); } },
     { label: '취소', alt: true, fn: closeModal }]);
}

/* ────────────────────────── 7. 오프라인 보상 ────────────────────────── */
function runOffline() {
  var gap = Math.max(0, (Date.now() - (S.lastSeen || Date.now())) / 1000);
  if (gap < 45) return null;
  var cap = offlineCapSec();
  var sec = Math.min(gap, cap);
  var g0 = S.gold, s0 = S.stage, c0 = S.stageClears;
  S._silent = true;
  var dpsv = totalDps();
  var t = 0, guard = 0;
  while (t < sec && guard++ < 90000) {
    var step = Math.min(1, sec - t);
    t += step;
    if (S.boss.active) {
      S.boss.t -= step;
      if (S.boss.t <= 0) {
        S.wall.hp = Math.min(S.wall.max, S.wall.hp + S.wall.max * BOSS_HEAL);
        S.boss.t = BOSS_TIME;
      }
    }
    if (dpsv <= 0) break;
    damageWall(dpsv * step);
  }
  S._silent = false;
  var out = {
    sec: sec, gap: gap, capped: gap > cap,
    gold: S.gold - g0, stageFrom: s0, stageTo: S.stage, clears: S.stageClears - c0
  };
  burst(160, 96, 20, ['#f5c451', '#ffd98a']);
  save();
  return out;
}

/* ────────────────────────── 8. UI ────────────────────────── */
var $ = function (id) { return document.getElementById(id); };
var UI = { rows: {}, inited: false };

function toast(msg) {
  var box = $('toasts');
  var d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  box.appendChild(d);
  setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 1800);
  if (box.childNodes.length > 3) box.removeChild(box.firstChild);
}

function showModal(title, bodyHtml, actions) {
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = bodyHtml;
  var act = $('modal-actions');
  act.innerHTML = '';
  (actions || []).forEach(function (a) {
    var b = document.createElement('button');
    b.textContent = a.label;
    if (a.alt) b.className = 'alt';
    b.addEventListener('click', a.fn);
    act.appendChild(b);
  });
  $('modal').classList.remove('hidden');
}
function closeModal() { $('modal').classList.add('hidden'); }

function updateHud() {
  $('hud-gold').textContent = fmt(S.gold);
  $('hud-bones').textContent = fmt(S.bones);
  $('hud-stage').textContent = S.stage;
  $('hud-stage-max').textContent = S.bestStage > S.stage ? '최고 ' + S.bestStage : '';
  $('dps-label').textContent = '초당 피해 ' + fmt(totalDps());
  $('cps-label').textContent = '탭 피해 ' + fmt(clickDamage());

  var hpRatio = clamp(S.wall.hp / S.wall.max, 0, 1);
  $('hp-fill').style.width = (hpRatio * 100).toFixed(1) + '%';
  $('hp-num').textContent = fmt(S.wall.hp) + ' / ' + fmt(S.wall.max);
  $('hp-label').textContent = S.wall.isBoss ? '👑 보스 성 · 왕의 성벽' : '인간 성벽';
  $('hpwrap').classList.toggle('boss', !!S.wall.isBoss);
  $('hp-crack').style.opacity = (1 - hpRatio) > 0.25 ? (1 - hpRatio).toFixed(2) : '0';

  var bw = $('bosswrap');
  if (S.boss.active) {
    bw.classList.remove('hidden');
    $('boss-time').textContent = Math.max(0, S.boss.t).toFixed(1);
    $('boss-fill').style.width = (clamp(S.boss.t / BOSS_TIME, 0, 1) * 100).toFixed(1) + '%';
  } else {
    bw.classList.add('hidden');
  }

  var rb = $('btn-rebirth');
  if (pendingBones() >= 1) rb.classList.remove('hidden'); else rb.classList.add('hidden');
}

function renderSkillBar() {
  var btns = document.querySelectorAll('#skills .skill');
  for (var i = 0; i < btns.length; i++) {
    var b = btns[i], id = b.getAttribute('data-skill'), def = SKILLS[id];
    var locked = S.stage < def.unlock;
    var cd = S.sk[id];
    b.classList.toggle('locked', locked);
    b.classList.toggle('cool', cd > 0);
    b.classList.toggle('on', S.buff[id] > 0);
    var cdEl = b.querySelector('.s-cd');
    if (cd > 0) cdEl.textContent = Math.ceil(cd) + 's';
    else if (locked) cdEl.textContent = '성' + def.unlock;
    b.title = def.tip;
  }
}

function makeThumb(key) {
  var wrap = document.createElement('div');
  wrap.className = 'thumb';
  var c = document.createElement('canvas');
  c.width = 22; c.height = 22;
  var g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  var spr = SPRITES[key];
  if (spr) {
    var mw = spr.map[0].length, mh = spr.map.length;
    var sc = Math.max(1, Math.floor(Math.min(20 / mw, 20 / mh)));
    drawSpriteOn(g, spr, Math.floor((22 - mw * sc) / 2), Math.floor((22 - mh * sc) / 2), sc);
  }
  wrap.appendChild(c);
  return wrap;
}

function multBar() {
  var bar = document.createElement('div');
  bar.className = 'multbar';
  [1, 10, 0].forEach(function (m) {
    var b = document.createElement('button');
    b.textContent = m === 0 ? '최대' : '×' + m;
    b.setAttribute('data-mult', m);
    b.addEventListener('click', function () {
      S.buyMult = m; save(); syncMult();
    });
    bar.appendChild(b);
  });
  return bar;
}
function syncMult() {
  var bs = document.querySelectorAll('.multbar button');
  for (var i = 0; i < bs.length; i++) {
    var m = +bs[i].getAttribute('data-mult');
    bs[i].classList.toggle('active', m === S.buyMult);
  }
}

function buyCount(def, level, wallet) {
  if (S.buyMult === 0) return Math.max(1, maxBuy(def, level, wallet));
  return S.buyMult;
}

/* ── 강화 패널 ── */
function buildUpgrades() {
  var pane = $('pane-up');
  pane.innerHTML = '';
  pane.appendChild(multBar());
  UPS.forEach(function (def) {
    var row = document.createElement('div');
    row.className = 'row';
    row.appendChild(makeThumb(def.id));
    var meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = '<div class="title">' + def.name + ' <span class="lv">Lv.0</span></div>' +
      '<div class="desc"></div>';
    row.appendChild(meta);
    var btn = document.createElement('button');
    btn.className = 'buy';
    btn.innerHTML = '<span>0</span><small>🪙</small>';
    btn.addEventListener('click', function () { buyUpgrade(def); });
    row.appendChild(btn);
    pane.appendChild(row);
    UI.rows['up_' + def.id] = { row: row, lv: meta.querySelector('.lv'), desc: meta.querySelector('.desc'), btn: btn, def: def };
  });
  var note = document.createElement('div');
  note.className = 'tabnote';
  note.textContent = '레벨이 오를수록 가격이 비싸지지만 성장은 계속됩니다.';
  pane.appendChild(note);
}

function buyUpgrade(def) {
  var lv = S.up[def.id] || 0;
  var n = buyCount(def, lv, S.gold);
  var cost = upgradeCost(def, lv, n);
  if (n < 1 || S.gold < cost) { /* 부족 */ sfx('no'); return; }
  S.gold -= cost;
  S.up[def.id] = lv + n;
  sfx('buy');
  updatePanels(); updateHud(); save();
}

/* ── 동료 패널 ── */
function buildUnits() {
  var pane = $('pane-unit');
  pane.innerHTML = '';
  pane.appendChild(multBar());
  UNITS.forEach(function (def) {
    var row = document.createElement('div');
    row.className = 'row';
    row.appendChild(makeThumb(def.id));
    var meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = '<div class="title">' + def.name + ' <span class="lv">Lv.0</span></div>' +
      '<div class="desc"></div>';
    row.appendChild(meta);
    var btn = document.createElement('button');
    btn.className = 'buy';
    btn.innerHTML = '<span>0</span><small>🪙</small>';
    btn.addEventListener('click', function () { buyUnit(def); });
    row.appendChild(btn);
    pane.appendChild(row);
    UI.rows['un_' + def.id] = { row: row, lv: meta.querySelector('.lv'), desc: meta.querySelector('.desc'), btn: btn, def: def };
  });
  var note = document.createElement('div');
  note.className = 'tabnote';
  note.textContent = '동료는 게임을 꺼도 계속 성을 부숩니다.';
  pane.appendChild(note);
}

function buyUnit(def) {
  var lv = S.units[def.id] || 0;
  if (S.stage < def.unlock) { sfx('no'); return; }
  var n = buyCount(def, lv, S.gold);
  var cost = upgradeCost(def, lv, n);
  if (n < 1 || S.gold < cost) { sfx('no'); return; }
  S.gold -= cost;
  S.units[def.id] = lv + n;
  sfx('buy');
  if (lv === 0) toast('👹 ' + def.name + ' 합류!');
  updatePanels(); updateHud(); save();
}

/* ── 유물 패널 ── */
function buildRelics() {
  var pane = $('pane-rel');
  pane.innerHTML = '';
  var head = document.createElement('div');
  head.className = 'relic-head';
  head.innerHTML = '<span>보유 명예의 뼈</span><b>🦴 <span id="rel-bones">0</span></b>';
  pane.appendChild(head);
  RELICS.forEach(function (def) {
    var row = document.createElement('div');
    row.className = 'row';
    var th = document.createElement('div');
    th.className = 'thumb';
    th.style.fontSize = '19px';
    th.textContent = def.ico;
    row.appendChild(th);
    var meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = '<div class="title">' + def.name + ' <span class="lv">0/0</span></div>' +
      '<div class="desc"></div>';
    row.appendChild(meta);
    var btn = document.createElement('button');
    btn.className = 'buy';
    btn.innerHTML = '<span>0</span><small>🦴</small>';
    btn.addEventListener('click', function () { buyRelic(def); });
    row.appendChild(btn);
    pane.appendChild(row);
    UI.rows['rel_' + def.id] = { row: row, lv: meta.querySelector('.lv'), desc: meta.querySelector('.desc'), btn: btn, def: def };
  });
  var note = document.createElement('div');
  note.className = 'tabnote';
  note.textContent = '유물은 환생해도 사라지지 않는 영구 성장입니다.';
  pane.appendChild(note);
}

function buyRelic(def) {
  var lv = S.rel[def.id] || 0;
  if (lv >= def.max) { sfx('no'); return; }
  var c = relicCost(def);
  if (S.bones < c) { sfx('no'); toast('명예의 뼈가 부족해요'); return; }
  S.bones -= c;
  S.rel[def.id] = lv + 1;
  sfx('buy');
  updatePanels(); updateHud(); save();
}

function buildPanels() {
  buildUpgrades();
  buildUnits();
  buildRelics();
  syncMult();
  updatePanels();
}

var panelClock = 0;
function updatePanels() {
  UPS.forEach(function (def) {
    var r = UI.rows['up_' + def.id]; if (!r) return;
    var lv = S.up[def.id] || 0;
    var locked = S.stage < def.unlock;
    r.row.classList.toggle('locked', locked);
    r.lv.textContent = 'Lv.' + lv;
    var txt = '';
    if (def.id === 'axe') txt = '탭 피해 <b>' + fmt(Math.pow(1.10, lv) * relicPower()) + '</b> → <b>' + fmt(Math.pow(1.10, lv + 1) * relicPower()) + '</b>';
    if (def.id === 'pouch') txt = '골드 획득 <b>+' + (6 * lv) + '%</b> → <b>+' + (6 * (lv + 1)) + '%</b>';
    if (def.id === 'glove') txt = '치명타 <b>' + (3 + 1.2 * lv).toFixed(1) + '%</b> → <b>' + (3 + 1.2 * (lv + 1)).toFixed(1) + '%</b>';
    if (def.id === 'heart') txt = '치명타 배율 <b>×' + (2 + 0.25 * lv).toFixed(2) + '</b> → <b>×' + (2 + 0.25 * (lv + 1)).toFixed(2) + '</b>';
    if (locked) txt = '성 ' + def.unlock + ' 도달 시 해금';
    r.desc.innerHTML = txt;
    var n = buyCount(def, lv, S.gold);
    var cost = upgradeCost(def, lv, n);
    var afford = !locked && S.gold >= cost;
    r.btn.classList.toggle('no', !afford);
    r.btn.querySelector('span').textContent = locked ? '🔒' : fmt(cost);
    r.btn.querySelector('small').textContent = locked ? '' : (n > 1 ? '🪙 ×' + n : '🪙');
  });

  UNITS.forEach(function (def) {
    var r = UI.rows['un_' + def.id]; if (!r) return;
    var lv = S.units[def.id] || 0;
    var locked = S.stage < def.unlock;
    r.row.classList.toggle('locked', locked);
    r.lv.textContent = 'Lv.' + lv;
    var cur = lv ? unitDps(def) : 0;
    var nx = def.dps * Math.pow(1.11, lv) * relicPower() * (S.buff.fire > 0 ? 2.5 : 1);
    r.desc.innerHTML = locked ? ('성 ' + def.unlock + ' 도달 시 해금') :
      ('초당 피해 <b>' + fmtShort(cur) + '</b> → <b>' + fmtShort(nx) + '</b>');
    var n = buyCount(def, lv, S.gold);
    var cost = upgradeCost(def, lv, n);
    var afford = !locked && S.gold >= cost;
    r.btn.classList.toggle('no', !afford);
    r.btn.querySelector('span').textContent = locked ? '🔒' : fmt(cost);
    r.btn.querySelector('small').textContent = locked ? '' : (n > 1 ? '🪙 ×' + n : '🪙');
  });

  RELICS.forEach(function (def) {
    var r = UI.rows['rel_' + def.id]; if (!r) return;
    var lv = S.rel[def.id] || 0;
    r.lv.textContent = lv + '/' + def.max;
    var maxed = lv >= def.max;
    r.desc.innerHTML = maxed ? '최대치 달성' : def.desc(lv);
    var c = relicCost(def);
    r.btn.classList.toggle('no', maxed || S.bones < c);
    r.btn.classList.toggle('max', maxed);
    r.btn.querySelector('span').textContent = maxed ? 'MAX' : c;
    r.btn.querySelector('small').textContent = maxed ? '' : '🦴';
  });
  var rb = $('rel-bones'); if (rb) rb.textContent = fmt(S.bones);
}

/* ────────────────────────── 9. 스프라이트 ────────────────────────── */
var PAL = {
  K: '#1d2b14', G: '#7fae52', g: '#5d8a39', W: '#f6f2e2', E: '#d13a2b',
  L: '#8a5a34', l: '#5f3d1f', R: '#b8492c', Y: '#f5c451', B: '#9a6a38',
  S: '#c9d3dc', s: '#8b959e', N: '#2a2a33', n: '#454552',
  P: '#a06bc9', p: '#6b3f8f', T: '#e8e2cf', O: '#e39434', o: '#b06a1e',
  D: '#3a2a1c', d: '#241a12', F: '#4a6b25', f: '#33501a',
  C: '#ffd98a', c: '#c9a24a', M: '#d8503f', m: '#9c2f22',
  U: '#5f6b8a', u: '#3f4860', V: '#8fa3c9', H: '#ffffff'
};

/*SPRITES-START*/
var SPRITES = {
  chief: {
    map: [
      '......KKKKKKKKKK......',
      '....KKGGGGGGGGGGKK....',
      '...KGGGGGGGGGGGGGGK...',
      '..KGGGGGGGGGGGGGGGGK..',
      '.KKGGGGGGGGGGGGGGGGKK.',
      'KGGKGGGGGGGGGGGGGGKGGK',
      'KGGKGGKKGGGGGGKKGGKGGK',
      'KGGKGEEGGGGGGEEGKGGKGK',
      'KGGKGGGGGGggGGGGGGKGGK',
      '.KKKGGGGGggggGGGGGKKK.',
      '...KGGGGKWWWWKGGGGK...',
      '...KGGGGKWWGGWWKGGGK..',
      '....KGGGGKKKKKKGGGGK..',
      '.....KKGGGGGGGGGGKK...',
      '.......KGGGGGGGGK.....',
      '....KKLLLLLLLLLLKK....',
      '...KLLRRYYYYYYRRLLK...',
      '..KLLRRRRRRRRRRRRLLK..',
      '..KLLRRRRRYYYYRRRRLLK.',
      '..KLLKLLLLLLLLLLKLLK..',
      '...KKK.KLLLLLLK.KKK...',
      '......KGGGKKGGGK......',
      '......KGGGK.KGGGK.....',
      '......KlllK.KlllK.....',
      '......KlllK.KlllK.....',
      '.....KllllK.KllllK....',
      '.....KKKKKK.KKKKKK....'
    ]
  },
  orc: {
    map: [
      '...KKKKKK...',
      '..KGGGGGGK..',
      '.KGGGGGGGGK.',
      '.KGEGGGGEGK.',
      '.KGGGGGGGGK.',
      '..KGKKKKGK..',
      '..KWWKKWWK..',
      '...KKKKKK...',
      '..KLLLLLLK..',
      '.KLYYYYYYLK.',
      '.KLLLLLLLLK.',
      '..KGGKKGGK..',
      '..KllKKllK..',
      '..KKKKKKKK..'
    ]
  },
  cat: {
    map: [
      '..........KKKK..',
      '.........KTBBK..',
      '........KBBK....',
      '.......KBBK.....',
      '......KBBK......',
      '.....KBBK.......',
      '....KBBK........',
      '...KBBBKKKKK....',
      '..KBBBBBBBBK....',
      '.KKKKKKKKKKKK...',
      '.KnK......KnK...',
      'KKKK......KKKK..'
    ]
  },
  sha: {
    map: [
      '....KKKK....',
      '...KPPPPK...',
      '..KPPPPPPK..',
      '..KPGGGGPK..',
      '..KGHCCHGK..',
      '..KGGGGGGK..',
      '...KGWWGK...',
      '..KPPPPPPK..',
      '.KPPPPPPPPK.',
      '.KPPpYYpPPK.',
      '.KPPPPPPPPK.',
      '.KPPPPPPPPK.',
      '..KKKKKKKK..',
      '..KKKKKKKK..'
    ]
  },
  gia: {
    map: [
      '......KKKKKK......',
      '....KKGGGGGGKK....',
      '..KGGGGGGGGGGGGK..',
      '..KGEEGGGGEEGGGK..',
      '..KGGGGggGGGGGGK..',
      '...KGGWWWWWWGGK...',
      '....KKKKKKKKKK....',
      '...KKKLLLLLLKKK...',
      '..KLLLLRRRRLLLLK..',
      '.KLLLLLRRRRLLLLLK.',
      '.KLLLLLLLLLLLLLLK.',
      '.KKLLLLLLLLLLLLKK.',
      '..KKKLLK..KLLKKK..',
      '...KGGK....KGGK...',
      '...KllK....KllK...',
      '...KllK....KllK...',
      '..KlllK....KlllK..',
      '..KKKKK....KKKKK..'
    ]
  },
  king: {
    map: [
      '..K..K..K..',
      '.KYK.KYKY..',
      '.KYYYYYYK..',
      '.KGGGGGGK..',
      '.KGEGGEGK..',
      '.KGGGGGGK..',
      '..KGWWGK...',
      '..KMMMMK...',
      '.KMMYYMMK..',
      '.KMMMMMMK..',
      '..KKKKKK...'
    ]
  },
  axe: {
    map: [
      '..KKKKK.',
      '.KSSSSSK',
      '.KSSSSSK',
      'KSSSSSSK',
      '.KSSSSSK',
      '..KBBBK.',
      '..KBBBK.',
      '..KBBBK.',
      '..KBBBK.',
      '..KBBBK.'
    ]
  },
  pouch: {
    map: [
      '...KKKK...',
      '..KYLLYK..',
      '.KLLLLLLK.',
      'KLLLLLLLLK',
      'KLLYYYYLLK',
      'KLYYLLYYLK',
      'KLLYYYYLLK',
      'KLLLLLLLLK',
      '.KLLLLLLK.',
      '..KKKKKK..'
    ]
  },
  glove: {
    map: [
      '..K.K.K..',
      '.KLKLKLK.',
      '.KLLLLLK.',
      '.KLLLLLK.',
      '.KLLLLLK.',
      '.KYLLLYK.',
      '..KLLLK..',
      '..KLLLK..',
      '..KKKKK..',
      '.........'
    ]
  },
  heart: {
    map: [
      '.KK..KK.',
      'KMMKKMMK',
      'KMMMMMMK',
      'KMMMMMMK',
      '.KMMMMK.',
      '..KMMK..',
      '...KK...',
      '........'
    ]
  },
  coin: {
    map: [
      '.KKK.',
      'KYYYK',
      'KYoYK',
      'KYYYK',
      '.KKK.'
    ]
  }
};
/*SPRITES-END*/

/* 스프라이트 폭 정규화 */
(function normalizeSprites() {
  for (var k in SPRITES) {
    var m = SPRITES[k].map, w = 0;
    for (var i = 0; i < m.length; i++) if (m[i].length > w) w = m[i].length;
    for (var j = 0; j < m.length; j++) {
      while (m[j].length < w) m[j] += '.';
    }
  }
})();

function drawSpriteOn(g, spr, x, y, sc) {
  var m = spr.map;
  for (var r = 0; r < m.length; r++) {
    var row = m[r];
    for (var c = 0; c < row.length; c++) {
      var ch = row.charAt(c);
      if (ch === '.' || ch === ' ') continue;
      var col = PAL[ch];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(x + c * sc, y + r * sc, sc, sc);
    }
  }
}

/* 3x5 픽셀 폰트 (캔버스 피해 숫자용) */
var GLYPH = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  'K': ['101', '101', '110', '101', '101'],
  'M': ['101', '111', '111', '101', '101'],
  'B': ['110', '101', '110', '101', '110'],
  'T': ['111', '010', '010', '010', '010'],
  'A': ['010', '101', '111', '101', '101'],
  '+': ['000', '010', '111', '010', '000'],
  'x': ['000', '101', '010', '101', '000'],
  '.': ['000', '000', '000', '000', '010'],
  '!': ['010', '010', '010', '000', '010'],
  '-': ['000', '000', '111', '000', '000'],
  '%': ['101', '001', '010', '100', '101'],
  ' ': ['000', '000', '000', '000', '000']
};
function textW(str, sc) { return Math.max(0, str.length * 4 * sc - sc); }
function drawGlyphs(str, x, y, color, sc) {
  ctx.fillStyle = color;
  for (var i = 0; i < str.length; i++) {
    var gph = GLYPH[str[i]];
    if (!gph) continue;
    for (var r = 0; r < 5; r++) {
      for (var c = 0; c < 3; c++) {
        if (gph[r].charAt(c) === '1') ctx.fillRect(x + i * 4 * sc + c * sc, y + r * sc, sc, sc);
      }
    }
  }
}
function drawText(str, x, y, color, sc, align) {
  sc = sc || 1;
  var w = textW(str, sc);
  var sx = align === 'left' ? x : Math.round(x - w / 2);
  drawGlyphs(str, sx + sc, y + sc, '#00000099', sc);
  drawGlyphs(str, sx, y, color, sc);
}

/* ────────────────────────── 10. 캔버스 렌더 ────────────────────────── */
var CV = document.getElementById('cv');
var ctx = CV.getContext('2d');
ctx.imageSmoothingEnabled = false;

var parts = [];   /* 파티클 */
var pops = [];    /* 숫자 팝업 */
var arrows = [];  /* 성벽에서 날아오는 화살 */

function burst(x, y, n, colors) {
  for (var i = 0; i < n; i++) {
    var a = rnd(0, Math.PI * 2), sp = rnd(15, 70);
    parts.push({
      x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20,
      life: rnd(0.25, 0.6), max: 0.6,
      col: colors[Math.floor(Math.random() * colors.length)],
      sz: Math.random() < 0.3 ? 2 : 1
    });
  }
  if (parts.length > 220) parts.splice(0, parts.length - 220);
}

function popup(x, y, val, color, sc, crit) {
  pops.push({
    x: x, y: y, vy: crit ? -34 : -26, life: 0.85, max: 0.85,
    txt: (crit ? '' : '') + fmtShort(val),
    col: color, sc: sc || 1, crit: !!crit
  });
  if (pops.length > 40) pops.splice(0, pops.length - 40);
}

var SKYPAL = [
  { a: '#0d1730', b: '#27476e', orb: '#f2e6c0', star: true, hill: '#1a2438', hill2: '#131b2b' },
  { a: '#2b3c60', b: '#8d6d58', orb: '#ffd08a', star: false, hill: '#2b3348', hill2: '#20263a' },
  { a: '#3f7cc4', b: '#a9d6ef', orb: '#fff4c8', star: false, hill: '#3d5b57', hill2: '#2c4442' },
  { a: '#5b3364', b: '#e0894a', orb: '#ffb570', star: false, hill: '#3a2a3f', hill2: '#2a1e2f' }
];

function skyIdx() { return Math.floor((S.stage - 1) / 5) % SKYPAL.length; }

function drawSky(t) {
  var p = SKYPAL[skyIdx()];
  var grad = ctx.createLinearGradient(0, 0, 0, 108);
  grad.addColorStop(0, p.a);
  grad.addColorStop(1, p.b);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 112);

  /* 달/해 */
  var ox = 44, oy = 34;
  ctx.fillStyle = p.orb;
  for (var yy = -7; yy <= 7; yy++) {
    var wdt = Math.floor(Math.sqrt(Math.max(0, 49 - yy * yy)));
    ctx.fillRect(ox - wdt, oy + yy, wdt * 2, 1);
  }
  if (p.star) {
    ctx.fillStyle = '#ffffff';
    for (var i = 0; i < 26; i++) {
      var sx = (i * 37 + 11) % W, sy = (i * 53 + 7) % 78;
      if ((sx - ox) * (sx - ox) + (sy - oy) * (sy - oy) < 140) continue;
      var tw = (Math.sin(t * 2 + i) > 0.3) ? 1 : 0;
      if (tw) ctx.fillRect(sx, sy, 1, 1);
    }
  }
  /* 구름 */
  ctx.fillStyle = p.star ? '#1b2740' : '#ffffff';
  ctx.globalAlpha = p.star ? 0.6 : 0.28;
  for (var c = 0; c < 3; c++) {
    var cx = ((t * (4 + c * 2)) + c * 70) % (W + 60) - 30;
    var cy = 18 + c * 16;
    ctx.fillRect(cx, cy, 26, 4);
    ctx.fillRect(cx + 6, cy - 4, 16, 4);
    ctx.fillRect(cx + 12, cy + 4, 18, 3);
  }
  ctx.globalAlpha = 1;
}

function drawHills(t) {
  var p = SKYPAL[skyIdx()];
  var baseY = 112;
  /* 뒤쪽 산 */
  ctx.fillStyle = p.hill2;
  for (var x = 0; x < W; x++) {
    var h1 = 16 + Math.sin(x * 0.045 + 1.2) * 9 + Math.sin(x * 0.11) * 4;
    ctx.fillRect(x, baseY - h1, 1, h1);
  }
  /* 앞쪽 산 */
  ctx.fillStyle = p.hill;
  for (var x2 = 0; x2 < W; x2++) {
    var h2 = 9 + Math.sin(x2 * 0.07 + 3.1) * 6 + Math.sin(x2 * 0.023) * 4;
    ctx.fillRect(x2, baseY - h2, 1, h2);
  }
}

function drawGround() {
  ctx.fillStyle = '#3a2a1c';
  ctx.fillRect(0, 112, W, H - 112);
  ctx.fillStyle = '#4a6b25';
  ctx.fillRect(0, 112, W, 3);
  ctx.fillStyle = '#33501a';
  for (var i = 0; i < 46; i++) {
    var gx = (i * 41 + 7) % W, gy = 116 + (i * 29) % 30;
    ctx.fillRect(gx, gy, 2, 1);
  }
  ctx.fillStyle = '#2a1d12';
  for (var j = 0; j < 26; j++) {
    var sx = (j * 67 + 13) % W, sy = 118 + (j * 37) % 28;
    ctx.fillRect(sx, sy, 3, 2);
  }
}

function stoneWall(x, y, w, h, c1, c2, mortar) {
  ctx.fillStyle = c1;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = c2;
  for (var yy = y; yy < y + h; yy += 6) {
    var off = (Math.floor((yy - y) / 6) % 2) * 5;
    for (var xx = x + off; xx < x + w; xx += 11) {
      ctx.fillRect(xx, yy + 4, 5, 1);
    }
  }
  ctx.fillStyle = mortar;
  for (var yy2 = y + 5; yy2 < y + h; yy2 += 6) ctx.fillRect(x, yy2, w, 1);
}

function drawDamage(x, y, w, h, dmg) {
  if (dmg <= 0.18) return;
  var n = Math.ceil(dmg * 7);
  ctx.fillStyle = '#4a453d';
  for (var i = 0; i < n; i++) {
    var px = x + 4 + ((i * 43 + 7) % Math.max(4, w - 10));
    var py = y + 6 + ((i * 61 + 11) % Math.max(4, h - 14));
    for (var k = 0; k < 7; k++) {
      ctx.fillRect(px, py, 1, 2);
      py += 2;
      px += (k % 2 === 0) ? 1 : -2;
    }
  }
  if (dmg > 0.55) {
    ctx.fillStyle = '#2a2620';
    for (var b = 0; b < 3; b++) {
      var bx = x + 6 + ((b * 29) % Math.max(4, w - 16));
      var by = y + 8 + ((b * 37) % Math.max(4, h - 20));
      ctx.fillRect(bx, by, 5, 4);
    }
  }
}

function drawCastle(t) {
  var dmg = 1 - clamp(S.wall.hp / S.wall.max, 0, 1);
  var boss = S.wall.isBoss;
  var bx = 124, baseY = 126, w = 74, h = 70;
  var topY = baseY - h;
  var c1 = boss ? '#8c8a9c' : '#a8a49b';
  var c2 = boss ? '#7a788a' : '#948f86';
  var mortar = boss ? '#4a4657' : '#6f6a62';

  /* 그림자 */
  ctx.fillStyle = '#00000033';
  ctx.fillRect(bx + 2, baseY - 2, w - 4, 4);

  /* 좌우 탑 */
  var tw = 15, th = h + 14;
  stoneWall(bx, baseY - th, tw, th, c1, c2, mortar);
  stoneWall(bx + w - tw, baseY - th, tw, th, c1, c2, mortar);
  /* 탑 총안 */
  ctx.fillStyle = '#2a2620';
  ctx.fillRect(bx + 6, baseY - th + 16, 3, 8);
  ctx.fillRect(bx + w - 9, baseY - th + 16, 3, 8);

  /* 본성벽 */
  stoneWall(bx + tw, topY, w - tw * 2, h, c1, c2, mortar);

  /* 성가퀴(톱니) */
  ctx.fillStyle = c1;
  for (var i = 0; i < (w - tw * 2) / 8; i++) {
    ctx.fillRect(bx + tw + i * 8, topY - 5, 5, 5);
  }
  for (var j = 0; j < 2; j++) {
    var tx = j === 0 ? bx : bx + w - tw;
    ctx.fillRect(tx, baseY - th - 5, 6, 5);
    ctx.fillRect(tx + 9, baseY - th - 5, 6, 5);
  }

  /* 깃발 */
  var flags = [[bx + 7, baseY - th - 6], [bx + w - 7, baseY - th - 6]];
  flags.forEach(function (f, idx) {
    ctx.fillStyle = '#6b5a44';
    ctx.fillRect(f[0], f[1] - 16, 1, 16);
    var wave = Math.sin(t * 3 + idx) * 1.5;
    for (var r = 0; r < 7; r++) {
      ctx.fillStyle = boss ? '#8a4fb5' : (idx === 0 ? '#b8492c' : '#3f6fbf');
      var off = Math.round(wave * (r / 6));
      ctx.fillRect(f[0] + 1 + off, f[1] - 16 + r, 7 - Math.abs(r - 3), 1);
    }
  });

  /* 데미지 균열 */
  drawDamage(bx + tw, topY, w - tw * 2, h, dmg);

  /* 성문 */
  var gw = 30, gh = 32, gx = bx + Math.round((w - gw) / 2), gy = baseY - gh;
  ctx.fillStyle = '#3a2a1a';
  ctx.fillRect(gx - 2, gy - 2, gw + 4, gh + 2);
  ctx.fillStyle = '#5a3a1e';
  ctx.fillRect(gx, gy, gw, gh);
  /* 아치 */
  ctx.fillStyle = '#3a2a1a';
  for (var a = 0; a < 9; a++) {
    var aw = 9 - a;
    ctx.fillRect(gx + Math.floor(gw / 2) - aw, gy - a, aw * 2, 1);
  }
  /* 나무결 */
  ctx.fillStyle = '#4a2f18';
  for (var k = 0; k < 4; k++) ctx.fillRect(gx + 5 + k * 7, gy + 4, 1, gh - 4);
  /* 철제 띠 */
  ctx.fillStyle = '#3a3a42';
  ctx.fillRect(gx, gy + 8, gw, 3);
  ctx.fillRect(gx, gy + 20, gw, 3);
  ctx.fillStyle = '#5a5a66';
  for (var rv = 0; rv < 4; rv++) {
    ctx.fillRect(gx + 3 + rv * 8, gy + 9, 1, 1);
    ctx.fillRect(gx + 3 + rv * 8, gy + 21, 1, 1);
  }
  /* 문 손상 */
  if (dmg > 0.4) {
    ctx.fillStyle = '#241a10';
    ctx.fillRect(gx + 12, gy + 4, 6, 12);
    ctx.fillRect(gx + 20, gy + 16, 8, 8);
  }
  if (dmg > 0.75) {
    ctx.fillStyle = '#1a120a';
    ctx.fillRect(gx + 2, gy + 14, 10, 14);
  }

  /* 보스 장식 */
  if (boss) {
    ctx.fillStyle = '#6b3f8f';
    for (var b = 0; b < (w - tw * 2) / 8; b++) {
      var bxx = bx + tw + b * 8 + 2;
      ctx.fillRect(bxx, topY + 6, 5, 12);
      ctx.fillStyle = '#8a5fb5';
      ctx.fillRect(bxx + 1, topY + 14, 3, 2);
      ctx.fillStyle = '#6b3f8f';
    }
    /* 성 위의 왕 */
    drawSpriteOn(ctx, SPRITES.king, bx + Math.floor(w / 2) - 5, topY - 16, 1);
    /* 항아리 투척 구멍 */
    ctx.fillStyle = '#2a2620';
    ctx.fillRect(bx + 30, topY + 22, 4, 6);
    ctx.fillRect(bx + 42, topY + 22, 4, 6);
  }

  /* 성벽 위 궁수 */
  for (var q = 0; q < 3; q++) {
    var ax = bx + tw + 8 + q * 16;
    var ay = topY - 9;
    ctx.fillStyle = '#d8d2c4';
    ctx.fillRect(ax, ay, 3, 4);
    ctx.fillStyle = '#8a6a4a';
    ctx.fillRect(ax, ay + 4, 3, 5);
    if (Math.sin(t * 2 + q) > 0.7) {
      ctx.fillStyle = '#c9a24a';
      ctx.fillRect(ax + 3, ay + 5, 6, 1);
    }
  }

  /* 왕관 표시(보스 아닐 때 깃발만) */
  return { gx: gx, gy: gy, gw: gw, gh: gh, topY: topY };
}

function drawChief(t) {
  var feetY = 126;
  var x = 70, y = feetY - SPRITES.chief.map.length;
  var atk = anim.attack > 0 ? 1 - anim.attack / 0.18 : 0; /* 0→1 */
  var lunge = atk > 0 ? Math.sin(atk * Math.PI) * 3 : 0;
  var bob = Math.sin(t * 2.2) > 0 ? 0 : -1;
  var px = x + 19 + lunge, py = y + 21 + bob;

  /* 그림자 */
  ctx.fillStyle = '#00000044';
  ctx.fillRect(x + 2, feetY - 1, 20, 3);

  /* 도끼(몸 뒤) */
  var ang = anim.attack > 0 ? (-1.0 + atk * 2.7) : (0.55 + Math.sin(t * 2) * 0.05);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.fillStyle = PAL.B;
  ctx.fillRect(-1, -21, 3, 24);
  ctx.fillStyle = PAL.K;
  ctx.fillRect(-9, -28, 19, 10);
  ctx.fillStyle = PAL.S;
  ctx.fillRect(-8, -27, 17, 8);
  ctx.fillStyle = PAL.H;
  ctx.fillRect(-7, -27, 10, 1);
  ctx.fillStyle = PAL.s;
  ctx.fillRect(-7, -20, 16, 1);
  ctx.restore();

  /* 몸통 */
  drawSpriteOn(ctx, SPRITES.chief, Math.round(x + lunge), y + bob, 1);
  /* 양손 주먹 */
  ctx.fillStyle = PAL.g;
  ctx.fillRect(x - 2 + lunge, y + 20 + bob, 4, 5);
  ctx.fillRect(x + 17 + lunge, y + 19 + bob, 5, 5);
  ctx.fillStyle = PAL.G;
  ctx.fillRect(x - 2 + lunge, y + 20 + bob, 4, 2);
  ctx.fillRect(x + 17 + lunge, y + 19 + bob, 5, 2);

  /* 공격 궤적 */
  if (anim.attack > 0) {
    ctx.fillStyle = '#ffffffcc';
    for (var i = 0; i < 5; i++) {
      var aa = -0.2 + i * 0.32;
      ctx.fillRect(Math.round(px + 6 + Math.cos(aa) * 17), Math.round(py - 4 + Math.sin(aa) * 17), 2, 2);
    }
  }
}

function drawUnits(t) {
  var feetY = 125;
  var list = [
    { id: 'orc', x: 4, count: S.units.orc },
    { id: 'cat', x: 17, count: S.units.cat },
    { id: 'sha', x: 33, count: S.units.sha },
    { id: 'gia', x: 47, count: S.units.gia }
  ];
  list.forEach(function (u, idx) {
    if (!u.count) return;
    var spr = SPRITES[u.id];
    var sy = feetY - spr.map.length;
    var bob = Math.sin(t * 3 + idx * 1.4) > 0 ? 0 : -1;
    ctx.fillStyle = '#00000038';
    ctx.fillRect(u.x, feetY - 1, spr.map[0].length, 2);
    drawSpriteOn(ctx, spr, u.x, sy + bob, 1);
    /* 무기/이펙트 */
    if (u.id === 'orc') {
      ctx.fillStyle = PAL.S;
      ctx.fillRect(u.x + 11, sy + 6 + bob, 2, 6);
    }
    if (u.id === 'sha' && Math.sin(t * 4) > 0) {
      ctx.fillStyle = '#b78cff';
      ctx.fillRect(u.x + 9, sy - 2, 2, 2);
      ctx.fillRect(u.x + 6, sy - 4, 1, 1);
    }

  });
}

function drawRam(t) {
  if (!S.units.cat && !S.units.gia) return;
  var bx = 104, by = 124;
  /* 바퀴 */
  ctx.fillStyle = PAL.d;
  ctx.fillRect(bx + 2, by - 5, 6, 6);
  ctx.fillRect(bx + 16, by - 5, 6, 6);
  ctx.fillStyle = PAL.n;
  ctx.fillRect(bx + 4, by - 3, 2, 2);
  ctx.fillRect(bx + 18, by - 3, 2, 2);
  /* 몸통 */
  ctx.fillStyle = '#6b4a2a';
  ctx.fillRect(bx + 1, by - 13, 22, 8);
  ctx.fillStyle = '#835c34';
  ctx.fillRect(bx + 1, by - 13, 22, 2);
  /* 숫양 머리 */
  var swing = anim.ramSwing > 0 ? Math.sin((1 - anim.ramSwing / 0.5) * Math.PI) * 4 : 0;
  ctx.fillStyle = '#4a4a52';
  ctx.fillRect(bx + 22 + swing, by - 15, 10, 9);
  ctx.fillStyle = '#6a6a76';
  ctx.fillRect(bx + 22 + swing, by - 15, 10, 2);
  ctx.fillStyle = '#2a2a30';
  ctx.fillRect(bx + 30 + swing, by - 12, 2, 3);
  /* 덮개 */
  ctx.fillStyle = '#b8492c';
  ctx.fillRect(bx + 3, by - 19, 14, 6);
  ctx.fillStyle = '#8a3520';
  ctx.fillRect(bx + 3, by - 15, 14, 2);
}

function drawParticles(dt) {
  for (var i = parts.length - 1; i >= 0; i--) {
    var p = parts[i];
    p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.vy += 120 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.col;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.sz, p.sz);
  }
  ctx.globalAlpha = 1;
}

function drawPops(dt) {
  for (var i = pops.length - 1; i >= 0; i--) {
    var p = pops[i];
    p.life -= dt;
    if (p.life <= 0) { pops.splice(i, 1); continue; }
    p.y += p.vy * dt;
    p.vy *= 0.94;
    var a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a > 0.6 ? 1 : a / 0.6;
    drawText(p.txt, p.x, p.y, p.col, p.sc, 'center');
    if (p.crit) drawText('!', p.x + textW(p.txt, p.sc) / 2 + 4, p.y - 6, '#ffe27a', p.sc, 'center');
    ctx.globalAlpha = 1;
  }
}

function drawArrows(dt, t) {
  /* 성벽에서 오크 쪽으로 날아오는 화살 (연출) */
  if (Math.random() < dt * 0.9) {
    arrows.push({ x: 152, y: 62, vx: -46, vy: 26, life: 2.2, kind: 'arrow' });
  }
  /* 투석기 돌팔매 (연출) */
  if (S.units.cat > 0 && Math.random() < dt * 0.7) {
    arrows.push({ x: 26, y: 108, vx: 42, vy: -34, life: 3, kind: 'stone', g: 60 });
  }
  for (var i = arrows.length - 1; i >= 0; i--) {
    var a = arrows[i];
    a.x += a.vx * dt; a.y += a.vy * dt;
    if (a.kind === 'stone') a.vy += (a.g || 60) * dt;
    a.life -= dt;
    if (a.life <= 0 || a.y > 130) {
      if (a.kind === 'stone' && a.y > 90) burst(a.x, a.y - 6, 4, ['#8a7f6a', '#c9c3b8']);
      arrows.splice(i, 1); continue;
    }
    if (a.kind === 'arrow') {
      ctx.fillStyle = '#d8d2c4';
      ctx.fillRect(Math.round(a.x), Math.round(a.y), 3, 1);
      ctx.fillStyle = '#8a6a4a';
      ctx.fillRect(Math.round(a.x) + 3, Math.round(a.y) - 1, 1, 2);
    } else {
      ctx.fillStyle = '#9a948a';
      ctx.fillRect(Math.round(a.x), Math.round(a.y), 3, 3);
      ctx.fillStyle = '#c9c3b8';
      ctx.fillRect(Math.round(a.x), Math.round(a.y), 2, 1);
    }
  }
}

var VIGNETTE = null;
function drawVignette() {
  if (!VIGNETTE) {
    VIGNETTE = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 120);
    VIGNETTE.addColorStop(0, '#00000000');
    VIGNETTE.addColorStop(1, '#00000055');
  }
  ctx.fillStyle = VIGNETTE;
  ctx.fillRect(0, 0, W, H);
}

function render(dt, t) {
  ctx.save();
  var sh = anim.shake;
  if (sh > 0.01) {
    ctx.translate(Math.round(rnd(-2, 2) * sh), Math.round(rnd(-1, 1) * sh));
  }
  ctx.clearRect(-4, -4, W + 8, H + 8);
  drawSky(t);
  drawHills(t);
  drawGround();
  drawCastle(t);
  drawRam(t);
  drawUnits(t);
  drawChief(t);
  drawArrows(dt, t);

  /* 성문 피격 플래시 */
  if (anim.flash > 0) {
    ctx.globalAlpha = anim.flash * 0.5;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(144, 92, 32, 34);
    ctx.globalAlpha = 1;
  }
  drawParticles(dt);
  drawPops(dt);
  drawVignette();
  ctx.restore();
}

/* ────────────────────────── 11. 사운드 ────────────────────────── */
var AUDIO = { ctx: null, on: true };
function initAudio() {
  if (AUDIO.ctx) return;
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { AUDIO.ctx = new AC(); } catch (e) { AUDIO.ctx = null; }
}
function tone(freq, dur, type, vol, slideTo) {
  if (!AUDIO.ctx || !AUDIO.on) return;
  var c = AUDIO.ctx;
  if (c.state === 'suspended') c.resume();
  var o = c.createOscillator(), g = c.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(freq, c.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), c.currentTime + dur);
  g.gain.setValueAtTime(vol || 0.05, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  o.connect(g); g.connect(c.destination);
  o.start(); o.stop(c.currentTime + dur + 0.02);
}
function sfx(kind) {
  if (!AUDIO.on) return;
  if (!AUDIO.ctx) initAudio();
  if (!AUDIO.ctx) return;
  switch (kind) {
    case 'hit': tone(150, 0.07, 'square', 0.04, 70); break;
    case 'crit': tone(280, 0.09, 'square', 0.055, 120); setTimeout(function () { tone(520, 0.07, 'square', 0.04, 260); }, 40); break;
    case 'clear': tone(440, 0.07, 'triangle', 0.05); setTimeout(function () { tone(660, 0.09, 'triangle', 0.05); }, 70); break;
    case 'boss': tone(330, 0.1, 'sawtooth', 0.06); setTimeout(function () { tone(494, 0.12, 'square', 0.05); }, 90); setTimeout(function () { tone(660, 0.16, 'square', 0.05); }, 190); break;
    case 'fail': tone(200, 0.16, 'sawtooth', 0.05, 90); break;
    case 'buy': tone(720, 0.06, 'triangle', 0.045, 900); break;
    case 'skill': tone(520, 0.1, 'square', 0.05, 880); break;
    case 'no': tone(120, 0.08, 'sawtooth', 0.03, 90); break;
  }
}

/* ────────────────────────── 12. 입력 ────────────────────────── */
var hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  var h = $('tapHint'); if (h) h.classList.add('hidden');
}

function cvPos(e) {
  var r = CV.getBoundingClientRect();
  var cx = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
  var cy = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
  return { x: (cx - r.left) / r.width * W, y: (cy - r.top) / r.height * H };
}

CV.addEventListener('pointerdown', function (e) {
  e.preventDefault();
  initAudio();
  var p = cvPos(e);
  CV.setPointerCapture && CV.setPointerCapture(e.pointerId);
  doClick(p.x, p.y);
}, { passive: false });
CV.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
CV.addEventListener('contextmenu', function (e) { e.preventDefault(); });
document.addEventListener('keydown', function (e) {
  if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); initAudio(); doClick(160, 96); }
});

/* 스킬 */
Array.prototype.forEach.call(document.querySelectorAll('#skills .skill'), function (b) {
  b.addEventListener('click', function () {
    initAudio();
    castSkill(b.getAttribute('data-skill'));
  });
});

/* 탭 */
Array.prototype.forEach.call(document.querySelectorAll('#tabs .tab'), function (b) {
  b.addEventListener('click', function () {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs .tab'), function (x) { x.classList.remove('active'); });
    Array.prototype.forEach.call(document.querySelectorAll('.tabpane'), function (x) { x.classList.remove('active'); });
    b.classList.add('active');
    $('pane-' + b.getAttribute('data-tab')).classList.add('active');
    updatePanels();
  });
});

$('btn-rebirth').addEventListener('click', function () { initAudio(); openRebirth(); });
$('btn-sound').addEventListener('click', function () {
  AUDIO.on = !AUDIO.on;
  S.muted = !AUDIO.on;
  $('btn-sound').textContent = AUDIO.on ? '🔊' : '🔇';
  if (AUDIO.on) { initAudio(); sfx('buy'); }
  save();
});
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { save(); }
  else {
    var gap = (Date.now() - (S.lastSeen || Date.now())) / 1000;
    if (gap > 45) {
      var off = runOffline();
      if (off) showOffline(off);
    }
  }
});
window.addEventListener('pagehide', save);
window.addEventListener('beforeunload', save);

/* ────────────────────────── 13. 오프라인 모달 ────────────────────────── */
function hoursText(sec) {
  var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h > 0) return h + '시간 ' + m + '분';
  if (m > 0) return m + '분';
  return Math.floor(sec) + '초';
}
function showOffline(o) {
  if (o.gold < 1 && o.clears === 0) return;
  var rows = '<table>' +
    '<tr><td>자리를 비운 시간</td><td>' + hoursText(o.sec) + (o.capped ? ' (최대)' : '') + '</td></tr>' +
    '<tr><td>부순 성벽</td><td>' + o.clears + '개</td></tr>' +
    '<tr><td>진행</td><td>성 ' + o.stageFrom + ' → ' + o.stageTo + '</td></tr>' +
    '</table>';
  showModal('🌙 오크들이 일했어요!',
    '<p>자는 동안 오크들이 성을 부수고 전리품을 모았습니다.</p>' +
    '<span class="big">+' + fmt(o.gold) + ' 🪙</span>' +
    '<span class="sub">자동 정산 완료(이미 보유 골드에 포함)</span>' + rows,
    [{ label: '받았다!', fn: function () { closeModal(); updateHud(); updatePanels(); } }]);
}

/* ────────────────────────── 14. 메인 루프 ────────────────────────── */
var lastT = now();
var hudClock = 0;

function update(dt) {
  /* 스킬 지속/쿨 */
  for (var k in S.buff) {
    if (S.buff[k] > 0) {
      S.buff[k] = Math.max(0, S.buff[k] - dt);
      if (S.buff[k] === 0) renderSkillBar();
    }
  }
  for (var k2 in S.sk) {
    if (S.sk[k2] > 0) {
      S.sk[k2] = Math.max(0, S.sk[k2] - dt);
      if (S.sk[k2] === 0) renderSkillBar();
    }
  }

  /* 보스 타이머 */
  if (S.boss.active) {
    S.boss.t -= dt;
    if (S.boss.t <= 0) bossFail();
  }

  /* 자동 공격 */
  var d = totalDps();
  if (d > 0) damageWall(d * dt);

  /* 애니메이션 */
  if (anim.attack > 0) anim.attack = Math.max(0, anim.attack - dt);
  if (anim.shake > 0) anim.shake = Math.max(0, anim.shake - dt * 3.2);
  if (anim.flash > 0) anim.flash = Math.max(0, anim.flash - dt * 6);
  if (anim.crumble > 0) anim.crumble = Math.max(0, anim.crumble - dt * 1.4);
  if (S.units.cat || S.units.gia) {
    anim.ramSwing += dt * 0.6;
    if (anim.ramSwing > 0.5) anim.ramSwing = 0;
  }
}

function loop() {
  var t = now();
  var dt = t - lastT;
  lastT = t;
  if (dt > 0.4) dt = 0.4;
  if (dt < 0) dt = 0;

  update(dt);
  render(dt, t);

  hudClock += dt;
  if (hudClock > 0.1) {
    hudClock = 0;
    updateHud();
    renderSkillBar();
  }
  panelClock += dt;
  if (panelClock > 0.25) {
    panelClock = 0;
    updatePanels();
  }
  requestAnimationFrame(loop);
}

/* ────────────────────────── 15. 시작 ────────────────────────── */
function boot() {
  var hadSave = loadSave();
  AUDIO.on = !S.muted;
  $('btn-sound').textContent = AUDIO.on ? '🔊' : '🔇';

  if (!hadSave) {
    setupStage();
    S.lastSeen = Date.now();
  } else {
    /* 저장된 상태 검증 */
    if (!S.wall.max || S.wall.hp <= 0 || !isFinite(S.wall.hp)) setupStage();
    if (S.stage < 1) S.stage = 1;
  }

  buildPanels();
  updateHud();
  renderSkillBar();
  if (S.seenHint) hideHint();

  /* 오프라인 정산 */
  var off = runOffline();
  if (off) showOffline(off);

  requestAnimationFrame(loop);
  setInterval(save, 5000);

  /* 테스트/디버그 훅 */
  window.__orc = {
    state: function () { return S; },
    grant: function (g) { S.gold += g; updateHud(); updatePanels(); },
    tick: function (sec) { var n = Math.ceil(sec * 10); for (var i = 0; i < n; i++) update(0.1); updateHud(); updatePanels(); },
    save: save,
    load: function () { return loadSave(); },
    dmg: function (v) { damageWall(v); updateHud(); updatePanels(); },
    click: function () { doClick(160, 100); },
    rebirth: doRebirth,
    reload: function () { location.reload(); }
  };
  window.__orcErr = [];
  window.addEventListener('error', function (e) { window.__orcErr.push(String(e.message || e)); });
  window.addEventListener('unhandledrejection', function (e) { window.__orcErr.push('reject:' + String(e.reason)); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
