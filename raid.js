'use strict';
/* ============================================================
   ARISE · Wochen-Raid (Client)
   Server: supabase/raid.sql – Schaden, HP, Loot werden dort berechnet.
   Hier: Anzeige im Gilde-Reiter, Widget im Status, Treffer melden,
   Loot abholen, Meldungen (in der App + Systembenachrichtigung).
   ============================================================ */
const Raid = (() => {
  let cur = null, at = 0, loading = false, offset = 0, shownPct = null, syncTimer = null;
  const SEEN = 'arise.raidSeen';
  const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN) || '{}'); } catch { return {}; } };
  const mark = (id, k) => { const s = seen(); s[id] = s[id] || {}; s[id][k] = 1; try { localStorage.setItem(SEEN, JSON.stringify(s)); } catch { /* voll */ } };
  const was = (id, k) => !!(seen()[id] || {})[k];
  const sb = () => Cloud.sb;
  const ready = () => !!(Cloud.user && Cloud.sb && Cloud.profile && Cloud.profile.guild);
  const now = () => Date.now() + offset;
  const R = () => cur && cur.raid;
  const pct = r => r.max_hp ? Math.max(0, r.hp / r.max_hp * 100) : 0;
  const qName = k => k === '__all' ? 'Alle Tagesquests' : ((QUEST_CATALOG.find(c => c.key === k) || S.settings.quests.find(q => 'q:' + q.id === k) || {}).name || 'Quest');
  const qKey = q => q.key || ('q:' + q.id);
  const raging = r => !!r && r.status === 'defeated' && (r.rage_hp || 0) > 0;
  const ragePct = r => r.rage_max ? Math.max(0, r.rage_hp / r.rage_max * 100) : 0;
  const fightable = r => !!r && (r.status === 'active' || raging(r));
  const motto = r => (r && r.motto && r.motto.name) ? r.motto : null;
  const mottoHtml = r => motto(r) ? `<div class="raid-motto">🔥 MOTTO DER WOCHE: <b>${esc(r.motto.name)}</b> · doppelter Schaden</div>` : '';
  function left(ms) {
    if (ms <= 0) return 'beendet';
    const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
    return d ? `noch ${d} T ${h} Std` : `noch ${h} Std ${m % 60} Min`;
  }
  const bossPic = (b, size) => b.image
    ? `<img class="boss-img" src="${esc(b.image)}" alt="" style="width:${size}px;height:${size}px">`
    : `<span class="boss-icon" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .55)}px;--bc:${esc(b.color || '#ff3b5c')}">${esc(b.icon || '👹')}</span>`;

  /* ---------------- Laden ---------------- */
  async function refresh(force) {
    if (!ready() || loading || !navigator.onLine) return;
    if (!force && Date.now() - at < 45000) return;
    loading = true;
    try {
      const { data, error } = await sb().rpc('raid_current');
      if (error) throw error;
      cur = data; at = Date.now();
      if (cur && cur.server_now) offset = new Date(cur.server_now).getTime() - Date.now();
      announce();
      await claim();
      sync();
    } catch (e) { /* still – nächster Versuch beim nächsten Öffnen */ }
    loading = false;
    if (tab === 'gilde' || tab === 'status') render();
  }

  /* ---------------- Treffer melden ---------------- */
  // Alle heute erledigten Quests, die noch nicht gemeldet wurden. Der Server zählt jede Quest nur einmal pro Tag.
  function sync() { clearTimeout(syncTimer); syncTimer = setTimeout(sendHits, 1200); }
  // Quest zurückgenommen (q = null: Tagesabschluss) → gesendeten Treffer vom Server zurücknehmen lassen
  function unhit(q) {
    const k = today(), key = q ? qKey(q) : '__all';
    if (!S.raidSent || S.raidSent.day !== k || !S.raidSent.keys.includes(key)) return;   // noch nicht gesendet → nichts zu tun
    S.raidSent.keys = S.raidSent.keys.filter(x => x !== key);
    S.raidUndo = S.raidUndo && S.raidUndo.day === k ? S.raidUndo : { day: k, keys: [] };
    if (!S.raidUndo.keys.includes(key)) S.raidUndo.keys.push(key);
    sync();
  }
  async function sendUndo() {
    const k = today(); if (!S.raidUndo || S.raidUndo.day !== k || !S.raidUndo.keys.length) return 0;
    let back = 0;
    for (const key of [...S.raidUndo.keys]) {
      const { data, error } = await sb().rpc('raid_unhit', { p_quest_key: key });
      if (error) break;
      S.raidUndo.keys = S.raidUndo.keys.filter(x => x !== key);
      if (data && data.ok) back += data.damage;
    }
    save();
    if (back) toast(`Raid: ${back} Schaden zurückgenommen`);
    return back;
  }
  async function sendHits() {
    let r = R();
    if (!ready() || !navigator.onLine) return;
    if (await sendUndo()) await refresh(true);
    r = R(); if (!fightable(r) || cur.first_day) return;
    const k = today(), d = S.days[k]; if (!d || d.flags.rest) return;
    S.raidSent = S.raidSent && S.raidSent.day === k ? S.raidSent : { day: k, keys: [] };
    const keys = questList().filter(q => d.flags['q_' + q.id]).map(qKey);
    if (d.flags.questsDone) keys.push('__all');
    const todo = keys.filter(x => !S.raidSent.keys.includes(x));
    if (!todo.length) return;
    let total = 0, defeated = false, mottoHit = false, rageHit = false;
    for (const key of todo) {
      const { data, error } = await sb().rpc('raid_hit', { p_quest_key: key, p_penalty: !!S.penalty });
      if (error) break;
      if (data && data.reason === 'first_day') { cur.first_day = true; break; }
      S.raidSent.keys.push(key);
      if (data && data.ok) { total += data.damage; r.hp = data.hp; if (data.defeated) defeated = true; if (data.motto) mottoHit = true; if (data.rage) { rageHit = true; r.rage_hp = data.hp; } }
    }
    save();
    if (total) {
      toast(`${rageHit ? '🔥' : '⚔'} ${total} Schaden an ${rageHit ? 'der Raserei von ' : ''}${r.boss.name}!${mottoHit ? ' 🔥 Motto-Treffer!' : ''}${S.penalty ? ' (Strafzone: halber Schaden)' : ''}`, 'gold');
      log(`Raid: ${total} Schaden an ${r.boss.name}`, 'gold');
    }
    await refresh(true);
    if (defeated) at = 0;
  }

  /* ---------------- Loot ---------------- */
  async function claim() {
    const { data, error } = await sb().rpc('raid_claim');
    if (error || !data || !data.length) return;
    S.extraTitles = S.extraTitles || [];
    const lines = [];
    for (const w of data) {
      if (w.xp) gainXP(w.xp, w.kind === 'win' ? `Raid-Sieg über ${w.boss}` : w.kind === 'rage' ? `Raserei von ${w.boss} gebrochen` : w.kind === 'top3' ? `Top 3 im Raid gegen ${w.boss}` : `Raid-Teilnahme gegen ${w.boss}`, { noCap: true, noPenalty: true, quiet: true });
      if (w.title && !S.extraTitles.some(t => t.title === w.title)) { S.extraTitles.push({ title: w.title, badge: w.badge || '🏆', at: Date.now() }); log(`Titel freigeschaltet: „${w.title}“`, 'gold'); }
      lines.push(`<div class="loot-row"><span class="loot-b">${esc(w.badge || '🎁')}</span><div class="grow"><b>${w.kind === 'win' ? 'Sieg-Beute' : w.kind === 'rage' ? 'Raserei-Beute' : w.kind === 'top3' ? 'Top-3-Beute' : 'Teilnahme'}</b>${w.title ? `<div class="sub">Titel: ${esc(w.title)}</div>` : ''}</div><span class="orb" style="color:var(--gold)">+${w.xp} XP</span></div>`);
    }
    save();
    sysNotify('🎁 Raid-Beute erhalten', `${data.reduce((a, w) => a + (w.xp || 0), 0)} Bonus-XP${data.some(w => w.title) ? ' und neue Titel' : ''}`);
    queue(`<div class="win-title">🎁 RAID-BEUTE</div>
      <p class="center sub">Das System verteilt die Beute.</p>${lines.join('')}
      <p class="sub center" style="font-size:13px">Raid-XP zählen zusätzlich. Titel findest du im Status unter „Titel“.</p>
      <button class="btn gold block mt" data-a="close">Einsammeln</button>`);
  }

  /* ---------------- Meldungen ---------------- */
  const modals = [];
  function queue(html) { modals.push(html); pump(); }
  function pump() {
    if (!modals.length || !$('#modal').classList.contains('hidden') || !S.player.name) return;
    openModal(modals.shift(), () => setTimeout(pump, 250));
  }
  async function sysNotify(title, body) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'arise-raid' });
      else new Notification(title, { body, icon: 'icons/icon-192.png' });
    } catch { /* egal */ }
  }
  function announce() {
    if (!cur) return;
    const r = R(), p = cur.previous;
    // Vorwoche: entkommen
    if (p && p.status === 'escaped' && !was('p' + p.id, 'end')) {
      mark('p' + p.id, 'end');
      queue(`<div class="win-title red">[ SYSTEM ] BOSS ENTKOMMEN</div>
        <div class="center">${bossPic(p.boss, 90)}<p style="font-size:18px;font-weight:700;margin:8px 0 2px">${esc(p.boss.name)} ist entkommen.</p>
        <p class="sub">Die Gilde hat es letzte Woche nicht geschafft. Wer Schaden gemacht hat, erhält Teilnahme-XP.</p></div>
        <button class="btn primary block mt" data-a="close">Verstanden</button>`);
    }
    if (!r) return;
    const b = r.boss, P = pct(r);
    const sid = r.id + '|' + b.name;   // neuer Boss im selben Raid (z. B. neu ausgelost) → neue Meldung
    if (!was(sid, 'spawn')) {
      mark(sid, 'spawn');
      sysNotify('[ SYSTEM ] Ein Boss ist erschienen!', `${b.name} (${b.series}) bedroht eure Gilde.${motto(r) ? ` Motto: ${r.motto.name} – doppelter Schaden!` : ''}`);
      queue(`<div class="raid-alert" style="--bc:${esc(b.color || '#ff3b5c')}">
        <div class="win-title red">[ SYSTEM ] EIN BOSS IST ERSCHIENEN!</div>
        <div class="center">${bossPic(b, 120)}
          <div class="raid-tier">RANG ${esc(b.tier)}</div>
          <div class="raid-name">${esc(b.name)}</div><div class="sub">${esc(b.series)}</div>
          <p style="font-style:italic;margin:10px 0">„${esc(b.lore)}“</p>
          <p><b class="orb">${fmt(r.max_hp)} HP</b> · ${left(new Date(r.ends_at).getTime() - now())}</p>
          ${mottoHtml(r)}
          <p class="sub" style="font-size:14px">Jede erledigte Quest trifft den Boss. Besiegt ihn gemeinsam bis Sonntag 24:00 Uhr.</p>
          ${cur.first_day ? '<p style="color:var(--gold)">Deine ersten Quests starten morgen – dann kannst du in den Kampf einsteigen.</p>' : ''}</div>
        <button class="btn red block mt" data-a="raidGo">⚔ In den Kampf</button></div>`);
      mark(r.id, 'h50'); if (P <= 10) mark(r.id, 'h10');   // Spawn-Meldung reicht
      return;
    }
    if (r.status === 'defeated' && !was(r.id, 'end')) {
      mark(r.id, 'end'); if (raging(r)) mark(r.id, 'rage_start');
      sysNotify('[ SYSTEM ] Boss besiegt!', `${b.name} wurde von eurer Gilde besiegt.`);
      const top = (cur.ranking || [])[0];
      queue(`<div class="win-title" style="color:var(--gold)">[ SYSTEM ] BOSS BESIEGT</div>
        <div class="center">${bossPic(b, 110)}<div class="raid-name" style="color:var(--gold)">${esc(b.name)}</div>
        <p>Eure Gilde hat gesiegt! ${top ? `Meister Schaden: <b>${esc(top.name)}</b> (${fmt(top.damage)})` : ''}</p>
        ${raging(r) ? '<p style="color:#ff8c3a;font-weight:700">🔥 RASEREI! Der Boss erhebt sich in Elite-Form. Weiter angreifen – Bonus-Beute für alle, die mitmachen!</p>' : '<p class="sub">Nächsten Montag erscheint ein neuer Boss.</p>'}</div>
        <button class="btn gold block mt" data-a="${raging(r) ? 'raidGo' : 'close'}">${raging(r) ? '🔥 Weiterkämpfen' : 'Triumph'}</button>`);
      return;
    }
    if (raging(r) && !was(r.id, 'rage_start')) {
      mark(r.id, 'rage_start');
      sysNotify('[ SYSTEM ] RASEREI!', `${b.name} erhebt sich in Elite-Form. Bonus-Beute für alle, die jetzt noch treffen!`);
      queue(`<div class="win-title" style="color:#ff8c3a">[ SYSTEM ] RASEREI!</div>
        <div class="center">${bossPic(b, 110)}<div class="raid-name" style="color:#ff8c3a">${esc(b.name)}</div>
        <p>Der Boss ist besiegt – aber er erhebt sich in <b>Elite-Form</b> mit ${fmt(r.rage_max)} HP.</p>
        <p class="sub">Jede Quest trifft weiter. Brecht die Raserei bis Sonntag 24:00 – Bonus-Beute: <b style="color:#ff8c3a">+100 XP & Titel</b>.</p></div>
        <button class="btn gold block mt" data-a="raidGo">🔥 Weiterkämpfen</button>`);
      return;
    }
    if (r.status === 'defeated' && r.rage_defeated_at && !was(r.id, 'rage_end')) {
      mark(r.id, 'rage_end');
      toast(`🔥 Die Raserei von ${b.name} ist gebrochen!`, 'gold');
    }
    // Erinnerung: ab Mittwoch noch kein Treffer
    const myDmg0 = ((cur.ranking || []).find(x => x.user_id === Cloud.user.id) || {}).damage || 0;
    const wd0 = (new Date(now()).getDay() + 6) % 7;
    if (fightable(r) && !cur.first_day && wd0 >= 2 && myDmg0 === 0 && !was(r.id, 'nohit')) {
      mark(r.id, 'nohit');
      queue(`<div class="win-title red">[ SYSTEM ] DEINE GILDE BRAUCHT DICH</div>
        <div class="center">${bossPic(b, 90)}<p style="font-size:17px;font-weight:700">Du hast ${esc(b.name)} diese Woche noch nicht getroffen.</p>
        <p>Jede erledigte Quest ist ein Treffer${motto(r) ? ` – ${esc(r.motto.name)} zählt doppelt` : ''}.</p></div>
        <button class="btn red block mt" data-a="close">Los geht's</button>`);
    }
    if (r.status !== 'active') return;
    if (P <= 10 && !was(r.id, 'h10')) { mark(r.id, 'h10'); mark(r.id, 'h50'); sysNotify('[ SYSTEM ] Der Boss wankt!', `${b.name} hat nur noch ${Math.ceil(P)} % HP. Gebt ihm den Rest!`); toast(`⚔ ${b.name} wankt – nur noch ${Math.ceil(P)} % HP!`, 'gold'); }
    else if (P <= 50 && !was(r.id, 'h50')) { mark(r.id, 'h50'); sysNotify('[ SYSTEM ] Halbzeit!', `${b.name} hat nur noch die Hälfte seiner HP.`); toast(`⚔ ${b.name} ist auf ${Math.ceil(P)} % HP!`, 'gold'); }
    const wd = (new Date(now()).getDay() + 6) % 7;   // 0 = Montag … 4 = Freitag
    if (wd >= 4 && P > 30 && !was(r.id, 'fri')) {
      mark(r.id, 'fri');
      sysNotify('[ SYSTEM ] Der Boss entkommt bald!', `${b.name} hat noch ${Math.ceil(P)} % HP – ${left(new Date(r.ends_at).getTime() - now())}.`);
      queue(`<div class="win-title red">[ WARNUNG ]</div>
        <div class="center">${bossPic(b, 80)}<p style="font-size:17px;font-weight:700">${esc(b.name)} hat noch ${Math.ceil(P)} % HP.</p>
        <p>Am Sonntag um 24:00 Uhr entkommt er. Erledigt eure Quests!</p></div>
        <button class="btn red block mt" data-a="raidGo">⚔ Zum Raid</button>`);
    }
  }
  A.raidGo = () => { closeModal(); tab = 'gilde'; render(); window.scrollTo(0, 0); };
  A.raidNotify = async () => {
    if (!('Notification' in window)) return toast('Dieses Gerät unterstützt keine Benachrichtigungen. Auf dem iPhone: App zuerst zum Home-Bildschirm hinzufügen.');
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? '🔔 Raid-Meldungen aktiviert' : 'Benachrichtigungen wurden nicht erlaubt.', p === 'granted' ? 'gold' : 'red');
    render();
  };

  /* ---------------- Design 2: Schaden & Kampfverlauf zum Aufklappen ---------------- */
  function fightD2(r, rank, feed, me) {
    const top = rank.length ? rank[0].damage || 1 : 1, total = rank.reduce((a, x) => a + (x.damage || 0), 0);
    const roleCls = id => typeof Review !== 'undefined' && Review.roleCls ? Review.roleCls(id) : '';
    return `<details class="acc raid-more"><summary><span class="tile"><svg class="ic" viewBox="0 0 24 24"><use href="#i-swords"/></svg></span><div class="grow"><div class="qn">Schaden &amp; Kampfverlauf</div><div class="qp">${rank.length} Kämpfer · ${fmt(total)} Schaden</div></div><svg class="ic chev" viewBox="0 0 24 24"><use href="#i-chev"/></svg></summary>
      <div class="body">
      ${rank.length ? rank.map((x, i) => `<div class="dmg ${x.user_id === me ? 'me' : ''}"><span class="pos">${i + 1}</span>${Cloud.avatar(x.user_id === me ? (Cloud.myAvatar() || x.avatar_url) : x.avatar_url, x.name, 30, roleCls(x.user_id))}<div class="grow"><div class="row between"><span class="dn">${esc(x.name || 'Spieler')}${typeof Review !== 'undefined' ? Review.tag(x.user_id) : ''}</span><b>${fmt(x.damage)}</b></div><div class="dbar"><i style="width:${Math.max(2, (x.damage || 0) / top * 100).toFixed(1)}%"></i></div></div></div>`).join('')
        : '<p class="empty" style="padding:8px">Noch kein Treffer. Wer schlägt zuerst zu?</p>'}
      ${feed.length ? `<h3 class="raid-h">KAMPFVERLAUF</h3>${feed.slice(0, 12).map(f => `<div class="feed"><span class="ft">${Cloud.ago(new Date(f.created_at).getTime())}</span><span class="grow"><b>${esc(f.name || 'Spieler')}</b> trifft mit „${esc(qName(f.quest_key))}“${motto(r) && f.quest_key === r.motto.key ? ' <span class="motto-t">Motto</span>' : ''}</span><span class="fd">−${f.damage}</span></div>`).join('')}` : ''}
      </div></details>`;
  }

  /* ---------------- Ansicht: Gilde-Reiter ---------------- */
  function html() {
    if (!ready()) return '';
    if (!cur) return `<section class="sys-window raid"><div class="win-title red">⚔ WOCHEN-RAID</div><p class="empty">Das System sucht einen Boss…</p></section>`;
    const r = R(); if (!r) return '';
    const b = r.boss, P = pct(r), me = Cloud.user.id;
    const rank = cur.ranking || [], feed = cur.feed || [];
    const ends = new Date(r.ends_at).getTime() - now();
    const myDmg = (rank.find(x => x.user_id === me) || {}).damage || 0;
    const state = r.status === 'defeated' ? '<div class="raid-state win">BESIEGT</div>' : r.status === 'escaped' ? '<div class="raid-state lost">ENTKOMMEN</div>' : '';
    const notifBtn = ('Notification' in window) && Notification.permission === 'default'
      ? '<button class="btn sm ghost block mt" data-a="raidNotify">🔔 Raid-Meldungen aufs Handy</button>' : '';
    return `<section class="sys-window raid" style="--bc:${esc(b.color || '#ff3b5c')}">
      <div class="win-title red">⚔ WOCHEN-RAID</div>
      <div class="raid-head">
        <div class="raid-pic">${bossPic(b, 96)}${state}</div>
        <div class="grow" style="min-width:0">
          <div class="raid-tier">RANG ${esc(b.tier)}</div>
          <div class="raid-name">${esc(b.name)}</div>
          <div class="sub" style="font-size:13px">${esc(b.series)}</div>
          <div class="sub raid-lore">„${esc(b.lore)}“</div>
        </div>
      </div>
      ${mottoHtml(r)}
      <div class="row between mt"><span class="orb" style="font-size:12px">HP</span><span><b class="orb">${fmt(r.hp)}</b> / ${fmt(r.max_hp)} · ${Math.ceil(P)} %</span></div>
      <div class="bar raid-hp"><i data-hp="${P}" style="width:${shownPct === null ? P : shownPct}%"></i></div>
      <div class="row between sub" style="font-size:13px;margin-top:4px"><span>⏳ ${r.status === 'active' ? left(ends) + ' (So 24:00)' : raging(r) ? 'Boss besiegt – Raserei läuft' : 'Raid beendet'}</span><span>Dein Schaden: <b style="color:var(--gold)">${fmt(myDmg)}</b></span></div>
      ${r.status === 'defeated' && r.rage_max ? `<div class="rage-box ${raging(r) ? '' : 'done'}">
        <div class="rage-title">${raging(r) ? '🔥 RASEREI-PHASE' : '🔥 RASEREI GEBROCHEN'}</div>
        <div class="row between" style="font-size:14px"><span>Elite-Form</span><span><b class="orb">${fmt(r.rage_hp)}</b> / ${fmt(r.rage_max)}</span></div>
        <div class="bar rage-bar"><i style="width:${ragePct(r)}%"></i></div>
        <div class="sub" style="font-size:13px;margin-top:4px">${raging(r) ? `Bonus-Beute: <b style="color:#ff8c3a">+100 XP & Titel</b> für alle, die jetzt noch treffen · ${left(ends)}` : 'Bonus-Beute wurde verteilt.'}</div>
      </div>` : ''}
      ${cur.first_day ? '<p class="raid-note">Deine ersten Quests starten morgen – dann kannst du in den Kampf einsteigen.</p>'
        : r.status === 'active' ? `<p class="raid-note">Jede erledigte Tagesquest = <b>Treffer</b>, alle Quests = <b>Bonus-Treffer</b>.${S.penalty ? ' <span style="color:var(--red)">Strafzone: halber Schaden.</span>' : ''}</p>` : ''}
      ${typeof D2 !== 'undefined' && D2.on() ? fightD2(r, rank, feed, me) : `
      <h3 class="raid-h">SCHADENS-RANGLISTE</h3>
      ${rank.length ? rank.map((x, i) => `<div class="raid-rank ${x.user_id === me ? 'me' : ''}"><span class="gpos ${i === 0 ? 'first' : ''}">${i === 0 ? '👑' : i + 1}</span>${Cloud.avatar(x.user_id === me ? (Cloud.myAvatar() || x.avatar_url) : x.avatar_url, x.name, 34)}<span class="grow">${esc(x.name || 'Spieler')}${typeof Review !== 'undefined' ? Review.tag(x.user_id) : ''}</span><b class="orb">${fmt(x.damage)}</b></div>`).join('')
        : '<p class="empty" style="padding:8px">Noch kein Treffer. Wer schlägt zuerst zu?</p>'}
      ${feed.length ? `<h3 class="raid-h">KAMPFVERLAUF</h3><div class="raid-feed">${feed.slice(0, 8).map(f => `<div><span class="sub">${Cloud.ago(new Date(f.created_at).getTime())}</span> <b>${esc(f.name || 'Spieler')}</b> trifft mit „${esc(qName(f.quest_key))}“ <span style="color:var(--red)">−${f.damage}</span>${motto(r) && f.quest_key === r.motto.key ? ' 🔥' : ''}</div>`).join('')}</div>` : ''}`}
      <div class="row mt"><button class="btn sm ghost grow" data-a="raidHistory">🏆 Trophäen</button>${cur.leader ? '<label class="btn sm ghost grow" style="text-align:center">🖼 Boss-Bild<input type="file" id="bossImg" accept="image/jpeg,image/png,image/webp" hidden></label>' : ''}<button class="btn sm ghost" data-a="raidRefresh">⟳</button></div>
      ${notifBtn}
    </section>`;
  }
  // HP-Balken nach dem Zeichnen animiert auf den neuen Stand fahren lassen
  function afterRender() {
    const el = document.querySelector('.raid-hp > i'); if (!el) return;
    const target = +el.dataset.hp;
    if (shownPct !== null && shownPct !== target) requestAnimationFrame(() => requestAnimationFrame(() => { el.style.width = target + '%'; }));
    shownPct = target;
  }
  A.raidRefresh = () => refresh(true);

  /* ---------------- Widget im Status ---------------- */
  function mini(inner) {
    const r = R(); if (!ready() || !r) return '';
    const b = r.boss, P = pct(r), tag = inner ? 'div' : 'section';
    return `<${tag} class="${inner ? 'raid-mini in' : 'sys-window raid-mini'}" data-a="raidGo" style="--bc:${esc(b.color || '#ff3b5c')}">
      ${bossPic(b, 44)}
      <div class="grow" style="min-width:0">
        <div class="row between"><b class="raid-mname">${esc(b.name)}</b><span class="sub" style="font-size:12px;white-space:nowrap">${r.status === 'active' ? left(new Date(r.ends_at).getTime() - now()) : raging(r) ? '🔥 Raserei' : r.status === 'defeated' ? '✔ besiegt' : 'entkommen'}</span></div>
        <div class="bar ${raging(r) ? 'rage-bar' : 'raid-hp-mini'}"><i style="width:${raging(r) ? ragePct(r) : P}%"></i></div>
      </div><span style="color:var(--red)">›</span></${tag}>`;
  }

  /* ---------------- Trophäen ---------------- */
  A.raidHistory = async () => {
    const { data, error } = await sb().rpc('raid_history');
    if (error) return toast(Cloud.errText(error), 'red');
    const list = data || [];
    openModal(`<div class="win-title" style="color:var(--gold)">🏆 TROPHÄEN DER GILDE</div>
      ${list.length ? list.map(t => `<div class="trophy ${t.status}">
        ${bossPic(t.boss, 46)}
        <div class="grow" style="min-width:0"><b>${esc(t.boss.name)}</b> <span class="sub" style="font-size:12px">Woche ab ${deDate(t.week_start)}</span>
          <div style="font-size:13px">${t.status === 'defeated' ? '<span style="color:var(--gold)">✔ Besiegt</span>' : '<span style="color:var(--red)">✖ Entkommen</span>'} · dein Schaden ${fmt(t.my_damage)}</div>
          ${(t.my_rewards || []).filter(w => w.title).map(w => `<span class="chip" style="font-size:11px">${esc(w.badge || '')} ${esc(w.title)}</span>`).join(' ')}</div></div>`).join('')
        : '<p class="empty">Noch keine abgeschlossenen Raids. Die erste Trophäe gibt es nach dieser Woche.</p>'}
      <button class="btn primary block mt" data-a="close">Schließen</button>`);
  };

  /* ---------------- Boss-Bild (nur Gildenführer) ---------------- */
  document.addEventListener('change', async e => {
    if (e.target.id !== 'bossImg' || !e.target.files[0]) return;
    const r = R(); if (!r || !cur.leader) return;
    const file = e.target.files[0];
    if (file.size > 2 * 1024 * 1024) return toast('Bild ist zu groß (max. 2 MB).', 'red');
    try {
      toast('Boss-Bild wird hochgeladen…');
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${Cloud.profile.guild}/${r.id}-${Date.now()}.${ext}`;
      const up = await sb().storage.from('boss-images').upload(path, file, { contentType: file.type, upsert: false });
      if (up.error) throw up.error;
      const url = sb().storage.from('boss-images').getPublicUrl(path).data.publicUrl;
      const { error } = await sb().rpc('raid_set_image', { p_raid: r.id, p_url: url });
      if (error) throw error;
      toast('Boss-Bild gespeichert ✔', 'gold'); refresh(true);
    } catch (err) { toast('Bild konnte nicht gespeichert werden: ' + Cloud.errText(err), 'red'); }
  });

  // Regelmäßig aktualisieren, solange die App offen ist
  setInterval(() => { if (!document.hidden && (tab === 'gilde' || tab === 'status')) refresh(); }, 60000);
  setInterval(() => { if (!document.hidden && tab === 'gilde' && R()) { const el = document.querySelector('.raid-hp'); if (el) render(); } }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });

  const zeroHitters = () => { if (!cur || !fightable(R())) return []; const hit = new Set((cur.ranking || []).map(x => x.user_id)); return (Cloud.members || []).filter(m => !hit.has(m.id)); };
  return { zeroHitters, refresh, sync, unhit, html, mini, afterRender, reset: () => { cur = null; at = 0; shownPct = null; } };
})();
render();
