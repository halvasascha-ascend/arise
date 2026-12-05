'use strict';
/* ============================================================
   ARISE · Schatzkammer (Finanzen)
   Sparziele mit Einzahlungen, Meilenstein-XP (25/50/75/100 %), No-Spend-Serie.
   Beträge bleiben privat (nur im eigenen Spielstand). XP zählen Gewohnheit und Prozent, nicht die Höhe.
   ============================================================ */
const Finance = (() => {
  const MILE = [[25, 20], [50, 30], [75, 40], [100, 100]];
  const eur = v => (Math.round(v * 100) / 100).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' €';
  const F = () => (S.finance = S.finance || { goals: [], deposits: [] });

  function noSpendStreak() {
    const q = S.settings.quests.find(x => x.key === 'nospend'); if (!q) return 0;
    let n = 0; const d = parseDk(today());
    if (!(S.days[today()] && S.days[today()].flags['q_' + q.id])) d.setDate(d.getDate() - 1);   // heute zählt erst, wenn erledigt
    for (let i = 0; i < 400; i++) { const k = dk(d); if (S.days[k] && S.days[k].flags['q_' + q.id]) { n++; d.setDate(d.getDate() - 1); } else break; }
    return n;
  }

  function html() {
    const f = F(), goals = f.goals.filter(g => !g.archived);
    const streak = noSpendStreak();
    return `<section class="sys-window fin">
      <div class="win-title gold">💰 SCHATZKAMMER</div>
      ${goals.length ? goals.map(g => {
        const p = g.target > 0 ? Math.min(100, g.saved / g.target * 100) : 0;
        return `<div class="fin-goal ${p >= 100 ? 'done' : ''}" data-a="finGoal" data-id="${g.id}">
          <div class="row between"><b>${esc(g.icon || '🎯')} ${esc(g.name)}</b><span class="orb" style="font-size:13px">${Math.floor(p)} %</span></div>
          ${bar(g.saved, g.target, 'gold')}
          <div class="row between sub" style="font-size:13px;margin-top:4px"><span>${eur(g.saved)} / ${eur(g.target)}</span><span>${g.deadline ? 'bis ' + deDate(g.deadline) : ''}</span></div>
          <div class="fin-miles">${MILE.map(([m]) => `<span class="${p >= m ? 'on' : ''}">${m}%</span>`).join('')}</div>
        </div>`;
      }).join('') : '<p class="sub center" style="margin:4px 0">Noch kein Sparziel. Leg eins an – jeder Meilenstein bringt XP.</p>'}
      <div class="row mt"><button class="btn sm gold grow" data-a="finNew">+ Sparziel</button>${goals.length ? '<button class="btn sm grow" data-a="finDeposit">+ Einzahlung</button>' : ''}</div>
      ${streak ? `<p class="sub center" style="margin:10px 0 0">🛡 No-Spend-Serie: <b style="color:var(--gold)">${streak} Tag${streak === 1 ? '' : 'e'}</b></p>` : '<p class="sub center" style="font-size:12px;margin:10px 0 0">Tipp: Finanz-Quests wie „Kein Spontankauf“ findest du unter Quests → ✎ Quests.</p>'}
    </section>`;
  }

  A.finNew = ({ id } = {}) => {
    const g = id ? F().goals.find(x => x.id === id) : null;
    openModal(`<div class="win-title gold">💰 ${g ? 'SPARZIEL BEARBEITEN' : 'NEUES SPARZIEL'}</div>
      <label class="lbl">Wofür sparst du?</label><input id="fnN" class="input" maxlength="40" placeholder="z. B. Urlaub Japan, Notgroschen" value="${esc(g ? g.name : '')}">
      <label class="lbl">Symbol</label><div class="chips" id="fnI">${['🎯', '✈️', '🏠', '🚗', '💻', '🛡️', '🎓', '💍', '🏋️'].map(i => `<span class="chip ${(g ? g.icon : '🎯') === i ? 'active' : ''}" data-a="finIcon" data-v="${i}">${i}</span>`).join('')}</div>
      <label class="lbl">Zielbetrag (€)</label><input id="fnT" class="input" type="number" inputmode="decimal" min="1" value="${g ? g.target : ''}">
      <label class="lbl">Bis wann? (optional)</label><input id="fnD" class="input" type="date" value="${g && g.deadline ? g.deadline : ''}">
      <p class="sub" style="font-size:12px">Beträge bleiben privat auf deinem Konto. XP gibt es für Meilensteine (25/50/75/100 %) und regelmäßiges Sparen – nicht für die Höhe.</p>
      <div class="row mt">${g ? `<button class="btn ghost red" data-a="finDel" data-id="${g.id}">Löschen</button>` : ''}<button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn gold grow" data-a="finSave" data-id="${g ? g.id : ''}">Speichern</button></div>`);
    A.finNew.icon = g ? g.icon : '🎯';
  };
  A.finIcon = ({ v }) => { A.finNew.icon = v; document.querySelectorAll('#fnI .chip').forEach(c => c.classList.toggle('active', c.dataset.v === v)); };
  A.finSave = ({ id }) => {
    const name = ($('#fnN').value || '').trim().slice(0, 40), target = num($('#fnT').value), deadline = $('#fnD').value || '';
    if (!name || !(target > 0)) return toast('Bitte Name und Zielbetrag eingeben.', 'red');
    const f = F();
    if (id) Object.assign(f.goals.find(x => x.id === id), { name, target, deadline, icon: A.finNew.icon });
    else { f.goals.push({ id: uid(), name, target, deadline, icon: A.finNew.icon, saved: 0, miles: {}, created: today() }); log(`💰 Sparziel angelegt: ${name}`, 'gold'); }
    closeModal(); save(); render();
  };
  A.finDel = ({ id }) => confirmBox('Sparziel löschen?', 'Erreichte Meilensteine und XP bleiben erhalten.', () => { const f = F(); f.goals = f.goals.filter(g => g.id !== id); save(); render(); }, 'red');
  A.finGoal = ({ id }) => A.finNew({ id });

  A.finDeposit = () => {
    const goals = F().goals.filter(g => !g.archived && g.saved < g.target);
    if (!goals.length) return toast('Alle Sparziele sind erreicht – leg ein neues an!');
    openModal(`<div class="win-title gold">💰 EINZAHLUNG</div>
      <label class="lbl">Sparziel</label><select id="fdG" class="input">${goals.map(g => `<option value="${g.id}">${esc(g.icon)} ${esc(g.name)} (${eur(g.saved)} / ${eur(g.target)})</option>`).join('')}</select>
      <label class="lbl">Betrag (€)</label><input id="fdA" class="input" type="number" inputmode="decimal" min="0.01" placeholder="z. B. 50">
      <div class="row mt"><button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn gold grow" data-a="finDepOk">✔ Abhaken</button></div>`);
    setTimeout(() => $('#fdA')?.focus(), 60);
  };
  A.finDepOk = () => {
    const g = F().goals.find(x => x.id === $('#fdG').value), a = num($('#fdA').value);
    if (!g || !(a > 0)) return toast('Bitte einen Betrag eingeben.', 'red');
    const before = g.target ? g.saved / g.target * 100 : 0;
    g.saved = Math.round((g.saved + a) * 100) / 100;
    const after = g.target ? g.saved / g.target * 100 : 0;
    F().deposits.push({ goal: g.id, a, t: Date.now(), day: today() });
    S.stats.deposits = (S.stats.deposits || 0) + 1;
    // Regelmäßigkeit: 5 XP für die erste Einzahlung am Tag
    if (!F().deposits.some(d => d.day === today() && d !== F().deposits[F().deposits.length - 1])) gainXP(5, 'Sparrate', { noPenalty: true });
    g.miles = g.miles || {};
    for (const [m, xp] of MILE) if (before < m && after >= m && !g.miles[m]) {
      g.miles[m] = today();
      gainXP(xp, `Sparziel „${g.name}“: ${m} %`, { noPenalty: true });
      if (m === 100) { S.stats.goalsReached = (S.stats.goalsReached || 0) + 1; toast(`🏆 Sparziel „${g.name}“ erreicht!`, 'gold'); }
    }
    log(`💰 +${eur(a)} für „${g.name}“ (${Math.floor(after)} %)`, 'gold');
    closeModal(); checkAchievements(); save(); render();
  };

  return { html };
})();
