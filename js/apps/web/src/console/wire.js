/*
 * The translator between the console page's settings and DSPi's own.
 *
 * DSPi describes its whole state as one block, WireBulkParams (firmware
 * bulk_params.h, wire version 42), and tells hosts about changes by offset
 * into it. This file holds the three things that follow from that:
 *
 *   FIELDS   every settable piece of the block, with the command that sets it
 *   decode   block -> page settings
 *   encode   page settings -> block, touching only what the page changed
 *
 * So a change is sent by encoding, comparing two blocks and sending the
 * commands of the pieces that differ. Nothing the page cannot show is ever
 * written. A new wire version needs every offset here checked again.
 */

export const WIRE_VERSION = 42;
export const WIRE_BYTES = 5692;

/** EQ bands per channel the firmware runs; the block has room for 12. */
export const BANDS = 10;
const INS = 8, OUTS = 8, XBANDS = 4, LINKS = 12;
const O = {
  bypass: 16, loud: 20, cross: 32, xpoint: 48, out: 560, delays: 656, preamp: 720, eq: 752,
  xover: 3824, names: 4336, lev: 4848, psy: 4868, sub: 4892, tube: 4928, spat: 4976, up: 5008,
  links: 5168, tone: 5456, input: 5520, master: 5524, vol: 5540, mute: 5544, lim: 5588,
};

/* Page band types in DSPi's numbering (config.h FilterType). 0 is an unused band. */
const TYPE_NO = { pk: 1, ls: 2, hs: 3, lp: 4, hp: 5, no: 6, ap: 7, ap1: 8, ls1: 9, hs1: 10, lt: 11, lp1: 12, hp1: 13 };
const TYPE_OF = Object.fromEntries(Object.entries(TYPE_NO).map(([k, v]) => [v, k]));
/* Crossover types run in low-pass, high-pass pairs from 32. */
const XO_LIST = [["lr", 2], ["lr", 4], ["lr", 6], ["lr", 8], ["bw", 1], ["bw", 2], ["bw", 3], ["bw", 4], ["bw", 5], ["bw", 6], ["bw", 7], ["bw", 8], ["be", 2], ["be", 4], ["be", 6], ["be", 8]];
const xoNo = (x, high) => 32 + 2 * XO_LIST.findIndex(([f, o]) => f === x.fam && o === x.ord) + (high ? 1 : 0);

/* ---------- Fields ---------- */
/* [command, address, offset, bytes, conversion]. The payload is the bytes as
   they stand in the block, except for commands that take every value as a
   float: 'f1' and 'f2' are such a u8 and u16, 'h' an i8 in half dB. */
export const FIELDS = [];
const add = (id, addr, off, len, conv = "") => FIELDS.push({ id, addr, off, len, conv });
const table = (base, rows) => rows.forEach(([id, at, len, conv]) => add(id, 0, base + at, len, conv));

// Quieting first, so nothing is loud for the moment between two commands.
add(0x0561, 0, O.mute, 1);
add(0x0310, 0, O.input, 1);
for (let i = 0; i < LINKS; i++) add(0x0e10, i, O.links + 24 * i, 24);
for (let k = 0; k < OUTS; k++) for (let b = 0; b < XBANDS; b++) add(0x0610, ((INS + k) << 8) | (20 + b), O.xover + 64 * k + 16 * b, 16);
for (let c = 0; c < INS + OUTS; c++) for (let b = 0; b < BANDS; b++) add(0x0610, (c << 8) | b, O.eq + 192 * c + 16 * b, 16);
add(0x0612, 0, O.bypass, 1);
for (let k = 0; k < OUTS; k++) {
  add(0x0713, k, O.lim + 12 * k + 1, 1, "f1");
  add(0x0711, k, O.lim + 12 * k + 4, 4);
  add(0x0712, k, O.lim + 12 * k + 8, 4);
  add(0x0710, k, O.lim + 12 * k, 1, "f1");
}
for (let i = 0; i < INS; i++) add(0x0540, i, O.preamp + 4 * i, 4);
for (let k = 0; k < OUTS; k++) {
  add(0x0523, k, O.out + 12 * k + 8, 4);
  add(0x0521, k, O.out + 12 * k + 4, 4);
}
for (let i = 0; i < INS; i++) for (let k = 0; k < OUTS; k++) add(0x0510, (i << 8) | k, O.xpoint + 64 * i + 8 * k, 8);
// In each effect the switch comes last, after the values it switches on. The
// tube type comes before its row, because setting a type rewrites the row.
table(O.loud, [[0x0734, 1, 1], [0x0733, 2, 2], [0x0731, 4, 4], [0x0732, 8, 4], [0x0730, 0, 1]]);
table(O.cross, [[0x0811, 1, 1], [0x0814, 2, 1], [0x0815, 3, 1], [0x0812, 4, 4], [0x0813, 8, 4], [0x0810, 0, 1]]);
table(O.lev, [[0x0722, 1, 1], [0x0724, 2, 1], [0x0721, 4, 4], [0x0723, 8, 4], [0x0725, 12, 4], [0x0726, 16, 2], [0x0720, 0, 1]]);
table(O.psy, [[0x0846, 2, 2], [0x0841, 4, 4], [0x0842, 8, 4], [0x0843, 12, 4], [0x0844, 16, 4], [0x0845, 20, 4], [0x0840, 0, 1]]);
table(O.sub, [[0x0825, 2, 2], [0x0821, 4, 4], [0x0822, 8, 4], [0x0824, 12, 4], [0x0823, 16, 4], [0x0827, 20, 4], [0x0828, 24, 4], [0x0829, 28, 4], [0x0826, 32, 1], [0x082a, 33, 1], [0x0820, 0, 1]]);
table(O.tube, [[0x0862, 1, 1, "f1"], [0x0868, 2, 1, "f1"], [0x0869, 3, 1, "f1"], [0x0861, 4, 2, "f2"], [0x0863, 8, 4], [0x0864, 12, 4], [0x0865, 16, 4], [0x0866, 20, 4], [0x0867, 24, 4], [0x086a, 28, 4], [0x086b, 32, 4], [0x086c, 36, 4], [0x086d, 40, 4], [0x0860, 0, 1, "f1"]]);
table(O.spat, [[0x08b2, 1, 1], [0x08b3, 2, 1], [0x08b4, 4, 4], [0x08b5, 8, 4], [0x08b6, 12, 4], [0x08b7, 16, 4], [0x08b8, 20, 4], [0x08b9, 24, 4], [0x08ba, 28, 4], [0x08b1, 0, 1]]);
table(O.up, [[0x0891, 1, 1, "f1"], [0x0892, 2, 1, "f1"], [0x089d, 3, 1, "h"], [0x0893, 4, 4], [0x0894, 8, 4], [0x0899, 28, 4]]);
for (let g = 0; g < 7; g++) add(0x0882, g, O.up + 52 + 4 * g, 4);
add(0x0890, 0, O.up, 1, "f1");
table(O.tone, [[0x0745, 1, 1], [0x0744, 2, 2], [0x0741, 4, 4], [0x0742, 8, 4], [0x0743, 12, 4], [0x0740, 0, 1]]);
for (let c = 0; c < INS + OUTS; c++) add(0x0531, c, O.names + 32 * c, 32);
// Letting sound through comes last.
for (let k = 0; k < OUTS; k++) {
  add(0x0520, k, O.out + 12 * k, 1);
  add(0x0522, k, O.out + 12 * k + 1, 1);
}
add(0x0550, 0, O.master, 4);
add(0x0560, 0, O.vol, 4);

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The bytes a field's command takes, from the block. */
export function payload(field, block) {
  const raw = block.slice(field.off, field.off + field.len);
  if (!field.conv) return raw;
  const v = field.conv === "f2" ? raw[0] | (raw[1] << 8) : field.conv === "h" ? ((raw[0] << 24) >> 24) / 2 : raw[0];
  const out = new Uint8Array(4);
  view(out).setFloat32(0, v, true);
  return out;
}

/** True when the field has the same bytes in both blocks. */
export function same(field, a, b) {
  for (let i = field.off; i < field.off + field.len; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Copies the field's bytes from one block to another. */
export function copy(field, from, to) {
  to.set(from.subarray(field.off, field.off + field.len), field.off);
}

/**
 * What a command changes besides its own field: choosing a tube also sets
 * that tube's four values, and sending them again would make it "custom".
 *
 * @param field The field just sent.
 * @param target The block it was sent from; the page put the tube's values there.
 * @param block The block to bring up to date.
 */
export function sideEffects(field, target, block) {
  if (field.id !== 0x0862 || target[field.off] === 0) return;
  for (const f of FIELDS) if (f.id >= 0x0864 && f.id <= 0x0867) copy(f, target, block);
}

/* ---------- Reading and writing values ---------- */
/* A float as a person would write it: -20.3, not -20.299999237. */
const tidy = (v) => +v.toPrecision(6);

function reader(b) {
  const v = view(b);
  return {
    u8: (o) => b[o],
    i8: (o) => v.getInt8(o),
    u16: (o) => v.getUint16(o, true),
    f: (o) => tidy(v.getFloat32(o, true)),
    str: (o, n) => {
      const s = b.subarray(o, o + n), end = s.indexOf(0);
      return new TextDecoder().decode(end < 0 ? s : s.subarray(0, end));
    },
  };
}

/** UTF-8 cut to `max` bytes without splitting a character. */
export function utf8(text, max) {
  let s = text, bytes = new TextEncoder().encode(s);
  while (bytes.length > max) {
    s = [...s].slice(0, -1).join("");
    bytes = new TextEncoder().encode(s);
  }
  return bytes;
}

/* Page channel i to the device's: the two main inputs, then the outputs. */
const devCh = (i) => (i < 2 ? i : INS + i - 2);

/* The page's effects as [page key, offset, kind]: f float, u u8, b switch,
   o output mask over pairs of a u16, p pair mask of a u8, h i8 half dB. */
const FXMAP = {
  tone: [O.tone, [["on", 0, "b"], ["m", 2, "o"], ["bass", 4, "f"], ["treble", 8, "f"], ["tilt", 12, "f"]]],
  loud: [O.loud, [["on", 0, "b"], ["treb", 1, "b"], ["m", 2, "o"], ["ref", 4, "f"], ["amt", 8, "f"]]],
  lev: [O.lev, [["on", 0, "b"], ["speed", 1, "u"], ["look", 2, "b"], ["amt", 4, "f"], ["max", 8, "f"], ["gate", 12, "f"]]],
  sub: [O.sub, [["on", 0, "b"], ["m", 2, "o"], ["low", 4, "f"], ["high", 8, "f"], ["boost", 12, "f"], ["top", 16, "f"], ["depth", 20, "f"], ["hold", 24, "f"], ["ceil", 28, "f"], ["sel", 32, "u"], ["link", 33, "b"]]],
  psy: [O.psy, [["on", 0, "b"], ["m", 2, "o"], ["cut", 4, "f"], ["harm", 8, "f"], ["drive", 12, "f"], ["char", 16, "f"], ["orig", 20, "f"]]],
  tube: [O.tube, [["on", 0, "b"], ["type", 1, "u"], ["rect", 2, "u"], ["xf", 3, "b"], ["m", 4, "o"], ["drive", 8, "f"], ["bias", 12, "f"], ["asym", 16, "f"], ["hard", 20, "f"], ["sag", 24, "f"], ["damp", 28, "f"], ["res", 32, "f"], ["mix", 36, "f"], ["trim", 40, "f"]]],
  cross: [O.cross, [["on", 0, "b"], ["pre", 1, "u"], ["itd", 2, "b"], ["m", 3, "p"], ["f", 4, "f"], ["feed", 8, "f"]]],
  spat: [O.spat, [["on", 0, "b"], ["mode", 1, "u"], ["m", 2, "p"], ["w", 4, "f"], ["bw", 8, "f"], ["shelf", 12, "f"], ["span", 16, "f"], ["att", 20, "f"], ["mid", 24, "f"], ["trim", 28, "f"]]],
  up: [O.up, [["on", 0, "b"], ["cm", 1, "u"], ["sm", 2, "u"], ["pres", 3, "h"], ["str", 4, "f"], ["cw", 8, "f"], ["sd", 28, "f"]]],
};
/* Generated channels the page routes: centre, left and right surround. */
const ROUTES = [["rc", 2], ["rl", 3], ["rr", 4]];

const LINK_EQ = 1, LINK_XOVER = 2, LINK_GAIN = 4, LINK_DELAY = 16, ALL_BANDS = 0x0fff;
const pairMask = (p) => (1 << devCh(2 * p)) | (1 << devCh(2 * p + 1));
const linkAt = (r, i) => ({ ch: r.u16(O.links + 24 * i), set: r.u8(O.links + 24 * i + 2), keep: r.u8(O.links + 24 * i + 3), bands: r.u16(O.links + 24 * i + 4) });

/* What the page calls a pair linked: one link shares the whole EQ, and the crossovers of outputs. */
function pairLink(r, p) {
  const m = pairMask(p), need = p ? LINK_EQ | LINK_XOVER : LINK_EQ;
  for (let i = 0; i < LINKS; i++) {
    const l = linkAt(r, i);
    if ((l.ch & m) === m && (l.set & need) === need && l.bands === ALL_BANDS) return l;
  }
  return null;
}

/* The kind of speaker, told from the output's name so it lives in the device. */
function roleOf(name, on) {
  if (/^sub/i.test(name)) return "Subwoofer";
  if (/^(woof|bass|low)/i.test(name)) return "Woofer";
  if (/^mid/i.test(name)) return "Midrange";
  if (/^(tweet|high)/i.test(name)) return "Tweeter";
  return on ? "Full range" : "Unused";
}

/* Which inputs an output plays. 'X' is a mix the page has no word for. */
function mixOf(r, k) {
  const on = [];
  for (let i = 0; i < INS; i++) if (r.u8(O.xpoint + 64 * i + 8 * k)) on.push({ i, inv: r.u8(O.xpoint + 64 * i + 8 * k + 1) !== 0, g: r.f(O.xpoint + 64 * i + 8 * k + 4) });
  const inv = on.length > 0 && on.every((x) => x.inv), key = on.map((x) => x.i).join();
  let src = "X";
  if (!on.length) src = "N";
  else if (inv || !on.some((x) => x.inv)) {
    if (key === "0") src = "L";
    else if (key === "1") src = "R";
    else if (key === "0,1" && on[0].g === on[1].g) src = "M";
  }
  return { src, inv, on };
}

function bandsOf(r, c) {
  const out = [];
  for (let b = 0; b < BANDS; b++) {
    const o = O.eq + 192 * c + 16 * b, t = TYPE_OF[r.u8(o)];
    if (t) out.push({ t, f: r.f(o + 4), g: r.f(o + 12), q: r.f(o + 8), on: r.u8(o + 1) !== 1, i: b, qp: tidy((r.u16(o + 2) || 362) / 512) });
  }
  return out;
}

/* The slot of an output's first high-pass or low-pass, or -1. Any further ones stay as they are. */
function xoSlot(r, k, high) {
  for (let b = 0; b < XBANDS; b++) {
    const o = O.xover + 64 * k + 16 * b, t = r.u8(o);
    if (t >= 32 && t < 64 && (t & 1) === (high ? 1 : 0) && r.u8(o + 1) !== 1) return b;
  }
  return -1;
}
function xoOf(r, k, high) {
  const b = xoSlot(r, k, high);
  if (b < 0) return { fam: "off", ord: 4, f: 2000 };
  const o = O.xover + 64 * k + 16 * b, [fam, ord] = XO_LIST[(r.u8(o) - 32) >> 1];
  return { fam, ord, f: r.f(o + 4) };
}

/**
 * The page's settings from a block.
 *
 * @param block WireBulkParams, wire version 42.
 * @returns {{vol:number,mute:boolean,ceil:number,source:number,s:object,lim:object[]}}
 */
export function decode(block) {
  const r = reader(block), c = [];
  for (let i = 0; i < 10; i++) {
    const d = devCh(i), k = i - 2, name = r.str(O.names + 32 * d, 32) || (k < 0 ? `Input ${"LR"[i]}` : `Output ${k + 1}`);
    if (k < 0) {
      c.push({ name, role: "Full range", src: "LR"[i], on: true, mute: false, inv: false, gain: r.f(O.preamp + 4 * d), delay: 0, bands: bandsOf(r, d), hp: { fam: "off", ord: 4, f: 2000 }, lp: { fam: "off", ord: 4, f: 2000 } });
      continue;
    }
    const o = O.out + 12 * k, mix = mixOf(r, k), on = r.u8(o) !== 0;
    c.push({ name, role: roleOf(name, on), src: mix.src, on, mute: r.u8(o + 1) !== 0, inv: mix.inv, gain: r.f(o + 4), delay: r.f(o + 8), bands: bandsOf(r, d), hp: xoOf(r, k, true), lp: xoOf(r, k, false) });
  }
  const fx = {};
  for (const [name, [base, rows]] of Object.entries(FXMAP)) {
    fx[name] = {};
    for (const [key, at, kind] of rows) {
      const o = base + at;
      fx[name][key] = kind === "f" ? r.f(o) : kind === "b" ? r.u8(o) !== 0 : kind === "h" ? r.i8(o) / 2 : kind === "u" ? r.u8(o)
        : [0, 1, 2, 3].map((p) => (kind === "p" ? (r.u8(o) >> p) & 1 : (r.u16(o) >> (2 * p)) & 3) !== 0);
    }
  }
  for (const [key, g] of ROUTES) fx.up[key] = 32 - Math.clz32(lowBit(r.u16(O.up + 52 + 4 * g) & 0xff));
  const links = [0, 1, 2, 3, 4].map((p) => pairLink(r, p));
  return {
    vol: r.f(O.vol), mute: r.u8(O.mute) !== 0, ceil: r.f(O.master), source: r.u8(O.input),
    s: { eq: r.u8(O.bypass) === 0, link: links.map((l) => !!l), keep: links.map((l) => (l ? (l.set & l.keep & LINK_GAIN ? 1 : 0) | (l.set & l.keep & LINK_DELAY ? 2 : 0) : 0)), c, fx },
    lim: [0, 1, 2, 3].map((p) => ({ on: r.u8(O.lim + 24 * p) !== 0, thr: r.f(O.lim + 24 * p + 4), rel: r.f(O.lim + 24 * p + 8) })),
  };
}
const lowBit = (v) => v & -v;

/**
 * Writes the page's settings into a copy of a block. Only what differs from
 * the block's own settings is touched, so encode(decode(b), b) is b.
 *
 * @param s Settings shaped as decode() returns them.
 * @param base The block to start from.
 * @returns A new block.
 */
export function encode(s, base) {
  const b = base.slice(), v = view(b), r = reader(b), was = decode(base);
  const f = (o, x) => v.setFloat32(o, x, true), u16 = (o, x) => v.setUint16(o, x, true);
  const diff = (a, z) => JSON.stringify(a) !== JSON.stringify(z);

  if (s.vol !== was.vol) f(O.vol, s.vol);
  if (s.mute !== was.mute) b[O.mute] = s.mute ? 1 : 0;
  if (s.ceil !== was.ceil) f(O.master, s.ceil);
  if (s.source !== was.source) b[O.input] = s.source;
  if (s.s.eq !== was.s.eq) b[O.bypass] = s.s.eq ? 0 : 1;

  s.s.link.forEach((on, p) => {
    if (on !== was.s.link[p]) setLink(p, on);
  });
  function setLink(p, on) {
    const m = pairMask(p);
    let free = -1;
    for (let i = 0; i < LINKS; i++) {
      const o = O.links + 24 * i, ch = r.u16(o);
      if (ch & m) {
        const left = ch & ~m;
        if (left & (left - 1)) u16(o, left); // still two channels or more
        else b.fill(0, o, o + 24);
      }
      if (free < 0 && r.u16(o) === 0) free = i;
    }
    if (!on || free < 0) return;
    const o = O.links + 24 * free;
    b.fill(0, o, o + 24);
    u16(o, m);
    b[o + 2] = p ? 0x1f : 0x05;
    u16(o + 4, ALL_BANDS);
  }

  s.s.c.forEach((c, i) => {
    const d = devCh(i), k = i - 2, w = was.s.c[i];
    if (c.name !== w.name) {
      b.fill(0, O.names + 32 * d, O.names + 32 * d + 32);
      b.set(utf8(c.name, 31), O.names + 32 * d);
    }
    if (diff(c.bands, w.bands)) setBands(c.bands, d, w.bands);
    if (k < 0) {
      if (c.gain !== w.gain) f(O.preamp + 4 * d, c.gain);
      return;
    }
    const o = O.out + 12 * k;
    if (c.on !== w.on) b[o] = c.on ? 1 : 0;
    if (c.mute !== w.mute) b[o + 1] = c.mute ? 1 : 0;
    if (c.gain !== w.gain) f(o + 4, c.gain);
    if (c.delay !== w.delay) {
      f(o + 8, c.delay);
      f(O.delays + 4 * d, c.delay);
    }
    if (diff(c.hp, w.hp)) setXo(k, true, c.hp);
    if (diff(c.lp, w.lp)) setXo(k, false, c.lp);
    if (c.src !== w.src || c.inv !== w.inv) setMix(k, c);
  });

  // Linked channels hold the same bands in the same places, or a later change
  // to one would land beside the other's instead of on it.
  s.s.link.forEach((on, p) => {
    if (!on) return;
    const parts = [[O.eq + 192 * devCh(2 * p), 192]];
    if (p) parts.push([O.xover + 128 * (p - 1), 64]);
    for (const [at, n] of parts) {
      if (was.s.link[p] && !changed(at, 2 * n)) continue;
      b.copyWithin(at + n, at, at + n);
    }
  });
  function changed(at, n) {
    for (let i = at; i < at + n; i++) if (b[i] !== base[i]) return true;
    return false;
  }

  function setBands(bands, d, before) {
    const used = new Set(bands.map((x) => x.i)), at = (n) => O.eq + 192 * d + 16 * n;
    for (const x of before) if (!used.has(x.i)) flat(at(x.i));
    for (const x of bands) {
      if (!diff(x, before.find((y) => y.i === x.i))) continue;
      const o = at(x.i);
      b[o] = TYPE_NO[x.t];
      b[o + 1] = x.on ? 0 : 1;
      u16(o + 2, x.t === "lt" ? Math.round((x.qp ?? 0.707) * 512) : 0);
      f(o + 4, x.f);
      f(o + 8, x.q);
      f(o + 12, x.g);
    }
  }
  function flat(o) {
    b.fill(0, o, o + 16);
    f(o + 4, 1000);
    f(o + 8, 0.707);
  }
  function setXo(k, high, x) {
    const at = (n) => O.xover + 64 * k + 16 * n;
    let n = xoSlot(r, k, high);
    if (x.fam === "off") {
      if (n >= 0) flat(at(n));
      return;
    }
    if (n < 0) n = [0, 1, 2, 3].find((j) => b[at(j)] === 0) ?? [0, 1, 2, 3].find((j) => b[at(j) + 1] === 1) ?? 0;
    flat(at(n));
    b[at(n)] = xoNo(x, high);
    f(at(n) + 4, x.f);
  }
  function setMix(k, c) {
    const at = (i) => O.xpoint + 64 * i + 8 * k;
    if (c.src !== mixOf(r, k).src && c.src !== "X") {
      const want = { L: [0], R: [1], M: [0, 1], N: [] }[c.src];
      for (let i = 0; i < INS; i++) {
        const on = want.includes(i);
        if (on) f(at(i) + 4, c.src === "M" ? -6 : 0); // two like signals add up to 6 dB more
        b[at(i)] = on ? 1 : 0;
      }
    }
    for (let i = 0; i < INS; i++) if (b[at(i)]) b[at(i) + 1] = c.inv ? 1 : 0;
  }

  for (const [name, [at, rows]] of Object.entries(FXMAP)) {
    const e = s.s.fx[name], w = was.s.fx[name];
    for (const [key, off, kind] of rows) {
      if (!diff(e[key], w[key])) continue;
      const o = at + off, x = e[key];
      if (kind === "f") f(o, x);
      else if (kind === "b") b[o] = x ? 1 : 0;
      else if (kind === "u") b[o] = x;
      else if (kind === "h") v.setInt8(o, Math.round(x * 2));
      else x.forEach((on, p) => {
        if (on === w[key][p]) return;
        const bits = kind === "p" ? 1 << p : 3 << (2 * p), old = kind === "p" ? b[o] : r.u16(o), now = on ? old | bits : old & ~bits;
        if (kind === "p") b[o] = now;
        else u16(o, now);
      });
    }
  }
  for (const [key, g] of ROUTES) if (s.s.fx.up[key] !== was.s.fx.up[key]) u16(O.up + 52 + 4 * g, s.s.fx.up[key] ? 1 << (s.s.fx.up[key] - 1) : 0);

  s.lim.forEach((l, p) => {
    const w = was.lim[p];
    for (const k of [2 * p, 2 * p + 1]) {
      const o = O.lim + 12 * k;
      if (l.on !== w.on) b[o] = l.on ? 1 : 0;
      if (l.thr !== w.thr) f(o + 4, l.thr);
      if (l.rel !== w.rel) f(o + 8, l.rel);
    }
  });
  return b;
}

/**
 * Puts a PARAM_CHANGED notification's bytes into a block. The block holds an
 * output's delay twice, and the device may name either place.
 */
export function patch(block, off, bytes) {
  if (off + bytes.length > block.length) return;
  block.set(bytes, off);
  for (let k = 0; k < OUTS; k++) {
    const a = O.out + 12 * k + 8, z = O.delays + 4 * (INS + k);
    if (off <= a && a + 4 <= off + bytes.length) block.copyWithin(z, a, a + 4);
    else if (off <= z && z + 4 <= off + bytes.length) block.copyWithin(a, z, z + 4);
  }
}
