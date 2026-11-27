/* Driftpage — grammar rules. Pure text in, issues out: no DOM, no network.
   Everything runs locally, so nothing you write ever leaves the browser.

   check(text, { dictionary:Set }) → [{ start, end, kind, id, message, suggestions:[…] }]
   kind is 'spelling' | 'grammar' | 'punct' | 'style' and picks the underline colour. */

const MISSPELLINGS = {
  teh: 'the', adn: 'and', taht: 'that', thier: 'their', wich: 'which', becuase: 'because', becasue: 'because',
  beacuse: 'because', recieve: 'receive', recieved: 'received', reciept: 'receipt', definately: 'definitely',
  definatly: 'definitely', seperate: 'separate', seperately: 'separately', occured: 'occurred', occurence: 'occurrence',
  untill: 'until', wierd: 'weird', adress: 'address', goverment: 'government', enviroment: 'environment',
  tommorow: 'tomorrow', tommorrow: 'tomorrow', tomorow: 'tomorrow', accomodate: 'accommodate', acheive: 'achieve',
  achive: 'achieve', alot: 'a lot', amature: 'amateur', arguement: 'argument', basicly: 'basically', begining: 'beginning',
  beleive: 'believe', buisness: 'business', calender: 'calendar', collegue: 'colleague', comming: 'coming',
  commited: 'committed', completly: 'completely', concious: 'conscious', curiousity: 'curiosity', decison: 'decision',
  diffrent: 'different', dissapear: 'disappear', dissapoint: 'disappoint', embarass: 'embarrass', existance: 'existence',
  experiance: 'experience', familar: 'familiar', finaly: 'finally', foriegn: 'foreign', freind: 'friend', freinds: 'friends',
  futher: 'further', garantee: 'guarantee', gaurd: 'guard', happend: 'happened', harrass: 'harass', hieght: 'height',
  immediatly: 'immediately', independant: 'independent', intresting: 'interesting', knowlege: 'knowledge',
  libary: 'library', lisence: 'license', maintainance: 'maintenance', neccessary: 'necessary', necesary: 'necessary',
  noticable: 'noticeable', occassion: 'occasion', occassionally: 'occasionally', persistant: 'persistent',
  posession: 'possession', prefered: 'preferred', priviledge: 'privilege', probly: 'probably', publically: 'publicly',
  realy: 'really', refered: 'referred', relevent: 'relevant', religous: 'religious', remeber: 'remember',
  resistence: 'resistance', responsability: 'responsibility', rythm: 'rhythm', shedule: 'schedule', sucess: 'success',
  successfull: 'successful', suprise: 'surprise', thru: 'through', tounge: 'tongue', truely: 'truly', twelth: 'twelfth',
  unfortunatly: 'unfortunately', usefull: 'useful', vaccum: 'vacuum', wether: 'whether', writting: 'writing',
  irregardless: 'regardless', excersise: 'exercise', exercize: 'exercise', langauge: 'language', lenght: 'length',
  grammer: 'grammar', gramar: 'grammar', sentance: 'sentence', paragragh: 'paragraph', mathmatics: 'mathematics',
  algorithim: 'algorithm', algoritm: 'algorithm', progam: 'program', prgram: 'program', funtion: 'function',
  fucntion: 'function', varible: 'variable', studing: 'studying', studnet: 'student', excercise: 'exercise',
  wensday: 'Wednesday', febuary: 'February', wich: 'which', alredy: 'already', allready: 'already', abit: 'a bit',
};

const MISSING_APOSTROPHE = {
  dont: "don't", cant: "can't", wont: "won't", doesnt: "doesn't", isnt: "isn't", arent: "aren't", wasnt: "wasn't",
  werent: "weren't", didnt: "didn't", couldnt: "couldn't", shouldnt: "shouldn't", wouldnt: "wouldn't",
  havent: "haven't", hasnt: "hasn't", hadnt: "hadn't", im: "I'm", ive: "I've", youre: "you're", theyre: "they're",
  thats: "that's", whats: "what's", hasn: "hasn't", youve: "you've", theyve: "they've", weve: "we've",
};

const ABBREVIATIONS = new Set(['e.g', 'i.e', 'etc', 'vs', 'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'no',
  'fig', 'eq', 'approx', 'inc', 'ltd', 'cf', 'al', 'ex', 'ch', 'vol', 'pp', 'p', 'a.m', 'p.m']);

const AN_EXCEPTIONS_A = /^(uni|use|usu|uti|uter|euro|one|once|ubiq|ufo|ura|uro|usa|eul|ewe)/i;   // "a university"
const AN_EXCEPTIONS_AN = /^(hour|honest|honou?r|heir|herb)/i;                                      // "an hour"
const REPEAT_OK = new Set(['that', 'had', 'is', 'was', 'do', 'can', 'very', 'bye', 'no', 'so', 'ha', 'hey', 'knock']);

const VERBS_AFTER_I = 'am|was|have|had|will|would|can|could|think|know|want|need|like|love|do|did|got|see|feel|hope|guess|mean|believe|should|must|just|really|also|never|always|already|will|shall|might|may|am|go|went|saw|said|wish|wonder|agree|understand|learned|learnt|made|make|found|tried|used|live|work|study|teach|write|wrote|read|forgot|remember|appreciate|enjoy|prefer|suppose|promise|bet|assume';

function matchCase(orig, rep) {
  if (orig.toUpperCase() === orig && orig.length > 1) return rep.toUpperCase();
  if (orig[0] !== orig[0].toLowerCase() && !/^[A-Z]/.test(rep)) return rep[0].toUpperCase() + rep.slice(1);
  return rep;
}

/* Tokens that are really URLs, e-mail addresses, file names or code — never judge them. */
function isUrlish(text, start, end) {
  let a = start, b = end;
  while (a > 0 && !/\s/.test(text[a - 1])) a--;
  while (b < text.length && !/\s/.test(text[b])) b++;
  return /:\/\/|^www\.|@|\.(com|org|net|io|js|ts|py|html?|css|txt|pdf|md|json|app|dev|edu|bd|png|jpe?g|svg)\b/i.test(text.slice(a, b));
}

function isTechnical(text, start, end) {
  let a = start, b = end;
  while (a > 0 && !/\s/.test(text[a - 1])) a--;
  while (b < text.length && !/\s/.test(text[b])) b++;
  const token = text.slice(a, b).replace(/[.,;:!?)"'’”\]]+$/, '');
  return /[\/@_\\#=<>{}[\]]|:\/\/|\w\.\w|\d/.test(token);
}

export function check(text, { dictionary = new Set() } = {}) {
  const out = [];
  const add = (start, end, kind, id, message, suggestions) => {
    out.push({ start, end, kind, id, message, suggestions: [...new Set(suggestions)].filter(s => s !== text.slice(start, end)) });
  };
  const word = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;
  let m;

  /* ---- word-level: misspellings, missing apostrophes, lone "i" ---- */
  const wordsSeen = [];
  while ((m = word.exec(text))) {
    const w = m[0], lw = w.toLowerCase().replace(/’/g, "'"), s = m.index, e = s + w.length;
    wordsSeen.push({ w, lw, s, e });
    if (dictionary.has(lw)) continue;
    if (isTechnical(text, s, e)) continue;
    if (MISSPELLINGS[lw]) {
      add(s, e, 'spelling', 'spell', `“${w}” looks misspelled.`, [matchCase(w, MISSPELLINGS[lw])]);
    } else if (MISSING_APOSTROPHE[lw]) {
      add(s, e, 'spelling', 'apos', `“${w}” needs an apostrophe.`, [matchCase(w, MISSING_APOSTROPHE[lw])]);
    } else if (/^i['’](m|ll|ve|d)$/.test(lw) && w[0] === 'i') {
      add(s, e, 'grammar', 'cap-i', 'The pronoun “I” is always capitalised.', ['I' + w.slice(1)]);
    }
  }

  /* lone lowercase "i" used as the pronoun (but not the imaginary unit or an index) */
  const loneI = new RegExp(`(^|[\\s(“"'])i(?=\\s+(?:${VERBS_AFTER_I})\\b)`, 'g');
  while ((m = loneI.exec(text))) {
    const s = m.index + m[1].length;
    add(s, s + 1, 'grammar', 'cap-i', 'The pronoun “I” is always capitalised.', ['I']);
  }

  /* ---- repeated words ---- */
  for (let i = 1; i < wordsSeen.length; i++) {
    const a = wordsSeen[i - 1], b = wordsSeen[i];
    if (a.lw !== b.lw || REPEAT_OK.has(a.lw)) continue;
    if (!/^\s+$/.test(text.slice(a.e, b.s))) continue;
    add(a.s, b.e, 'grammar', 'repeat', `“${b.w}” is repeated.`, [a.w]);
  }

  /* ---- a / an ---- */
  const an = /\b(a|an)\s+([A-Za-z][A-Za-z'-]*)/gi;
  while ((m = an.exec(text))) {
    const art = m[1], next = m[2];
    if (/^[A-Z]{2,}$/.test(next)) continue;                          // acronyms: "a MP3", "an HTML" — sound-dependent
    const vowelSound = (/^[aeiou]/i.test(next) && !AN_EXCEPTIONS_A.test(next)) || AN_EXCEPTIONS_AN.test(next);
    const want = vowelSound ? 'an' : 'a';
    if (art.toLowerCase() === want) continue;
    add(m.index, m.index + art.length, 'grammar', 'a-an',
      `Use “${want}” before “${next}”.`, [matchCase(art, want)]);
  }

  /* ---- pattern rules: [regex, id, kind, message, (match)=>replacement of the span given by group `hit`] ---- */
  const rules = [
    [/\b(could|should|would|must|might)\s+of\b/gi, 'of', 'grammar', 'Use “have”, not “of”, after a modal verb.',
      (g) => [`${g[1]} have`], 0],
    [/\b(he|she|it)\s+(don['’]?t)\b/gi, 'agree', 'grammar', 'Singular subject: use “doesn’t”.',
      (g) => [`${g[1]} ${/’/.test(g[2]) ? 'doesn’t' : "doesn't"}`], 0],
    [/\b(I|you|we|they)\s+(doesn['’]?t)\b/gi, 'agree', 'grammar', 'Use “don’t” with this subject.',
      (g) => [`${g[1]} ${/’/.test(g[2]) ? 'don’t' : "don't"}`], 0],
    [/\b(he|she|it)\s+have\b/gi, 'agree', 'grammar', 'Singular subject: use “has”.', (g) => [`${g[1]} has`], 0],
    [/\b(I|you|we|they)\s+has\b/gi, 'agree', 'grammar', 'Use “have” with this subject.', (g) => [`${g[1]} have`], 0],
    [/\b(he|she|it)\s+do\b/gi, 'agree', 'grammar', 'Singular subject: use “does”.', (g) => [`${g[1]} does`], 0],
    [/\bI\s+(is|are)\b/g, 'agree', 'grammar', 'Use “am” with “I”.', () => ['I am'], 0],
    [/\b(he|she|it)\s+(are|am)\b/gi, 'agree', 'grammar', 'Singular subject: use “is”.', (g) => [`${g[1]} is`], 0],
    [/\b(you|we|they)\s+(is|am)\b/gi, 'agree', 'grammar', 'Plural subject: use “are”.', (g) => [`${g[1]} are`], 0],
    [/\b(you|we|they)\s+was\b/gi, 'agree', 'grammar', 'Plural subject: use “were”.', (g) => [`${g[1]} were`], 0],
    [/\bpeople\s+is\b/gi, 'agree', 'grammar', '“People” is plural: use “are”.', (g) => [g[0].replace(/is$/i, 'are')], 0],
    [/\bthere\s+is\s+(many|several|few|two|three|four|five|six|seven|eight|nine|ten|numerous|multiple|both)\b/gi,
      'agree', 'grammar', 'Plural noun follows: use “there are”.', (g) => [`there are ${g[1]}`.replace(/^t/, g[0][0])], 0],
    [/\b(more|less|better|worse|bigger|smaller|larger|faster|slower|higher|lower|greater|rather|other|older|younger|easier|harder|taller|longer|shorter|cheaper|stronger|weaker)\s+then\b/gi,
      'than', 'grammar', 'Comparisons use “than”, not “then”.', (g) => [`${g[1]} than`], 0],
    [/\bits\s+(a|an|the|not|been|going|very|really|just|too|so|my|our|your|their|his|her|important|possible|true|clear|easy|hard|good|bad|great|okay|ok|nice|fun|because|now|here|there)\b/gi,
      'its', 'grammar', '“It’s” (it is) needs an apostrophe here.', (g) => [`${g[0][0]}t's ${g[1]}`], 0],
    [/\bit['’]s\s+own\b/gi, 'its', 'grammar', 'The possessive is “its”, without an apostrophe.', () => ['its own'], 0],
    [/\byour\s+(welcome|going|a|the|not|being|doing|very|so|too)\b/gi, 'your', 'grammar', 'Do you mean “you’re” (you are)?',
      (g) => [`${g[0][0]}ou're ${g[1]}`], 0],
    [/\byou['’]re\s+(own|car|house|name|work|friends?|family|book|phone|email)\b/gi, 'your', 'grammar',
      'The possessive is “your”.', (g) => [`${g[0][0]}our ${g[1]}`], 0],
    [/\btheir\s+(is|are|was|were)\b/gi, 'their', 'grammar', 'Do you mean “there”?', (g) => [`${g[0][0] === 'T' ? 'There' : 'there'} ${g[1]}`], 0],
    [/\btheir\s+(going|being|not|doing|a|an)\b/gi, 'their', 'grammar', 'Do you mean “they’re” (they are)?',
      (g) => [`${g[0][0] === 'T' ? "They're" : "they're"} ${g[1]}`], 0],
    [/\bthere\s+(own|house|car|friends?|family|parents|children|kids|team|school|work|teacher|teachers|homework)\b/gi,
      'their', 'grammar', 'The possessive is “their”.', (g) => [`${g[0][0] === 'T' ? 'Their' : 'their'} ${g[1]}`], 0],
    [/\bto\s+(much|expensive|difficult)\b/gi, 'too', 'grammar', 'Do you mean “too”?',
      (g) => [`${g[0][0] === 'T' ? 'Too' : 'too'} ${g[1]}`], 0],
    [/\b(a\s+)?(?:could|couldn['’]t)\s+care\s+less\b/gi, 'idiom', 'style', 'The usual idiom is “couldn’t care less”.',
      () => ["couldn't care less"], 0],
    [/\bvery\s+unique\b/gi, 'style', 'style', '“Unique” is absolute, so “very” is unnecessary.', () => ['unique'], 0],
    [/\balot\b/gi, 'spell', 'spelling', '“A lot” is two words.', (g) => [matchCase(g[0], 'a lot')], 0],
  ];
  for (const [re, id, kind, message, fix] of rules) {
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      if (id === 'spell' && out.some(o => o.start === m.index)) continue;    // already caught by the word pass
      add(m.index, m.index + m[0].length, kind, id, message, fix(m));
    }
  }

  /* ---- punctuation & spacing ---- */
  const spacing = [
    [/(?<=[^\s\u00a0])[ \u00a0]{2,}(?=[^\s\u00a0])/g, 'space', 'Use a single space.', () => [' ']],
    [/(?<=[A-Za-z0-9])[ ]+(?=[,;!?](?:\s|$))/g, 'space', 'No space before punctuation.', () => ['']],
    [/(?<=[a-z]),(?=[A-Za-z])/g, 'space', 'Add a space after the comma.', () => [', ']],
    [/(?<=[a-z]{2})\.(?=[A-Z][a-z])/g, 'space', 'Add a space after the full stop.', () => ['. ']],
  ];
  for (const [re, id, message, fix] of spacing) {
    while ((m = re.exec(text))) {
      if (isUrlish(text, m.index, m.index + m[0].length)) continue;
      add(m.index, m.index + m[0].length, 'punct', id, message, fix(m));
    }
  }

  /* ---- capital letter at the start of a sentence ---- */
  const starts = /(^|[.!?]["')\]”’]*\s+)([a-z][a-z'’]*)/g;
  while ((m = starts.exec(text))) {
    const w = m[2], s = m.index + m[1].length, e = s + w.length;
    if (m[1] && /\.\s*$/.test(m[1])) {
      // look back at the token that ended in a full stop: abbreviations, initials, numbers, ellipses
      const before = text.slice(0, m.index + m[1].indexOf('.') + 1);
      const prev = (before.match(/([A-Za-z.]+)\.$/) || [])[1]?.toLowerCase();
      if (prev && (ABBREVIATIONS.has(prev) || prev.length === 1)) continue;
      if (/\.\.$/.test(before) || /\d\.$/.test(before)) continue;
    }
    if (dictionary.has(w.toLowerCase()) || isTechnical(text, s, e)) continue;
    if (out.some(o => o.start <= s && o.end >= e)) continue;                  // another rule already covers it
    add(s, e, 'grammar', 'cap', 'Start the sentence with a capital letter.', [w[0].toUpperCase() + w.slice(1)]);
  }

  /* ---- drop overlaps (keep the earliest / longest), sort ---- */
  out.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const clean = [];
  for (const o of out) {
    const last = clean[clean.length - 1];
    if (last && o.start < last.end) continue;
    clean.push(o);
  }
  return clean;
}
