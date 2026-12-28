/*
 * Control surfaces as the page shows them, and as DSPi stores them: wired parts
 * (24 bytes each), macro steps (12), remote buttons (16) and display pages (24).
 * Layouts are in DSPi's Documentation/commands.md, section 15.
 *
 * Each decoded record keeps its bytes in `raw`, as a plain array so that it survives JSON. Encoding starts from them, so
 * settings this page doesn't show (delays, an I2C address, a band number) survive
 * an edit. A record that names something the page can't show is marked `odd`.
 */

/** The page's name for each DSPi part type. */
export const PART_NO = { btn: 1, sw: 2, pot: 3, enc: 4, led: 5, pwm: 6, ir: 7, disp: 8, aux: 9, dim: 10 };
const PART_OF = Object.fromEntries(Object.entries(PART_NO).map(([k, v]) => [v, k]));
export const ACT = { ADJ: 0, STEP: 1, INC: 2, DEC: 3, TOG: 4, SET: 5, FOL: 6, TRIG: 7, EQ: 8, MOM: 9, ABOVE: 10, LEVEL: 11 };
const F = { INV: 1, REV: 2, WRAP: 4, ACC: 8, REP: 0x10, ABS: 0x40, ALL: 0x80 };
const STEPS = [ACT.STEP, ACT.INC, ACT.DEC], LIT = [ACT.EQ, ACT.ABOVE];
/* What a macro step may do: set, switch, up, down and trigger. */
const STEP_ACTS = (1 << ACT.SET) | (1 << ACT.TOG) | (1 << ACT.INC) | (1 << ACT.DEC) | (1 << ACT.TRIG);
const NO_PIN = 0xff, MACRO = 52, PAGE_VALUE = 56, OUTS = 8;
export const UNITS = ["", "dB", "Hz", "", "%", "ms", "ms", "kbit/s"];
const WHOLE = new Set([0, 2, 6, 7]), OCTAVES = new Set([2, 3, 6]);

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const text = (b) => new TextDecoder().decode(b.subarray(0, b.indexOf(0) < 0 ? b.length : b.indexOf(0)));
const i16 = (x) => Math.max(-32768, Math.min(32767, Math.round(x)));
const q8 = (x) => i16(x * 256), un8 = (x) => +(x / 256).toFixed(2);
const toVal = (d, x) => (WHOLE.has(d.unit) ? i16(x) : q8(x));
const ofVal = (d, x) => (WHOLE.has(d.unit) ? x : un8(x));
const toStep = (d, x) => (WHOLE.has(d.unit) && !OCTAVES.has(d.unit) ? i16(x) : q8(x));
const ofStep = (d, x) => (WHOLE.has(d.unit) && !OCTAVES.has(d.unit) ? x : un8(x));

/** What DSPi's control surfaces can do: limits, and the actions of each part type. */
export function decodeCaps(b) {
  const n = b[2], v = view(b), acts = [];
  for (let i = 0; i < n; i++) acts.push(v.getUint16(4 + 4 * i, true));
  return { version: b[0], slots: b[1], nouns: b[3], acts, irs: b[4 + 4 * n], macros: b[5 + 4 * n], steps: b[6 + 4 * n] };
}
/** One setting's description: kind c, b, e or x (text), range, unit and targets. */
export function decodeNoun(b) {
  const v = view(b), d = { kind: "cbex"[b[0]], count: b[1], acts: v.getUint16(2, true), unit: b[8], target: b[9], targets: b[10], shows: (b[11] & 2) !== 0 };
  d.lo = ofVal(d, v.getInt16(4, true));
  d.hi = ofVal(d, v.getInt16(6, true));
  if (d.acts === 1 << ACT.TRIG) d.kind = "t";
  return d;
}
/** The actions a part (or a macro step) can use on a setting, leaving out pointless ones. */
export function actsFor(caps, desc, part, noun) {
  if (!desc || (part === "step" && (noun === MACRO || noun === PAGE_VALUE))) return [];
  const m = desc.acts & (part === "step" ? STEP_ACTS : caps.acts[PART_NO[part]] ?? 0);
  return Object.values(ACT).filter((a) => (m >> a) & 1 && !(a === ACT.EQ && desc.kind === "c") && !(a === ACT.MOM && desc.kind !== "b"));
}

/* The channels a mask may hold on this page: target kind 1 inputs, 2 outputs, 3 both. */
const SHOWN = { 1: 0x3, 2: (1 << OUTS) - 1, 3: 0xff03 };
/* Shared by all records: setting, action, flags, targets, value and step. */
function common(r, cat, noun, action, flags, targets, index, value, step) {
  const d = cat.get(noun);
  Object.assign(r, { n: noun, a: action, tg: 0, wrap: (flags & F.WRAP) !== 0, rep: (flags & F.REP) !== 0 });
  if (!d || index || d.target === 4 || (SHOWN[d.target] && (!targets || targets & ~SHOWN[d.target]))) {
    r.odd = true;
    return null;
  }
  r.tg = d.target === 5 ? Math.max(0, 31 - Math.clz32(targets)) : targets;
  r.val = ofVal(d, value);
  r.step = ofStep(d, step);
  return d;
}
const flagsOf = (r, d, old) => {
  const many = r.tg & (r.tg - 1) && d.target !== 5;
  return (d.kind === "e" && r.n !== PAGE_VALUE && STEPS.includes(r.a) && r.wrap ? F.WRAP : 0) | (many && r.a === ACT.ADJ ? old & F.ABS : 0) | (many && LIT.includes(r.a) ? old & F.ALL : 0);
};
const repeats = (r, d) => (r.rep && d.kind === "c" && (r.a === ACT.INC || r.a === ACT.DEC) && !r.ev ? F.REP : 0);
const mask = (r, d) => (d.target === 5 ? 1 << r.tg : d.target ? r.tg : 0);
const valueOf = (r, d) => ([ACT.SET, ACT.EQ, ACT.ABOVE, ACT.MOM].includes(r.a) ? toVal(d, r.val) : 0);
const stepOf = (r, d) => (STEPS.includes(r.a) && d.kind === "c" ? Math.max(0, toStep(d, r.step)) : 0);

/** A wired part from its slot, or null for an empty one. `blank` makes a page record. */
export function decodePart(b, slot, cat, blank) {
  const t = PART_OF[b[0]], v = view(b), fl = b[3];
  if (!b[0]) return null;
  const r = blank(t ?? "btn", { slot, raw: [...b], pins: [b[4], b[5]].filter((p) => p !== NO_PIN), inv: (fl & F.INV) !== 0, rev: (fl & F.REV) !== 0, acc: (fl & F.ACC) !== 0, ev: b[8] });
  if (!t) return { ...r, odd: true };
  if (t === "ir") return r;
  if (t === "disp") return { ...r, model: b[9] };
  if (t === "aux" || t === "dim") return { ...r, boot: b[11] & 2 ? 2 : b[11] & 1, blev: un8(v.getInt16(12, true)), max: b[10] || 100 };
  const d = common(r, cat, b[1], b[2], fl, v.getUint16(6, true), b[9], v.getInt16(12, true), v.getInt16(14, true));
  if (!d) return r;
  const lo = v.getInt16(16, true), hi = v.getInt16(18, true);
  r.lo = lo || hi ? ofVal(d, lo) : d.lo;
  r.hi = lo || hi ? ofVal(d, hi) : d.hi;
  r.max = b[10] || 100;
  return r;
}
export function encodePart(r, cat) {
  const type = PART_NO[r.t], was = r.raw?.length === 24 && r.raw[0] === type ? r.raw : null, b = new Uint8Array(24), v = view(b);
  b[0] = type;
  b[4] = r.pins[0];
  b[5] = r.pins[1] ?? NO_PIN;
  if (/^(btn|sw|led|pwm|aux|dim|ir)$/.test(r.t) && r.inv) b[3] |= F.INV;
  if (r.t === "ir") return b;
  if (r.t === "disp") {
    b[9] = r.model;
    if (was) b.set(was.slice(12, 14), 12); // Its I2C address
    return b;
  }
  const max = r.max >= 100 ? 0 : Math.max(1, Math.round(r.max));
  if (r.t === "aux" || r.t === "dim") {
    b[11] = (was ? was[11] & ~3 : 0) | [0, 1, 2][r.boot];
    if (r.t === "dim") {
      b[10] = max;
      v.setInt16(12, q8(r.blev), true);
    }
    if (was) b.set(was.slice(20, 24), 20);
    return b;
  }
  const d = cat.get(r.n);
  b[1] = r.n;
  b[2] = r.a;
  b[3] |= flagsOf(r, d, was ? was[3] : 0);
  if (/^(pot|enc)$/.test(r.t) && r.rev) b[3] |= F.REV;
  if (r.t === "enc" && r.acc) b[3] |= F.ACC;
  if (r.t === "btn") {
    b[3] |= repeats(r, d);
    b[8] = r.a === ACT.MOM ? 0 : r.ev;
  }
  v.setUint16(6, mask(r, d), true);
  if (r.t === "pwm") b[10] = max;
  v.setInt16(12, valueOf(r, d), true);
  v.setInt16(14, stepOf(r, d), true);
  if ((r.a === ACT.ADJ || r.a === ACT.LEVEL) && (r.lo !== d.lo || r.hi !== d.hi)) {
    v.setInt16(16, toVal(d, r.lo), true);
    v.setInt16(18, toVal(d, r.hi), true);
  }
  // On and off delays belong to a light that waits for a condition.
  if (was && /^(led|pwm)$/.test(r.t) && LIT.includes(r.a)) b.set(was.slice(20, 24), 20);
  return b;
}

export function decodeStep(b, cat, blank) {
  const v = view(b), r = blank("step", { raw: [...b], wait: v.getUint16(10, true) * 10 });
  common(r, cat, b[0], b[1], b[2], v.getUint16(4, true), b[3], v.getInt16(6, true), v.getInt16(8, true));
  return r;
}
export function encodeStep(r, cat) {
  if (r.odd) return Uint8Array.from(r.raw);
  const b = new Uint8Array(12), v = view(b), d = cat.get(r.n);
  b[0] = r.n;
  b[1] = r.a;
  b[2] = flagsOf(r, d, 0);
  v.setUint16(4, mask(r, d), true);
  v.setInt16(6, valueOf(r, d), true);
  v.setInt16(8, stepOf(r, d), true);
  v.setUint16(10, Math.min(65535, Math.round(r.wait / 10)), true);
  return b;
}
/** A macro from its 132 bytes: name, step count, then eight steps. */
export function decodeMacro(b, i, cat, blank) {
  const n = Math.min(b[32], 8), steps = [];
  for (let k = 0; k < n; k++) steps.push(decodeStep(b.slice(36 + 12 * k, 48 + 12 * k), cat, blank));
  return { name: text(b.subarray(0, 32)) || (n ? `Macro ${i + 1}` : ""), steps };
}
export function encodeMacroHead(m) {
  const b = new Uint8Array(36);
  b.set(new TextEncoder().encode(m.name).subarray(0, 31));
  b[32] = m.steps.length;
  return b;
}

export const IR_KINDS = ["", "NEC", "RC5", "RC6", "Code"];
export const irName = (proto, code) => `${IR_KINDS[proto] ?? "Code"} 0x${code.toString(16).toUpperCase().padStart(4, "0")}`;
/** A learned remote button, or null for an empty place. */
export function decodeRemote(b, sub, cat, blank) {
  if (!b[10]) return null;
  const v = view(b), code = v.getUint32(12, true), r = blank("btn", { slot: sub, raw: [...b], proto: b[10], code, name: irName(b[10], code) });
  common(r, cat, b[0], b[1], b[2], v.getUint16(4, true), b[3], v.getInt16(6, true), v.getInt16(8, true));
  return r;
}
export function encodeRemote(r, cat) {
  const b = new Uint8Array(16), v = view(b), d = cat.get(r.n);
  b[0] = r.n;
  b[1] = r.a;
  b[2] = flagsOf(r, d, 0) | repeats({ ...r, ev: 0 }, d);
  v.setUint16(4, mask(r, d), true);
  v.setInt16(6, valueOf(r, d), true);
  v.setInt16(8, stepOf(r, d), true);
  b[10] = r.proto;
  v.setUint32(12, r.code, true);
  return b;
}

/** A display page, or null for an empty one. */
export function decodePage(b) {
  return b[4] & 1 ? { n: b[0], label: text(b.subarray(5, 24)), raw: [...b] } : null;
}
export function encodePage(p) {
  if (p.raw) return Uint8Array.from(p.raw);
  const b = new Uint8Array(24);
  b[0] = p.n;
  b[4] = 1;
  return b;
}
export function decodeDisplay(b) {
  const v = view(b);
  return { mode: b[0], home: b[1], dwell: v.getUint16(2, true) / 10, bright: Math.round(b[6] / 2.55), raw: [...b] };
}
export function encodeDisplay(d) {
  const b = d.raw ? Uint8Array.from(d.raw) : new Uint8Array(12), v = view(b);
  b[0] = d.mode;
  b[1] = d.home;
  v.setUint16(2, Math.max(d.mode ? 10 : 0, Math.round(d.dwell * 10)), true);
  b[6] = Math.round(d.bright * 2.55);
  return b;
}

/** GPIO numbers a part may use: `free`, `clock` for a display's second pin, `shared` with other buttons. */
export function decodePins(b) {
  const v = view(b), set = (o) => {
    const l = [];
    for (let i = 0; i < 64; i++) if ((v.getUint32(o + (i >> 5) * 4, true) >>> (i & 31)) & 1) l.push(i);
    return l;
  };
  const both = (r) => (b[2] > 1 ? [...set(16 + 16 * r), ...set(48 + 16 * r)].sort((x, y) => x - y) : set(16 + 16 * r));
  return { free: both(0), clock: b[3] > 1 ? both(1) : [], shared: set(72) };
}

const WHY = {
  0x01: "That pin can't be used for this part.", 0x02: "That pin is already in use.", 0x13: "This part can't do that with this setting.",
  0x14: "A value is outside what DSPi allows.", 0x15: "A knob needs an analog pin.", 0x17: "That channel or output isn't available for this setting.",
  0x18: "That kind of press doesn't work with this action.", 0x19: "That pin shares its dimmer with another output. Try a different pin.",
  0x1a: "Another control already uses this kind of press on that pin.", 0x1d: "There is already an infrared receiver.", 0x1e: "Add an infrared receiver first.",
  0x21: "DSPi can't use one of the macro's steps.", 0x22: "There is already a display.", 0x23: "Those pins can't carry the display's I2C bus.",
  0x24: "Those pins' I2C bus is used by the control link.", 0x25: "DSPi can't show that on the display.", 0x26: "The output this controls no longer exists.",
  0x28: "Its automation's conditions aren't met right now.",
};
/** Why DSPi turned a control down, in words. */
export const whyNot = (code) => WHY[code] ?? `The DSPi didn't accept that (0x${code.toString(16)}).`;
