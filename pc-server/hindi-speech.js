// Turns an alert message typed in English letters into Hindi script, so the
// Hindi voice says it properly. It changes the script, not the language:
// "Rahul ne 500 rupees bheje" becomes "राहुल ने पाँच सौ रुपये भेजे".
// Only the spoken text goes through here. The alert on screen is not changed.

const { WORDS, SPELLED, HINGLISH_WORDS, ENGLISH_WORDS, IN_ENGLISH } = require('./hindi-words');

const MAX_CORRECTIONS = 200;
const MAX_CORRECTION_CHARS = 60;

// ── Numbers ────────────────────────────────────────────────

const ONES = ('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस ' +
  'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस ' +
  'चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ ' +
  'साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी ' +
  'अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे').split(' ');

const SCALES = [[10000000, 'करोड़'], [100000, 'लाख'], [1000, 'हज़ार'], [100, 'सौ']];

function numberToHindi(n) {
  if (n < 100) return ONES[n];
  if (n === 100) return 'सौ';
  for (const [size, name] of SCALES) {
    if (n >= size) {
      const rest = n % size;
      return `${numberToHindi(Math.floor(n / size))} ${name}${rest ? ` ${numberToHindi(rest)}` : ''}`;
    }
  }
  return '';
}

const digitByDigit = digits => [...digits].map(d => ONES[Number(d)]).join(' ');

// Phone numbers and ids are read digit by digit, everything else as a number.
function wholeToHindi(digits) {
  if (digits.length > 9 || (digits.length > 1 && digits[0] === '0')) return digitByDigit(digits);
  return numberToHindi(Number(digits));
}

function plainNumber(text) {
  const [whole, fraction] = text.replace(/,/g, '').split('.');
  const cleaned = (fraction || '').replace(/0+$/, '');
  return wholeToHindi(whole || '0') + (cleaned ? ` दशमलव ${digitByDigit(cleaned)}` : '');
}

function money(text) {
  const [whole, fraction] = text.replace(/,/g, '').split('.');
  const paise = fraction ? Number(fraction.padEnd(2, '0').slice(0, 2)) : 0;
  const rupees = Number(whole) === 1 ? 'एक रुपया' : `${wholeToHindi(whole.replace(/^0+(?=\d)/, ''))} रुपये`;
  if (!paise) return rupees;
  return Number(whole) === 0 ? `${numberToHindi(paise)} पैसे` : `${rupees} ${numberToHindi(paise)} पैसे`;
}

const NUMBER = '\\d+(?:,\\d{2,3})*(?:\\.\\d+)?';
const RUPEE_WORD = '(?:rupees?|rupaye|rupay|rupaiye|rupiya|rs|inr)(?![a-z])\\.?';
const MONEY_BEFORE = new RegExp(`(?:₹|(?<![a-z])(?:rs\\.?|inr))\\s*(${NUMBER})(?:\\s*/-)?(?:\\s*${RUPEE_WORD})?`, 'gi');
const MONEY_AFTER = new RegExp(`(${NUMBER})\\s*(?:/-(?:\\s*${RUPEE_WORD})?|₹|${RUPEE_WORD})`, 'gi');

function speakNumbers(text) {
  return text
    .replace(/(\d)k\b/gi, '$1 हज़ार')
    .replace(MONEY_BEFORE, (_, n) => ` ${money(n)} `)
    .replace(MONEY_AFTER, (_, n) => ` ${money(n)} `)
    .replace(new RegExp(`(${NUMBER})\\s*%`, 'g'), (_, n) => ` ${plainNumber(n)} प्रतिशत `)
    // Trailing commas belong to the sentence, not to the number.
    .replace(new RegExp(NUMBER, 'g'), n => ` ${plainNumber(n)} `);
}

// ── Spelling rules for words that are not in the list ──────

const CONSONANTS = [
  ['ddh', 'द्ध'], ['chh', 'छ'], ['ksh', 'क्ष'], ['tth', 'ट्ठ'], ['cch', 'च्छ'], ['sch', 'स्क'],
  ['sh', 'श'], ['ch', 'च'], ['kh', 'ख'], ['gh', 'घ'], ['jh', 'झ'], ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'],
  ['ck', 'क'], ['ss', 'स'], ['qu', 'क्व'], ['wh', 'व'], ['tt', 'ट्ट'], ['dd', 'ड्ड'],
  ['b', 'ब'], ['d', 'द'], ['f', 'फ़'], ['g', 'ग'], ['h', 'ह'], ['j', 'ज'], ['k', 'क'], ['l', 'ल'], ['m', 'म'],
  ['n', 'न'], ['p', 'प'], ['q', 'क'], ['r', 'र'], ['s', 'स'], ['t', 'त'], ['v', 'व'], ['w', 'व'], ['x', 'क्स'],
  ['y', 'य'], ['z', 'ज़']
];
// [letters, sign after a consonant, stand-alone letter]
const VOWELS = [
  ['aai', 'ाई', 'आई'], ['aa', 'ा', 'आ'], ['ee', 'ी', 'ई'], ['ea', 'ी', 'ई'], ['ii', 'ी', 'ई'], ['oo', 'ू', 'ऊ'], ['uu', 'ू', 'ऊ'],
  ['ai', 'ै', 'ऐ'], ['au', 'ौ', 'औ'], ['ou', 'ौ', 'औ'], ['ei', 'े', 'ए'],
  ['a', '', 'अ'], ['i', 'ि', 'इ'], ['u', 'ु', 'उ'], ['e', 'े', 'ए'], ['o', 'ो', 'ओ']
];
const LONG_AT_END = { a: ['ा', 'आ'], i: ['ी', 'ई'], u: ['ू', 'ऊ'], ie: ['ी', 'ई'] };

// Family-name endings whose "a" is long.
const ENDINGS = [
  ['walia', 'वालिया'], ['wala', 'वाला'], ['wale', 'वाले'], ['wal', 'वाल'], ['lal', 'लाल'], ['nath', 'नाथ'], ['das', 'दास'],
  ['raj', 'राज'], ['kant', 'कांत'], ['pal', 'पाल'], ['ram', 'राम'], ['endra', 'ेंद्र'], ['preet', 'प्रीत'], ['deep', 'दीप'],
  ['jeet', 'जीत'], ['tion', 'शन'], ['esh', 'ेश'], ['ish', 'ीश'], ['ash', 'ाश'], ['as', 'ास'], ['iv', 'ीव'], ['ir', 'ीर'],
  ['ant', 'ांत'], ['ey', 'े'], ['ore', 'ोर'], ['nce', 'ंस'], ['er', 'र'], ['dra', 'द्र']
];

function splitSounds(word) {
  const out = [];
  let i = 0;
  while (i < word.length) {
    const rest = word.slice(i);
    const vowel = VOWELS.find(v => rest.startsWith(v[0]));
    if (vowel) {
      out.push({ vowel });
      i += vowel[0].length;
      continue;
    }
    // "c" is soft before e, i and y.
    if (rest[0] === 'c' && !/^c(h|k|ch)/.test(rest)) {
      out.push({ letters: 'c', sign: /^c[eiy]/.test(rest) ? 'स' : 'क' });
      i += 1;
      continue;
    }
    const consonant = CONSONANTS.find(c => rest.startsWith(c[0]));
    if (!consonant) { i += 1; continue; }
    // A "y" that is not followed by a vowel is the vowel "i".
    if (consonant[0] === 'y' && out.length && !out[out.length - 1].vowel && !/^y[aeiou]/.test(rest)) {
      out.push({ vowel: VOWELS.find(v => v[0] === 'i') });
      i += 1;
      continue;
    }
    out.push({ letters: consonant[0], sign: consonant[1] });
    i += consonant[0].length;
  }
  return out;
}

// Which neighbouring consonants are written joined. Others keep the silent
// "a" between them, which Hindi readers drop on their own.
function joins(a, b) {
  if (a.letters === b.letters) return true;
  if (b.letters === 'r') return /^(b|bh|d|dh|g|gh|k|kh|p|ph|t|th|s|sh|f|v)$/.test(a.letters);
  if (b.letters === 'y') return a.letters !== 'r';
  if (a.letters === 'r') return /^(m|t|th|d|dh|v|w|g|j|n|ch|sh)$/.test(b.letters);
  if (a.letters === 's') return /^(t|th|k|p|m|n|w|v|l)$/.test(b.letters);
  if (a.letters === 'sh') return /^(t|w|v|n|m)$/.test(b.letters);
  if (b.letters === 'w' || b.letters === 'v') return /^(d|t|k|g)$/.test(a.letters);
  return /^(pt|kt|km|lp|mr|nv|lh|nh|mh|bd|jw|pl|kl|gl|bl|fl)$/.test(a.letters + b.letters);
}

function nasal(a, b) {
  if (a.letters === 'n') return /^(k|kh|g|gh|ch|chh|j|jh|t|th|d|dh|s|sh|tt|dd)$/.test(b.letters);
  return a.letters === 'm' && /^(b|bh|p|ph)$/.test(b.letters);
}

function spellBySound(word) {
  for (const [latin, hindi] of ENDINGS) {
    if (word.length > latin.length && word.endsWith(latin)) {
      const stem = word.slice(0, -latin.length);
      // These endings attach to a consonant, so they cannot follow a vowel.
      if ((latin === 'er' || /^\p{M}/u.test(hindi)) && !/[^aeiouy]$/.test(stem)) continue;
      return spellSounds(stem, false) + hindi;
    }
  }
  return spellSounds(word, true);
}

// Typed names use one "a" for both the short and the long sound. Returns the
// position of the "a" that is most likely long, or -1.
function longAIndex(word, sounds) {
  const isA = s => s && s.vowel && s.vowel[0] === 'a';
  const last = sounds.length - 1;
  const vowels = sounds.filter(s => s.vowel).length;
  // One syllable: Nath, Das, Shyam.
  if (vowels === 1 && isA(sounds[last - 1]) && !/(sh|y|(.)\2)$/.test(word)) return last - 1;
  // Before a last consonant and vowel: Rana, Radha, Tiwari, Raju.
  if (sounds[last].vowel && /^[aiu]$/.test(sounds[last].vowel[0]) && isA(sounds[last - 2])) return last - 2;
  // "-an" after two consonants: Imran, Salman, Muskan.
  if (/[^aeiou]{2}an$/.test(word) && vowels > 1 && !/(sh|ch|kh|gh|th|dh|bh|ph)an$/.test(word)) return last - 1;
  // First syllable, before one consonant and another vowel: Rahul, Sahil, Javed.
  if (isA(sounds[1]) && sounds[2] && !sounds[2].vowel && sounds[3] && sounds[3].vowel && /^(r|s|j|g|kh|sh)$/.test(sounds[0].letters)) return 1;
  return -1;
}

function spellSounds(word, atWordEnd) {
  const sounds = splitSounds(word);
  const longA = atWordEnd ? longAIndex(word, sounds) : -1;
  let out = '';
  sounds.forEach((sound, i) => {
    const before = sounds[i - 1];
    const after = sounds[i + 1];
    if (sound.vowel) {
      const last = atWordEnd && !after;
      const long = last ? LONG_AT_END[sound.vowel[0]] : null;
      const afterConsonant = before && !before.vowel;
      if (i === longA) out += afterConsonant ? 'ा' : 'आ';
      else if (long) out += afterConsonant ? long[0] : (before && before.vowel[0] === 'i' ? 'या' : long[1]);
      else out += afterConsonant ? sound.vowel[1] : sound.vowel[2];
      return;
    }
    if (after && !after.vowel && nasal(sound, after)) {
      out += out ? 'ं' : sound.sign;
      return;
    }
    out += sound.sign;
    if (after && !after.vowel && joins(sound, after)) out += '्';
  });
  return out;
}

// ── Words ──────────────────────────────────────────────────

const LETTERS = {
  a: 'ए', b: 'बी', c: 'सी', d: 'डी', e: 'ई', f: 'एफ़', g: 'जी', h: 'एच', i: 'आई', j: 'जे', k: 'के', l: 'एल', m: 'एम',
  n: 'एन', o: 'ओ', p: 'पी', q: 'क्यू', r: 'आर', s: 'एस', t: 'टी', u: 'यू', v: 'वी', w: 'डब्ल्यू', x: 'एक्स', y: 'वाई', z: 'ज़ेड'
};
const spellOut = word => [...word].map(c => LETTERS[c]).join(' ');

// Returns { text, how }. "how" is list, letters or guess.
function speakWord(raw, inEnglish) {
  const word = raw.toLowerCase();
  if (inEnglish && IN_ENGLISH.has(word)) return { text: IN_ENGLISH.get(word), how: 'list' };
  if (word.length === 1) return { text: LETTERS[word], how: 'letters' };
  if (SPELLED.has(word)) return { text: spellOut(word), how: 'letters' };
  // "bhaiiii" and "soooo" are the same words said louder.
  const candidates = [word, word.replace(/(.)\1{2,}/g, '$1$1'), word.replace(/(.)\1+$/, '$1'), word.replace(/(.)\1{2,}/g, '$1')];
  for (const c of candidates) {
    if (c.length > 1 && WORDS.has(c)) return { text: WORDS.get(c), how: 'list' };
  }
  if (/^(.)\1+$/.test(word)) return { text: LETTERS[word[0]], how: 'letters' };
  if (!/[aeiouy]/.test(word)) return { text: spellOut(word.slice(0, 8)), how: 'letters' };
  return { text: spellBySound(candidates[1]), how: 'guess' };
}

// ── Corrections typed by the user ──────────────────────────

const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Accepts { "Saurabh": "सौरभ" } and drops anything unusable.
function cleanCorrections(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [from, to] of Object.entries(input).slice(0, MAX_CORRECTIONS)) {
    if (typeof to !== 'string') continue;
    const key = from.trim().toLowerCase();
    const value = to.trim();
    if (!key || !value || key.length > MAX_CORRECTION_CHARS || value.length > MAX_CORRECTION_CHARS) continue;
    Object.defineProperty(out, key, { value, enumerable: true, configurable: true, writable: true });
  }
  return out;
}

// One pass, longest first, so one correction never rewrites another's result.
function applyCorrections(text, corrections) {
  const clean = cleanCorrections(corrections);
  const keys = Object.keys(clean).sort((a, b) => b.length - a.length);
  if (!keys.length) return text;
  const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${keys.map(escapeRegex).join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
  return text.replace(pattern, found => clean[found.toLowerCase()] || found);
}

// ── Whole message ──────────────────────────────────────────

// Letters the voice does not know, swapped for ones it does.
const SWAPS = { 'ऋ': 'रि', 'ऍ': 'ऐ', 'ॅ': 'ै', 'ऎ': 'ए', 'ऒ': 'ओ', 'ॆ': 'े', 'ॊ': 'ो', 'ॐ': 'ओम', '॥': '।', 'ऽ': '' };

function forVoice(text) {
  return text.normalize('NFD').replace(/[ऋऍॅऎऒॆॊॐ॥ऽ]/g, c => SWAPS[c]);
}

// "is", "to" and "me" are words in both languages. The rest of the message
// shows which one is meant.
function looksEnglish(text) {
  let score = 0;
  for (const word of text.toLowerCase().match(/[a-z]+/g) || []) {
    if (IN_ENGLISH.has(word)) continue;
    if (HINGLISH_WORDS.has(word)) score -= 1;
    else if (ENGLISH_WORDS.has(word)) score += 1;
  }
  return score > 0;
}

function explainHindiSpeech(input, options = {}) {
  const guessed = [];
  let text = String(input || '').normalize('NFKC');
  text = applyCorrections(text, options.corrections);
  text = text
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966))
    .replace(/\bgoogle\s*pay\b/gi, 'गूगल पे')
    .replace(/\bphone\s*pe\b/gi, 'फ़ोनपे')
    .replace(/\bthank\s*(?:you|u)\b/gi, 'थैंक यू')
    .replace(/^\s*hi\b/i, 'हाय')
    .replace(/&/g, ' और ')
    .replace(/(\p{Script=Latin})['’](?=\p{Script=Latin})/gu, '$1');
  const inEnglish = looksEnglish(text);
  text = speakNumbers(text)
    // "RahulSharma" and "rahul_sharma" are two words.
    .replace(/([a-z])([A-Z][a-z])/g, '$1 $2')
    .normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/[a-z]+/gi, raw => {
      const { text: spoken, how } = speakWord(raw, inEnglish);
      if (how === 'guess') guessed.push({ word: raw, spoken: forVoice(spoken) });
      return spoken;
    })
    .replace(/\p{Script=Latin}/gu, '')
    .replace(/[^\p{L}\p{M}\s.,!?।]/gu, ' ')
    .replace(/(\p{Script=Devanagari})\s*\.+(?=\s|$)/gu, '$1।')
    .replace(/([!?,।.])[!?,।.\s]*(?=[!?,।.])/g, '')
    .replace(/\s+([!?,।.])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,!?।]+/, '')
    .trim();
  return { text: forVoice(text), guessed };
}

const toHindiSpeech = (input, options) => explainHindiSpeech(input, options).text;

// English needs no script change, only the corrections and no leftover symbols.
function cleanEnglishSpeech(input, corrections) {
  return forVoice(applyCorrections(String(input || '').normalize('NFKC'), corrections)
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(new RegExp(`(?:₹|(?<![a-z])(?:rs\\.?|inr))\\s*(${NUMBER})(?:\\s*/-)?`, 'gi'), (_, n) => `${n.replace(/,/g, '')} rupees`)
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{M}\p{N}\s.,!?।'%-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim());
}

module.exports = { toHindiSpeech, cleanEnglishSpeech, explainHindiSpeech, cleanCorrections, numberToHindi, spellBySound, forVoice };
