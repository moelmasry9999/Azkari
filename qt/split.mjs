/* بيقسّم quran.json لملف صغير فيه بيانات السور والصفحات والأجزاء (quran-meta.json)
   ولـ30 ملف نص لكل جزء (qt/j1..j30.json)، عشان أول صفحة تفتح من غير ما تنزّل 1.4 ميجا.
   التشغيل: node qt/split.mjs   (من جذر المستودع) */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = JSON.parse(fs.readFileSync(path.join(root, 'quran.json'), 'utf8'));

const flat = [];
for (const s of src.s) {
  if (s.count !== s.a.length) throw new Error('count mismatch surah ' + s.n);
  for (const t of s.a) flat.push(t);
}
const total = flat.length;
if (src.page.length !== total || src.juz.length !== total) throw new Error('page/juz length mismatch');

const juzStart = {};
for (let g = 1; g <= total; g++) {
  const j = src.juz[g - 1];
  if (!juzStart[j]) juzStart[j] = g;
}

const qt = {};
for (let j = 1; j <= 30; j++) qt[j] = [];
for (let g = 1; g <= total; g++) qt[src.juz[g - 1]].push(flat[g - 1]);

/* تحقق: كل آية ترجع زي الأصل بالحرف */
for (let g = 1; g <= total; g++) {
  const j = src.juz[g - 1];
  if (qt[j][g - juzStart[j]] !== flat[g - 1]) throw new Error('round-trip failed at ayah ' + g);
}

const meta = {
  basmala: flat[0],
  s: src.s.map(s => { const o = {}; for (const k of Object.keys(s)) if (k !== 'a') o[k] = s[k]; return o; }),
  page: src.page,
  juz: src.juz,
  juzStart
};

fs.mkdirSync(path.join(root, 'qt'), { recursive: true });
fs.writeFileSync(path.join(root, 'quran-meta.json'), JSON.stringify(meta));
for (let j = 1; j <= 30; j++) fs.writeFileSync(path.join(root, 'qt', 'j' + j + '.json'), JSON.stringify(qt[j]));

const kb = n => Math.round(n / 1024) + ' KB';
console.log('quran-meta.json ' + kb(fs.statSync(path.join(root, 'quran-meta.json')).size));
console.log('qt total ' + kb(fs.readdirSync(path.join(root, 'qt')).filter(f => f.endsWith('.json')).reduce((a, f) => a + fs.statSync(path.join(root, 'qt', f)).size, 0)));
console.log('ayat ' + total + ', juz ' + Object.keys(juzStart).length + ' — round-trip ok');
