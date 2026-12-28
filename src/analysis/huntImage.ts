import type { HuntSample, ProgressMode } from '../domain/HuntTracker';
import type { Pixels } from './yanusLocator';

// Each row is a bit mask for the small digits in the current MP / max MP display.
const MP_GLYPHS = [
  [14,17,17,17,17,17,17,17,14], [1,3,1,1,1,1,1,1,1],
  [14,17,17,1,2,4,8,16,31], [14,17,1,1,14,1,1,17,14],
  [6,6,10,10,18,18,31,2,2], [31,16,16,30,1,1,1,17,14],
  [14,17,16,16,30,17,17,17,14], [31,1,2,2,2,4,4,4,4],
  [14,17,17,17,14,17,17,17,14], [14,17,17,17,15,1,1,17,14],
  [1,1,1,2,2,2,4,4,4], // slash
];

const EXP_GLYPHS = [
  [14,17,17,17,17,17,14], [1,3,1,1,1,1,1], [14,17,1,2,4,8,31],
  [14,17,1,6,1,17,14], [2,6,10,18,31,2,2], [31,16,16,14,1,17,14],
  [14,17,16,30,17,17,14], [31,1,1,2,2,4,4], [14,17,17,14,17,17,14],
  [14,17,17,15,1,17,14], [0,0,0,0,0,0,1], [33,82,36,8,18,37,66],
  [3,2,2,2,2,2,3], [3,1,1,1,1,1,3], [0,0,0,0,0,1,2],
];
const EXP_ALPHABET = '0123456789.%[],';

function readGlyph(rows: number[], glyphs: number[][], alphabet: string) {
  let best = 3, symbol = '?';
  for (const [index, glyph] of glyphs.entries()) {
    let errors = 0;
    for (let i = 0; i < rows.length; i++) {
      let bits = rows[i] ^ glyph[i];
      while (bits) { errors++; bits &= bits - 1; }
    }
    if (errors < best) {
      best = errors;
      symbol = alphabet[index];
    } else if (errors === best) symbol = '?';
  }
  return symbol;
}

// Hovering the EXP bar can cover the right side of "%]" with the tooltip
// and pointer. Require the intact left ring and diagonal, never infer a digit.
function coveredPercent(rows: number[], span: number) {
  if (span < 5 || span > 10) return false;
  const percent = EXP_GLYPHS[EXP_ALPHABET.indexOf('%')];
  return rows.every((bits, y) => y < 5
    ? bits === (percent[y] >> 3) << (span - 4)
    : bits >> (span - 2) === percent[y] >> 5);
}

// Split a line at blank columns. A clipped/unreadable glyph cannot become a digit.
function readLine(mask: Uint8Array, width: number, top: number, glyphs: number[][], alphabet: string, ink: number) {
  const rows = new Array<number>(glyphs[0].length).fill(0);
  let text = '', span = 0;
  for (let x = 0; x <= width; x++) {
    let occupied = false;
    for (let i = 0; i < rows.length; i++) if (x < width && mask[(top + i) * width + x] === ink) occupied = true;
    if (occupied) {
      span++;
      for (let i = 0; i < rows.length; i++) rows[i] = (rows[i] << 1) | Number(mask[(top + i) * width + x] === ink);
    } else if (span) {
      if (x < width && glyphs === EXP_GLYPHS && coveredPercent(rows, span) && /\[\d{1,3}\.\d{3}$/.test(text)) {
        text += '…';
      } else {
        text += span > 7 ? '?' : readGlyph(rows, glyphs, alphabet);
      }
      rows.fill(0);
      span = 0;
    }
  }
  return text;
}

function parseExperience(text: string) {
  const match = /^(0|[1-9]\d{0,2}(?:,\d{3}){0,5})\[(\d{1,3})\.(\d{3})(?:%\]|…)$/.exec(text);
  if (!match) return null;
  const percent = Number(match[2]) * 1000 + Number(match[3]);
  if (percent <= 100_000) return { value: BigInt(match[1].replaceAll(',', '')), percent };
  return null;
}

// Display only an unambiguous percentage. Preserve the integer when the
// entire line is legible so that hovering the bar is not counted as activity.
function readDisplay(mask: Uint8Array, width: number, height: number) {
  for (let top = 0; top <= height - 7; top++) {
    if (!mask.subarray(top * width, (top + 1) * width).includes(2)) continue;
    const text = readLine(mask, width, top, EXP_GLYPHS, EXP_ALPHABET, 2);
    const match = /(?:^|\[)(\d{1,3}\.\d{3})(?:%|…$)/.exec(text);
    if (match && Number(match[1]) <= 100) {
      return { percent: match[1], value: parseExperience(text)?.value };
    }
  }
  return { percent: undefined };
}

// Enlarged HUDs repeat each glyph pixel. Use the same native grid for
// the live alerts, account recording and still-image tests.
function nativeStrip(frame: Pixels, mode: ProgressMode): Pixels {
  const { width, height, data } = frame;
  const w = mode === 'experience' ? 224 : 210;
  const h = mode === 'experience' ? 14 : 22;
  const scale = width / w;
  if ((scale !== 2 && scale !== 3) || height !== h * scale) return frame;
  const pixels = new Uint8ClampedArray(w * h * 4);
  const middle = Math.floor(scale / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const offset = ((y * scale + middle) * width + x * scale + middle) * 4;
    const target = (y * w + x) * 4;
    for (let i = 0; i < 4; i++) pixels[target + i] = data[offset + i];
  }
  return { width: w, height: h, data: pixels };
}

// Only complete numbers can affect the account total. A percentage on its
// own is useful to display but cannot be converted into earned experience.
export function readExperience(frame: Pixels) {
  const strip = nativeStrip(frame, 'experience');
  return readAtThreshold(strip, 200, 96) ?? readAtThreshold(strip, 215, 116);
}

function removeGlint(mask: Uint8Array, width: number, height: number, ink: number) {
  // The vertical glint at the end of the yellow fill extends above and
  // below the text. It must not become an extra digit on either side.
  for (let x = 0; x < width; x++) {
    let run = 0;
    for (let y = 0; y < height; y++) {
      run = mask[y * width + x] === ink ? run + 1 : 0;
      if (run >= 9) for (let j = y - 8; j <= y; j++) mask[j * width + x] = 0;
    }
  }
}

function readAtThreshold({ width, height, data }: Pixels, light: number, blue: number) {
  if (height < 7 || height > 160 || width < 32 || width > 4096) return null;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    // Video chroma subsampling mixes the white strokes with the yellow fill.
    mask[i] = Number(data[i * 4] >= light && data[i * 4 + 1] >= light && data[i * 4 + 2] >= blue);
  }
  removeGlint(mask, width, height, 1);
  for (let top = 0; top <= height - 7; top++) {
    if (!mask.subarray(top * width, (top + 1) * width).includes(1)) continue;
    const text = readLine(mask, width, top, EXP_GLYPHS, EXP_ALPHABET, 1);
    const reading = parseExperience(text);
    if (reading) return reading;
  }
  return null;
}

function readNumbers(mask: Uint8Array, width: number, height: number): HuntSample | null {
  // Exclude vertical highlights at the fill boundary before splitting the digits.
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < height; y++) count += mask[y * width + x];
    if (count > 11 || Math.abs(x - width / 2) > 70) {
      for (let y = 0; y < height; y++) mask[y * width + x] = 0;
    }
  }
  for (let y = 0; y < height;) {
    const top = y;
    while (y < height && mask.subarray(y * width, (y + 1) * width).includes(1)) y++;
    if (y - top === 9) {
      const text = readLine(mask, width, top, MP_GLYPHS, '0123456789/', 1);
      if (/^\d{1,8}\/\d{1,8}$/.test(text)) {
        const [value, maximum] = text.split('/').map(Number);
        if (maximum && value <= maximum) return { kind: 'mana', value, maximum };
      }
    }
    y++;
  }
  return null;
}

export function huntSample(frame: Pixels, mode: ProgressMode): HuntSample | null {
  const { width, height, data } = nativeStrip(frame, mode);
  if (width < 8 || height < 4 || width > 4096 || height > 160) return null;
  const mask = new Uint8Array(width * height);
  const blue = new Uint16Array(width);
  let ink = 0, edges = 0, filledRows = 0, outside = 0;
  let white = 0;
  for (let y = 0; y < height; y++) {
    let hasBlue = false;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const r = data[4 * i], g = data[4 * i + 1], b = data[4 * i + 2];
      if (mode === 'experience') {
        // A middle band keeps compression noise from toggling a digit's edge.
        // In downscaled captures the white text blends into the yellow EXP bar.
        const light = Math.min(r, g, b + (height <= 10 ? 85 : 55));
        mask[i] = light > 180 ? 2 : light < 140 ? 0 : 1;
        if (mask[i] === 2) ink++;
      } else if (r >= 148 && g >= 182 && b >= 168) {
        // Solid white digits stay visible even when the cyan fill edge
        // crosses a digit. Retain a softer mask for compressed video.
        mask[i] = r >= 230 && g >= 230 && b >= 230 ? 2 : 1;
        if (mask[i] === 2) white++;
        if (y < height * 0.2 || y >= height * 0.8) outside++;
      }
      if (x && mask[i - 1] !== mask[i]) edges++;
      if (mode === 'mana' && b > 145 && b - r > 55 && b >= g - 35) {
        blue[x]++;
        hasBlue = true;
      }
    }
    if (hasBlue) filledRows++;
  }
  if (mode === 'experience') {
    // Empty, covered and uniformly bright crops must not count as a stopped hunt.
    if (ink < 12 || edges < 16) return null;
    if (height === 14) removeGlint(mask, width, height, 2);
    return { kind: 'experience', mask, ink, ...readDisplay(mask, width, height) };
  }

  if (white >= 20) {
    const digits = readNumbers(mask.map(bit => Number(bit === 2)), width, height);
    if (digits) return digits;
  }
  for (let i = 0; i < mask.length; i++) if (mask[i]) mask[i] = 1;
  const digits = readNumbers(mask, width, height);
  if (digits) return digits;
  // Other UI scales: use the right edge of the blue fill, ignoring isolated pixels.
  // Overlapping hotkeys have bright artwork above and below the text.
  // Their blue pixels are not an observable MP fill boundary.
  if (filledRows < 3 || outside > width * height * 0.04) return null;
  const threshold = Math.ceil(filledRows * 0.4);
  let run = 0, end = 0;
  for (let x = 0; x < width; x++) {
    run = blue[x] >= threshold ? run + 1 : 0;
    if (run >= 3) end = x + 1;
  }
  return end ? { kind: 'bar', value: end, maximum: width } : null;
}
