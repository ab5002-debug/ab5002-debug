// Draws every profile card (light + dark) into profile/cards/ and writes README.md.
// Edit profile/config.json, not this file.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as icons from 'simple-icons';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(import.meta.url);
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const THEMES = ['light', 'dark'];
const FULL = 1280;
const HALF = 630;

// ---------- fonts ----------
const fontDir = dirname(require.resolve('@fontsource/jetbrains-mono/package.json'));
const FONT = {
  400: await readFile(join(fontDir, 'files/jetbrains-mono-latin-400-normal.woff2')),
  700: await readFile(join(fontDir, 'files/jetbrains-mono-latin-700-normal.woff2')),
};

// ---------- data ----------
const dataFile = join(here, 'data', 'github.json');
const real = existsSync(dataFile) ? JSON.parse(await readFile(dataFile, 'utf8')) : null;
const SAMPLE = !real;
const data = real ?? sampleData();

// ---------- helpers ----------
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const n2 = (x) => Math.round(x * 100) / 100;
const dl = (s) => ` style="animation-delay:${n2(s)}s"`;
const cw = (fs) => fs * 0.6; // JetBrains Mono advance width
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (iso, year = true) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ''}`;
};
const fmtNum = (v) => v.toLocaleString('en-US');

function rng(seed) {
  let a = typeof seed === 'number' ? seed : [...String(seed)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function palette(theme) {
  const c = config.colors[theme];
  const L = c.levels;
  return {
    ...c,
    theme,
    accent: theme === 'light' ? L[3] : L[4],
    strong: theme === 'light' ? L[4] : L[3],
    // 7 face shades, index 0 = darkest pixel of the photo
    face:
      theme === 'light'
        ? ['#4A0508', '#7A0A0E', '#9A0B10', '#C2111A', '#E1141A', '#F08A80', '#F7C6BF']
        : ['#4A0C10', '#6A0E13', '#9A1218', '#C8161C', '#E1141A', '#FF5A5E', '#FF9A9C'],
    langs:
      theme === 'light'
        ? ['#E1141A', '#9A0B10', '#F08A80', '#5E070A', '#F7C6BF', '#7A5E5A']
        : ['#FF5A5E', '#E1141A', '#9A1218', '#FFB0B2', '#5A0D12', '#A98F8B'],
  };
}

function wrap(text, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > max) {
      if (line) lines.push(line);
      line = word;
    } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}
const clip = (s, max) => (s.length > max ? s.slice(0, max - 1) + '.' : s);

// ---------- card shell ----------
const BASE_CSS = (T) => `
text{font-family:'JB',ui-monospace,monospace}
.pop,.flip,.drop,.glow,.lit{transform-box:fill-box;transform-origin:center}
.pop{animation:pop ${T}s infinite both}
.fade{animation:fade ${T}s infinite both}
.flip{animation:flip ${T}s infinite both}
.drop{animation:drop ${T}s infinite both}
.slide{animation:slide ${T}s infinite both}
@keyframes pop{0%{opacity:0;transform:scale(.2)}4%{opacity:1;transform:scale(1.18)}6%{transform:scale(1)}84%{opacity:1;transform:scale(1)}91%,100%{opacity:0;transform:scale(.2)}}
@keyframes fade{0%{opacity:0}5%{opacity:1}84%{opacity:1}91%,100%{opacity:0}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}4%{opacity:1;transform:scaleX(1)}84%{opacity:1;transform:scaleX(1)}91%,100%{opacity:0;transform:scaleX(0)}}
@keyframes drop{0%{opacity:0;transform:translateY(-70px)}3%{opacity:1;transform:translateY(2px)}4%{transform:translateY(0)}84%{opacity:1;transform:translateY(0)}91%,100%{opacity:0;transform:translateY(-70px)}}
@keyframes slide{0%{opacity:0;transform:translateX(-14px)}4%{opacity:1;transform:translateX(0)}84%{opacity:1;transform:translateX(0)}91%,100%{opacity:0;transform:translateX(-14px)}}
`;

async function card({ w, h, p, label, body, css = '', T = 12, sample = false }) {
  if (sample) {
    const tw = cw(12) * 11 + 20;
    body += `<g><rect x="${w - tw - 20}" y="22" width="${tw}" height="24" rx="6" fill="${p.levels[0]}" stroke="${p.border}"/>` +
      `<text x="${w - tw / 2 - 20}" y="38.5" font-size="12" text-anchor="middle" fill="${p.muted}">Sample data</text></g>`;
  }
  const chars = new Set();
  for (const m of body.matchAll(/>([^<>]+)</g)) for (const ch of unesc(m[1])) chars.add(ch);
  chars.add(' ');
  const text = [...chars].join('');
  let fonts = '';
  for (const weight of [400, 700]) {
    if (weight === 700 && !body.includes('font-weight="700"')) continue;
    const sub = await subsetFont(FONT[weight], text, { targetFormat: 'woff2' });
    fonts += `@font-face{font-family:'JB';font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
<style>${fonts}${BASE_CSS(T)}${css}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>
<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="14" fill="${p.bg}" stroke="${p.border}"/>
${body}
</svg>
`;
}

const title = (p, text, x = 32, y = 44) =>
  `<rect x="${x}" y="${y - 12}" width="12" height="12" rx="2" fill="${p.accent}"/>` +
  `<text x="${x + 22}" y="${y}" font-size="17" font-weight="700" fill="${p.text}">${esc(text)}</text>`;

// ---------- icons ----------
const LINE_ICONS = {
  csharp: `<path d="M12 2.5 20.5 7.25v9.5L12 21.5 3.5 16.75v-9.5Z"/><path d="M11 9.6a3 3 0 1 0 0 4.8M14.5 9.5v5M17 9.5v5M13.5 11h4.5M13.5 13h4.5" stroke-width="1.4"/>`,
  sqlserver: `<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8v-13M4.5 12c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8"/>`,
  visualstudio: `<path d="m8 6.5-5.5 5.5L8 17.5M16 6.5l5.5 5.5-5.5 5.5M14 4.5l-4 15"/>`,
  winforms: `<rect x="2.5" y="3.5" width="19" height="17" rx="2"/><path d="M2.5 8h19M6 12h5v5H6zM13.5 12.5h4.5M13.5 15.5h3"/>`,
  linkedin: `<rect x="2.5" y="2.5" width="19" height="19" rx="3.5"/><path d="M7.5 10.5v6.5M7.5 7.2v.1M11.5 17v-6.5M11.5 13.2c0-1.8 1.2-2.9 2.6-2.9s2.4.9 2.4 2.9V17"/>`,
};

function icon(slug, x, y, size, color) {
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  const s = size / 24;
  if (icons[key]) {
    return `<g transform="translate(${x} ${y}) scale(${n2(s)})"><path d="${icons[key].path}" fill="${color}"/></g>`;
  }
  const line = LINE_ICONS[slug] ??
    `<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 12h8M12 8v8"/>`;
  return `<g transform="translate(${x} ${y}) scale(${n2(s)})" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${line}</g>`;
}

// ---------- 5x7 pixel font ----------
const GLYPHS = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.....', '..#..'],
};

// ---------- photo ----------
async function photoGrid() {
  const ph = config.photo;
  const file = join(here, ph.file);
  if (!existsSync(file)) return null;
  const meta = await sharp(file).metadata();
  const c = ph.crop ?? {};
  const size = Math.min(c.size ?? Math.min(meta.width, meta.height), meta.width, meta.height);
  const left = Math.max(0, Math.min(c.left ?? (meta.width - size) / 2, meta.width - size));
  const top = Math.max(0, Math.min(c.top ?? (meta.height - size) / 2, meta.height - size));
  const { data: px } = await sharp(file)
    .extract({ left: Math.round(left), top: Math.round(top), width: Math.round(size), height: Math.round(size) })
    .resize(40, 40, { kernel: 'lanczos3' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const N = 40;
  const thr = ph.threshold ?? 12;
  const isBg = (v) => (ph.background === 'dark' ? v <= thr : v >= 255 - thr);
  // flood fill the background from the edges so dark hair or eyes are kept
  const bg = new Uint8Array(N * N);
  const stack = [];
  for (let i = 0; i < N; i++) stack.push([i, 0], [i, N - 1], [0, i], [N - 1, i]);
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= N || y >= N) continue;
    const k = y * N + x;
    if (bg[k] || !isBg(px[k])) continue;
    bg[k] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  const fg = [];
  for (let k = 0; k < N * N; k++) if (!bg[k]) fg.push(px[k]);
  fg.sort((a, b) => a - b);
  const lo = fg[Math.floor(fg.length * 0.03)] ?? 0;
  const hi = fg[Math.floor(fg.length * 0.97)] ?? 255;
  const cells = [];
  for (let k = 0; k < N * N; k++) {
    if (bg[k]) continue;
    const t = Math.max(0, Math.min(0.999, (px[k] - lo) / Math.max(1, hi - lo)));
    cells.push({ x: k % N, y: Math.floor(k / N), shade: Math.floor(t * 7) });
  }
  return cells;
}
const PHOTO = await photoGrid();

// ---------- cards ----------
async function headerCard(p) {
  const T = 12;
  const W = FULL, H = 420;
  const r = rng('header');
  let body = '';
  // photo, 40x40
  const px0 = 40, py0 = 40, cell = 8.5, sq = 7.2;
  let empty = '', face = '';
  const faceSet = new Map((PHOTO ?? []).map((c) => [c.y * 40 + c.x, c]));
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const X = n2(px0 + x * cell), Y = n2(py0 + y * cell);
      empty += `<rect x="${X}" y="${Y}" width="${sq}" height="${sq}" rx="1.6"/>`;
      const c = faceSet.get(y * 40 + x);
      if (c) {
        const d = 0.1 + (Math.hypot(x - 19.5, y - 19.5) / 28) * 1.6 + r() * 0.3;
        // light theme: bright skin = light square; dark theme: bright skin = bright square
        face += `<rect class="pop" x="${X}" y="${Y}" width="${sq}" height="${sq}" rx="1.6" fill="${p.face[c.shade]}"${dl(d)}/>`;
      }
    }
  }
  body += `<g fill="${p.levels[0]}">${empty}</g>${face}`;

  // name in 5x7 font
  const name = config.name.toUpperCase().slice(0, 8).split('').map((ch) => (GLYPHS[ch] ? ch : ' '));
  const cols = name.length * 6 - 1 + 4, rows = 11;
  const gx = 430, gy = 40;
  const nc = Math.min(24, (W - 40 - gx) / cols), ns = n2(nc * 0.8);
  const lit = new Set();
  name.forEach((ch, i) => GLYPHS[ch].forEach((row, ry) => [...row].forEach((v, rx) => {
    if (v === '#') lit.add(`${2 + i * 6 + rx},${2 + ry}`);
  })));
  let base = '', rnd = '', on = '', clipRects = '';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const X = n2(gx + x * nc), Y = n2(gy + y * nc);
      const d = x * 0.045 + y * 0.012;
      base += `<rect x="${X}" y="${Y}" width="${ns}" height="${ns}" rx="2.5"/>`;
      const lv = r() < 0.38 ? 0 : 1 + Math.floor(r() * 4);
      if (lv) rnd += `<rect class="rnd" x="${X}" y="${Y}" width="${ns}" height="${ns}" rx="2.5" fill="${p.levels[lv]}"${dl(d)}/>`;
      if (lit.has(`${x},${y}`)) {
        on += `<rect class="lit" x="${X}" y="${Y}" width="${ns}" height="${ns}" rx="2.5" fill="${p.accent}"${dl(d)}/>`;
        clipRects += `<rect x="${X}" y="${Y}" width="${ns}" height="${ns}" rx="2.5"/>`;
      }
    }
  }
  const gw = cols * nc, gh = rows * nc;
  body += `<defs><clipPath id="nameclip">${clipRects}</clipPath>` +
    `<linearGradient id="sweepg" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${p.theme === 'light' ? 0.6 : 0.5}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`;
  body += `<g fill="${p.levels[0]}">${base}</g>${rnd}${on}`;
  body += `<g clip-path="url(#nameclip)"><rect class="sweep" x="${n2(gx - 220)}" y="${gy}" width="180" height="${n2(gh)}" fill="url(#sweepg)"/></g>`;

  const roleFs = Math.min(22, (W - 40 - gx) / (config.role.length * 0.6));
  const ty = gy + gh + 46;
  body += `<text class="fade" x="${gx}" y="${n2(ty)}" font-size="${n2(roleFs)}" font-weight="700" fill="${p.text}"${dl(2.6)}>${esc(config.role)}</text>`;
  body += `<g class="fade"${dl(3)}><rect x="${gx}" y="${n2(ty + 22)}" width="11" height="11" rx="2" fill="${p.accent}"/>` +
    `<text x="${gx + 20}" y="${n2(ty + 33)}" font-size="17" fill="${p.muted}">${esc(config.location)}  ·  @${esc(config.username)}</text></g>`;

  const css = `
.rnd{opacity:0;animation:rnd ${T}s infinite both}
.lit{animation:lit ${T}s infinite both}
.sweep{animation:sweep ${T}s infinite both}
@keyframes rnd{0%{opacity:0}3%{opacity:1}22%{opacity:1}27%,100%{opacity:0}}
@keyframes lit{0%,24%{opacity:0;transform:scale(.3)}28%{opacity:1;transform:scale(1.2)}30%{transform:scale(1)}86%{opacity:1;transform:scale(1)}92%,100%{opacity:0;transform:scale(.3)}}
@keyframes sweep{0%,36%{transform:translateX(0)}54%,100%{transform:translateX(${n2(gw + 440)}px)}}`;
  return card({ w: W, h: H, p, T, css, body, label: `${config.name}: ${config.role}, ${config.location}` });
}

async function aboutCard(p) {
  const T = 12;
  const items = config.about;
  const y0 = 108, step = 52;
  const H = y0 + (items.length - 1) * step + 50;
  let body = '';
  [p.levels[2], p.levels[3], p.levels[4]].forEach((c, i) => {
    body += `<rect x="${32 + i * 18}" y="30" width="11" height="11" rx="2" fill="${c}"/>`;
  });
  body += `<text x="100" y="40.5" font-size="15" fill="${p.muted}">~/${esc(config.username)} (main) $ git log --graph</text>`;
  body += `<line x1="0" y1="62" x2="${FULL}" y2="62" stroke="${p.border}"/>`;
  const L = (items.length - 1) * step;
  if (L > 0) body += `<line class="branch" x1="48" y1="${y0}" x2="48" y2="${y0 + L}" stroke="${p.levels[2]}" stroke-width="3" stroke-dasharray="${L}" stroke-dashoffset="0"/>`;
  items.forEach((it, i) => {
    const y = y0 + i * step;
    const d = 0.3 + i * 0.55;
    const hash = createHash('sha1').update(it.message).digest('hex').slice(0, 7);
    body += `<rect class="pop" x="41" y="${y - 7}" width="14" height="14" rx="3" fill="${i === 0 ? p.accent : p.strong}"${dl(d)}/>`;
    body += `<g class="slide"${dl(d + 0.1)}><text x="80" y="${y + 6}" font-size="18" fill="${p.text}">` +
      `<tspan fill="${p.accent}" font-weight="700">${hash}</tspan> ` +
      (i === 0 ? `<tspan fill="${p.strong}" font-weight="700">(HEAD -&gt; main)</tspan> ` : '') +
      `${esc(clip(it.message, i === 0 ? 70 : 86))}</text>` +
      `<text x="${FULL - 36}" y="${y + 6}" font-size="15" text-anchor="end" fill="${p.muted}">${esc(it.date)}</text></g>`;
  });
  const end = (0.3 + (items.length - 1) * 0.55) / T * 100;
  const css = `
.branch{animation:branch ${T}s infinite both}
@keyframes branch{0%,${n2(0.3 / T * 100)}%{stroke-dashoffset:${L}px}${n2(end)}%{stroke-dashoffset:0}84%{stroke-dashoffset:0}91%,100%{stroke-dashoffset:${L}px}}`;
  return card({ w: FULL, h: H, p, T, css, body, label: `About ${config.name}: ` + items.map((i) => i.message).join('; ') });
}

async function stackCard(p) {
  const T = 12;
  const items = config.stack.slice(0, 16);
  const tile = 136, gap = 16, x0 = 40, y0 = 72;
  const rows = Math.ceil(items.length / 8);
  const H = y0 + rows * tile + (rows - 1) * gap + 36;
  let body = title(p, 'stack');
  items.forEach((it, i) => {
    const x = x0 + (i % 8) * (tile + gap), y = y0 + Math.floor(i / 8) * (tile + gap);
    body += `<g class="flip"${dl(0.2 + i * 0.16)}>` +
      `<rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="12" fill="${p.levels[0]}" stroke="${p.border}"/>` +
      `<rect x="${x + 10}" y="${y + 10}" width="8" height="8" rx="2" fill="${p.accent}"/>` +
      icon(it.icon, x + tile / 2 - 22, y + 28, 44, p.text) +
      `<text x="${x + tile / 2}" y="${y + tile - 22}" font-size="14" text-anchor="middle" fill="${p.text}">${esc(clip(it.name, 13))}</text></g>`;
  });
  return card({ w: FULL, h: H, p, T, body, label: 'Tech stack: ' + items.map((i) => i.name).join(', ') });
}

async function statsCard(p) {
  const T = 12, H = 340;
  const stats = [
    ['commits', data.commits],
    ['PRs', data.pullRequests],
    ['issues', data.issues],
    ['stars', data.stars],
    ['repos', data.repos],
  ];
  const max = Math.max(10, ...stats.map((s) => s[1]));
  const slot = (HALF - 48) / 5, bw = 46, bh = 15, bg = 4, baseY = 284;
  let body = title(p, 'stats');
  stats.forEach(([label, v], t) => {
    const cx = 24 + slot * t + slot / 2;
    const blocks = v > 0 ? Math.max(1, Math.round((Math.log10(v + 1) / Math.log10(max + 1)) * 10)) : 0;
    for (let j = 0; j < blocks; j++) {
      const y = baseY - (j + 1) * (bh + bg) + bg;
      const c = p.levels[1 + Math.min(3, Math.floor((j * 4) / 10))];
      body += `<rect class="drop" x="${n2(cx - bw / 2)}" y="${y}" width="${bw}" height="${bh}" rx="3" fill="${c}"${dl(0.2 + t * 0.3 + j * 0.09)}/>`;
    }
    const top = baseY - blocks * (bh + bg) + bg;
    body += `<text class="fade" x="${n2(cx)}" y="${top - 12}" font-size="20" font-weight="700" text-anchor="middle" fill="${p.text}"${dl(0.4 + t * 0.3 + blocks * 0.09)}>${fmtNum(v)}</text>`;
    body += `<rect x="${n2(cx - bw / 2 - 6)}" y="${baseY + 6}" width="${bw + 12}" height="3" rx="1.5" fill="${p.border}"/>`;
    body += `<text x="${n2(cx)}" y="${baseY + 34}" font-size="14" text-anchor="middle" fill="${p.muted}">${label}</text>`;
  });
  const sum = stats.map(([l, v]) => `${v} ${l}`).join(', ');
  return card({ w: HALF, h: H, p, T, body, sample: SAMPLE, label: `GitHub stats: ${sum}${SAMPLE ? ' (sample data)' : ''}` });
}

function languageShares() {
  const ex = new Set(config.excludeLanguages ?? []);
  const entries = Object.entries(data.languages).filter(([n]) => !ex.has(n)).map(([n, v]) => [n, v.size ?? v]);
  const total = entries.reduce((s, e) => s + e[1], 0);
  if (!total) return [];
  entries.sort((a, b) => b[1] - a[1]);
  let list = entries.slice(0, 5);
  const rest = entries.slice(5).reduce((s, e) => s + e[1], 0);
  if (rest) list.push(['Other', rest]);
  const raw = list.map(([n, v]) => ({ name: n, exact: (v / total) * 100 }));
  raw.forEach((r) => (r.pct = Math.floor(r.exact)));
  let left = 100 - raw.reduce((s, r) => s + r.pct, 0);
  [...raw].sort((a, b) => (b.exact - b.pct) - (a.exact - a.pct)).forEach((r) => { if (left > 0) { r.pct++; left--; } });
  return raw.filter((r) => r.pct > 0);
}

async function languagesCard(p) {
  const T = 12, H = 340;
  const shares = languageShares();
  let body = title(p, 'languages');
  const gx = 32, gy = 78, c = 22, s = 18;
  const owner = [];
  shares.forEach((sh, i) => { for (let k = 0; k < sh.pct; k++) owner.push(i); });
  for (let k = 0; k < 100; k++) {
    const x = gx + (k % 10) * c, y = gy + Math.floor(k / 10) * c;
    body += `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="3" fill="${p.levels[0]}"/>`;
    if (owner[k] !== undefined) {
      body += `<rect class="pop" x="${x}" y="${y}" width="${s}" height="${s}" rx="3" fill="${p.langs[owner[k]]}"${dl(0.2 + k * 0.03)}/>`;
    }
  }
  shares.forEach((sh, i) => {
    const y = 96 + i * 34;
    body += `<g class="slide"${dl(0.4 + i * 0.25)}><rect x="290" y="${y - 13}" width="14" height="14" rx="3" fill="${p.langs[i]}"/>` +
      `<text x="316" y="${y}" font-size="15" fill="${p.text}">${esc(clip(sh.name, 18))}</text>` +
      `<text x="${HALF - 32}" y="${y}" font-size="15" font-weight="700" text-anchor="end" fill="${p.text}">${sh.pct}%</text></g>`;
  });
  if (!shares.length) body += `<text x="290" y="100" font-size="15" fill="${p.muted}">No language data yet</text>`;
  const label = 'Languages: ' + shares.map((s) => `${s.name} ${s.pct}%`).join(', ');
  return card({ w: HALF, h: H, p, T, body, sample: SAMPLE, label: label + (SAMPLE ? ' (sample data)' : '') });
}

function streaks(days) {
  let longest = { len: 0, start: null, end: null }, run = 0, runStart = null;
  days.forEach((d, i) => {
    if (d.count > 0) {
      if (!run) runStart = i;
      run++;
      if (run > longest.len) longest = { len: run, start: runStart, end: i };
    } else run = 0;
  });
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today may not have contributions yet
  let cur = { len: 0, start: null, end: null };
  for (let j = i; j >= 0 && days[j].count > 0; j--) cur = { len: cur.len + 1, start: j, end: i };
  return { longest, cur };
}

async function streakCard(p) {
  const T = 14, H = 310;
  const days = data.calendar;
  const { longest, cur } = streaks(days);
  const total = data.totalContributions ?? days.reduce((s, d) => s + d.count, 0);
  const max = Math.max(1, ...days.map((d) => d.count));
  const firstDow = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const c = 17, s = 14, x0 = 72, y0 = 100;
  let body = title(p, 'contributions');
  let cells = '', glow = '';
  let lastMonth = -1;
  const streakSet = new Map();
  if (longest.len) for (let k = longest.start; k <= longest.end; k++) streakSet.set(k, k - longest.start);
  const stepG = longest.len ? Math.min(0.18, 4.2 / longest.len) : 0;
  days.forEach((d, i) => {
    const pos = i + firstDow, w = Math.floor(pos / 7), dow = pos % 7;
    const x = x0 + w * c, y = y0 + dow * c;
    const m = Number(d.date.slice(5, 7)) - 1;
    if (dow === 0 && m !== lastMonth && w < 52) {
      body += `<text x="${x}" y="${y0 - 12}" font-size="12" fill="${p.muted}">${MONTHS[m]}</text>`;
      lastMonth = m;
    }
    const lv = d.count === 0 ? 0 : Math.min(4, Math.ceil((d.count / max) * 4));
    cells += `<rect class="pop" x="${x}" y="${y}" width="${s}" height="${s}" rx="3" fill="${p.levels[lv]}"${dl(0.1 + w * 0.03 + dow * 0.01)}/>`;
    if (streakSet.has(i)) {
      glow += `<rect class="glow" x="${x - 1}" y="${y - 1}" width="${s + 2}" height="${s + 2}" rx="3.5" fill="${p.accent}" stroke="${p.text}" stroke-width="1.5"${dl(2.2 + streakSet.get(i) * stepG)}/>`;
    }
  });
  ['Mon', 'Wed', 'Fri'].forEach((l, i) => {
    body += `<text x="32" y="${y0 + (1 + i * 2) * c + 11}" font-size="12" fill="${p.muted}">${l}</text>`;
  });
  body += cells + glow;
  const range = (st) => (st.len ? `${fmtDate(days[st.start].date, false)} - ${fmtDate(days[st.end].date)}` : 'no streak yet');
  const blocks = [
    ['total contributions', fmtNum(total), `${fmtDate(days[0].date)} - now`],
    ['current streak', `${cur.len} ${cur.len === 1 ? 'day' : 'days'}`, range(cur)],
    ['longest streak', `${longest.len} ${longest.len === 1 ? 'day' : 'days'}`, range(longest)],
  ];
  const sx = 1010;
  body += `<line x1="${sx - 24}" y1="84" x2="${sx - 24}" y2="${H - 40}" stroke="${p.border}"/>`;
  blocks.forEach(([label, val, sub], i) => {
    const y = 106 + i * 72;
    body += `<g class="fade"${dl(1 + i * 0.4)}><text x="${sx}" y="${y}" font-size="24" font-weight="700" fill="${i === 2 ? p.accent : p.text}">${esc(val)}</text>` +
      `<text x="${sx}" y="${y + 20}" font-size="13" fill="${p.muted}">${esc(label)}</text>` +
      `<text x="${sx}" y="${y + 37}" font-size="12" fill="${p.muted}">${esc(sub)}</text></g>`;
  });
  const css = `
.glow{animation:glow ${T}s infinite both}
@keyframes glow{0%{opacity:0;transform:scale(.2)}2%{opacity:1;transform:scale(1.35)}3.5%{transform:scale(1)}84%{opacity:1;transform:scale(1)}91%,100%{opacity:0;transform:scale(.2)}}`;
  const label = `${fmtNum(total)} contributions in the last year. Current streak ${cur.len} ${cur.len === 1 ? 'day' : 'days'}, longest streak ${longest.len} ${longest.len === 1 ? 'day' : 'days'}.`;
  return card({ w: FULL, h: H, p, T, css, body, sample: SAMPLE, label: label + (SAMPLE ? ' (sample data)' : '') });
}

async function projectsHeadCard(p) {
  const T = 12, H = 96;
  let body = title(p, 'projects', 32, 56);
  body += `<text x="180" y="56" font-size="15" fill="${p.muted}">$ ls ~/repos</text>`;
  const r = rng('ph');
  for (let i = 0; i < 26; i++) {
    for (let j = 0; j < 3; j++) {
      const lv = r() < 0.3 ? 0 : 1 + Math.floor(r() * 4);
      body += `<rect class="pop" x="${FULL - 40 - (26 - i) * 18}" y="${26 + j * 16}" width="13" height="13" rx="2.5" fill="${p.levels[lv]}"${dl(0.1 + i * 0.05 + j * 0.03)}/>`;
    }
  }
  return card({ w: FULL, h: H, p, T, body, label: 'Projects' });
}

async function projectCard(p, pr, idx) {
  const T = 12, H = 210;
  let body = '';
  for (let i = 0; i < 4; i++) {
    body += `<rect class="pop" x="${32 + (i % 2) * 11}" y="${28 + Math.floor(i / 2) * 11}" width="9" height="9" rx="2" fill="${p.levels[i + 1]}"${dl(0.1 + i * 0.08 + idx * 0.2)}/>`;
  }
  body += `<text class="fade" x="66" y="47" font-size="20" font-weight="700" fill="${p.text}"${dl(0.4 + idx * 0.2)}>${esc(clip(pr.name, 38))}</text>`;
  body += `<g fill="none" stroke="${p.muted}" stroke-width="2" stroke-linecap="round"><path d="M${HALF - 50} 30h12v12M${HALF - 38} 30l-12 12"/></g>`;
  const lines = wrap(pr.description, 60).slice(0, 3);
  lines.forEach((l, i) => {
    body += `<text class="fade" x="32" y="${90 + i * 23}" font-size="15" fill="${p.muted}"${dl(0.7 + idx * 0.2 + i * 0.15)}>${esc(l)}</text>`;
  });
  let x = 32;
  const by = 174;
  body += `<g class="fade"${dl(1.2 + idx * 0.2)}><rect x="${x}" y="${by - 12}" width="13" height="13" rx="3" fill="${p.accent}"/>` +
    `<text x="${x + 21}" y="${by}" font-size="14" fill="${p.text}">${esc(pr.language)}</text></g>`;
  x += 21 + cw(14) * pr.language.length + 20;
  (pr.tags ?? []).slice(0, 3).forEach((t, i) => {
    const w = cw(12) * t.length + 20;
    if (x + w > HALF - 24) return;
    body += `<g class="pop"${dl(1.4 + idx * 0.2 + i * 0.15)}><rect x="${n2(x)}" y="${by - 17}" width="${n2(w)}" height="24" rx="12" fill="${p.levels[0]}" stroke="${p.border}"/>` +
      `<text x="${n2(x + w / 2)}" y="${by}" font-size="12" text-anchor="middle" fill="${p.muted}">${esc(t)}</text></g>`;
    x += w + 8;
  });
  return card({ w: HALF, h: H, p, T, body, label: `${pr.name}: ${pr.description}` });
}

async function linkCard(p, ln, idx) {
  const T = 12, W = 290, H = 80;
  let body = icon(ln.icon, 24, 26, 28, p.text);
  body += `<text x="68" y="47" font-size="18" font-weight="700" fill="${p.text}">${esc(ln.label)}</text>`;
  for (let i = 0; i < 9; i++) {
    const lv = 1 + ((i + idx) % 4);
    body += `<rect class="pop" x="${W - 66 + (i % 3) * 14}" y="${19 + Math.floor(i / 3) * 14}" width="11" height="11" rx="2" fill="${p.levels[lv]}"${dl(0.1 + idx * 0.25 + i * 0.07)}/>`;
  }
  return card({ w: W, h: H, p, T, body, label: ln.label });
}

async function footerCard(p) {
  const T = 12, H = 250;
  const cmd = '$ git push origin main';
  const tw = cw(18) * cmd.length;
  let body = '';
  body += `<text class="keep" x="40" y="56" font-size="18" fill="${p.text}"><tspan fill="${p.accent}" font-weight="700">$</tspan>${esc(cmd.slice(1))}</text>`;
  body += `<rect class="type" x="36" y="36" width="${n2(tw + 16)}" height="28" fill="${p.bg}"/>`;
  body += `<text class="fade" x="40" y="92" font-size="15" fill="${p.muted}"${dl(1.9)}>Enumerating objects: 100, done. Writing objects:</text>`;
  const n = 50, sz = 18, gap = 4.4;
  for (let i = 0; i < n; i++) {
    const x = n2(40 + i * (sz + gap));
    body += `<rect x="${x}" y="112" width="${sz}" height="${sz}" rx="3" fill="${p.levels[0]}"/>`;
    body += `<rect class="pop" x="${x}" y="112" width="${sz}" height="${sz}" rx="3" fill="${p.levels[i < n - 1 ? 3 : 4]}"${dl(2.2 + i * 0.06)}/>`;
  }
  body += `<text class="fade" x="${FULL - 40}" y="126" font-size="15" font-weight="700" text-anchor="end" fill="${p.text}"${dl(5.2)}>100%</text>`;
  body += `<text class="fade" x="40" y="176" font-size="20" font-weight="700" fill="${p.accent}"${dl(5.5)}>Everything up-to-date</text>`;
  body += `<text class="fade" x="${FULL / 2}" y="222" font-size="15" text-anchor="middle" fill="${p.muted}"${dl(6)}>"${esc(config.footer)}"</text>`;
  const css = `
.keep{animation:keep ${T}s infinite both}
.type{transform:translateX(${n2(tw + 20)}px);animation:type ${T}s infinite both}
@keyframes keep{0%,84%{opacity:1}91%,100%{opacity:0}}
@keyframes type{0%{transform:translateX(0);animation-timing-function:steps(${cmd.length},end)}13%,100%{transform:translateX(${n2(tw + 20)}px)}}`;
  return card({ w: FULL, h: H, p, T, css, body, label: `git push origin main: Everything up-to-date. ${config.footer}` });
}

// ---------- sample data ----------
function sampleData() {
  const r = rng('sample');
  const today = new Date();
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const start = end - 364 * 864e5 - new Date(end - 364 * 864e5).getUTCDay() * 864e5;
  const calendar = [];
  let streak = 0;
  for (let t = start; t <= end; t += 864e5) {
    const active = streak > 0 ? r() < 0.82 : r() < 0.4;
    streak = active ? streak + 1 : 0;
    calendar.push({ date: new Date(t).toISOString().slice(0, 10), count: active ? 1 + Math.floor(r() * r() * 12) : 0 });
  }
  return {
    commits: 214, pullRequests: 9, issues: 4, stars: 12, repos: 6, followers: 26,
    totalContributions: calendar.reduce((s, d) => s + d.count, 0),
    calendar,
    languages: { 'Jupyter Notebook': 61000, 'C#': 28000, TSQL: 9000, Python: 4000 },
  };
}

// ---------- build ----------
const cardsDir = join(here, 'cards');
await rm(cardsDir, { recursive: true, force: true });
await mkdir(cardsDir, { recursive: true });

const projects = config.projects.slice(0, 4);
const links = config.links.filter((l) => l.url);
const specs = [
  ['header', headerCard],
  ['about', aboutCard],
  ['stack', stackCard],
  ['stats', statsCard],
  ['languages', languagesCard],
  ['streak', streakCard],
  ['projects', projectsHeadCard],
  ...projects.map((pr, i) => [`project-${i + 1}`, (p) => projectCard(p, pr, i)]),
  ...links.map((ln, i) => [`link-${ln.icon}`, (p) => linkCard(p, ln, i)]),
  ['footer', footerCard],
];
const labels = {};
for (const [name, fn] of specs) {
  for (const theme of THEMES) {
    const svg = await fn(palette(theme));
    labels[name] ??= svg.match(/aria-label="([^"]*)"/)[1];
    await writeFile(join(cardsDir, `${name}-${theme}.svg`), svg);
  }
}

// layout shared by README and preview
const row = (...items) => items;
const layout = [
  row({ card: 'header', w: '100%' }),
  row({ card: 'about', w: '100%' }),
  row({ card: 'stack', w: '100%' }),
  row({ card: 'stats', w: '49%' }, { card: 'languages', w: '49%' }),
  row({ card: 'streak', w: '100%' }),
  row({ card: 'projects', w: '100%' }),
  ...Array.from({ length: Math.ceil(projects.length / 2) }, (_, i) =>
    projects.slice(i * 2, i * 2 + 2).map((pr, j) => ({ card: `project-${i * 2 + j + 1}`, w: '49%', href: pr.url }))),
  links.map((ln) => ({ card: `link-${ln.icon}`, w: '23%', href: ln.url })),
  row({ card: 'footer', w: '100%' }),
];

const picture = ({ card: c, w, href }) => {
  const img = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${c}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="profile/cards/${c}-light.svg"><img alt="${labels[c]}" src="profile/cards/${c}-light.svg" width="${w}"></picture>`;
  return href ? `<a href="${esc(href)}">${img}</a>` : img;
};
const readme = `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->
${layout.map((r) => `<p align="center">\n${r.map(picture).join('\n')}\n</p>`).join('\n\n')}
`;
await writeFile(join(root, 'README.md'), readme);

// local preview (not committed)
const col = (theme, bg) => `<section style="background:${bg}"><h2>${theme}</h2><div class="md">${layout
  .map((r) => `<p align="center">${r.map(({ card: c, w, href }) => {
    const img = `<img alt="${labels[c]}" src="cards/${c}-${theme}.svg" width="${w}">`;
    return href ? `<a href="${esc(href)}">${img}</a>` : img;
  }).join(' ')}</p>`).join('\n')}</div></section>`;
await writeFile(join(here, 'preview.html'), `<!doctype html><html><head><meta charset="utf-8"><title>Profile preview</title>
<style>body{margin:0;display:flex;flex-wrap:wrap;font-family:system-ui}section{flex:1;min-width:860px;padding:24px 0}
h2{text-align:center;color:#888;font-weight:500}.md{width:830px;margin:0 auto}.md p{margin:0 0 16px}.md img{vertical-align:top}</style></head>
<body>${col('light', '#ffffff')}${col('dark', '#0d1117')}</body></html>`);

console.log(`render: ${specs.length * 2} cards written${SAMPLE ? ' (sample data)' : ''}, README.md updated.`);
