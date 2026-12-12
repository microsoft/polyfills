// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { expect as baseExpect } from "@playwright/test";

/**
 * The built entrypoint a test project loads: the stable V1 `index` build, or
 * the opt-in `unstable-v2` build for Focusgroup V2 (`feed`, `grid`,
 * `itemcontrols`, `noitemcontrols`).
 * @param {import('@playwright/test').FullProject} project
 * @param {{unstableV2?: boolean, minified?: boolean}} [options]
 */
export function buildSpecifier(
  project,
  { unstableV2 = false, minified = false } = {},
) {
  const entry = unstableV2 ? "unstable-v2" : "index";
  const variant = project.name.endsWith("Shadowless") ? "-shadowless" : "";
  return `/build/${entry}${variant}${minified ? ".min" : ""}.mjs`;
}

/**
 * Navigate to the dev server, set the page HTML, and apply the focusgroup polyfill.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').FullProject} project
 * @param {string} html - HTML body content to set
 * @param {{forcePolyfill?: boolean, unstableV2?: boolean}} [options] -
 *   `unstableV2` loads the opt-in `/unstable-v2` entrypoint instead of the
 *   stable V1 entrypoint.
 */
export async function setupPage(
  page,
  project,
  html,
  { forcePolyfill = false, unstableV2 = false } = {},
) {
  // A fresh document avoids Firefox cancelling a same-URL navigation after
  // setContent() replaced the previous document.
  await page.goto("about:blank");
  await page.goto("/test.html");
  await page.setContent(html);
  const specifier = buildSpecifier(project, { unstableV2 });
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

/**
 * Extended expect with a toHaveComputedRole matcher.
 * Uses element.computedRole on Chromium (the only browser that supports it);
 * falls back to toHaveRole() on Firefox and WebKit.
 */
export const expect = baseExpect.extend({
  async toHaveComputedRole(locator, role, options) {
    const assertionName = "toHaveComputedRole";
    const supportsComputedRole = await locator.page().evaluate(() => {
      return "computedRole" in HTMLElement.prototype;
    });
    let pass = false;
    let matcherResult;

    try {
      if (supportsComputedRole) {
        await baseExpect(locator).toHaveJSProperty(
          "computedRole",
          role,
          options,
        );
      } else {
        await baseExpect(locator).toHaveRole(role, options);
      }
      pass = true;
    } catch (e) {
      matcherResult = e.matcherResult;
    }

    const message = pass
      ? () =>
          this.utils.matcherHint(assertionName, undefined, undefined, {
            isNot: this.isNot,
          }) +
          `\n\nLocator: ${locator}\nExpected: not ${this.utils.printExpected(role)}\n` +
          (matcherResult
            ? `Received: ${this.utils.printReceived(matcherResult.actual)}`
            : "")
      : () =>
          this.utils.matcherHint(assertionName, undefined, undefined, {
            isNot: this.isNot,
          }) +
          `\n\nLocator: ${locator}\nExpected: ${this.utils.printExpected(role)}\n` +
          (matcherResult
            ? `Received: ${this.utils.printReceived(matcherResult.actual)}`
            : "");

    return {
      message,
      pass,
      name: assertionName,
      expected: role,
      actual: matcherResult?.actual,
    };
  },
});
