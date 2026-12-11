/* Design 2 („System-Fenster“, Dezember 2026)
   - Status: großes Level mit EXP-Ring, Kennzahlen, Attribute, Tagesquests direkt abhakbar, Zusatzquests/Titel/Schatzkammer aufklappbar
   - Quests: Haken links statt „Fertig“-Button, Mengen in kleinen Schritten
   - 6 Reiter: das Log steckt im Zahnrad-Menü oben rechts
   - eigene Icons statt Emojis in Titeln und Knöpfen
   Das klassische Design bleibt erhalten: Zahnrad → Design → Klassisch (S.settings.design = 'classic').
   Zusätzlich ist der alte Stand im Git-Tag „design-v1“ gesichert. */
const D2 = (() => {
  const on = () => (S.settings.design || 'v2') !== 'classic';
  const ico = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const STAT_IC = { str: 'str', end: 'end', agi: 'agi', vit: 'vit', wis: 'wis', int: 'dis' };
  // Module (Cloud, Raid, Titles …) sind mit const deklariert und hängen nicht an window → typeof direkt prüfen
  const MODS = { Cloud: () => typeof Cloud, Raid: () => typeof Raid, Titles: () => typeof Titles, Finance: () => typeof Finance, Ranking: () => typeof Ranking, Review: () => typeof Review };
  const has = n => MODS[n] ? MODS[n]() !== 'undefined' : false;
  const cap = s => s.charAt(0) + s.slice(1).toLowerCase();

  /* ---------------- Bausteine ---------------- */
  function lvRing(xp, need, lvl) {
    const C = 263.9, off = (C * (1 - Math.max(0, Math.min(1, need ? xp / need : 0)))).toFixed(1);
    return `<div class="lvring" data-a="attrInfo">
      <svg viewBox="0 0 96 96"><circle cx="48" cy="48" r="44" fill="url(#g-halo)" opacity=".5"/><circle cx="48" cy="48" r="42" fill="none" stroke="#16223d" stroke-width="6"/><circle cx="48" cy="48" r="42" fill="none" stroke="url(#g-blue)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}" transform="rotate(-90 48 48)" filter="url(#f-glow)"/></svg>
      <div class="v"><b>${lvl}</b><span>LEVEL</span></div></div>`;
  }
  const mini = (v, max) => `<div class="mini"><i style="width:${max > 0 ? Math.min(100, v / max * 100) : 0}%"></i></div>`;

  // Eine Quest-Zeile: Haken links (= erledigen), Fortschritt, Mengen-Knöpfe
  function questRow(q, xpMap) {
    const p = questProg(q), done = p >= q.target, xp = xpMap[q.id] || 15, st = questStat(q);
    const water = q.auto === 'water', auto = q.auto && !water;
    const chkA = auto ? '' : ` data-a="d2Tick" data-id="${esc(q.id)}"`;
    const steps = water ? [['-250', '−0,25'], ['250', '+0,25'], ['500', '+0,5']].map(([v, l]) => `<button class="${v[0] === '-' ? '' : 'pl'}" data-a="water" data-v="${v}">${l}</button>`).join('') + '<button data-a="waterCustom" aria-label="Eigene Menge">' + ico('edit', 's') + '</button>'
      : auto ? `<span class="auto">${q.auto === 'dungeon' ? 'Hakt sich ab, sobald du heute einen Dungeon abschließt.' : 'Wird aus „Versorgung“ berechnet.'}</span>`
      : `<button data-a="qAdd" data-id="${esc(q.id)}" data-v="${-q.step}">−${fmt(q.step, 2)}</button><button class="pl" data-a="qAdd" data-id="${esc(q.id)}" data-v="${q.step}">+${fmt(q.step, 2)}</button><button class="pl" data-a="qAdd" data-id="${esc(q.id)}" data-v="${q.step * 5}">+${fmt(q.step * 5, 2)}</button><button data-a="qCustom" data-id="${esc(q.id)}" aria-label="Eigene Menge">${ico('edit', 's')}</button>`
        + (/schritt/i.test(q.name) && has('Cloud') && Cloud.configured() ? `<span class="health">${Cloud.stepsButton()}</span>` : '');
    return `<div class="mq${done ? ' done' : ''}">
      <div class="row"><button class="chk"${chkA} aria-label="${done ? 'Haken entfernen' : 'Als erledigt abhaken'}">${ico('check')}</button>
        <div class="grow"><div class="qn">${esc(q.name)}</div><div class="qp">${fmt(p, 2)} / ${fmt(q.target, 2)} ${esc(q.unit)} · ${cap(STAT_NAMES[st])}</div></div>
        <span class="xp">+${xp}</span></div>
      ${mini(p, q.target)}
      <div class="steps">${steps}</div>
    </div>`;
  }
  function questLists() {
    const { core, extra } = questSplit(), m = questXPMap();
    const nDone = core.filter(q => questProg(q) >= q.target).length, eDone = extra.filter(q => questProg(q) >= q.target).length;
    return { core, extra, m, nDone, eDone };
  }
  function extraBox(extra, m, eDone, open) {
    if (!extra.length) return '';
    return `<details class="acc"${open ? ' open' : ''}><summary><span class="tile">${ico('plus')}</span><div class="grow"><div class="qn">Zusatzquests</div><div class="qp">${eDone} von ${extra.length} erledigt · Extra-XP</div></div>${ico('chev', 'chev')}</summary>
      <div class="qlist">${extra.map(q => questRow(q, m)).join('')}</div></details>`;
  }
  const left = () => { const ms = msToMidnight(), h = Math.floor(ms / 36e5); return h >= 1 ? `Noch ${h} Std.` : `Noch ${Math.max(1, Math.round(ms / 6e4))} Min.`; };

  /* ---------------- Status ---------------- */
  function status() {
    const P = S.player, need = xpNeed(P.level), st = P.stats, cloud = has('Cloud');
    const pl = has('Ranking') && Ranking.myPlaces ? Ranking.myPlaces() : null;
    // Ranglisten-Daten noch nicht geladen → im Hintergrund laden, danach neu zeichnen
    if (!pl && has('Ranking') && cloud && Cloud.user && !D2.rankLoading && Date.now() - (D2.rankAt || 0) > 60000) { D2.rankLoading = true; D2.rankAt = Date.now(); Ranking.load(true).then(() => { D2.rankLoading = false; if (tab === 'status' && Ranking.myPlaces()) render(); }).catch(() => { D2.rankLoading = false; }); }
    const tw = (S.tower && S.tower.max) || 0, motto = S.profile && S.profile.motto;
    const rar = P.title && has('Titles') && Titles.rarityOf(P.title);
    const first = P.title && has('Titles') && cloud && Cloud.user && Titles.firstOf(P.title) === Cloud.user.id;
    const { core, extra, m, nDone, eDone } = questLists(), d = day();
    const open = core.filter(q => questProg(q) < q.target);
    const sys = S.penalty ? `<div class="sysmsg red" data-a="goPenalty"><span class="bang">!</span><div class="grow">Strafzone: ${esc(S.penalty.name || 'Strafe wählen')}. Bis sie erfüllt ist, gibt es nur 50 % XP.</div>${ico('chev', 'chev')}</div>`
      : d.flags.questsDone ? `<div class="sysmsg ok"><span class="bang">${ico('check', 's')}</span><div class="grow">Tagesquest abgeschlossen. Belohnung erhalten.</div></div>`
      : d.flags.rest ? `<div class="sysmsg"><span class="bang">${ico('rest', 's')}</span><div class="grow">Ruhetag aktiv – heute keine Strafe.</div></div>`
      : `<div class="sysmsg"><span class="bang">!</span><div class="grow">${open.length === 1 ? `Noch eine Tagesquest offen: ${esc(open[0].name)}.` : `Noch ${open.length} Tagesquests offen.`} <span class="sub">${left()}</span></div></div>`;
    const titles = has('Titles') ? Titles.owned() : [];
    return `<section class="sys-window hero d2-status">
      <div class="win-title">STATUS</div>
      <div class="row top">
        ${lvRing(P.xp, need, P.level)}
        <div class="grow">
          <div class="row pc" data-a="profile">${cloud ? Cloud.avatar(Cloud.myAvatar(), P.name, 42, 'glow' + (has('Review') ? Review.roleCls(Cloud.user && Cloud.user.id) : '')) : ''}<div class="grow"><div class="name">${esc(P.name || 'Spieler')}</div>
            <div class="ttl"${rar ? ` style="color:${rar.c}"` : ''}>${first ? '<span class="t-one">I.</span>' : ''}${esc(P.title || 'Kein Titel')}</div></div></div>
          ${motto ? `<div class="motto">„${esc(motto)}“</div>` : ''}
          <div class="exp">${fmt(P.xp)} / ${fmt(need)} EXP</div>
          <span class="xp">${ico('xp', 's')}+${fmt(xpToday())} heute</span>
        </div>
      </div>
      <div class="stats4">
        <div data-a="goQuests">${ico('flame')}<b>${S.stats.streak}</b><span>Serie</span></div>
        <div data-a="goDungeon">${ico('tower')}<b>${tw || '–'}</b><span>Turm</span></div>
        <div data-a="goRang">${ico('globe')}<b>${pl ? '#' + pl.global : '–'}</b><span>Global</span></div>
        <div data-a="goGuild">${ico('crown')}<b>${pl && pl.inGuild ? '#' + pl.inGuild : '–'}</b><span>Gilde</span></div>
      </div>
    </section>
    <section class="sys-window d2-attrs" data-a="attrInfo">
      ${STAT_ORDER.map(k => `<div class="attr">${ico(STAT_IC[k])}<span>${cap(STAT_NAMES[k])}</span><b>${Math.floor(st[k] || 10)}</b></div>`).join('')}
    </section>
    ${has('Review') ? Review.statusCard() : ''}${backupReminder()}
    <section class="sys-window d2-msg">${sys}</section>
    <div class="d2-h"><span>TAGESQUESTS</span><b>${nDone} / ${core.length}</b></div>
    <section class="sys-window list qlist">${core.map(q => questRow(q, m)).join('')}</section>
    ${has('Raid') ? Raid.mini(false) : ''}
    <section class="sys-window list">
      ${extraBox(extra, m, eDone, false)}
      <div class="acc li" data-a="titlesOpen"><span class="tile">${ico('medal')}</span><div class="grow"><div class="qn">Titel</div><div class="qp">${titles.length} freigeschaltet · ${esc(P.title || 'kein Titel ausgerüstet')}</div></div>${ico('chev', 'chev')}</div>
      ${has('Finance') ? `<details class="acc"><summary><span class="tile">${ico('vault')}</span><div class="grow"><div class="qn">Schatzkammer</div><div class="qp">${(S.finance && S.finance.goals && S.finance.goals.length) ? `${S.finance.goals.length} Sparziel${S.finance.goals.length === 1 ? '' : 'e'}` : 'Noch kein Sparziel'}</div></div>${ico('chev', 'chev')}</summary><div class="body nest">${Finance.html()}</div></details>` : ''}
    </section>
    <div class="row d2-foot"><button class="btn music grow" data-a="music">${ico('music', 's')} KAMPFMUSIK</button><button class="btn sm ghost" data-a="musicEdit" aria-label="Eigene Playlist">${ico('edit', 's')}</button></div>`;
  }

  /* ---------------- Quests ---------------- */
  function quests() {
    const { core, extra, m, nDone, eDone } = questLists(), d = day();
    const xpDone = core.filter(q => questProg(q) >= q.target).reduce((s, q) => s + (m[q.id] || 0), 0), xpAll = core.reduce((s, q) => s + (m[q.id] || 0), 0);
    return `<section class="sys-window hero">
      <div class="win-title">TÄGLICHE QUEST</div>
      <div class="row"><div class="grow"><div class="qn">Vorbereitung, um stärker zu werden</div><div class="qp">${nDone} von ${core.length} erledigt · <span id="timer">${hms(msToMidnight())}</span></div></div><span class="xp">${ico('xp', 's')}${xpDone} / ${xpAll}</span></div>
      <div class="bar green" style="margin-top:12px"><i style="width:${core.length ? nDone / core.length * 100 : 0}%"></i></div>
      ${d.flags.rest ? '<p class="center" style="color:var(--cyan);margin:10px 0 0">Ruhetag aktiv – heute keine Strafe.</p>' : ''}
      ${d.flags.questsDone ? '<p class="center" style="color:var(--green);font-weight:700;margin:10px 0 0">QUEST ABGESCHLOSSEN · Belohnung erhalten</p>' : '<p class="warn" style="margin:10px 0 0">Wird die tägliche Quest nicht abgeschlossen, folgt die Strafzone.</p>'}
    </section>
    <section class="sys-window list qlist">${core.map(q => questRow(q, m)).join('')}</section>
    ${extra.length ? `<section class="sys-window list">${extraBox(extra, m, eDone, true)}</section>` : ''}
    <div class="row">
      <button class="btn ghost grow" data-a="restDay" ${d.flags.rest || d.flags.questsDone ? 'disabled' : ''}>${ico('rest', 's')} Ruhetag (1×/Woche)</button>
      <button class="btn ghost" data-a="settingsQuests">${ico('edit', 's')} Quests</button>
    </div>
    <p class="sub center">Haken links = erledigt. Mit + und − trägst du Teilmengen ein. Übungen im Dungeon mit gleichem Namen zählen automatisch.</p>`;
  }

  /* ---------------- Menü (Zahnrad) ---------------- */
  A.d2Menu = () => openModal(`<div class="win-title">MENÜ</div>
    <div class="d2-menu">
      <button class="btn ghost" data-a="settings">${ico('gear', 's')} Einstellungen</button>
      <button class="btn ghost" data-a="d2Log">${ico('log', 's')} Log</button>
      <button class="btn ghost" data-a="backup">${ico('save', 's')} Backup</button>
    </div>
    <div class="d2-h" style="margin:18px 0 10px"><span>DESIGN</span></div>
    <div class="seg"><button class="${on() ? 'on' : ''}" data-a="d2Design" data-v="v2">Neu</button><button class="${on() ? '' : 'on'}" data-a="d2Design" data-v="classic">Klassisch</button></div>
    <p class="sub center" style="font-size:13px">Gilt nur für dieses Konto. Du kannst jederzeit zurückwechseln.</p>
    <button class="btn primary block mt" data-a="close">Schließen</button>`);
  // Haken: abhaken setzt die Menge aufs Ziel; erneut tippen stellt die Menge von vorher wieder her (sonst 0).
  // Bereits vergebene XP bleiben – wie beim Zurückzählen mit „−“ in der klassischen Ansicht.
  A.d2Tick = ({ id }) => {
    const q = questList().find(x => x.id === id); if (!q || (q.auto && q.auto !== 'water')) return;
    const d = day(), water = q.auto === 'water', goal = water ? Math.round(S.settings.waterGoal * 1000) : q.target;
    const cur = water ? (d.water || 0) : (d.q[id] || 0);
    d.prev = d.prev || {};
    if (questProg(q) < q.target) {                       // abhaken
      d.prev[id] = cur;
      if (water) { waterAdd(goal - cur); return; }
      d.q[id] = goal;
    } else {                                             // Haken entfernen
      const p = d.prev[id] || 0, back = p < goal ? p : 0;
      if (water) d.water = back; else d.q[id] = back;
      delete d.prev[id];
    }
    evaluateQuests(); save(); render();
  };
  // Push / Support / Duell: erst Aktion wählen, dann Mitstreiter
  const PICK = { push: ['PUSH', 'Wen willst du anfeuern?', 'guildPush'], support: ['SUPPORT', 'Wen unterstützt du? Deine Wiederholungen zählen bei ihm zur Hälfte.', 'guildSupport'], duel: ['DUELL', 'Wen forderst du heraus?', 'duelNew'] };
  A.d2Pick = ({ v }) => {
    const p = PICK[v]; if (!p || !has('Cloud') || !Cloud.user) return;
    const ms = (Cloud.members || []).filter(g => g.id !== Cloud.user.id);
    if (!ms.length) { toast('Noch keine Mitstreiter in der Gilde.'); return; }
    openModal(`<div class="win-title">${p[0]}</div><p class="sub" style="margin:0 0 10px">${p[1]}</p>
      <div class="d2-pick">${ms.map(g => `<button class="pick-row" data-a="d2PickGo" data-v="${v}" data-id="${esc(g.id)}">${Cloud.avatar(g.avatar_url, g.name, 36, has('Review') && Review.roleCls ? Review.roleCls(g.id) : '')}<span class="grow">${esc(g.name)}${has('Review') ? Review.tag(g.id) : ''}</span><span class="qp">LV ${g.level}</span></button>`).join('')}</div>
      <button class="btn ghost mt" data-a="close" style="width:100%">Abbrechen</button>`);
  };
  A.d2PickGo = ({ v, id }) => { const p = PICK[v]; if (!p || !A[p[2]]) return; closeModal(); A[p[2]]({ id }); };
  A.d2Log = () => { closeModal(); tab = 'log'; render(); window.scrollTo(0, 0); };
  A.d2Design = ({ v }) => { S.settings.design = v === 'classic' ? 'classic' : 'v2'; save(); render(); A.d2Menu(); toast(v === 'classic' ? 'Klassisches Design aktiv' : 'Neues Design aktiv'); };
  A.goQuests = () => { tab = 'quests'; render(); window.scrollTo(0, 0); };
  A.goDungeon = () => { tab = 'dungeon'; render(); window.scrollTo(0, 0); };
  A.goRang = () => { tab = 'rang'; render(); window.scrollTo(0, 0); };

  /* ---------------- Tab-Leiste: eigene Icons ---------------- */
  const TAB_IC = { status: 'status', quests: 'quests', dungeon: 'dungeon', food: 'supply', gilde: 'guild', rang: 'trophy', log: 'log' };
  const orig = {};
  function tabIcons() {
    document.querySelectorAll('.tabbar button[data-tab]').forEach(b => {
      const svg = b.querySelector('svg'); if (!svg) return;
      const t = b.dataset.tab; if (!(t in orig)) orig[t] = svg.outerHTML;
      const want = on() ? `<svg class="ic" viewBox="0 0 24 24"><use href="#i-${TAB_IC[t]}"/></svg>` : orig[t];
      if (svg.outerHTML !== want) svg.outerHTML = want;
    });
  }
  // Emojis am Anfang von Fenster-Titeln, Knöpfen und Zwischenüberschriften entfernen (nur Design 2, keine Nutzertexte)
  const EMO = /^[\s‍️]*(?:\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*\s*)+/u;
  function stripEmoji(root) {
    root.querySelectorAll('.win-title, .btn, .raid-h, .seg button, summary b, .tabbar span').forEach(el => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) { if (n.nodeValue.trim()) { const v = n.nodeValue.replace(EMO, ''); if (v !== n.nodeValue && v.trim()) n.nodeValue = v; break; } }
    });
  }

  /* ---------------- Gilde: Tagesquests der Mitglieder ---------------- */
  let board = {}, boardAt = 0, boardLoading = false;
  function loadBoard(forModal) {
    if (boardLoading || Date.now() - boardAt < 60000 || !has('Cloud') || !Cloud.user || !Cloud.sb) return;
    boardLoading = true; boardAt = Date.now();
    Cloud.sb.rpc('guild_board').then(({ data, error }) => {
      boardLoading = false; if (error || !Array.isArray(data)) return;
      board = {}; data.forEach(x => { board[x.user_id] = x.board || fromRaw(x.raw); });
      // Profil offen? Dann Tabelle darin aktualisieren
      const t = document.querySelector('#modalBody .qtab'), id = t && t.dataset.id;
      if (forModal && t && id) t.outerHTML = boardTable(id);
    }, () => { boardLoading = false; });
  }
  // Ältere App-Version: Liste aus dem Spielstand-Auszug ableiten (gleiche Pflicht-Quest-Auswahl wie questSplit)
  function fromRaw(r) {
    if (!r || !Array.isArray(r.quests)) return [];
    const S0 = S, fl = r.flags || {};
    let core = [];
    try {
      S = { ...S0, settings: { ...S0.settings, quests: r.quests, protein: +r.protein || S0.settings.protein, waterGoal: +r.waterGoal || S0.settings.waterGoal, extraMode: !!r.extraMode } };
      core = questSplit().core;
    } catch { core = []; } finally { S = S0; }
    return core.slice(0, 12).map(q => {
      const done = !!fl['q_' + q.id];
      const p = q.auto === 'water' ? (+r.water || 0) / 1000 : q.auto === 'dungeon' ? +r.dungeons || 0 : q.auto === 'protein' ? (done ? +q.target : 0) : +((r.q || {})[q.id]) || 0;
      return { n: String(q.name || ''), p, t: +q.target || 1, d: done };
    });
  }

  // Kleine Detail-Tabelle im Mitglieder-Profil: heutige Tagesquests mit Stand
  function boardTable(id) {
    let list = board[id];
    if (has('Cloud') && Cloud.user && id === Cloud.user.id) { const k = today(), dd = S.days[k]; list = dd && dd.flags.rest ? [] : questSplit().core.map(q => ({ n: q.name, p: questProg(q, k), t: q.target, d: !!(dd && dd.flags['q_' + q.id]) })); }
    else if (!(id in board)) { boardAt = 0; loadBoard(true); }
    const done = (list || []).filter(q => q.d).length;
    return `<div class="qtab" data-id="${esc(id)}"><div class="qtab-h"><span>TAGESQUESTS HEUTE</span>${list && list.length ? `<b>${done}/${list.length}</b>` : ''}</div>
      ${list && list.length ? `<table>${list.map(q => {
        const pc = Math.max(0, Math.min(100, Math.round((+q.p || 0) / (+q.t || 1) * 100)));
        return `<tr class="${q.d ? 'ok' : ''}"><td>${esc(q.n)}</td><td class="qbar"><i style="width:${q.d ? 100 : pc}%"></i></td><td class="num">${q.d ? '✓' : fmt(+q.p || 0, 1) + ' / ' + fmt(+q.t || 0, 1)}</td></tr>`;
      }).join('')}</table>` : '<p class="sub" style="margin:4px 0;font-size:12px">Heute noch nichts gemeldet.</p>'}</div>`;
  }

  /* ---------------- Dungeon ---------------- */
  const TYPE_IC = { gym: 'barbell', bodyweight: 'body', cardio: 'run', sport: 'swords' };
  function dungeon() {
    const dr = S.draft;
    const prs = Object.values(S.prs).filter(p => p.bossDate).sort((a, b) => b.bossDate - a.bossDate).slice(0, 8);
    const ws = S.workouts.slice(0, 20);
    return (typeof Tower !== 'undefined' ? (Tower.d2Card ? Tower.d2Card() : Tower.card()) : '') + `
    ${dr ? `<section class="sys-window"><div class="d2-h"><span>LAUFENDER DUNGEON</span></div>
      <div class="li"><span class="tile">${ico(TYPE_IC[dr.type] || 'dungeon')}</span><div class="grow"><div class="qn">${esc(dr.name)}</div><div class="qp">seit ${Math.round((Date.now() - dr.start) / 60000)} Min.</div></div></div>
      <div class="row mt"><button class="btn ghost grow" data-a="draftDiscard">Abbrechen</button><button class="btn primary grow" data-a="draftOpen">Fortsetzen</button></div></section>` : ''}
    <div class="d2-h"><span>TRAINING EINTRAGEN</span></div>
    <section class="sys-window list">${Object.entries(TYPES).map(([k, t]) => `<div class="li" data-a="newWorkout" data-type="${k}"><span class="tile">${ico(TYPE_IC[k] || 'dungeon')}</span><div class="grow"><div class="qn">${esc(t.label)}</div><div class="qp">${esc(t.desc)}</div></div>${ico('chev', 'chev')}</div>`).join('')}</section>
    <details class="acc sys-window"><summary><span class="tile">${ico('crown')}</span><div class="grow"><div class="qn">Besiegte Bosse</div><div class="qp">${prs.length ? prs.length + ' persönliche Rekorde' : 'Schlage einen Rekord, um einen Boss zu besiegen'}</div></div>${ico('chev', 'chev')}</summary>
      ${prs.map(p => `<div class="li"><div class="grow"><div class="qn">${esc(p.name)}</div><div class="qp">${p.metric === 'e1rm' ? `${fmt(p.w, 1)} kg × ${p.r} · e1RM ${fmt(p.value, 1)} kg` : `${p.r} Wdh.`}</div></div><span class="qp">${deDate(dk(new Date(p.bossDate)))}</span></div>`).join('')}</details>
    <div class="d2-h"><span>LETZTE DUNGEONS</span><b>${S.workouts.length}</b></div>
    <section class="sys-window list">${ws.map(w => `<div class="li d2-w"><span class="tile">${ico(TYPE_IC[w.type] || 'dungeon')}</span><div class="grow">
        <div class="qn">${esc(w.name)}</div>
        <div class="qp">${deDate(w.date)} · ${w.duration} Min. · ${INT_LABEL[w.intensity]} · Rang ${dungeonRank(w.xp)}${w.distance ? ` · ${fmt(w.distance, 2)} km` : ''}${w.bosses?.length ? ` · ${w.bosses.length} Boss` : ''}</div>
        ${w.exercises?.length ? `<div class="qp">${w.exercises.map(e => `${esc(e.name)} ${e.sets.length}×`).join(' · ')}</div>` : ''}
        ${typeof Review !== 'undefined' ? Review.badge(w) : ''}</div>
        <div class="right"><span class="xp">${w.review && w.review.status === 'pending' ? 'prüft' : '+' + w.xp + ' XP'}</span><button class="d2-del" data-a="delWorkout" data-id="${w.id}" aria-label="Löschen">${ico('close', 's')}</button></div></div>`).join('')
      || '<p class="sub center" style="margin:6px 0">Noch kein Training eingetragen.<br>Dein erstes Dungeon bringt XP und einen Titel.</p>'}</section>`;
  }

  /* ---------------- Einhängen ---------------- */
  const _vStatus = vStatus, _vQuests = vQuests, _vDungeon = vDungeon, _render = render;
  vDungeon = () => on() ? dungeon() : _vDungeon();
  vStatus = () => on() ? status() : _vStatus();
  vQuests = () => on() && !S.penalty ? quests() : _vQuests();   // Strafzone: bewährte Ansicht mit Strafwahl und Timer
  // Aufklapper (Zusatzquests, Raid-Details, Mitglieder …) behalten ihren Zustand,
  // auch wenn die Ansicht nach einer Eingabe neu gezeichnet wird
  const accState = new Map();
  const accKeys = () => [...document.querySelectorAll('#view details')].map((d, i) => [typeof tab !== 'undefined' ? tab : '', d.className, i].join('|'));
  // Zustand beim Auf-/Zuklappen merken (toggle-Event bubbelt nicht → capture)
  document.addEventListener('toggle', e => {
    const d = e.target; if (!(d instanceof HTMLDetailsElement) || !d.closest('#view')) return;
    const all = [...document.querySelectorAll('#view details')], i = all.indexOf(d);
    if (i >= 0) accState.set(accKeys()[i], d.open);
  }, true);
  render = function () {
    document.body.classList.toggle('d2', on());
    _render.apply(this, arguments);
    const after = [...document.querySelectorAll('#view details')], keys1 = accKeys();
    after.forEach((d, i) => { if (accState.has(keys1[i])) d.open = accState.get(keys1[i]); });
    tabIcons();
    if (on()) stripEmoji(document.getElementById('view'));
  };
  document.body.classList.toggle('d2', on());
  return { on, ico, boardTable, loadBoard };
})();
