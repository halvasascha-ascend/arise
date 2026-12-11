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
const ACHIEVEMENTS = [
  {id:'first_dungeon',title:'Der Erwachte',desc:'Ersten Dungeon abgeschlossen',test:s=>s.workouts.length>=1},
  {id:'dungeons10',title:'Dungeon-Gänger',desc:'10 Dungeons abgeschlossen',test:s=>s.workouts.length>=10},
  {id:'dungeons50',title:'Raid-Veteran',desc:'50 Dungeons abgeschlossen',test:s=>s.workouts.length>=50},
  {id:'boss1',title:'Bossbrecher',desc:'Ersten Rekord (Boss) besiegt',test:s=>s.stats.bosses>=1},
  {id:'save1',title:'Erste Sparrate',desc:'Erste Einzahlung auf ein Sparziel',test:s=>(s.stats.deposits||0)>=1},
  {id:'goal1',title:'Schatzmeister',desc:'Ein Sparziel zu 100 % erreicht',test:s=>(s.stats.goalsReached||0)>=1},
  {id:'nospend30',title:'Sparfuchs',desc:'30 Tage ohne Spontankauf (gesamt)',test:s=>{const q=s.settings.quests.find(x=>x.key==='nospend');return !!q&&Object.values(s.days).filter(d=>d.flags&&d.flags['q_'+q.id]).length>=30;}},
  {id:'duel1',title:'Duellant',desc:'Erstes Duell gewonnen',test:s=>(s.stats.duelWins||0)>=1},
  {id:'duel5',title:'Gladiator',desc:'5 Duelle gewonnen',test:s=>(s.stats.duelWins||0)>=5},
  {id:'support10',title:'Kamerad',desc:'10× einen Mitstreiter unterstützt',test:s=>(s.stats.supports||0)>=10},
  {id:'support30',title:'Schildträger der Gilde',desc:'30× einen Mitstreiter unterstützt',test:s=>(s.stats.supports||0)>=30},
  {id:'boss25',title:'Boss-Jäger',desc:'25 Rekorde gebrochen',test:s=>s.stats.bosses>=25},
  {id:'streak7',title:'Unermüdlich',desc:'7 Tage Quest-Serie',test:s=>s.stats.bestStreak>=7},
  {id:'streak30',title:'Eiserner Wille',desc:'30 Tage Quest-Serie',test:s=>s.stats.bestStreak>=30},
  {id:'penalty_survivor',title:'Überlebender der Strafzone',desc:'Eine Strafquest abgeschlossen',test:s=>s.stats.penaltiesCleared>=1},
  {id:'fighter',title:'Kämpfer',desc:'10 Kampfsport-Einheiten',test:s=>s.workouts.filter(w=>/krav|box|kampf/i.test(w.name)).length>=10},
  {id:'striker',title:'Stürmer',desc:'10 Fußball-Einheiten',test:s=>s.workouts.filter(w=>/fußball/i.test(w.name)).length>=10},
  {id:'fuel7',title:'Gut versorgt',desc:'7 Tage Proteinziel erreicht',test:s=>s.stats.proteinDays>=7},
  {id:'rankD',title:'Rang D',desc:'Rang D erreichen',test:s=>s.player.level>=16},
  {id:'rankC',title:'Rang C',desc:'Rang C erreichen',test:s=>s.player.level>=28},
  {id:'rankB',title:'Rang B',desc:'Rang B erreichen',test:s=>s.player.level>=32},
  {id:'rankA',title:'Rang A',desc:'Rang A erreichen',test:s=>s.player.level>=50},
  {id:'rankS',title:'Herrscher',desc:'Rang S erreichen',test:s=>s.player.level>=70}
];
