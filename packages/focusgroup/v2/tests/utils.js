// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

export { expect } from "../../tests/utils.js";

/**
 * Navigate to the dev server, set the page HTML, and apply the focusgroup polyfill.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').FullProject} project
 * @param {string} html - HTML body content to set
 */
export async function setupPage(
  page,
  project,
  html,
  { forcePolyfill = false } = {},
) {
  // A fresh document avoids Firefox cancelling a same-URL navigation after
  // setContent() replaced the previous document.
  await page.goto("about:blank");
  await page.goto("/test.html");
  await page.setContent(html);
  const specifier = project.name.endsWith("Shadowless")
    ? "/build/unstable-v2-shadowless.mjs"
    : "/build/unstable-v2.mjs";
  await page.evaluate(
    async ({ specifier, forcePolyfill, nativeOnly }) => {
      if (forcePolyfill) {
        Object.defineProperty(document.body, "focusGroup", {
          configurable: true,
          value: { supports: () => false },
        });
      }
      if (!nativeOnly || forcePolyfill) {
        const { polyfill } = await import(specifier);
        polyfill();
      }
    },
    {
      specifier,
      forcePolyfill,
      nativeOnly: process.env.FOCUSGROUP_NATIVE_ONLY === "1",
    },
  );
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
  );
}

export async function pressTab(page, project, reverse = false) {
  // Items managed by the polyfill have explicit tabindex and work with Tab.
  // These sequences also visit unmodified native buttons outside the group
  // and in opted-out controls; macOS WebKit needs Option to include those.
  const modifiers = project.name.startsWith("webkit") ? "Alt+" : "";
  await page.keyboard.press(`${modifiers}${reverse ? "Shift+" : ""}Tab`);
}

/** Sets up the page with the V2 polyfill forced on, even if native support exists. */
export async function setupPolyfillPage(page, project, html) {
  await routeTestBuild(page);
  return setupPage(page, project, html, { forcePolyfill: true });
}

export async function routeTestBuild(page) {
  if (process.env.FOCUSGROUP_TEST_BUILD) {
    await page.route("**/build/**", async (route) => {
      const file = new URL(route.request().url()).pathname.slice(
        "/build/".length,
      );
      await route.fulfill({
        contentType: "text/javascript",
        body: await readFile(join(process.env.FOCUSGROUP_TEST_BUILD, file)),
      });
    });
  }
}
