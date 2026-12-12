// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test as base } from "@playwright/test";
import { setupPage as setupBehaviorPage } from "../../tests/utils.js";

export { buildSpecifier, expect, pressTab } from "../../tests/utils.js";

/**
 * Playwright's `test`, with every page routed to `FOCUSGROUP_TEST_BUILD`
 * (see `routeTestBuild()`) before a spec can navigate it: specs that load
 * `/test.html` directly exercise the same build as `setupPage()`.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await routeTestBuild(page);
    await use(page);
  },
});

/**
 * Loads `html` with native focusgroup support disabled and polyfills it with
 * the stable V1 entrypoint. Pass `unstableV2: true` to load the opt-in
 * `/unstable-v2` entrypoint instead; the specs in `./v2/` use `./v2/utils.js`,
 * which defaults to it.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').FullProject} project
 * @param {string} html - HTML body content to set
 * @param {{unstableV2?: boolean}} [options]
 */
export async function setupPage(
  page,
  project,
  html,
  { unstableV2 = false } = {},
) {
  await routeTestBuild(page);
  return setupBehaviorPage(page, project, html, {
    forcePolyfill: true,
    unstableV2,
  });
}

/** @type {WeakSet<import('@playwright/test').Page>} */
const routedPages = new WeakSet();

/**
 * Serves `/build/**` from `FOCUSGROUP_TEST_BUILD`, when set. Routing a page
 * again has no effect.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function routeTestBuild(page) {
  if (process.env.FOCUSGROUP_TEST_BUILD && !routedPages.has(page)) {
    routedPages.add(page);
    await page.route("**/build/**", async (route) => {
      const file = new URL(route.request().url()).pathname.slice(
        "/build/".length,
      );
      const body = await readTestBuild(process.env.FOCUSGROUP_TEST_BUILD, file);
      await route.fulfill(
        body ? { contentType: "text/javascript", body } : { status: 404 },
      );
    });
  }
}

/**
 * Builds from before the `/unstable-v2` split have no `unstable-v2*.mjs`
 * files; their stable `index*.mjs` bundle contains the V2 behaviors instead.
 * Other files they lack (such as `v2/constants.mjs`) are not found, so specs
 * can fall back to their pre-split modules.
 *
 * @param {string} dir
 * @param {string} file
 * @returns {Promise<Buffer | null>}
 */
async function readTestBuild(dir, file) {
  const fallback = file.replace(
    /^unstable-v2(?=(-shadowless)?(\.min)?\.mjs$)/,
    "index",
  );
  for (const candidate of new Set([file, fallback])) {
    try {
      return await readFile(join(dir, candidate));
    } catch (error) {
      if (error?.code !== "ENOENT") {
        throw error;
      }
    }
  }
  return null;
}
