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
      text += span > 7 ? '?' : readGlyph(rows, glyphs, alphabet);
      rows.fill(0);
      span = 0;
    }
  }
  return text;
}

// Display only an unambiguous percentage. The activity test still uses the entire EXP number.
function readPercent(mask: Uint8Array, width: number, height: number) {
  for (let top = 0; top <= height - 7; top++) {
    if (!mask.subarray(top * width, (top + 1) * width).includes(2)) continue;
    const text = readLine(mask, width, top, EXP_GLYPHS, EXP_ALPHABET, 2);
    const match = /(?:^|\[)(\d{1,3}\.\d{3})%/.exec(text);
    if (match && Number(match[1]) <= 100) return match[1];
  }
}

// Only complete HUD lines can affect the account total. A percentage on its
// own is useful to display but cannot be converted into earned experience.
export function readExperience({ width, height, data }: Pixels) {
  if (height < 7 || height > 160 || width < 32 || width > 4096) return null;
  // A pixel-doubled HUD still contains the same seven-row glyphs.
  const scale = Math.round(width / 224);
  if (scale >= 2 && scale <= 3 && height === 14 * scale && width === 224 * scale) {
    const pixels = new Uint8ClampedArray(224 * 14 * 4);
    for (let y = 0; y < 14; y++) for (let x = 0; x < 224; x++) {
      const offset = ((y * scale + Math.floor(scale / 2)) * width + x * scale + Math.floor(scale / 2)) * 4;
      pixels.set(data.subarray(offset, offset + 4), (y * 224 + x) * 4);
    }
    return readExperience({ width: 224, height: 14, data: pixels });
  }
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    // Video chroma subsampling mixes the white strokes with the yellow fill.
    mask[i] = Number(data[i * 4] >= 200 && data[i * 4 + 1] >= 200 && data[i * 4 + 2] >= 96);
  }
  for (let top = 0; top <= height - 7; top++) {
    if (!mask.subarray(top * width, (top + 1) * width).includes(1)) continue;
    const text = readLine(mask, width, top, EXP_GLYPHS, EXP_ALPHABET, 1);
    const match = /^(0|[1-9]\d{0,2}(?:,\d{3}){0,5})\[(\d{1,3})\.(\d{3})%\]$/.exec(text);
    if (!match) continue;
    const percent = Number(match[2]) * 1000 + Number(match[3]);
    if (percent <= 100_000) return { value: BigInt(match[1].replaceAll(',', '')), percent };
  }
  return null;
}

function readNumbers(mask: Uint8Array, width: number, height: number): HuntSample | null {
  // Exclude vertical highlights at the fill boundary before splitting the digits.
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < height; y++) count += mask[y * width + x];
    if (count > 11) for (let y = 0; y < height; y++) mask[y * width + x] = 0;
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
  const { width, height, data } = frame;
  if (width < 8 || height < 4 || width > 4096 || height > 160) return null;
  const mask = new Uint8Array(width * height);
  const blue = new Uint16Array(width);
  let ink = 0, edges = 0, filledRows = 0;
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
      } else if (r >= 148 && g >= 182 && b >= 168) mask[i] = 1;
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
    return ink >= 12 && edges >= 16 ? { kind: 'experience', mask, ink, percent: readPercent(mask, width, height) } : null;
  }

  const digits = readNumbers(mask, width, height);
  if (digits) return digits;
  // Other UI scales: use the right edge of the blue fill, ignoring isolated pixels.
  if (filledRows < 3) return null;
  const threshold = Math.ceil(filledRows * 0.4);
  let run = 0, end = 0;
  for (let x = 0; x < width; x++) {
    run = blue[x] >= threshold ? run + 1 : 0;
    if (run >= 3) end = x + 1;
  }
  return end ? { kind: 'bar', value: end, maximum: width } : null;
}
