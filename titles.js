'use strict';
/* ============================================================
   ARISE · Titel & Sammlungen
   - Jeder Erfolg ist ein Titel mit Seltenheit und gehört zu einer Sammlung.
   - Ist eine Sammlung komplett, gibt es ihren Meister-Titel.
   - Kronen-Titel (Gekrönt) gibt es nur, solange man vorne liegt (aus der Rangliste).
   - Erster der Welt: wer einen Titel als Erstes freischaltet, bekommt ihn in dieser Stufe.
   - Sondereinstufung: vom Admin verliehen.
   Server: supabase/titles.sql
   ============================================================ */
const TITLE_RARITY = [
  { k: 'common', n: 'Gewöhnlich', c: '#a7b0c2', p: 1, info: 'Die ersten Schritte – kommt mit etwas Einsatz.' },
  { k: 'rare', n: 'Selten', c: '#3fb6ff', p: 3, info: 'Braucht Wochen an Training und Disziplin.' },
  { k: 'epic', n: 'Episch', c: '#b06bff', p: 8, info: 'Monate voller Einsatz.' },
  { k: 'legendary', n: 'Legendär', c: '#ffcc4d', p: 20, info: 'Nur die Härtesten kommen hierhin. Auch alle Meister-Titel.' },
  { k: 'crown', n: 'Gekrönt', c: '#ff8a3d', p: 15, info: 'Gilt nur, solange du an der Spitze stehst.' },
  { k: 'first', n: 'Erster der Welt', c: '#3dffa8', p: 30, info: 'Du hast diesen Titel als erster Spieler überhaupt geholt.' },
  { k: 'special', n: 'Sondereinstufung', c: '#ff3b5c', p: 40, info: 'Vom System persönlich verliehen – für besondere Taten.' }
];
const TITLE_COLS = [
  ['start', '🌅', 'Erwachen', 'Vollständig Erwacht'], ['dungeon', '⚔', 'Dungeon-Pfad', 'Dungeonfürst'],
  ['boss', '💀', 'Rekorde', 'Rekordkaiser'], ['streak', '🔥', 'Beständigkeit', 'Hüter der Flamme'],
  ['system', '📜', 'Diener des Systems', 'Avatar des Systems'], ['str', '💪', 'Pfad der Stärke', 'Großmeister der Stärke'],
  ['end', '🫀', 'Pfad der Ausdauer', 'Großmeister der Ausdauer'], ['agi', '🤸', 'Pfad der Agilität', 'Großmeister der Agilität'],
  ['vit', '💧', 'Pfad der Vitalität', 'Großmeister der Vitalität'], ['wis', '🧠', 'Pfad der Weisheit', 'Großmeister der Weisheit'],
  ['int', '🎯', 'Pfad der Disziplin', 'Großmeister der Disziplin'], ['finance', '💰', 'Schatzkammer', 'Drache des Hortes'],
  ['arena', '⚔', 'Arena', 'Arenagott'], ['guild', '🛡', 'Gemeinschaft', 'Seele der Gilde'],
  ['tower', '🗼', 'ZENIT', 'Bezwinger des Zenits'], ['rank', '👑', 'Ränge', null]
];
// Kronen: [id, Titel, Beschreibung, Wert aus der Rangliste, nur in der eigenen Gilde]
const TITLE_CROWNS = [
  ['crown_global', 'Monarch der Schatten', 'Platz 1 der Welt (Gesamt-XP)', 'total_xp'],
  ['crown_week', 'Sturm der Woche', 'Meiste XP dieser Woche', 'week_xp'],
  ['crown_guild', 'Erste Klinge der Gilde', 'Platz 1 in deiner Gilde', 'total_xp', true],
  ['crown_tower', 'Herr des Zenits', 'Am weitesten im ZENIT-Turm', 'tower'],
  ['crown_duel', 'König der Arena', 'Meiste gewonnene Duelle', 'duels_won'],
  ['crown_raid', 'Schlächter der Giganten', 'Höchster Raid-Schaden', 'raid_dmg'],
  ['crown_streak', 'Flammenkönig', 'Längste Quest-Serie aller Spieler', 'best_streak'],
  ['crown_quests', 'Stimme des Systems', 'Meiste erledigte Quests', 'quests'],
  ['crown_banner', 'Banner der Mächtigsten', 'Mitglied der stärksten Gilde', 'guild']
];

// Meister-Titel je Sammlung + Gesamt-Titel
for (const [k, , name, master] of TITLE_COLS) {
  if (!master) continue;
  ACHIEVEMENTS.push({ id: 'col_' + k, col: k, master: true, rar: 'legendary', title: master, desc: `Sammlung „${name}“ komplett`,
    test: s => ACHIEVEMENTS.filter(a => a.col === k && !a.master).every(a => s.achievements[a.id]) });
}
ACHIEVEMENTS.push({ id: 'col_all', col: 'rank', master: true, rar: 'legendary', title: 'Der Vollendete', desc: 'Alle Sammlungen komplett',
  test: s => ACHIEVEMENTS.filter(a => a.id.startsWith('col_') && a.id !== 'col_all').every(a => s.achievements[a.id]) });

// Einmalig beim ersten Start mit Titel-System: bisherigen Fortschritt still nachtragen (ohne Meldungsflut)
if (typeof S !== 'undefined' && S && S.achievements && S.titlesV !== 1) {
  let n = 0;
  for (let pass = 0; pass < 3; pass++) for (const a of ACHIEVEMENTS) { try { if (!S.achievements[a.id] && a.test(S)) { S.achievements[a.id] = Date.now(); n++; } } catch { /* Daten fehlen */ } }
  S.titlesV = 1; save({ fromCloud: true });   // nur lokal merken – nicht als Änderung markieren (sonst Spielstand-Konflikt)
  if (n) setTimeout(() => toast(`🏅 ${n} Titel aus deinem bisherigen Fortschritt freigeschaltet`, 'gold'), 1500);
}

const Titles = (() => {
  const sb = () => typeof Cloud !== 'undefined' && Cloud.sb, me = () => typeof Cloud !== 'undefined' && Cloud.user && Cloud.user.id;
  let firsts = {}, specials = [], at = 0, loading = false, claimed = {};
  const RAR = k => TITLE_RARITY.find(r => r.k === k) || TITLE_RARITY[0];

  async function load(force) {
    if (!me() || !sb() || loading || !navigator.onLine) return;
    if (!force && Date.now() - at < 10 * 60000) return;
    loading = true;
    try {
      const f = await sb().rpc('title_firsts_list'); if (!f.error) { firsts = {}; for (const r of f.data || []) firsts[r.id] = r; }
      const sp = await sb().from('special_titles').select('id,title,badge,note,at').eq('user_id', me()); if (!sp.error) specials = sp.data || [];
      claim();
    } catch { /* offline */ }
    at = Date.now(); loading = false;
    if (tab === 'status') render();
  }
  // Freigeschaltete Titel melden – der Server merkt sich, wer jeden Titel als Erstes hatte
  async function claim() {
    if (!me() || !sb()) return;
    const ids = Object.keys(S.achievements || {}).filter(id => !claimed[id] && ACHIEVEMENTS.some(a => a.id === id));
    if (!ids.length) return;
    const { error } = await sb().rpc('title_claim', { p_ids: ids, p_ats: ids.map(id => Math.round(+S.achievements[id] || Date.now())) });
    if (!error) ids.forEach(id => claimed[id] = 1);
  }

  /* ---------------- Kronen ---------------- */
  function crowns() {
    const d = typeof Ranking !== 'undefined' && Ranking.raw ? Ranking.raw() : null;
    const out = {};
    if (!d || !d.players || !d.players.length) return out;
    const mine = d.players.find(p => p.id === me());
    for (const [id, , , key, ownGuild] of TITLE_CROWNS) {
      let holder = null;
      if (key === 'guild') {
        const g = [...(d.guilds || [])].sort((a, b) => b.total_xp - a.total_xp)[0];
        if (g) holder = { name: g.name, mine: !!(mine && (mine.guild_id || mine.guild) && (mine.guild_id || mine.guild) === (g.id || g.code)), guild: true };
      } else {
        const gid = p => (p && (p.guild_id || p.guild)) || null;
        const pool = ownGuild ? (gid(mine) ? d.players.filter(p => gid(p) === gid(mine)) : []) : d.players;
        const top = [...pool].sort((a, b) => (+b[key] || 0) - (+a[key] || 0) || b.total_xp - a.total_xp)[0];
        if (top && (+top[key] || 0) > 0 && !(ownGuild && pool.length < 2)) holder = { name: top.name, mine: top.id === me(), val: +top[key] };
      }
      out[id] = holder;
    }
    return out;
  }

  /* ---------------- Was besitze ich? ---------------- */
  function owned() {
    const list = [];
    for (const a of ACHIEVEMENTS) if (S.achievements[a.id]) {
      const f = firsts[a.id], first = !!(f && f.user_id === me());
      list.push({ id: a.id, title: a.title, rar: first ? 'first' : (a.rar || 'common'), base: a.rar || 'common', desc: a.desc, first });
    }
    for (const t of S.extraTitles || []) list.push({ id: 'raid:' + t.title, title: t.title, rar: 'epic', badge: t.badge, desc: 'Raid-Trophäe' });
    const cr = crowns();
    for (const [id, title, desc] of TITLE_CROWNS) if (cr[id] && cr[id].mine) list.push({ id, title, rar: 'crown', desc, badge: '👑' });
    for (const t of specials) list.push({ id: 'sp:' + t.id, title: t.title, rar: 'special', badge: t.badge || '✦', desc: t.note || 'Sondereinstufung' });
    return list;
  }
  const points = l => l.reduce((n, t) => n + RAR(t.rar).p, 0);
  function rarityOf(title) { const t = owned().find(x => x.title === title); return t ? RAR(t.rar) : null; }
  // Ausgerüsteter Kronen-Titel verloren → ablegen
  function validate() {
    if (!S.player.title) return;
    const crown = TITLE_CROWNS.find(c => c[1] === S.player.title);
    if (!crown || !(typeof Ranking !== 'undefined' && Ranking.raw && Ranking.raw())) return;
    const cr = crowns(); if (!(cr[crown[0]] && cr[crown[0]].mine)) { S.player.title = ''; save(); toast(`Krone verloren: „${crown[1]}“`, 'red'); }
  }

  /* ---------------- Ansicht ---------------- */
  function chip(t, eq) { return chipX(t, eq); }
  const chipX = (t, eq) => { const r = RAR(t.rar); return `<span class="tchip ${eq ? 'eq' : ''}" style="--rc:${r.c}" data-a="setTitle" data-t="${esc(t.title)}" title="${esc(r.n + ' · ' + (t.desc || ''))}">${t.badge ? esc(t.badge) + ' ' : ''}${t.first ? '<span class="t-one">I.</span>' : ''}${esc(t.title)}</span>`; };
  function statusCard() {
    load(); validate();
    const own = owned(), total = ACHIEVEMENTS.length, n = own.filter(t => !t.id.includes(':') && !t.id.startsWith('crown_')).length;
    const best = [...own].sort((a, b) => RAR(b.rar).p - RAR(a.rar).p).slice(0, 6);
    const eq = S.player.title ? own.find(t => t.title === S.player.title) : null;
    return `<section class="sys-window titles-card" data-a="titlesOpen">
      <div class="win-title">🏅 TITEL & SAMMLUNGEN</div>
      <div class="row between"><span class="sub">Ausgerüstet</span>${eq ? chip(eq, true) : '<span class="sub">— keiner —</span>'}</div>
      <div class="t-stats"><div><b>${n}</b><span>von ${total} Titeln</span></div><div><b>${points(own)}</b><span>Sammler-Punkte</span></div><div><b>${TITLE_COLS.filter(([k]) => ACHIEVEMENTS.some(a => a.id === 'col_' + k) && S.achievements['col_' + k]).length}</b><span>Sammlungen komplett</span></div></div>
      ${bar(n, total)}
      <div class="tchips mt">${best.map(t => chip(t, t.title === S.player.title)).join('') || '<span class="sub">Noch keine Titel – schließe deinen ersten Dungeon ab.</span>'}</div>
      <div class="sub center mt" style="font-size:12px">Antippen: alle Titel, Stufen und Sammlungen ›</div>
    </section>`;
  }
  function legendHtml() {
    return `<div class="t-legend">${TITLE_RARITY.map(r => `<div class="t-lg" style="--rc:${r.c}"><span class="tchip" style="--rc:${r.c}">${r.n}</span><span class="sub">${r.info}</span><b>${r.p} P</b></div>`).join('')}</div>`;
  }
  function colHtml([k, ico, name]) {
    const items = ACHIEVEMENTS.filter(a => a.col === k);
    if (!items.length) return '';
    const got = items.filter(a => S.achievements[a.id]).length;
    const row = a => {
      const has = !!S.achievements[a.id], f = firsts[a.id], first = has && f && f.user_id === me(), r = RAR(first ? 'first' : a.rar || 'common');
      const prog = !has && !a.hide && a.val && a.n ? `<span class="t-prog">${fmt(Math.min(a.val(S), a.n))} / ${fmt(a.n)}</span>` : '';
      return `<div class="t-row ${has ? 'on' : ''} ${a.master ? 'master' : ''}" style="--rc:${r.c}" ${has ? `data-a="setTitle" data-t="${esc(a.title)}"` : ''}>
        <div class="grow"><b>${a.master ? '👑 ' : ''}${first ? '<span class="t-one">I.</span>' : ''}${esc(a.title)}</b> <span class="t-rar">${r.n}</span>
        <div class="sub">${esc(a.desc)}${f ? ` · <span class="t-first"><span class="t-one">I.</span> Erster der Welt: ${esc(f.name || '—')}</span>` : ''}</div></div>
        ${has ? (S.player.title === a.title ? '<span class="t-eq">ausgerüstet</span>' : '<span class="t-ok">✔</span>') : prog || '<span class="t-lock">🔒</span>'}</div>`;
    };
    return `<details class="t-col" ${got && got < items.length ? 'open' : ''}><summary><span>${ico} <b>${name}</b></span><span class="sub">${got} / ${items.length}</span></summary>
      ${bar(got, items.length)}${items.map(row).join('')}</details>`;
  }
  function modalHtml() {
    const own = owned(), cr = crowns(), admin = typeof Review !== 'undefined' && Review.role === 'admin';
    return `<div class="win-title">🏅 TITEL & SAMMLUNGEN</div>
      <p class="center sub" style="margin-top:0">${own.length} Titel · <b style="color:var(--gold)">${points(own)} Sammler-Punkte</b> · Antippen zum Ausrüsten</p>
      <details class="t-col"><summary><span>📊 <b>Stufen der Titel</b></span><span class="sub">7 Stufen</span></summary>${legendHtml()}</details>
      <h3 class="qp-h">👑 KRONEN · NUR SOLANGE DU VORNE BIST</h3>
      ${TITLE_CROWNS.map(([id, title, desc]) => { const h = cr[id], r = RAR('crown'); return `<div class="t-row ${h && h.mine ? 'on' : ''}" style="--rc:${r.c}" ${h && h.mine ? `data-a="setTitle" data-t="${esc(title)}"` : ''}>
        <div class="grow"><b>${esc(title)}</b> <span class="t-rar">Gekrönt</span><div class="sub">${esc(desc)} · ${h ? (h.mine ? '<b style="color:var(--gold)">du trägst die Krone</b>' : 'aktuell: ' + esc(h.name)) : 'noch frei'}</div></div>
        ${h && h.mine ? (S.player.title === title ? '<span class="t-eq">ausgerüstet</span>' : '<span class="t-ok">👑</span>') : '<span class="t-lock">🔒</span>'}</div>`; }).join('')}
      ${specials.length || admin ? `<h3 class="qp-h">✦ SONDEREINSTUFUNG</h3>${specials.map(t => `<div class="t-row on" style="--rc:${RAR('special').c}" data-a="setTitle" data-t="${esc(t.title)}"><div class="grow"><b>${esc(t.badge || '✦')} ${esc(t.title)}</b> <span class="t-rar">Sondereinstufung</span><div class="sub">${esc(t.note || '')}</div></div><span class="t-ok">✦</span></div>`).join('') || '<p class="sub">Noch keine.</p>'}
        ${admin ? '<button class="btn sm ghost block" data-a="spOpen">✦ Sondertitel verleihen (Admin)</button>' : ''}` : ''}
      ${(S.extraTitles || []).length ? `<h3 class="qp-h">🩸 RAID-TROPHÄEN</h3><div class="tchips">${S.extraTitles.map(t => chip({ title: t.title, rar: 'epic', badge: t.badge, desc: 'Raid-Trophäe' }, S.player.title === t.title)).join('')}</div>` : ''}
      <h3 class="qp-h">📚 SAMMLUNGEN</h3>
      ${TITLE_COLS.map(colHtml).join('')}
      <div class="row mt">${S.player.title ? '<button class="btn ghost grow" data-a="titleOff">Titel ablegen</button>' : ''}<button class="btn primary grow" data-a="close">Schließen</button></div>`;
  }
  A.titlesOpen = () => { openModal(modalHtml()); load(true).then(() => { if (document.querySelector('.t-legend')) { const o = [...document.querySelectorAll('.t-col')].map(d => d.open); $('#modalBody').innerHTML = modalHtml(); pwEyes($('#modalBody')); [...document.querySelectorAll('.t-col')].forEach((d, i) => { if (o[i] !== undefined) d.open = o[i]; }); } }); };
  A.titleOff = () => { S.player.title = ''; save(); closeModal(); render(); toast('Titel abgelegt'); };

  /* ---------------- Sondertitel verleihen (Admin) ---------------- */
  A.spOpen = (q, results) => openModal(`<div class="win-title">✦ SONDERTITEL VERLEIHEN</div>
    <div class="row"><input id="spQ" placeholder="Spieler suchen (Name)" style="flex:1"><button class="btn primary" data-a="spSearch">Suchen</button></div>
    ${results ? results.map(p => `<div class="rv-role"><span><b>${esc(p.name)}</b></span><button class="btn sm green" data-a="spPick" data-u="${p.id}" data-n="${esc(p.name)}">Wählen</button></div>`).join('') || '<p class="empty">Niemand gefunden.</p>' : ''}
    <div class="row mt"><button class="btn ghost grow" data-a="titlesOpen">Zurück</button></div>`);
  A.spSearch = async () => {
    const q = ($('#spQ') || {}).value || ''; if (q.trim().length < 2) return toast('Mindestens 2 Zeichen');
    const { data, error } = await sb().rpc('player_search', { p_q: q.trim() });
    if (error) return toast(Cloud.errText(error), 'red');
    A.spOpen(null, data || []); $('#spQ').value = q;
  };
  A.spPick = ({ u, n }) => openModal(`<div class="win-title">✦ TITEL FÜR ${esc(n).toUpperCase()}</div>
    <label class="lbl">Titel (max. 40 Zeichen)</label><input id="spT" class="input" maxlength="40" placeholder="z. B. Gründer der Schattenmönche">
    <label class="lbl">Symbol</label><input id="spB" class="input" maxlength="4" value="✦">
    <label class="lbl">Wofür? (sichtbar beim Titel)</label><input id="spN" class="input" maxlength="80" placeholder="z. B. Teilnehmer des ersten Garten-Raids 2026">
    <div class="row mt"><button class="btn ghost grow" data-a="spOpen">Zurück</button><button class="btn primary grow" data-a="spGrant" data-u="${u}">Verleihen</button></div>`);
  A.spGrant = async ({ u }) => {
    const t = $('#spT').value.trim(); if (t.length < 3) return toast('Titel fehlt');
    const { error } = await sb().rpc('special_title_grant', { p_user: u, p_title: t, p_badge: $('#spB').value.trim() || '✦', p_note: $('#spN').value.trim() });
    if (error) return toast(Cloud.errText(error), 'red');
    toast(`Sondertitel verliehen: ${t}`, 'gold'); A.titlesOpen();
  };

  // Titel, die ein Spieler als Erster der Welt geholt hat (für sein Profil)
  function firstsHtml(uid) {
    const mine = Object.values(firsts).filter(f => f.user_id === uid).map(f => ACHIEVEMENTS.find(a => a.id === f.id)).filter(Boolean);
    if (!mine.length) return '';
    return `<div class="t-firsts"><div class="sub" style="font-size:12px;letter-spacing:.08em"><span class="t-one">I.</span> ERSTER DER WELT</div><div class="tchips" style="justify-content:center">${mine.map(a => chip({ title: a.title, rar: 'first', desc: a.desc, first: true })).join('')}</div></div>`;
  }
  const firstOf = title => { const a = ACHIEVEMENTS.find(x => x.title === title); return a && firsts[a.id] ? firsts[a.id].user_id : null; };

  return { statusCard, rarityOf, load, claim, RAR, owned, firstsHtml, firstOf };
})();
