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
  const GOALS = { quest_days: 'Tage mit allen Haupt-Quests', quests: 'Erledigte Quests', workouts: 'Trainings (Dungeons)' };
  const MODES = { race: 'Wettrennen – wer mehr schafft, gewinnt', target: 'Ziel-Duell – wer das Ziel schafft, gewinnt' };
  const nameOf = id => ((Cloud.members || []).find(g => g.id === id) || {}).name || 'Mitstreiter';
  const xpOf = id => ((Cloud.members || []).find(g => g.id === id) || {}).total_xp || 0;

  /* ---------------- Tagesstand an den Server melden ---------------- */
  function sync() { clearTimeout(logTimer); logTimer = setTimeout(sendLog, 1500); }
  async function sendLog() {
    if (!Cloud.user || !Cloud.sb || !navigator.onLine) return;
    const k = today(), d = S.days[k] || { flags: {} };
    const quests = questList().filter(q => d.flags['q_' + q.id]).length;
    const all = !!d.flags.questsDone, workouts = S.workouts.filter(w => w.date === k).length;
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
    const other = list.filter(d => !(d.challenger === me() || d.opponent === me()) && d.status === 'active');
    const rows = [...mine, ...other].slice(0, 8).map(d => {
      const vs = `<b>${esc(d.a_name || '?')}</b> <span class="sub">vs.</span> <b>${esc(d.b_name || '?')}</b>`;
      const info = `${GOALS[d.goal]} · ${d.days} Tage · Pott ${d.stake * 2} XP${d.mode === 'target' ? ` · Ziel ${d.target}` : ''}`;
      if (d.status === 'pending') {
        const toMe = d.opponent === me(), fromMe = d.challenger === me();
        return `<div class="duel pend"><div>${vs}</div><div class="sub" style="font-size:13px">${info}</div>
          ${toMe ? `<div class="row mt"><button class="btn sm green grow" data-a="duelAnswer" data-id="${d.id}" data-v="1">Annehmen</button><button class="btn sm red grow" data-a="duelAnswer" data-id="${d.id}" data-v="0">Ablehnen</button></div><div class="sub" style="font-size:12px">Einsatz: ${d.stake} XP · Annahme innerhalb von 24 Std.</div>`
            : fromMe ? `<div class="row mt" style="justify-content:space-between"><span class="sub" style="font-size:13px">Wartet auf Antwort …</span><button class="btn sm ghost" data-a="duelCancel" data-id="${d.id}">Zurückziehen</button></div>` : ''}</div>`;
      }
      if (d.status === 'active') {
        const max = d.mode === 'target' ? d.target : Math.max(1, d.a_score, d.b_score);
        const started = d.start_day <= today();
        return `<div class="duel act"><div>${vs}</div><div class="sub" style="font-size:13px">${info} · ${started ? `bis ${deDate(d.end_day)}` : `Start ${deDate(d.start_day)}`}</div>
          <div class="duel-r"><span>${esc(d.a_name)}</span><b>${d.a_score}</b></div>${bar2(d.a_score, max, 'duel-a')}
          <div class="duel-r"><span>${esc(d.b_name)}</span><b>${d.b_score}</b></div>${bar2(d.b_score, max, 'duel-b')}</div>`;
      }
      const res = d.status === 'done' ? (d.winner ? `🏆 ${esc(d.winner === d.challenger ? d.a_name : d.b_name)} gewinnt ${esc(d.result || '')}` : `Ergebnis ${esc(d.result || '')}`)
        : d.status === 'declined' ? 'abgelehnt' : d.status === 'expired' ? 'verfallen' : 'zurückgezogen';
      return `<div class="duel old"><div>${vs}</div><div class="sub" style="font-size:13px">${res}</div></div>`;
    }).join('');
    return `<section class="sys-window duels">
      <div class="win-title">⚔ DUELLE</div>
      ${rows || '<p class="sub center" style="margin:4px 0">Noch keine Duelle. Fordere einen Mitstreiter heraus – Knopf „Duell“ in der Mitgliederliste.</p>'}
    </section>`;
  }

  /* ---------------- Herausfordern ---------------- */
  A.duelNew = ({ id }) => {
    const max = Math.min(1000, Math.floor(Math.min(S.player.totalXp || 0, xpOf(id)) * 0.1));
    if (max < 10) return toast('Für ein Duell brauchen beide mindestens 100 Gesamt-XP.', 'red');
    openModal(`<div class="win-title">⚔ DUELL GEGEN ${esc(nameOf(id)).toUpperCase()}</div>
      <label class="lbl">Ziel</label><select id="duG" class="input">${Object.entries(GOALS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <label class="lbl">Modus</label><select id="duM" class="input">${Object.entries(MODES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <div id="duTW" style="display:none"><label class="lbl">Ziel-Wert (im Zeitraum)</label><input id="duT" class="input" type="number" inputmode="numeric" min="1" placeholder="z. B. 6 Tage"></div>
      <label class="lbl">Dauer</label><div class="seg" id="duD"><button class="on" data-a="duelDays" data-v="7">1 Woche</button><button data-a="duelDays" data-v="14">2 Wochen</button><button data-a="duelDays" data-v="30">1 Monat</button></div>
      <label class="lbl">Einsatz (XP, je Spieler) – max. ${max}</label><input id="duS" class="input" type="number" inputmode="numeric" min="10" max="${max}" value="${Math.min(100, max)}">
      <p class="sub" style="font-size:13px">Beide setzen den gleichen Einsatz. Der Gewinner bekommt den Pott (2×). Unentschieden: Einsatz zurück. Beim Ziel-Duell gilt: schafft es keiner, sind beide Einsätze weg. Das Duell startet am Tag nach der Annahme.</p>
      <div class="row mt"><button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn gold grow" data-a="duelSend" data-id="${id}">⚔ Herausfordern</button></div>`);
    A.duelNew.days = 7;
  };
  A.duelDays = ({ v }) => { A.duelNew.days = +v; document.querySelectorAll('#duD button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); };
  document.addEventListener('change', e => { if (e.target.id === 'duM') { const w = $('#duTW'); if (w) w.style.display = e.target.value === 'target' ? '' : 'none'; } });
  A.duelSend = async ({ id }) => {
    const goal = $('#duG').value, mode = $('#duM').value, target = +($('#duT') || {}).value || 0, stake = +$('#duS').value || 0;
    const { error } = await sb().rpc('duel_challenge', { p_opp: id, p_goal: goal, p_mode: mode, p_target: target, p_days: A.duelNew.days || 7, p_stake: stake });
    if (error) return toast(errMsg(error), 'red');
    closeModal(); toast(`⚔ ${nameOf(id)} wurde herausgefordert!`, 'gold'); refresh(true);
  };
  A.duelAnswer = async ({ id, v }) => {
    const { error } = await sb().rpc('duel_answer', { p_id: +id, p_accept: v === '1' });
    if (error) return toast(errMsg(error), 'red');
    toast(v === '1' ? '⚔ Duell angenommen – es startet morgen!' : 'Duell abgelehnt.', v === '1' ? 'gold' : ''); refresh(true);
  };
  A.duelCancel = async ({ id }) => { await sb().rpc('duel_cancel', { p_id: +id }); toast('Herausforderung zurückgezogen.'); refresh(true); };

  return { sync, refresh, html, reset: () => { list = []; at = 0; } };
})();
