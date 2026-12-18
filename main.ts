// Flatten nested JSON rows into one dotted CSV table.
//
// A path trie caches every distinct key path once, so
// deep or repeated nesting never rebuilds the same
// dotted name. Each leaf node owns its column index;
// a dotted key and the nested path with the same name
// share one column through the name table. Rows keep
// flat index/cell pairs, the header sort only remaps
// positions, and no row is walked twice. Arrays stay
// whole as compact JSON text, null names its column
// with an empty cell, and an empty object names none.
const fs = process.getBuiltinModule('node:fs');

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inputName = fs.readdirSync(inDir)[0];
const rows = JSON.parse(fs.readFileSync(inDir + '/' + inputName, 'utf8'));

// Quote exactly when a field holds comma, quote, LF or CR.
const esc = (s) =>
  s.indexOf(',') >= 0 || s.indexOf('"') >= 0 || s.indexOf('\n') >= 0 || s.indexOf('\r') >= 0
    ? '"' + s.replaceAll('"', '""') + '"'
    : s;

const names = [];
const byName = Object.create(null);
const root = { name: '', idx: -1, kids: Object.create(null) };
const stored = [];

function walk(obj, node, pairs) {
  for (const key in obj) {
    let kid = node.kids[key];
    if (kid === undefined) {
      kid = {
        name: node.name ? node.name + '.' + key : key,
        idx: -1,
        kids: Object.create(null),
      };
      node.kids[key] = kid;
    }
    const value = obj[key];
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      walk(value, kid, pairs);
    } else {
      if (kid.idx < 0) {
        let idx = byName[kid.name];
        if (idx === undefined) {
          idx = names.length;
          byName[kid.name] = idx;
          names.push(kid.name);
        }
        kid.idx = idx;
      }
      pairs.push(
        kid.idx,
        value === null
          ? ''
          : typeof value === 'string'
            ? esc(value)
            : Array.isArray(value)
              ? esc(JSON.stringify(value))
              : String(value),
      );
    }
  }
}

for (const row of rows) {
  const pairs = [];
  walk(row, root, pairs);
  stored.push(pairs);
}

// JavaScript's default string order, dots included.
const sorted = names.slice().sort();
const pos = new Int32Array(names.length);
for (let i = 0; i < sorted.length; i++) pos[byName[sorted[i]]] = i;

const parts = [sorted.map(esc).join(',') + '\n'];
let totalPairs = 0;
for (const pairs of stored) totalPairs += pairs.length / 2;
// Sparse tables emit only the filled cells and the comma
// runs between them; dense tables fill and join a row.
if (sorted.length > 0 && totalPairs * 4 < stored.length * sorted.length) {
  const commas = [''];
  for (let i = 1; i <= sorted.length; i++) commas.push(commas[i - 1] + ',');
  for (const pairs of stored) {
    const order = [];
    for (let i = 0; i < pairs.length; i += 2) order.push(i);
    order.sort((a, b) => pos[pairs[a]] - pos[pairs[b]]);
    let prev = -1;
    for (const i of order) {
      const p = pos[pairs[i]];
      parts.push(commas[p - prev - (prev < 0 ? 1 : 0)], pairs[i + 1]);
      prev = p;
    }
    parts.push(commas[prev < 0 ? sorted.length - 1 : sorted.length - 1 - prev] + '\n');
  }
} else {
  const cells = new Array(sorted.length);
  for (const pairs of stored) {
    cells.fill('');
    for (let i = 0; i < pairs.length; i += 2) {
      cells[pos[pairs[i]]] = pairs[i + 1];
    }
    parts.push(cells.join(',') + '\n');
  }
}

try {
  fs.writeFileSync(outDir + '/' + inputName.replace(/\.in$/, '.out'), parts.join(''));
} catch {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outDir + '/' + inputName.replace(/\.in$/, '.out'), parts.join(''));
}
