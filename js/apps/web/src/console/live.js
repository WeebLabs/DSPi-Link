/*
 * A DSPi behind a DSPi Link hub, as the console page sees it: a `state` to
 * read, `set` to change it, and events when something else changed it.
 *
 * `known` is the settings block the device holds as far as we know. A change
 * on the page only edits `state`; flush() encodes it, compares it with
 * `known` and sends the commands that make the device match, one at a time.
 * While a slider moves, whatever was overtaken is simply never sent.
 */

import { LinkStatus, decodeNotifyPacket, decodePlatform, decodeStatusFrame, commandAddress, isRetryableStatus, statusFrameLength } from "@dspi/link";
import { describeProblem } from "../problems.js";
import { PART_NO, decodeCaps, decodeDisplay, decodeMacro, decodeNoun, decodePage, decodePart, decodePins, decodeRemote, encodeDisplay, encodeMacroHead, encodePage, encodePart, encodeRemote, encodeStep, whyNot } from "./controls.js";
import { CATALOG, rec0 } from "./page.js";
import { FIELDS, WIRE_BYTES, WIRE_VERSION, copy, decode, encode, patch, payload, same, sideEffects, utf8 } from "./wire.js";

const ID = { platform: 0x0120, name: 0x0124, params: 0x0240, save: 0x0210, load: 0x0211, presetName: 0x0213, directory: 0x0215, saveState: 0x0221, sources: 0x0313, sourceName: 0x0312, levels: 0x0910 };
/* Control surfaces. */
const CS = { caps: 0x0a10, noun: 0x0a11, status: 0x0a12, name: 0x0a21, pins: 0x0a22, part: 0x0a23, learned: 0x0a31, learn: 0x0a32, unlearn: 0x0a33, remote: 0x0a34, macroHead: 0x0a51, macro: 0x0a53, macroStep: 0x0a54, fire: 0x0a58, trigger: 0x0a5a, auxOn: 0x0a60, auxLevel: 0x0a61, auxAll: 0x0a62, display: 0x0a70, page: 0x0a74 };
const PENDING = 0x16, SLOTS = 16, PAGES = 16, MACROS = 8;
const EVT = { presetLoaded: 0x04, sourceName: 0x0f, deviceName: 0x10, sources: 0x16, saveState: 0x18, learned: 0x0a, aux: 0x0c, pins: 0x11 };
const SOURCE_NAMES = ["USB", "S/PDIF", "I2S", "ADAT", "S/PDIF 2", "S/PDIF 3", "S/PDIF 4", "Bluetooth", "AirPlay", "VBAN"];
const PRESETS = 10, METER_SLOT = 0, METER_HZ = 15;
/* How long after our last command our own echoes are trusted to be the final word. */
const SETTLE_MS = 300, RETRY_MS = 12, MAX_TRIES = 40;
/* Runs a job for each item, a few at a time: the bridge takes four requests at once. */
async function each(items, job) {
  const left = [...items];
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (left.length) await job(left.shift());
  }));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (b) => new TextDecoder().decode(b.subarray(0, b.indexOf(0) < 0 ? b.length : b.indexOf(0)));

/** An error whose message is already a sentence for the screen. */
const say = (message) => Object.assign(new Error(message), { plain: true });

/** Why the device refused, in words. */
function refusal(status) {
  if (status === LinkStatus.DENIED) return "This browser may watch this DSPi but not change it.";
  if (status === LinkStatus.LOCKED) return "Another app is changing this DSPi. Try again in a moment.";
  if (status === LinkStatus.TIMEOUT) return "The DSPi didn't answer in time.";
  return "The DSPi didn't accept that change, so it was put back.";
}

export class LiveDevice {
  live = true;
  state = null;
  dirty = false;
  load = [0, 0];

  /**
   * @param client A ready LinkClient.
   * @param device The DeviceInfo to control.
   * @param on `change(reset)` after a change from outside, `problem(text)` when something failed.
   */
  constructor(client, device, on) {
    this.client = client;
    this.handle = device.handle;
    this.device = device;
    this.on = on;
    this.known = null;
    this.echoes = [];
    this.recent = new Map();
    this.meters = null;
    this.gone = false;
    this.info = { link: `DSPi Link, ${client.hub?.hub.name ?? "hub"}`, audio: device.fw ?? "", serial: device.serial };
    this.stops = [
      client.on("poll", (f) => f.handle === this.handle && f.slot === METER_SLOT && this.onMeters(f.payload)),
      client.on("notify", (f) => f.handle === this.handle && this.onNotify(f)),
      client.on("resync", (f) => f.handle === this.handle && this.reload()),
    ];
  }

  /** Reads everything and starts the meters. Throws when the device cannot be shown. */
  async start() {
    if (this.device.protocol?.major !== 1) throw say("This DSPi's firmware is too old for this page. Update it over USB with DSPi Console.");
    const p = await this.read(ID.platform, 7);
    if (p) {
      const i = decodePlatform(p);
      this.info.audio = `DSPi ${i.fw}${i.fwBeta ? ` beta ${i.fwBeta}` : ""}`;
    }
    const block = await this.readBlock();
    if (!block) throw say("The DSPi didn't send its settings. Check the wiring and try again.");
    if (block[0] !== WIRE_VERSION || block.length !== WIRE_BYTES || block[1] !== 1) throw say(`This page was made for DSPi 1.1.7 beta 4 on an RP2350. This device's settings are in another format (${block[0]}), so nothing was changed.`);
    this.known = block;
    this.state = { v: 5, name: this.device.name, presets: Array(PRESETS).fill(null), preset: 0, cs: [], macros: [], ir: [], pages: [], disp: null, sources: [] };
    this.take(block);
    await this.readLists();
    const { bRequest, wIndex } = commandAddress(ID.levels);
    try {
      await this.client.subscribePolls(this.handle, [{ slot: METER_SLOT, req: bRequest, val: 0, idx: wIndex, len: statusFrameLength(16), hz: METER_HZ }]);
    } catch (e) {
      this.on.problem(`The meters are unavailable. ${describeProblem(e, "hub")}`);
    }
  }

  dispose() {
    this.gone = true;
    clearTimeout(this.settle);
    for (const stop of this.stops) stop();
    if (this.client.state === "ready") this.client.unsubscribePolls(this.handle, [METER_SLOT]).catch(() => {});
  }

  /* ---------- Reading ---------- */
  async read(id, length, address = 0) {
    for (let n = 0; n < 5; n++) {
      const r = await this.client.get(this.handle, id, length, address);
      if (r.status === LinkStatus.OK) return r.payload;
      if (!isRetryableStatus(r.status)) return null;
      await wait(RETRY_MS * 4);
    }
    return null;
  }
  readBlock() {
    return this.read(ID.params, WIRE_BYTES);
  }
  async readLists() {
    const dir = await this.read(ID.directory, 5);
    if (dir) {
      const taken = dir[0] | (dir[1] << 8), list = [];
      for (let i = 0; i < PRESETS; i++) {
        const n = (taken >> i) & 1 ? await this.read(ID.presetName, 32, i) : null;
        list.push((taken >> i) & 1 ? { name: (n && text(n)) || `Preset ${i + 1}` } : null);
      }
      this.state.presets = list;
      this.state.preset = dir[4];
    }
    const s = await this.read(ID.sources, 4);
    if (s) {
      const can = s[2] | (s[3] << 8), list = [];
      for (let i = 0; i < SOURCE_NAMES.length; i++) {
        if (!((can >> i) & 1) && i !== this.state.source) continue;
        const n = await this.read(ID.sourceName, 32, i);
        list.push([i, (n && text(n)) || SOURCE_NAMES[i]]);
      }
      this.state.sources = list;
    }
    const f = await this.read(ID.saveState, 16);
    if (f) this.dirty = (f[0] & 1) !== 0;
  }

  /* Puts a block's settings into the state the page draws. */
  take(block) {
    Object.assign(this.state, decode(block));
  }

  /* Everything again, after a preset load or lost notifications. One at a time. */
  reload() {
    this.again = true;
    this.reloading ??= (async () => {
      try {
        while (this.again && !this.gone) {
          this.again = false;
          const block = await this.readBlock();
          if (this.gone) return;
          if (block?.length !== WIRE_BYTES) continue;
          this.known = block;
          this.echoes = [];
          this.take(block);
          await this.readLists();
          if (!this.gone) this.on.change(true);
        }
      } catch (e) {
        if (!this.gone) this.on.problem(describeProblem(e, "DSPi"));
      } finally {
        this.reloading = null;
      }
    })();
    return this.reloading;
  }
  readListsSoon() {
    clearTimeout(this.lists);
    this.lists = setTimeout(async () => {
      if (this.gone) return;
      try {
        await this.readLists();
        if (!this.gone) this.on.change(false);
      } catch {
        // The connection went; the page is about to be replaced.
      }
    }, 60);
  }

  onMeters(bytes) {
    try {
      this.meters = decodeStatusFrame(bytes, 16);
      this.load = [this.meters.cpu0, this.meters.cpu1];
    } catch {
      // A frame cut short; the next one will do.
    }
  }
  /** Level in dBFS for each page channel, or null before the first frame. */
  levels() {
    const m = this.meters;
    return m && [0, 1, 8, 9, 10, 11, 12, 13, 14, 15].map((c) => (m.peaks[c] ? 20 * Math.log10(m.peaks[c] / 32767) : -90));
  }

  /* ---------- Changes from elsewhere ---------- */
  onNotify(frame) {
    if (!this.known) return;
    const p = decodeNotifyPacket(frame.packet);
    if (!p) return;
    if (p.kind === "bulk_invalidated") return void this.reload();
    if (p.kind === "param_changed") {
      // Our own commands come back too, late enough to undo a newer value
      // while a slider moves, so news about something we just set waits until
      // we have been quiet a moment. It matters even then: the device may have
      // rounded or limited the value. The frame's origin is only a hint (Link
      // spec 8.3), so what we sent decides, not who the hub thinks sent it.
      if (this.justSent(p.wireOffset, p.value.length)) {
        this.echoes.push([p.wireOffset, p.value]);
        this.settleSoon();
      } else if (this.apply([[p.wireOffset, p.value]])) this.on.change(false);
      return;
    }
    if (p.event === EVT.saveState && p.body.length >= 2) {
      const now = (p.body[0] & 1) !== 0;
      if (now !== this.dirty) {
        this.dirty = now;
        this.on.change(false);
      }
    } else if (p.event === EVT.learned) {
      this.heard?.(p.body);
    } else if (p.event === EVT.aux && p.body.length >= 4) {
      const c = this.state.cs.find((c) => c.slot === p.body[0]);
      if (c) {
        c.on = p.body[1] !== 0;
        c.lev = Math.round((p.body[2] | (p.body[3] << 8)) / 256);
        this.on.change(false);
      }
    } else if (p.event === EVT.pins) {
      // Someone moved a pin, perhaps on another screen. Our own edits read back by themselves.
      if (this.catalog && !this.editing) this.loadControls().then(() => this.on.change(false), () => {});
    } else if (p.event === EVT.deviceName || p.event === EVT.sourceName || p.event === EVT.sources || p.event === EVT.presetLoaded) {
      if (p.event === EVT.deviceName) this.read(ID.name, 32).then((n) => n && (this.state.name = text(n)), () => {});
      this.readListsSoon();
    }
  }

  /* Brings device news into `known` and the page, keeping edits not sent yet. */
  apply(news) {
    const mine = encode(this.state, this.known), next = this.known.slice();
    for (const [off, bytes] of news) patch(next, off, bytes);
    if (next.every((x, i) => x === this.known[i])) return false;
    const merged = next.slice();
    for (const f of FIELDS) if (!same(f, mine, this.known)) copy(f, mine, merged);
    this.known = next;
    const before = JSON.stringify(decode(mine));
    this.take(merged);
    return JSON.stringify(decode(merged)) !== before;
  }
  justSent(off, length) {
    const now = Date.now();
    for (const [f, at] of this.recent) {
      if (now - at > 2 * SETTLE_MS) this.recent.delete(f);
      else if (off < f.off + f.len && f.off < off + length) return true;
    }
    return false;
  }
  settleSoon() {
    clearTimeout(this.settle);
    this.settle = setTimeout(() => {
      if (this.gone) return;
      if (this.sending) return this.settleSoon();
      const news = this.echoes;
      this.echoes = [];
      if (this.apply(news)) this.on.change(false);
    }, SETTLE_MS);
  }

  /* ---------- Changes from the page ---------- */
  set(path, value) {
    const k = path.split(".");
    let o = this.state;
    while (k.length > 1) o = o[k.shift()];
    o[k[0]] = value;
    if (path === "name") this.rename(value);
    else this.flush();
  }

  flush() {
    // After this task, so a change to both channels of a pair is one pass.
    this.sending ??= Promise.resolve().then(() => this.send()).finally(() => {
      this.sending = null;
      if (this.echoes.length) this.settleSoon();
    });
  }
  async send() {
    let from = 0, tries = 0;
    for (;;) {
      if (this.gone || this.client.state !== "ready") return;
      const target = encode(this.state, this.known);
      // On from the last one, so a slider in motion cannot starve the rest.
      let n = FIELDS.findIndex((f, i) => i >= from && !same(f, target, this.known));
      if (n < 0) {
        if (!from) return;
        from = 0;
        continue;
      }
      const f = FIELDS[n];
      this.recent.set(f, Date.now());
      let status;
      try {
        status = (await this.client.set(this.handle, f.id, payload(f, target), f.addr)).status;
      } catch (e) {
        if (!this.gone) this.on.problem(describeProblem(e, "DSPi"));
        return;
      }
      if (this.gone) return;
      if (status === LinkStatus.OK) {
        copy(f, target, this.known);
        sideEffects(f, target, this.known);
        this.recent.set(f, Date.now());
        from = n + 1;
        tries = 0;
      } else if (isRetryableStatus(status) && tries++ < MAX_TRIES) {
        await wait(RETRY_MS);
      } else {
        // Put this one back and go on with the others.
        const now = encode(this.state, this.known);
        copy(f, this.known, now);
        this.take(now);
        this.on.problem(refusal(status));
        this.on.change(false);
        from = n + 1;
        tries = 0;
      }
    }
  }
  /** Waits until every change has reached the device. */
  async sent() {
    while (this.sending) await this.sending;
  }

  async rename(name) {
    await this.act(ID.name, 0, utf8(name, 31));
  }
  async act(id, address, bytes) {
    let r;
    for (let n = 0; n < MAX_TRIES; n++) {
      r = await this.client.set(this.handle, id, bytes, address);
      if (!isRetryableStatus(r.status)) break;
      await wait(RETRY_MS * 4);
    }
    if (r.status !== LinkStatus.OK) throw say(refusal(r.status));
  }

  async presetSave(slot, name) {
    await this.sent();
    await this.act(ID.save, slot);
    if (name && name !== this.state.presets[slot]?.name) await this.act(ID.presetName, slot, utf8(name, 31));
    this.readListsSoon();
  }
  async presetName(slot, name) {
    await this.act(ID.presetName, slot, utf8(name, 31));
    this.readListsSoon();
  }
  /** Loads a slot. The device then says its settings changed, which reads them again. */
  async presetLoad(slot) {
    await this.sent();
    await this.act(ID.load, slot);
  }

  /* ---------- Control surfaces ---------- */
  /** Reads every control, macro, remote button and display page. The first time also what the device can do. */
  async loadControls() {
    if (!this.catalog) {
      const b = await this.read(CS.caps, 51);
      if (!b) throw say("This DSPi's firmware has no control surfaces.");
      const caps = decodeCaps(b), catalog = new Map();
      await each(CATALOG.filter((n) => n < caps.nouns), async (n) => {
        const d = await this.read(CS.noun, 12, n);
        if (d) catalog.set(n, decodeNoun(d));
      });
      this.caps = caps;
      this.catalog = catalog;
    }
    const s = this.state, cat = this.catalog, slots = Array.from({ length: SLOTS }, (_, i) => i), cs = [], macros = [], ir = [], pages = [];
    await each(slots, async (i) => {
      const b = await this.read(CS.part, 24, i), c = b && decodePart(b, i, cat, rec0);
      if (!c) return;
      const n = await this.read(CS.name, 32, i);
      c.name = n ? text(n) : "";
      cs[i] = c;
    });
    await each(slots.slice(0, MACROS), async (i) => {
      const b = await this.read(CS.macro, 132, i), t = b?.[32] ? await this.read(CS.trigger, 54, i) : null;
      macros[i] = b ? decodeMacro(b, i, cat, rec0) : { name: "", steps: [] };
      macros[i].auto = !!t && (t[0] & 1) !== 0;
    });
    const has = (t) => cs.some((c) => c?.t === t);
    if (has("ir")) await each(slots, async (i) => {
      const b = await this.read(CS.remote, 16, i), c = b && decodeRemote(b, i, cat, rec0);
      if (c) ir[i] = c;
    });
    let disp = null;
    if (has("disp")) {
      const b = await this.read(CS.display, 12);
      disp = b && decodeDisplay(b);
      await each(slots.slice(0, PAGES), async (i) => {
        const b = await this.read(CS.page, 24, i), g = b && decodePage(b);
        if (g) pages[i] = { ...g, at: i };
      });
    }
    if (has("aux") || has("dim")) {
      const b = await this.read(CS.auxAll, 48);
      for (const c of cs) if (b && c && /^(aux|dim)$/.test(c.t)) Object.assign(c, { on: b[c.slot] !== 0, lev: b[17 + 2 * c.slot] });
    }
    const st = await this.read(CS.status, 41);
    for (const c of cs) if (c && st) c.fault = (st[4] | (st[5] << 8)) >> c.slot & 1 ? "" : st[6 + c.slot] ? whyNot(st[6 + c.slot]) : "";
    if (disp) disp.home = Math.max(0, pages.filter(Boolean).findIndex((g) => g.at === disp.home));
    Object.assign(s, { cs: cs.filter(Boolean), macros, ir: ir.filter(Boolean), pages: pages.filter(Boolean), disp });
    const open = slots.find((i) => !cs[i]);
    this.freePins = open === undefined ? [] : (await this.pinsFor(open, ["btn"])).btn.free;
  }
  /** The pins DSPi offers each kind of part in a slot. */
  async pinsFor(slot, kinds) {
    const out = {};
    await each(kinds, async (k) => {
      const b = await this.read(CS.pins, 80, (PART_NO[k] << 8) | slot);
      out[k] = b ? decodePins(b) : { free: [], clock: [], shared: [] };
    });
    return out;
  }
  /* One change at a time: DSPi keeps a single result for all of them. */
  edit(steps) {
    const run = async () => {
      this.editing = true;
      try {
        for (const [id, addr, bytes, tag] of steps) await this.editOne(id, addr, bytes, tag);
      } finally {
        try {
          await this.loadControls();
        } finally {
          this.editing = false;
        }
      }
    };
    const p = (this.edits ?? Promise.resolve()).then(run);
    this.edits = p.catch(() => {});
    return p;
  }
  /* Sends one record and waits for DSPi's verdict, which comes after the reply. */
  async editOne(id, addr, bytes, tag) {
    await this.act(id, addr, bytes);
    for (let n = 0; n < 60; n++) {
      const st = await this.read(CS.status, 41);
      if (st && st[0] !== PENDING) {
        if (st[1] === tag && st[0]) throw say(whyNot(st[0]));
        return;
      }
      await wait(RETRY_MS * 2);
    }
    throw say("The DSPi didn't confirm the change in time.");
  }
  saveControl(c) {
    return this.edit([[CS.part, c.slot, encodePart(c, this.catalog), c.slot], [CS.name, c.slot, utf8(c.name || "\0", 31), c.slot]]);
  }
  /** Removes controls, and first the remote buttons and macro steps that need them. */
  removeControls(slots, remotes, macros) {
    return this.edit([
      ...remotes.map((i) => [CS.remote, i, new Uint8Array(16), 0x80 | i]),
      ...macros.flatMap(([i, m]) => this.macroSteps(i, m)),
      ...slots.flatMap((i) => [[CS.part, i, new Uint8Array(24), i], [CS.name, i, new Uint8Array(1), i]]),
    ]);
  }
  /* The steps first and the name and count last, so a macro started meanwhile is never half written. */
  macroSteps(i, m) {
    return [...m.steps.map((t, k) => [CS.macroStep, (k << 8) | i, encodeStep(t, this.catalog), 0x60 | i]), [CS.macroHead, i, encodeMacroHead(m), 0x60 | i]];
  }
  saveMacro(i, m) {
    return this.edit(this.macroSteps(i, m));
  }
  saveRemote(c) {
    return this.edit([[CS.remote, c.slot, encodeRemote(c, this.catalog), 0x80 | c.slot]]);
  }
  removeRemote(slot) {
    return this.removeControls([], [slot], []);
  }
  /** What the display shows: its pages in order, and how it moves through them. */
  saveDisplay(pages, disp) {
    const old = new Map(this.state.pages.map((g) => [g.at, encodePage(g).join()])), steps = [];
    for (let i = 0; i < PAGES; i++) {
      const b = pages[i] ? encodePage(pages[i]) : new Uint8Array(24);
      if (b.join() !== (old.get(i) ?? new Uint8Array(24).join())) steps.push([CS.page, i, b, 0x50 | i]);
    }
    const cfg = encodeDisplay(disp);
    if (cfg.join() !== this.state.disp.raw.join()) steps.push([CS.display, 0, cfg, 0x50]);
    return this.edit(steps);
  }
  async runMacro(i) {
    await this.act(CS.fire, i, new Uint8Array(0));
  }
  async setAux(c, on) {
    await this.act(CS.auxOn, c.slot, Uint8Array.of(on ? 1 : 0));
    c.on = on;
  }
  async setAuxLevel(c, percent) {
    await this.act(CS.auxLevel, c.slot, Uint8Array.of(0, percent));
    c.lev = percent;
  }
  /** Waits for a press on a remote: {proto, code}, or null when none came or it was called off. */
  async learn(stop) {
    await this.act(CS.learn, 0, new Uint8Array(0));
    let result;
    this.heard = (b) => {
      result = b;
    };
    try {
      for (let n = 0; n < 46 && !result; n++) {
        await wait(250);
        if (stop.aborted) {
          await this.act(CS.unlearn, 0, new Uint8Array(0));
          return null;
        }
        // Asked for as well, in case notifications are off.
        if (n % 4 === 3 && !result) {
          const b = await this.read(CS.learned, 8);
          if (b && b[0] > 1) result = b;
        }
      }
    } finally {
      this.heard = null;
    }
    return result?.[0] === 2 ? { proto: result[1], code: new DataView(result.buffer, result.byteOffset).getUint32(4, true) } : null;
  }

  /* ---------- Undo ---------- */
  /** The settings as they stand on the page. */
  mark() {
    return encode(this.state, this.known);
  }
  unchanged(mark) {
    const now = this.mark();
    return FIELDS.every((f) => same(f, mark, now));
  }
  /** Takes back what one step changed, and nothing anyone else changed since. */
  restore(before, after) {
    const now = this.mark();
    for (const f of FIELDS) if (!same(f, before, after)) copy(f, before, now);
    this.take(now);
    this.flush();
  }
  /** Settings from a backup. Presets, controls and names of inputs are not part of it. */
  replace(o) {
    const { s, lim } = JSON.parse(JSON.stringify(o));
    Object.assign(this.state, { s, lim });
    this.flush();
  }
}
