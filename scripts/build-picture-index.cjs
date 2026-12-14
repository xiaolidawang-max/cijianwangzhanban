// Generate web-only contact sheets. Full-resolution art stays unchanged for zoom and local use.
// Run from the repository root with Node and sharp after changing any geography art or group order.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const sharp = require('sharp');
global.window = {};
require('../app/illustrated-data.js');
const { groups, chapter } = window.CijianIllustratedData;
const root = path.join(__dirname, '..');
const dir = path.join(root, 'app/illustrations');
const art = c => path.join(dir, 'geography', c.art + '.webp');
const deck = require('../app/lexicon-data.json').course.words.filter(w => w.chapter === chapter);
const dest = path.join(dir, 'cards');
fs.mkdirSync(dest, { recursive: true });

async function sheet(files, side, cols, quality, filename) {
  const tiles = [];
  for (const [i, file] of files.entries()) {
    const input = await sharp(file).resize(side, side, { fit: 'contain' }).png().toBuffer();
    tiles.push({ input, left: (i % cols) * side, top: Math.floor(i / cols) * side });
  }
  const rows = Math.ceil(files.length / cols);
  const output = await sharp({ create: { width: cols * side, height: rows * side, channels: 3, background: '#f5f6f4' } })
    .composite(tiles).webp({ quality, effort: 5 }).toFile(path.join(dir, filename));
  return output.size;
}

(async () => {
  const cards = groups.flatMap(g => g.cards).sort((a,b) => Number(a.art) - Number(b.art));
  if (cards.some((c,i) => Number(c.art) !== i + 1) || deck.length !== 240)
    throw new Error('Expected continuous image IDs in the first chapter');
  console.log('Index', await sheet(groups.map(g => art(g.cards[0])), 92, 10, 69, 'geography-index.webp'));
  console.log('Picture previews', await sheet(cards.map(art), 40, 16, 42, 'picture-preview.webp'));
  console.log('Study previews', await sheet(deck.map(w => path.join(root,'v30',w.imageUrl)), 40, 16, 42, 'study-preview.webp'));
  let total = 0;
  for (const [i,g] of groups.entries()) {
    // One image request per group, with one 448 px square for each word.
    const size = await sheet(g.cards.map(art), 448, g.cards.length, 73, 'cards/' + String(i+1).padStart(2,'0') + '.webp');
    total += size;
    if (i < 3 || i % 10 === 9) console.log('Group', i+1, size);
  }
  console.log(groups.length, 'groups,', total, 'bytes');
})().catch(err => { console.error(err); process.exitCode = 1; });
