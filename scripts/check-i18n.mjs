import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FONT_PATH = path.join(ROOT, 'public', 'fonts', 'Rubik.ttf');

function getTtfCoveredCodePoints(buffer) {
  const numTables = buffer.readUInt16BE(4);
  let cmapOffset = -1;
  for (let i = 0; i < numTables; i++) {
    const recordOffset = 12 + i * 16;
    const tag = buffer.toString('ascii', recordOffset, recordOffset + 4);
    if (tag === 'cmap') {
      cmapOffset = buffer.readUInt32BE(recordOffset + 8);
      break;
    }
  }
  if (cmapOffset === -1) {
    throw new Error('TTF cmap table not found');
  }

  const numSubtables = buffer.readUInt16BE(cmapOffset + 2);
  const covered = new Set();

  for (let i = 0; i < numSubtables; i++) {
    const subRecordOffset = cmapOffset + 4 + i * 8;
    const platformId = buffer.readUInt16BE(subRecordOffset);
    const encodingId = buffer.readUInt16BE(subRecordOffset + 2);
    const subtableOffset = cmapOffset + buffer.readUInt32BE(subRecordOffset + 4);
    const format = buffer.readUInt16BE(subtableOffset);

    if ((platformId === 3 && (encodingId === 1 || encodingId === 10)) || platformId === 0) {
      if (format === 4) {
        const segCount = buffer.readUInt16BE(subtableOffset + 6) / 2;
        const endCodesOffset = subtableOffset + 14;
        const startCodesOffset = endCodesOffset + segCount * 2 + 2;
        const idDeltasOffset = startCodesOffset + segCount * 2;
        const idRangeOffsetsOffset = idDeltasOffset + segCount * 2;

        for (let s = 0; s < segCount; s++) {
          const endCode = buffer.readUInt16BE(endCodesOffset + s * 2);
          const startCode = buffer.readUInt16BE(startCodesOffset + s * 2);
          const idDelta = buffer.readInt16BE(idDeltasOffset + s * 2);
          const idRangeOffset = buffer.readUInt16BE(idRangeOffsetsOffset + s * 2);
          if (startCode === 0xffff && endCode === 0xffff) continue;

          for (let cp = startCode; cp <= endCode; cp++) {
            let glyphId = 0;
            if (idRangeOffset === 0) {
              glyphId = (cp + idDelta) & 0xffff;
            } else {
              const glyphOffset =
                idRangeOffsetsOffset + s * 2 + idRangeOffset + (cp - startCode) * 2;
              glyphId = buffer.readUInt16BE(glyphOffset);
              if (glyphId !== 0) {
                glyphId = (glyphId + idDelta) & 0xffff;
              }
            }
            if (glyphId !== 0) covered.add(cp);
          }
        }
      } else if (format === 12) {
        const numGroups = buffer.readUInt32BE(subtableOffset + 12);
        for (let g = 0; g < numGroups; g++) {
          const groupOffset = subtableOffset + 16 + g * 12;
          const startCharCode = buffer.readUInt32BE(groupOffset);
          const endCharCode = buffer.readUInt32BE(groupOffset + 4);
          for (let cp = startCharCode; cp <= endCharCode; cp++) {
            covered.add(cp);
          }
        }
      }
    }
  }
  return covered;
}

function checkFontGlyphs() {
  if (!fs.existsSync(FONT_PATH)) {
    throw new Error(`Missing font file at ${FONT_PATH}`);
  }
  const buffer = fs.readFileSync(FONT_PATH);
  const covered = getTtfCoveredCodePoints(buffer);

  const requiredChars =
    'ӘәҒғҚқҢңӨөҰұҮүҺһІі' +
    'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ' +
    'абвгдеёжзийклмнопрстуфхцчшщъыьэюя' +
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!?.,:-+/()%«»—';

  const missing = [];
  for (const ch of requiredChars) {
    if (!covered.has(ch.codePointAt(0))) {
      missing.push(`${ch} (U+${ch.codePointAt(0).toString(16).toUpperCase()})`);
    }
  }

  if (missing.length > 0) {
    throw new Error(`Font ${FONT_PATH} is missing glyphs: ${missing.join(', ')}`);
  }
  console.log(`Font glyph check passed: Rubik.ttf covers all Kazakh, Russian, and English glyphs (${covered.size} codepoints).`);
}

function extractKeys(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const keys = [];
  const regex = /^\s*([a-zA-Z0-9_]+)\s*:\s*(['"`])/gm;
  let match;
  while ((match = regex.exec(src)) !== null) {
    keys.push(match[1]);
  }
  return keys;
}

function checkI18nDictionaries() {
  const i18nDir = path.join(ROOT, 'src', 'i18n');
  const locales = ['kk', 'ru', 'en'];
  const dict = {};
  for (const loc of locales) {
    const filePath = path.join(i18nDir, `${loc}.ts`);
    if (!fs.existsSync(filePath)) {
      console.log(`Skipping dictionary check (${loc}.ts not created yet).`);
      return;
    }
    dict[loc] = new Set(extractKeys(filePath));
  }

  const base = dict.ru;
  for (const loc of ['kk', 'en']) {
    const missing = [...base].filter((k) => !dict[loc].has(k));
    const extra = [...dict[loc]].filter((k) => !base.has(k));
    if (missing.length > 0 || extra.length > 0) {
      throw new Error(
        `i18n mismatch in ${loc}.ts: missing=[${missing.join(', ')}], extra=[${extra.join(', ')}]`
      );
    }
  }
  console.log(`i18n dictionary check passed: kk, ru, en each define ${base.size} keys.`);
}

checkFontGlyphs();
checkI18nDictionaries();
