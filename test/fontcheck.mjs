import fs from 'node:fs';
import * as fk from '../vendor/pdf-lib/fontkit.es.min.js';
const fontkit = fk.default || fk;
console.log('export keys:', Object.keys(fk).slice(0, 8), '| default keys:', fk.default ? Object.keys(fk.default).slice(0, 8) : 'none');
const fonts = ['assets/fonts/pdf/Cairo-Regular.ttf', 'assets/fonts/pdf/Tajawal-Regular.ttf'];
const probes = [[0x0627,'alef'], [0xFE8E,'alef.fina'], [0xFE8D,'alef.isol'], [0x0628,'beh'], [0xFE91,'beh.init'], [0xFE92,'beh.medi'], [0xFE90,'beh.fina'], [0x0640,'tatweel']];
for (const f of fonts) {
  const font = fontkit.create(fs.readFileSync(f));
  console.log(f);
  console.log('   cmap:', probes.map(([cp, l]) => l + '=' + (font.hasGlyphForCodePoint(cp) ? 'Y' : 'N')).join(' '));
  const run = font.layout('اختبار');
  console.log('   layout(اختبار) gids:', run.glyphs.map(g => g.id).join(','), '| adv:', run.positions.map(p => Math.round(p.xAdvance)).join(','));
  const run2 = font.layout('اب');
  console.log('   layout(اب) gids:', run2.glyphs.map(g => g.id).join(','));
}
