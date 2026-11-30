// Cube-only hard-demon GD level. Regenerate: node maps/cube-hard-demon.gen.js
// Writes maps/cube-hard-demon.gmd (GD level, import with GDShare / Geode) and
// maps/cube-hard-demon.json (same clicks as a trainer pattern, for practice / "GD로 매크로" check).
//
// How it works: a click script is simulated with approximate GD cube physics, then every ground spike
// column the simulated path clears (with MARGIN units to spare) gets a spike. Orbs go where the script clicks mid-air.
// ponytail: physics constants are approximations of GD 2.2 (jump 2.17 blocks, 0.39s airtime); if the macro
// dies in-game, tweak G/JUMP/SPEED or raise MARGIN and regenerate.
const fs = require('fs'), zlib = require('zlib'), path = require('path');

const G = 3449.5, JUMP = 670.8;                       // units/s², units/s (30 units = 1 block)
const SPEED = { 1: 311.58, 2: 387.42, 3: 468.0, 4: 576.0 };
const SPEED_ID = { 1: 201, 2: 202, 3: 203, 4: 1334 }, SPEED_KA4 = { 1: 0, 2: 2, 3: 3, 4: 4 };
const MINI_V = 0.8, MINI_SIZE = 18, BIG_SIZE = 30;
const MARGIN = 5;                                     // units of slack around each spike: small = tight timing
const DT = 1 / 240;

// Script. ['L', ms] jump ms after landing · ['O', ms] orb click ms after previous click
//         ['P', 'speed2'|'speed3'|'speed4'|'mini'|'big'] portal at next landing
const script = [
  ['L', 1200],
  // 1x: buffered jumps right on landing, off-beat walks
  ['L', 10], ['L', 120], ['L', 0], ['L', 250], ['L', 30], ['L', 0], ['L', 80], ['L', 400],
  // 1x: orb chains over spike pits
  ['L', 200], ['O', 230], ['O', 200], ['L', 60], ['O', 260], ['L', 0], ['O', 180], ['O', 180], ['O', 220], ['L', 300],
  ['P', 'speed2'],
  ['L', 0], ['L', 0], ['L', 90], ['L', 20], ['O', 210], ['L', 150], ['L', 0], ['O', 240], ['O', 170], ['L', 40], ['L', 0], ['L', 0], ['L', 350],
  ['P', 'mini'],
  ['L', 0], ['L', 60], ['L', 0], ['O', 160], ['O', 190], ['L', 30], ['L', 0], ['L', 0], ['L', 110], ['O', 200], ['L', 300],
  ['P', 'big'], ['P', 'speed3'],
  ['L', 0], ['L', 40], ['L', 0], ['O', 220], ['O', 200], ['O', 180], ['L', 20], ['L', 0], ['L', 70], ['L', 0], ['O', 250], ['L', 15], ['L', 0], ['L', 500],
  ['P', 'speed4'],
  ['L', 0], ['L', 30], ['O', 200], ['O', 200], ['L', 0], ['L', 0], ['L', 0], ['L', 60], ['O', 220], ['L', 10], ['L', 0],
];

// ---------- simulate ----------
let t = 0, x = 0, y = 0, vy = 0, ground = true, landT = 0, lastClick = 0, spd = 1, size = BIG_SIZE;
const trail = [], clicks = [], orbs = [], portals = [];
let i = 0, endT = Infinity;
while (t < endT) {
  const a = script[i];
  if (a) {
    const [k, v] = a;
    if (k === 'P' && ground) {
      if (v.startsWith('speed')) { spd = +v[5]; portals.push({ id: SPEED_ID[spd], x }); }
      else { size = v === 'mini' ? MINI_SIZE : BIG_SIZE; portals.push({ id: v === 'mini' ? 101 : 99, x }); }
      i++; continue;
    }
    const fire = k === 'L' ? ground && t >= landT + v / 1000 : k === 'O' && t >= lastClick + v / 1000;
    if (fire) {
      if (k === 'O') { if (ground) throw new Error(`orb #${i} fired on ground at t=${t.toFixed(3)}`); orbs.push({ x, y: y + size / 2 }); }
      vy = JUMP * (size === MINI_SIZE ? MINI_V : 1); ground = false;
      lastClick = t; clicks.push(t); i++;
      if (i === script.length) endT = t + 2;
    }
  }
  t += DT; x += SPEED[spd] * DT;
  if (!ground) { vy -= G * DT; y += vy * DT; if (y <= 0) { y = 0; vy = 0; ground = true; landT = t; } }
  trail.push({ x, y, size });
}

// ---------- spikes: every column the path clears with MARGIN to spare ----------
const spikes = [];
for (let sx = 15; sx < x - 60; sx += 30) {
  if (portals.some(p => Math.abs(p.x - sx) < 45)) continue;
  const hit = trail.some(p => Math.abs(p.x - sx) < p.size / 2 + 3 + MARGIN && p.y < 21 + MARGIN); // spike hitbox ±3 wide, top at 21
  if (!hit) spikes.push(sx);
}

// ---------- write level ----------
const r = n => Math.round(n * 10) / 10;
const objs = [
  ...spikes.map(sx => `1,8,2,${sx},3,15`),
  ...orbs.map(o => `1,36,2,${r(o.x)},3,${r(o.y)}`),
  ...portals.map(p => `1,${p.id},2,${r(p.x)},3,45`),
];
const header = `kA2,0,kA3,0,kA4,${SPEED_KA4[1]},kA6,0,kA7,0,kA8,0,kA13,0`;
const levelString = [header, ...objs].join(';') + ';';
const k4 = zlib.gzipSync(levelString).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const name = 'Cube Hard Demon';
const desc = Buffer.from('cube only. tight buffers, orb chains, 1x-4x.').toString('base64');
const gmd = `<?xml version="1.0"?><plist version="1.0" gjver="2.0"><dict><k>kCEK</k><i>4</i><k>k2</k><s>${name}</s><k>k3</k><s>${desc}</s><k>k4</k><s>${k4}</s><k>k13</k><t /><k>k21</k><i>2</i><k>k50</k><i>45</i></dict></plist>`;

const dir = __dirname;
fs.writeFileSync(path.join(dir, 'cube-hard-demon.gmd'), gmd);
fs.writeFileSync(path.join(dir, 'cube-hard-demon.json'),
  JSON.stringify({ notes: clicks.map(c => ({ t: Math.round(c * 1000), d: 35 })) }));
console.log(`${clicks.length} clicks, ${spikes.length} spikes, ${orbs.length} orbs, ${portals.length} portals, ${t.toFixed(1)}s, ${Math.round(x / 30)} blocks`);
