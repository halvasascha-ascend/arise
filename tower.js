'use strict';
/* ============================================================
   ARISE · ZENIT – Der Turm der 100 Welten  (Ausbaustufe 1: Welten 1–50)
   Farm-Dungeon unter „Dungeon“: jede Welt ist eine feste Aufgabe (nur Körpergewicht, Gehen, Laufen).
   - Pro Tag genau EIN Lauf (neue Welt oder Wiederholung). Wer betritt, hat seinen Versuch verbraucht.
   - Die Aufgabe einer Welt bleibt verborgen, bis man das Tor öffnet.
   - Erste erfolgreiche Runde schaltet die nächste Welt frei.
   - Zeitlimit: drüber = halbe XP. Goldene Welt des Tages: doppelte XP.
   - In der Strafzone ist der Turm versiegelt.
   - Bosse (jede 10. Welt) zählen über das Tageslimit hinaus und schalten einen Titel frei.
   - Kein Raid-Schaden, zählt nicht für Tagesquests, Attribute wachsen mit.
   ============================================================ */
const Tower = (() => {
  const OPEN = 50;            // aktuell gebaute Welten
  const REALMS = [
    { ico: '🪨', name: 'Steinkeller', focus: 'Grundlagen', c: '#9aa3b5' },
    { ico: '🔥', name: 'Glutschmiede', focus: 'Kraft', c: '#ff7a2f' },
    { ico: '🌊', name: 'Sturmküste', focus: 'Ausdauer', c: '#3fb6ff' },
    { ico: '❄️', name: 'Frostgipfel', focus: 'Härte', c: '#bfe9ff' },
    { ico: '🌿', name: 'Dornenwald', focus: 'Elite', c: '#4fd17a' },
    { ico: '🏜️', name: 'Aschewüste', focus: 'Langstrecke', c: '#e0b36a' },
    { ico: '⚡', name: 'Donnerfeste', focus: 'Explosivkraft', c: '#ffe14d' },
    { ico: '🩸', name: 'Blutmond-Arena', focus: 'Volumen', c: '#ff3b5c' },
    { ico: '🌌', name: 'Sternenabgrund', focus: 'Skills', c: '#8f7bff' },
    { ico: '🌑', name: 'Schattenthron', focus: 'Finale', c: '#b06bff' },
  ];
  // [Teile, Limit in Min. (0 = bis 24 Uhr), XP, Art (k = Kraft, a = Ausdauer), Boss-Name]
  const W = [
    null,
    [['20 Liegestütze (Knie erlaubt)'], 5, 10, 'k'],
    [['40 Kniebeugen'], 5, 12, 'k'],
    [['2 km gehen oder laufen'], 25, 14, 'a'],
    [['30 Sit-ups'], 5, 16, 'k'],
    [['20 Liegestütze', '40 Kniebeugen', '30 Sit-ups'], 12, 27, 'k'],
    [['1 Min. Plank'], 3, 20, 'k'],
    [['30 Ausfallschritte'], 6, 22, 'k'],
    [['20 Burpees'], 6, 24, 'a'],
    [['2 km laufen'], 15, 26, 'a'],
    [['50 Liegestütze', '100 Kniebeugen', '3 km laufen'], 45, 70, 'k', 'Steingolem'],
    [['40 Liegestütze'], 8, 30, 'k'],
    [['30 Stuhl-Dips'], 6, 32, 'k'],
    [['60 Ausfallschritte'], 10, 34, 'k'],
    [['20 Diamant-Liegestütze'], 6, 36, 'k'],
    [['40 Liegestütze', '30 Stuhl-Dips', '50 Jump-Squats'], 18, 57, 'k'],
    [['2 Min. Wandsitzen'], 4, 40, 'k'],
    [['20 Bulgarische Kniebeugen je Bein (Stuhl)'], 10, 42, 'k'],
    [['15 Pike-Liegestütze'], 6, 44, 'k'],
    [['100 Kniebeugen'], 10, 46, 'k'],
    [['100 Liegestütze', '50 Stuhl-Dips', '100 Ausfallschritte'], 40, 120, 'k', 'Schmiedemeister'],
    [['3 km laufen'], 20, 50, 'a'],
    [['100 Hampelmänner', '50 Mountain Climbers'], 8, 52, 'a'],
    [['15 Min. Treppensteigen'], 20, 54, 'a'],
    [['50 Burpees'], 12, 56, 'a'],
    [['4 km laufen', '30 Burpees'], 35, 87, 'a'],
    [['10× 30 Sek. Sprint / 30 Sek. Gehen'], 15, 60, 'a'],
    [['5 km laufen'], 35, 62, 'a'],
    [['3 Min. Plank (Pausen erlaubt)'], 6, 64, 'k'],
    [['100 Mountain Climbers', '50 Jump-Squats'], 10, 66, 'a'],
    [['7 km laufen'], 55, 170, 'a', 'Sturmrufer'],
    [['60 Liegestütze in max. 3 Sätzen'], 8, 70, 'k'],
    [['10 Pistol Squats je Bein (Festhalten erlaubt)'], 10, 72, 'k'],
    [['100 Burpees'], 20, 74, 'a'],
    [['2 Min. Hollow Hold (Pausen erlaubt)'], 5, 76, 'k'],
    [['Runde 1: 10 Burpees · 20 Liegestütze · 30 Sit-ups · 40 Kniebeugen · 50 Hampelmänner', 'Runde 2: 10 Burpees · 20 Liegestütze · 30 Sit-ups · 40 Kniebeugen · 50 Hampelmänner'], 30, 117, 'a'],
    [['20 Archer-Liegestütze'], 8, 80, 'k'],
    [['4 Min. Wandsitzen (Pausen erlaubt)'], 7, 82, 'k'],
    [['6 km laufen'], 40, 84, 'a'],
    [['200 Kniebeugen'], 15, 86, 'k'],
    [['2 km laufen', '100 Liegestütze', '200 Kniebeugen', '100 Sit-ups', '2 km laufen'], 75, 220, 'k', 'Frostkönig'],
    [['100 Liegestütze'], 10, 92, 'k'],
    [['10 km laufen'], 70, 94, 'a'],
    [['150 Burpees'], 30, 96, 'a'],
    [['2 Min. Handstand an der Wand (Pausen erlaubt)'], 6, 98, 'k'],
    [['Runde 1: 1 km laufen · 50 Liegestütze · 50 Jump-Squats', 'Runde 2: 1 km laufen · 50 Liegestütze · 50 Jump-Squats', 'Runde 3: 1 km laufen · 50 Liegestütze · 50 Jump-Squats'], 50, 150, 'a'],
    [['20 Pistol Squats je Bein'], 12, 102, 'k'],
    [['300 Kniebeugen'], 25, 104, 'k'],
    [['30 Pike-Liegestütze', '50 Stuhl-Dips'], 12, 106, 'k'],
    [['8 km laufen'], 50, 108, 'a'],
    [['10 km laufen', '200 Liegestütze', '300 Kniebeugen', '200 Sit-ups'], 0, 400, 'k', 'Dornenkönig'],
  ];
  const world = n => { const w = W[n]; return { n, parts: w[0], limit: w[1], xp: w[2], kind: w[3], boss: w[4] || null, guard: n % 5 === 0 && n % 10 !== 0, realm: REALMS[Math.floor((n - 1) / 10)] }; };
  const T = () => {
    S.tower = S.tower || {};
    const t = S.tower; t.max = t.max || 0; t.runs = t.runs || {}; t.best = t.best || {}; t.clears = t.clears || {};
    return t;
  };
  const unlocked = () => Math.min(OPEN, T().max + 1);
  // 1 Lauf pro Tag: t.used = Tag, an dem der Versuch verbraucht wurde (beim Betreten)
  const usedToday = () => T().used === today();
  const untilMidnight = () => { const d = new Date(); d.setHours(24, 0, 0, 0); return d - Date.now(); };
  // Goldene Welt: einmal pro Tag ausgelost und dann den ganzen Tag fest (auch wenn neue Welten frei werden)
  function golden() {
    const t = T();
    if (t.gold && t.gold.day === today()) return t.gold.n;
    const max = unlocked(); let h = 0;
    for (const c of today()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    t.gold = { day: today(), n: 1 + (h % max) };
    return t.gold.n;
  }
  const limitMs = (w, run) => w.limit ? w.limit * 60000 : (() => { const d = new Date(run.start); d.setHours(24, 0, 0, 0); return d - run.start; })();
  const label = w => w.boss ? `Boss „${w.boss}“` : w.guard ? 'Wächter' : 'Aufgabe';
  const limitTxt = w => w.limit ? `${w.limit} Min.` : 'bis 24 Uhr';
  const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return s >= 3600 ? hms(s * 1000) : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const preview = n => world(n).xp * (golden() === n ? 2 : 1);   // XP im Zeitlimit
  const hidden = '<span class="tw-hide">? ? ?</span>';
  // Nur das anstehende Tor (nächste noch nicht bezwungene Welt) zeigt seine Aufgabe
  const nextN = () => T().max < OPEN ? unlocked() : 0;
  const partsHtml = w => `<div class="tw-task"><span class="sub">Deine Aufgabe</span>${w.parts.map(p => `<div>⚔ ${esc(p)}</div>`).join('')}</div>`;

  /* ---------------- Strafzone versiegelt den Turm ---------------- */
  const sealed = () => !!S.penalty;
  const sealTxt = 'Solange du in der Strafzone bist, bleibt der Turm verschlossen. Erfülle zuerst deine Strafe.';
  function sealedCard() {
    return `<section class="sys-window tower sealed">
      <div class="win-title tower-t">🗼 ZENIT</div>
      <p class="center sub" style="margin:-6px 0 10px;letter-spacing:2px">DER TURM DER 100 WELTEN</p>
      <div class="tower-seal">⛓ VERSIEGELT ⛓</div>
      <p class="center" style="margin:8px 0 0">${sealTxt}</p>
      <button class="btn red block mt" data-a="goPenalty">⚠ Zur Strafzone</button>
    </section>`;
  }
  function sealedModal() {
    openModal(`<div class="win-title red">⛓ TURM VERSIEGELT</div>
      <p class="center">${sealTxt}</p>
      <div class="row mt"><button class="btn ghost grow" data-a="close">Schließen</button><button class="btn red grow" data-a="goPenalty">Zur Strafzone</button></div>`);
  }

  /* ---------------- Karte im Dungeon-Reiter ---------------- */
  function card() {
    const t = T(), run = t.run;
    if (run) return runCard(run);
    if (sealed()) return sealedCard();
    const next = world(unlocked()), g = golden();
    const realm = REALMS[Math.floor((Math.max(1, t.max) - 1) / 10)];
    const rest = usedToday();
    return `<section class="sys-window tower">
      <div class="win-title tower-t">🗼 ZENIT</div>
      <p class="center sub" style="margin:-6px 0 10px;letter-spacing:2px">DER TURM DER 100 WELTEN</p>
      <div class="tower-stat"><div><b>${t.max}</b><span>höchste Welt</span></div><div><b>${realm.ico}</b><span>${realm.name}</span></div><div><b class="gold">${g}</b><span>goldene Welt</span></div></div>
      ${bar(t.max, 100, 'tower-bar')}
      ${rest ? `<div class="tower-rest"><b>🔒 Die Tore sind geschlossen</b><span>Dein Versuch für heute ist verbraucht. Die Tore öffnen sich wieder in <b id="towRest">${hms(untilMidnight())}</b>.</span></div>`
        : t.max >= OPEN ? `<p class="sub center" style="margin:8px 0 0">Welt ${OPEN} bezwungen! Die Welten ${OPEN + 1}–100 öffnen sich bald.</p>`
        : `<div class="tower-next" style="--rc:${next.realm.c}"><span class="sub">Nächste Welt</span><b>Welt ${next.n} · ${next.realm.ico} ${label(next)}</b><span class="xp">${next.xp} XP</span>
          ${partsHtml(next)}
          <button class="btn tw-open tw-enter" data-a="towWorld" data-n="${next.n}">⚔ WELT ${next.n} BETRETEN</button></div>`}
      <div class="row mt"><button class="btn primary grow" data-a="towOpen">🗼 Turm ansehen</button>${t.max && !rest ? `<button class="btn gold grow" data-a="towWorld" data-n="${g}">★ Goldene Welt ${g}</button>` : ''}</div>
      ${rest ? '' : '<p class="sub center" style="font-size:12px;margin:8px 0 0">1 Versuch pro Tag · nur die Aufgabe des nächsten Tors ist sichtbar.</p>'}
    </section>`;
  }
  function runCard(run) {
    const w = world(run.n), el = Date.now() - run.start, lim = limitMs(w, run), over = el > lim;
    const all = run.done.every(Boolean) && !sealed();
    return `<section class="sys-window tower run">
      <div class="win-title tower-t">🗼 WELT ${w.n}</div>
      <p class="center sub" style="margin:-6px 0 8px">${w.realm.ico} ${w.realm.name} · ${label(w)}${golden() === w.n ? ' · <b class="gold">★ golden</b>' : ''}</p>
      <div class="tower-timer ${over ? 'over' : ''}"><span id="towT">${over ? '+' + mmss(el - lim) : mmss(lim - el)}</span><small id="towL">${over ? 'über dem Limit – halbe XP' : 'Zeit übrig'}</small></div>
      ${w.parts.map((p, i) => `<div class="tower-part ${run.done[i] ? 'on' : ''}" data-a="towPart" data-i="${i}"><span class="box">${run.done[i] ? '✔' : ''}</span><span>${esc(p)}</span></div>`).join('')}
      <div class="row mt"><button class="btn ghost grow" data-a="towAbort">Abbrechen</button><button class="btn ${all ? 'gold' : 'primary'} grow" data-a="towFinish" ${all ? '' : 'disabled'}>✔ Welt abschließen</button></div>
      ${sealed() ? '<p class="center" style="font-size:13px;color:var(--red);margin:8px 0 0">⛓ Strafzone! Der Turm ist versiegelt – abschließen erst, wenn du die Strafe erfüllt hast.</p>'
        : '<p class="sub center" style="font-size:12px;margin:8px 0 0">Hake jeden Teil ab, sobald er komplett erledigt ist.</p>'}
    </section>`;
  }

  /* ---------------- Turm-Übersicht (Welten nach Reich) ---------------- */
  A.towOpen = () => {
    if (sealed()) return sealedModal();
    const t = T(), u = unlocked(), g = golden();
    const realmIdx = Math.floor((Math.min(u, OPEN) - 1) / 10);
    let html = `<div class="win-title tower-t">🗼 ZENIT · TURM DER 100 WELTEN</div>
      <p class="sub center" style="font-size:13px;margin:0 0 8px">Ein Versuch pro Tag. Nur das nächste Tor verrät seine Aufgabe – alle anderen bleiben verborgen.</p>
      ${!usedToday() && !t.run && t.max < OPEN ? `<button class="btn tw-open tw-enter block" style="--rc:${world(u).realm.c}" data-a="towWorld" data-n="${u}">⚔ WELT ${u} BETRETEN</button>` : ''}`;
    REALMS.forEach((r, ri) => {
      const from = ri * 10 + 1, to = from + 9;
      const built = from <= OPEN;
      html += `<details class="tower-realm" ${ri === realmIdx ? 'open' : ''}><summary><span>${r.ico} ${r.name}</span><span class="sub">${built ? `Welt ${from}–${to} · ${r.focus}` : 'folgt bald'}</span></summary>`;
      if (built) for (let n = from; n <= to; n++) {
        const w = world(n), open = n <= u, done = n <= t.max;
        html += `<div class="tower-w ${open ? '' : 'locked'} ${w.boss ? 'boss' : w.guard ? 'guard' : ''} ${g === n ? 'golden' : ''}" ${open ? `data-a="towWorld" data-n="${n}"` : ''}>
          <span class="no">${n}</span><span class="grow">${w.boss ? '👑 ' + esc(w.boss) : w.guard ? '🛡 Wächter' : n === nextN() ? esc(w.parts.join(' + ')) : open ? 'Aufgabe' : hidden}</span>
          <span class="xp">${open ? (done ? '✔ ' : '') + w.xp + ' XP' : '🔒'}</span>${open && !usedToday() && !t.run ? '<span class="tw-go">⚔</span>' : ''}</div>`;
      }
      html += '</details>';
    });
    html += `<div class="tower-realm zenit"><span>👑 Der Zenit</span><span class="sub">Welt 100 · folgt</span></div>
      <button class="btn ghost block mt" data-a="close">Schließen</button>`;
    openModal(html);
  };

  /* ---------------- Einzelne Welt: das Tor ---------------- */
  A.towWorld = ({ n }) => {
    n = +n; if (!(n >= 1 && n <= unlocked())) return;
    if (sealed()) return sealedModal();
    const w = world(n), t = T(), xp = preview(n), best = t.best[n], gold = golden() === n, hard = w.limit === 0 || w.boss || n >= 40;
    const btn = t.run ? '<button class="btn primary grow" disabled>Läuft schon eine Welt</button>'
      : usedToday() ? `<button class="btn primary grow" disabled>🔒 Tore geschlossen (${hms(untilMidnight())})</button>`
      : `<button class="btn tw-open grow" data-a="towStart" data-n="${n}">⚔ Tor öffnen</button>`;
    openModal(`<div class="tw-gate${w.boss ? ' boss' : ''}${gold ? ' golden' : ''}" style="--rc:${w.realm.c}">
        <div class="tw-top"><span>${w.realm.ico} ${esc(w.realm.name.toUpperCase())}</span><span>${label(w).toUpperCase()}</span></div>
        <div class="tw-arch">
          <div class="tw-no">${n}</div>
          <div class="tw-word">WELT</div>
          ${w.boss ? `<div class="tw-boss">👑 ${esc(w.boss)}</div>` : ''}
          ${n === nextN() ? '<div class="tw-seal">👁 Anstehendes Tor</div>' : '<div class="tw-seal">🔒 Aufgabe verborgen</div>'}
        </div>
        ${n === nextN() ? partsHtml(w) : ''}
        ${gold ? '<div class="tw-gold">★ GOLDENE WELT · 2× XP</div>' : ''}
        <div class="tower-info">
          <div><span class="sub">Zeitlimit</span><b>${limitTxt(w)}</b></div>
          <div><span class="sub">XP</span><b class="gold">${xp}</b></div>
          <div><span class="sub">Bezwungen</span><b>${t.clears[n] || 0}×</b></div>
          <div><span class="sub">Bestzeit</span><b>${best ? mmss(best) : '—'}</b></div>
        </div>
        <p class="tw-warn">Nur <b>ein Versuch pro Tag</b>. Sobald du das Tor öffnest, läuft die Zeit. Abbrechen verbraucht den Versuch.${w.boss && t.max < n ? ' Boss-XP zählen über das Tageslimit hinaus.' : ''}</p>
        ${hard ? '<p class="tw-warn red">⚠ Harte Aufgabe: genug trinken, Pausen machen, bei Schmerzen abbrechen.</p>' : ''}
        ${w.boss && t.max >= n ? `<p class="sub center" style="font-size:12px">Titel „${esc(bossTitle(w.boss))}“ ist bereits deiner.</p>` : ''}
        <div class="row mt"><button class="btn ghost grow" data-a="close">Zurück</button>${btn}</div>
      </div>`);
  };
  A.towStart = ({ n }) => {
    n = +n; const t = T(); if (sealed()) return sealedModal(); if (t.run || usedToday() || n > unlocked()) return;
    const w = world(n);
    t.used = today();
    t.run = { n, start: Date.now(), done: w.parts.map(() => false) };
    closeModal(); tab = 'dungeon'; save(); render(); window.scrollTo(0, 0);
    gateIntro(w);
  };
  // Tor-Animation: Torflügel öffnen sich, dann wird die Aufgabe enthüllt
  function gateIntro(w) {
    const old = document.querySelector('.tw-intro'); if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'tw-intro' + (w.boss ? ' boss' : '');
    d.style.setProperty('--rc', w.realm.c);
    d.innerHTML = `<div class="tw-bg"></div><div class="tw-burst"></div>
      <div class="tw-door l"></div><div class="tw-door r"></div>
      <div class="tw-in">
        <div class="tw-sys">[ SYSTEM ] TOR GEÖFFNET</div>
        <div class="tw-ico">${w.boss ? '👑' : w.realm.ico}</div>
        <div class="tw-big">WELT ${w.n}</div>
        <div class="tw-realm">${esc(w.realm.name)} · ${w.boss ? esc('Boss „' + w.boss + '“') : label(w)}</div>
        <div class="tw-trial">DEINE AUFGABE</div>
        ${w.parts.map((p, i) => `<div class="tw-p" style="animation-delay:${2.1 + i * 0.35}s">${esc(p)}</div>`).join('')}
        <div class="tw-lim" style="animation-delay:${2.3 + w.parts.length * 0.35}s">⏱ ${limitTxt(w)} · die Zeit läuft</div>
        <button class="btn tw-open block" data-a="towGo" style="animation-delay:${2.5 + w.parts.length * 0.35}s">⚔ LOS!</button>
      </div>`;
    document.body.appendChild(d);
  }
  A.towGo = () => { const d = document.querySelector('.tw-intro'); if (d) d.remove(); };
  A.towPart = ({ i }) => { const r = T().run; if (!r) return; r.done[+i] = !r.done[+i]; save(); render(); };
  A.towAbort = () => confirmBox('Welt abbrechen?', 'Der Lauf zählt nicht und dein Versuch für heute ist verbraucht. Morgen öffnet sich der Turm wieder.', () => { delete T().run; save(); render(); }, 'red');
  A.towFinish = () => {
    const t = T(), r = t.run; if (sealed()) return sealedModal(); if (!r || !r.done.every(Boolean)) return;
    const w = world(r.n), ms = Date.now() - r.start, over = ms > limitMs(w, r);
    const first = r.n > t.max, gold = golden() === r.n;
    let xp = w.xp * (gold ? 2 : 1) * (over ? 0.5 : 1);
    xp = Math.max(1, Math.round(xp));
    delete t.run;
    t.clears[r.n] = (t.clears[r.n] || 0) + 1;
    const record = !over && (!t.best[r.n] || ms < t.best[r.n]);
    if (record) t.best[r.n] = ms;
    if (first) t.max = r.n;
    const got = gainXP(xp, `Turm · Welt ${r.n}${gold ? ' ★' : ''}${over ? ' (über Limit)' : ''}`, { noCap: !!w.boss });
    addStats(w.kind === 'a' ? 'cardio' : 'bodyweight', w.xp / 100);
    checkAchievements(); save(); render();
    openModal(`<div class="win-title" style="color:var(--gold)">[ SYSTEM ] WELT ${r.n} ${w.boss ? 'BEZWUNGEN' : 'GESCHAFFT'}</div>
      ${w.boss && first ? `<p class="center" style="font-size:22px;font-weight:700;color:var(--gold)">👑 ${esc(w.boss)} besiegt!</p><p class="center">Neuer Titel: <b class="gold">${esc(bossTitle(w.boss))}</b></p>` : ''}
      <p class="center" style="font-size:28px;font-weight:700;color:var(--gold);margin:6px 0">+${got} XP</p>
      <p class="center sub">Zeit: ${mmss(ms)}${record ? ' · <b class="gold">neue Bestzeit!</b>' : ''}${over ? ' · über dem Limit' : ''}</p>
      ${first && r.n < OPEN ? `<p class="center">🔓 Welt ${r.n + 1} ist jetzt frei – ihr Tor öffnet sich morgen.</p>` : '<p class="center sub">Die Tore sind bis Mitternacht geschlossen.</p>'}
      ${first && r.n === OPEN ? `<p class="center">Du hast die erste Hälfte des Turms bezwungen. Die Welten ${OPEN + 1}–100 folgen.</p>` : ''}
      <div class="row mt"><button class="btn primary block" data-a="close">Weiter</button></div>`);
  };

  const bossTitle = b => `Bezwinger: ${b}`;
  // Titel für die Bosse (laufen über die normalen Titel/Erfolge)
  for (let n = 10; n <= OPEN; n += 10) {
    const b = W[n][4];
    ACHIEVEMENTS.push({ id: 'tower' + n, col: 'tower', rar: n >= 50 ? 'legendary' : n >= 30 ? 'epic' : 'rare', title: bossTitle(b), desc: `Welt ${n} im Turm (Boss „${b}“) bezwungen`, val: s => (s.tower && s.tower.max) || 0, n, test: s => !!(s.tower && s.tower.max >= n) });
  }

  // Timer im laufenden Lauf
  setInterval(() => {
    const rest = document.getElementById('towRest');
    if (rest) { const ms = untilMidnight(); if (S.tower && S.tower.used !== today()) render(); else rest.textContent = hms(ms); }
    const el = document.getElementById('towT'), r = S.tower && S.tower.run; if (!el || !r) return;
    const w = world(r.n), e = Date.now() - r.start, lim = limitMs(w, r), over = e > lim;
    el.textContent = over ? '+' + mmss(e - lim) : mmss(lim - e);
    const box = el.parentElement; if (over && !box.classList.contains('over')) { box.classList.add('over'); document.getElementById('towL').textContent = 'über dem Limit – halbe XP'; }
  }, 1000);

  /* ---------------- Turmfortschritt im Status ---------------- */
  function statusRow() {
    const t = T(), realm = REALMS[Math.floor((Math.max(1, t.max) - 1) / 10)];
    const st = t.run ? ['run', '⚔ Welt ' + t.run.n + ' läuft'] : sealed() ? ['seal', '⛓ versiegelt'] : usedToday() ? ['shut', '🔒 Tore geschlossen'] : ['open', '✦ Tor offen'];
    return `<div class="tower-status" data-a="towHome" style="--rc:${realm.c}">
      <div class="row between"><b>🗼 ZENIT</b><span class="tws ${st[0]}">${st[1]}</span></div>
      <div class="row between sub"><span>${realm.ico} ${realm.name}</span><span>Welt <b>${t.max}</b> / 100</span></div>
      ${bar(t.max, 100, 'tower-bar')}
    </div>`;
  }
  A.towHome = () => { tab = 'dungeon'; render(); window.scrollTo(0, 0); };

  // Design 2: Turm-Karte wie im Prototyp (läuft eine Welt oder ist der Turm versiegelt, bleibt die bewährte Karte)
  function d2Card() {
    const t = T();
    if (t.run || sealed()) return card();
    const next = world(unlocked()), g = golden(), rest = usedToday(), done = t.max >= OPEN;
    const ic = n => `<svg class="ic s" viewBox="0 0 24 24"><use href="#i-${n}"/></svg>`;
    return `<section class="sys-window hero zenit">
      <svg class="art" viewBox="0 0 336 180" aria-hidden="true">
        <g fill="#7fe3ff" opacity=".5"><circle cx="40" cy="30" r="1"/><circle cx="290" cy="22" r="1.2"/><circle cx="250" cy="60" r=".8"/><circle cx="70" cy="80" r=".8"/><circle cx="300" cy="100" r="1"/><circle cx="25" cy="120" r=".9"/></g>
        <ellipse cx="168" cy="170" rx="120" ry="16" fill="url(#g-halo)"/>
        <path d="M40 180 L95 138 L128 158 L168 122 L208 158 L241 138 L296 180Z" fill="#0b1836"/>
        <g transform="translate(168 0)">
          <path d="M-8 16 L0 4 L8 16Z" fill="url(#g-blue)" filter="url(#f-glow)"/>
          <path d="M-14 16 H14 L18 172 H-18Z" fill="url(#g-tower)" stroke="#2f7dff" stroke-opacity=".6"/>
          <g stroke="#2f7dff" stroke-opacity=".35"><path d="M-14.6 40H14.6M-15.2 62H15.2M-15.8 84H15.8M-16.4 106H16.4M-17 128H17M-17.6 150H17.6"/></g>
          <g fill="#1d3570"><rect x="-4" y="24" width="8" height="10" rx="4"/><rect x="-4" y="46" width="8" height="10" rx="4"/><rect x="-4" y="68" width="8" height="10" rx="4"/><rect x="-4" y="90" width="8" height="10" rx="4"/><rect x="-4" y="112" width="8" height="10" rx="4"/></g>
          <g fill="#3dffa8" opacity=".55"><rect x="-4" y="156" width="8" height="12" rx="4"/></g>
          <rect x="-4" y="134" width="8" height="10" rx="4" fill="#7fe3ff" filter="url(#f-glow)"/>
          <path d="M22 139 H50" stroke="#7fe3ff" stroke-width="1.5" stroke-dasharray="2 3"/>
          <text x="54" y="143" fill="#7fe3ff" font-family="Orbitron" font-size="10" letter-spacing="1.5">DU · WELT ${done ? t.max : next.n}</text>
        </g>
      </svg>
      <div class="txt">
        <div class="sub z-k">ZENIT · NÄCHSTES TOR</div>
        <div class="w">WELT ${next.n}</div>
        <div class="sub" style="margin:2px 0 4px">${esc(next.realm.name)} · ${label(next)}${g === next.n ? ' · golden' : ''}</div>
        ${done ? `<div class="z-task">Welt ${OPEN} bezwungen! Die Welten ${OPEN + 1}–100 öffnen sich bald.</div>`
          : `<div class="z-task">${next.parts.map(p => esc(p)).join('<br>')}</div>
        ${rest ? `<button class="btn ghost" disabled>${ic('lock')}Heute schon betreten</button>
        <div class="sub" style="margin-top:8px"><span class="xp">${next.xp} XP</span> · wieder offen in <b id="towRest">${hms(untilMidnight())}</b></div>`
          : `<button class="btn primary" data-a="towWorld" data-n="${next.n}">${ic('swords')}Welt ${next.n} betreten</button>
        <div class="sub" style="margin-top:8px"><span class="xp">${next.xp} XP</span> · 1 Versuch pro Tag</div>`}`}
      </div>
    </section>
    <section class="sys-window z-prog" data-a="towOpen"><span class="tile">${ic('tower')}</span><div class="grow"><div class="qn">${t.max} von 100 Welten</div>${bar(t.max, 100, 'tower-bar')}</div>${t.max && !rest ? `<button class="btn sm gold" data-a="towWorld" data-n="${g}">Goldene Welt ${g}</button>` : `<svg class="ic chev" viewBox="0 0 24 24"><use href="#i-chev"/></svg>`}</section>`;
  }
  return { card, d2Card, world, golden, unlocked, statusRow };
})();
