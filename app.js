'use strict';
/* ============================================================
   ARISE · RealLife Leveling (PWA, Daten lokal)
   ============================================================ */
const KEY = 'arise.v1';
// Übernahme aus dem früheren Speichernamen (vor der Umbenennung in ARISE)
(() => { try {
  for (const suf of ['', '.beforeImport']) {
    const old = localStorage.getItem('ascend.v1' + suf);
    if (old !== null && localStorage.getItem(KEY + suf) === null) localStorage.setItem(KEY + suf, old);
    if (old !== null) localStorage.removeItem('ascend.v1' + suf);
  }
} catch (e) { /* Speicher nicht verfügbar */ } })();
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const dk = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dk(new Date());
const parseDk = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const fmt = (n, d = 0) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('de-DE');
const norm = s => String(s || '').toLowerCase().trim();
const deDate = k => parseDk(k).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

/* ---------------- State ---------------- */
function defaultState() {
  return {
    v: 1, xpCurve: 2,
    player: { name: '', level: 1, xp: 0, totalXp: 0, points: 0, title: '', stats: { str: 10, agi: 10, end: 10, vit: 10, int: 10, wis: 10 } },
    settings: { kcal: 2500, protein: 150, carbs: 280, fat: 80, weight: 80, penaltyXp: 50, waterGoal: 2.5, macroMode: 'g', pct: { p: 30, c: 45, f: 25 }, quests: JSON.parse(JSON.stringify(DEFAULT_QUESTS)) },
    lastBackup: null,
    days: {}, workouts: [], prs: {}, foods: [], meals: [], recent: [],
    penalty: null, draft: null,
    stats: { streak: 0, bestStreak: 0, bosses: 0, penaltiesCleared: 0, proteinDays: 0, questDays: 0 },
    achievements: {}, log: [], lastCheck: today()
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v) { const d = defaultState(); return migrate({ ...d, ...s, stats: { ...d.stats, ...s.stats }, settings: { ...d.settings, ...s.settings } }); }
  } catch (e) { /* leer */ }
  return defaultState();
}
// Ältere Datenstände anheben: manuelle Wasser-Quest → Wasser-Tracker
// Quest-Regeln: mindestens 4, Wasser ist Pflicht, mindestens 1 sportliche Aktivität
function questRules(list) {
  const core = list.filter(q => !q.extra);
  const water = core.some(q => q.key === 'water'), sport = core.some(q => q.cat === 'sport');
  return { ok: core.length >= 4 && water && sport, n: core.length, extra: list.length - core.length, water, sport };
}
function questFromCatalog(c, id) { return { id: id || c.key, key: c.key, cat: c.cat, name: c.name, target: c.target || 0, unit: c.unit, step: c.step || 1, ...(c.auto ? { auto: c.auto } : {}) }; }
function migrateQuests(s) {
  const qs = s.settings.quests || [];
  for (const q of qs) {
    if (q.key) continue;
    const c = QUEST_CATALOG.find(x => (q.auto && x.auto === q.auto) || norm(x.name) === norm(q.name));
    if (c) { q.key = c.key; q.cat = c.cat; } else { q.key = 'custom'; q.cat = 'custom'; }
  }
  const cat = k => QUEST_CATALOG.find(c => c.key === k);
  if (!qs.some(q => q.key === 'water')) qs.push(questFromCatalog(cat('water'), 'q5'));
  if (!qs.some(q => q.cat === 'sport')) qs.push(questFromCatalog(cat('pushups'), 'q1'));
  for (const k of ['squats', 'situps', 'steps']) if (qs.length < 4 && !qs.some(q => q.key === k)) qs.push(questFromCatalog(cat(k)));
  s.settings.quests = qs;
}
function migrate(s) {
  migrateQuests(s);
  // Keine Attributpunkte mehr beim Level-Up: offene Punkte verfallen, Attribute wachsen nur durch Training
  if (s.player) s.player.points = 0;
  // Neues Attribut Weisheit
  if (s.player && s.player.stats && s.player.stats.wis == null) s.player.stats.wis = 10;
  // Klimmzüge in 1er-Schritten (−1 / +1 / +5)
  for (const q of (s.settings && s.settings.quests) || []) if (q.key === 'pullups' && q.step === 5) q.step = 1;
  // Alte Playlist (vorher von Hand eingetragen) → neue Standard-Playlist verwenden
  if (s.settings && /1FNKHGOEZLsmC90rJc1p2v/.test(s.settings.musicUrl || '')) s.settings.musicUrl = '';
  if (s.xpCurve !== 2 && s.player) {
    const r = levelFromTotal(s.player.totalXp || 0);
    s.player.level = r.level; s.player.xp = r.xp; s.xpCurve = 2;
  }
  for (const q of s.settings.quests) {
    if (!q.auto && norm(q.name) === 'wasser' && /^l/i.test(q.unit || '')) {
      q.auto = 'water'; if (q.target) s.settings.waterGoal = q.target;
      for (const d of Object.values(s.days)) if (d.water == null && d.q[q.id]) d.water = Math.round(d.q[q.id] * 1000);
    }
  }
  return s;
}
let S = load();
function save(opts = {}) {
  if (!opts.fromCloud && S.cloud && S.cloud.userId) S.cloud.dirty = true;
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Speichern fehlgeschlagen', 'red'); }
  if (!opts.fromCloud && typeof Cloud !== 'undefined') Cloud.schedule();
}
function day(k = today()) { return S.days[k] || (S.days[k] = { q: {}, food: [], flags: {} }); }
function log(msg, cls = '') { S.log.unshift({ t: Date.now(), msg, cls }); if (S.log.length > 400) S.log.length = 400; }

/* ---------------- XP, Level, Rang ---------------- */
// XP-System mit Tageslimit (DAILY_XP_CAP) und linear steigenden Level-Kosten.
// Linear steigende Kosten pro Level (300 XP für Level 1, +458 XP je Level).
const DAILY_XP_CAP = 600;
const MIN_QUESTS_XP = 4, EXTRA_QUEST_XP = 10;   // ab der 5. erledigten Quest gibt es Extra-XP
const xpNeed = l => Math.round(300 + 457.93 * (l - 1));
const RANK_LEVELS = { D: 16, C: 28, B: 32, A: 50, S: 70 };
const rankOf = l => l >= 70 ? 'S' : l >= 50 ? 'A' : l >= 32 ? 'B' : l >= 28 ? 'C' : l >= 16 ? 'D' : 'E';
// Level und XP aus der Gesamt-XP neu bestimmen (für die Umstellung der Kurve)
function levelFromTotal(total) { let l = 1, rest = Math.max(0, Math.round(total)); while (l < 100 && rest >= xpNeed(l)) { rest -= xpNeed(l); l++; } return { level: l, xp: rest }; }
const xpToday = () => (S.xpGain && S.xpGain[today()]) || 0;

function gainXP(n, reason, opts = {}) {
  const halved = S.penalty && !opts.noPenalty;
  if (halved) n = Math.round(n / 2);
  if (n <= 0) return 0;
  // Tageslimit
  S.xpGain = S.xpGain || {};
  const room = opts.noCap ? Infinity : DAILY_XP_CAP - xpToday();
  if (room <= 0) { log(`Tageslimit erreicht – keine XP für: ${reason}`, ''); toast(`Tageslimit erreicht – morgen geht's weiter`); return 0; }
  const capped = n > room; if (capped) n = room;
  if (!opts.noCap) S.xpGain[today()] = xpToday() + n;
  if (capped) setTimeout(() => toast(`Tageslimit für heute erreicht`, 'gold'), 400);
  const P = S.player;
  P.xp += n; P.totalXp += n;
  S.xpDays = S.xpDays || {}; S.xpDays[today()] = (S.xpDays[today()] || 0) + n;
  let ups = 0;
  while (P.xp >= xpNeed(P.level)) { P.xp -= xpNeed(P.level); P.level++; ups++; }
  log(`+${n} XP · ${reason}${halved ? ' (Strafzone −50 %)' : ''}`, 'gold');
  if (!opts.quiet) toast(`+${n} XP · ${reason}`, 'gold');
  if (ups) {
    log(`LEVEL UP! Level ${P.level} erreicht`, 'green');
    showLevelUp(P.level);
  }
  checkAchievements();
  return n;
}
function loseXP(n, reason) {
  const P = S.player; const lost = Math.min(P.xp, n);
  P.xp -= lost; P.totalXp = Math.max(0, P.totalXp - lost);
  S.xpDays = S.xpDays || {}; S.xpDays[today()] = (S.xpDays[today()] || 0) - lost;
  log(`−${lost} XP · ${reason}`, 'red');
  return lost;
}
function addStats(type, mult) {
  const g = STAT_GAIN[type]; if (!g) return;
  for (const k in g) S.player.stats[k] = Math.round((S.player.stats[k] + g[k] * mult) * 100) / 100;
}
// Quest-Attribut wachsen lassen (siehe questStat in data.js)
function questStatGain(q, amount) {
  const k = questStat(q), st = S.player.stats;
  st[k] = Math.round(((st[k] || 10) + amount) * 100) / 100;
}
function checkAchievements() {
  for (const a of ACHIEVEMENTS) {
    if (!S.achievements[a.id] && a.test(S)) {
      S.achievements[a.id] = Date.now();
      const rn = typeof Titles !== 'undefined' ? Titles.RAR(a.rar || 'common').n : '';
      log(`Titel freigeschaltet: „${a.title}“${rn ? ' · ' + rn : ''}`, 'gold');
      toast(`Neuer Titel${rn ? ' · ' + rn : ''}: ${a.title}`, 'gold');
      if (!S.player.title) S.player.title = a.title;
    }
  }
}

/* ---------------- Quests ---------------- */
function questList() {
  return S.settings.quests.map(q => q.auto === 'protein' ? { ...q, target: S.settings.protein } : q.auto === 'water' ? { ...q, target: S.settings.waterGoal } : q);
}
// Die ersten 4 gewählten Quests sind die tägliche Pflicht-Quest (Wasser + mind. 1 Sport immer dabei),
// alle weiteren sind freiwillige Zusatz-Quests mit Extra-XP.
// XP je Quest nach Schwierigkeit: 15 XP beim Standardziel, linear mit dem eigenen Ziel (5–40 XP)
/* ---- Quest-XP nach Aufwand ----
   Haupt-Quests (die 4 Pflicht-Quests): 40 XP beim Standardziel, je nach Schwierigkeit 25–60 XP.
   Zusatz- und eigene Quests: nach Aufwand (Menge, Dauer, Strecke) 5–20 XP.
   Persönliche Quests (Lesen, Duolingo, Meditation, Schlaf …): höchstens 12 XP.
   Eine Zusatz- oder eigene Quest bringt nie mehr als die schwächste Haupt-Quest. */
const clampXP = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const PERSONAL_RE = /duolingo|sprache|vokabel|lern|lesen|buch|meditat|journal|tagebuch|schlaf|beten|bibel|instrument|gitarre|klavier|üben/i;
function questPersonal(q) {
  const c = QUEST_CATALOG.find(x => x.key === q.key);
  if (c && c.key !== 'custom') return c.cat === 'mind' || c.cat === 'finance' || c.key === 'nosugar';
  return PERSONAL_RE.test(q.name || '');
}
// Aufwand einer Quest in "Zusatz-XP" (5–20), unabhängig davon, ob sie Haupt- oder Zusatz-Quest ist
function questEffort(q) {
  const c = QUEST_CATALOG.find(x => x.key === q.key);
  if (q.auto === 'dungeon') return 20;
  if (q.auto) return 15;
  if (c && c.key !== 'custom' && c.target) return 20 * q.target / c.target;
  const t = +q.target || 0, u = String(q.unit || '').toLowerCase();
  if (/wdh|rep|×|x$/.test(u) && /wdh|rep/.test(u)) return t * 0.4;          // 50 Wdh. = 20
  if (/min/.test(u)) return t * 0.8;                                        // 15 Min. = 12, 25 Min. = 20
  if (/std|stunde|h$/.test(u)) return t * 4;                                // 1 Std. = 4 … 5 Std. = 20
  if (/km/.test(u)) return t * 5;                                           // 4 km = 20
  if (/schritt/.test(u)) return t / 500;                                    // 10.000 = 20
  return 8;                                                                 // abhaken (×)
}
function questXP(q, isExtra, weakestMain) {
  const c = QUEST_CATALOG.find(x => x.key === q.key);
  const personal = questPersonal(q), custom = !c || c.key === 'custom';
  if (!isExtra) {
    if (q.auto) return 40;
    if (personal) return 12;
    if (custom) return clampXP(questEffort(q) * 1.2, 10, 24);              // eigene Quests liegen immer unter den Standard-Quests
    return clampXP(40 * q.target / c.target, 25, 60);
  }
  let xp = clampXP(questEffort(q), 5, personal ? 12 : 20);
  if (weakestMain) xp = Math.min(xp, Math.max(5, weakestMain - 1));
  return xp;
}
function questXPMap() {
  const { core, extra } = questSplit();
  const coreXP = core.map(q => questXP(q, false));
  const weakest = coreXP.length ? Math.min(...coreXP) : 25;
  const m = {};
  core.forEach((q, i) => { m[q.id] = coreXP[i]; });
  extra.forEach(q => { m[q.id] = questXP(q, true, weakest); });
  return m;
}
function questSplit() {
  const ql = questList();
  if (S.settings.extraMode) return { core: ql.filter(q => !q.extra), extra: ql.filter(q => q.extra) };
  const core = [];
  const add = q => { if (q && !core.includes(q) && core.length < MIN_QUESTS_XP) core.push(q); };
  add(ql.find(q => q.auto === 'water'));
  add(ql.find(q => q.cat === 'sport' || q.auto === 'dungeon' || /liege|sit-?up|kniebeug|schritt|klimm|plank|lauf/i.test(q.name)));
  ql.forEach(add);
  const core2 = ql.filter(q => core.includes(q));           // Reihenfolge wie gewählt
  return { core: core2, extra: ql.filter(q => !core.includes(q)) };
}
function questProg(q, k = today()) {
  if (q.auto === 'protein') return dayTotals(k).p;
  if (q.auto === 'water') return (S.days[k]?.water || 0) / 1000;
  if (q.auto === 'dungeon') return S.workouts.filter(w => w.date === k).length;
  return S.days[k]?.q[q.id] || 0;
}
function evaluateQuests() {
  const k = today(), d = day(k);
  const t = dayTotals(k);
  if (t.p >= S.settings.protein && !d.flags.protein) { d.flags.protein = 1; S.stats.proteinDays++; addStats('nutrition', 1); }
  if (d.flags.rest) { checkAchievements(); return; }
  let all = true;
  const { core, extra } = questSplit(), xpMap = questXPMap();
  for (const q of [...core, ...extra]) {
    const isExtra = extra.includes(q);
    const done = questProg(q, k) >= q.target;
    if (done && !d.flags['q_' + q.id]) {
      d.flags['q_' + q.id] = 1;
      // Pflicht-Quests: Standard-XP · Zusatz-Quests: Extra-XP
      gainXP(xpMap[q.id] || 15, isExtra ? `Zusatz-Quest „${q.name}“` : `Quest „${q.name}“`); questStatGain(q, isExtra ? .8 : .5);
    }
    if (!done && !isExtra) all = false;                      // Zusatz-Quests sind freiwillig
  }
  if (all && !d.flags.questsDone) {
    d.flags.questsDone = 1;
    S.stats.streak++; S.stats.bestStreak = Math.max(S.stats.bestStreak, S.stats.streak); S.stats.questDays++;
    gainXP(60 + Math.min(S.stats.streak, 30) * 2, `Tägliche Quests abgeschlossen · Serie ${S.stats.streak}`);
    addStats('daydone', 1);
  }
  checkAchievements();
  if (typeof Raid !== 'undefined') Raid.sync();
  if (typeof Duels !== 'undefined') Duels.sync();
}
function weekStart(k) { const d = parseDk(k); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return dk(d); }
function restUsedThisWeek() {
  const ws = weekStart(today());
  return Object.entries(S.days).some(([k, d]) => d.flags.rest && weekStart(k) === ws);
}

/* Tageswechsel: verpasste Quests → Strafzone */
function checkDays() {
  const t = today();
  if (!S.lastCheck || S.lastCheck >= t) { S.lastCheck = t; return; }
  const d = parseDk(S.lastCheck);
  let missed = 0, guard = 0;
  while (dk(d) < t && guard++ < 400) {
    const k = dk(d), dd = S.days[k];
    if (!(dd && (dd.flags.rest || dd.flags.questsDone))) missed++;
    // Kalorienziel ±10 % am vergangenen Tag
    if (dd && dd.food.length && !dd.flags.kcalChecked) {
      dd.flags.kcalChecked = 1;
      const tt = dayTotals(k).kcal;
      if (Math.abs(tt - S.settings.kcal) <= S.settings.kcal * .1) { gainXP(20, `Kalorienziel getroffen (${deDate(k)})`); addStats('nutrition', 1); }
    }
    d.setDate(d.getDate() + 1);
  }
  S.lastCheck = t;
  if (missed) {
    S.stats.streak = 0;
    loseXP(Math.min(missed, 3) * S.settings.penaltyXp, `${missed} Tag(e) Quests verpasst`);
    if (!S.penalty) {
      S.penalty = { choose: true, options: drawPenalties(), name: 'Strafe wählen', progress: 0, target: 1, unit: '', since: t, v2: 1 };
      log('STRAFZONE betreten. Wähle eine von 3 Strafen – XP-Gewinne halbiert, bis sie erfüllt ist.', 'red');
      setTimeout(showPenaltyIntro, 400);
    }
  }
  save();
}

/* ---------------- Ernährung: Berechnungen ---------------- */
function entryMacros(e) { const m = e.g / 100; return { kcal: e.per.kcal * m, p: e.per.p * m, c: e.per.c * m, f: e.per.f * m }; }
function sumItems(items) { const t = { kcal: 0, p: 0, c: 0, f: 0, g: 0 }; for (const e of items) { const m = entryMacros(e); for (const x in m) t[x] += m[x]; t.g += e.g; } return t; }
function dayTotals(k) { return sumItems(S.days[k]?.food || []); }
function per100(f) { return { kcal: +f.kcal || 0, p: +f.p || 0, c: +f.c || 0, f: +f.f || 0 }; }

/* ---------------- UI-Grundlagen ---------------- */
let tab = 'status';
let foodDate = today();
const A = {}; // Aktionen

function toast(msg, cls = '') {
  const box = $('#toasts');
  while (box.children.length >= 3) box.firstChild.remove();
  const el = document.createElement('div'); el.className = 'toast ' + cls; el.textContent = msg;
  box.appendChild(el); setTimeout(() => el.remove(), 3200);
}
function showLevelUp(l) {
  const el = $('#levelup');
  el.innerHTML = `<div class="lu"><p>[ SYSTEM ]</p><h1>LEVEL UP</h1><p>LEVEL ${l} · RANG ${rankOf(l)}</p><p class="sub">Deine Attribute wachsen mit jedem Training weiter.</p></div>`;
  el.classList.remove('hidden');
  if (navigator.vibrate) navigator.vibrate([80, 60, 160]);
  clearTimeout(showLevelUp.t); showLevelUp.t = setTimeout(() => el.classList.add('hidden'), 2600);
}
$('#levelup').addEventListener('click', e => e.currentTarget.classList.add('hidden'));

let modalOnClose = null;
function openModal(html, onClose) { $('#modalBody').innerHTML = html; pwEyes($('#modalBody')); $('#modal').classList.remove('hidden'); modalOnClose = onClose || null; }
// Passwortfelder: Auge-Button zum Ein-/Ausblenden
function pwEyes(root) {
  root.querySelectorAll('input[type="password"]').forEach(inp => {
    if (inp.parentElement.classList.contains('pw-wrap')) return;
    const w = document.createElement('div'); w.className = 'pw-wrap';
    inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pw-eye'; b.title = 'Passwort anzeigen'; b.setAttribute('aria-label', 'Passwort anzeigen'); b.textContent = '👁';
    b.addEventListener('click', () => {
      const show = inp.type === 'password'; inp.type = show ? 'text' : 'password';
      b.classList.toggle('on', show); b.title = show ? 'Passwort verbergen' : 'Passwort anzeigen'; b.setAttribute('aria-label', b.title);
      inp.focus();
    });
    w.appendChild(b);
  });
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; const f = modalOnClose; modalOnClose = null; if (f) f(); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && S.player.name) closeModal(); });
A.close = () => closeModal();

function bar(val, max, cls = '') {
  const pct = max > 0 ? Math.min(100, val / max * 100) : 0;
  return `<div class="bar ${cls}${val > max * 1.1 && cls === 'kcal' ? ' over' : ''}"><i style="width:${pct}%"></i></div>`;
}

function render() {
  // Während im Chat getippt wird, nicht neu zeichnen (sonst schließt die Tastatur) – nach dem Tippen nachholen
  const ae = document.activeElement;
  if (ae && ae.dataset && ae.dataset.keep && document.getElementById('view').contains(ae)) {
    if (!render.deferred) { render.deferred = true; ae.addEventListener('blur', () => { render.deferred = false; setTimeout(render, 150); }, { once: true }); }
    return;
  }
  checkDays();
  const P = S.player, rk = rankOf(P.level);
  $('#topRank').textContent = rk; $('#topRank').className = 'rank-badge rank-' + rk;
  $('#topLevel').textContent = 'LV ' + P.level;
  document.body.classList.toggle('penalty', !!S.penalty);
  const pb = $('#penaltyBanner');
  if (S.penalty) { pb.classList.remove('hidden'); pb.innerHTML = S.penalty.choose ? '<b>STRAFZONE</b> · Wähle deine Strafe · XP −50 %' : `<b>STRAFZONE</b> · ${esc(S.penalty.name)} (${fmt(S.penalty.progress, 2)}/${S.penalty.target}) · XP −50 %`; }
  else pb.classList.add('hidden');
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  holoSync();
  const v = { status: vStatus, quests: vQuests, dungeon: vDungeon, food: vFood, gilde: () => typeof Cloud !== 'undefined' ? Cloud.guildView() : '', rang: () => typeof Ranking !== 'undefined' ? Ranking.page() : '', log: vLog }[tab]();
  const kept = [...document.querySelectorAll('#view [data-keep]')].map(el => ({ id: el.id, value: el.value, focus: document.activeElement === el, s: el.selectionStart, e: el.selectionEnd }));
  const scrollY = window.scrollY;
  $('#view').innerHTML = v;
  for (const k of kept) {
    const el = document.getElementById(k.id); if (!el) continue;
    el.value = k.value;
    if (k.focus) { el.focus({ preventScroll: true }); try { el.setSelectionRange(k.s, k.e); } catch { /* egal */ } window.scrollTo(0, scrollY); }
  }
  if (typeof Raid !== 'undefined') Raid.afterRender();
  if (typeof Guild !== 'undefined') Guild.afterRender();
}
$('#penaltyBanner').addEventListener('click', () => { tab = 'quests'; render(); });
document.querySelector('.tabbar').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  tab = b.dataset.tab; if (tab === 'food') foodDate = today();
  if (tab === 'gilde' && typeof Cloud !== 'undefined') Cloud.refreshGuild();
  if (tab === 'gilde' && typeof Duels !== 'undefined') Duels.refresh();
  holoSet(false);
  pageShift(b);
  render(); window.scrollTo(0, 0);
});

/* ---------------- Hologramm-Kontrollpanel (ersetzt die alte Tab-Leiste) ---------------- */
const TAB_LABELS = { status: 'Status', quests: 'Quests', dungeon: 'Dungeon', food: 'Versorgung', gilde: 'Gilde', rang: 'Rangliste', log: 'Log' };
function holoQuestsHtml() {
  const qs = questSplit().core;
  if (!qs.length) return '';
  return `<div class="holo-sub">TÄGLICHE QUESTS</div>` + qs.map((q, i) => {
    const v = questProg(q), done = v >= q.target, pct = Math.max(0, Math.min(100, q.target ? v / q.target * 100 : 0));
    return `<button class="holo-q ${done ? 'done' : ''}" style="--i:${i};--p:${pct}%" data-holo="quests">
      <i>${done ? '✔' : ''}</i><span>${esc(q.name)}</span><em>${fmt(v, 2)} / ${fmt(q.target, 2)} ${esc(q.unit || '')}</em></button>`;
  }).join('');
}
// Anzeige im Dock (aktueller Bereich, Quest-Fortschritt); wird bei jedem render() aufgerufen
function holoSync() {
  const qs = questSplit().core, n = qs.filter(q => questProg(q) >= q.target).length;
  // Kern zeigt das Symbol der aktuellen Seite (aus der passenden Kachel), links steht die Serie
  const tile = $(`.holo-grid button[data-tab="${tab}"] svg`);
  if (tile && $('#holoIco').dataset.tab !== tab) { $('#holoIco').innerHTML = tile.outerHTML; $('#holoIco').dataset.tab = tab; }
  $('#holoStreak').textContent = `${S.stats.streak} ${S.stats.streak === 1 ? 'Tag' : 'Tage'}${S.stats.streak >= 3 ? ' 🔥' : ''}`;
  $('#holoQp').textContent = `${n}/${qs.length}`;
  $('#holo').classList.toggle('all-done', qs.length > 0 && n === qs.length);
  if ($('#holo').classList.contains('open')) $('#holoQuests').innerHTML = holoQuestsHtml();
}
function holoSet(open) {
  const nav = $('#holo'); if (nav.classList.contains('open') === open) return;
  if (open) $('#holoQuests').innerHTML = holoQuestsHtml();
  nav.classList.toggle('open', open);
  $('#holoPanel').inert = !open;
  const core = nav.querySelector('.holo-core');
  core.setAttribute('aria-expanded', open); core.setAttribute('aria-label', open ? 'Kontrollpanel schließen' : 'Kontrollpanel öffnen');
}
$('#holo').addEventListener('click', e => {
  const el = e.target.closest('[data-holo]'); if (!el) return;
  const k = el.dataset.holo;
  if (k === 'toggle') holoSet(!$('#holo').classList.contains('open'));
  else if (k === 'close') holoSet(false);
  else if (k === 'status') { holoSet(false); if (tab !== 'status') { tab = 'status'; pageShift($('.holo-grid button[data-tab="status"]')); render(); window.scrollTo(0, 0); } }
  else if (k === 'quests') { holoSet(false); tab = 'quests'; pageShift($('.holo-grid button[data-tab="quests"]')); render(); window.scrollTo(0, 0); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') holoSet(false); });
// Seitenwechsel: Systemfenster blitzt auf, nennt den Bereich und reißt dann nach oben und unten auf
function pageShift(tile) {
  document.querySelectorAll('.sys-shift').forEach(el => el.remove());
  const view = $('#view'); view.classList.remove('shift-in'); void view.offsetWidth; view.classList.add('shift-in');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.createElement('div'); el.className = 'sys-shift'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<i class="ss-half top"></i><i class="ss-half bottom"></i><i class="ss-line"></i>
    <div class="ss-box"><small>[ SYSTEM ]</small>${tile.querySelector('svg').outerHTML}<b>${esc(TAB_LABELS[tab] || '')}</b><em>BEREICH WIRD GELADEN</em></div>`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1000);
  setTimeout(() => view.classList.remove('shift-in'), 1600);   // danach bauen sich Fenster bei normalen Aktualisierungen nicht erneut auf
}

/* ---------------- View: Status ---------------- */
// Weitere Kennzahlen neben dem Level (Turm, Rangliste, Duelle, Raid, Rekorde)
function headStats() {
  const R = typeof Ranking !== 'undefined' ? Ranking : null;
  const pl = R && R.myPlaces ? R.myPlaces() : null, me = R && R.mine ? R.mine() : null;
  const tw = (S.tower && S.tower.max) || 0;
  const rows = [
    ['TURM', tw ? `Welt ${tw} / 100` : 'noch nicht betreten'],
    pl && ['GLOBAL', `#${pl.global} von ${pl.of}`],
    pl && pl.inGuild && ['IN GILDE', `#${pl.inGuild} von ${pl.guildSize}`],
    me && ['DUELLE', `${me.duels_won} Siege${me.duels_played ? ` aus ${me.duels_played}` : ''}`],
    me && me.raid_dmg > 0 && ['RAID-SCHADEN', fmt(me.raid_dmg)],
    ['BESTE SERIE', `${S.stats.bestStreak} Tage`],
    ['GESAMT-XP', fmt(S.player.totalXp)],
    ['DUNGEONS', `${S.workouts.length} · ${S.stats.bosses} Bosse`]
  ].filter(Boolean);
  return rows.map(([k, v]) => `<b>${k}</b><span>${v}</span>`).join('');
}
let statusMore = false;   // „Alle Werte“ aufgeklappt? (bleibt über Aktualisierungen erhalten)
document.addEventListener('toggle', e => { if (e.target.id === 'stMore') statusMore = e.target.open; }, true);
function vStatus() {
  const P = S.player, need = xpNeed(P.level), st = P.stats;
  const t = dayTotals(today()), qs = questSplit().core, qDone = qs.filter(q => questProg(q) >= q.target).length;
  const weekAgo = Date.now() - 7 * 864e5, wk = S.workouts.filter(w => w.ts >= weekAgo).length;
  const attr = k => `<div class="st-attr"><div><span class="st-attr-ic">${STAT_ICONS[k]}</span><b>${Math.floor(st[k] || 10)}</b></div><small>${STAT_NAMES[k]}</small></div>`;
  const tile = (k, v) => `<div class="st-tile"><small>${k}</small><b>${v}</b></div>`;
  const cloud = typeof Cloud !== 'undefined';
  const tw = (S.tower && S.tower.max) || 0;
  const titleStyle = (() => { const r = P.title && typeof Titles !== 'undefined' && Titles.rarityOf(P.title); return r ? ` style="color:${r.c}"` : ''; })();
  const titleFirst = P.title && typeof Titles !== 'undefined' && cloud && Cloud.user && Titles.firstOf(P.title) === Cloud.user.id ? '<span class="t-one">I.</span>' : '';
  // Status – mit Konto direkt in der Konto-Karte. Oben das Wichtigste, der Rest unter „Alle Werte“.
  const statusInner = `
    <div class="st-hero">
      <div class="big-level">${P.level}<small>LEVEL</small></div>
      <div class="st-id">
        <div class="st-rank">${rankOf(P.level)}-Rang Jäger</div>
        <div class="st-title"${titleStyle}>${titleFirst}${esc(P.title || 'Noch kein Titel')}</div>
        <div class="row between sub st-xp"><span>EXP</span><span>${P.xp} / ${need}</span></div>
        ${bar(P.xp, need)}
      </div>
    </div>
    <div class="st-tiles">
      ${tile('SERIE', `${S.stats.streak} ${S.stats.streak === 1 ? 'Tag' : 'Tage'}${S.stats.streak >= 3 ? ' 🔥' : ''}`)}
      ${tile('XP', fmt(P.totalXp))}
      ${tile('DUNGEONS', S.workouts.length)}
      ${tile('TURM', tw ? `Welt ${tw}` : '—')}
    </div>
    <div class="st-attrs" data-a="attrInfo">${STAT_ORDER.map(attr).join('')}</div>
    <details class="st-more" id="stMore"${statusMore ? ' open' : ''}>
      <summary>Alle Werte</summary>
      <div class="kv">
        ${cloud ? '' : `<b>NAME</b><span>${esc(P.name || '—')}</span>`}
        ${headStats()}
      </div>
    </details>
    ${typeof Tower !== 'undefined' ? Tower.statusRow() : ''}
    ${typeof Ranking !== 'undefined' ? Ranking.statusRow() : ''}`;
  return (cloud ? Cloud.statusHtml(statusInner) : `<section class="sys-window"><div class="win-title">STATUS</div>${statusInner}</section>`)
    + (typeof Review !== 'undefined' ? Review.statusCard() : '') + backupReminder() + `


  <section class="sys-window">
    <div class="win-title">HEUTE</div>
    <div class="today-grid">
      <div class="today"><small>Quests</small><b>${qDone} / ${qs.length}</b>${bar(qDone, qs.length, 'green')}</div>
      <div class="today"><small>Kalorien</small><b>${fmt(t.kcal)} / ${S.settings.kcal} kcal</b>${bar(t.kcal, S.settings.kcal)}</div>
      <div class="today"><small>Protein</small><b>${fmt(t.p)} / ${S.settings.protein} g</b>${bar(t.p, S.settings.protein, 'gold')}</div>
      <div class="today"><small>Wasser</small><b>${fmt((day().water || 0) / 1000, 2)} / ${fmt(S.settings.waterGoal, 2)} L</b>${bar((day().water || 0) / 1000, S.settings.waterGoal)}</div>
    </div>
    <div class="today-foot"><span>XP heute <b>${xpToday()}</b></span><span>Dungeons (7 Tage) <b>${wk}</b></span></div>
  </section>

  ${typeof Finance !== 'undefined' ? Finance.html() : ''}
  ${typeof Titles !== 'undefined' ? Titles.statusCard() : ''}

  ${musicBtn()}
  <div class="row">
    <button class="btn ghost grow" data-a="settings">⚙ Einstellungen</button>
    <button class="btn grow" data-a="backup">💾 Backup</button>
  </div>`;
}
function backupReminder() {
  if (typeof Cloud !== 'undefined' && Cloud.isSynced()) return '';
  const hasData = S.workouts.length || Object.keys(S.days).length > 2;
  if (!hasData) return '';
  const days = S.lastBackup ? Math.floor((Date.now() - S.lastBackup) / 864e5) : null;
  if (days !== null && days < 7) return '';
  return `<div class="sys-window" data-a="backup" style="cursor:pointer;padding:10px 14px;border-color:var(--gold)">
    <span style="color:var(--gold);font-weight:700">💾 ${days === null ? 'Noch kein Backup erstellt' : `Letztes Backup vor ${days} Tagen`}</span>
    <span class="sub"> – jetzt sichern ›</span></div>`;
}
/* ---------------- Kampfmusik (Spotify) ---------------- */
// Standard für alle: Saschas ARISE-Playlist. Jeder kann über ✎ seine eigene eintragen.
const MUSIC_URL = 'https://open.spotify.com/playlist/7iMHPMK82F7qVNppBNnSBP';
const MUSIC_FALLBACK = 'https://open.spotify.com/search/' + encodeURIComponent('epic workout music') + '/playlists';
const musicUrl = () => (S.settings.musicUrl || MUSIC_URL || MUSIC_FALLBACK);
const musicBtn = () => `<div class="row" style="margin-bottom:14px"><button class="btn music grow" data-a="music">🎵 KAMPFMUSIK</button><button class="btn sm ghost" data-a="musicEdit" title="Eigene Playlist">✎</button></div>`;
A.music = () => { window.open(musicUrl(), '_blank', 'noopener'); };
A.musicEdit = () => openModal(`<div class="win-title">🎵 KAMPFMUSIK</div>
  <p class="sub">Der Knopf öffnet die ARISE-Playlist von Sascha in Spotify. Du kannst stattdessen deine eigene Playlist eintragen: in Spotify bei der Playlist <b>⋯ → Teilen → Link kopieren</b> und hier einfügen.</p>
  <input id="muIn" class="input" placeholder="https://open.spotify.com/playlist/…" value="${esc(S.settings.musicUrl || '')}">
  <div class="row mt"><button class="btn ghost grow" data-a="musicReset">Standard</button><button class="btn primary grow" data-a="musicSave">Speichern</button></div>`);
A.musicSave = () => {
  const v = ($('#muIn').value || '').trim();
  if (v && !/^(https:\/\/(open\.)?spotify\.com\/|spotify:)/.test(v)) return toast('Bitte einen Spotify-Link einfügen.', 'red');
  S.settings.musicUrl = v; save(); closeModal(); toast(v ? '🎵 Eigene Playlist gespeichert' : '🎵 ARISE-Playlist von Sascha'); render();
};
A.musicReset = () => { S.settings.musicUrl = ''; save(); closeModal(); toast('🎵 ARISE-Playlist von Sascha'); render(); };
A.setTitle = ({ t }) => { S.player.title = t; save(); if (document.querySelector('.t-legend')) A.titlesOpen(); else render(); toast(`Titel ausgerüstet: ${t}`); };

/* ---------------- View: Quests ---------------- */
function msToMidnight() { const n = new Date(), m = new Date(n); m.setHours(24, 0, 0, 0); return m - n; }
function hms(ms) { const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`; }

function vQuests() {
  const d = day(), { core: qs, extra: xs } = questSplit(), pen = S.penalty;
  const penaltyHtml = pen && pen.choose ? `
  <section class="sys-window">
    <div class="win-title red">⚠ STRAFZONE · WÄHLE DEINE STRAFE</div>
    ${penOptionsHtml(pen)}
    <p class="warn">Solange die Strafe offen ist, erhältst du nur 50 % XP.</p>
  </section>` : pen ? `
  <section class="sys-window">
    <div class="win-title red">⚠ STRAFQUEST</div>
    ${pen.v2 ? `<div class="pen-timer"><span>⏱ ${pen.timerStart ? (penTimerDone(pen) ? `✔ ${PENALTY_MINUTES} Min. geschafft` : `<span id="penT">${hms(PENALTY_MINUTES * 60000 - penTimerMs(pen))}</span> übrig`) : `${PENALTY_MINUTES}-Min.-Timer`}</span>${pen.timerStart ? '' : '<button class="btn sm red" data-a="penTimer">▶ Timer starten</button>'}</div>` : ''}
    <div class="quest">
      <span class="qname">${esc(pen.name)}</span><span class="qprog">${fmt(pen.progress, 2)} / ${pen.target} ${esc(pen.unit)}</span>
      ${bar(pen.progress, pen.target, 'red')}
      <div class="qbtns">
        ${penSteps(pen).map(s => `<button class="btn sm red" data-a="penAdd" data-v="${s}">+${fmt(s, 2)}</button>`).join('')}
        <button class="btn sm ghost" data-a="penCustom">Eingabe…</button>
      </div>
    </div>
    <p class="warn">Solange die Strafquest offen ist, erhältst du nur 50 % XP.${pen && pen.v2 ? ` Fertig ist sie, wenn die Menge geschafft <b>und</b> der ${PENALTY_MINUTES}-Min.-Timer abgelaufen ist.` : ''}</p>
  </section>` : '';
  const rest = d.flags.rest;
  return penaltyHtml + `
  <section class="sys-window">
    <div class="win-title">TÄGLICHE QUEST</div>
    <p class="center sub" style="margin-top:-6px">Vorbereitung, um stärker zu werden</p>
    ${rest ? '<p class="center" style="color:var(--cyan)">🛡 Ruhetag aktiv – heute keine Strafe.</p>' : ''}
    ${qs.map(q => questRow(q, false)).join('')}
    ${d.flags.questsDone ? '<p class="center" style="color:var(--green);font-weight:700">QUEST ABGESCHLOSSEN · Belohnung erhalten</p>'
      : `<p class="warn">WARNUNG: Wird die tägliche Quest nicht abgeschlossen, folgt die Strafzone.</p>`}
    <div class="row between mt"><span class="sub">Verbleibende Zeit</span><span class="timer" id="timer">${hms(msToMidnight())}</span></div>
  </section>
  ${xs.length ? `<section class="sys-window extra-quests">
    <div class="win-title gold">ZUSATZ-QUESTS</div>
    <p class="center sub" style="margin-top:-6px">Freiwillig · jede erledigte Zusatz-Quest bringt <b style="color:var(--gold)">Extra-XP</b></p>
    ${xs.map(q => questRow(q, true)).join('')}
  </section>` : ''}
  <div class="row">
    <button class="btn ghost grow" data-a="restDay" ${rest || d.flags.questsDone ? 'disabled' : ''}>🛡 Ruhetag nehmen (1×/Woche)</button>
    <button class="btn ghost" data-a="settingsQuests">✎ Quests</button>
  </div>
  <p class="sub center">Tipp: Übungen im Bodyweight-/Cardio-Dungeon mit gleichem Namen zählen automatisch für Quests.</p>`;
}
function questRow(q, isExtra) {
  {
      const p = questProg(q), done = p >= q.target;
      return `<div class="quest ${done ? 'done' : ''}">
        <span class="qname">${done ? '✔ ' : ''}${esc(q.name)} <span class="qxp">+${(questXPMap()[q.id] || 15)} XP</span> <span class="qattr" title="${STAT_NAMES[questStat(q)]}">${STAT_ICONS[questStat(q)]} ${STAT_NAMES[questStat(q)].slice(0, 3)}</span></span>
        <span class="qprog">${fmt(p, 2)} / ${fmt(q.target, 2)} ${esc(q.unit)}</span>
        ${bar(p, q.target, done ? 'green' : '')}
        ${q.auto === 'water' ? `<div class="qbtns">
          <button class="btn sm ghost" data-a="water" data-v="-250">−0,25</button>
          <button class="btn sm" data-a="water" data-v="250">+0,25 L</button>
          <button class="btn sm" data-a="water" data-v="500">+0,5 L</button>
          <button class="btn sm ghost" data-a="waterCustom">Eingabe…</button>
          ${!done ? '<button class="btn sm green" data-a="waterFull">✔ Fertig</button>' : ''}</div>`
        : q.auto ? `<div class="qbtns sub">${q.auto === 'dungeon' ? 'Hakt sich ab, sobald du heute einen Dungeon abschließt.' : 'Wird automatisch aus „Versorgung“ berechnet.'}</div>` : `
        <div class="qbtns">
          <button class="btn sm ghost" data-a="qAdd" data-id="${q.id}" data-v="${-q.step}">−${fmt(q.step, 2)}</button>
          <button class="btn sm" data-a="qAdd" data-id="${q.id}" data-v="${q.step}">+${fmt(q.step, 2)}</button>
          <button class="btn sm" data-a="qAdd" data-id="${q.id}" data-v="${q.step * 5}">+${fmt(q.step * 5, 2)}</button>
          <button class="btn sm ghost" data-a="qCustom" data-id="${q.id}">Eingabe…</button>
          ${/schritt/i.test(q.name) && typeof Cloud !== 'undefined' && Cloud.configured() ? Cloud.stepsButton() : ''}
          ${!done ? `<button class="btn sm green" data-a="qFull" data-id="${q.id}">✔ Fertig</button>` : ''}
        </div>`}
      </div>`;
  }
}
function penSteps(p) { return p.unit === 'km' ? [0.5, 1] : p.unit === 'Min.' ? [1, 2] : [10, 25]; }
function addQuestProgress(id, v) {
  const d = day(); d.q[id] = Math.max(0, Math.round(((d.q[id] || 0) + v) * 100) / 100);
}
A.qAdd = ({ id, v }) => { addQuestProgress(id, num(v)); evaluateQuests(); save(); render(); };
A.qFull = ({ id }) => { const q = questList().find(x => x.id === id); day().q[id] = q.target; evaluateQuests(); save(); render(); };
A.qCustom = ({ id }) => {
  const q = questList().find(x => x.id === id);
  numberPrompt(`${q.name} hinzufügen (${q.unit})`, v => { addQuestProgress(id, v); evaluateQuests(); save(); render(); });
};
A.restDay = () => {
  if (restUsedThisWeek()) return toast('Ruhetag diese Woche bereits genutzt.', 'red');
  confirmBox('Ruhetag aktivieren?', 'Heute gibt es keine Strafe, aber auch keinen Serien-Fortschritt. Nur 1× pro Woche möglich.', () => {
    day().flags.rest = 1; log('Ruhetag aktiviert. Regeneration ist Teil des Trainings.', 'green'); save(); render();
  });
};
A.penAdd = ({ v }) => penaltyProgress(num(v));
A.penCustom = () => numberPrompt(`Strafquest-Fortschritt (${S.penalty.unit})`, v => penaltyProgress(v));
// Je Kategorie eine Strafe ziehen; die zuletzt erledigte Strafe nicht direkt wieder
function drawPenalties() {
  return Object.keys(PENALTY_CATS).map(cat => {
    const pool = PENALTY_POOL.filter(p => p.cat === cat && p.name !== S.lastPenalty);
    return { ...pool[Math.floor(Math.random() * pool.length)] };
  });
}
const penTimerMs = p => p && p.timerStart ? Date.now() - p.timerStart : 0;
const penTimerDone = p => !p || !p.v2 || penTimerMs(p) >= PENALTY_MINUTES * 60000;
function penaltyCheckDone() {
  const p = S.penalty; if (!p || p.choose) return;
  if (p.progress >= p.target && penTimerDone(p)) {
    S.penalty = null; S.stats.penaltiesCleared++; S.lastPenalty = p.name;
    log(`Strafzone verlassen: „${p.name}“ erfüllt.`, 'green');
    gainXP(30, 'Strafzone überlebt', { noPenalty: true });
    toast('✔ Strafzone überlebt!', 'gold');
  }
}
A.penChoose = ({ i }) => {
  const p = S.penalty; if (!p || !p.choose) return;
  const o = p.options[+i]; if (!o) return;
  S.penalty = { ...o, progress: 0, since: p.since, v2: 1, timerStart: null };
  log(`Strafe gewählt: ${o.name} (${PENALTY_CATS[o.cat]}).`, 'red');
  modalOnClose = null; closeModal(); save(); tab = 'quests'; render();
};
A.penTimer = () => { const p = S.penalty; if (!p || p.timerStart) return; p.timerStart = Date.now(); save(); render(); toast(`⏱ ${PENALTY_MINUTES} Minuten laufen – leg los!`, 'red'); };
function penOptionsHtml(p) {
  return p.options.map((o, i) => `<div class="pen-opt" data-a="penChoose" data-i="${i}"><span class="pen-cat">${PENALTY_CATS[o.cat]}</span><b>${esc(o.name)}</b><span class="sub">ca. ${PENALTY_MINUTES} Min. Einsatz</span></div>`).join('');
}
function penaltyProgress(v) {
  const p = S.penalty; if (!p) return;
  if (p.choose) return;
  p.progress = Math.max(0, Math.round((p.progress + v) * 100) / 100);
  if (p.progress >= p.target && !penTimerDone(p)) toast(`Menge geschafft! Die Strafe endet, wenn der ${PENALTY_MINUTES}-Min.-Timer abgelaufen ist.`);
  penaltyCheckDone();
  save(); render();
}
function showPenaltyIntro() {
  if (!S.penalty || !S.player.name) return;
  const p = S.penalty;
  if (p.choose) return openModal(`<div class="win-title red">⚠ STRAFZONE</div>
    <p class="center">Die tägliche Quest wurde nicht abgeschlossen. Deine Serie wurde zurückgesetzt.</p>
    <p class="center" style="font-weight:700">Wähle deine Strafe – jede bedeutet rund ${PENALTY_MINUTES} Minuten Einsatz:</p>
    ${penOptionsHtml(p)}
    <p class="center sub" style="font-size:13px">Verletzt? Nimm die Strafe, die du schaffen kannst. Bis sie erfüllt ist, gibt es nur 50 % XP.</p>`);
  openModal(`<div class="win-title red">⚠ STRAFZONE</div>
    <p class="center" style="font-size:20px;font-weight:700;color:var(--red)">${esc(p.name)}</p>
    <p class="center sub">Bis die Strafquest erfüllt ist, werden alle XP-Gewinne halbiert.</p>
    <button class="btn red block mt" data-a="goPenalty">Annehmen</button>`);
}
A.attrInfo = () => {
  const qs = questList();
  openModal(`<div class="win-title">ATTRIBUTE</div>
    <p class="sub center" style="margin-top:0">Deine Attribute wachsen durch das, was du wirklich tust – jede erledigte Quest stärkt ihr Attribut.</p>
    ${STAT_ORDER.map(k => { const mine = qs.filter(q => questStat(q) === k); return `<div class="attr-info">
      <div class="row between"><b>${STAT_ICONS[k]} ${STAT_NAMES[k]}</b><span class="orb">${Math.floor(S.player.stats[k] || 10)}</span></div>
      <div class="sub" style="font-size:12px">${STAT_INFO[k]}</div>
      ${mine.length ? `<div class="attr-q">Deine Quests: ${mine.map(q => esc(q.name)).join(' · ')}</div>` : ''}</div>`; }).join('')}
    <p class="sub" style="font-size:12px">Dungeons zählen zusätzlich: Gym → Stärke, Cardio → Ausdauer, Sport → Agilität, Bodyweight → Stärke + Ausdauer.</p>
    <button class="btn primary block" data-a="close">Schließen</button>`);
};
A.goPenalty = () => { closeModal(); tab = 'quests'; render(); };
setInterval(() => {
  const el = $('#timer'); if (el) el.textContent = hms(msToMidnight());
  const pt = $('#penT'); if (pt && S.penalty) { if (penTimerDone(S.penalty)) { penaltyCheckDone(); save(); render(); } else pt.textContent = hms(PENALTY_MINUTES * 60000 - penTimerMs(S.penalty)); }
  if (S.lastCheck !== today()) render();
}, 1000);

/* ---------------- Dialog-Helfer ---------------- */
function numberPrompt(title, cb, val = '') {
  openModal(`<div class="win-title">${esc(title)}</div>
    <input id="npIn" class="input" inputmode="decimal" value="${esc(val)}" placeholder="Zahl">
    <div class="row mt"><button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn primary grow" data-a="npOk">OK</button></div>`);
  numberPrompt.cb = cb; setTimeout(() => $('#npIn')?.focus(), 50);
}
A.npOk = () => { const v = num($('#npIn').value); const cb = numberPrompt.cb; closeModal(); if (v) cb(v); };
function confirmBox(title, text, cb, cls = 'primary') {
  openModal(`<div class="win-title">${esc(title)}</div><p class="center">${esc(text)}</p>
    <div class="row mt"><button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn ${cls} grow" data-a="cfOk">Bestätigen</button></div>`);
  confirmBox.cb = cb;
}
A.cfOk = () => { const cb = confirmBox.cb; closeModal(); cb(); };

/* ---------------- View: Dungeon (Training) ---------------- */
const TYPES = {
  gym: { ico: '🏋️', title: 'EISEN-DUNGEON', label: 'Gym', desc: 'Gewichte · Sätze · Rekorde', def: 'Gym-Training' },
  bodyweight: { ico: '🤸', title: 'KÖRPER-DUNGEON', label: 'Bodyweight', desc: 'Eigengewicht · Home', def: 'Bodyweight-Training' },
  cardio: { ico: '🏃', title: 'AUSDAUER-DUNGEON', label: 'Cardio', desc: 'Laufen · Rad · Schwimmen', def: 'Laufen' },
  sport: { ico: '⚔️', title: 'KAMPF-ARENA', label: 'Sport', desc: 'Fußball · Krav Maga · …', def: 'Fußball' }
};
const INT_LABEL = { 1: 'Leicht', 2: 'Mittel', 3: 'Hart' };
const dungeonRank = xp => xp >= 300 ? 'S' : xp >= 220 ? 'A' : xp >= 150 ? 'B' : xp >= 100 ? 'C' : xp >= 60 ? 'D' : 'E';

function vDungeon() {
  const dr = S.draft;
  const prs = Object.values(S.prs).filter(p => p.bossDate).sort((a, b) => b.bossDate - a.bossDate).slice(0, 8);
  return musicBtn() + (typeof Tower !== 'undefined' ? Tower.card() : '') + `
  ${dr ? `<section class="sys-window">
    <div class="win-title">LAUFENDER DUNGEON</div>
    <p class="center">${TYPES[dr.type].ico} ${esc(dr.name)} · seit ${Math.round((Date.now() - dr.start) / 60000)} Min.</p>
    <div class="row"><button class="btn ghost grow" data-a="draftDiscard">Abbrechen</button><button class="btn primary grow" data-a="draftOpen">Fortsetzen</button></div>
  </section>` : ''}
  <section class="sys-window">
    <div class="win-title">DUNGEON BETRETEN</div>
    <div class="types">
      ${Object.entries(TYPES).map(([k, t]) => `<div class="type-card" data-a="newWorkout" data-type="${k}"><div class="ico">${t.ico}</div><div class="t">${t.label.toUpperCase()}</div><div class="d">${t.desc}</div></div>`).join('')}
    </div>
  </section>
  <section class="sys-window">
    <div class="win-title">BESIEGTE BOSSE</div>
    ${prs.length ? prs.map(p => `<div class="food-item"><div><div class="fn">👑 ${esc(p.name)}</div><div class="fm">${p.metric === 'e1rm' ? `${fmt(p.w, 1)} kg × ${p.r} · e1RM ${fmt(p.value, 1)} kg` : `${p.r} Wdh.`}</div></div><span class="sub">${new Date(p.bossDate).toLocaleDateString('de-DE')}</span></div>`).join('')
      : '<p class="empty">Schlage einen persönlichen Rekord, um einen Boss zu besiegen.</p>'}
  </section>
  <section class="sys-window">
    <div class="win-title">ABGESCHLOSSENE DUNGEONS</div>
    ${S.workouts.slice(0, 20).map(w => `<div class="history-item">
      <div class="row between"><b>${TYPES[w.type].ico} ${esc(w.name)}</b><span class="xp">${w.review && w.review.status === 'pending' ? '⏳' : '+' + w.xp + ' XP'}</span></div>
      <div class="sub">${deDate(w.date)} · ${w.duration} Min. · ${INT_LABEL[w.intensity]} · Rang ${dungeonRank(w.xp)}${w.distance ? ` · ${fmt(w.distance, 2)} km` : ''}${w.bosses?.length ? ` · 👑 ${w.bosses.length}` : ''}</div>
      ${w.exercises?.length ? `<div class="sub">${w.exercises.map(e => `${esc(e.name)} ${e.sets.length}×`).join(' · ')}</div>` : ''}
      ${w.notes ? `<div class="sub">„${esc(w.notes)}“</div>` : ''}
      ${typeof Review !== 'undefined' ? Review.badge(w) : ''}
      <button class="btn sm ghost mt" data-a="delWorkout" data-id="${w.id}">Löschen</button>
    </div>`).join('') || '<p class="empty">Noch keine Dungeons abgeschlossen.</p>'}
  </section>`;
}

A.newWorkout = ({ type }) => {
  if (S.draft) return confirmBox('Laufenden Dungeon verwerfen?', 'Es gibt bereits einen offenen Dungeon.', () => { S.draft = null; A.newWorkout({ type }); }, 'red');
  S.draft = { type, name: TYPES[type].def, duration: '', intensity: 2, distance: '', notes: '', start: Date.now(), exercises: (type === 'gym' || type === 'bodyweight') ? [{ name: '', sets: [{ r: '', w: '' }] }] : [] };
  save(); openDraft();
};
A.draftOpen = () => openDraft();
A.draftDiscard = () => confirmBox('Dungeon abbrechen?', 'Alle Eingaben gehen verloren.', () => { S.draft = null; save(); render(); }, 'red');

function lastSetsOf(name) {
  const n = norm(name);
  for (const w of S.workouts) { const e = w.exercises?.find(x => norm(x.name) === n); if (e) return e.sets; }
  return null;
}
function openDraft() { openModal(draftHtml(), () => { save(); render(); }); }
function redrawDraft() { const y = $('#modal .modal-win').scrollTop; $('#modalBody').innerHTML = draftHtml(); $('#modal .modal-win').scrollTop = y; }

function draftHtml() {
  const d = S.draft, T = TYPES[d.type], lifting = d.type === 'gym' || d.type === 'bodyweight';
  const elapsed = Math.max(1, Math.round((Date.now() - d.start) / 60000));
  const exNames = [...new Set([...(d.type === 'gym' ? GYM_EXERCISES : BODYWEIGHT_EXERCISES), ...Object.values(S.prs).map(p => p.name)])];
  let h = `<div class="win-title">${T.ico} ${T.title}</div>
  <datalist id="exList">${exNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
  <datalist id="nameList">${(d.type === 'sport' ? SPORTS : d.type === 'cardio' ? CARDIO_TYPES : []).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
  <label class="lbl">${d.type === 'sport' ? 'Sportart' : d.type === 'cardio' ? 'Art' : 'Bezeichnung (z. B. Push, Beine)'}</label>
  <input class="input" list="nameList" data-d="name" value="${esc(d.name)}">
  <div class="grid2">
    <div><label class="lbl">Dauer (Min.)</label><input class="input" inputmode="numeric" data-d="duration" value="${esc(d.duration)}" placeholder="auto: ${elapsed}"></div>
    ${d.type === 'cardio' ? `<div><label class="lbl">Distanz (km)</label><input class="input" inputmode="decimal" data-d="distance" value="${esc(d.distance)}" placeholder="0"></div>` : '<div></div>'}
  </div>
  <label class="lbl">Intensität</label>
  <div class="seg">${[1, 2, 3].map(i => `<button class="${d.intensity === i ? 'on' : ''}" data-a="draftInt" data-v="${i}">${INT_LABEL[i]}</button>`).join('')}</div>`;
  if (lifting) {
    h += d.exercises.map((e, i) => {
      const pr = S.prs[norm(e.name)], last = e.name ? lastSetsOf(e.name) : null;
      const hint = [last ? `Letztes Mal: ${last.map(s => s.w ? `${fmt(s.w, 1)}×${s.r}` : s.r).join(', ')}` : '',
        pr ? `👑 Rekord: ${pr.metric === 'e1rm' ? `${fmt(pr.w, 1)} kg × ${pr.r}` : `${pr.r} Wdh.`}` : ''].filter(Boolean).join(' · ');
      return `<div class="exercise">
        <div class="row"><input class="input grow" list="exList" data-d="exercises.${i}.name" data-redraw="1" value="${esc(e.name)}" placeholder="Übung wählen…"><button class="x" data-a="exDel" data-i="${i}">✕</button></div>
        ${hint ? `<div class="sub" style="margin-top:4px">${esc(hint)}</div>` : ''}
        <div class="set-row sub"><span class="n">#</span><span>Wdh.</span><span>${d.type === 'gym' ? 'kg' : '+kg (optional)'}</span><span></span></div>
        ${e.sets.map((s, j) => `<div class="set-row"><span class="n">${j + 1}</span>
          <input class="input" inputmode="numeric" data-d="exercises.${i}.sets.${j}.r" value="${esc(s.r)}" placeholder="0">
          <input class="input" inputmode="decimal" data-d="exercises.${i}.sets.${j}.w" value="${esc(s.w)}" placeholder="0">
          <button class="x" data-a="setDel" data-i="${i}" data-j="${j}">✕</button></div>`).join('')}
        <button class="btn sm mt" data-a="setAdd" data-i="${i}">+ Satz</button>
      </div>`;
    }).join('');
    h += `<button class="btn block mt" data-a="exAdd">+ Übung hinzufügen</button>`;
  }
  h += `<label class="lbl">Notizen</label><textarea class="input" rows="2" data-d="notes" placeholder="Wie lief's?">${esc(d.notes)}</textarea>
  <div class="row mt"><button class="btn ghost grow" data-a="close">Pausieren</button><button class="btn primary grow" data-a="finishWorkout">Dungeon abschließen</button></div>`;
  return h;
}
function setPath(obj, path, val) {
  const ks = path.split('.'); let o = obj;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  o[ks[ks.length - 1]] = val;
}
A.draftInt = ({ v }) => { S.draft.intensity = +v; redrawDraft(); };
A.exAdd = () => { S.draft.exercises.push({ name: '', sets: [{ r: '', w: '' }] }); redrawDraft(); };
A.exDel = ({ i }) => { S.draft.exercises.splice(+i, 1); redrawDraft(); };
A.setAdd = ({ i }) => { const s = S.draft.exercises[+i].sets; const l = s[s.length - 1] || { r: '', w: '' }; s.push({ r: l.r, w: l.w }); redrawDraft(); };
A.setDel = ({ i, j }) => { S.draft.exercises[+i].sets.splice(+j, 1); redrawDraft(); };

A.finishWorkout = () => {
  const d = S.draft; if (!d) return;
  const duration = Math.round(num(d.duration)) || Math.max(1, Math.round((Date.now() - d.start) / 60000));
  const exercises = d.exercises.map(e => ({ name: e.name.trim(), sets: e.sets.map(s => ({ r: Math.round(num(s.r)), w: num(s.w) })).filter(s => s.r > 0) }))
    .filter(e => e.name && e.sets.length);
  const lifting = d.type === 'gym' || d.type === 'bodyweight';
  if (lifting && !exercises.length && !confirm('Keine Übungen mit Wiederholungen eingetragen. Trotzdem abschließen?')) return;
  const f = { 1: .8, 2: 1.2, 3: 1.6 }[d.intensity];
  let xp = duration * f;
  const bosses = [];
  for (const e of exercises) {
    const hasW = e.sets.some(s => s.w > 0);
    let best = null;
    for (const s of e.sets) {
      const value = hasW ? s.w * (1 + s.r / 30) : s.r;
      if (!best || value > best.value) best = { value, w: s.w, r: s.r };
    }
    const key = norm(e.name), metric = hasW ? 'e1rm' : 'reps', old = S.prs[key];
    if (!old || old.metric !== metric) S.prs[key] = { name: e.name, metric, ...best, date: today() };
    else if (best.value > old.value + 0.01) {
      S.prs[key] = { name: e.name, metric, ...best, date: today(), bossDate: Date.now() };
      bosses.push(e.name);
    }
    if (d.type === 'gym') xp += e.sets.reduce((a, s) => a + s.r * s.w, 0) / 150;
    xp += e.sets.reduce((a, s) => a + s.r, 0) / (d.type === 'gym' ? 10 : 4);
  }
  const distance = num(d.distance);
  if (d.type === 'cardio') xp += distance * 6;
  xp = Math.round(Math.min(xp, 350) + bosses.length * 40);
  const w = { id: uid(), date: today(), ts: Date.now(), type: d.type, name: d.name.trim() || TYPES[d.type].def, duration, intensity: d.intensity, distance, exercises, notes: d.notes.trim(), xp, bosses };
  const reasons = typeof Review !== 'undefined' ? Review.check(w, S.workouts.filter(x => x.date === w.date).length) : [];
  S.workouts.unshift(w);
  S.draft = null;
  modalOnClose = null; closeModal();
  // Krasse Auffälligkeit: keine XP, keine Quest-/Strafzonen-Anrechnung, bis ein Moderator freigibt
  if (reasons.length) {
    log(`Dungeon eingereicht: ${w.name} (wartet auf Prüfung)`, '');
    Review.hold(w, xp, reasons);
    save(); render(); return;
  }

  // Quest- und Strafquest-Synchronisation
  const synced = [];
  const qs = questList().filter(q => !q.auto);
  for (const e of exercises) {
    const reps = e.sets.reduce((a, s) => a + s.r, 0);
    for (const q of qs) if (norm(q.name) === norm(e.name)) { addQuestProgress(q.id, reps); synced.push(q.name); }
    if (S.penalty && S.penalty.unit === 'Wdh.' && norm(S.penalty.name).includes(norm(e.name))) S.penalty.progress += reps;
  }
  if (d.type === 'cardio' && distance) {
    for (const q of qs) if (q.unit === 'km' && norm(q.name).includes(norm(w.name))) { addQuestProgress(q.id, distance); synced.push(q.name); }
    if (S.penalty && S.penalty.unit === 'km' && /lauf/i.test(w.name) && /lauf/i.test(S.penalty.name)) S.penalty.progress += distance;
  }

  log(`Dungeon abgeschlossen: ${w.name} (Rang ${dungeonRank(xp)})`, 'green');
  for (const b of bosses) { log(`👑 BOSS BESIEGT: ${b} – neuer Rekord!`, 'gold'); toast(`BOSS BESIEGT: ${b}`, 'gold'); }
  S.stats.bosses += bosses.length;
  w.xp = gainXP(xp, `${TYPES[d.type].label}-Dungeon (Rang ${dungeonRank(xp)})`) || 0;
  addStats(d.type, xp / 100);
  if (synced.length) toast(`Quest-Fortschritt: ${[...new Set(synced)].join(', ')}`);
  if (S.penalty && S.penalty.progress >= S.penalty.target) penaltyProgress(0);
  evaluateQuests();
  save(); render();
};
A.delWorkout = ({ id }) => confirmBox('Dungeon löschen?', 'Die dafür erhaltenen XP werden wieder abgezogen.', () => {
  const i = S.workouts.findIndex(w => w.id === id); if (i < 0) return;
  const [w] = S.workouts.splice(i, 1); if (typeof Review !== 'undefined') Review.withdraw(w);
  if (w.xp) loseXP(w.xp, `Dungeon gelöscht: ${w.name}`); else log(`Dungeon gelöscht: ${w.name}`, ''); save(); render();
}, 'red');

/* ---------------- View: Versorgung (Ernährung) ---------------- */
function vFood() {
  const d = S.days[foodDate] || { food: [] }, t = dayTotals(foodDate), s = S.settings;
  const isToday = foodDate === today();
  const m = (lbl, v, g, unit) => `<div class="m"><b>${fmt(v)}</b><span>${lbl}</span><span class="goal">/ ${g}${unit}</span>${bar(v, g, lbl === 'kcal' ? 'kcal' : 'gold')}</div>`;
  return `
  <section class="sys-window">
    <div class="win-title">VERSORGUNG</div>
    <div class="row between" style="margin-bottom:10px">
      <button class="btn sm ghost" data-a="foodDay" data-v="-1">‹</button>
      <span class="orb" style="font-size:13px">${isToday ? 'HEUTE' : deDate(foodDate).toUpperCase()}</span>
      <button class="btn sm ghost" data-a="foodDay" data-v="1" ${isToday ? 'disabled' : ''}>›</button>
    </div>
    <div class="macro-ring">${m('kcal', t.kcal, s.kcal, '')}${m('Protein', t.p, s.protein, 'g')}${m('Kohlenh.', t.c, s.carbs, 'g')}${m('Fett', t.f, s.fat, 'g')}</div>
    <div class="row mt">
      <button class="btn primary grow" data-a="pickFood" data-mode="log">+ Lebensmittel</button>
      <button class="btn gold" data-a="mealPhoto" title="Mahlzeit fotografieren – die KI schätzt kcal und Makros">📷 Foto</button>
      ${'BarcodeDetector' in window ? '<button class="btn" data-a="scan">▦ Scan</button>' : ''}
      <button class="btn ghost" data-a="goals" title="Ziele anpassen">🎯 Ziele</button>
    </div>
  </section>

  ${waterHtml(d)}

  <section class="sys-window">
    <div class="win-title">MAHLZEITEN</div>
    ${S.meals.map(ml => { const mt = sumItems(ml.items); return `<div class="food-item">
      <div class="grow"><div class="fn">★ ${esc(ml.name)}</div><div class="fm">${fmt(mt.kcal)} kcal · P ${fmt(mt.p)} · K ${fmt(mt.c)} · F ${fmt(mt.f)} · ${ml.items.length} Zutaten</div></div>
      <button class="btn sm ghost" data-a="editMeal" data-id="${ml.id}">✎</button>
      <button class="btn sm green" data-a="logMeal" data-id="${ml.id}">+</button></div>`; }).join('') || '<p class="empty">Noch keine Mahlzeiten. Erstelle Favoriten für schnelles Eintragen.</p>'}
    <div class="row mt">
      <button class="btn grow" data-a="newMeal">+ Neue Mahlzeit</button>
      ${d.food.length ? '<button class="btn ghost grow" data-a="mealFromDay">Aus diesem Tag</button>' : ''}
    </div>
  </section>

  <section class="sys-window">
    <div class="win-title">EINGETRAGEN</div>
    ${d.food.map(e => { const mm = entryMacros(e); return `<div class="food-item">
      <div class="grow"><div class="fn">${esc(e.name)}</div><div class="fm">${fmt(e.g)} g · ${fmt(mm.kcal)} kcal · P ${fmt(mm.p, 1)} · K ${fmt(mm.c, 1)} · F ${fmt(mm.f, 1)}</div></div>
      <button class="x" data-a="delEntry" data-id="${e.id}">✕</button></div>`; }).join('') || '<p class="empty">Noch nichts eingetragen.</p>'}
  </section>

  <section class="sys-window">
    <div class="win-title">EIGENE LEBENSMITTEL</div>
    ${S.foods.map(f => `<div class="food-item"><div class="grow"><div class="fn">${esc(f.name)}</div><div class="fm">pro 100 g: ${fmt(f.kcal)} kcal · P ${fmt(f.p, 1)} · K ${fmt(f.c, 1)} · F ${fmt(f.f, 1)}${f.serving ? ` · Portion ${f.serving} g` : ''}</div></div>
      <button class="x" data-a="delFood" data-id="${f.id}">✕</button></div>`).join('') || '<p class="empty">Lege eigene Lebensmittel oder Rezepte an.</p>'}
    <button class="btn block mt" data-a="newFood">+ Eigenes Lebensmittel</button>
  </section>`;
}
/* --- Wasser --- */
function waterHtml(d) {
  const w = (d.water || 0) / 1000, wg = S.settings.waterGoal || 2.5;
  const n = Math.min(16, Math.ceil(wg / 0.25)), filled = Math.floor(w / 0.25 + 1e-9);
  return `<section class="sys-window">
    <div class="win-title">WASSER</div>
    <div class="row between"><span class="orb" style="font-size:22px;color:var(--cyan)">${fmt(w, 2)} L</span>
      <span class="sub">Ziel ${fmt(wg, 2)} L · ${Math.round(w / wg * 100) || 0} %${w >= wg ? ' ✔' : ''}</span></div>
    <div class="glasses">${Array.from({ length: n }, (_, i) => `<span class="${i < filled ? 'on' : ''}">💧</span>`).join('')}</div>
    <div class="grid4 mt water-btns">${[250, 330, 500, 750].map(ml => `<button class="btn" data-a="water" data-v="${ml}" data-k="${foodDate}">+${ml} ml</button>`).join('')}</div>
    <div class="row mt"><button class="btn sm ghost grow" data-a="water" data-v="-250" data-k="${foodDate}">−250 ml</button>
      <button class="btn sm ghost grow" data-a="waterCustom" data-k="${foodDate}">Andere Menge…</button></div>
  </section>`;
}
function waterAdd(ml, k = today()) {
  const d = day(k); d.water = Math.max(0, Math.round((d.water || 0) + ml));
  if (ml > 0) toast(`+${fmt(ml)} ml Wasser · ${fmt(d.water / 1000, 2)} / ${fmt(S.settings.waterGoal, 2)} L`);
  evaluateQuests(); save(); render();
}
A.water = ({ v, k }) => waterAdd(num(v), k || today());
// Wasser-Quest auf einen Schlag abschließen: fehlende Menge bis zum Tagesziel eintragen
A.waterFull = () => { const left = Math.round(S.settings.waterGoal * 1000 - (day().water || 0)); if (left > 0) waterAdd(left); };
A.waterCustom = ({ k }) => numberPrompt('Wasser hinzufügen (ml)', v => waterAdd(v, k || today()));

/* --- Ernährungsziele --- */
const MACRO_PRESETS = [['Ausgewogen', 30, 40, 30], ['Muskelaufbau', 30, 45, 25], ['Definition', 40, 35, 25], ['Low Carb', 35, 20, 45], ['Ausdauer', 20, 60, 20]];
function applyPct() {
  const s = S.settings; if (s.macroMode !== 'pct') return;
  s.protein = Math.round(s.kcal * s.pct.p / 400); s.carbs = Math.round(s.kcal * s.pct.c / 400); s.fat = Math.round(s.kcal * s.pct.f / 900);
}
function goalSummary() {
  const s = S.settings;
  if (s.macroMode === 'pct') {
    const sum = s.pct.p + s.pct.c + s.pct.f;
    return `= <b>${s.protein} g</b> Protein · <b>${s.carbs} g</b> Kohlenh. · <b>${s.fat} g</b> Fett` +
      (sum !== 100 ? `<br><span style="color:var(--red)">Summe ist ${sum} % – sollte 100 % sein</span>` : '');
  }
  const k = s.protein * 4 + s.carbs * 4 + s.fat * 9, pc = x => k ? Math.round(x / k * 100) : 0;
  return `Makros ergeben <b>${fmt(k)} kcal</b> · P ${pc(s.protein * 4)} % / K ${pc(s.carbs * 4)} % / F ${pc(s.fat * 9)} %` +
    (Math.abs(k - s.kcal) > s.kcal * .05 ? `<br><span style="color:var(--gold)">Weicht vom Kalorienziel (${fmt(s.kcal)} kcal) ab</span>` : '');
}
A.goals = () => {
  const s = S.settings, pct = s.macroMode === 'pct';
  const MN = { p: 'Protein', c: 'Kohlenh.', f: 'Fett' };
  openModal(`<div class="win-title">🎯 ERNÄHRUNGSZIELE</div>
    <div class="grid2">
      <div><label class="lbl">Kalorien (kcal/Tag)</label><input class="input" inputmode="numeric" data-g="kcal" value="${s.kcal}"></div>
      <div><label class="lbl">Körpergewicht (kg)</label><input class="input" inputmode="decimal" data-g="weight" value="${s.weight}"></div>
    </div>
    <label class="lbl">Makros angeben in</label>
    <div class="seg"><button class="${!pct ? 'on' : ''}" data-a="gMode" data-v="g">Gramm</button><button class="${pct ? 'on' : ''}" data-a="gMode" data-v="pct">Prozent der Kalorien</button></div>
    <div class="grid3">${pct
      ? ['p', 'c', 'f'].map(k => `<div><label class="lbl">${MN[k]} (%)</label><input class="input" inputmode="numeric" data-g="pct.${k}" value="${s.pct[k]}"></div>`).join('')
      : [['protein', 'p'], ['carbs', 'c'], ['fat', 'f']].map(([k, m]) => `<div><label class="lbl">${MN[m]} (g)</label><input class="input" inputmode="numeric" data-g="${k}" value="${s[k]}"></div>`).join('')}</div>
    <p id="gSum" class="center sub" style="margin:10px 0">${goalSummary()}</p>
    <div class="row wrap">
      ${pct ? '' : '<button class="btn sm ghost" data-a="gKcal">kcal aus Makros übernehmen</button>'}
      <button class="btn sm ghost" data-a="gProtein" data-v="1.6">Protein 1,6 g/kg</button>
      <button class="btn sm ghost" data-a="gProtein" data-v="2">Protein 2 g/kg</button>
    </div>
    <label class="lbl">Vorlagen · Verteilung Protein / Kohlenh. / Fett</label>
    <div class="chips">${MACRO_PRESETS.map(([n, p, c, f], i) => `<span class="chip ${pct && s.pct.p === p && s.pct.c === c && s.pct.f === f ? 'active' : ''}" data-a="gPreset" data-i="${i}">${n} ${p}/${c}/${f}</span>`).join('')}</div>
    <h3 class="mt" style="font-size:13px;color:var(--cyan)">WASSER</h3>
    <div class="grid2">
      <div><label class="lbl">Tagesziel (Liter)</label><input class="input" inputmode="decimal" data-g="waterGoal" value="${s.waterGoal}"></div>
      <div><label class="lbl">Richtwert 35 ml/kg</label><button class="btn sm ghost block" style="padding:9px" data-a="gWater">${fmt(Math.round(s.weight * 0.035 * 4) / 4, 2)} L übernehmen</button></div>
    </div>
    <button class="btn primary block mt" data-a="close">Fertig</button>`, () => { evaluateQuests(); save(); render(); });
};
A.gMode = ({ v }) => {
  const s = S.settings;
  if (v === 'pct' && s.macroMode !== 'pct') {
    const k = s.protein * 4 + s.carbs * 4 + s.fat * 9 || 1;
    const p = Math.round(s.protein * 400 / k), c = Math.round(s.carbs * 400 / k);
    s.pct = { p, c, f: Math.max(0, 100 - p - c) };
    if (Math.abs(k - s.kcal) > s.kcal * .05) s.kcal = Math.round(k);
  }
  s.macroMode = v; applyPct(); save(); A.goals();
};
A.gPreset = ({ i }) => { const [, p, c, f] = MACRO_PRESETS[+i]; S.settings.macroMode = 'pct'; S.settings.pct = { p, c, f }; applyPct(); save(); A.goals(); };
A.gKcal = () => { const s = S.settings; s.kcal = s.protein * 4 + s.carbs * 4 + s.fat * 9; save(); A.goals(); };
A.gProtein = ({ v }) => {
  const s = S.settings, g = Math.round(s.weight * num(v));
  if (s.macroMode === 'pct') {
    const p = Math.min(90, Math.round(g * 400 / s.kcal)), rest = s.pct.c + s.pct.f || 1;
    const c = Math.round((100 - p) * s.pct.c / rest);
    s.pct = { p, c, f: 100 - p - c }; applyPct();
  } else s.protein = g;
  save(); A.goals();
};
A.gWater = () => { S.settings.waterGoal = Math.round(S.settings.weight * 0.035 * 4) / 4; save(); A.goals(); };

A.foodDay = ({ v }) => { const d = parseDk(foodDate); d.setDate(d.getDate() + +v); const k = dk(d); if (k <= today()) foodDate = k; render(); };
A.delEntry = ({ id }) => { const d = day(foodDate); d.food = d.food.filter(e => e.id !== id); save(); render(); };
A.delFood = ({ id }) => confirmBox('Lebensmittel löschen?', 'Bereits eingetragene Einträge bleiben erhalten.', () => { S.foods = S.foods.filter(f => f.id !== id); save(); render(); }, 'red');

function addEntry(name, g, per) {
  day(foodDate).food.push({ id: uid(), name, g, per, t: Date.now() });
  const mm = entryMacros({ g, per });
  toast(`${name}: +${fmt(mm.kcal)} kcal · ${fmt(mm.p)} g Protein`);
  evaluateQuests(); save(); render();
}

/* --- Lebensmittel-Auswahl (Suche: eigene, Basis, Open Food Facts) --- */
let pick = null; // {mode, q, off:[], loading, err}
const offCache = new Map();
A.pickFood = ({ mode }) => {
  pick = { mode, q: '', off: [], loading: false, err: '' };
  openModal(`<div class="win-title">LEBENSMITTEL SUCHEN</div>
    <div class="row"><input id="pickQ" class="input grow" placeholder="z. B. Skyr, Haferflocken, Barcode…" autocomplete="off" enterkeyhint="search">
    <button class="btn" data-a="offSearch">🔍</button></div>
    <div id="pickRes" class="mt"></div>
    <div class="row mt"><button class="btn ghost grow" data-a="close">Schließen</button><button class="btn grow" data-a="newFood" data-from="pick">+ Eigenes</button></div>`,
    mode === 'meal' ? () => openMealEditor() : null);
  drawPick(); setTimeout(() => $('#pickQ')?.focus(), 60);
};
function localMatches(q) {
  const n = norm(q);
  const own = S.foods.filter(f => norm(f.name).includes(n)).map(f => ({ ...f, src: 'own' }));
  const base = BASE_FOODS.filter(f => norm(f.name).includes(n));
  return [...own, ...base].slice(0, 25);
}
function foodRow(f, i, list) {
  const tag = f.src === 'own' ? '<span class="tag own">EIGEN</span>' : f.src === 'off' ? '<span class="tag db">DB</span>' : f.src === 'meal' ? '' : '<span class="tag">BASIS</span>';
  return `<div class="food-item result" data-a="pickSel" data-l="${list}" data-i="${i}">
    <div class="grow"><div class="fn">${esc(f.name)}${f.brand ? ` <span class="sub">· ${esc(f.brand)}</span>` : ''} ${tag}</div>
    <div class="fm">${f.pending ? 'Nährwerte werden beim Antippen geladen' : `pro 100 g: ${fmt(f.kcal)} kcal · P ${fmt(f.p, 1)} · K ${fmt(f.c, 1)} · F ${fmt(f.f, 1)}`}</div></div><span style="color:var(--cyan)">›</span></div>`;
}
function drawPick() {
  const box = $('#pickRes'); if (!box || !pick) return;
  const q = pick.q.trim();
  pick.local = q ? localMatches(q) : S.recent.slice(0, 12);
  let h = q ? '' : (pick.local.length ? '<div class="sub">Zuletzt verwendet</div>' : '<p class="empty">Tippe, um zu suchen. Ab 3 Buchstaben wird auch die Open-Food-Facts-Datenbank durchsucht.</p>');
  h += pick.local.map((f, i) => foodRow(f, i, 'local')).join('');
  if (q) {
    h += `<div class="sub mt">Datenbank (Open Food Facts)</div>`;
    if (pick.loading) h += '<div class="spinner"></div>';
    else if (pick.err) h += `<p class="empty">${esc(pick.err)}</p>`;
    else if (pick.off.length) h += pick.off.map((f, i) => foodRow(f, i, 'off')).join('');
    else if (q.length >= 3) h += '<p class="empty">Keine Treffer. Tippe 🔍 zum Suchen oder lege es als eigenes Lebensmittel an.</p>';
  }
  box.innerHTML = h;
}
function offToFood(p) {
  const n = p.nutriments || {};
  let kcal = n['energy-kcal_100g'];
  if (kcal == null && n.energy_100g != null) kcal = n.energy_100g / 4.184;
  const name = p.product_name_de || p.product_name;
  if (!name) return null;
  const brand = ((Array.isArray(p.brands) ? p.brands[0] : String(p.brands || '').split(',')[0]) || '').replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').trim();
  // Suchindex enthält oft keine Nährwerte → beim Antippen per Barcode nachladen
  if (kcal == null) return p.code ? { name, brand, src: 'off', code: p.code, pending: true } : null;
  return { name, brand, kcal: +kcal || 0, p: +n.proteins_100g || 0, c: +n.carbohydrates_100g || 0, f: +n.fat_100g || 0, serving: parseFloat(p.serving_quantity) || null, src: 'off', code: p.code };
}
const OFF_FIELDS = 'code,product_name,product_name_de,brands,nutriments,serving_quantity';
let offTimer, offCtrl;
async function offSearch(q) {
  q = q.trim(); if (q.length < 3 || !pick) return;
  if (offCache.has(q)) { pick.off = offCache.get(q); pick.loading = false; pick.err = ''; return drawPick(); }
  offCtrl?.abort(); offCtrl = new AbortController();
  pick.loading = true; pick.err = ''; drawPick();
  try {
    if (/^\d{8,14}$/.test(q)) {
      const f = await offBarcode(q, offCtrl.signal); pick.off = f ? [f] : [];
    } else {
      const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=30&langs=de&fields=${OFF_FIELDS}`;
      const r = await fetch(url, { signal: offCtrl.signal });
      if (r.status === 429) throw new Error('Zu viele Anfragen – kurz warten und erneut 🔍 tippen.');
      if (!r.ok) throw new Error('Datenbank gerade nicht erreichbar – später erneut versuchen.');
      const j = await r.json();
      const seen = new Set();
      pick.off = (j.hits || []).map(offToFood).filter(f => f && !seen.has(norm(f.name + f.brand)) && seen.add(norm(f.name + f.brand)))
        .sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0)).slice(0, 25);
    }
    offCache.set(q, pick.off);
  } catch (e) {
    if (e.name === 'AbortError') return;
    pick.off = []; pick.err = navigator.onLine ? (e.message || 'Fehler bei der Suche.') : 'Offline – nur lokale Lebensmittel verfügbar.';
  }
  if (pick) { pick.loading = false; drawPick(); }
}
async function offBarcode(code, signal) {
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`, { signal });
  if (!r.ok) return null;
  const j = await r.json();
  return j.status === 1 && j.product ? offToFood({ ...j.product, code }) : null;
}
A.offSearch = () => { clearTimeout(offTimer); if (pick) offSearch(pick.q); };
A.pickSel = async ({ l, i }, el) => {
  const f = (l === 'off' ? pick.off : pick.local)[+i]; if (!f) return;
  if (!f.pending) return amountStep(f);
  el.querySelector('.fm').textContent = 'Lade Nährwerte…';
  const full = await offBarcode(f.code).catch(() => null);
  if (full && !full.pending) { pick.off[+i] = full; amountStep(full); }
  else { el.querySelector('.fm').textContent = 'Keine Nährwerte in der Datenbank – als eigenes Lebensmittel anlegen.'; }
};

function amountStep(f) {
  pick = pick || { mode: 'log' };
  pick.sel = f;
  const def = f.serving || 100;
  const quick = [...new Set([50, 100, 150, 200, ...(f.serving ? [f.serving] : [])])].sort((a, b) => a - b);
  openModal(`<div class="win-title">MENGE</div>
    <p class="center" style="font-weight:700;font-size:18px;margin:0">${esc(f.name)}</p>
    <p class="center sub">${f.brand ? esc(f.brand) + ' · ' : ''}pro 100 g: ${fmt(f.kcal)} kcal · P ${fmt(f.p, 1)} · K ${fmt(f.c, 1)} · F ${fmt(f.f, 1)}</p>
    <label class="lbl">Menge (g / ml)</label>
    <input id="amtG" class="input" inputmode="decimal" value="${def}">
    <div class="chips mt">${quick.map(g => `<span class="chip" data-a="amtSet" data-v="${g}">${g} g${f.serving === g ? ' (Portion)' : ''}</span>`).join('')}</div>
    <p id="amtPrev" class="center orb" style="font-size:14px;color:var(--gold)"></p>
    <div class="row mt"><button class="btn ghost grow" data-a="amtBack">Zurück</button><button class="btn primary grow" data-a="amtOk">${pick.mode === 'meal' ? 'Zur Mahlzeit' : 'Eintragen'}</button></div>`,
    pick.mode === 'meal' ? () => openMealEditor() : null);
  amtPreview();
}
function amtPreview() {
  const el = $('#amtPrev'); if (!el || !pick?.sel) return;
  const g = num($('#amtG').value), m = entryMacros({ g, per: per100(pick.sel) });
  el.textContent = `${fmt(m.kcal)} kcal · P ${fmt(m.p, 1)} g · K ${fmt(m.c, 1)} g · F ${fmt(m.f, 1)} g`;
}
A.amtSet = ({ v }) => { $('#amtG').value = v; amtPreview(); };
A.amtBack = () => { if (pick.mode === 'meal') { modalOnClose = null; } const mode = pick.mode; A.pickFood({ mode }); };
A.amtOk = () => {
  const g = num($('#amtG').value); if (g <= 0) return toast('Bitte eine Menge eingeben.', 'red');
  const f = pick.sel, per = per100(f), name = f.name + (f.brand ? ` (${f.brand})` : '');
  // zuletzt verwendet
  S.recent = [{ ...f }, ...S.recent.filter(r => !(r.name === f.name && r.brand === f.brand))].slice(0, 20);
  if (pick.mode === 'meal') {
    mealDraft.items.push({ name, g, per });
    modalOnClose = null; pick = null; openMealEditor();
  } else {
    modalOnClose = null; closeModal(); pick = null; addEntry(name, g, per);
  }
};

/* --- Barcode-Scanner (Chrome/Android) --- */
let scanStream = null;
A.scan = async () => {
  openModal(`<div class="win-title">BARCODE SCANNEN</div><div class="scanner"><video id="scanV" playsinline muted></video></div>
    <p id="scanMsg" class="center sub">Kamera wird gestartet…</p><button class="btn ghost block" data-a="close">Abbrechen</button>`, stopScan);
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const v = $('#scanV'); v.srcObject = scanStream; await v.play();
    $('#scanMsg').textContent = 'Barcode in den Rahmen halten.';
    const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    const loop = async () => {
      if (!scanStream) return;
      try {
        const codes = await det.detect(v);
        if (codes.length) {
          const code = codes[0].rawValue; stopScan();
          $('#scanMsg') && ($('#scanMsg').textContent = `Gefunden: ${code} – suche…`);
          const f = await offBarcode(code).catch(() => null);
          modalOnClose = null;
          if (f) { pick = { mode: 'log' }; amountStep(f); }
          else { closeModal(); toast(`Produkt ${code} nicht gefunden – lege es als eigenes an.`, 'red'); }
          return;
        }
      } catch (e) { /* weiter */ }
      setTimeout(loop, 250);
    };
    loop();
  } catch (e) { $('#scanMsg') && ($('#scanMsg').textContent = 'Kamera nicht verfügbar (Berechtigung oder HTTPS fehlt).'); }
};
function stopScan() { scanStream?.getTracks().forEach(t => t.stop()); scanStream = null; }

/* --- Eigene Lebensmittel --- */
A.newFood = ({ from }) => {
  const back = from === 'pick' ? pick?.mode : null;
  openModal(`<div class="win-title">EIGENES LEBENSMITTEL</div>
    <label class="lbl">Name</label><input id="nfName" class="input" placeholder="z. B. Omas Lasagne" value="${esc(pick?.q || '')}">
    <label class="lbl">Angaben beziehen sich auf</label>
    <div class="seg" id="nfBasis"><button class="on" data-a="nfBasis" data-v="100">100 g</button><button data-a="nfBasis" data-v="portion">1 Portion</button></div>
    <label class="lbl">Portionsgröße (g, optional)</label><input id="nfServ" class="input" inputmode="decimal" placeholder="z. B. 350">
    <div class="grid2">
      <div><label class="lbl">kcal</label><input id="nfK" class="input" inputmode="decimal"></div>
      <div><label class="lbl">Protein (g)</label><input id="nfP" class="input" inputmode="decimal"></div>
      <div><label class="lbl">Kohlenhydrate (g)</label><input id="nfC" class="input" inputmode="decimal"></div>
      <div><label class="lbl">Fett (g)</label><input id="nfF" class="input" inputmode="decimal"></div>
    </div>
    <div class="row mt"><button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn primary grow" data-a="nfSave" data-back="${back || ''}">Speichern</button></div>`,
    back === 'meal' ? () => openMealEditor() : null);
  A.newFood.basis = '100';
};
A.nfBasis = ({ v }, el) => { A.newFood.basis = v; el.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); };
A.nfSave = ({ back }) => {
  const name = $('#nfName').value.trim(); if (!name) return toast('Name fehlt.', 'red');
  const serving = num($('#nfServ').value) || null;
  let k = num($('#nfK').value), p = num($('#nfP').value), c = num($('#nfC').value), f = num($('#nfF').value);
  if (A.newFood.basis === 'portion') {
    if (!serving) return toast('Für Angaben pro Portion bitte Portionsgröße eintragen.', 'red');
    const m = 100 / serving; k *= m; p *= m; c *= m; f *= m;
  }
  const food = { id: uid(), name, kcal: k, p, c, f, serving, src: 'own' };
  S.foods.push(food); save();
  toast(`Gespeichert: ${name}`);
  if (back) { pick = { mode: back, q: '', off: [] }; amountStep(food); } else { closeModal(); render(); }
};

/* --- Mahlzeiten (Favoriten) --- */
let mealDraft = null;
A.newMeal = () => { mealDraft = { id: null, name: '', items: [] }; openMealEditor(); };
A.mealFromDay = () => { const d = day(foodDate); mealDraft = { id: null, name: '', items: d.food.map(e => ({ name: e.name, g: e.g, per: { ...e.per } })) }; openMealEditor(); };
A.editMeal = ({ id }) => { const m = S.meals.find(x => x.id === id); mealDraft = JSON.parse(JSON.stringify(m)); openMealEditor(); };
function openMealEditor() {
  const t = sumItems(mealDraft.items);
  openModal(`<div class="win-title">MAHLZEIT ${mealDraft.id ? 'BEARBEITEN' : 'ERSTELLEN'}</div>
    <label class="lbl">Name</label><input class="input" data-md="name" value="${esc(mealDraft.name)}" placeholder="z. B. Protein-Frühstück">
    <label class="lbl">Zutaten</label>
    ${mealDraft.items.map((it, i) => `<div class="food-item"><div class="grow"><div class="fn">${esc(it.name)}</div>
      <div class="fm">${fmt(entryMacros(it).kcal)} kcal · P ${fmt(entryMacros(it).p, 1)}</div></div>
      <input class="input" style="width:80px" inputmode="decimal" data-md="items.${i}.g" value="${it.g}"><span class="sub">g</span>
      <button class="x" data-a="mdDel" data-i="${i}">✕</button></div>`).join('') || '<p class="empty">Noch keine Zutaten.</p>'}
    <button class="btn block mt" data-a="pickFood" data-mode="meal">+ Zutat hinzufügen</button>
    <p class="center orb" id="mdTot" style="font-size:14px;color:var(--gold)">${fmt(t.kcal)} kcal · P ${fmt(t.p)} · K ${fmt(t.c)} · F ${fmt(t.f)}</p>
    <div class="row mt">
      ${mealDraft.id ? '<button class="btn red" data-a="mdRemove">Löschen</button>' : ''}
      <button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn primary grow" data-a="mdSave">Speichern</button></div>`);
}
A.mdDel = ({ i }) => { mealDraft.items.splice(+i, 1); openMealEditor(); };
A.mdSave = () => {
  if (!mealDraft.name.trim()) return toast('Bitte einen Namen vergeben.', 'red');
  if (!mealDraft.items.length) return toast('Mindestens eine Zutat hinzufügen.', 'red');
  mealDraft.items = mealDraft.items.filter(i => i.g > 0);
  if (mealDraft.id) S.meals = S.meals.map(m => m.id === mealDraft.id ? mealDraft : m);
  else { mealDraft.id = uid(); S.meals.push(mealDraft); }
  toast(`Mahlzeit gespeichert: ${mealDraft.name}`);
  mealDraft = null; save(); closeModal(); render();
};
A.mdRemove = () => { const id = mealDraft.id; confirmBox('Mahlzeit löschen?', 'Der Favorit wird entfernt.', () => { S.meals = S.meals.filter(m => m.id !== id); mealDraft = null; save(); render(); }, 'red'); };
A.logMeal = ({ id }) => {
  const m = S.meals.find(x => x.id === id);
  openModal(`<div class="win-title">${esc(m.name.toUpperCase())}</div><p class="center sub">Portion wählen</p>
    <div class="grid4">${[0.5, 1, 1.5, 2].map(f => `<button class="btn ${f === 1 ? 'primary' : ''}" data-a="logMealF" data-id="${id}" data-f="${f}">${fmt(f, 1)}×</button>`).join('')}</div>
    <button class="btn ghost block mt" data-a="close">Abbrechen</button>`);
};
A.logMealF = ({ id, f }) => {
  const m = S.meals.find(x => x.id === id), t = sumItems(m.items), g = t.g * num(f);
  const per = { kcal: t.kcal / t.g * 100, p: t.p / t.g * 100, c: t.c / t.g * 100, f: t.f / t.g * 100 };
  closeModal(); addEntry(`★ ${m.name}${num(f) !== 1 ? ` (${fmt(num(f), 1)}×)` : ''}`, Math.round(g), per);
};

/* ---------------- View: Log ---------------- */
function vLog() {
  const cells = [];
  const d = new Date(); d.setDate(d.getDate() - 34);
  for (let i = 0; i < 35; i++) {
    const k = dk(d), dd = S.days[k], isT = k === today();
    const st = dd?.flags.rest ? 'rest' : dd?.flags.questsDone ? 'done' : isT ? 'today' : (k < S.firstDay ? 'none' : 'miss');
    cells.push(`<div title="${deDate(k)}" style="aspect-ratio:1;border-radius:3px;border:1px solid ${isT ? 'var(--cyan)' : 'transparent'};background:${{ rest: 'rgba(127,227,255,.35)', done: 'rgba(61,255,168,.6)', miss: 'rgba(255,59,92,.45)', today: 'rgba(47,125,255,.15)', none: 'rgba(255,255,255,.04)' }[st]}"></div>`);
    d.setDate(d.getDate() + 1);
  }
  return `
  <section class="sys-window">
    <div class="win-title">QUEST-KALENDER</div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:5px">${cells.join('')}</div>
    <div class="row wrap mt sub" style="gap:12px"><span>🟩 erfüllt</span><span>🟥 verpasst</span><span>🟦 Ruhetag</span></div>
  </section>
  <section class="sys-window">
    <div class="win-title">AUFZEICHNUNGEN</div>
    <div class="kv">
      <b>GESAMT-XP</b><span>${fmt(S.player.totalXp)}</span>
      <b>DUNGEONS</b><span>${S.workouts.length}</span>
      <b>BOSSE</b><span>${S.stats.bosses}</span>
      <b>BESTE SERIE</b><span>${S.stats.bestStreak} Tage</span>
      <b>QUEST-TAGE</b><span>${S.stats.questDays}</span>
      <b>STRAFZONEN</b><span>${S.stats.penaltiesCleared} überlebt</span>
    </div>
  </section>
  <section class="sys-window">
    <div class="win-title">SYSTEM-LOG</div>
    ${S.log.slice(0, 120).map(l => `<div class="logline ${l.cls}"><time>${new Date(l.t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</time>${esc(l.msg)}</div>`).join('') || '<p class="empty">Leer.</p>'}
  </section>`;
}

/* ---------------- Einstellungen ---------------- */
A.settingsQuests = () => A.questPick({});
A.settings = ({ focus } = {}) => {
  const s = S.settings;
  const inp = (path, label, val, mode = 'decimal') => `<div><label class="lbl">${label}</label><input class="input" inputmode="${mode}" data-s="${path}" ${mode === 'text' ? '' : 'data-num="1"'} value="${esc(val)}"></div>`;
  openModal(`<div class="win-title">SYSTEM-EINSTELLUNGEN</div>
    <label class="lbl">Spielername</label><input class="input" data-s="@name" value="${esc(S.player.name)}">
    <div class="grid2">${inp('weight', 'Körpergewicht (kg)', s.weight)}${inp('penaltyXp', 'XP-Verlust pro verpasstem Tag', s.penaltyXp, 'numeric')}</div>
    <h3 class="mt" style="font-size:13px;color:var(--cyan)">ERNÄHRUNG & WASSER</h3>
    <p class="sub" style="margin:4px 0 8px">${fmt(s.kcal)} kcal · P ${s.protein} g · K ${s.carbs} g · F ${s.fat} g · Wasser ${fmt(s.waterGoal, 2)} L</p>
    <button class="btn sm" data-a="goals">🎯 Ernährungsziele anpassen</button>
    <h3 id="qsHead" class="mt" style="font-size:13px;color:var(--cyan)">TÄGLICHE QUESTS</h3>
    <p class="sub">Mindestens 4 Quests · Wasser ist Pflicht · mindestens 1 sportliche Aktivität. Im Quest-Fenster legst du mit ★ fest, welche Quests freiwillige Zusatz-Quests mit Extra-XP sind.</p>
    <div class="chips">${s.quests.map(q => `<span class="chip">${esc(q.name)}</span>`).join('')}</div>
    <button class="btn sm mt" data-a="questPick">✎ Tägliche Quests wählen</button>
    <div style="display:none">
    ${s.quests.map((q, i) => q.auto ? `<div class="food-item"><span class="grow">${esc(q.name)} <span class="sub">(automatisch aus ${q.auto === 'water' ? 'Wasser-Tracker' : 'Ernährung'})</span></span><button class="x" data-a="qDel" data-i="${i}">✕</button></div>` : `
      <div class="grid4" style="grid-template-columns:2fr 1fr 1fr 1fr auto;margin-top:6px">
        <input class="input" data-s="quests.${i}.name" value="${esc(q.name)}">
        <input class="input" inputmode="decimal" data-s="quests.${i}.target" data-num="1" value="${q.target}">
        <input class="input" data-s="quests.${i}.unit" value="${esc(q.unit)}">
        <input class="input" inputmode="decimal" data-s="quests.${i}.step" data-num="1" value="${q.step}">
        <button class="x" data-a="qDel" data-i="${i}">✕</button></div>`).join('')}
    <div class="row wrap mt"><button class="btn sm grow" data-a="qNew">+ Quest</button>
      ${s.quests.some(q => q.auto === 'protein') ? '' : '<button class="btn sm ghost grow" data-a="qProtein">+ Protein-Quest</button>'}
      ${s.quests.some(q => q.auto === 'water') ? '' : '<button class="btn sm ghost grow" data-a="qWater">+ Wasser-Quest</button>'}</div>
    </div>
    <h3 class="mt" style="font-size:13px;color:var(--cyan)">DATEN</h3>
    <div class="row wrap">
      <button class="btn sm" data-a="backup">💾 Backup & Wiederherstellung</button>
      <button class="btn sm red" data-a="resetAll">Alles zurücksetzen</button>
    </div>
    <button class="btn primary block mt" data-a="close">Fertig</button>`, () => { evaluateQuests(); save(); render(); });
  if (focus === 'quests') setTimeout(() => $('#qsHead')?.scrollIntoView({ block: 'start' }), 50);
};
A.qWater = () => { S.settings.quests.push({ id: 'qw', name: 'Wasser', target: 0, unit: 'L', auto: 'water' }); save(); A.settings({ focus: 'quests' }); };
A.qNew = () => { S.settings.quests.push({ id: uid(), name: 'Neue Quest', target: 10, unit: 'Wdh.', step: 1 }); save(); A.settings({ focus: 'quests' }); };
A.qProtein = () => { S.settings.quests.push({ id: 'qp', name: 'Proteinziel', target: 0, unit: 'g', auto: 'protein' }); save(); A.settings({ focus: 'quests' }); };
A.qDel = ({ i }) => { S.settings.quests.splice(+i, 1); save(); A.settings({ focus: 'quests' }); };
/* ---------------- Tägliche Quests wählen ---------------- */
const QCATS = [['drink', '💧 PFLICHT: TRINKEN'], ['sport', '⚔️ SPORT · MINDESTENS 1'], ['food', '🍽 ERNÄHRUNG'], ['mind', '🧠 GEIST & ERHOLUNG'], ['finance', '💰 FINANZEN'], ['custom', '✎ EIGENE QUESTS']];
let qpick = null;
A.questPick = ({ first, news } = {}) => {
  const cur = S.settings.quests;
  qpick = { first: !!first, news: !!news, sel: {}, customs: cur.filter(q => q.key === 'custom').map(q => ({ ...q })) };
  const autoExtra = S.settings.extraMode ? null : questSplit().extra.map(q => q.id);
  const isX = q => !!q && (autoExtra ? autoExtra.includes(q.id) : !!q.extra);
  for (const c of QUEST_CATALOG) { const ex = cur.find(q => q.key === c.key); qpick.sel[c.key] = { on: !!ex || !!c.required, target: ex ? ex.target : (c.target || 0), extra: !c.required && isX(ex) }; }
  qpick.customs.forEach(cq => { cq.extra = isX(cur.find(q => q.id === cq.id)); });
  drawQuestPick();
};
function pickedQuests() {
  const cur = S.settings.quests, out = [];
  for (const c of QUEST_CATALOG) {
    const s = qpick.sel[c.key]; if (!s.on) continue;
    const ex = cur.find(q => q.key === c.key);
    const q = questFromCatalog(c, ex ? ex.id : c.key);
    if (!c.auto || c.auto === 'dungeon') q.target = Math.max(c.auto ? 1 : 0.01, num(s.target) || c.target || 1);
    if (ex && ex.step && !c.auto) q.step = ex.step;
    if (s.extra && !c.required) q.extra = true;
    out.push(q);
  }
  for (const cq of qpick.customs) if (cq.name.trim()) out.push({ id: cq.id || uid(), key: 'custom', cat: 'custom', name: cq.name.trim().slice(0, 30), target: Math.max(0.01, num(cq.target) || 1), unit: (cq.unit || '×').slice(0, 12), step: num(cq.step) || 1, ...(cq.extra ? { extra: true } : {}), ...(STAT_NAMES[cq.stat] ? { stat: cq.stat } : {}) });
  return out;
}
function drawQuestPick() {
  const list = pickedQuests(), r = questRules(list);
  const ok = (b, t) => `<span style="color:${b ? 'var(--green)' : 'var(--red)'}">${b ? '✓' : '✗'} ${t}</span>`;
  const row = c => {
    const s = qpick.sel[c.key], locked = !!c.required;
    const tgt = c.auto === 'water' ? `<span class="sub" style="font-size:12px;white-space:nowrap">${fmt(S.settings.waterGoal, 2)} L</span>`
      : c.auto === 'protein' ? `<span class="sub" style="font-size:12px;white-space:nowrap">${S.settings.protein} g</span>`
      : c.auto === 'dungeon' ? '<span class="sub" style="font-size:12px">automatisch</span>'
      : `<input class="input qp-t" inputmode="decimal" data-qpt="${c.key}" value="${s.target}" ${s.on ? '' : 'disabled'}><span class="sub" style="font-size:13px;min-width:54px">${esc(c.unit)}</span>`;
    return `<div class="qp-row ${s.on ? 'on' : ''} ${locked ? 'locked' : ''}"><span class="qp-check" data-a="qpToggle" data-k="${c.key}">${s.on ? '☑' : '☐'}</span>
      <span class="grow qp-name" data-a="qpToggle" data-k="${c.key}">${esc(c.name)}${locked ? ' <span class="sub" style="font-size:12px">(Pflicht)</span>' : ''}</span>${tgt}${s.on && !locked ? `<button class="qp-x ${s.extra ? 'on' : ''}" data-a="qpExtra" data-k="${c.key}" title="Als Zusatz-Quest">★ Zusatz</button>` : ''}</div>`;
  };
  const customs = qpick.customs.map((cq, i) => `<div class="qp-row on"><input class="input" data-qpc="${i}" data-f="name" value="${esc(cq.name)}" placeholder="Name" style="flex:2;min-width:0">
      <input class="input qp-t" inputmode="decimal" data-qpc="${i}" data-f="target" value="${cq.target}"><input class="input" data-qpc="${i}" data-f="unit" value="${esc(cq.unit)}" style="width:64px">
      <button class="qp-x ${cq.extra ? 'on' : ''}" data-a="qpExtraC" data-i="${i}">★</button><button class="x" data-a="qpDelCustom" data-i="${i}">✕</button>
      <label class="qp-stat"><span>Stärkt</span><select class="input" data-qpc="${i}" data-f="stat">
        <option value="">Automatisch (${STAT_NAMES[questStat({ name: cq.name, cat: 'custom' })]})</option>
        ${STAT_ORDER.map(k => `<option value="${k}" ${cq.stat === k ? 'selected' : ''}>${STAT_ICONS[k]} ${STAT_NAMES[k]}</option>`).join('')}
      </select></label></div>`).join('');
  const html = `<div class="win-title">TÄGLICHE QUESTS</div>
    ${qpick.news ? '<p class="center" style="color:var(--gold);font-weight:700;margin:0 0 6px">[ SYSTEM ] Neue Regel für die tägliche Quest</p>' : ''}
    <p class="center sub" style="margin-top:0">Wähle <b>mindestens 4 Haupt-Quests</b>. <b>Trinken</b> ist Pflicht, dazu <b>mindestens eine sportliche Aktivität</b>. Mit <b style="color:var(--gold)">★ Zusatz</b> machst du eine Quest freiwillig – sie bringt <b style="color:var(--gold)">Extra-XP</b>, zählt aber nicht für die Strafzone.<br><span style="font-size:13px">XP: Haupt-Quests <b>25–60</b> je nach Schwierigkeit · Zusatz- und eigene Quests <b>5–20</b> nach Aufwand · persönliche (Lesen, Duolingo …) max. <b>12</b>.</span></p>
    ${QCATS.map(([cat, label]) => {
      const items = QUEST_CATALOG.filter(c => c.cat === cat);
      if (cat === 'custom') return `<h3 class="qp-h">${label}</h3>${customs}<button class="btn sm ghost" data-a="qpAddCustom">+ Eigene Quest</button>`;
      return `<h3 class="qp-h">${label}</h3>${items.map(row).join('')}`;
    }).join('')}
    <div class="qp-status">${ok(r.n >= 4, r.n + ' Haupt-Quests (min. 4)')} · ${ok(r.water, 'Trinken')} · ${ok(r.sport, 'Sport')}${r.extra ? ` · <span style="color:var(--gold)">★ ${r.extra} Zusatz</span>` : ''}</div>
    <div class="row mt">${qpick.first ? '' : '<button class="btn ghost grow" data-a="close">Abbrechen</button>'}<button class="btn primary grow" data-a="qpSave" ${r.ok ? '' : 'disabled'}>Quests übernehmen</button></div>`;
  const win = document.querySelector('#modal .modal-win'), y = win ? win.scrollTop : 0;
  if (!document.querySelector('#modal').classList.contains('hidden') && document.querySelector('.qp-status')) { document.querySelector('#modalBody').innerHTML = html; win.scrollTop = y; }
  else openModal(html);
}
A.qpToggle = ({ k }) => { const c = QUEST_CATALOG.find(x => x.key === k); if (c.required) return toast('Trinken ist Pflicht 💧'); qpick.sel[k].on = !qpick.sel[k].on; drawQuestPick(); };
A.qpExtra = ({ k }) => { const s = qpick.sel[k]; if (!s || !s.on) return; s.extra = !s.extra; drawQuestPick(); };
A.qpExtraC = ({ i }) => { const c = qpick.customs[+i]; if (c) { c.extra = !c.extra; drawQuestPick(); } };
A.qpAddCustom = () => { qpick.customs.push({ id: uid(), name: '', target: 1, unit: '×', step: 1 }); drawQuestPick(); };
A.qpDelCustom = ({ i }) => { qpick.customs.splice(+i, 1); drawQuestPick(); };
A.qpSave = () => {
  const list = pickedQuests(), r = questRules(list);
  if (!r.ok) return toast('Mindestens 4 Haupt-Quests, darunter Trinken und eine Sport-Quest.', 'red');
  S.settings.quests = list; S.settings.extraMode = true; S.questRulesSeen = 1;
  log(`Tägliche Quests gewählt: ${list.map(q => q.name).join(', ')}`, 'green');
  save(); modalOnClose = null; closeModal(); evaluateQuests(); save(); render(); toast(`${r.n} Haupt-Quests${r.extra ? ` + ${r.extra} Zusatz` : ''} aktiv`);
};

/* ---------------- Backup: Export / Teilen / Import ---------------- */
const backupName = () => `arise-backup-${today()}.json`;
function backupJson() { return JSON.stringify({ ...S, cloud: undefined, app: 'ARISE', exportedAt: new Date().toISOString() }); }
function backupDone(how) { S.lastBackup = Date.now(); log(`Backup erstellt (${how}).`, 'green'); save(); toast('Backup erstellt ✔'); A.backup(); render(); }
function canShareFiles() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] })); } catch { return false; }
}
function summaryOf(s) {
  return `Level ${s.player?.level ?? '?'} · ${(s.workouts || []).length} Dungeons · ${Object.keys(s.days || {}).length} Tage · ${(s.meals || []).length} Mahlzeiten · ${(s.foods || []).length} eigene Lebensmittel`;
}
A.backup = () => {
  const last = S.lastBackup, days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  const share = canShareFiles();
  openModal(`<div class="win-title">💾 BACKUP</div>
    <p class="center sub" style="margin-top:0">Deine Daten liegen nur auf diesem Gerät. Mit einer Backup-Datei kannst du alles auf einem neuen Handy oder nach dem Löschen wiederherstellen.</p>
    <div class="kv" style="margin:10px 0">
      <b>LETZTES BACKUP</b><span style="color:${days === null || days >= 7 ? 'var(--gold)' : 'var(--green)'}">${last ? `${new Date(last).toLocaleDateString('de-DE')} (${days === 0 ? 'heute' : `vor ${days} Tag${days === 1 ? '' : 'en'}`})` : 'noch nie'}</span>
      <b>INHALT</b><span>${summaryOf(S)}</span>
    </div>
    <h3 style="font-size:13px;color:var(--cyan)">EXPORTIEREN</h3>
    ${share ? `<button class="btn primary block" data-a="backupShare">📤 Backup erstellen & teilen</button>
      <p class="sub center" style="margin:4px 0 8px">z. B. in Google Drive, iCloud-Dateien oder per Mail an dich selbst</p>` : ''}
    <button class="btn ${share ? '' : 'primary'} block" data-a="exportData">⤓ Backup als Datei speichern</button>
    <h3 class="mt" style="font-size:13px;color:var(--cyan)">IMPORTIEREN</h3>
    <p class="sub" style="margin-top:0">Stellt eine Backup-Datei wieder her. Die aktuellen Daten auf diesem Gerät werden dabei ersetzt.</p>
    <label class="btn red block center">⤒ Backup-Datei auswählen<input type="file" accept=".json,application/json" id="importFile" hidden></label>
    ${localStorage.getItem(KEY + '.beforeImport') ? '<button class="btn sm ghost block mt" data-a="undoImport">↶ Letzten Import rückgängig machen</button>' : ''}
    <button class="btn ghost block mt" data-a="close">Schließen</button>`);
};
A.exportData = () => {
  const blob = new Blob([backupJson()], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = backupName();
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  backupDone('Datei');
};
A.backupShare = async () => {
  const file = new File([backupJson()], backupName(), { type: 'application/json' });
  try { await navigator.share({ files: [file], title: 'ARISE Backup' }); backupDone('geteilt'); }
  catch (e) { if (e.name !== 'AbortError') { toast('Teilen nicht möglich – speichere als Datei.', 'red'); A.exportData(); } }
};
function importBackup(text) {
  let d;
  try { d = JSON.parse(text); if (!d || !d.v || !d.player || !d.settings) throw 0; }
  catch { return toast('Das ist keine gültige ARISE-Backup-Datei.', 'red'); }
  const when = d.exportedAt ? new Date(d.exportedAt).toLocaleString('de-DE') : 'unbekannt';
  confirmBox('Backup wiederherstellen?', `Backup vom ${when}: ${summaryOf(d)}. Deine aktuellen Daten (${summaryOf(S)}) werden ersetzt.`, () => {
    localStorage.setItem(KEY + '.beforeImport', JSON.stringify(S)); // Sicherheitskopie
    delete d.app; delete d.exportedAt;
    const keepCloud = S.cloud; delete d.cloud;
    localStorage.setItem(KEY, JSON.stringify(d)); S = load(); S.lastCheck = S.lastCheck || today(); if (keepCloud) S.cloud = keepCloud;
    log('Backup wiederhergestellt.', 'green'); save(); render(); toast('Backup wiederhergestellt ✔');
  }, 'red');
}
A.undoImport = () => confirmBox('Import rückgängig machen?', 'Der Stand vor dem letzten Import wird wiederhergestellt.', () => {
  const prev = localStorage.getItem(KEY + '.beforeImport'); if (!prev) return;
  localStorage.setItem(KEY, prev); localStorage.removeItem(KEY + '.beforeImport'); S = load(); render(); toast('Vorheriger Stand wiederhergestellt.');
}, 'red');
A.resetAll = () => confirmBox('Wirklich alles löschen?', 'Level, Trainings, Ernährung und Einstellungen werden unwiderruflich gelöscht – mit Konto auch in der Cloud. Exportiere vorher ein Backup.', () => {
  const keepCloud = S.cloud; localStorage.removeItem(KEY); S = defaultState(); S.firstDay = today(); if (keepCloud) S.cloud = keepCloud; save(); render(); intro();
}, 'red');
document.addEventListener('change', e => {
  if (e.target.dataset.qpc !== undefined && e.target.dataset.f === 'name' && qpick) { drawQuestPick(); return; }
  if (e.target.id === 'importFile' && e.target.files[0]) {
    const r = new FileReader();
    r.onload = () => importBackup(r.result);
    r.readAsText(e.target.files[0]);
    e.target.value = '';
  }
  if (e.target.dataset.redraw && S.draft) { save(); redrawDraft(); }
});

/* ---------------- Globale Event-Delegation ---------------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const fn = A[el.dataset.a]; if (fn) fn({ ...el.dataset }, el, e);
});
document.addEventListener('input', e => {
  const el = e.target, ds = el.dataset;
  if (ds.d && S.draft) { setPath(S.draft, ds.d, el.value); clearTimeout(save.t); save.t = setTimeout(save, 400); }
  else if (ds.md && mealDraft) {
    setPath(mealDraft, ds.md, ds.md.endsWith('.g') ? num(el.value) : el.value);
    const t = sumItems(mealDraft.items); const tot = $('#mdTot'); if (tot) tot.textContent = `${fmt(t.kcal)} kcal · P ${fmt(t.p)} · K ${fmt(t.c)} · F ${fmt(t.f)}`;
  }
  else if (ds.qpt && qpick) { qpick.sel[ds.qpt].target = el.value; }
  else if (ds.qpc !== undefined && qpick) { qpick.customs[+ds.qpc][ds.f] = el.value; if (ds.f === 'name') { const st = document.querySelector('.qp-status'); if (st && el.value.trim().length === 1) drawQuestPick(); } }
  else if (ds.g) {
    setPath(S.settings, ds.g, num(el.value));
    applyPct(); save();
    const sum = $('#gSum'); if (sum) sum.innerHTML = goalSummary();
  }
  else if (ds.s) {
    if (ds.s === '@name') S.player.name = el.value.trim();
    else setPath(S.settings, ds.s, ds.num ? num(el.value) : el.value);
    save();
  }
  else if (el.id === 'pickQ' && pick) {
    pick.q = el.value; pick.off = []; pick.err = ''; drawPick();
    const q = pick.q;
    clearTimeout(offTimer); if (q.trim().length >= 3) offTimer = setTimeout(() => { if (pick && pick.q === q) offSearch(q); }, 900);
  }
  else if (el.id === 'amtG') amtPreview();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'pickQ' && pick) { clearTimeout(offTimer); offSearch(pick.q); }
  if (e.key === 'Enter' && e.target.id === 'npIn') A.npOk();
  if (e.key === 'Enter' && e.target.id === 'amtG') A.amtOk();
  if (e.key === 'Escape' && !$('#modal').classList.contains('hidden') && S.player.name) closeModal();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

/* ---------------- Start ---------------- */
function intro() {
  openModal(`<div class="win-title">[ BENACHRICHTIGUNG ]</div>
    <p class="center" style="font-size:18px">Du hast die Bedingungen erfüllt, um <b style="color:var(--cyan)">Spieler</b> zu werden.</p>
    <p class="center sub">Erfülle tägliche Quests, betritt Dungeons und versorge deinen Körper, um aufzusteigen. Wer die tägliche Quest ignoriert, landet in der Strafzone.</p>
    <label class="lbl">Wie lautet dein Name, Spieler?</label>
    <input id="introName" class="input" placeholder="Name" autocomplete="off">
    <button class="btn primary block mt" data-a="introOk">Annehmen</button>
    ${typeof Cloud !== 'undefined' && Cloud.configured() ? '<button class="btn ghost block mt" data-a="authOpen" data-v="login">☁ Ich habe schon ein Konto – anmelden</button>' : ''}`);
  setTimeout(() => $('#introName')?.focus(), 80);
}
A.introOk = () => {
  const n = $('#introName').value.trim(); if (!n) return toast('Bitte einen Namen eingeben.', 'red');
  S.player.name = n; S.firstDay = S.firstDay || today(); S.lastCheck = today();
  log(`Spieler „${n}“ registriert. Das System ist aktiv.`, 'green');
  save(); closeModal(); render();
  S.questRulesSeen = 1; save();
  setTimeout(() => A.questPick({ first: 1 }), 400);
};

S.firstDay = S.firstDay || today();
render();
if (typeof Cloud !== 'undefined') Cloud.init();
if (!S.player.name) intro();
else if (!S.questRulesSeen) { S.questRulesSeen = 1; save(); setTimeout(() => A.questPick({ first: 1, news: 1 }), 900); }

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
