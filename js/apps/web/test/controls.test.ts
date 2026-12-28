import { describe, expect, it } from "vitest";
import { ACT, decodeMacro, decodeNoun, decodePart, encodeMacroHead, encodePart, encodeStep } from "../src/console/controls.js";
import { rec0 } from "../src/console/page.js";

/** Descriptions as DSPi 1.1.7 beta 4 sends them: volume, output gain and peak input level. */
const catalog = new Map(
  [
    [0, "00002f0c00c400000100000000"],
    [17, "00002f0c00c4000c0102080000"],
    [51, "0000000c00c400000100000000"],
  ].map(([n, hex]) => [n as number, decodeNoun(Uint8Array.from((hex as string).match(/../g) as string[], (x) => parseInt(x, 16)).slice(0, 12))]),
);

describe("control surface records", () => {
  it("writes a knob the way DSPi stores it", () => {
    const c = rec0("enc", { slot: 0, n: 0, a: ACT.STEP, pins: [20, 21], step: 0.5 });
    const b = encodePart(c, catalog);
    expect([...b.subarray(0, 6)]).toEqual([4, 0, 1, 8, 20, 21]);
    expect(new DataView(b.buffer).getInt16(14, true)).toBe(128);
  });

  it("keeps what the page does not show, also through JSON", () => {
    const b = new Uint8Array(24);
    b.set([5, 51, ACT.ABOVE, 0, 22, 255]);
    new DataView(b.buffer).setInt16(12, -40 * 256, true);
    b[22] = 50; // An off delay of 5 s
    const c = JSON.parse(JSON.stringify(decodePart(b, 9, catalog, rec0)));
    c.val = -30;
    const out = encodePart(c, catalog);
    expect(out[22]).toBe(50);
    expect(new DataView(out.buffer).getInt16(12, true)).toBe(-30 * 256);
  });

  it("marks a record it cannot show, and sends such a macro step back untouched", () => {
    const step = Uint8Array.of(21, ACT.SET, 0, 2, 1, 0, 0, 3, 0, 0, 0, 0);
    const b = new Uint8Array(132);
    b.set(encodeMacroHead({ name: "Night", steps: [0] }));
    b.set(step, 36);
    const m = decodeMacro(b, 0, catalog, rec0);
    expect(m.name).toBe("Night");
    expect(m.steps[0].odd).toBe(true);
    expect([...encodeStep(m.steps[0], catalog)]).toEqual([...step]);
  });

  it("carries a mask of outputs", () => {
    const c = rec0("btn", { slot: 1, n: 17, a: ACT.INC, pins: [18], tg: 0b10100, step: 1 });
    const back = decodePart(encodePart(c, catalog), 1, catalog, rec0);
    expect(back.tg).toBe(0b10100);
    expect(back.step).toBe(1);
  });
});
