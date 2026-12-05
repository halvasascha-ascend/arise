'use strict';
/* ============================================================
   ARISE · ZENIT – Der Turm der 100 Welten  (Ausbaustufe 1: Welten 1–50)
   Farm-Dungeon unter „Dungeon“: jede Welt ist eine feste Prüfung (nur Körpergewicht, Gehen, Laufen).
   - Erste erfolgreiche Runde schaltet die nächste Welt frei, freie Welten beliebig oft farmen.
   - Farm-Bremse am selben Tag: 100 % / 50 % / ab dem 3. Lauf 25 %, 30 Min. Pause pro Welt.
   - Zeitlimit: drüber = halbe XP. Goldene Welt des Tages: doppelte XP.
   - Bosse (jede 10. Welt) zählen über das Tageslimit hinaus und schalten einen Titel frei.
   - Kein Raid-Schaden, zählt nicht für Tagesquests, Attribute wachsen mit.
   ============================================================ */
const Tower = (() => {
  const OPEN = 50;            // aktuell gebaute Welten
  const COOLDOWN = 30 * 60000;
  const FARM = [1, 0.5, 0.25];
  const REALMS = [
    { ico: '🪨', name: 'Steinkeller', focus: 'Grundlagen' },
    { ico: '🔥', name: 'Glutschmiede', focus: 'Kraft' },
    { ico: '🌊', name: 'Sturmküste', focus: 'Ausdauer' },
    { ico: '❄️', name: 'Frostgipfel', focus: 'Härte' },
    { ico: '🌿', name: 'Dornenwald', focus: 'Elite' },
    { ico: '🏜️', name: 'Aschewüste', focus: 'Langstrecke' },
    { ico: '⚡', name: 'Donnerfeste', focus: 'Explosivkraft' },
    { ico: '🩸', name: 'Blutmond-Arena', focus: 'Volumen' },
    { ico: '🌌', name: 'Sternenabgrund', focus: 'Skills' },
    { ico: '🌑', name: 'Schattenthron', focus: 'Finale' },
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
  const runsToday = n => { const r = T().runs[n]; return r && r.day === today() ? r.count : 0; };
  const cooldownLeft = n => { const r = T().runs[n]; return r && r.last ? Math.max(0, COOLDOWN - (Date.now() - r.last)) : 0; };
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
  const label = w => w.boss ? `Boss „${w.boss}“` : w.guard ? 'Wächter' : 'Prüfung';
  const limitTxt = w => w.limit ? `${w.limit} Min.` : 'bis 24 Uhr';
  const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return s >= 3600 ? hms(s * 1000) : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  function preview(n) {   // XP, die ein Lauf jetzt bringen würde (im Zeitlimit)
    const w = world(n); let xp = w.xp * FARM[Math.min(2, runsToday(n))];
    if (golden() === n) xp *= 2;
    return Math.round(xp);
  }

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
    return `<section class="sys-window tower">
      <div class="win-title tower-t">🗼 ZENIT</div>
      <p class="center sub" style="margin:-6px 0 10px;letter-spacing:2px">DER TURM DER 100 WELTEN</p>
      <div class="tower-stat"><div><b>${t.max}</b><span>höchste Welt</span></div><div><b>${realm.ico}</b><span>${realm.name}</span></div><div><b class="gold">${g}</b><span>goldene Welt</span></div></div>
      ${bar(t.max, 100, 'tower-bar')}
      ${t.max >= OPEN ? `<p class="sub center" style="margin:8px 0 0">Welt ${OPEN} bezwungen! Die Welten ${OPEN + 1}–100 öffnen sich bald.</p>`
        : `<div class="tower-next" data-a="towWorld" data-n="${next.n}"><span class="sub">Nächste Welt</span><b>Welt ${next.n} · ${esc(next.parts.length > 1 ? label(next) : next.parts[0])}</b><span class="xp">${next.xp} XP</span></div>`}
      <div class="row mt"><button class="btn primary grow" data-a="towOpen">🗼 Turm betreten</button>${t.max ? `<button class="btn gold grow" data-a="towWorld" data-n="${g}">★ Goldene Welt ${g}</button>` : ''}</div>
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
      <p class="sub center" style="font-size:13px;margin:0 0 8px">Erste Runde schaltet die nächste Welt frei. Freie Welten kannst du beliebig oft farmen.</p>`;
    REALMS.forEach((r, ri) => {
      const from = ri * 10 + 1, to = from + 9;
      const built = from <= OPEN;
      html += `<details class="tower-realm" ${ri === realmIdx ? 'open' : ''}><summary><span>${r.ico} ${r.name}</span><span class="sub">${built ? `Welt ${from}–${to} · ${r.focus}` : 'folgt bald'}</span></summary>`;
      if (built) for (let n = from; n <= to; n++) {
        const w = world(n), open = n <= u, done = n <= t.max;
        html += `<div class="tower-w ${open ? '' : 'locked'} ${w.boss ? 'boss' : w.guard ? 'guard' : ''} ${g === n ? 'golden' : ''}" ${open ? `data-a="towWorld" data-n="${n}"` : ''}>
          <span class="no">${n}</span><span class="grow">${esc(w.boss ? '👑 ' + w.boss : w.parts.length > 1 ? (w.guard ? '🛡 Wächter' : w.parts.join(' + ')) : w.parts[0])}</span>
          <span class="xp">${open ? (done ? '✔ ' : '') + w.xp + ' XP' : '🔒'}</span></div>`;
      }
      html += '</details>';
    });
    html += `<div class="tower-realm zenit"><span>👑 Der Zenit</span><span class="sub">Welt 100 · folgt</span></div>
      <button class="btn ghost block mt" data-a="close">Schließen</button>`;
    openModal(html);
  };

  /* ---------------- Einzelne Welt ---------------- */
  A.towWorld = ({ n }) => {
    n = +n; if (!(n >= 1 && n <= unlocked())) return;
    if (sealed()) return sealedModal();
    const w = world(n), t = T(), rt = runsToday(n), cd = cooldownLeft(n), xp = preview(n);
    const best = t.best[n];
    openModal(`<div class="win-title tower-t">🗼 WELT ${n}</div>
      <p class="center sub" style="margin:-4px 0 10px">${w.realm.ico} ${w.realm.name} · ${label(w)}${golden() === n ? ' · <b class="gold">★ goldene Welt (2× XP)</b>' : ''}</p>
      ${w.boss ? `<p class="center" style="font-size:20px;font-weight:700;color:var(--gold);margin:0 0 8px">👑 ${esc(w.boss)}</p>` : ''}
      ${w.parts.map(p => `<div class="tower-part static"><span class="box">•</span><span>${esc(p)}</span></div>`).join('')}
      <div class="tower-info">
        <div><span class="sub">Zeitlimit</span><b>${limitTxt(w)}</b></div>
        <div><span class="sub">XP jetzt</span><b class="gold">${xp}</b></div>
        <div><span class="sub">Heute</span><b>${rt}×</b></div>
        <div><span class="sub">Bestzeit</span><b>${best ? mmss(best) : '—'}</b></div>
      </div>
      <p class="sub" style="font-size:12px">${rt ? `Farm-Bremse: ${rt + 1}. Lauf heute = ${Math.round(FARM[Math.min(2, rt)] * 100)} % XP. ` : ''}Über dem Zeitlimit gibt es die halben XP.${w.boss ? ' Boss-XP zählen über das Tageslimit hinaus.' : ''}</p>
      ${w.limit === 0 || w.boss || n >= 40 ? '<p class="sub" style="font-size:12px;color:var(--red)">⚠ Harte Prüfung: genug trinken, Pausen machen, bei Schmerzen abbrechen.</p>' : ''}
      ${w.boss && t.max >= n ? `<p class="sub center" style="font-size:12px">Titel „${esc(bossTitle(w.boss))}“ ist bereits deiner.</p>` : ''}
      <div class="row mt"><button class="btn ghost grow" data-a="close">Zurück</button>
      ${T().run ? '<button class="btn primary grow" disabled>Läuft schon eine Welt</button>'
        : cd ? `<button class="btn primary grow" disabled>Pause: noch ${Math.ceil(cd / 60000)} Min.</button>`
        : `<button class="btn primary grow" data-a="towStart" data-n="${n}">⚔ Betreten</button>`}</div>`);
  };
  A.towStart = ({ n }) => {
    n = +n; const t = T(); if (sealed()) return sealedModal(); if (t.run || n > unlocked() || cooldownLeft(n)) return;
    const w = world(n);
    t.run = { n, start: Date.now(), done: w.parts.map(() => false) };
    closeModal(); tab = 'dungeon'; save(); render(); window.scrollTo(0, 0);
    toast(`🗼 Welt ${n} betreten – ${limitTxt(w)} laufen!`, 'gold');
  };
  A.towPart = ({ i }) => { const r = T().run; if (!r) return; r.done[+i] = !r.done[+i]; save(); render(); };
  A.towAbort = () => confirmBox('Welt abbrechen?', 'Der Lauf zählt nicht. Du kannst die Welt jederzeit neu betreten.', () => { delete T().run; save(); render(); }, 'red');
  A.towFinish = () => {
    const t = T(), r = t.run; if (sealed()) return sealedModal(); if (!r || !r.done.every(Boolean)) return;
    const w = world(r.n), ms = Date.now() - r.start, over = ms > limitMs(w, r);
    const rt = runsToday(r.n), first = r.n > t.max, gold = golden() === r.n;
    let xp = w.xp * FARM[Math.min(2, rt)] * (gold ? 2 : 1) * (over ? 0.5 : 1);
    xp = Math.max(1, Math.round(xp));
    delete t.run;
    t.runs[r.n] = { day: today(), count: rt + 1, last: Date.now() };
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
      ${first && r.n < OPEN ? `<p class="center">🔓 Welt ${r.n + 1} ist jetzt frei.</p>` : ''}
      ${first && r.n === OPEN ? `<p class="center">Du hast die erste Hälfte des Turms bezwungen. Die Welten ${OPEN + 1}–100 folgen.</p>` : ''}
      <div class="row mt">${first && r.n < OPEN ? `<button class="btn ghost grow" data-a="close">Später</button><button class="btn primary grow" data-a="towWorld" data-n="${r.n + 1}">Welt ${r.n + 1} ansehen</button>` : '<button class="btn primary block" data-a="close">Weiter</button>'}</div>`);
  };

  const bossTitle = b => `Bezwinger: ${b}`;
  // Titel für die Bosse (laufen über die normalen Titel/Erfolge)
  for (let n = 10; n <= OPEN; n += 10) {
    const b = W[n][4];
    ACHIEVEMENTS.push({ id: 'tower' + n, title: bossTitle(b), desc: `Welt ${n} im Turm (Boss „${b}“) bezwungen`, test: s => !!(s.tower && s.tower.max >= n) });
  }

  // Timer im laufenden Lauf
  setInterval(() => {
    const el = document.getElementById('towT'), r = S.tower && S.tower.run; if (!el || !r) return;
    const w = world(r.n), e = Date.now() - r.start, lim = limitMs(w, r), over = e > lim;
    el.textContent = over ? '+' + mmss(e - lim) : mmss(lim - e);
    const box = el.parentElement; if (over && !box.classList.contains('over')) { box.classList.add('over'); document.getElementById('towL').textContent = 'über dem Limit – halbe XP'; }
  }, 1000);

  return { card, world, golden, unlocked };
})();
