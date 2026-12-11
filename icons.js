'use strict';
/* ============================================================
   ARISE Icons: ersetzt Emojis überall in der App durch eigene Linien-Icons im System-Stil.
   Der Code der App schreibt weiter Emojis (auch Texte aus der Datenbank, z. B. Chat und Boss-Symbole);
   ein Beobachter tauscht sie beim Einfügen in die Seite gegen <svg> aus.
   Nicht ersetzt wird in Eingabefeldern, Auswahllisten und System-Benachrichtigungen.
   ============================================================ */
(() => {
  // 24×24, Linien in currentColor; Elemente mit class="f" werden zusätzlich zart gefüllt.
  const ICONS = {
    swords: '<path d="M4 4l11 11M4 4h3M4 4v3M12.5 17.5l5-5M16 16l4 4M20 4L9 15M20 4h-3M20 4v3M6.5 12.5l5 5M8 16l-4 4"/>',
    check: '<circle class="f" cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    crown: '<path class="f" d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5z"/><path d="M5 21h14"/>',
    fire: '<path class="f" d="M12 3c1 3 5 5 5 10a5 5 0 01-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
    shield: '<path class="f" d="M12 3l8 3v6c0 4.5-3.2 8-8 9.5-4.8-1.5-8-5-8-9.5V6z"/>',
    warn: '<path class="f" d="M12 3l10 17H2z"/><path d="M12 10v5M12 17.5v.5"/>',
    link: '<circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/>',
    cloud: '<path class="f" d="M7 18a4 4 0 01-.5-7.97A6 6 0 0118 9.5a4.25 4.25 0 01-.5 8.5z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle class="s" cx="12" cy="12" r="1.5"/>',
    tower: '<path class="f" d="M8 21l2-13h4l2 13z"/><path d="M9 8V5h6v3M12 5V2M9 14h6"/>',
    trophy: '<path class="f" d="M7 4h10v5a5 5 0 01-10 0z"/><path d="M7 6H4c0 3 1.5 4.5 3.5 5M17 6h3c0 3-1.5 4.5-3.5 5M12 14v4M8 21h8M9 18h6"/>',
    dumbbell: '<path d="M3 9v6M6 7v10M6 12h12M18 7v10M21 9v6"/>',
    coin: '<circle cx="12" cy="12" r="9"/><path class="f" d="M12 7.5l3.5 4.5-3.5 4.5L8.5 12z"/>',
    camera: '<path class="f" d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    lock: '<rect class="f" x="5" y="11" width="14" height="10"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    unlock: '<rect class="f" x="5" y="11" width="14" height="10"/><path d="M8 11V8a4 4 0 017.5-2"/>',
    drop: '<path class="f" d="M12 3c3.5 4 6 7 6 10.5a6 6 0 01-12 0C6 10 8.5 7 12 3z"/>',
    mind: '<path class="f" d="M12 3a7 7 0 00-4 12.7V19h8v-3.3A7 7 0 0012 3z"/><path d="M10 22h4M12 8v4l2 2"/>',
    mail: '<rect class="f" x="3" y="6" width="18" height="12"/><path d="M3 7l9 7 9-7"/>',
    scale: '<path d="M12 4v16M7 20h10M5 7h14"/><path class="f" d="M5 7l-2.5 6h5zM19 7l-2.5 6h5z"/>',
    heart: '<path class="f" d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"/>',
    chain: '<path d="M9 8H7a4 4 0 000 8h2M15 8h2a4 4 0 010 8h-2M8 12h8"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle class="f" cx="7" cy="18" r="2"/><circle class="f" cx="17" cy="16" r="2"/>',
    dash: '<path d="M4 6l6 6-6 6M12 6l6 6-6 6"/>',
    bolt: '<path class="f" d="M13 2L5 14h6l-1 8 9-12h-6z"/>',
    moon: '<path class="f" d="M20 14A8 8 0 0110 4a8 8 0 1010 10z"/>',
    save: '<path class="f" d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    hourglass: '<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/>',
    medal: '<circle class="f" cx="12" cy="15" r="5"/><path d="M9 3l3 7 3-7"/>',
    claws: '<path d="M6 4c1 5 1 11-1 16M12 3c1 6 1 12-1 18M18 4c1 5 1 11-1 16"/>',
    timer: '<circle class="f" cx="12" cy="13" r="8"/><path d="M12 13V9M10 2h4"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
    skull: '<path class="f" d="M12 3a8 8 0 00-5 14.2V20h10v-2.8A8 8 0 0012 3z"/><circle class="s" cx="9" cy="11" r="1.5"/><circle class="s" cx="15" cy="11" r="1.5"/><path d="M11 20v-2M13 20v-2"/>',
    gift: '<rect class="f" x="4" y="10" width="16" height="10"/><path d="M3 7h18v3H3zM12 7v13M12 7c-2-4-6-2-3 0M12 7c2-4 6-2 3 0"/>',
    eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle class="f" cx="12" cy="12" r="3"/>',
    user: '<circle class="f" cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    sunrise: '<path d="M3 18h18M12 5v3M5 10l2 2M19 10l-2 2"/><path class="f" d="M6 18a6 6 0 0112 0z"/>',
    scroll: '<path class="f" d="M6 4h11a2 2 0 012 2v12a2 2 0 01-2 2H8a2 2 0 01-2-2z"/><path d="M9 9h7M9 13h7"/>',
    calendar: '<rect class="f" x="4" y="5" width="16" height="16"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    chat: '<path class="f" d="M4 5h16v11H10l-5 4v-4H4z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>',
    snow: '<path d="M12 3v18M4 7.5l16 9M20 7.5l-16 9"/>',
    bell: '<path class="f" d="M6 17v-6a6 6 0 0112 0v6l2 2H4z"/><path d="M10 22h4"/>',
    thumb: '<path class="f" d="M7 11l4-7 2 1-1 5h6v2l-3 8H7z"/><path d="M3 11h4v9H3z"/>',
    dagger: '<path class="f" d="M12 2l2.5 11h-5z"/><path d="M8 13h8M12 13v6M10.5 21h3"/>',
    spider: '<circle class="f" cx="12" cy="12" r="3.5"/><path d="M9 10L4 6M8.5 12.5H3M9.5 15L5 20M15 10l5-4M15.5 12.5H21M14.5 15l4.5 5"/>',
    volcano: '<path class="f" d="M3 20l6-12h6l6 12z"/><path d="M10 8l1-3M14 8l-1-4"/>',
    swirl: '<path d="M12 4a8 8 0 108 8M12 8a4 4 0 104 4"/>',
    chart: '<path d="M5 20V10M12 20V4M19 20v-7M3 20h18"/>',
    book: '<path class="f" d="M12 6C10 4.5 7 4 4 4v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2z"/><path d="M12 6v14"/>',
    phone: '<rect class="f" x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    key: '<circle class="f" cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>',
    star: '<path class="f" d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3-5.6-3-5.6 3 1.2-6.3L3 9.6l6.3-.8z"/>',
    burst: '<path class="f" d="M12 2l2 6 6-3-3 6 6 2-6 2 3 6-6-3-2 6-2-6-6 3 3-6-6-2 6-2-3-6 6 3z"/>',
    globe: '<circle class="f" cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    plane: '<path class="f" d="M3 13l18-9-6 17-3-7z"/>',
    home: '<path class="f" d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>',
    car: '<path class="f" d="M3 16v-4l3-5h12l3 5v4z"/><circle cx="7.5" cy="17" r="1.5"/><circle cx="16.5" cy="17" r="1.5"/>',
    laptop: '<rect class="f" x="5" y="5" width="14" height="10"/><path d="M2 19h20"/>',
    grad: '<path class="f" d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5v5c3 2 9 2 12 0v-5"/>',
    ring: '<circle cx="12" cy="15" r="6"/><path class="f" d="M9 6l3-3 3 3-3 3z"/>',
    rock: '<path class="f" d="M4 17l3-8 6-3 6 4 1 7z"/>',
    wave: '<path d="M2 9c3-3 5-3 8 0s5 3 8 0 3-2 4-2M2 15c3-3 5-3 8 0s5 3 8 0 3-2 4-2"/>',
    leaf: '<path class="f" d="M5 19C5 9 11 4 20 4c0 9-5 15-15 15z"/><path d="M5 19l9-9"/>',
    dune: '<path d="M2 19c4-5 7-5 10-2s6 2 10-2"/><circle class="f" cx="17" cy="7" r="3"/>',
    glint: '<path class="f" d="M12 3l1.5 6.5L20 11l-6.5 1.5L12 19l-1.5-6.5L4 11l6.5-1.5z"/>',
    gear: '<circle class="f" cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
    square: '<rect class="s" x="5" y="5" width="14" height="14" rx="2"/>',
    plate: '<circle class="f" cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/>',
    upload: '<path d="M12 15V4M8 8l4-4 4 4M4 15v5h16v-5"/>',
    image: '<rect class="f" x="3" y="5" width="18" height="14"/><path d="M3 16l5-5 4 4 3-3 6 5"/><circle cx="8" cy="9.5" r="1.5"/>',
    pen: '<path class="f" d="M4 20l1-4L16 5l3 3L8 19z"/>',
    sigil: '<path d="M12 2l8 10-8 10-8-10z"/><path class="f" d="M12 7l4 5-4 5-4-5z"/>',
  };
  // Emoji → [Icon, Farbton]. Farbton: '' = Textfarbe, sonst gold | red | fire | green | blue | purple
  const MAP = {
    '⚔': ['swords'], '✅': ['check', 'green'], '👑': ['crown', 'gold'], '🔥': ['fire', 'fire'], '🛡': ['shield'], '⚠': ['warn'],
    '🤝': ['link'], '☁': ['cloud'], '🎯': ['target'], '🗼': ['tower'], '🏆': ['trophy', 'gold'], '💪': ['dumbbell'], '🏋': ['dumbbell'],
    '💰': ['coin', 'gold'], '📷': ['camera'], '🔒': ['lock'], '🔓': ['unlock'], '💧': ['drop', 'blue'], '🧠': ['mind'], '📨': ['mail'],
    '⚖': ['scale'], '❤': ['heart', 'red'], '🫀': ['heart', 'red'], '💚': ['heart', 'green'], '⛓': ['chain'], '🎵': ['music'],
    '🤸': ['dash'], '🏃': ['dash'], '🦵': ['dash'], '🩸': ['drop', 'red'], '⚡': ['bolt', 'gold'], '🌩': ['bolt', 'gold'],
    '🌑': ['moon'], '🌙': ['moon'], '🌕': ['moon', 'gold'], '💾': ['save'], '⏳': ['hourglass'], '🏅': ['medal', 'gold'],
    '🐉': ['claws'], '🐲': ['claws'], '🐒': ['claws'], '🦍': ['claws'], '🐈': ['claws'], '🐈‍⬛': ['claws'], '🦈': ['claws'], '🐊': ['claws'],
    '🐆': ['claws'], '🐍': ['claws'], '🦇': ['claws'], '🐺': ['claws'], '🦋': ['claws'],
    '⏱': ['timer'], '🔍': ['search'], '👹': ['skull', 'red'], '😈': ['skull', 'purple'], '👺': ['skull', 'red'], '👽': ['skull', 'green'],
    '🤡': ['skull'], '💀': ['skull'], '😁': ['skull'], '🧟': ['skull', 'green'], '🗿': ['skull'], '🎭': ['skull', 'purple'], '🎎': ['skull'],
    '🎁': ['gift', 'gold'], '👁': ['eye'], '👥': ['user'], '👤': ['user'], '🌅': ['sunrise', 'gold'], '📜': ['scroll'], '📅': ['calendar'],
    '💬': ['chat'], '🎉': ['spark', 'gold'], '❄': ['snow', 'blue'], '🔔': ['bell'], '🖐': ['thumb'], '👐': ['thumb'], '👍': ['thumb'],
    '🗡': ['dagger'], '🐜': ['spider'], '🕷': ['spider'], '🕸': ['spider'], '🦂': ['spider'], '🌋': ['volcano', 'fire'],
    '🌀': ['swirl'], '🌪': ['swirl'], '☸': ['swirl'], '📊': ['chart'], '📚': ['book'], '📱': ['phone'], '🔑': ['key', 'gold'],
    '⭐': ['star', 'gold'], '💥': ['burst', 'fire'], '💢': ['burst', 'red'], '🌍': ['globe'], '✈': ['plane'], '🏠': ['home'], '🚗': ['car'],
    '💻': ['laptop'], '🎓': ['grad'], '💍': ['ring', 'gold'], '🪨': ['rock'], '🌊': ['wave', 'blue'], '🌿': ['leaf', 'green'], '🌳': ['leaf', 'green'],
    '🏜': ['dune', 'gold'], '🌌': ['glint', 'purple'], '⚙': ['gear'], '🟩': ['square', 'green'], '🟥': ['square', 'red'], '🟦': ['square', 'blue'],
    '🔵': ['square', 'blue'], '🔴': ['square', 'red'], '🍽': ['plate'], '📤': ['upload'], '🖼': ['image'], '✍': ['pen'], '💤': ['moon'],
  };
  const FALLBACK = ['sigil'];
  // Reine Schriftzeichen bleiben Text (kein Emoji-Look): Pfeile, Haken, Kreuze, Sterne
  const KEEP = new Set(['✔', '✖', '✓', '✗', '☑', '☐', '▶', '↶', '⬆', '✎', '✕', '★', '✦', '→', '©', '®', '™', '‼', '⁉', '↔', '↕', '◀', '♂', '♀']);

  const VS = /️/g;
  // ein Emoji inkl. Varianten-Zeichen und ZWJ-Ketten
  const RX = /\p{Extended_Pictographic}️?(?:‍\p{Extended_Pictographic}️?)*/gu;
  const NS = 'http://www.w3.org/2000/svg';

  function sprite() {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true'); svg.style.display = 'none'; svg.id = 'icoSprite';
    svg.innerHTML = Object.entries(ICONS).map(([k, v]) => `<symbol id="ico-${k}" viewBox="0 0 24 24">${v}</symbol>`).join('');
    document.body.prepend(svg);
  }
  function iconEl(emoji) {
    const key = emoji.replace(VS, '');
    const [name, tone] = MAP[key] || MAP[key.split('‍')[0]] || FALLBACK;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sico' + (tone ? ' sico-' + tone : ''));
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(NS, 'use'); use.setAttribute('href', '#ico-' + name);
    svg.appendChild(use);
    return svg;
  }
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'TITLE', 'svg']);
  function skip(el) {
    for (; el && el.nodeType === 1; el = el.parentElement) if (SKIP.has(el.nodeName) || el.isContentEditable) return true;
    return false;
  }
  function swapText(node) {
    const text = node.nodeValue;
    if (!text || text.length < 1 || skip(node.parentElement)) return;
    RX.lastIndex = 0;
    let m, last = 0, frag = null;
    while ((m = RX.exec(text))) {
      if (KEEP.has(m[0].replace(VS, ''))) continue;
      frag = frag || document.createDocumentFragment();
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      frag.appendChild(iconEl(m[0]));
      last = m.index + m[0].length;
    }
    if (!frag) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.replaceWith(frag);
  }
  function swap(root) {
    if (root.nodeType === 3) return swapText(root);
    if (root.nodeType !== 1 || skip(root)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    nodes.forEach(swapText);
  }

  sprite();
  swap(document.body);
  new MutationObserver(list => {
    for (const mu of list) {
      if (mu.type === 'characterData') swapText(mu.target);
      else mu.addedNodes.forEach(swap);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
})();
