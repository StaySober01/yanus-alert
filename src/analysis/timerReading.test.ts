import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { createWorker, PSM } from 'tesseract.js';
import { expect, it } from 'vitest';
import { YanusLocator } from './yanusLocator';
import { hasWideTimer, timerImage } from './timerImage';
import { parseBuffNumber, parseTimer } from './timerReading';
import { buffTimerImage } from './buffTimerImage';
it('reads pixels in the supplied labeled fixtures using the same local OCR model', async () => {
 const worker = await createWorker('eng',0,{langPath:resolve('node_modules/@tesseract.js-data/eng/4.0.0'),cacheMethod:'none',legacyCore:true,legacyLang:true});
 const locator = new YanusLocator(PNG.sync.read(readFileSync('public/templates/sol-yanus.png')));
 try {
  await worker.setParameters({classify_enable_learning: '0', classify_enable_adaptive_matcher: '0', tessedit_char_whitelist:'0123456789:',tessedit_pageseg_mode:PSM.SINGLE_LINE,user_defined_dpi:'300'});
  for (const [name, seconds] of [['11',11],['10',10],['9',9],['before',5],['after',79],['47',47],['after',79],['before',5],['9',9],['10',10],['11',11]] as const) {
   const frame = PNG.sync.read(readFileSync(`samples/fixtures/buffs-${name}.png`));
   const bounds = locator.locate(frame).icon!.bounds;
   const image = timerImage(frame,bounds); const buffer = PNG.sync.write({...image,data:Buffer.from(image.data)} as PNG);
   const {data} = await worker.recognize(buffer);
   const reading = parseTimer(data.text,data.confidence,hasWideTimer(frame,bounds));
   expect(reading?.seconds, `${name}: OCR=${data.text}, confidence=${data.confidence}`).toBe(seconds);
  }
  // Manually selected non-Yanus icons, a digits-only strip and a reduced-size timer.
  for (const [name, x, y, width, height, seconds] of [
    ['47', 100, 41, 32, 32, 24], ['47', 108, 51, 17, 12, 24], ['47', 164, 41, 32, 32, 17],
    ['47', 228, 4, 32, 32, 7], ['47', 4, 4, 32, 32, 176], ['after', 123, 6, 20, 20, 79],
    ['11', 160, 6, 20, 20, 11], ['9', 160, 6, 20, 20, 9],
  ] as const) {
    const frame = PNG.sync.read(readFileSync(`samples/fixtures/buffs-${name}.png`));
    const icon = new PNG({ width, height });
    PNG.bitblt(frame, icon, x, y, width, height, 0, 0);
    const digits = buffTimerImage(icon);
    if (!digits || digits.clipped) throw new Error(`Missing or clipped digits in ${name} at ${x},${y}`);
    const { data } = await worker.recognize(PNG.sync.write({ ...digits.image, data: Buffer.from(digits.image.data) } as PNG));
    expect(parseBuffNumber(data.text, data.confidence, digits.wideLayout)?.seconds,
      `buff ${x},${y}: OCR=${data.text}, confidence=${data.confidence}`).toBe(seconds);
  }
 } finally { await worker.terminate(); }
},30000);
it('strictly parses supported time formats and exposes inferred punctuation', () => {
 expect(parseTimer('1:19\n',80)?.seconds).toBe(79);
 expect(parseTimer('1 19',57,true)).toMatchObject({seconds:79,separatorInferred:true});
 for (const text of ['119','111','1:99','1 19','abc','99','-1','1:1','9:60','']) expect(parseTimer(text,90)).toBeNull();
 expect(parseTimer('10',39)).toBeNull(); expect(parseTimer('10',NaN)).toBeNull();
});
it('rejects a clipped buff number and skips icons without yellow digits', () => {
  const frame = PNG.sync.read(readFileSync('samples/fixtures/buffs-47.png'));
  const clipped = new PNG({ width: 18, height: 14 });
  PNG.bitblt(frame, clipped, 104, 47, 18, 14, 0, 0);
  expect(buffTimerImage(clipped)).toEqual({ clipped: true });
  const icon = new PNG({ width: 32, height: 32 });
  for (const x of [260, 292, 324, 356, 388]) {
    PNG.bitblt(frame, icon, x, 4, 32, 32, 0, 0);
    expect(buffTimerImage(icon)).toBeNull();
  }
});
it('supports numeric buff counters without loosening the Yanus timer format', () => {
  expect(parseBuffNumber('20', 90)?.seconds).toBe(20);
  expect(parseBuffNumber('99', 90)?.seconds).toBe(99);
  expect(parseBuffNumber('120', 90)?.seconds).toBe(120);
  expect(parseBuffNumber('1:19', 90)?.seconds).toBe(79);
  expect(parseBuffNumber('20', 20)).toBeNull();
  expect(parseBuffNumber('2?0', 90)).toBeNull();
  expect(parseTimer('99', 90)).toBeNull();
});

