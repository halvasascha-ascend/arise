'use strict';
/* ============================================================
   ARISE · Prüfung auffälliger Einträge + Moderation
   - Krasse Auffälligkeiten (z. B. 9 Std. Laufen mit 0 km, 180 km/h) geben erst XP,
     wenn der Admin oder ein Mod sie freigibt.
   - Admin kann Mods hinzufügen und entfernen.
   Server: supabase/review.sql
   ============================================================ */
const Review = (() => {
  const sb = () => Cloud.sb, me = () => Cloud.user && Cloud.user.id;
  let role = null, roleAt = 0, queue = null, team = [], teamAt = 0;

  /* ---------------- Regeln ---------------- */
  function check(w, todayCount) {
    const r = [], n = norm(w.name || ''), min = +w.duration || 0, km = +w.distance || 0;
    const bike = /rad|bike|fahrrad|cycl|spinning/.test(n);
    const footy = /lauf|jogg|geh|walk|run|wander|spazier|sprint/.test(n);
    if (min > 300) r.push(`Dauer ${min} Min. (über 5 Std.)`);
    else if ((w.type === 'gym' || w.type === 'bodyweight') && min > 240) r.push(`Krafttraining ${min} Min. (über 4 Std.)`);
    if (w.type === 'cardio') {
      if (footy && !bike && km === 0 && min >= 45) r.push(`${min} Min. ${w.name} ohne Strecke (0 km)`);
      if (km > 0 && min > 0) {
        const kmh = km / min * 60, lim = bike ? 45 : 22;
        if (kmh > lim) r.push(`Tempo ${fmt(kmh, 1)} km/h (${km} km in ${min} Min.)`);
      }
      if (km > (bike ? 150 : 45)) r.push(`Strecke ${km} km`);
    }
    if (todayCount >= 8) r.push(`${todayCount + 1}. Dungeon heute`);
    return r;
  }

  /* ---------------- Spieler: Eintrag zurückhalten ---------------- */
  // Wird von finishWorkout aufgerufen. true = zurückgehalten (keine XP bis zur Freigabe).
  function hold(w, xp, reasons) {
    w.review = { status: 'pending', xp, reasons, sent: false };
    w.xp = 0;
    log(`⚠ ${w.name}: auffälliger Eintrag – XP erst nach Freigabe durch einen Moderator (${reasons.join(', ')})`, 'red');
    toast('⚠ Auffälliger Eintrag – wird von einem Moderator geprüft', 'red');
    send();
    return true;
  }
  async function send() {
    if (!me() || !navigator.onLine) return;
    for (const w of S.workouts) {
      const rv = w.review; if (!rv || rv.status !== 'pending' || rv.sent) continue;
      const payload = { name: w.name, type: w.type, date: w.date, ts: w.ts, duration: w.duration, distance: w.distance, intensity: w.intensity,
        exercises: (w.exercises || []).slice(0, 12), notes: (w.notes || '').slice(0, 200) };
      const { error } = await sb().rpc('review_submit', { p_client_id: w.id, p_payload: payload, p_reasons: rv.reasons, p_xp: rv.xp });
      if (!error) { rv.sent = true; save(); }
    }
  }
  // Entscheidungen abholen und anwenden
  async function pull() {
    if (!me() || !navigator.onLine) return;
    await send();
    const open = S.workouts.filter(w => w.review && w.review.status === 'pending' && w.review.sent);
    if (!open.length) return;
    const { data, error } = await sb().from('reviews').select('client_id,status,note').eq('user_id', me()).in('client_id', open.map(w => w.id)).in('status', ['approved', 'rejected']);
    if (error || !data || !data.length) return;
    for (const d of data) {
      const w = open.find(x => x.id === d.client_id); if (!w) continue;
      if (d.status === 'approved') {
        w.review.status = 'approved';
        w.xp = gainXP(w.review.xp, `Freigegeben: ${TYPES[w.type].label}-Dungeon „${w.name}“`, { noCap: true }) || 0;
        addStats(w.type, w.review.xp / 100);
        toast(`✔ „${w.name}“ freigegeben: +${w.xp} XP`, 'gold');
      } else {
        w.review.status = 'rejected'; w.review.note = d.note || '';
        log(`✖ „${w.name}“ wurde vom Moderator abgelehnt${d.note ? ': ' + d.note : ''} – keine XP.`, 'red');
        toast(`✖ „${w.name}“ abgelehnt`, 'red');
      }
    }
    save(); render();
  }
  function withdraw(w) {
    if (w.review && w.review.status === 'pending' && w.review.sent && me()) sb().rpc('review_withdraw', { p_client_id: w.id }).then(() => {}, () => {});
  }
  // Kennzeichen in der Dungeon-Liste
  function badge(w) {
    const rv = w.review; if (!rv) return '';
    if (rv.status === 'pending') return `<div class="rv-badge wait">⏳ Wird geprüft · ${rv.xp} XP nach Freigabe${me() ? '' : ' · melde dich an, damit ein Moderator prüfen kann'}</div>`;
    if (rv.status === 'rejected') return `<div class="rv-badge no">✖ Abgelehnt${rv.note ? ': ' + esc(rv.note) : ''}</div>`;
    return '<div class="rv-badge ok">✔ Vom Moderator freigegeben</div>';
  }

  /* ---------------- Rolle ---------------- */
  async function loadRole(force) {
    if (!me()) { role = null; return null; }
    if (!force && Date.now() - roleAt < 5 * 60000) return role;
    const { data, error } = await sb().from('app_roles').select('role').eq('user_id', me()).maybeSingle();
    if (!error) { role = data ? data.role : null; roleAt = Date.now(); }
    return role;
  }
  // Rollen sind für alle sichtbar (Abzeichen neben Namen + Team-Liste in der Gilde)
  async function loadTeam(force) {
    if (!me()) return team;
    if (!force && Date.now() - teamAt < 5 * 60000) return team;
    const { data, error } = await sb().rpc('role_list');
    if (!error && Array.isArray(data)) { team = data; teamAt = Date.now(); }
    return team;
  }
  const teamName = id => (team.find(t => t.user_id === id) || {}).name || '';
  const roleOf = id => (team.find(t => t.user_id === id) || {}).role || null;
  // Design 2: Rahmen um den Avatar (r-admin / r-mod)
  const roleCls = id => { const r = id && roleOf(id); return r ? ' r-' + r : ''; };
  function tag(id) {
    const r = roleOf(id); if (!r) return '';
    if (document.body.classList.contains('d2')) return ` <span class="role-tag ${r}" title="${r === 'admin' ? 'Admin' : 'Moderator'} – prüft auffällige Einträge"><svg class="ic" viewBox="0 0 24 24"><use href="#i-shield"/></svg>${r === 'admin' ? 'ADMIN' : 'MOD'}</span>`;
    return r === 'admin' ? ' <span class="role-tag admin" title="Admin – prüft auffällige Einträge">🛡 Admin</span>'
      : ' <span class="role-tag mod" title="Moderator – prüft auffällige Einträge">🛡 Mod</span>';
  }
  function teamHtml() {
    if (!team.length) return '';
    return `<section class="sys-window">
      <div class="win-title">🛡 MODERATION-TEAM</div>
      ${team.map(r => `<div class="rv-role"><span><b>${esc(r.name || 'Spieler')}</b>${tag(r.user_id)}</span></div>`).join('')}
      <p class="sub center" style="font-size:12px;margin:8px 0 0">Auffällige Einträge (z. B. Stunden ohne Strecke, unrealistisches Tempo) geben erst XP, wenn das Team sie freigibt.</p>
    </section>`;
  }
  async function loadQueue() {
    const { data, error } = await sb().rpc('review_queue');
    if (error) { toast(Cloud.errText(error), 'red'); return null; }
    const dd = await sb().rpc('duel_disputes');
    data.disputes = dd.error ? [] : (dd.data || []);
    queue = data; return data;
  }

  /* ---------------- Moderations-Karte (Status) ---------------- */
  function statusCard() {
    if (!role) return '';
    const n = queue ? queue.open.length + (queue.disputes || []).length : null;
    return `<section class="sys-window mod-card" data-a="modOpen">
      <div class="row between"><b>🛡 MODERATION</b><span class="rv-count ${n ? 'hot' : ''}">${n == null ? '…' : n ? `${n} offen` : 'alles geprüft'}</span></div>
      <p class="sub" style="margin:4px 0 0">${role === 'admin' ? 'Admin' : 'Moderator'} · auffällige Einträge freigeben oder ablehnen</p>
    </section>`;
  }
  const typeIco = t => (TYPES[t] || { ico: '⚔' }).ico;
  function itemHtml(r) {
    const p = r.payload || {}, mine = r.user_id === me();
    const kmh = p.distance && p.duration ? ` · ${fmt(p.distance / p.duration * 60, 1)} km/h` : '';
    return `<div class="rv-item">
      <div class="row between"><b>${esc(r.name || 'Spieler')}</b><span class="sub">${new Date(r.created_at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></div>
      <div class="rv-what">${typeIco(p.type)} ${esc(p.name || '')} · ${p.duration || 0} Min.${p.distance ? ` · ${fmt(p.distance, 2)} km` : ' · 0 km'}${kmh}</div>
      ${(p.exercises || []).length ? `<div class="sub">${p.exercises.map(e => `${esc(e.name)} ${e.sets.length}×`).join(' · ')}</div>` : ''}
      ${p.notes ? `<div class="sub">„${esc(p.notes)}“</div>` : ''}
      <div class="rv-reasons">${r.reasons.map(x => `<span>⚠ ${esc(x)}</span>`).join('')}</div>
      <div class="row mt">${mine && role !== 'admin' ? '<span class="sub">Eigener Eintrag – ein anderer Mod muss entscheiden.</span>'
        : `<button class="btn red grow" data-a="modDecide" data-id="${r.id}" data-ok="0">✖ Ablehnen</button><button class="btn green grow" data-a="modDecide" data-id="${r.id}" data-ok="1">✔ Freigeben (+${r.xp} XP)</button>`}</div>
    </div>`;
  }
  function disputeHtml(d) {
    const said = c => c === 'draw' ? 'Unentschieden' : (c === 'a' ? d.a_name : d.b_name) + ' gewinnt';
    const mine = (d.challenger === me() || d.opponent === me()) && role !== 'admin';
    return `<div class="rv-item">
      <div class="row between"><b>${esc(d.a_name || '?')} <span class="sub">vs.</span> ${esc(d.b_name || '?')}</b><span class="sub">Pott ${d.stake * 2} XP</span></div>
      <div class="rv-what">„${esc(d.custom || '')}“</div>
      <div class="sub">${esc(d.a_name || '?')} meldet: <b>${esc(said(d.a_claim))}</b> · ${esc(d.b_name || '?')} meldet: <b>${esc(said(d.b_claim))}</b></div>
      <div class="row mt">${mine ? '<span class="sub">Eigenes Duell – ein anderer Mod muss entscheiden.</span>'
        : `<button class="btn sm green grow" data-a="modJudge" data-id="${d.id}" data-v="a">${esc(d.a_name || 'A')}</button><button class="btn sm ghost grow" data-a="modJudge" data-id="${d.id}" data-v="draw">Unentschieden</button><button class="btn sm green grow" data-a="modJudge" data-id="${d.id}" data-v="b">${esc(d.b_name || 'B')}</button>`}</div>
    </div>`;
  }
  A.modJudge = ({ id, v }) => {
    const d = ((queue || {}).disputes || []).find(x => x.id === +id); if (!d) return;
    const txt = v === 'draw' ? 'Unentschieden – beide bekommen ihren Einsatz zurück.' : `${v === 'a' ? d.a_name : d.b_name} gewinnt den Pott von ${d.stake * 2} XP.`;
    confirmBox('Streitfall entscheiden?', txt, async () => {
      const { error } = await sb().rpc('duel_judge', { p_id: +id, p_v: v });
      if (error) return toast(Cloud.errText(error), 'red');
      toast('⚖ Entschieden', 'gold'); await loadQueue(); openModal(queueHtml()); render();
    }, 'gold');
  };
  function queueHtml() {
    const q = queue || { open: [], done: [] };
    return `<div class="win-title">🛡 MODERATION</div>
      <p class="sub center" style="margin-top:0">Auffällige Einträge bekommen erst XP, wenn du sie freigibst.</p>
      ${q.open.length ? q.open.map(itemHtml).join('') : '<p class="empty">Keine offenen Prüfungen. 👍</p>'}
      ${(q.disputes || []).length ? `<h3 class="raid-h" style="color:var(--gold)">⚖ DUELL-STREITFÄLLE</h3>${q.disputes.map(disputeHtml).join('')}` : ''}
      ${q.done.length ? `<details class="rv-done"><summary>Zuletzt entschieden (${q.done.length})</summary>${q.done.map(d => `<div class="sub">${d.status === 'approved' ? '✔' : '✖'} ${esc(d.name || '')} · ${esc(d.what || '')} · ${d.xp} XP · ${esc(d.by_name || '')}${d.note ? ' · „' + esc(d.note) + '“' : ''}</div>`).join('')}</details>` : ''}
      <div class="row mt">${role === 'admin' ? '<button class="btn gold grow" data-a="modRoles">👥 Mods verwalten</button>' : ''}<button class="btn ghost grow" data-a="close">Schließen</button></div>`;
  }
  A.modOpen = async () => {
    openModal('<div class="win-title">🛡 MODERATION</div><p class="center sub">Lade …</p>');
    if (!(await loadQueue())) return closeModal();
    openModal(queueHtml()); render();
  };
  A.modDecide = ({ id, ok }) => {
    const yes = ok === '1';
    const go = async note => {
      const { error } = await sb().rpc('review_decide', { p_id: +id, p_ok: yes, p_note: note || null });
      if (error) return toast(Cloud.errText(error), 'red');
      toast(yes ? '✔ Freigegeben' : '✖ Abgelehnt', yes ? 'gold' : 'red');
      await loadQueue(); openModal(queueHtml()); render();
    };
    if (yes) return go('');
    const note = prompt('Grund für die Ablehnung (optional, sieht der Spieler):', '');
    if (note === null) return;
    go(note.trim());
  };

  /* ---------------- Mods verwalten (nur Admin) ---------------- */
  async function rolesHtml(results) {
    const { data, error } = await sb().rpc('role_list');
    if (error) { toast(Cloud.errText(error), 'red'); return null; }
    return `<div class="win-title">👥 MODS VERWALTEN</div>
      ${data.map(r => `<div class="rv-role"><span>${r.role === 'admin' ? '👑' : '🛡'} <b>${esc(r.name || '—')}</b> <span class="sub">${r.role === 'admin' ? 'Admin' : 'Mod'}</span></span>
        ${r.role === 'mod' ? `<button class="btn sm red" data-a="modSet" data-u="${r.user_id}" data-on="0">Entfernen</button>` : ''}</div>`).join('')}
      <div class="row mt"><input id="modQ" placeholder="Spieler suchen (Name)" style="flex:1"><button class="btn primary" data-a="modSearch">Suchen</button></div>
      ${results ? (results.length ? results.map(p => `<div class="rv-role"><span><b>${esc(p.name)}</b> <span class="sub">Lv ${p.level}</span></span>
        ${p.role ? `<span class="sub">${p.role === 'admin' ? 'Admin' : 'schon Mod'}</span>` : `<button class="btn sm green" data-a="modSet" data-u="${p.id}" data-on="1">+ Mod</button>`}</div>`).join('') : '<p class="empty">Niemand gefunden.</p>') : ''}
      <div class="row mt"><button class="btn ghost grow" data-a="modOpen">Zurück</button></div>`;
  }
  A.modRoles = async () => { const h = await rolesHtml(); if (h) openModal(h); };
  A.modSearch = async () => {
    const q = (document.getElementById('modQ') || {}).value || '';
    const { data, error } = await sb().rpc('player_search', { p_q: q.trim() });
    if (error) return toast(Cloud.errText(error), 'red');
    const h = await rolesHtml(data); if (h) { openModal(h); const i = document.getElementById('modQ'); if (i) i.value = q; }
  };
  A.modSet = ({ u, on }) => {
    const add = on === '1';
    confirmBox(add ? 'Zum Mod machen?' : 'Mod entfernen?', add ? 'Mods dürfen auffällige Einträge aller Spieler freigeben oder ablehnen.' : 'Die Person kann danach keine Einträge mehr prüfen.', async () => {
      const { error } = await sb().rpc('role_set', { p_user: u, p_mod: add });
      if (error) return toast(Cloud.errText(error), 'red');
      toast(add ? '🛡 Mod hinzugefügt' : 'Mod entfernt', 'gold');
      await loadTeam(true);
      A.modRoles();
    }, add ? 'gold' : 'red');
  };

  /* ---------------- Takt ---------------- */
  async function tick() {
    try {
      await pull();
      const before = role, n = team.length; await loadRole(); await loadTeam();
      if (role) { await loadQueue(); render(); } else if (before || n !== team.length) render();
    } catch { /* offline o. ä. */ }
  }
  setTimeout(tick, 4000);
  setInterval(() => { if (!document.hidden) tick(); }, 2 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

  return { check, hold, withdraw, badge, statusCard, tag, roleCls, teamHtml, teamName, get role() { return role; } };
})();
