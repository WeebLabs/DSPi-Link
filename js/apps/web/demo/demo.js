/* The console with a simulated board, as one page that needs no hub. Build with demo/build.mjs. */
import { SimDevice, check, migrate, mountConsole } from "../src/console/page.js";

const KEY = "dsp-board-ui-1", hot = self.claude?.hot;
function open(data) {
  let saved = null, view = null;
  try {
    saved = check(migrate(data?.s ?? JSON.parse(localStorage.getItem(KEY))));
    // Demos saved before this input was renamed.
    saved.sources = saved.sources.map(([n, t]) => [n, t === "Sendspin" ? "I2S" : t]);
    view = data;
  } catch {
    // Nothing saved, or not in a shape this page knows: start with the example.
  }
  const dev = new SimDevice(saved);
  const page = mountConsole(document.body, dev, {
    view,
    onSave: (s) => {
      try {
        localStorage.setItem(KEY, JSON.stringify(s));
      } catch {
        // Storage can be off; the page works without it.
      }
    },
  });
  hot?.snapshot?.(() => ({ s: dev.state, ...page.view() }));
}
if (hot?.ready) hot.ready(open);
else open(hot?.data);
