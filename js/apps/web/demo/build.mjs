/* Writes dist-demo/index.html, the demo as a single file: node demo/build.mjs */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const at = (p) => new URL(p, import.meta.url);
const js = (await build({ entryPoints: [at("demo.js").pathname], bundle: true, write: false, format: "iife", minifyWhitespace: true, minifySyntax: true, charset: "utf8", target: "es2020" })).outputFiles[0].text;
const css = readFileSync(at("../src/console/console.css"), "utf8");
const about = "A phone-first control panel for an eight-channel audio DSP board, running on simulated data. Set volume and input, draw a parametric EQ on a live curve, set crossovers, gain, delay and limiter per output, switch and tune nine effects, wire knobs, buttons, lights, a display and a remote to pins, build macros, and store presets. Plum and coral instrument look. Also: active crossover, speaker processor, DSP mixer web UI.";
mkdirSync(at("../dist-demo/"), { recursive: true });
writeFileSync(at("../dist-demo/index.html"), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DSP board control</title>
<meta name="claude:search" content="${about}">
<style>${css}</style></head><body><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>
`);
