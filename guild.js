'use strict';
/* ============================================================
   ARISE · Gilde 2.0: Chat, Push, Support, Beitrittsanfragen, Admin
   Server: supabase/guild2.sql (alle Regeln und Limits werden dort geprüft)
   ============================================================ */
const Guild = (() => {
  const READ = 'arise.chatRead', PUSHSEEN = 'arise.pushSeen', TREAD = 'arise.teamRead';
  let tmsgs = [], chan = 'gilde';
  const isTeam = () => typeof Review !== 'undefined' && !!Review.role;
  let msgs = [], code = null, loading = false, requests = [], pending = undefined, lastPoll = 0;
  const ls = (k, v) => { try { if (v === undefined) return +localStorage.getItem(k) || 0; localStorage.setItem(k, String(v)); } catch { return 0; } };
  const sb = () => Cloud.sb, me = () => Cloud.user && Cloud.user.id;
  const myGuild = () => Cloud.profile && Cloud.profile.guild;
  const isLeader = () => !!me() && Cloud.leader === me();
  const nameOf = id => ((Cloud.members || []).find(g => g.id === id) || {}).name || 'Mitstreiter';
  const errMsg = e => (e && (e.message || e.details)) ? String(e.message || e.details).replace(/^.*?:\s*/, '') : 'Fehler';
  const hm = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const dayOf = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });

  /* ---------------- Laden ---------------- */
  async function refresh(force) {
    if (!Cloud.user || !sb() || loading || !navigator.onLine) return;
    if (!force && Date.now() - lastPoll < 7000) return;
    loading = true; lastPoll = Date.now();
    try {
      const g = myGuild();
      if (!g) {
        msgs = []; code = null;
        const r = await sb().rpc('guild_my_request'); pending = r.error ? null : r.data;
      } else {
        pending = null;
        if (code !== g) { code = g; msgs = []; }
        const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
        let q = sb().from('guild_messages').select('id,user_id,kind,body,target,created_at').eq('guild', g);
        q = lastId ? q.gt('id', lastId).order('id', { ascending: true }).limit(100) : q.order('id', { ascending: false }).limit(40);
        const { data, error } = await q;
        if (!error && data && data.length) {
          const add = lastId ? data : data.reverse();
          msgs = msgs.concat(add).slice(-150);
          notifyPushes(add);
        }
        await loadTeam();
        await claimSupport();
        if (isLeader()) { const r = await sb().rpc('guild_requests_list'); requests = r.error ? [] : (r.data || []); } else requests = [];
      }
    } catch { /* still */ }
    loading = false;
    if (tab === 'gilde') {
      const list = document.getElementById('chatList'), adm = document.querySelector('.admin-box');
      if (list && !(isLeader() && requests.length && !adm)) { updateChatList(); markRead(); }
      else { render(); markRead(); }
    }
    badge();
  }
  setInterval(() => { if (!document.hidden) refresh(); }, 8000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });

  /* ---------------- Team-Chat (nur Admin/Mods) ---------------- */
  async function loadTeam() {
    if (!isTeam()) { tmsgs = []; if (chan === 'team') chan = 'gilde'; return; }
    const lastId = tmsgs.length ? tmsgs[tmsgs.length - 1].id : 0;
    let q = sb().from('mod_messages').select('id,user_id,body,created_at');
    q = lastId ? q.gt('id', lastId).order('id', { ascending: true }).limit(100) : q.order('id', { ascending: false }).limit(40);
    const { data, error } = await q;
    if (!error && data && data.length) tmsgs = tmsgs.concat((lastId ? data : data.reverse()).filter(m => m.id > lastId)).slice(-150);
  }

  /* ---------------- Push-Meldungen an mich ---------------- */
  function notifyPushes(list) {
    const seen = ls(PUSHSEEN);
    const mine = list.filter(m => m.kind === 'push' && m.target === me() && m.id > seen);
    if (!mine.length) return;
    ls(PUSHSEEN, Math.max(...mine.map(m => m.id)));
    if (seen === 0 && mine.length > 3) return;   // erster Start: alte Pushes nicht nachholen
    const m = mine[mine.length - 1];
    toast(m.body, 'gold');
    if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
  }

  /* ---------------- Support abholen ---------------- */
  async function claimSupport() {
    const { data, error } = await sb().rpc('support_claim');
    if (error || !data || !data.length) return;
    const t = today(), d = day(t);
    let changed = false;
    for (const s of data) {
      if (s.day !== t) continue;   // Unterstützung von gestern verfällt
      const q = S.settings.quests.find(x => (x.key || 'q:' + x.id) === s.quest_key);
      if (!q) continue;
      d.q[q.id] = (d.q[q.id] || 0) + Number(s.amount);
      d.sup = d.sup || {}; d.sup[q.id] = (d.sup[q.id] || 0) + Number(s.amount);   // fremder Anteil: zählt nicht fürs eigene Attribut
      changed = true;
      log(`🤝 ${s.from_name || 'Ein Mitstreiter'} hat dich unterstützt: +${fmt(s.amount, 2)} ${q.name}`, 'green');
      toast(`🤝 ${s.from_name || 'Ein Mitstreiter'} unterstützt dich: +${fmt(s.amount, 2)} ${q.name}`, 'gold');
    }
    if (changed) { evaluateQuests(); save(); }
  }

  /* ---------------- Ungelesen-Punkt ---------------- */
  const unreadG = () => msgs.filter(m => m.id > ls(READ) && m.user_id !== me()).length;
  const unreadT = () => tmsgs.filter(m => m.id > ls(TREAD) && m.user_id !== me()).length;
  const unread = () => unreadG() + unreadT();
  function markRead() {
    const l = chan === 'team' ? tmsgs : msgs;
    if (l.length) ls(chan === 'team' ? TREAD : READ, l[l.length - 1].id);
    badge();
    const d = document.querySelector('.chat-tabs .tdot'); if (d && chan === 'team') d.remove();
  }
  function badge() {
    const b = document.querySelector('.tabbar button[data-tab="gilde"]'); if (!b) return;
    const n = tab === 'gilde' ? (chan === 'team' ? unreadG() : unreadT()) : unread() + (isLeader() ? requests.length : 0);
    let dot = b.querySelector('.tab-dot');
    if (n && !dot) { dot = document.createElement('span'); dot.className = 'tab-dot'; b.appendChild(dot); }
    if (dot) { if (n) dot.textContent = n > 9 ? '9+' : n; else dot.remove(); }
  }

  /* ---------------- Ansicht: Chat ---------------- */
  const cur = () => chan === 'team' ? tmsgs : msgs;
  const sig = () => chan + ':' + (cur().length && cur()[cur().length - 1].id);
  function updateChatList() {
    const l = document.getElementById('chatList'); if (!l) return;
    const atBottom = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
    const html = chatRows();
    if (l.dataset.sig === sig()) return;   // nichts Neues
    l.innerHTML = html || '<p class="empty">Noch keine Nachrichten. Schreib die erste!</p>';
    l.dataset.sig = sig();
    if (atBottom) l.scrollTop = l.scrollHeight;
  }
  function chatRows() {
    let lastDay = '';
    const team = chan === 'team';
    return cur().slice(-40).map(m => {
      const d = dayOf(m.created_at), sep = d !== lastDay ? `<div class="chat-day">${d === dayOf(Date.now()) ? 'Heute' : d}</div>` : '';
      lastDay = d;
      if (!team && m.kind !== 'chat') return sep + `<div class="chat-sys ${m.kind}">${esc(m.body)} <span>${hm(m.created_at)}</span></div>`;
      const mine = m.user_id === me(), g = (Cloud.members || []).find(x => x.id === m.user_id) || (team ? { name: Review.teamName(m.user_id) } : {});
      return sep + `<div class="chat-msg ${mine ? 'me' : ''}">${mine ? '' : Cloud.avatar(g.avatar_url, g.name || '?', 28, typeof Review !== 'undefined' && Review.roleCls ? Review.roleCls(m.user_id) : '')}
        <div class="chat-bubble">${mine ? '' : `<b>${esc(g.name || 'Mitstreiter')}</b>${typeof Review !== 'undefined' ? Review.tag(m.user_id) : ''}`}${esc(m.body)}<span>${hm(m.created_at)}</span></div></div>`;
    }).join('');
  }
  function chatHtml() {
    if (!myGuild()) return '';
    if (chan === 'team' && !isTeam()) chan = 'gilde';
    const rows = chatRows(), team = chan === 'team', nT = team ? 0 : unreadT(), nG = team ? unreadG() : 0;
    return `<section class="sys-window ${team ? 'team-chat' : ''}">
      <div class="win-title">${team ? '🛡 TEAM-CHAT' : '💬 GILDEN-CHAT'}</div>
      ${isTeam() ? `<div class="seg chat-tabs"><button class="${team ? '' : 'on'}" data-a="chatChan" data-v="gilde">💬 Gilde${nG ? ` <span class="tdot">${nG}</span>` : ''}</button><button class="${team ? 'on' : ''}" data-a="chatChan" data-v="team">🛡 Team${nT ? ` <span class="tdot">${nT}</span>` : ''}</button></div>
      ${team ? '<p class="sub center" style="font-size:12px;margin:0 0 6px">Nur Admin und Mods sehen diesen Chat.</p>' : ''}` : ''}
      <div class="chat-list" id="chatList" data-sig="${sig()}">${rows || '<p class="empty">Noch keine Nachrichten. Schreib die erste!</p>'}</div>
      <div class="row mt"><input id="chatIn" data-keep="1" class="input grow" maxlength="500" placeholder="${team ? 'Nachricht an das Team…' : 'Nachricht an die Gilde…'}" autocomplete="off"><button class="btn primary" data-a="chatSend">Senden</button></div>
    </section>`;
  }
  function afterRender() {
    const l = document.getElementById('chatList'); if (l) l.scrollTop = l.scrollHeight;
    if (tab === 'gilde') markRead(); else badge();
  }
  A.chatSend = async () => {
    const i = $('#chatIn'); const t = (i && i.value || '').trim(); if (!t) return;
    i.value = '';
    const { error } = await sb().rpc(chan === 'team' ? 'mod_chat_send' : 'chat_send', { p_text: t });
    if (error) { toast(errMsg(error), 'red'); i.value = t; return; }
    await refresh(true);
    const inp = $('#chatIn'); if (inp) inp.focus({ preventScroll: true });
  };
  A.chatChan = ({ v }) => { chan = v === 'team' && isTeam() ? 'team' : 'gilde'; render(); };
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'chatIn') { e.preventDefault(); A.chatSend(); } });
  // „Senden“ antippen soll die Tastatur offen lassen (Eingabefeld behält den Fokus)
  const onSendBtn = e => e.target.closest && e.target.closest('[data-a="chatSend"]') && document.activeElement && document.activeElement.id === 'chatIn';
  document.addEventListener('mousedown', e => { if (onSendBtn(e)) e.preventDefault(); });
  // iPhone: Tippen auf „Senden“ selbst auslösen, damit das Eingabefeld nicht den Fokus verliert
  document.addEventListener('touchend', e => { if (onSendBtn(e)) { e.preventDefault(); A.chatSend(); } }, { passive: false });

  /* ---------------- Push & Support ---------------- */
  A.guildPush = async ({ id }) => {
    const { data, error } = await sb().rpc('push_send', { p_to: id });
    if (error) return toast(errMsg(error), 'red');
    if (!data.ok) return toast(`${nameOf(id)} hast du heute schon gepusht.`);
    toast(`💪 ${nameOf(id)} wurde gepusht!`, 'gold'); closeModal(); refresh(true);
  };
  A.guildSupport = async ({ id }) => {
    const { data, error } = await sb().rpc('support_options', { p_to: id });
    if (error || !data) return toast(error ? errMsg(error) : 'Nicht möglich.', 'red');
    const qs = data.quests || [];
    openModal(`<div class="win-title">🤝 ${esc(nameOf(id)).toUpperCase()} UNTERSTÜTZEN</div>
      <p class="sub">Mach Wiederholungen für deinen Mitstreiter: <b>2 zählen als 1</b> bei ihm. Höchstens die Hälfte seines Ziels pro Tag, und du kannst <b>2× am Tag</b> unterstützen (heute noch ${data.sends_left}×). Deine Wiederholungen zählen nicht für dich selbst.</p>
      ${data.sends_left ? (qs.length ? `<label class="lbl">Quest</label>
        <select id="supQ" class="input">${qs.map(q => `<option value="${esc(q.key)}" ${q.left <= 0 ? 'disabled' : ''}>${esc(q.name)} · noch bis ${fmt(q.left * 2, 2)} ${esc(q.unit || '')} möglich</option>`).join('')}</select>
        <label class="lbl">Deine Menge</label><input id="supN" class="input" type="number" inputmode="decimal" min="1" placeholder="z. B. 20">
        <p id="supHint" class="sub center" style="font-size:13px"></p>
        <button class="btn gold block" data-a="supSend" data-id="${esc(id)}">🤝 Unterstützung senden</button>`
        : '<p class="warn">Diese Person hat keine Quests, die man unterstützen kann.</p>')
        : '<p class="warn">Du hast heute schon 2× unterstützt. Morgen wieder!</p>'}
      <button class="btn ghost block mt" data-a="close">Abbrechen</button>`);
  };
  document.addEventListener('input', e => {
    if (e.target.id !== 'supN') return;
    const h = $('#supHint'); if (h) h.textContent = +e.target.value > 0 ? `→ zählt als ${fmt(+e.target.value / 2, 2)} bei deinem Mitstreiter` : '';
  });
  A.supSend = async ({ id }) => {
    const key = ($('#supQ') || {}).value, n = +(($('#supN') || {}).value || 0);
    if (!key || !(n > 0)) return toast('Bitte eine Menge eingeben.', 'red');
    const { data, error } = await sb().rpc('support_send', { p_to: id, p_key: key, p_reps: n });
    if (error) return toast(errMsg(error), 'red');
    if (!data.ok) return toast(data.reason === 'limit' ? 'Du hast heute schon 2× unterstützt.' : 'Für diese Quest ist heute schon genug Unterstützung da.', 'red');
    closeModal(); toast(`🤝 Gesendet: +${fmt(data.amount, 2)} für ${nameOf(id)}`, 'gold');
    S.stats.supports = (S.stats.supports || 0) + 1;
    gainXP(10, `Support für ${nameOf(id)}`, { noPenalty: true });
    // Die Wiederholungen hat der Unterstützer gemacht → sein Attribut wächst (wie bei einer erledigten Quest)
    const sq = (S.settings.quests || []).find(x => (x.key || 'q:' + x.id) === key) || { key, name: ($('#supQ option:checked') || {}).textContent || key };
    questStatGain(sq, .5);
    log(`🤝 ${nameOf(id)} unterstützt (+${fmt(data.amount, 2)})`, 'green'); save(); refresh(true);
  };

  /* ---------------- Beitritt per Anfrage ---------------- */
  async function request(codeIn) {
    const { data, error } = await sb().rpc('guild_request', { p_code: codeIn });
    if (error) throw new Error(errMsg(error));
    if (data && data.status === 'error') throw new Error(data.message || 'Anfrage nicht möglich');   // z. B. Tageslimit, unbekannter Code
    return data;
  }
  A.guildCancelRequest = async () => { await sb().rpc('guild_cancel_request'); pending = null; toast('Anfrage zurückgezogen.'); render(); };
  function pendingHtml() {
    if (!pending) return '';
    return `<section class="sys-window center"><div class="win-title gold">📨 ANFRAGE GESENDET</div>
      <p>Deine Anfrage an <b>${esc(pending.name || pending.code)}</b> wartet auf den Gildenführer.</p>
      <p class="sub">Sobald er dich annimmt, bist du automatisch in der Gilde.</p>
      <button class="btn sm ghost" data-a="guildCancelRequest">Anfrage zurückziehen</button></section>`;
  }

  /* ---------------- Admin (Gildenführer) ---------------- */
  function adminHtml() {
    if (!isLeader()) return '';
    return `<section class="sys-window admin-box">
      <div class="win-title gold">👑 GILDENFÜHRER</div>
      <h3 class="raid-h" style="color:var(--gold)">BEITRITTSANFRAGEN</h3>
      ${requests.length ? requests.map(r => `<div class="member">
          ${Cloud.avatar(r.avatar_url, r.name, 44)}
          <div class="grow" style="min-width:0"><div class="gname">${esc(r.name || 'Spieler')}</div><div class="sub" style="font-size:12px">LV ${r.level || 1} · Rang ${esc(r.rank || 'E')}</div></div>
          <button class="btn sm green" data-a="guildAnswer" data-id="${esc(r.user_id)}" data-v="1">✔</button>
          <button class="btn sm red" data-a="guildAnswer" data-id="${esc(r.user_id)}" data-v="0">✖</button></div>`).join('')
        : '<p class="sub" style="margin:4px 0">Keine offenen Anfragen.</p>'}
      ${(() => { const z = typeof Raid !== 'undefined' ? Raid.zeroHitters() : []; return z.length ? `<h3 class="raid-h" style="color:var(--gold)">DIESE WOCHE NOCH OHNE TREFFER</h3>${z.map(m => `<div class="row between" style="padding:4px 0"><span>${esc(m.name)}</span><button class="btn sm gold" data-a="guildPush" data-id="${esc(m.id)}">Push</button></div>`).join('')}` : ''; })()}
      <p class="sub" style="font-size:13px">Neue Mitstreiter treten mit dem Code bei und erscheinen hier, bis du sie annimmst. Mitglieder entfernen oder die Führung übergeben: Mitglied antippen.</p>
    </section>`;
  }
  A.guildAnswer = async ({ id, v }) => {
    const { error } = await sb().rpc('guild_answer', { p_user: id, p_accept: v === '1' });
    if (error) return toast(errMsg(error), 'red');
    toast(v === '1' ? '🎉 Angenommen!' : 'Abgelehnt.', v === '1' ? 'gold' : '');
    Cloud.refreshGuildNow(); refresh(true);
  };
  A.guildKick = ({ id }) => confirmBox(`${nameOf(id)} entfernen?`, 'Der Spieler verlässt die Gilde. Er kann später wieder eine Beitrittsanfrage stellen.', async () => {
    const { error } = await sb().rpc('guild_kick', { p_user: id });
    if (error) return toast(errMsg(error), 'red');
    toast('Mitglied entfernt.'); Cloud.refreshGuildNow(); refresh(true);
  }, 'red');
  A.guildTransfer = ({ id }) => confirmBox(`${nameOf(id)} zum Gildenführer machen?`, 'Du gibst deine Admin-Rechte ab. Das kann nur der neue Gildenführer rückgängig machen.', async () => {
    const { error } = await sb().rpc('guild_transfer', { p_user: id });
    if (error) return toast(errMsg(error), 'red');
    toast(`👑 ${nameOf(id)} ist jetzt Gildenführer.`, 'gold'); Cloud.refreshGuildNow(); refresh(true);
  }, 'gold');

  // Knöpfe im Mitglieds-Profil
  function memberActions(id) {
    if (!me() || id === me()) return '';
    return `<div class="row mt"><button class="btn gold grow" data-a="guildPush" data-id="${esc(id)}">💪 Pushen</button><button class="btn grow" data-a="guildSupport" data-id="${esc(id)}">🤝 Unterstützen</button></div>
      ${isLeader() ? `<div class="row mt"><button class="btn sm ghost grow" data-a="guildTransfer" data-id="${esc(id)}">👑 Zum Führer machen</button><button class="btn sm red grow" data-a="guildKick" data-id="${esc(id)}">Entfernen</button></div>` : ''}`;
  }

  return { refresh, chatHtml, adminHtml, pendingHtml, memberActions, afterRender, request, reset: () => { msgs = []; tmsgs = []; chan = 'gilde'; code = null; requests = []; pending = undefined; } };
})();
render();
