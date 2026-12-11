// Stammdaten: Grundnahrungsmittel (Werte je 100 g, gerundete Richtwerte), Übungen, Sportarten, Erfolge.
const BASE_FOODS = [
  ['Haferflocken',372,13.5,58.7,7],['Reis (gekocht)',130,2.7,28,0.3],['Reis (roh)',350,7,77,0.6],
  ['Nudeln (gekocht)',150,5.5,30,0.9],['Nudeln (roh)',355,12.5,71,1.5],['Kartoffeln (gekocht)',72,2,15.6,0.1],
  ['Süßkartoffel',86,1.6,20,0.1],['Vollkornbrot',220,7.5,40,1.8],['Toastbrot',260,8,48,3.5],['Brötchen',275,9,55,1.5],
  ['Hähnchenbrust',110,23,0,1.5],['Putenbrust',105,24,0,1],['Rinderhack',245,18,0,19],['Rindersteak',150,22,0,7],
  ['Lachs',200,20,0,13.5],['Thunfisch (Dose, Wasser)',110,25,0,1],['Ei (Stück ≈ 60 g)',155,13,1,11],
  ['Magerquark',67,12,4,0.2],['Skyr',63,11,4,0.2],['Griech. Joghurt 10%',130,4,4,10],['Naturjoghurt 3,5%',65,3.5,4.5,3.5],
  ['Hüttenkäse',100,12.5,2.5,4.5],['Milch 1,5%',47,3.4,4.9,1.5],['Milch 3,5%',64,3.3,4.8,3.5],['Gouda',360,25,0,29],
  ['Mozzarella',255,18,1,20],['Whey Protein',380,78,7,5],['Tofu',125,13,2,7.5],['Linsen (gekocht)',115,9,20,0.4],
  ['Kichererbsen (Dose)',120,7,16,2.5],['Kidneybohnen (Dose)',95,7,14,0.5],['Erdnussbutter',600,25,15,50],
  ['Mandeln',600,21,8,52],['Walnüsse',680,15,11,65],['Olivenöl',884,0,0,100],['Butter',740,0.7,0.6,83],
  ['Banane',90,1.1,21,0.3],['Apfel',54,0.3,12,0.2],['Beeren (gemischt)',45,1,8,0.4],['Orange',47,1,9,0.2],
  ['Brokkoli',35,3,4,0.4],['Spinat',23,2.9,1.4,0.4],['Tomate',18,0.9,3,0.2],['Gurke',15,0.6,2.2,0.1],
  ['Paprika',30,1,5,0.3],['Karotte',40,0.9,8,0.2],['Avocado',160,2,2,15],['Honig',305,0.4,76,0],
  ['Reiswaffel',385,8,80,3],['Dunkle Schokolade 70%',570,8,34,42],['Pizza (Durchschnitt)',265,11,33,10],
  ['Döner Kebab',215,12,20,10],['Pommes',290,3.5,36,15],['Cola',42,0,10.6,0],['Bier',43,0.5,3,0],
  ['Orangensaft',45,0.7,10,0.2],['Haferdrink',45,1,7,1.5]
].map(([name,kcal,p,c,f])=>({name,kcal,p,c,f,src:'base'}));

const GYM_EXERCISES = ['Bankdrücken','Kniebeugen','Kreuzheben','Schulterdrücken','Klimmzüge','Langhantelrudern',
  'Schrägbankdrücken','Dips','Bizepscurls','Trizepsdrücken','Beinpresse','Ausfallschritte','Rumänisches Kreuzheben',
  'Latzug','Kabelrudern','Seitheben','Face Pulls','Hip Thrust','Wadenheben','Beinstrecker','Beinbeuger','Plank (Sek.)'];

const BODYWEIGHT_EXERCISES = ['Liegestütze','Sit-ups','Kniebeugen','Burpees','Klimmzüge','Dips','Ausfallschritte',
  'Mountain Climbers','Jumping Jacks','Crunches','Plank (Sek.)','Pike Push-ups','Glute Bridges','Hampelmann'];

const CARDIO_TYPES = ['Laufen','Radfahren','Schwimmen','Rudern','Seilspringen','Gehen','Crosstrainer','Treppensteigen'];

const SPORTS = ['Fußball','Krav Maga','Boxen','Kickboxen','Basketball','Tennis','Klettern','Kampfsport (sonstiges)','Yoga','Mobility'];

// Welche Attribute wachsen durch welche Aktivität
const STAT_GAIN = {
  gym:{str:1,vit:.3}, bodyweight:{str:.5,end:.5}, cardio:{end:1,agi:.3},
  sport:{agi:1,end:.5}, nutrition:{vit:.5}, daydone:{int:1}
};

const STAT_NAMES = {str:'STÄRKE',agi:'AGILITÄT',end:'AUSDAUER',vit:'VITALITÄT',int:'DISZIPLIN',wis:'WEISHEIT'};
const STAT_ORDER = ['str', 'end', 'agi', 'vit', 'wis', 'int'];
const STAT_ICONS = {str:'💪',agi:'🤸',end:'🫀',vit:'💧',int:'🎯',wis:'🧠'};
const STAT_INFO = {
  str:'Kraftübungen: Liegestütze, Klimmzüge, Kniebeugen, Gym',
  end:'Ausdauer: Schritte, Laufen, Rad, Plank, Cardio-Dungeons',
  agi:'Beweglichkeit: Dehnen, Yoga, Sit-ups, Sport-Dungeons',
  vit:'Körper versorgen: Wasser, Protein, Schlaf, kein Zucker',
  wis:'Erfahrung: Lesen, Meditation, Tagebuch, Lernen',
  int:'Durchziehen: Verzicht- und Finanz-Quests, alle Tagesquests geschafft'
};
// Welches Attribut eine Quest stärkt – aus Schlüssel, Name und Kategorie der Quest
const QUEST_STAT_RULES = [
  ['wis', /read|meditate|lesen|buch|meditat|journal|tagebuch|lern|sprach|vokabel|podcast|duolingo|englisch|spanisch|franzos|italien|reflekt|dankbar|gebet|beten|studi|kurs|achtsam/],
  ['vit', /water|protein|nosugar|sleep|wasser|trink|protein|zucker|schlaf|gemuse|obst|vitamin|kalorie|ernahr|fasten|alkohol|essen/],
  ['str', /pushups|pullups|squats|liegestutz|klimmz|dips|kniebeug|squat|hantel|gewicht|kraft|gym|bizeps|trizeps|curl|bankdr|kreuzheb|schulter|ruck|brust|bauch|liegestu/],
  ['end', /steps|run|plank|schritt|lauf|jogg|gehen|rad|schwimm|plank|cardio|wander|spazier|treppe|ruder/],
  ['agi', /stretch|situps|dehn|mobil|yoga|sit-?up|crunch|seil|tanz|ball|boxen|kampf|sport/],
  ['int', /dungeon|nospend|expenses|nodelivery|kein|nicht|verzicht|spar|ausgab|aufraum|putz|kalt|aufsteh|handy|bildschirm/]
];
function questStat(q) {
  if (q.stat && STAT_NAMES[q.stat]) return q.stat;          // bei eigenen Quests selbst gewählt
  const s = (q.key || '') + ' ' + String(q.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const [k, re] of QUEST_STAT_RULES) if (re.test(s)) return k;
  return { sport: 'end', mind: 'wis', food: 'vit', drink: 'vit', finance: 'int' }[q.cat] || 'int';
}

// Strafzone: der Spieler wählt aus 3 Strafen (je eine pro Kategorie). Jede bedeutet ca. 30 Min. Einsatz.
const PENALTY_CATS = { upper: '💪 Oberkörper', lower: '🦵 Unterkörper', cardio: '🫀 Ausdauer & Core' };
const PENALTY_POOL = [
  {cat:'upper', name:'200 Liegestütze', target:200, unit:'Wdh.'},
  {cat:'upper', name:'60 Klimmzüge (auch assistiert)', target:60, unit:'Wdh.'},
  {cat:'upper', name:'100 Dips', target:100, unit:'Wdh.'},
  {cat:'upper', name:'30 Min. Schattenboxen', target:30, unit:'Min.'},
  {cat:'upper', name:'150 Pike-Liegestütze', target:150, unit:'Wdh.'},
  {cat:'lower', name:'300 Kniebeugen', target:300, unit:'Wdh.'},
  {cat:'lower', name:'200 Ausfallschritte', target:200, unit:'Wdh.'},
  {cat:'lower', name:'100 Burpees', target:100, unit:'Wdh.'},
  {cat:'lower', name:'30 Min. Treppensteigen', target:30, unit:'Min.'},
  {cat:'lower', name:'150 Sprungkniebeugen', target:150, unit:'Wdh.'},
  {cat:'cardio', name:'5 km Laufen oder Gehen', target:5, unit:'km'},
  {cat:'cardio', name:'10 Min. Plank (gesamt)', target:10, unit:'Min.'},
  {cat:'cardio', name:'30 Min. Rad / Ergometer', target:30, unit:'Min.'},
  {cat:'cardio', name:'300 Crunches', target:300, unit:'Wdh.'},
  {cat:'cardio', name:'30 Min. Yoga / Mobility', target:30, unit:'Min.'}
];
const PENALTY_MINUTES = 30;
const PENALTY_TASKS = [
  {name:'100 Burpees',target:100,unit:'Wdh.'},
  {name:'5 km Lauf',target:5,unit:'km'},
  {name:'200 Liegestütze',target:200,unit:'Wdh.'},
  {name:'10 Min. Plank (gesamt)',target:10,unit:'Min.'},
  {name:'300 Kniebeugen',target:300,unit:'Wdh.'},
  {name:'500 Seilsprünge',target:500,unit:'Wdh.'}
];

// Katalog aller wählbaren täglichen Quests. Regeln: mindestens 4, Wasser ist Pflicht, mindestens 1 aus "sport".
const QUEST_CATALOG = [
  {key:'water',    cat:'drink', name:'Wasser',               unit:'L',        auto:'water', required:true},
  {key:'pushups',  cat:'sport', name:'Liegestütze',          target:50,   unit:'Wdh.',     step:10},
  {key:'situps',   cat:'sport', name:'Sit-ups',              target:50,   unit:'Wdh.',     step:10},
  {key:'squats',   cat:'sport', name:'Kniebeugen',           target:50,   unit:'Wdh.',     step:10},
  {key:'steps',    cat:'sport', name:'Schritte',             target:8000, unit:'Schritte', step:1000},
  {key:'pullups',  cat:'sport', name:'Klimmzüge',            target:20,   unit:'Wdh.',     step:1},
  {key:'plank',    cat:'sport', name:'Plank',                target:3,    unit:'Min.',     step:1},
  {key:'run',      cat:'sport', name:'Laufen',               target:3,    unit:'km',       step:0.5},
  {key:'dungeon',  cat:'sport', name:'Training absolvieren', target:1,    unit:'Dungeon',  auto:'dungeon'},
  {key:'protein',  cat:'food',  name:'Proteinziel',          unit:'g',        auto:'protein'},
  {key:'nosugar',  cat:'food',  name:'Kein Zucker',          target:1,    unit:'×',        step:1},
  {key:'stretch',  cat:'mind',  name:'Dehnen / Mobility',    target:10,   unit:'Min.',     step:5},
  {key:'read',     cat:'mind',  name:'Lesen',                target:20,   unit:'Min.',     step:5},
  {key:'meditate', cat:'mind',  name:'Meditation',           target:10,   unit:'Min.',     step:5},
  {key:'sleep',    cat:'mind',  name:'Schlaf',               target:7,    unit:'Std.',     step:0.5},
  {key:'nospend',  cat:'finance', name:'Kein Spontankauf',   target:1,    unit:'×',        step:1},
  {key:'expenses', cat:'finance', name:'Ausgaben notiert',   target:1,    unit:'×',        step:1},
  {key:'nodelivery', cat:'finance', name:'Kein Lieferdienst', target:1,   unit:'×',        step:1}
];

const DEFAULT_QUESTS = [
  {id:'q1',key:'pushups',cat:'sport',name:'Liegestütze',target:50,unit:'Wdh.',step:10},
  {id:'q2',key:'situps',cat:'sport',name:'Sit-ups',target:50,unit:'Wdh.',step:10},
  {id:'q3',key:'squats',cat:'sport',name:'Kniebeugen',target:50,unit:'Wdh.',step:10},
  {id:'q4',key:'steps',cat:'sport',name:'Schritte',target:8000,unit:'Schritte',step:1000},
  {id:'q5',key:'water',cat:'drink',name:'Wasser',target:0,unit:'L',auto:'water'},
  {id:'qp',key:'protein',cat:'food',name:'Proteinziel',target:0,unit:'g',auto:'protein'}
];

// Erfolge / Titel
// =====================================================================
// Titel & Sammlungen
// Jeder Titel gehört zu einer Sammlung und hat eine Seltenheit (TITLE_RARITY in titles.js).
// val(s) = aktueller Wert, n = Ziel  →  Fortschritt wird angezeigt (außer hide).
// =====================================================================
const qDaysOf = key => s => { const ids = s.settings.quests.filter(q => q.key === key).map(q => 'q_' + q.id); return ids.length ? Object.values(s.days).filter(d => d.flags && ids.some(i => d.flags[i])).length : 0; };
const attrOf = k => s => Math.floor((s.player.stats || {})[k] || 10);
const T_ = (col, id, title, desc, rar, val, n, extra) => ({ id, col, title, desc, rar, val, n, test: s => val(s) >= n, ...(extra || {}) });
const nDungeons = s => s.workouts.length, nBosses = s => s.stats.bosses, nStreak = s => s.stats.bestStreak, nQDays = s => s.stats.questDays;
const nKraft = s => s.workouts.filter(w => w.type === 'gym' || w.type === 'bodyweight').length;
const nCardio = s => s.workouts.filter(w => w.type === 'cardio' || w.type === 'sport').length;
const nDuels = s => s.stats.duelWins || 0, nSupports = s => s.stats.supports || 0, nPen = s => s.stats.penaltiesCleared;
const ACHIEVEMENTS = [
  // 🌅 Erwachen
  T_('start', 'first_dungeon', 'Der Erwachte', 'Ersten Dungeon abgeschlossen', 'common', nDungeons, 1),
  T_('start', 'qday1', 'Ruf des Systems', 'Erste tägliche Quest komplett erfüllt', 'common', nQDays, 1),
  T_('start', 'penalty_survivor', 'Überlebender der Strafzone', 'Eine Strafquest abgeschlossen', 'common', nPen, 1),
  T_('start', 'boss1', 'Bossbrecher', 'Ersten Rekord (Boss) besiegt', 'common', nBosses, 1),
  // ⚔ Dungeon-Pfad
  T_('dungeon', 'dungeons10', 'Dungeon-Gänger', '10 Dungeons abgeschlossen', 'common', nDungeons, 10),
  T_('dungeon', 'dungeons50', 'Raid-Veteran', '50 Dungeons abgeschlossen', 'rare', nDungeons, 50),
  T_('dungeon', 'dungeons100', 'Torbrecher', '100 Dungeons abgeschlossen', 'epic', nDungeons, 100),
  T_('dungeon', 'dungeons250', 'Herr der tausend Tore', '250 Dungeons abgeschlossen', 'legendary', nDungeons, 250),
  T_('dungeon', 'kraft50', 'Eisenfaust', '50 Kraft-Dungeons (Gym oder Körpergewicht)', 'rare', nKraft, 50),
  T_('dungeon', 'cardio50', 'Windläufer', '50 Ausdauer- oder Sport-Dungeons', 'rare', nCardio, 50),
  T_('dungeon', 'fighter', 'Kämpfer', '10 Kampfsport-Einheiten', 'rare', s => s.workouts.filter(w => /krav|box|kampf/i.test(w.name)).length, 10),
  T_('dungeon', 'striker', 'Stürmer', '10 Fußball-Einheiten', 'rare', s => s.workouts.filter(w => /fußball/i.test(w.name)).length, 10),
  // 💀 Rekorde
  T_('boss', 'boss10', 'Rekordjäger', '10 Rekorde gebrochen', 'rare', nBosses, 10),
  T_('boss', 'boss25', 'Boss-Jäger', '25 Rekorde gebrochen', 'epic', nBosses, 25),
  T_('boss', 'boss50', 'Grenzensprenger', '50 Rekorde gebrochen', 'legendary', nBosses, 50),
  // 🔥 Beständigkeit
  T_('streak', 'streak3', 'Funke', '3 Tage Quest-Serie', 'common', nStreak, 3),
  T_('streak', 'streak7', 'Unermüdlich', '7 Tage Quest-Serie', 'common', nStreak, 7),
  T_('streak', 'streak14', 'Lodernde Glut', '14 Tage Quest-Serie', 'rare', nStreak, 14),
  T_('streak', 'streak30', 'Eiserner Wille', '30 Tage Quest-Serie', 'epic', nStreak, 30),
  T_('streak', 'streak60', 'Unaufhaltsam', '60 Tage Quest-Serie', 'epic', nStreak, 60),
  T_('streak', 'streak100', 'Die ewige Flamme', '100 Tage Quest-Serie', 'legendary', nStreak, 100),
  T_('streak', 'streak365', 'Ein Jahr ohne Gnade', '365 Tage Quest-Serie', 'legendary', nStreak, 365),
  // 📜 Diener des Systems
  T_('system', 'qd10', 'Pflichtbewusst', '10 Tage alle Haupt-Quests erfüllt', 'common', nQDays, 10),
  T_('system', 'qd50', 'Diener des Systems', '50 Tage alle Haupt-Quests erfüllt', 'rare', nQDays, 50),
  T_('system', 'qd100', 'Auserwählter', '100 Tage alle Haupt-Quests erfüllt', 'epic', nQDays, 100),
  T_('system', 'qd250', 'Hand des Systems', '250 Tage alle Haupt-Quests erfüllt', 'legendary', nQDays, 250),
  // 💪 Stärke
  T_('str', 'str15', 'Kraftprotz', 'Stärke 15', 'common', attrOf('str'), 15),
  T_('str', 'str25', 'Eisenarm', 'Stärke 25', 'rare', attrOf('str'), 25),
  T_('str', 'str40', 'Titanenkraft', 'Stärke 40', 'epic', attrOf('str'), 40),
  T_('str', 'str60', 'Bezwinger der Schwerkraft', 'Stärke 60', 'legendary', attrOf('str'), 60),
  // 🫀 Ausdauer
  T_('end', 'end15', 'Zäher Hund', 'Ausdauer 15', 'common', attrOf('end'), 15),
  T_('end', 'end25', 'Langstreckenwolf', 'Ausdauer 25', 'rare', attrOf('end'), 25),
  T_('end', 'end40', 'Unermüdlicher Wanderer', 'Ausdauer 40', 'epic', attrOf('end'), 40),
  T_('end', 'end60', 'Herz aus Stahl', 'Ausdauer 60', 'legendary', attrOf('end'), 60),
  // 🤸 Agilität
  T_('agi', 'agi15', 'Gelenkig', 'Agilität 15', 'common', attrOf('agi'), 15),
  T_('agi', 'agi25', 'Schattentänzer', 'Agilität 25', 'rare', attrOf('agi'), 25),
  T_('agi', 'agi40', 'Windklinge', 'Agilität 40', 'epic', attrOf('agi'), 40),
  T_('agi', 'agi60', 'Phantom', 'Agilität 60', 'legendary', attrOf('agi'), 60),
  // 💧 Vitalität
  T_('vit', 'vit15', 'Gut im Saft', 'Vitalität 15', 'common', attrOf('vit'), 15),
  T_('vit', 'vit25', 'Lebensquell', 'Vitalität 25', 'rare', attrOf('vit'), 25),
  T_('vit', 'vit40', 'Unverwüstlich', 'Vitalität 40', 'epic', attrOf('vit'), 40),
  T_('vit', 'vit60', 'Unsterblicher Körper', 'Vitalität 60', 'legendary', attrOf('vit'), 60),
  T_('vit', 'water7', 'Hydriert', '7 Tage Wasserziel erreicht', 'common', qDaysOf('water'), 7),
  T_('vit', 'water30', 'Quellwächter', '30 Tage Wasserziel erreicht', 'rare', qDaysOf('water'), 30),
  T_('vit', 'water100', 'Herr der Gezeiten', '100 Tage Wasserziel erreicht', 'epic', qDaysOf('water'), 100),
  T_('vit', 'fuel7', 'Gut versorgt', '7 Tage Proteinziel erreicht', 'common', s => s.stats.proteinDays, 7),
  T_('vit', 'fuel30', 'Proteinmaschine', '30 Tage Proteinziel erreicht', 'rare', s => s.stats.proteinDays, 30),
  T_('vit', 'fuel100', 'Muskelalchemist', '100 Tage Proteinziel erreicht', 'epic', s => s.stats.proteinDays, 100),
  // 🧠 Weisheit
  T_('wis', 'wis15', 'Wissbegierig', 'Weisheit 15', 'common', attrOf('wis'), 15),
  T_('wis', 'wis25', 'Bücherwurm', 'Weisheit 25', 'rare', attrOf('wis'), 25),
  T_('wis', 'wis40', 'Der Weise', 'Weisheit 40', 'epic', attrOf('wis'), 40),
  T_('wis', 'wis60', 'Erleuchteter', 'Weisheit 60', 'legendary', attrOf('wis'), 60),
  T_('wis', 'read10', 'Seitenwanderer', '10 Tage Lesen erfüllt', 'common', qDaysOf('read'), 10),
  T_('wis', 'read50', 'Gelehrter', '50 Tage Lesen erfüllt', 'rare', qDaysOf('read'), 50),
  T_('wis', 'read100', 'Hüter der Bibliothek', '100 Tage Lesen erfüllt', 'epic', qDaysOf('read'), 100),
  T_('wis', 'med10', 'Stiller Geist', '10 Tage Meditation erfüllt', 'common', qDaysOf('meditate'), 10),
  T_('wis', 'med50', 'Innere Ruhe', '50 Tage Meditation erfüllt', 'rare', qDaysOf('meditate'), 50),
  T_('wis', 'med100', 'Zen-Meister', '100 Tage Meditation erfüllt', 'epic', qDaysOf('meditate'), 100),
  // 🎯 Disziplin
  T_('int', 'int15', 'Standhaft', 'Disziplin 15', 'common', attrOf('int'), 15),
  T_('int', 'int25', 'Eiserne Disziplin', 'Disziplin 25', 'rare', attrOf('int'), 25),
  T_('int', 'int40', 'Unbeugsam', 'Disziplin 40', 'epic', attrOf('int'), 40),
  T_('int', 'int60', 'Meister der Selbstbeherrschung', 'Disziplin 60', 'legendary', attrOf('int'), 60),
  T_('int', 'pen5', 'Kind der Strafzone', '5 Strafquests abgeschlossen', 'rare', nPen, 5),
  T_('int', 'pen15', 'Der aus der Hölle kam', '15 Strafquests abgeschlossen', 'epic', nPen, 15),
  // 💰 Schatzkammer
  T_('finance', 'save1', 'Erste Sparrate', 'Erste Einzahlung auf ein Sparziel', 'common', s => s.stats.deposits || 0, 1),
  T_('finance', 'dep25', 'Disziplinierter Sparer', '25 Einzahlungen auf Sparziele', 'rare', s => s.stats.deposits || 0, 25),
  T_('finance', 'goal1', 'Schatzmeister', 'Ein Sparziel zu 100 % erreicht', 'rare', s => s.stats.goalsReached || 0, 1),
  T_('finance', 'goal3', 'Hüter des Goldes', '3 Sparziele zu 100 % erreicht', 'epic', s => s.stats.goalsReached || 0, 3),
  T_('finance', 'nospend30', 'Sparfuchs', '30 Tage ohne Spontankauf (gesamt)', 'rare', qDaysOf('nospend'), 30),
  T_('finance', 'nospend100', 'Der Asket', '100 Tage ohne Spontankauf (gesamt)', 'legendary', qDaysOf('nospend'), 100),
  // ⚔ Arena
  T_('arena', 'duel1', 'Duellant', 'Erstes Duell gewonnen', 'common', nDuels, 1),
  T_('arena', 'duel5', 'Gladiator', '5 Duelle gewonnen', 'rare', nDuels, 5),
  T_('arena', 'duel15', 'Champion der Arena', '15 Duelle gewonnen', 'epic', nDuels, 15),
  T_('arena', 'duel30', 'Der Unbesiegte', '30 Duelle gewonnen', 'legendary', nDuels, 30),
  // 🛡 Gemeinschaft
  T_('guild', 'support10', 'Kamerad', '10× einen Mitstreiter unterstützt', 'common', nSupports, 10),
  T_('guild', 'support30', 'Schildträger der Gilde', '30× einen Mitstreiter unterstützt', 'rare', nSupports, 30),
  T_('guild', 'support100', 'Herz der Gilde', '100× einen Mitstreiter unterstützt', 'epic', nSupports, 100),
  // 👑 Ränge (Fortschritt bleibt verborgen)
  T_('rank', 'rankD', 'Rang D', 'Rang D erreichen', 'rare', s => s.player.level, 16, { hide: true }),
  T_('rank', 'rankC', 'Rang C', 'Rang C erreichen', 'epic', s => s.player.level, 28, { hide: true }),
  T_('rank', 'rankB', 'Rang B', 'Rang B erreichen', 'epic', s => s.player.level, 32, { hide: true }),
  T_('rank', 'rankA', 'Rang A', 'Rang A erreichen', 'legendary', s => s.player.level, 50, { hide: true }),
  T_('rank', 'rankS', 'Herrscher', 'Rang S erreichen', 'legendary', s => s.player.level, 70, { hide: true })
];
