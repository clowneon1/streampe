// Alert text typed in English letters is turned into Hindi script for the voice.

const { toHindiSpeech, explainHindiSpeech, cleanCorrections, numberToHindi, spellBySound } = require('../hindi-speech');
const { WORDS } = require('../hindi-words');

let passed = 0;
let failed = 0;
const plain = s => s.normalize('NFD');

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}
function says(input, expected, label, options) {
  const got = toHindiSpeech(input, options);
  ok(got === plain(expected), label);
  if (got !== plain(expected)) console.error(`     got "${got}"\n     not "${expected}"`);
}

console.log('Messages');
says('Rahul Sharma ne 500 rupees bheje.', 'राहुल शर्मा ने पाँच सौ रुपये भेजे।', 'the default alert line is fully converted');
says('RAHUL SHARMA ne', 'राहुल शर्मा ने', 'names in capitals are words, not letters');
says('A K Singh', 'ए के सिंह', 'initials are said as letters');
says('RahulSharma rahul_sharma', 'राहुल शर्मा राहुल शर्मा', 'joined names are split');
says('bhaiiiii mazaaaa aa gaya!!!', 'भाई मज़ा आ गया!', 'stretched words and repeated marks are cleaned up');
says('GG UPI', 'जी जी यू पी आई', 'short forms are said letter by letter');
says('Google Pay & PhonePe', 'गूगल पे और फ़ोनपे', 'payment apps have fixed spellings');
says('राहुल ने 500 रुपये भेजे', 'राहुल ने पाँच सौ रुपये भेजे', 'text already in Hindi is kept');
says('This is the best stream', 'दिस इज़ द बेस्ट स्ट्रीम', '"is" is English in an English message');
says('is stream me maza hai', 'इस स्ट्रीम में मज़ा है', '"is" is Hindi in a Hindi message');

console.log('Amounts and numbers');
says('₹1,23,456.50', 'एक लाख तेईस हज़ार चार सौ छप्पन रुपये पचास पैसे', 'Indian commas and paise');
for (const t of ['₹500', 'Rs 500', 'Rs. 500', 'INR 500', '500 rs', '500/-', '500 rupaye', '₹500.00', 'Rs. 500/- rupees']) {
  says(t, 'पाँच सौ रुपये', `"${t}" is five hundred rupees, said once`);
}
says('₹100', 'सौ रुपये', 'exactly a hundred is "sau"');
says('₹101', 'एक सौ एक रुपये', 'a hundred and one keeps "ek sau"');
says('₹1', 'एक रुपया', 'one rupee is singular');
says('₹0.50', 'पचास पैसे', 'less than a rupee is paise only');
says('9876543210', 'नौ आठ सात छह पाँच चार तीन दो एक शून्य', 'a phone number is read digit by digit');
says('1,2,3', 'एक, दो, तीन', 'a list of numbers is not one big number');
says('99.5%', 'निन्यानवे दशमलव पाँच प्रतिशत', 'decimals and percent');
ok(numberToHindi(10000000) === 'एक करोड़' && numberToHindi(1005) === 'एक हज़ार पाँच', 'large and gapped numbers');
ok(new Set(Array.from({ length: 100 }, (_, n) => numberToHindi(n))).size === 100, '0 to 99 are a hundred different words');

console.log('Corrections');
says('Xyla Roy ne', 'ज़ायला रॉय ने', 'a typed correction wins', { corrections: { XYLA: 'ज़ायला' } });
says('Rahul', 'राहूल', 'a correction wins over the built-in list', { corrections: { rahul: 'राहूल' } });
says('Ram Ramesh', 'श्याम रमेश', 'a correction does not touch longer words', { corrections: { ram: 'श्याम' } });
says('a.b c', 'रवि सी', 'special characters in a correction are plain text', { corrections: { 'a.b': 'रवि' } });
ok(Object.keys(cleanCorrections({ ok: 'ठीक', bad: 5, '': 'x', long: 'x'.repeat(61) })).join() === 'ok', 'unusable corrections are dropped');
ok([null, 'x', [1]].every(v => Object.keys(cleanCorrections(v)).length === 0), 'broken saved corrections are ignored');
ok(toHindiSpeech('constructor toString', { corrections: {} }).length > 0, 'built-in object names are ordinary words');
ok(Object.keys(cleanCorrections(JSON.parse('{"__proto__":"रवि"}'))).length === 1, '"__proto__" is an ordinary key');

console.log('Guesses');
ok(explainHindiSpeech('Rahul Zubinka').guessed.map(g => g.word).join() === 'Zubinka', 'only words missing from the list are reported as guesses');
ok(plain(spellBySound('rohit')) === plain('रोहित') && plain(spellBySound('imran')) === plain('इमरान'), 'the spelling rules handle plain names');

console.log('Safe for the voice');
// Characters the Supertonic voice has no sound for.
const UNKNOWN = /[\u0966-\u096f\u090b\u090d\u090e\u0912\u0945\u0946\u094a\u0950\u0965\u093d\u0958-\u095f]/;
ok([...WORDS.values()].every(w => !UNKNOWN.test(toHindiSpeech(w))), 'no listed word uses a character the voice does not know');
const messy = ['', null, undefined, '🔥🔥', '   ', 'https://example.com/x', '日本', 'José Ñandu', '<b>hi</b>', '१२३ ऋतु', "It's ok", '!!!', '\u0000'];
ok(messy.every(m => !/[A-Za-z0-9<>]/.test(toHindiSpeech(m)) && !UNKNOWN.test(toHindiSpeech(m))), 'messy input never leaves English letters, digits or tags');
ok(toHindiSpeech('🔥') === '' && toHindiSpeech(null) === '', 'nothing to say gives empty text');
const start = Date.now();
toHindiSpeech('a'.repeat(5000) + ' ' + '1,'.repeat(5000));
ok(Date.now() - start < 500, 'a very long message does not stall the server');

console.log(`\nHindi speech tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
