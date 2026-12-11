'use strict';
/* ============================================================
   ARISE · Duelle mit XP-Einsatz
   Server: supabase/duels.sql (Fortschritt, Abrechnung und Einsätze werden dort geprüft)
   ============================================================ */
const Duels = (() => {
  let list = [], loading = false, at = 0, logTimer = null, lastLog = '';
  const sb = () => Cloud.sb, me = () => Cloud.user && Cloud.user.id;
  const ready = () => !!(Cloud.user && Cloud.sb && Cloud.profile && Cloud.profile.guild);
  const errMsg = e => (e && (e.message || e.details)) ? String(e.message || e.details).replace(/^.*?:\s*/, '') : 'Fehler';
  const GOALS = { custom: '✍ Individuell – frei vereinbart', quest_days: 'Tage mit allen Haupt-Quests', quests: 'Erledigte Quests', workouts: 'Trainings (Dungeons)' };
  const DAYS = [[1, '1 Tag'], [3, '3 Tage'], [7, '1 Woche'], [14, '2 Wochen'], [30, '1 Monat']];
  const dayTxt = n => n === 1 ? '1 Tag' : n + ' Tage';
  const MODES = { race: 'Wettrennen – wer mehr schafft, gewinnt', target: 'Ziel-Duell – wer das Ziel schafft, gewinnt' };
  const nameOf = id => ((Cloud.members || []).find(g => g.id === id) || {}).name || 'Mitstreiter';
  const xpOf = id => ((Cloud.members || []).find(g => g.id === id) || {}).total_xp || 0;

  /* ---------------- Tagesstand an den Server melden ---------------- */
  let lastBoard = '';
  function sync() { clearTimeout(logTimer); logTimer = setTimeout(sendLog, 1500); }
  async function sendLog() {
    if (!Cloud.user || !Cloud.sb || !navigator.onLine) return;
    const k = today(), d = S.days[k] || { flags: {} };
    const quests = questList().filter(q => d.flags['q_' + q.id]).length;
    const all = !!d.flags.questsDone, workouts = S.workouts.filter(w => w.date === k).length;
    // Tagesquests mit Fortschritt für die Gilden-Übersicht (Name, Stand, Ziel, erledigt)
    if (!d.flags.rest) {
      const { core } = questSplit();
      const board = core.slice(0, 12).map(q => ({ n: String(q.name).slice(0, 24), p: Math.round(questProg(q, k) * 100) / 100, t: q.target, d: !!d.flags['q_' + q.id] }));
      const bsig = k + JSON.stringify(board);
      if (bsig !== lastBoard) { const r = await sb().rpc('log_board', { p_board: board }); if (!r.error) lastBoard = bsig; }
    }
    const sig = `${k}|${quests}|${all}|${workouts}`;
    if (sig === lastLog) return;
    const { error } = await sb().rpc('log_day', { p_quests: quests, p_all: all, p_workouts: workouts });
    if (!error) lastLog = sig;
  }

  /* ---------------- Laden & abrechnen ---------------- */
  async function refresh(force) {
    if (!ready() || loading || !navigator.onLine) return;
    if (!force && Date.now() - at < 30000) return;
    loading = true;
    try {
      await claim();
      const { data, error } = await sb().rpc('duels_list');
      if (!error) { list = data || []; at = Date.now(); }
    } catch { /* still */ }
    loading = false;
    if (tab === 'gilde') render();
  }
  setInterval(() => { if (!document.hidden && tab === 'gilde') refresh(); }, 60000);
  async function claim() {
    const { data, error } = await sb().rpc('duel_claim');
    if (error || !data || !data.length) return;
    for (const p of data) {
      if (p.kind === 'stake') loseXP(-p.xp, 'Duell-Einsatz');
      else {
        gainXP(p.xp, p.kind === 'win' ? 'Duell gewonnen ⚔' : 'Duell-Einsatz zurück', { noCap: true, noPenalty: true });
        if (p.kind === 'win') { S.stats.duelWins = (S.stats.duelWins || 0) + 1; toast(`⚔ Duell gewonnen! +${p.xp} XP`, 'gold'); }
      }
    }
    checkAchievements(); save();
  }

  /* ---------------- Ansicht ---------------- */
  function bar2(v, max, cls) { const p = max > 0 ? Math.min(100, v / max * 100) : 0; return `<div class="bar ${cls}"><i style="width:${p}%"></i></div>`; }
  function html() {
    if (!ready()) return '';
    const mine = list.filter(d => d.challenger === me() || d.opponent === me());
    const d2on = typeof D2 !== 'undefined' && D2.on();
    // Design 2: auch offene Herausforderungen anderer zeigen (nur ansehen)
    const other = list.filter(d => !(d.challenger === me() || d.opponent === me()) && (d.status === 'active' || (d2on && d.status === 'pending')));
    // Design 2: Kopfzeile mit beiden Profilbildern, „VS“ und Status-Chip wie im Prototyp
    const d2 = typeof D2 !== 'undefined' && D2.on();
    const avOf = (id, name) => { const m = (Cloud.members || []).find(g => g.id === id); const mine = Cloud.user && id === Cloud.user.id; return Cloud.avatar((mine && Cloud.myAvatar()) || (m && m.avatar_url), name || '?', 34, typeof Review !== 'undefined' && Review.roleCls ? Review.roleCls(id) : ''); };
    const chip = d => d.status === 'active' ? '<span class="dchip on">läuft</span>' : d.status === 'pending' ? '<span class="dchip">offen</span>' : d.status === 'disputed' ? '<span class="dchip red">strittig</span>' : '<span class="dchip off">beendet</span>';
    const rows = [...mine, ...other].slice(0, 8).map(d => {
      const vs = d2 ? `<div class="dhead">${avOf(d.challenger, d.a_name)}<span class="vs">VS</span>${avOf(d.opponent, d.b_name)}<div class="grow dnames"><b>${esc(d.a_name || '?')}</b><span class="sub"> · </span><b>${esc(d.b_name || '?')}</b></div>${chip(d)}</div>`
        : `<b>${esc(d.a_name || '?')}</b> <span class="sub">vs.</span> <b>${esc(d.b_name || '?')}</b>`;
      const custom = d.goal === 'custom';
      const info = `${custom ? '✍ Individuell' : GOALS[d.goal]} · ${dayTxt(d.days)} · Pott ${d.stake * 2} XP${!custom && d.mode === 'target' ? ` · Ziel ${d.target}` : ''}`;
      const deal = custom ? `<div class="duel-deal">„${esc(d.custom || '')}“</div>` : '';
      const mineD = d.challenger === me() || d.opponent === me();
      if (d.status === 'pending') {
        const myTurn = mineD && d.proposer !== me(), waiting = mineD && d.proposer === me();
        const who = d.proposer === d.challenger ? d.a_name : d.b_name;
        return `<div class="duel pend"><div>${vs}</div>${deal}<div class="sub" style="font-size:13px">${info}</div>
          ${d.rounds ? `<div class="sub duel-round">🤝 Gegenvorschlag von ${esc(who || '?')} · Runde ${d.rounds + 1}</div>` : ''}
          ${myTurn ? `<div class="row mt"><button class="btn sm green grow" data-a="duelAnswer" data-id="${d.id}" data-v="1">Annehmen</button>${d.rounds < 6 ? `<button class="btn sm gold grow" data-a="duelCounter" data-id="${d.id}">Gegenvorschlag</button>` : ''}<button class="btn sm red grow" data-a="duelAnswer" data-id="${d.id}" data-v="0">Ablehnen</button></div><div class="sub" style="font-size:12px">Einsatz: ${d.stake} XP · Antwort innerhalb von 24 Std.</div>`
            : waiting ? `<div class="row mt" style="justify-content:space-between"><span class="sub" style="font-size:13px">Wartet auf Antwort …</span><button class="btn sm ghost" data-a="duelCancel" data-id="${d.id}">Zurückziehen</button></div>` : ''}</div>`;
      }
      if (d.status === 'disputed') return `<div class="duel act"><div>${vs}</div>${deal}<div class="sub" style="font-size:13px">⚖ Die Meldungen widersprechen sich – ein Moderator entscheidet.</div></div>`;
      if (d.status === 'active' && custom) {
        const started = d.start_day <= today(), amA = d.challenger === me();
        const mine = amA ? d.a_claim : d.b_claim, theirs = amA ? d.b_claim : d.a_claim, other = amA ? d.b_name : d.a_name;
        const claimTxt = c => c === 'draw' ? 'Unentschieden' : (c === 'a' ? d.a_name : d.b_name) + ' hat gewonnen';
        let act = '';
        if (mineD && started && !mine) act = `<div class="sub" style="font-size:12px;margin-top:6px">Wer hat gewonnen? Ihr meldet beide – passt es zusammen, wird sofort ausgezahlt.${theirs ? ` ${esc(other)} hat schon gemeldet.` : ''}</div>
          <div class="row mt"><button class="btn sm green grow" data-a="duelClaim" data-id="${d.id}" data-v="me">Ich</button><button class="btn sm red grow" data-a="duelClaim" data-id="${d.id}" data-v="them">${esc(other || 'Gegner')}</button><button class="btn sm ghost grow" data-a="duelClaim" data-id="${d.id}" data-v="draw">Unentschieden</button></div>`;
        else if (mineD && mine) act = `<div class="sub" style="font-size:12px;margin-top:6px">Deine Meldung: ${esc(claimTxt(mine))} · ${theirs ? '' : `warte auf ${esc(other)} (nach 3 Tagen ohne Meldung zählt deine)`}</div>`;
        return `<div class="duel act"><div>${vs}</div>${deal}<div class="sub" style="font-size:13px">${info} · ${started ? `bis ${deDate(d.end_day)}` : `Start ${deDate(d.start_day)}`}</div>${act}</div>`;
      }
      if (d.status === 'active') {
        const max = d.mode === 'target' ? d.target : Math.max(1, d.a_score, d.b_score);
        const started = d.start_day <= today();
        return `<div class="duel act"><div>${vs}</div><div class="sub" style="font-size:13px">${info} · ${started ? `bis ${deDate(d.end_day)}` : `Start ${deDate(d.start_day)}`}</div>
          <div class="duel-r"><span>${esc(d.a_name)}</span><b>${d.a_score}</b></div>${bar2(d.a_score, max, 'duel-a')}
          <div class="duel-r"><span>${esc(d.b_name)}</span><b>${d.b_score}</b></div>${bar2(d.b_score, max, 'duel-b')}</div>`;
      }
      const res = d.status === 'done' ? (d.winner ? `🏆 ${esc(d.winner === d.challenger ? d.a_name : d.b_name)} gewinnt${custom ? '' : ' ' + esc(d.result || '')}` : custom ? 'Unentschieden' : `Ergebnis ${esc(d.result || '')}`)
        : d.status === 'declined' ? 'abgelehnt' : d.status === 'expired' ? 'verfallen' : 'zurückgezogen';
      return `<div class="duel old"><div>${vs}</div>${deal}<div class="sub" style="font-size:13px">${res}</div></div>`;
    }).join('');
    return `<section class="sys-window duels">
      <div class="win-title">⚔ DUELLE</div>
      ${rows || (d2on ? '<p class="sub center" style="margin:4px 0">Noch keine Duelle.</p>' : '<p class="sub center" style="margin:4px 0">Noch keine Duelle. Fordere einen Mitstreiter heraus – Knopf „Duell“ in der Mitgliederliste.</p>')}
      ${d2on ? '<button class="btn ghost mt" data-a="d2Pick" data-v="duel" style="width:100%"><svg class="ic" viewBox="0 0 24 24"><use href="#i-swords"/></svg>Jemanden herausfordern</button>' : ''}
    </section>`;
  }

  /* ---------------- Herausfordern ---------------- */
  let formDays = 7;
  // Formular für neue Herausforderung und Gegenvorschlag (d = bestehendes Duell)
  function form(oppId, d) {
    const max = Math.min(1000, Math.floor(Math.min(S.player.totalXp || 0, xpOf(oppId)) * 0.1));
    if (max < 10) { toast('Für ein Duell brauchen beide mindestens 100 Gesamt-XP.', 'red'); return; }
    const g = d ? d.goal : 'custom', m = d ? d.mode : 'race';
    formDays = d ? d.days : 7;
    openModal(`<div class="win-title">${d ? '🤝 GEGENVORSCHLAG' : `⚔ DUELL GEGEN ${esc(nameOf(oppId)).toUpperCase()}`}</div>
      ${d ? `<p class="sub center" style="margin-top:0">Ändere, was nicht passt. Danach ist ${esc(nameOf(oppId))} am Zug.</p>` : ''}
      <label class="lbl">Worum geht es?</label><select id="duG" class="input">${Object.entries(GOALS).map(([k, v]) => `<option value="${k}" ${k === g ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <div id="duCW" style="${g === 'custom' ? '' : 'display:none'}"><label class="lbl">Eure Vereinbarung</label>
        <textarea id="duC" class="input" maxlength="160" rows="3" placeholder="z. B. Wer schafft zuerst 20 Klimmzüge am Stück? · Wer läuft am Wochenende die längere Strecke?">${esc(d && d.custom || '')}</textarea>
        <p class="sub" style="font-size:12px;margin:4px 0 0">Am Ende meldet jeder, wer gewonnen hat. Passt es zusammen, wird ausgezahlt – sonst entscheidet ein Moderator.</p></div>
      <div id="duMW" style="${g === 'custom' ? 'display:none' : ''}"><label class="lbl">Modus</label><select id="duM" class="input">${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <div id="duTW" style="${m === 'target' && g !== 'custom' ? '' : 'display:none'}"><label class="lbl">Ziel-Wert (im Zeitraum)</label><input id="duT" class="input" type="number" inputmode="numeric" min="1" placeholder="z. B. 6 Tage" value="${d && d.target || ''}"></div></div>
      <label class="lbl">Dauer</label><div class="seg" id="duD">${DAYS.map(([n, l]) => `<button class="${n === formDays ? 'on' : ''}" data-a="duelDays" data-v="${n}">${l}</button>`).join('')}</div>
      <label class="lbl">Einsatz (XP, je Spieler) – max. ${max}</label><input id="duS" class="input" type="number" inputmode="numeric" min="10" max="${max}" value="${d ? d.stake : Math.min(100, max)}">
      <p class="sub" style="font-size:13px">Beide setzen den gleichen Einsatz. Der Gewinner bekommt den Pott (2×). Unentschieden: Einsatz zurück. Das Duell startet am Tag nach der Annahme.</p>
      <div class="row mt"><button class="btn ghost grow" data-a="close">Abbrechen</button>${d ? `<button class="btn gold grow" data-a="duelCounterSend" data-id="${d.id}">🤝 Vorschlag senden</button>` : `<button class="btn gold grow" data-a="duelSend" data-id="${oppId}">⚔ Herausfordern</button>`}</div>`);
  }
  const formVals = () => ({ p_goal: $('#duG').value, p_mode: $('#duM').value, p_target: +($('#duT') || {}).value || 0, p_days: formDays, p_stake: +$('#duS').value || 0, p_custom: ($('#duC') || {}).value || null });
  A.duelNew = ({ id }) => form(id);
  A.duelCounter = ({ id }) => { const d = list.find(x => x.id === +id); if (d) form(d.challenger === me() ? d.opponent : d.challenger, d); };
  A.duelDays = ({ v }) => { formDays = +v; document.querySelectorAll('#duD button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); };
  document.addEventListener('change', e => {
    if (e.target.id === 'duM') { const w = $('#duTW'); if (w) w.style.display = e.target.value === 'target' ? '' : 'none'; }
    if (e.target.id === 'duG') { const c = e.target.value === 'custom'; $('#duCW').style.display = c ? '' : 'none'; $('#duMW').style.display = c ? 'none' : ''; }
  });
  A.duelSend = async ({ id }) => {
    const { error } = await sb().rpc('duel_challenge', { p_opp: id, ...formVals() });
    if (error) return toast(errMsg(error), 'red');
    closeModal(); toast(`⚔ ${nameOf(id)} wurde herausgefordert!`, 'gold'); refresh(true);
  };
  A.duelCounterSend = async ({ id }) => {
    const { error } = await sb().rpc('duel_counter', { p_id: +id, ...formVals() });
    if (error) return toast(errMsg(error), 'red');
    closeModal(); toast('🤝 Gegenvorschlag gesendet', 'gold'); refresh(true);
  };
  A.duelClaim = ({ id, v }) => {
    const d = list.find(x => x.id === +id); if (!d) return;
    const other = d.challenger === me() ? d.b_name : d.a_name;
    const txt = v === 'me' ? 'Du meldest: Ich habe gewonnen.' : v === 'them' ? `Du meldest: ${other} hat gewonnen.` : 'Du meldest: Unentschieden.';
    confirmBox('Ergebnis melden?', txt + ' Das lässt sich nicht ändern.', async () => {
      const { data, error } = await sb().rpc('duel_claim_result', { p_id: +id, p_v: v });
      if (error) return toast(errMsg(error), 'red');
      toast(data && data.state === 'done' ? '⚔ Ergebnis bestätigt – Duell abgerechnet' : data && data.state === 'disputed' ? '⚖ Meldungen widersprechen sich – ein Moderator entscheidet' : 'Meldung gespeichert', 'gold');
      refresh(true);
    }, 'gold');
  };
  A.duelAnswer = async ({ id, v }) => {
    const { error } = await sb().rpc('duel_answer', { p_id: +id, p_accept: v === '1' });
    if (error) return toast(errMsg(error), 'red');
    toast(v === '1' ? '⚔ Duell angenommen – es startet morgen!' : 'Duell abgelehnt.', v === '1' ? 'gold' : ''); refresh(true);
  };
  A.duelCancel = async ({ id }) => { await sb().rpc('duel_cancel', { p_id: +id }); toast('Herausforderung zurückgezogen.'); refresh(true); };

  return { sync, refresh, html, reset: () => { list = []; at = 0; } };
})();
