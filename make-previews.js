// make-previews.js — OPTIONAL but recommended for real protection.
// Creates a trimmed 20-second clip in /previews for every locked video,
// so unpaid users physically cannot get the full file. Needs ffmpeg installed.
//   npm run make-previews
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const db = require('./db');

const PREVIEW_SECONDS = 20;
const VIDEO_DIR = path.join(__dirname, 'videos');
const PREVIEW_DIR = path.join(__dirname, 'previews');
if (!fs.existsSync(PREVIEW_DIR)) fs.mkdirSync(PREVIEW_DIR, { recursive: true });

const locked = db.prepare('SELECT * FROM videos WHERE is_free=0').all();
if (!locked.length) {
  console.log('No locked videos found. Run `npm run seed` first.');
  process.exit(0);
}

for (const v of locked) {
  const src = path.join(VIDEO_DIR, v.filename);
  const out = path.join(PREVIEW_DIR, v.filename);
  if (!fs.existsSync(src)) {
    console.warn(`skip ${v.filename} (source missing)`);
    continue;
  }
  console.log(`Trimming ${v.filename} -> ${PREVIEW_SECONDS}s preview`);
  execFileSync('ffmpeg', [
    '-y', '-i', src,
    '-t', String(PREVIEW_SECONDS),
    '-c', 'copy',           // fast, no re-encode
    out,
  ], { stdio: 'ignore' });
}
console.log('Previews done.');
