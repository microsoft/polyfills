// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { setupPage as setupPolyfillPage } from "../utils.js";

export {
  buildSpecifier,
  expect,
  pressTab,
  routeTestBuild,
  test,
} from "../utils.js";

/**
 * Like `../utils.js`'s `setupPage()`, but these suites cover the unstable
 * Focusgroup V2 polyfill, so they load the opt-in `/unstable-v2` entrypoint
 * unless `unstableV2: false` is passed.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').FullProject} project
 * @param {string} html - HTML body content to set
 * @param {{unstableV2?: boolean}} [options]
 */
export function setupPage(page, project, html, { unstableV2 = true } = {}) {
  return setupPolyfillPage(page, project, html, { unstableV2 });
}
