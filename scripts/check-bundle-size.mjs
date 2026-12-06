import fs from 'node:fs';
import path from 'node:path';

const DIST_DIR = path.join(process.cwd(), 'dist');
const MAX_WEB_BYTES = 100 * 1024 * 1024;

function getDirectorySize(dirPath) {
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirectorySize(fullPath);
    } else if (entry.isFile()) {
      total += fs.statSync(fullPath).size;
    }
  }
  return total;
}

if (!fs.existsSync(DIST_DIR)) {
  throw new Error('dist/ directory does not exist. Run npm run build first.');
}

const sizeBytes = getDirectorySize(DIST_DIR);
const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(2);
console.log(`Bundle size: ${sizeMb} MB (${sizeBytes} bytes) / Limit: 100.00 MB`);

if (sizeBytes > MAX_WEB_BYTES) {
  throw new Error(`Bundle size ${sizeMb} MB exceeds 100 MB limit!`);
}
