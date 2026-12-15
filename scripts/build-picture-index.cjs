// Generate web contact sheets. Original artwork stays available for zoom and file: use.
// From the repository root: node scripts/build-picture-index.cjs [geography|plants|ch03|...|ch22]
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const sharp = require('sharp');
global.window = {};
require('../app/illustrated-data.js');
require('../app/illustrated-plants.js');
require('../app/illustrated-ch03.js');
require('../app/illustrated-ch04.js');
require('../app/illustrated-book.js');
const root = path.join(__dirname, '..');
const dir = path.join(root, 'app/illustrations');
const dictionary = require('../app/lexicon-data.json').course.words;
const books = [window.CijianIllustratedData, window.CijianIllustratedPlants, window.CijianIllustratedAnimals, window.CijianIllustratedSpace, ...window.CijianIllustratedBook];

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

async function build({ chapter, groups, offset = 0, bookCards = false }) {
  const deck = dictionary.filter(w => w.chapter === chapter);
  const art = c => path.join(dir, chapter, c.art + '.webp');
  if (bookCards) {
    // The later chapters serve separate pictures directly from both URLs and file links.
    const byId = new Map(deck.map(w => [w.id, w.word.toLowerCase()]));
    const cards = groups.flatMap(g => g.cards);
    const linked = cards.filter(c => c.id);
    const keys = new Set(linked.map(c => c.id));
    if (new Set(cards.map(c => c.art)).size !== cards.length ||
        cards.some(c => String(c.bookNo) !== c.art || !fs.existsSync(art(c))) ||
        keys.size !== deck.length || keys.size !== linked.length ||
        linked.some(c => byId.get(c.id) !== c.w.toLowerCase())) {
      throw new Error('Invalid illustrated chapter ' + chapter);
    }
    console.log(chapter, 'index', await sheet(groups.map(g => art(g.cards[0])), 100, 10, 86, chapter + '-index.webp'));
    return;
  }
  const prefix = chapter === 'geography' ? '' : chapter + '-';
  const strips = chapter === 'geography' ? 'cards/' : 'cards/' + chapter + '/';
  fs.mkdirSync(path.join(dir, strips), { recursive: true });
  const cards = groups.flatMap(g => g.cards).sort((a, b) => Number(a.art) - Number(b.art));
  const linked = new Set(cards.filter(c => c.id).map(c => c.id));
  if (new Set(cards.map(c => c.art)).size !== cards.length ||
      cards.some((c, i) => c.id && (Number(c.art) !== i + offset + 1 || c.id !== deck[i]?.id)) || linked.size !== deck.length || deck.some(w => !linked.has(w.id)))
    throw new Error('Image or dictionary ID mismatch in ' + chapter);
  console.log(chapter, 'index', await sheet(groups.map(g => art(g.cards[0])), 92, 10, 69, chapter + '-index.webp'));
  console.log('Picture previews', await sheet(cards.map(art), 40, 16, 42, prefix + 'picture-preview.webp'));
  console.log('Study previews', await sheet(deck.map(w => path.join(root, 'v30', w.imageUrl)), 40, 16, 42, prefix + 'study-preview.webp'));
  let total = 0;
  for (const [i, g] of groups.entries()) {
    total += await sheet(g.cards.map(art), 448, g.cards.length, 73, strips + String(i + 1).padStart(2, '0') + '.webp');
  }
  console.log(groups.length, 'groups,', total, 'bytes');
}
(async () => {
  const chapters = books.filter(b => !process.argv[2] || b.chapter === process.argv[2]);
  if (!chapters.length) throw new Error('Unknown chapter');
  for (const chapter of chapters) await build(chapter);
})().catch(err => { console.error(err); process.exitCode = 1; });