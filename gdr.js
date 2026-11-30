// GDR / GDR2 replay reader (https://github.com/maxnut/GDReplayFormat).
// Binary layout: "GDR" magic, then fields in order. Integers/bools are little-endian base-128 varints,
// float/double are big-endian raw bytes, strings are varint length + bytes. Inputs are delta-encoded frames.
// Also reads the older JSON variant (.gdr.json). Works in the browser and in Node (for the self-check).
function parseGDR(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] === 0x47 && b[1] === 0x44 && b[2] === 0x52) return parseGDRBinary(b);
  return parseGDRJson(JSON.parse(new TextDecoder().decode(b)));
}

function parseGDRBinary(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 3;
  const varint = () => { // up to 64-bit; Number is exact below 2^53, plenty for frame counts
    let v = 0, mul = 1;
    for (;;) {
      if (i >= b.length) throw new Error('GDR: unexpected end of file');
      const byte = b[i++];
      v += (byte & 0x7f) * mul; mul *= 128;
      if (!(byte & 0x80)) return v;
    }
  };
  const str = () => { const n = varint(); const s = new TextDecoder().decode(b.subarray(i, i + n)); i += n; return s; };
  const f32 = () => { const v = dv.getFloat32(i, false); i += 4; return v; };
  const f64 = () => { const v = dv.getFloat64(i, false); i += 8; return v; };

  const r = { version: varint() };
  const inputTag = str();
  r.author = str(); r.description = str();
  r.duration = f32(); r.gameVersion = varint();
  r.framerate = f64(); r.seed = varint(); r.coins = varint();
  r.ldm = !!varint(); r.platformer = !!varint();
  r.bot = { name: str(), version: varint() };
  r.level = { id: varint(), name: str() };
  const extLen = varint(); i += extLen; // replay extension: skipped (read the length first: varint() moves i)
  r.deaths = [];
  for (let n = varint(), p = 0; n--;) r.deaths.push(p += varint());
  const total = varint();
  let p1Left = varint(), p = 0;
  r.inputs = [];
  while (i < b.length) {
    const packed = varint();
    const delta = r.platformer ? Math.floor(packed / 8) : Math.floor(packed / 2);
    const input = {
      frame: p + delta,
      button: r.platformer ? (packed >> 1) & 3 : 1,
      player2: p1Left === 0,
      down: !!(packed & 1),
    };
    if (inputTag) { const n = varint(); i += n; } // per-input extension: skipped
    r.inputs.push(input);
    p = input.frame;
    if (p1Left > 0 && --p1Left === 0) p = 0; // player 2 inputs restart the delta chain
  }
  if (r.inputs.length !== total) throw new Error(`GDR: expected ${total} inputs, read ${r.inputs.length}`);
  r.inputs.sort((a, c) => a.frame - c.frame);
  return r;
}

// old JSON variant: { framerate, inputs: [{ frame, btn, "2p", down }] } (key names vary between bots)
function parseGDRJson(j) {
  if (!Array.isArray(j.inputs)) throw new Error('GDR JSON: no inputs array');
  return {
    framerate: j.framerate ?? j.fps ?? 240,
    level: j.level ?? {}, author: j.author ?? '', bot: j.bot ?? {},
    inputs: j.inputs.map(x => ({ frame: x.frame, button: x.btn ?? x.button ?? 1, player2: !!(x['2p'] ?? x.player2), down: !!x.down }))
      .sort((a, c) => a.frame - c.frame),
  };
}

// replay -> trainer notes ({ t, d } in ms from attempt start).
// Single-player: P1 and P2 jump streams drive the same icon (bots such as Mega Hack log most clicks as P2),
// so they are merged like one button: pressed while either is down.
function gdrToNotes(r) {
  const ms = f => f / r.framerate * 1000, notes = [], held = [false, false];
  let open = null;
  for (const x of r.inputs) {
    if (x.button !== 1) continue;
    const was = held[0] || held[1];
    held[+x.player2] = x.down;
    const now = held[0] || held[1];
    if (!was && now) open = x.frame;
    else if (was && !now) { notes.push({ t: ms(open), d: ms(x.frame - open) }); open = null; }
  }
  if (open != null) notes.push({ t: ms(open), d: 1000 / r.framerate }); // pressed at the very end, never released
  return notes;
}

// self-check: node gdr.js
if (typeof require !== 'undefined' && require.main === module) {
  const assert = require('assert');
  const w = []; const vi = n => { do { let b = n % 128; n = Math.floor(n / 128); w.push(n ? b | 128 : b); } while (n); };
  const s = t => { vi(t.length); w.push(...Buffer.from(t)); };
  const f = (bytes) => w.push(...bytes);
  w.push(71, 68, 82); vi(2); s(''); s('me'); s('');
  f([0, 0, 0, 0]); vi(22081);
  const fr = Buffer.alloc(8); fr.writeDoubleBE(240); f(fr);
  vi(0); vi(0); vi(0); vi(0); s('bot'); vi(1); vi(7); s('lvl'); vi(0); vi(0);
  // P1: down@10 up@14 ; P2: down@12 up@30 (overlaps P1) , down@50 up@53
  vi(6); vi(2);
  vi((10 << 1) | 1); vi(4 << 1);
  vi((12 << 1) | 1); vi(18 << 1); vi((20 << 1) | 1); vi(3 << 1);
  const r = parseGDR(new Uint8Array(w));
  assert.equal(r.framerate, 240); assert.equal(r.level.name, 'lvl'); assert.equal(r.inputs.length, 6);
  assert.deepEqual(r.inputs.map(x => [x.frame, x.player2, x.down]),
    [[10, false, true], [12, true, true], [14, false, false], [30, true, false], [50, true, true], [53, true, false]]);
  const n = gdrToNotes(r).map(x => [x.t * 240 / 1000, x.d * 240 / 1000].map(v => Math.round(v)));
  assert.deepEqual(n, [[10, 20], [50, 3]]); // overlapping P1/P2 presses merge into one hold
  console.log('gdr.js self-check ok');
}

if (typeof module !== 'undefined') module.exports = { parseGDR, gdrToNotes };
