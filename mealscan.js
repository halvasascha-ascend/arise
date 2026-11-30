'use strict';
/* ============================================================
   ARISE · Essen per Foto (KI)
   Foto → verkleinern → Edge Function "meal-scan" (Claude Haiku 5.5) →
   bearbeitbare Liste → erst nach „Übernehmen" in den Tag eintragen.
   ============================================================ */
const MealScan = (() => {
  let items = [], busy = false, preview = '', meta = null;
  const r1 = v => Math.round(v * 10) / 10;

  // Foto quadratisch-unabhängig auf max. 1280 px verkleinern (schneller & günstiger), als JPEG
  function shrink(file, max = 1280, q = 0.82) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', q));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Bildformat wird nicht unterstützt.')); };
      img.src = url;
    });
  }

  A.mealPhoto = () => {
    if (!Cloud.user) return toast('Für die Foto-Analyse brauchst du ein Konto (Profil → Konto erstellen).', 'red');
    if (!navigator.onLine) return toast('Keine Internetverbindung.', 'red');
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => inp.files[0] && analyse(inp.files[0]);
    inp.click();
  };

  async function analyse(file) {
    if (busy) return;
    busy = true;
    try {
      preview = await shrink(file);
      openModal(`<div class="win-title">📷 FOTO-ANALYSE</div>
        <img src="${preview}" class="ms-photo" alt="">
        <p class="center ms-wait">[ SYSTEM ] Analysiere deine Mahlzeit…</p>
        <div class="bar ms-progress"><i></i></div>`);
      const { data, error } = await Cloud.sb.functions.invoke('meal-scan', { body: { image: preview.split(',')[1], mediaType: 'image/jpeg' } });
      if (error) {
        let msg = 'Auswertung fehlgeschlagen.';
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch { /* Netzwerkfehler */ }
        throw new Error(msg);
      }
      meta = { used: data.used, limit: data.limit, message: data.message };
      if (!data.ok || !data.items || !data.items.length) throw new Error(data.message || 'Auf dem Foto wurde kein Essen erkannt.');
      items = data.items.map(x => ({ on: true, name: x.name, g0: Math.max(1, x.grams), g: Math.max(1, Math.round(x.grams)),
        kcal: x.kcal, p: x.protein, c: x.carbs, f: x.fat, conf: x.confidence }));
      resultModal();
    } catch (e) {
      openModal(`<div class="win-title red">📷 FOTO-ANALYSE</div>
        ${preview ? `<img src="${preview}" class="ms-photo" alt="">` : ''}
        <p class="warn">${esc(e.message || String(e))}</p>
        <div class="row mt"><button class="btn ghost grow" data-a="close">Schließen</button><button class="btn primary grow" data-a="mealPhoto">Neues Foto</button></div>`);
    }
    busy = false;
  }

  // Werte passen sich an, wenn die Gramm geändert werden
  const scaled = it => { const k = it.g / it.g0; return { kcal: it.kcal * k, p: it.p * k, c: it.c * k, f: it.f * k }; };
  function totals() {
    return items.filter(i => i.on).reduce((t, i) => { const s = scaled(i); t.kcal += s.kcal; t.p += s.p; t.c += s.c; t.f += s.f; return t; }, { kcal: 0, p: 0, c: 0, f: 0 });
  }
  function resultModal() {
    const t = totals();
    openModal(`<div class="win-title">📷 ERKANNT</div>
      <div class="ms-head"><img src="${preview}" class="ms-thumb" alt=""><p class="sub" style="margin:0">${esc(meta.message || '')}</p></div>
      <div class="ms-list">${items.map((it, i) => { const s = scaled(it); return `
        <div class="ms-item ${it.on ? '' : 'off'}">
          <input type="checkbox" class="ms-on" data-i="${i}" ${it.on ? 'checked' : ''}>
          <div class="grow" style="min-width:0">
            <input class="input ms-name" data-i="${i}" value="${esc(it.name)}" maxlength="60">
            <div class="ms-macros"><b>${fmt(s.kcal)} kcal</b> · P ${fmt(s.p)} · K ${fmt(s.c)} · F ${fmt(s.f)} <span class="ms-conf ${it.conf}">${esc(it.conf)}</span></div>
          </div>
          <div class="ms-g"><input class="input ms-grams" data-i="${i}" type="number" inputmode="numeric" min="1" value="${it.g}"><span>g</span></div>
        </div>`; }).join('')}</div>
      <div class="ms-total">Summe <b>${fmt(t.kcal)} kcal</b> · ${fmt(t.p)} g Protein · ${fmt(t.c)} g KH · ${fmt(t.f)} g Fett</div>
      <p class="sub center" style="font-size:12px">KI-Schätzung – prüfe die Gramm, bevor du übernimmst.${meta.limit ? ` · Heute ${meta.used}/${meta.limit} Fotos` : ''}</p>
      <div class="row mt"><button class="btn ghost grow" data-a="close">Verwerfen</button><button class="btn primary grow" data-a="mealTake">✔ Übernehmen</button></div>`);
  }
  function refreshTotals() {
    const t = totals(), el = document.querySelector('.ms-total');
    if (el) el.innerHTML = `Summe <b>${fmt(t.kcal)} kcal</b> · ${fmt(t.p)} g Protein · ${fmt(t.c)} g KH · ${fmt(t.f)} g Fett`;
    document.querySelectorAll('.ms-item').forEach((row, i) => {
      const it = items[i]; if (!it) return; const s = scaled(it);
      row.classList.toggle('off', !it.on);
      const m = row.querySelector('.ms-macros');
      if (m) m.innerHTML = `<b>${fmt(s.kcal)} kcal</b> · P ${fmt(s.p)} · K ${fmt(s.c)} · F ${fmt(s.f)} <span class="ms-conf ${it.conf}">${esc(it.conf)}</span>`;
    });
  }
  document.addEventListener('input', e => {
    const i = +e.target.dataset.i; if (!items[i]) return;
    if (e.target.classList.contains('ms-grams')) { items[i].g = Math.max(0, +e.target.value || 0); refreshTotals(); }
    if (e.target.classList.contains('ms-name')) items[i].name = e.target.value;
  });
  document.addEventListener('change', e => {
    if (!e.target.classList.contains('ms-on')) return;
    const i = +e.target.dataset.i; if (items[i]) { items[i].on = e.target.checked; refreshTotals(); }
  });

  A.mealTake = () => {
    const chosen = items.filter(i => i.on && i.g > 0);
    if (!chosen.length) return toast('Nichts ausgewählt.', 'red');
    const d = day(foodDate);
    for (const it of chosen) {
      const per = { kcal: r1(it.kcal / it.g0 * 100), p: r1(it.p / it.g0 * 100), c: r1(it.c / it.g0 * 100), f: r1(it.f / it.g0 * 100) };
      d.food.push({ id: uid(), name: '📷 ' + (it.name || 'Lebensmittel').trim().slice(0, 60), g: Math.round(it.g), per, t: Date.now(), src: 'ai' });
    }
    const t = totals();
    items = []; modalOnClose = null; closeModal();
    log(`📷 Foto-Analyse: ${chosen.length} Lebensmittel · ${fmt(t.kcal)} kcal`, 'green');
    toast(`📷 +${fmt(t.kcal)} kcal · ${fmt(t.p)} g Protein`, 'gold');
    evaluateQuests(); save(); render();
  };

  return { analyse };
})();
