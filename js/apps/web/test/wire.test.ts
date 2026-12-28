/*
 * The console's translator against a settings block captured from a board.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIELDS, WIRE_BYTES, copy, decode, encode, patch, payload, same, sideEffects } from "../src/console/wire.js";

const root = new URL("../../../../", import.meta.url);
const block = new Uint8Array(readFileSync(new URL("fixtures/device/bulk_v42.bin", root)));
const policy = JSON.parse(readFileSync(new URL("policy/commands.json", root), "utf8"));
const changed = (a: Uint8Array, b: Uint8Array) => FIELDS.filter((f) => !same(f, a, b));

describe("wire", () => {
  it("reads the captured defaults", () => {
    const s = decode(block);
    expect(block.length).toBe(WIRE_BYTES);
    expect([s.vol, s.mute, s.ceil, s.source, s.s.eq]).toEqual([0, false, -20, 0, true]);
    expect(s.s.c.slice(2, 4).map((c) => [c.name, c.mix.map((m) => m.on), c.on])).toEqual([["SPDIF 1 L", [true, false], true], ["SPDIF 1 R", [false, true], true]]);
    expect(s.s.link).toEqual([true, false, false, false, false]);
    expect(s.s.fx.tube).toMatchObject({ on: false, type: 1, drive: -12, mix: 100 });
  });

  it("changes nothing the page did not change", () => {
    expect(encode(decode(block), block)).toEqual(block);
  });

  it("names only commands the firmware has, for bytes that do not overlap", () => {
    const sets = new Set(policy.commands.filter((c: { classes: { set?: string } }) => c.classes.set).map((c: { id: number }) => c.id));
    expect(FIELDS.filter((f) => !sets.has(f.id))).toEqual([]);
    const seen = new Uint8Array(WIRE_BYTES);
    for (const f of FIELDS) for (let i = f.off; i < f.off + f.len; i++) expect(seen[i]++).toBe(0);
  });

  it("turns one edit into one command", () => {
    const s = decode(block);
    s.vol = -23.5;
    const next = encode(s, block), fields = changed(block, next);
    expect(fields.map((f) => [f.id, f.addr])).toEqual([[0x0560, 0]]);
    expect(new DataView(payload(fields[0], next).buffer).getFloat32(0, true)).toBe(-23.5);
  });

  it("keeps a crossover pair in the same places when outputs are linked", () => {
    const s = decode(block);
    const lr = (high: boolean, f: number) => ({ fam: "lr", ord: 4, high, f, on: true });
    s.s.c[2].xo[1] = lr(true, 80);
    s.s.c[2].xo[2] = lr(false, 2200);
    s.s.c[3].xo[0] = lr(false, 2200);
    const base = encode(s, block), t = decode(base);
    t.s.link[1] = true;
    const next = encode(t, base);
    expect(next.slice(3824, 3888)).toEqual(next.slice(3888, 3952));
    expect(decode(next).s.link[1]).toBe(true);
  });

  it("does not send a tube's own values after choosing it", () => {
    const s = decode(block);
    Object.assign(s.s.fx.tube, { type: 5, bias: 5, asym: 5, hard: 20, sag: 8 });
    const next = encode(s, block), known = block.slice(), [first] = changed(block, next);
    expect(first.id).toBe(0x0862);
    copy(first, next, known);
    sideEffects(first, next, known);
    expect(changed(known, next)).toEqual([]);
  });

  it("follows an output delay reported at either of its two places", () => {
    const b = block.slice(), v = new Uint8Array(new Float32Array([1.5]).buffer);
    patch(b, 656 + 4 * 8, v);
    expect(decode(b).s.c[2].delay).toBe(1.5);
  });
});
