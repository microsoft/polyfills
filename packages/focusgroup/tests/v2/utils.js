// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { setupPage as setupBehaviorPage } from "../utils.js";

export { buildSpecifier, expect, pressTab } from "../utils.js";

/**
 * Like `../utils.js`'s `setupPage()`, but Focusgroup V2 is opt-in, so these
 * suites load the unstable `/unstable-v2` entrypoint unless
 * `unstableV2: false` is passed.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').FullProject} project
 * @param {string} html - HTML body content to set
 * @param {{forcePolyfill?: boolean, unstableV2?: boolean}} [options]
 */
export function setupPage(
  page,
  project,
  html,
  { unstableV2 = true, ...options } = {},
) {
  return setupBehaviorPage(page, project, html, { ...options, unstableV2 });
}
