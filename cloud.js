'use strict';
/* ============================================================
   ARISE Cloud: Konto, Profil(bild), Spielstand-Sync, Gilde
   Backend: Supabase (Einrichtung: supabase/setup.sql)
   Die App bleibt "local-first": ohne Konto oder offline funktioniert alles lokal.
   ============================================================ */
const CLOUD_URL = 'https://ymyuxqmyxekwhebcbgxh.supabase.co';
const CLOUD_KEY = 'sb_publishable_USZg0jiCPQRbXQY1OkgDEQ_H3z2Tbys';  // öffentlich (publishable) – Schutz über RLS

const Cloud = (() => {
  const APP_URL = location.origin + location.pathname.replace(/index\.html$/, '');
  const GUILD_CACHE = 'arise.guildCache';
  let sb = null, user = null, profile = null;
  let status = 'off';            // off | syncing | pending | idle | offline | error | conflict
  let lastSync = 0, lastError = '', pushTimer = null, pushing = false, conflictRow = null;
  let guild = [], guildAt = 0, guildMode = 'total', guildName = null, guildLeader = null, guildRow = false;
  try { guildName = localStorage.getItem('arise.guildName'); } catch { guildName = null; }
  try { guild = JSON.parse(localStorage.getItem(GUILD_CACHE) || '[]'); } catch { guild = []; }

  const configured = () => !!(CLOUD_URL && CLOUD_KEY && window.supabase);
  const hasProgress = s => !!(s && s.player && s.player.name && ((s.workouts || []).length || (s.player.totalXp || 0) > 0 || Object.keys(s.days || {}).length > 1));
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} Min.` : `vor ${Math.round(m / 60)} Std.`; };
  const initials = n => (n || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const errText = e => {
    const m = (e && (e.message || e.error_description || String(e))) || 'Unbekannter Fehler';
    if (/Invalid login credentials/i.test(m)) return 'E-Mail oder Passwort falsch.';
    if (/Email not confirmed/i.test(m)) return 'Bitte zuerst den Bestätigungslink in deiner E-Mail öffnen.';
    if (/already registered|already exists/i.test(m)) return 'Für diese E-Mail gibt es schon ein Konto – bitte anmelden.';
    if (/Password should be at least/i.test(m)) return 'Das Passwort muss mindestens 6 Zeichen haben.';
    if (/rate limit|too many/i.test(m)) return 'Zu viele Versuche – bitte ein paar Minuten warten.';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Keine Verbindung zum Server.';
    return m;
  };

  /* ---------------- Start & Anmeldestatus ---------------- */
  // Passwort-Reset: Link aus der Mail führt mit type=recovery zurück in die App
  let recovery = false, recoveryDone = null;
  function init() {
    if (!configured()) return;
    const back = location.hash + '&' + location.search;
    recovery = /type=recovery/.test(back);
    const linkErr = /error_code=([^&]+)/.exec(back);
    if (linkErr) setTimeout(() => linkErrorModal(decodeURIComponent(linkErr[1])), 300);
    sb = window.supabase.createClient(CLOUD_URL, CLOUD_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'arise.auth' }
    });
    sb.auth.onAuthStateChange((event, session) => {
      // Keine Supabase-Aufrufe direkt im Callback (Deadlock-Gefahr) → setTimeout
      if (event === 'PASSWORD_RECOVERY') { recovery = true; if (user) setTimeout(newPasswordModal, 0); }
      const u = session ? session.user : null;
      if ((u && u.id) !== (user && user.id)) {
        user = u;
        if (user) setTimeout(afterLogin, 0);
        else { profile = null; status = 'off'; render(); }
      }
    });
    addEventListener('online', () => { if (user && S.cloud && S.cloud.dirty) push(); });
    document.addEventListener('visibilitychange', () => {
      if (!user) return;
      if (document.hidden) { if (S.cloud && S.cloud.dirty) { clearTimeout(pushTimer); push(); } }
      else { reconcile().catch(() => {}); refreshGuild(); syncSteps(); }
    });
  }

  async function afterLogin() {
    status = 'syncing'; chip();
    // Erst das neue Passwort setzen lassen – sonst überdecken andere Fenster (Spielstand, Name) die Eingabe
    if (recovery) await new Promise(res => { recoveryDone = res; newPasswordModal(); });
    try {
      await loadProfile();
      await reconcile();
      await ensureAvatarUploaded();
      syncSteps();
      if (!S.player.name) { S.player.name = profile?.name || user.user_metadata?.name || ''; save(); }
      if (!S.player.name) intro();
      refreshGuild(true);
      if (typeof Raid !== 'undefined') Raid.refresh(true);
    } catch (e) { status = navigator.onLine ? 'error' : 'offline'; lastError = errText(e); }
    render();
  }

  async function loadProfile() {
    const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw error;
    if (data) profile = data;
    else {
      const name = (S.player.name || user.user_metadata?.name || 'Spieler').slice(0, 30);
      const ins = await sb.from('profiles').insert({ id: user.id, name }).select().single();
      if (ins.error) throw ins.error;
      profile = ins.data;
    }
    S.profile = S.profile || {};
    if (S.profile.avatarUrl === undefined && !S.profile.avatar && profile.avatar_url) S.profile.avatarUrl = profile.avatar_url;
    if (!S.profile.motto && profile.motto) S.profile.motto = profile.motto;
  }

  /* ---------------- Spielstand abgleichen ---------------- */
  async function reconcile() {
    if (!user) return;
    const { data: row, error } = await sb.from('saves').select('data,updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    const meta = S.cloud || {};
    const mine = meta.userId === user.id;
    if (!row) { attach(null); return push(true); }                       // erstes Mal: Gerätestand hochladen
    if (mine) {
      if (row.updated_at === meta.syncedAt) { if (meta.dirty) return push(); status = 'idle'; lastSync = lastSync || Date.now(); return chip(); }
      if (!meta.dirty) return adopt(row);                                // anderes Gerät war neuer
      return conflict(row);                                              // beide geändert
    }
    if (!hasProgress(S)) return adopt(row);                              // leeres Gerät → Cloud laden
    return conflict(row, true);                                          // Gerät hat fremde/unverbundene Daten
  }
  function attach(syncedAt) { S.cloud = { userId: user.id, syncedAt, dirty: true }; }
  function adopt(row) {
    if (hasProgress(S) && !(S.cloud && S.cloud.userId === user.id)) localStorage.setItem(KEY + '.beforeCloud', JSON.stringify(S));
    const d = row.data || {};
    d.cloud = { userId: user.id, syncedAt: row.updated_at, dirty: false };
    localStorage.setItem(KEY, JSON.stringify(d));
    S = load();
    status = 'idle'; lastSync = Date.now(); conflictRow = null;
    toast('☁ Spielstand aus der Cloud geladen');
    render();
  }
  function conflict(row, foreign) {
    status = 'conflict'; conflictRow = row; chip();
    const when = new Date(row.updated_at).toLocaleString('de-DE');
    openModal(`<div class="win-title">☁ ZWEI SPIELSTÄNDE</div>
      <p class="center sub">${foreign ? 'Auf diesem Gerät gibt es bereits einen Spielstand, und in deinem Konto liegt ein anderer.' : 'Dein Spielstand wurde auf einem anderen Gerät geändert, während hier auch gespielt wurde.'} Welcher soll gelten?</p>
      <div class="box-choice" data-a="cloudTake">
        <b>☁ Cloud-Spielstand laden</b><span>Stand vom ${esc(when)}<br>${esc(summaryOf(row.data))}</span></div>
      <div class="box-choice" data-a="cloudKeep">
        <b>📱 Diesen Gerätestand behalten</b><span>${esc(summaryOf(S))}<br>überschreibt den Cloud-Stand</span></div>
      <p class="sub center">Der nicht gewählte Stand wird als Sicherheitskopie auf diesem Gerät aufbewahrt.</p>`);
  }
  A.cloudTake = () => { if (!conflictRow) return; localStorage.setItem(KEY + '.beforeCloud', JSON.stringify(S)); modalOnClose = null; closeModal(); adopt(conflictRow); };
  A.cloudKeep = () => {
    if (!conflictRow) return;
    localStorage.setItem(KEY + '.cloudCopy', JSON.stringify(conflictRow.data));
    attach(conflictRow.updated_at); const row = conflictRow; conflictRow = null;
    modalOnClose = null; closeModal(); save(); push(true, row.updated_at);
  };

  function schedule() {
    if (!user || !S.cloud) return;
    if (status !== 'conflict') { status = navigator.onLine ? 'pending' : 'offline'; chip(); }
    clearTimeout(pushTimer); pushTimer = setTimeout(() => push(), 4000);
  }
  async function push(force, expect) {
    if (!user || !S.cloud) return;
    if (pushing) { clearTimeout(pushTimer); pushTimer = setTimeout(() => push(force), 1500); return; }
    if (!navigator.onLine) { status = 'offline'; return chip(); }
    if (status === 'conflict' && !force) return;
    pushing = true; status = 'syncing'; chip();
    try {
      // Wurde die Cloud inzwischen von einem anderen Gerät geändert?
      const cur = await sb.from('saves').select('updated_at').eq('user_id', user.id).maybeSingle();
      if (cur.error) throw cur.error;
      const base = expect || S.cloud.syncedAt;
      if (!force && cur.data && base && cur.data.updated_at !== base) {
        pushing = false;
        const full = await sb.from('saves').select('data,updated_at').eq('user_id', user.id).single();
        if (full.error) throw full.error;
        return conflict(full.data);
      }
      const data = JSON.parse(JSON.stringify({ ...S, cloud: undefined }));
      const res = await sb.from('saves').upsert({ user_id: user.id, data }).select('updated_at').single();
      if (res.error) throw res.error;
      S.cloud.syncedAt = res.data.updated_at; S.cloud.dirty = false;
      save({ fromCloud: true });
      await pushProfile();
      status = 'idle'; lastSync = Date.now(); lastError = '';
    } catch (e) {
      status = navigator.onLine ? 'error' : 'offline'; lastError = errText(e);
    }
    pushing = false; chip();
  }
  function weekXP() {
    const ws = weekStart(today());
    return Object.entries(S.xpDays || {}).reduce((a, [k, v]) => a + (weekStart(k) === ws ? v : 0), 0);
  }
  async function pushProfile() {
    const P = S.player;
    const row = {
      id: user.id, name: (P.name || 'Spieler').slice(0, 30), motto: ((S.profile && S.profile.motto) || '').slice(0, 80),
      level: P.level, rank: rankOf(P.level), title: P.title || '', total_xp: Math.round(P.totalXp),
      week_xp: Math.round(weekXP()), week_start: weekStart(today()), streak: S.stats.streak, best_streak: S.stats.bestStreak,
      bosses: S.stats.bosses, dungeons: S.workouts.length, penalty: !!S.penalty,
      tower: Math.min(100, Math.max(0, (S.tower && S.tower.max) || 0))
    };
    if (S.profile && S.profile.avatarUrl) row.avatar_url = S.profile.avatarUrl;
    else if (S.profile && S.profile.avatarUrl === '') row.avatar_url = null;
    // Spielwerte prüft der Server (profile_sync, supabase/fix_security_2026-12.sql); direkt änderbar sind nur Name, Motto, Bild, Titel.
    let { data, error } = await sb.rpc('profile_sync', { p: row });
    if (error && /PGRST202|42883|profile_sync/.test((error.code || '') + ' ' + (error.message || ''))) {
      ({ data, error } = await sb.from('profiles').upsert(row).select().single());   // Server noch ohne Sicherheits-Update
    }
    if (error) throw error;
    profile = data;
    const me = guild.find(g => g.id === user.id); if (me) Object.assign(me, data);
  }

  /* ---------------- Gilde ---------------- */
  async function refreshGuild(force) {
    if (!user || !profile || !profile.guild) { guild = []; guildName = null; guildLeader = null; guildRow = false; return; }
    if (!force && Date.now() - guildAt < 60000) return;
    if (!navigator.onLine) return;
    const { data, error } = await sb.from('profiles')
      .select('id,name,motto,avatar_url,level,rank,title,total_xp,week_xp,week_start,streak,best_streak,bosses,dungeons,penalty,updated_at')
      .eq('guild', profile.guild);
    if (error) return;
    guild = data; guildAt = Date.now();
    const gn = await sb.from('guilds').select('name,created_by').eq('code', profile.guild).maybeSingle();
    if (!gn.error) { guildRow = !!gn.data; guildName = gn.data ? gn.data.name : null; guildLeader = gn.data ? gn.data.created_by : null; try { guildName ? localStorage.setItem('arise.guildName', guildName) : localStorage.removeItem('arise.guildName'); } catch { /* egal */ } }
    try { localStorage.setItem(GUILD_CACHE, JSON.stringify(guild)); } catch { /* voll */ }
    if (tab === 'status' || tab === 'gilde') render();
  }
  const GUILD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  async function setGuild(code) {
    const { data, error } = await sb.from('profiles').update({ guild: code }).eq('id', user.id).select().single();
    if (error) throw error;
    profile = data; guildAt = 0; guildName = null; guildLeader = null; guildRow = false;
    await refreshGuild(true);
    if (typeof Raid !== 'undefined') { Raid.reset(); Raid.refresh(true); }
  }
  const gTitle = () => guildName || 'Gilde ohne Namen';
  const leaderGone = () => !!guildLeader && guild.length > 0 && !guild.some(g => g.id === guildLeader);
  const canRename = () => !!user && (!guildRow || guildLeader === user.id || leaderGone());
  const leaderName = () => { const g = guild.find(x => x.id === guildLeader); return g ? g.name : null; };
  async function saveGuildName(name) {
    name = String(name || '').trim().slice(0, 30);
    if (!name) return toast('Bitte einen Namen eingeben.', 'red');
    if (!canRename()) return toast('Nur der Gildenführer darf den Namen ändern.', 'red');
    const q = guildRow
      ? sb.from('guilds').update({ name, created_by: user.id }).eq('code', profile.guild).select('name,created_by').single()
      : sb.from('guilds').insert({ code: profile.guild, name, created_by: user.id }).select('name,created_by').single();
    const { data, error } = await q;
    if (error) return toast(/row-level|0 rows|PGRST116/i.test(error.message || '') ? 'Nur der Gildenführer darf den Namen ändern.' : errText(error), 'red');
    guildRow = true; guildLeader = data.created_by; guildName = data.name; try { localStorage.setItem('arise.guildName', guildName); } catch { /* egal */ }
    log(`Gilde benannt: „${guildName}“`, 'gold'); toast(`Gilde heißt jetzt „${guildName}“`, 'gold');
    save(); render();
  }
  function namePrompt(title, val, cb) {
    openModal(`<div class="win-title">${esc(title)}</div>
      <input id="gnIn" class="input" maxlength="30" value="${esc(val || '')}" placeholder="z. B. Die Schattenjäger">
      <p class="sub center" style="font-size:13px">Alle Mitglieder sehen den Namen. Ändern darf ihn nur der Gildenführer.</p>
      <div class="row mt"><button class="btn ghost grow" data-a="close">Abbrechen</button><button class="btn gold grow" data-a="gnOk">Speichern</button></div>`);
    namePrompt.cb = cb; setTimeout(() => { const i = $('#gnIn'); if (i) { i.focus(); i.select(); } }, 60);
  }
  A.gnOk = () => { const v = ($('#gnIn') || {}).value; const cb = namePrompt.cb; modalOnClose = null; closeModal(); cb(v); };
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'gnIn') A.gnOk(); });
  A.guildRename = () => canRename() ? namePrompt(leaderGone() ? 'FÜHRUNG ÜBERNEHMEN & BENENNEN' : 'GILDE BENENNEN', guildName || '', saveGuildName) : toast(`Nur der Gildenführer${leaderName() ? ` (${leaderName()})` : ''} darf den Namen ändern.`);

  A.guildCreate = async () => {
    let code = 'ARISE-'; for (let i = 0; i < 6; i++) code += GUILD_CHARS[Math.floor(Math.random() * GUILD_CHARS.length)];
    try { await setGuild(code); const ins = await sb.from('guilds').insert({ code, name: 'Gilde', created_by: user.id }).select('name,created_by').single(); if (!ins.error) { guildRow = true; guildLeader = user.id; guildName = ins.data.name; } log(`Gilde gegründet (${code}) – du bist Gildenführer.`, 'gold'); save(); afterGuildChange(); namePrompt('WIE HEISST EURE GILDE?', 'Die Schattenjäger', saveGuildName); }
    catch (e) { toast(errText(e), 'red'); }
  };
  A.guildJoin = async ({ src } = {}) => {
    const code = (($('#' + (src || 'guildCode')) || {}).value || '').toUpperCase().replace(/\s+/g, '').trim();
    if (!/^[A-Z0-9-]{4,20}$/.test(code)) return toast('Ungültiger Gilden-Code.', 'red');
    try {
      const res = await Guild.request(code);
      if (res.status === 'pending') { toast(`📨 Anfrage an „${res.name || code}“ gesendet – der Gildenführer muss dich annehmen.`, 'gold'); log(`Beitrittsanfrage an ${code} gesendet.`, ''); }
      else { await loadProfile(); guildAt = 0; await refreshGuild(true); toast('Gilde beigetreten.', 'gold'); }
      save(); Guild.reset(); Guild.refresh(true); afterGuildChange();
    } catch (e) { toast(errText(e), 'red'); }
  };
  A.guildLeave = () => confirmBox('Gilde verlassen?', 'Du verschwindest aus der Rangliste. Mit dem Code kannst du jederzeit wieder beitreten.', async () => {
    try { await setGuild(null); toast('Gilde verlassen.'); render(); } catch (e) { toast(errText(e), 'red'); }
  }, 'red');
  A.guildShare = async () => {
    const text = `⚔️ Tritt meiner ARISE-Gilde${guildName ? ` „${guildName}“` : ''} bei!\nGilden-Code: ${profile.guild} (Gilde → Code eingeben → Anfragen)\nApp: ${APP_URL}`;
    try { if (navigator.share) return await navigator.share({ text }); } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Einladung kopiert – in WhatsApp einfügen.'); } catch { toast(profile.guild); }
  };
  A.guildMode = ({ v }) => { guildMode = v; render(); };
  function afterGuildChange() { if (!$('#modal').classList.contains('hidden')) profileModal(); else render(); }
  A.goGuild = () => { tab = 'gilde'; refreshGuild(); if (typeof Duels !== 'undefined') Duels.refresh(); render(); window.scrollTo(0, 0); };
  A.guildRefresh = () => { refreshGuild(true); push(); };

  /* ---------------- Schritte aus Apple Health ---------------- */
  // Der iPhone-Kurzbefehl meldet die Tagesschritte an report_steps(); hier holen wir sie in die Schritte-Quest.
  const STEPS_URL = CLOUD_URL + '/rest/v1/rpc/report_steps';
  const stepsQuest = () => S.settings.quests.find(q => !q.auto && /schritt/i.test(q.name));
  let stepToken = null;
  async function syncSteps(manual) {
    if (!user) return;
    const q = stepsQuest(); if (!q) return;
    const { data, error } = await sb.from('step_logs').select('steps,updated_at').eq('user_id', user.id).eq('day', today()).maybeSingle();
    if (error) { if (manual) toast(errText(error), 'red'); return; }
    if (!data) { if (manual) toast('Heute wurden noch keine Schritte gemeldet.'); return; }
    S.health = { steps: data.steps, at: data.updated_at, day: today() };
    const d = day(), before = d.q[q.id] || 0;
    if (data.steps > before) { d.q[q.id] = data.steps; evaluateQuests(); }
    save();
    if (manual) toast(`❤ ${fmt(data.steps)} Schritte aus Apple Health`);
    if (tab === 'quests' || tab === 'status') render();
  }
  setInterval(() => { if (user && !document.hidden) syncSteps(); }, 10 * 60 * 1000);
  function newToken() {
    const b = crypto.getRandomValues(new Uint8Array(24));
    return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Der Server speichert nur einen Hash des Schlüssels. Den Klartext kennt nur das Gerät, das ihn erstellt hat.
  // stepToken: null = noch nicht geladen, false = kein Schlüssel, '' = Schlüssel vorhanden, aber nicht auf diesem Gerät
  const tokenKey = () => 'arise.stepToken.' + user.id;
  async function loadToken() {
    const { data, error } = await sb.from('step_tokens').select('*').eq('user_id', user.id).maybeSingle();
    if (error) { stepToken = null; return null; }
    if (data && data.token) { try { localStorage.setItem(tokenKey(), data.token); } catch { /* voll */ } }   // vor dem Update: Klartext einmal übernehmen
    let local = null; try { local = localStorage.getItem(tokenKey()); } catch { /* egal */ }
    stepToken = !data ? false : (data.token || local || '');
    return stepToken;
  }
  A.healthNewToken = async () => {
    const token = newToken();
    const { error } = await sb.from('step_tokens').upsert({ user_id: user.id, token });
    if (error) return toast(errText(error), 'red');
    try { localStorage.setItem(tokenKey(), token); } catch { /* voll */ }
    stepToken = token; toast('Neuer Schlüssel erstellt'); healthModal();
  };
  A.healthCopy = async ({ v }) => {
    const text = v === 'full' ? STEPS_URL + '?apikey=' + CLOUD_KEY : v === 'url' ? STEPS_URL : v === 'key' ? CLOUD_KEY : stepToken;
    try { await navigator.clipboard.writeText(text); toast('Kopiert ✔'); } catch { toast(text); }
  };
  A.healthSync = () => syncSteps(true);
  function healthStatusLine() {
    const h = S.health;
    if (!h || h.day !== today()) return '<span class="sub">Heute noch keine Schritte aus Apple Health.</span>';
    return `<span style="color:var(--green)">❤ ${fmt(h.steps)} Schritte · gemeldet ${ago(new Date(h.at).getTime())}</span>`;
  }
  async function healthModal() {
    if (!user) return toast('Dafür brauchst du ein Konto (Profil → Konto erstellen).', 'red');
    if (stepToken === null) await loadToken();
    const row = (label, v, val) => `<div class="hrow"><div class="grow" style="min-width:0"><div class="sub" style="font-size:12px">${label}</div><code>${esc(val)}</code></div><button class="btn sm" data-a="healthCopy" data-v="${v}">Kopieren</button></div>`;
    openModal(`<div class="win-title">❤ APPLE HEALTH</div>
      <p class="sub" style="margin-top:0">Web-Apps dürfen Apple Health nicht direkt lesen. Ein <b>Kurzbefehl</b> auf deinem iPhone übernimmt das: Er liest mehrmals am Tag deine Schritte und schickt sie an ARISE. Danach zählen sie automatisch für die Quest „${esc((stepsQuest() || {}).name || 'Schritte')}“.</p>
      <p style="margin:6px 0 12px">${healthStatusLine()}</p>
      ${stepToken ? `
        <h3 style="font-size:13px;color:var(--cyan)">DEINE ZWEI WERTE (gleich gebraucht)</h3>
        ${row('① Adresse – komplett kopieren', 'full', STEPS_URL + '?apikey=' + CLOUD_KEY)}
        ${row('② Dein geheimer Schlüssel – nicht weitergeben', 'token', stepToken)}
        <h3 class="mt" style="font-size:13px;color:var(--cyan)">KURZBEFEHL BAUEN · 3 AKTIONEN</h3>
        <p class="sub" style="font-size:13px;margin:2px 0 6px">So findest du jede Aktion: im Kurzbefehl unten ins Suchfeld <b>„Nach Apps und Aktionen suchen“</b> tippen und das <b>Suchwort</b> eingeben.</p>
        <ol class="hsteps">
          <li><b>Kurzbefehle</b>-App öffnen → oben rechts <b>＋</b> → oben den Namen antippen → <b>ARISE Schritte</b>.</li>
          <li>Suchwort <b class="kw">Health</b> → Aktion <b>„Health-Stichproben suchen“</b> (engl. <i>Find Health Samples</i>, rotes Herz) antippen.<br>
            In der Aktion: auf das blaue <b>Typ</b> tippen → <b>Schritte</b>. Dann <b>„Filter hinzufügen“</b> → <b>Startdatum</b> · <b>ist heute</b>.</li>
          <li>Suchwort <b class="kw">Statistik</b> → <b>„Statistiken berechnen“</b> (engl. <i>Calculate Statistics</i>) → das blaue Wort antippen → <b>Summe</b>.</li>
          <li>Suchwort <b class="kw">URL</b> → <b>„Inhalte von URL abrufen“</b> (engl. <i>Get Contents of URL</i>). Das blaue <b>URL</b> antippen → <b>① Adresse</b> einfügen.<br>
            Den kleinen Pfeil <b>›</b> in der Aktion antippen: <b>Methode → POST</b>, <b>Anfragetext → JSON</b>.<br>
            <b>„Neues Feld hinzufügen“ → Text</b>: links <code>p_token</code>, rechts <b>② Schlüssel</b> einfügen.<br>
            <b>„Neues Feld hinzufügen“ → Text</b>: links <code>p_steps</code>, rechts ins Feld tippen → über der Tastatur die blaue Variable <b>„Statistik“</b> wählen.</li>
          <li>Oben <b>Fertig</b>. Den Kurzbefehl einmal antippen → Health-Zugriff <b>erlauben</b>. Erscheint <code>"ok":true</code>, hat es geklappt. Dann hier <b>„Jetzt abrufen“</b>.</li>
        </ol>
        <p class="sub" style="font-size:13px"><b>Findest du „Statistiken berechnen“ nicht?</b> Dann Schritt 3 weglassen. In Schritt 2 unter <b>„Gruppieren nach“</b> → <b>Tag</b> wählen, und in Schritt 4 bei <code>p_steps</code> die Variable <b>„Health-Stichproben“</b> nehmen. ARISE liest die Zahl daraus.</p>
        <h3 class="mt" style="font-size:13px;color:var(--gold)">⚠ WICHTIG: AUTOMATISCH AUSFÜHREN</h3>
        <p class="sub" style="margin:2px 0;font-size:13px">Ohne Automation werden Schritte nur gemeldet, wenn du den Kurzbefehl startest (oder oben „▶ Kurzbefehl jetzt starten“ tippst).</p>
        <p class="sub" style="margin-top:4px">Kurzbefehle → unten <b>Automation</b> → <b>＋</b> oben rechts (oder in der Mitte <b>„Neue Automation“</b>) → <b>Tageszeit</b> → z. B. <b>21:00</b> → <b>Sofort ausführen</b> → <b>Weiter</b> → <b>ARISE Schritte</b>. Wiederholen für weitere Uhrzeiten (z. B. 12:00, 18:00, 23:30).</p>
        <p class="sub" style="font-size:13px">Tipp: Wer den Kurzbefehl gebaut hat, kann ihn per iCloud-Link an Mitstreiter schicken. Jeder ersetzt nur ② durch seinen eigenen Schlüssel.</p>
        ${isIOS ? '<button class="btn primary block mt" data-a="healthRun">▶ Kurzbefehl jetzt starten &amp; Schritte holen</button>' : ''}
        <div class="row mt"><button class="btn primary grow" data-a="healthSync">⟳ Jetzt abrufen</button><button class="btn sm ghost" data-a="healthNewToken">Neuer Schlüssel</button></div>`
      : stepToken === '' ? `
        <p class="sub" style="font-size:13px">🔒 Dein Schlüssel ist eingerichtet. Aus Sicherheitsgründen speichert ARISE nur einen Prüfwert (Hash) davon. Den Schlüssel selbst siehst du nur auf dem Gerät, auf dem er erstellt wurde. Dein Kurzbefehl funktioniert weiter.</p>
        <p class="sub" style="font-size:13px">Neuen Kurzbefehl einrichten? Dann „Neuer Schlüssel“ – der alte Schlüssel gilt danach nicht mehr.</p>
        <div class="row mt"><button class="btn primary grow" data-a="healthSync">⟳ Jetzt abrufen</button><button class="btn sm ghost" data-a="healthNewToken">Neuer Schlüssel</button></div>`
      : `<button class="btn primary block" data-a="healthNewToken">🔑 Schlüssel erstellen &amp; einrichten</button>`}
      <p class="sub" style="font-size:12px;margin-top:10px">Android: Health Connect lässt sich von Web-Apps nicht abfragen. Dort Schritte bitte weiter von Hand eintragen.</p>
      <button class="btn ghost block mt" data-a="close">Schließen</button>`);
  }
  A.health = () => healthModal();
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const RUN_URL = 'shortcuts://run-shortcut?name=' + encodeURIComponent('ARISE Schritte');
  A.healthRun = () => { if (!isIOS) return toast('Das geht nur auf dem iPhone.'); S.healthRunAt = Date.now(); location.href = RUN_URL; setTimeout(() => syncSteps(true), 4000); };
  const stepsButton = () => (user && isIOS && stepToken !== false ? `<button class="btn sm" data-a="healthRun" style="border-color:rgba(255,59,92,.6);color:#ff8fa3">▶ Schritte holen</button>` : '') + `<button class="btn sm ghost" data-a="health" style="border-color:rgba(255,59,92,.5);color:#ff8fa3">❤ Apple Health</button>`;

  /* ---------------- Profil & Konto ---------------- */
  function avatarHtml(src, name, size, cls = '') {
    return src ? `<img class="avatar ${cls}" src="${esc(src)}" style="width:${size}px;height:${size}px" alt="">`
      : `<span class="avatar ${cls}" style="width:${size}px;height:${size}px;font-size:${Math.round(size / 2.6)}px">${esc(initials(name))}</span>`;
  }
  const gAv = g => (user && g.id === user.id && myAvatar()) || g.avatar_url;
  const myAvatar = () => (S.profile && (S.profile.avatar || S.profile.avatarUrl)) || '';
  function chipText() {
    if (!configured()) return 'Nur auf diesem Gerät';
    if (!user) return '☁ Kein Konto – Daten nur auf diesem Gerät';
    return { syncing: '☁ Synchronisiere…', pending: '☁ Änderungen werden gesendet…', idle: `☁ Gesichert ${lastSync ? ago(lastSync) : ''}`,
      offline: '☁ Offline – wird später gesendet', error: '⚠ Sync-Fehler – antippen', conflict: '⚠ Zwei Spielstände – antippen', off: '☁ Verbinde…' }[status] || '';
  }
  function chip() { document.querySelectorAll('.cloud-chip').forEach(el => { el.textContent = chipText(); el.dataset.st = user ? status : 'local'; }); }

  function statusHtml(inner = '') {
    const P = S.player, motto = S.profile && S.profile.motto;
    let h = `<section class="sys-window account-card">
      <div class="profile-card" data-a="profile">
        ${avatarHtml(myAvatar(), P.name, 64, 'glow')}
        <div class="grow"><div class="pname">${esc(P.name || 'Spieler')}</div>
          ${motto ? `<div class="sub pmotto">„${esc(motto)}“</div>` : ''}
          <div class="cloud-chip" data-st="${user ? status : 'local'}">${chipText()}</div></div>
        <span style="color:var(--cyan);font-size:20px">›</span></div>
      ${inner ? `<div class="account-status">${inner}</div>` : ''}
    </section>`;
    const raid = typeof Raid !== 'undefined' ? Raid.mini(true) : '';
    if (user && profile && profile.guild && guild.length) {
      const list = ranked(), pos = list.findIndex(g => g.id === user.id) + 1;
      h += `<section class="sys-window guild-box">
        <div class="guild-mini" data-a="goGuild">
          <span class="orb gmini-name">⚔️ ${esc(guildName || 'GILDE')}</span>
          <span class="mini-avatars">${list.slice(0, 4).map(g => avatarHtml(gAv(g), g.name, 28)).join('')}</span>
          <span class="gmini-pos">Platz <b class="orb">${pos || '–'}</b>/${list.length}</span><span style="color:var(--cyan)">›</span></div>
        ${raid}
      </section>`;
    } else if (user) h += `<section class="sys-window center guild-mini" data-a="goGuild"><span class="sub">Noch keine Gilde.</span>
      <span class="btn sm gold" style="margin-left:8px">⚔️ Gilde gründen / beitreten</span></section>`;
    return h;
  }
  const valOf = g => guildMode === 'week' ? (g.week_start === weekStart(today()) ? g.week_xp : 0) : g.total_xp;
  const ranked = () => [...guild].sort((a, b) => valOf(b) - valOf(a));

  /* ---------------- Reiter "Gilde" ---------------- */
  function guildView() {
    if (!configured()) return `<section class="sys-window center"><div class="win-title">⚔️ GILDE</div><p class="sub">Die Cloud ist noch nicht eingerichtet.</p></section>`;
    if (!user) return `<section class="sys-window center">
      <div class="win-title">⚔️ GILDE</div>
      <div style="font-size:54px;margin:4px 0 8px">⚔️</div>
      <p style="font-size:18px;font-weight:700;margin:0 0 6px">Tritt mit deinen Mitstreitern gegeneinander an</p>
      <p class="sub">In der Gilde seht ihr euch gegenseitig mit Profilbild, Level, Rang, Serie und XP – gesamt und pro Woche.</p>
      <div class="row mt"><button class="btn primary grow" data-a="authOpen" data-v="signup">Konto erstellen</button><button class="btn grow" data-a="authOpen" data-v="login">Anmelden</button></div>
    </section>`;
    if (!profile || !profile.guild) return (typeof Guild !== 'undefined' ? Guild.pendingHtml() : '') + `<section class="sys-window">
      <div class="win-title">⚔️ GILDE</div>
      <p class="center" style="font-size:17px;font-weight:700;margin:0 0 4px">Noch in keiner Gilde</p>
      <p class="sub center">Einer gründet die Gilde und schickt den Code in die WhatsApp-Gruppe, alle anderen treten mit dem Code bei.</p>
      <button class="btn gold block" data-a="guildCreate">⚔️ Neue Gilde gründen</button>
      <label class="lbl">Code eines Mitstreiters</label>
      <div class="row"><input id="guildCode2" class="input grow" placeholder="z. B. ARISE-7KQ2XM" autocapitalize="characters"><button class="btn" data-a="guildJoin" data-src="guildCode2">Anfragen</button></div>
      <p class="sub center" style="font-size:13px">Der Gildenführer muss deine Anfrage annehmen.</p>
    </section>`;
    const list = ranked(), d2 = typeof D2 !== 'undefined' && D2.on();
    if (d2) D2.loadBoard();
    const top = [list[1], list[0], list[2]];
    const raidHtml = typeof Raid !== 'undefined' ? Raid.html() : '';
    const podium = list.length >= 2 ? `<div class="podium">${top.map((g, i) => {
      if (!g) return '<div></div>';
      const place = [2, 1, 3][i], size = place === 1 ? 88 : 66;
      return `<div class="pod p${place}" data-a="member" data-id="${esc(g.id)}">
        ${place === 1 ? '<div class="crown">👑</div>' : ''}
        ${avatarHtml(gAv(g), g.name, size, (place === 1 ? 'glow gold-ring' : '') + (typeof Review !== 'undefined' && Review.roleCls ? Review.roleCls(g.id) : ''))}
        <div class="pod-name">${esc(g.name)}</div>${typeof Review !== 'undefined' && document.body.classList.contains('d2') ? Review.tag(g.id) : ''}
        <div class="pod-xp">${fmt(valOf(g))} XP</div>
        <div class="block"><span>${place}</span></div></div>`;
    }).join('')}</div>` : '';
    return `<section class="sys-window">
      <div class="win-title">⚔️ GILDE</div>
      ${d2 ? `<div class="g2-head">
        <div class="g2-name"${canRename() ? ' data-a="guildRename"' : ''}>${esc(gTitle())}${canRename() ? ' <svg class="ic s gedit" viewBox="0 0 24 24"><use href="#i-edit"/></svg>' : ''}</div>
        <div class="g2-line"><svg class="ic s" viewBox="0 0 24 24"><use href="#i-guild"/></svg>${list.length} Mitglied${list.length === 1 ? '' : 'er'}</div>
        ${leaderName() ? `<div class="g2-line"><svg class="ic s" viewBox="0 0 24 24"><use href="#i-crown"/></svg>Führer: ${esc(leaderName())}</div>` : ''}
        <div class="g2-line"><svg class="ic s" viewBox="0 0 24 24"><use href="#i-lock"/></svg>Code: <span class="orb g2-code">${esc(profile.guild)}</span></div>
        <div class="seg"><button class="${guildMode === 'total' ? 'on' : ''}" data-a="guildMode" data-v="total">Gesamt</button><button class="${guildMode === 'week' ? 'on' : ''}" data-a="guildMode" data-v="week">Woche</button></div>
      </div>` : `<div class="row between" style="margin-bottom:6px">
        <div style="min-width:0"><div class="gtitle" data-a="guildRename">${esc(gTitle())}${canRename() ? ' <span class="gedit">✎</span>' : ''}</div>
          <div class="sub" style="font-size:13px"><span class="orb" style="font-size:11px;color:var(--gold)">${esc(profile.guild)}</span> · ${list.length} Mitglied${list.length === 1 ? '' : 'er'}${leaderName() ? ` · 👑 ${esc(leaderName())}` : ''}</div></div>
        <div class="seg" style="width:170px"><button class="${guildMode === 'total' ? 'on' : ''}" data-a="guildMode" data-v="total">Gesamt</button><button class="${guildMode === 'week' ? 'on' : ''}" data-a="guildMode" data-v="week">Woche</button></div>
      </div>`}
      ${podium}
    </section>` + raidHtml + (typeof Guild !== 'undefined' ? Guild.chatHtml() : '') + (typeof Duels !== 'undefined' ? Duels.html() : '') + `
    <section class="sys-window">
      <div class="win-title">MITGLIEDER</div>
      ${d2 ? `<div class="g2-acts"><button class="btn sm gold" data-a="d2Pick" data-v="push"><svg class="ic s" viewBox="0 0 24 24"><use href="#i-flame"/></svg>Push</button><button class="btn sm" data-a="d2Pick" data-v="support"><svg class="ic s" viewBox="0 0 24 24"><use href="#i-heart"/></svg>Support</button><button class="btn sm red" data-a="d2Pick" data-v="duel"><svg class="ic s" viewBox="0 0 24 24"><use href="#i-swords"/></svg>Duell</button></div>` : ''}
      ${(rows => !d2 || rows.length <= 3 ? rows.join('') : rows.slice(0, 3).join('') + `<details class="acc g2-all"><summary><div class="grow"><div class="qn">Alle ${rows.length} Mitglieder</div><div class="qp">Plätze 4 bis ${rows.length}</div></div><svg class="ic chev" viewBox="0 0 24 24"><use href="#i-chev"/></svg></summary>${rows.slice(3).join('')}</details>`)(list.map((g, i) => `<div class="member ${g.id === user.id ? 'me' : ''}" data-a="member" data-id="${esc(g.id)}">
        <span class="gpos ${i === 0 ? 'first' : ''}">${i === 0 ? '👑' : i + 1}</span>
        ${avatarHtml(gAv(g), g.name, d2 ? 36 : 56, (typeof Review !== 'undefined' && Review.roleCls ? Review.roleCls(g.id) : ''))}
        <div class="grow" style="min-width:0">
          <div class="gname">${esc(g.name)}${g.id === user.id ? ' <span class="sub" style="font-size:12px">(du)</span>' : ''}${g.id === guildLeader ? ' <span class="lead">👑 Führer</span>' : ''}${typeof Review !== 'undefined' ? Review.tag(g.id) : ''}${g.penalty ? ' <span class="pen">⚠ Strafzone</span>' : ''}</div>
          ${d2 ? `<div class="qp">LV ${g.level}${g.streak ? ` · Serie ${g.streak}` : ''} · aktiv ${ago(new Date(g.updated_at).getTime())}</div>` : ''}${d2 ? '' : g.motto ? `<div class="sub mmotto">„${esc(g.motto)}“</div>` : (g.title ? `<div class="sub mmotto">${esc(g.title)}</div>` : '')}
          ${d2 ? '' : `<div class="mchips"><span class="rank-badge rank-${esc(g.rank)}" style="width:20px;height:20px;font-size:11px">${esc(g.rank)}</span><span>LV ${g.level}</span>${g.streak ? `<span>🔥 ${g.streak}</span>` : ''}<span class="sub">aktiv ${ago(new Date(g.updated_at).getTime())}</span></div>`}
          ${g.id !== user.id && !d2 ? `<div class="mact"><button class="btn sm gold" data-a="guildPush" data-id="${esc(g.id)}">Push</button><button class="btn sm" data-a="guildSupport" data-id="${esc(g.id)}">Support</button><button class="btn sm red" data-a="duelNew" data-id="${esc(g.id)}">Duell</button></div>` : ''}
        </div>
        <div class="gxp">${fmt(valOf(g))}<small>XP</small></div>
      </div>`)) || '<p class="empty">Lade Gilde…</p>'}
      <div class="row mt"><button class="btn sm gold grow" data-a="guildShare">📨 Mitstreiter einladen</button><button class="btn sm ghost" data-a="guildRefresh">⟳ Aktualisieren</button></div>
      <p class="sub center" style="font-size:12px;margin:8px 0 0">${d2 ? '' : '💪 '}Push feuert an · ${d2 ? "" : "🤝 "}Support: deine Wiederholungen zählen bei ihm zur Hälfte</p>
    </section>` + (typeof Guild !== 'undefined' ? Guild.adminHtml() : '') + (typeof Review !== 'undefined' ? Review.teamHtml() : '');
  }
  A.member = ({ id }) => {
    const g = guild.find(x => x.id === id); if (!g) return;
    const ws = weekStart(today());
    openModal(`<div class="win-title">${g.id === user.id ? 'DEIN PROFIL' : 'GILDENMITGLIED'}</div>
      <div class="center">${avatarHtml(gAv(g), g.name, 140, 'glow')}
        <div class="pname" style="font-size:22px;margin-top:10px">${esc(g.name)}</div>
        ${typeof Review !== 'undefined' && Review.tag(g.id) ? `<div style="margin-top:4px">${Review.tag(g.id)}</div>` : ''}
        ${g.title ? `<div style="color:var(--gold);font-weight:700">${typeof Titles !== 'undefined' && Titles.firstOf(g.title) === g.id ? '<span class="t-one">I.</span>' : ''}${esc(g.title)}</div>` : ''}
        ${typeof Titles !== 'undefined' ? Titles.firstsHtml(g.id) : ''}
        ${typeof D2 !== 'undefined' ? D2.boardTable(g.id) : ''}
        ${g.motto ? `<p class="sub" style="font-style:italic;margin:6px 0 0">„${esc(g.motto)}“</p>` : ''}</div>
      <div class="stats mt">
        <div class="stat"><span class="name">LEVEL</span><span class="val">${g.level}</span></div>
        <div class="stat"><span class="name">RANG</span><span class="val">${esc(g.rank)}</span></div>
        <div class="stat"><span class="name">GESAMT-XP</span><span class="val">${fmt(g.total_xp)}</span></div>
        <div class="stat"><span class="name">WOCHE</span><span class="val">${fmt(g.week_start === ws ? g.week_xp : 0)}</span></div>
        <div class="stat"><span class="name">SERIE</span><span class="val">${g.streak || 0} 🔥</span></div>
        <div class="stat"><span class="name">BESTE SERIE</span><span class="val">${g.best_streak || 0}</span></div>
        <div class="stat"><span class="name">BOSSE</span><span class="val">${g.bosses || 0}</span></div>
        <div class="stat"><span class="name">DUNGEONS</span><span class="val">${g.dungeons || 0}</span></div>
      </div>
      ${g.penalty ? '<p class="warn">⚠ Steckt gerade in der Strafzone</p>' : ''}
      <p class="sub center">Zuletzt aktiv ${ago(new Date(g.updated_at).getTime())}</p>
      ${typeof Guild !== 'undefined' ? Guild.memberActions(g.id) : ''}
      <button class="btn primary block" data-a="close">Schließen</button>`);
  };

  function guildHtml() {
    const ws = weekStart(today());
    const val = g => guildMode === 'week' ? (g.week_start === ws ? g.week_xp : 0) : g.total_xp;
    const list = [...guild].sort((a, b) => val(b) - val(a));
    return `<section class="sys-window">
      <div class="win-title">⚔️ GILDE</div>
      <div class="row between" style="margin-bottom:8px">
        <span class="orb" style="font-size:12px;color:var(--gold)">${esc(gTitle())}</span>
        <div class="seg" style="width:170px"><button class="${guildMode === 'total' ? 'on' : ''}" data-a="guildMode" data-v="total">Gesamt</button><button class="${guildMode === 'week' ? 'on' : ''}" data-a="guildMode" data-v="week">Woche</button></div>
      </div>
      ${list.map((g, i) => `<div class="guild-row ${g.id === user.id ? 'me' : ''}">
        <span class="gpos ${i === 0 ? 'first' : ''}">${i === 0 ? '👑' : i + 1}</span>
        ${avatarHtml(gAv(g), g.name, 38)}
        <div class="grow"><div class="gname">${esc(g.name)}${typeof Review !== 'undefined' ? Review.tag(g.id) : ''}${g.penalty ? ' <span title="Strafzone" style="color:var(--red)">⚠</span>' : ''}</div>
          <div class="sub" style="font-size:12px">${g.title ? esc(g.title) + ' · ' : ''}${g.streak ? `🔥 ${g.streak} · ` : ''}aktiv ${ago(new Date(g.updated_at).getTime())}</div></div>
        <div class="right"><span class="rank-badge rank-${esc(g.rank)}" style="width:24px;height:24px;font-size:12px">${esc(g.rank)}</span>
          <div class="orb" style="font-size:11px;margin-top:3px">LV ${g.level}</div></div>
        <div class="gxp">${fmt(val(g))}<small>XP</small></div>
      </div>`).join('') || '<p class="empty">Lade Gilde…</p>'}
      <div class="row mt"><button class="btn sm ghost grow" data-a="guildShare">📨 Mitstreiter einladen</button><button class="btn sm ghost" data-a="guildRefresh">⟳</button></div>
    </section>`;
  }

  function profileModal() {
    const P = S.player, pr = S.profile || {};
    const acc = !configured() ? '<p class="sub center">Cloud ist noch nicht eingerichtet.</p>'
      : !user ? `<h3 class="mt" style="font-size:13px;color:var(--cyan)">☁ KONTO</h3>
        <p class="sub" style="margin-top:4px">Mit einem Konto wird dein Spielstand automatisch online gesichert, du kannst auf mehreren Geräten spielen und mit deinen Mitstreitern in einer <b>Gilde</b> um den ersten Platz kämpfen.</p>
        <div class="row"><button class="btn primary grow" data-a="authOpen" data-v="signup">Konto erstellen</button><button class="btn grow" data-a="authOpen" data-v="login">Anmelden</button></div>`
      : `<h3 class="mt" style="font-size:13px;color:var(--cyan)">☁ KONTO</h3>
        <div class="kv" style="margin:6px 0"><b>E-MAIL</b><span>${esc(user.email)}</span><b>SYNC</b><span class="cloud-chip" data-st="${status}">${chipText()}</span></div>
        ${lastError && status === 'error' ? `<p class="warn" style="text-align:left">${esc(lastError)}</p>` : ''}
        <h3 class="mt" style="font-size:13px;color:var(--cyan)">⚔️ GILDE</h3>
        ${profile && profile.guild ? `<p style="margin:6px 0"><b>${esc(gTitle())}</b> ${canRename() ? '<a href="#" data-a="guildRename" style="color:var(--cyan)">✎ umbenennen</a>' : (leaderName() ? `<span class="sub">· 👑 ${esc(leaderName())}</span>` : '')}<br>Code: <b class="orb" style="color:var(--gold);font-size:14px">${esc(profile.guild)}</b></p>
          <div class="row"><button class="btn sm gold grow" data-a="guildShare">📨 Einladen</button><button class="btn sm ghost grow" data-a="guildLeave">Verlassen</button></div>`
        : `<p class="sub" style="margin:4px 0 8px">Gründe eine Gilde und schick den Code an deine Mitstreiter, oder tritt mit ihrem Code bei.</p>
          <button class="btn gold block" data-a="guildCreate">⚔️ Neue Gilde gründen</button>
          <div class="row mt"><input id="guildCode" class="input grow" placeholder="Code, z. B. ARISE-7KQ2XM" autocapitalize="characters"><button class="btn" data-a="guildJoin">Beitreten</button></div>`}
        <button class="btn sm ghost block mt" data-a="health">❤ Schritte aus Apple Health</button>
        <div class="row mt"><button class="btn sm ghost grow" data-a="syncNow">⟳ Jetzt synchronisieren</button><button class="btn sm red grow" data-a="signOut">Abmelden</button></div>`;
    openModal(`<div class="win-title">PROFIL</div>
      <div class="center"><label style="cursor:pointer;display:inline-block;position:relative">
        ${avatarHtml(myAvatar(), P.name, 104, 'glow')}
        <span class="avatar-edit">📷</span>
        <input type="file" id="avatarFile" accept="image/*" hidden></label>
        <div class="sub" style="font-size:12px">Antippen, um ein Profilbild zu wählen${myAvatar() ? ' · <a href="#" data-a="avatarRemove" style="color:var(--red)">entfernen</a>' : ''}</div></div>
      <label class="lbl">Spielername</label><input class="input" data-s="@name" maxlength="30" value="${esc(P.name)}">
      <label class="lbl">Motto / Ziel</label><input class="input" id="prMotto" maxlength="80" value="${esc(pr.motto || '')}" placeholder="z. B. 100 kg Bankdrücken bis Sommer">
      ${acc}
      <button class="btn primary block mt" data-a="close">Fertig</button>`, () => { save(); render(); });
  }
  A.profile = () => { if (status === 'conflict' && conflictRow) return conflict(conflictRow); profileModal(); };
  A.syncNow = async () => { await push(); await refreshGuild(true); toast(chipText()); profileModal(); };
  A.avatarRemove = () => { S.profile = { ...(S.profile || {}), avatar: '', avatarUrl: '' }; save(); profileModal(); };

  // Profilbild: quadratisch zuschneiden, verkleinern, lokal + in der Cloud speichern
  function squareImage(file, size, quality) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = size;
        const s = Math.min(img.width, img.height), ctx = c.getContext('2d');
        ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url);
        c.toBlob(b => b ? res({ blob: b, dataUrl: size <= 200 ? c.toDataURL('image/jpeg', quality) : null }) : rej(new Error('Bild konnte nicht verarbeitet werden')), 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Bildformat wird nicht unterstützt')); };
      img.src = url;
    });
  }
  // Lädt ein Bild hoch (eigener Ordner, eindeutiger Name → kein Überschreiben nötig) und trägt die URL ins Profil ein
  async function uploadAvatar(blob, old = S.profile.avatarUrl) {
    const path = `${user.id}/avatar-${Date.now()}.jpg`;
    const up = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (up.error) throw up.error;
    S.profile.avatarUrl = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    save(); await pushProfile(); guildAt = 0; refreshGuild(true);
    if (old && old.includes(`/avatars/${user.id}/`)) sb.storage.from('avatars').remove([old.split('/avatars/')[1]]).catch(() => {});
  }
  // Bild wurde lokal gewählt (z. B. vor dem Anlegen des Kontos), aber nie hochgeladen → jetzt nachholen
  async function ensureAvatarUploaded() {
    if (!user || !S.profile || !S.profile.avatar || S.profile.avatarUrl) return;
    try { const blob = await (await fetch(S.profile.avatar)).blob(); await uploadAvatar(blob); }
    catch (e) { lastError = 'Profilbild: ' + errText(e); }
  }
  async function setAvatar(file) {
    try {
      const small = await squareImage(file, 160, 0.8);
      const prevUrl = S.profile && S.profile.avatarUrl;
      S.profile = { ...(S.profile || {}), avatar: small.dataUrl, avatarUrl: undefined };
      save(); profileModal();
      if (user) {
        toast('Profilbild wird hochgeladen…');
        const big = await squareImage(file, 400, 0.85);
        await uploadAvatar(big.blob, prevUrl);
        toast('Profilbild gespeichert ✔');
        if (!$('#modal').classList.contains('hidden')) profileModal(); else render();
      }
    } catch (e) { toast('Profilbild konnte nicht hochgeladen werden: ' + errText(e), 'red'); }
  }
  document.addEventListener('change', e => { if (e.target.id === 'avatarFile' && e.target.files[0]) setAvatar(e.target.files[0]); });
  document.addEventListener('input', e => {
    if (e.target.id === 'prMotto') { S.profile = { ...(S.profile || {}), motto: e.target.value.slice(0, 80) }; save(); }
  });

  /* ---------------- Anmelden / Registrieren ---------------- */
  function authModal(mode) {
    const signup = mode === 'signup';
    openModal(`<div class="win-title">${signup ? 'KONTO ERSTELLEN' : 'ANMELDEN'}</div>
      <div class="seg"><button class="${!signup ? 'on' : ''}" data-a="authOpen" data-v="login">Anmelden</button><button class="${signup ? 'on' : ''}" data-a="authOpen" data-v="signup">Neues Konto</button></div>
      ${signup ? `<label class="lbl">Spielername</label><input id="auName" class="input" maxlength="30" value="${esc(S.player.name)}" autocomplete="nickname">` : ''}
      <label class="lbl">E-Mail</label><input id="auEmail" class="input" type="email" autocomplete="email" inputmode="email">
      <label class="lbl">Passwort ${signup ? '(mind. 6 Zeichen)' : ''}</label><input id="auPw" class="input" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}">
      <p id="auMsg" class="center" style="min-height:20px;margin:10px 0"></p>
      <button class="btn primary block" data-a="authGo" data-v="${mode}">${signup ? 'Konto erstellen' : 'Anmelden'}</button>
      ${!signup ? '<button class="btn sm ghost block mt" data-a="authReset">Passwort vergessen?</button>' : ''}
      <p class="sub center" style="font-size:13px">${signup && hasProgress(S) ? 'Dein bisheriger Spielstand auf diesem Gerät wird in das neue Konto übernommen.' : 'Ohne Konto funktioniert ARISE wie bisher – nur auf diesem Gerät.'}</p>
      <button class="btn ghost block" data-a="${S.player.name ? 'close' : 'authBack'}">Abbrechen</button>`);
    setTimeout(() => $(signup ? '#auName' : '#auEmail')?.focus(), 60);
  }
  const msg = (t, c = '') => { const m = $('#auMsg'); if (m) { m.textContent = t; m.style.color = c === 'red' ? 'var(--red)' : c === 'green' ? 'var(--green)' : 'var(--muted)'; } };
  A.authOpen = ({ v }) => authModal(v);
  A.authBack = () => { closeModal(); intro(); };
  A.authGo = async ({ v }) => {
    const email = $('#auEmail').value.trim(), password = $('#auPw').value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return msg('Bitte eine gültige E-Mail eingeben.', 'red');
    if (password.length < 6) return msg('Das Passwort muss mindestens 6 Zeichen haben.', 'red');
    msg('Bitte warten…');
    try {
      if (v === 'signup') {
        const name = ($('#auName').value || '').trim().slice(0, 30);
        if (!name) return msg('Bitte einen Spielernamen eingeben.', 'red');
        if (!S.player.name) { S.player.name = name; S.firstDay = S.firstDay || today(); S.lastCheck = today(); save(); }
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: APP_URL } });
        if (error) throw error;
        if (!data.session) return msg('Fast geschafft! Öffne den Bestätigungslink in deiner E-Mail und melde dich dann hier an.', 'green');
        log('Konto erstellt. Spielstand wird in der Cloud gesichert.', 'green');
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      modalOnClose = null; closeModal(); toast('☁ Angemeldet');
    } catch (e) { msg(errText(e), 'red'); }
  };
  A.authReset = async () => {
    const email = $('#auEmail').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return msg('Gib oben deine E-Mail ein, dann nochmal tippen.', 'red');
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: APP_URL });
    msg(error ? errText(error) : 'Link zum Zurücksetzen wurde an deine E-Mail gesendet.', error ? 'red' : 'green');
  };
  function newPasswordModal() {
    if (document.getElementById('npPw')) return;
    openModal(`<div class="win-title">NEUES PASSWORT</div>
      <p class="center sub" style="margin-top:0">Du bist über den Link aus der E-Mail angemeldet. Lege jetzt dein neues Passwort fest.</p>
      <label class="lbl">Neues Passwort (mind. 6 Zeichen)</label><input id="npPw" class="input" type="password" autocomplete="new-password">
      <label class="lbl">Passwort wiederholen</label><input id="npPw2" class="input" type="password" autocomplete="new-password">
      <p id="auMsg" class="center" style="min-height:20px"></p>
      <button class="btn primary block" data-a="pwSave">Passwort speichern</button>`);
    modalOnClose = () => { if (recovery) setTimeout(newPasswordModal, 0); };   // nicht versehentlich wegklicken
    setTimeout(() => { const i = $('#npPw'); if (i) i.focus(); }, 50);
  }
  A.pwSave = async () => {
    const password = $('#npPw').value, again = $('#npPw2') ? $('#npPw2').value : password;
    if (password.length < 6) return msg('Mindestens 6 Zeichen.', 'red');
    if (password !== again) return msg('Die beiden Passwörter sind nicht gleich.', 'red');
    const { error } = await sb.auth.updateUser({ password });
    if (error) return msg(errText(error), 'red');
    recovery = false; modalOnClose = null; closeModal(); toast('Passwort geändert ✔');
    history.replaceState(null, '', APP_URL);
    if (recoveryDone) { const r = recoveryDone; recoveryDone = null; r(); }
  };
  function linkErrorModal(code) {
    history.replaceState(null, '', APP_URL);
    const expired = /expired|otp/i.test(code);
    openModal(`<div class="win-title">LINK UNGÜLTIG</div>
      <p class="center">${expired ? 'Der Link aus der E-Mail ist abgelaufen oder wurde schon benutzt.' : 'Der Link aus der E-Mail hat nicht funktioniert.'}</p>
      <p class="center sub">Fordere unter „Anmelden“ → „Passwort vergessen“ einen neuen Link an und öffne ihn gleich. Jeder Link funktioniert nur einmal.</p>
      <button class="btn primary block" data-a="close">OK</button>`);
  }
  A.signOut = () => confirmBox('Abmelden?', 'Dein Spielstand bleibt in der Cloud. Auf diesem Gerät bleibt eine Kopie, bis sich jemand anderes anmeldet.', async () => {
    if (S.cloud && S.cloud.dirty) await push();
    await sb.auth.signOut();
    user = null; profile = null; status = 'off'; guild = []; if (typeof Raid !== 'undefined') Raid.reset(); localStorage.removeItem(GUILD_CACHE);
    toast('Abgemeldet.'); render();
  }, 'red');

  return {
    init, schedule, statusHtml, guildView, authModal, stepsButton, healthStatusLine: () => healthStatusLine(),
    refreshGuild: () => refreshGuild(false),
    get user() { return user; }, get sb() { return sb; }, get profile() { return profile; }, get members() { return guild; }, get leader() { return guildLeader; },
    refreshGuildNow: async () => { guildAt = 0; await loadProfile(); await refreshGuild(true); },
    avatar: (src, name, size, cls) => avatarHtml(src, name, size, cls), myAvatar: () => myAvatar(), ago: t => ago(t), errText: e => errText(e),
    isSynced: () => !!(user && S.cloud && !S.cloud.dirty && status === 'idle'),
    configured
  };
})();

// Start (cloud.js wird nach app.js geladen)
Cloud.init();
render();
// Begrüßung wurde vor dem Cloud-Modul geöffnet → neu anzeigen, damit "Ich habe schon ein Konto" erscheint
if (!S.player.name && document.getElementById('introName')) intro();
