/*
 * Opens the console for one device of a session: reads the device, then shows
 * page.js over the rest of the app until it is disposed.
 *
 * The console and the hub's own screens have different looks, and both style
 * plain elements, so only one stylesheet is in force at a time.
 */

import type { DeviceInfo, LinkClient } from "@dspi/link";
import { el } from "../dom.js";
import { describeProblem } from "../problems.js";
import hubCss from "../style.css?inline";
import consoleCss from "./console.css?inline";
import { LiveDevice } from "./live.js";
import { mountConsole } from "./page.js";

const sheet = document.createElement("style");
sheet.textContent = hubCss;
document.head.append(sheet);

/** What createDevicePage returns. */
export interface DevicePageHandles {
  handle: number;
  /** Ends the meter feed and takes the console away. */
  dispose(): void;
}

export interface DevicePageOptions {
  /** The app's root, hidden while the console is open. */
  app: HTMLElement;
  /** Buttons for the console's device page. */
  links: Array<[string, () => void]>;
  /** Leaves a device that could not be opened. */
  onBack: () => void;
}

/** Where the console was, by device, so a reconnect comes back to the same screen. */
const views = new Map<string, object>();

/**
 * @param client A ready session.
 * @param device The device to show.
 * @param options Where the console goes and what it links to.
 */
export function createDevicePage(
  client: LinkClient,
  device: DeviceInfo,
  options: DevicePageOptions,
): DevicePageHandles {
  const { app } = options;
  const status = el("p", { class: "dim", role: "status", text: "Reading the DSPi…" });
  app.append(
    el(
      "div",
      { class: "panel" },
      el("h1", { text: device.name }),
      status,
      el("button", { type: "button", text: "Back", onClick: options.onBack }),
    ),
  );

  let page: ReturnType<typeof mountConsole> | null = null;
  let disposed = false;
  const live = new LiveDevice(client, device, {
    change: (reset: boolean) => page?.changed(reset),
    problem: (text: string) => page?.toast(text),
  });
  live
    .start()
    .then(() => {
      if (disposed) return;
      sheet.textContent = consoleCss;
      app.hidden = true;
      page = mountConsole(document.body, live, {
        links: options.links,
        view: views.get(device.serial),
      });
    })
    .catch((error: unknown) => {
      const plain = (error as { plain?: boolean }).plain === true;
      status.textContent = plain ? (error as Error).message : describeProblem(error, "DSPi");
      status.className = "error";
    });

  return {
    handle: device.handle,
    dispose(): void {
      disposed = true;
      live.dispose();
      if (!page) return;
      views.set(device.serial, page.view());
      page.dispose();
      page = null;
      sheet.textContent = hubCss;
      app.hidden = false;
    },
  };
}
