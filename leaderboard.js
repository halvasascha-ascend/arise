'use strict';
/* ============================================================
   ARISE · Globale Rangliste
   - Spieler: Gesamt-XP, Woche, Level, Turm, Quests, Duelle, Raid-Schaden …
   - Gilden-Vergleich (sobald es mehrere Gilden gibt)
   - Eigener Platz global und in der eigenen Gilde
   Server: supabase/leaderboard.sql (RPC leaderboard)
   ============================================================ */
const Ranking = (() => {
  const sb = () => Cloud.sb, me = () => Cloud.user && Cloud.user.id;
  let data = null, at = 0, loading = false, view = 'players', sortP = 'total_xp', sortG = 'total_xp', scope = 'all';

  const P_SORTS = [
    ['total_xp', '⚡ Gesamt-XP', p => `${fmt(p.total_xp)} XP`],
    ['week_xp', '📅 Woche', p => `${fmt(p.week_xp)} XP`],
    ['level', '⬆ Level', p => `LV ${p.level}`],
    ['tower', '🗼 Turm', p => p.tower ? `Welt ${p.tower}` : '—'],
    ['quests', '✅ Quests', p => `${fmt(p.quests)}`],
    ['perfect_days', '⭐ Perfekte Tage', p => `${p.perfect_days}`],
    ['duels_won', '⚔ Duelle', p => `${p.duels_won} / ${p.duels_played}`],
    ['raid_dmg', '🐉 Raid-Schaden', p => `${fmt(p.raid_dmg)}`],
    ['best_streak', '🔥 Beste Serie', p => `${p.best_streak} Tage`],
    ['bosses', '👑 Bosse', p => `${p.bosses}`],
    ['dungeons', '🏋 Dungeons', p => `${p.dungeons}`]
  ];
  const G_SORTS = [
    ['total_xp', '⚡ Gesamt-XP', g => `${fmt(g.total_xp)} XP`],
    ['week_xp', '📅 Woche', g => `${fmt(g.week_xp)} XP`],
    ['avg_level', '⬆ Ø Level', g => `Ø LV ${fmt(+g.avg_level, 1)}`],
    ['tower_max', '🗼 Turm', g => g.tower_max ? `Welt ${g.tower_max}` : '—'],
    ['raids_won', '🐉 Raids besiegt', g => `${g.raids_won}`],
    ['raid_dmg', '💥 Raid-Schaden', g => `${fmt(g.raid_dmg)}`]
  ];
  // Gilden-Codes liefert der Server nur für die eigene Gilde; verglichen wird über die neutrale ID
  const gidP = p => (p && (p.guild_id || p.guild)) || null, gidG = g => (g && (g.id || g.code)) || null;
  // Gleichstand: Gesamt-XP entscheidet
  const sorted = (list, key) => [...list].sort((a, b) => (+b[key] || 0) - (+a[key] || 0) || (+b.total_xp || 0) - (+a.total_xp || 0));

  async function load(force) {
    if (!me() || !sb() || loading || !navigator.onLine) return data;
    if (!force && data && Date.now() - at < 5 * 60000) return data;
    loading = true;
    try {
      const { data: d, error } = await sb().rpc('leaderboard');
      if (!error && d) data = d;
    } catch { /* offline */ }
    at = Date.now();   // auch bei Fehler: nicht bei jedem Neuzeichnen erneut fragen
    loading = false;
    return data;
  }

  // Eigener Platz (global, in der Gilde) nach Gesamt-XP
  function myPlaces() {
    if (!data || !me()) return null;
    const all = sorted(data.players, 'total_xp'), i = all.findIndex(p => p.id === me());
    if (i < 0) return null;
    const mine = all[i], guild = gidP(mine) ? all.filter(p => gidP(p) === gidP(mine)) : [];
    const gs = sorted(data.guilds, 'total_xp');
    return {
      global: i + 1, of: all.length,
      inGuild: guild.length ? guild.findIndex(p => p.id === me()) + 1 : 0, guildSize: guild.length,
      guildPos: gidP(mine) ? gs.findIndex(g => gidG(g) === gidP(mine)) + 1 : 0, guilds: gs.length
    };
  }

  /* ---------------- Status-Zeile ---------------- */
  function statusRow() {
    if (!me()) return '';
    if (!data) { if (Date.now() - at > 60000) load().then(d => { if (d && tab === 'status') render(); }); return ''; }
    const m = myPlaces(); if (!m) return '';
    return `<div class="rank-status" data-a="rankOpen">
      <span class="rk-ico">🏆</span>
      <div class="grow"><b>Global #${m.global}</b> <span class="sub">von ${m.of}</span>${m.inGuild ? ` · <b>Gilde #${m.inGuild}</b> <span class="sub">von ${m.guildSize}</span>` : ''}</div>
      <span class="sub">Rangliste ›</span>
    </div>`;
  }
  // Karte im Gilde-Tab
  function card() {
    if (!me()) return '';
    const m = myPlaces();
    return `<section class="sys-window rank-card">
      <div class="win-title">🏆 RANGLISTE</div>
      ${m ? `<div class="rk-places">
        <div><span>Global</span><b>#${m.global}</b><small>von ${m.of}</small></div>
        <div><span>In der Gilde</span><b>${m.inGuild ? '#' + m.inGuild : '—'}</b><small>${m.guildSize ? 'von ' + m.guildSize : ''}</small></div>
        <div><span>Gilden</span><b>${m.guildPos ? '#' + m.guildPos : '—'}</b><small>${m.guilds ? 'von ' + m.guilds : ''}</small></div>
      </div>` : '<p class="sub" style="margin:6px 0 0">Lade …</p>'}
    </section>`;
  }

  /* ---------------- Rangliste (Fenster) ---------------- */
  function chips(list, cur, act) {
    return `<div class="rk-chips">${list.map(([k, l]) => `<button class="${k === cur ? 'on' : ''}" data-a="${act}" data-v="${k}">${l}</button>`).join('')}</div>`;
  }
  function playersHtml() {
    const [, , val] = P_SORTS.find(s => s[0] === sortP);
    const mine = data.players.find(p => p.id === me());
    let list = sorted(data.players, sortP);
    if (scope === 'guild' && gidP(mine)) list = list.filter(p => gidP(p) === gidP(mine));
    const pos = list.findIndex(p => p.id === me()) + 1;
    return `${gidP(mine) ? `<div class="seg" style="margin:0 0 8px"><button class="${scope === 'all' ? 'on' : ''}" data-a="rankScope" data-v="all">🌍 Alle</button><button class="${scope === 'guild' ? 'on' : ''}" data-a="rankScope" data-v="guild">🛡 Meine Gilde</button></div>` : ''}
      ${chips(P_SORTS, sortP, 'rankSort')}
      ${pos ? `<p class="center rk-me">Dein Platz: <b>#${pos}</b> von ${list.length}</p>` : ''}
      <div class="rk-list">${list.map((p, i) => `<div class="rk-row ${p.id === me() ? 'me' : ''}">
        <span class="gpos ${i === 0 ? 'first' : ''}">${i === 0 ? '👑' : i + 1}</span>
        ${Cloud.avatar(p.id === me() ? (Cloud.myAvatar() || p.avatar_url) : p.avatar_url, p.name, 36, typeof Review !== 'undefined' && Review.roleCls ? Review.roleCls(p.id) : '')}
        <div class="grow" style="min-width:0"><div class="rk-name">${esc(p.name || 'Spieler')}${typeof Review !== 'undefined' ? Review.tag(p.id) : ''}${p.penalty ? ' <span style="color:var(--red)" title="Strafzone">⚠</span>' : ''}</div>
          <div class="sub rk-sub"><span class="rank-badge rank-${esc(p.rank)}" style="width:16px;height:16px;font-size:10px">${esc(p.rank)}</span> LV ${p.level}${p.guild_name ? ' · ' + esc(p.guild_name) : ''}</div></div>
        <b class="rk-val">${val(p)}</b>
      </div>`).join('') || '<p class="empty">Noch keine Spieler.</p>'}</div>`;
  }
  function guildsHtml() {
    const [, , val] = G_SORTS.find(s => s[0] === sortG);
    const mine = gidP(data.players.find(p => p.id === me()));
    const list = sorted(data.guilds, sortG);
    return `${chips(G_SORTS, sortG, 'rankSortG')}
      ${list.length < 2 ? '<p class="sub center" style="font-size:13px">Bisher gibt es nur eine Gilde. Sobald weitere dazukommen, tretet ihr hier gegeneinander an.</p>' : ''}
      <div class="rk-list">${list.map((g, i) => `<div class="rk-row ${mine && gidG(g) === mine ? 'me' : ''}">
        <span class="gpos ${i === 0 ? 'first' : ''}">${i === 0 ? '👑' : i + 1}</span>
        <div class="grow" style="min-width:0"><div class="rk-name">⚔ ${esc(g.name)}</div>
          <div class="sub rk-sub">${g.members} Mitglied${g.members == 1 ? '' : 'er'} · Ø LV ${fmt(+g.avg_level, 1)}${g.tower_max ? ' · 🗼 ' + g.tower_max : ''}</div></div>
        <b class="rk-val">${val(g)}</b>
      </div>`).join('') || '<p class="empty">Noch keine Gilden.</p>'}</div>`;
  }
  function page() {
    if (!me()) return `<section class="sys-window center"><div class="win-title">🏆 RANGLISTE</div>
      <p class="sub">Melde dich an, um dich mit allen Spielern und Gilden zu vergleichen.</p>
      <div class="row mt"><button class="btn primary grow" data-a="authOpen" data-v="signup">Konto erstellen</button><button class="btn grow" data-a="authOpen" data-v="login">Anmelden</button></div></section>`;
    if (!data && Date.now() - at > 15000) load(true).then(() => { if (tab === 'rang') render(); });
    return card() + `<section class="sys-window">
      <div class="seg" style="margin-bottom:8px"><button class="${view === 'players' ? 'on' : ''}" data-a="rankView" data-v="players">👤 Spieler</button><button class="${view === 'guilds' ? 'on' : ''}" data-a="rankView" data-v="guilds">⚔ Gilden</button></div>
      ${data ? (view === 'players' ? playersHtml() : guildsHtml()) : '<p class="center sub">Lade …</p>'}
      <div class="row mt"><button class="btn ghost sm grow" data-a="rankReload">⟳ Aktualisieren</button></div>
    </section>`;
  }
  const redraw = () => render();
  A.rankOpen = () => { closeModal(); tab = 'rang'; window.scrollTo(0, 0); render(); if (me()) load(true).then(() => { if (tab === 'rang') render(); }); };
  A.rankView = ({ v }) => { view = v; redraw(); };
  A.rankSort = ({ v }) => { sortP = v; redraw(); };
  A.rankSortG = ({ v }) => { sortG = v; redraw(); };
  A.rankScope = ({ v }) => { scope = v; redraw(); };
  A.rankReload = async () => { await load(true); render(); };

  setInterval(() => { if (!document.hidden && me()) load().then(() => { if (tab === 'status' || tab === 'rang') render(); }); }, 5 * 60000);

  // Eigene Zeile aus der Rangliste (Duelle, Raid-Schaden …) – null, solange nicht geladen
  function mine() { return data && me() ? (data.players.find(p => p.id === me()) || null) : null; }

  return { statusRow, page, load, myPlaces, mine, raw: () => data };
})();
