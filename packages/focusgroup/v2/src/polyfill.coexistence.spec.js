// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { test } from "@playwright/test";
import { expect, routeTestBuild } from "../tests/utils.js";

const cases = ["stable first", "V2 first"].flatMap((order) =>
  ["", ".min"].map((min) => ({ order, min })),
);

for (const { order, min } of cases) {
  test(`${order}${min && " (minified)"}: owners added after both entrypoints load get V2 behavior`, async ({
    page,
  }, { project }) => {
    await routeTestBuild(page);
    await page.goto("/test.html");
    await page.setContent(
      `<div focusgroup="toolbar"><button id="existing-one">A</button><button id="existing-two">B</button></div><main></main>`,
    );
    const variant = `${project.name.endsWith("Shadowless") ? "-shadowless" : ""}${min}`;
    await page.evaluate(
      async ({ entrypoints }) => {
        Object.defineProperty(document.body, "focusGroup", {
          configurable: true,
          value: { supports: () => false },
        });
        for (const entrypoint of entrypoints) {
          const { polyfillBodyAndObserve } = await import(entrypoint);
          polyfillBodyAndObserve();
          await new Promise(requestAnimationFrame);
        }
        document.querySelector("main").innerHTML =
          `<div focusgroup="feed"><article tabindex="0" id="one">One</article><article tabindex="0" id="two">Two</article></div>`;
      },
      {
        entrypoints:
          order === "stable first"
            ? [`/build/index${variant}.mjs`, `/build/unstable-v2${variant}.mjs`]
            : [
                `/build/unstable-v2${variant}.mjs`,
                `/build/index${variant}.mjs`,
              ],
      },
    );
    await page.locator("#one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("#two")).toBeFocused();
    // Owners created before V2 loaded keep working.
    await page.locator("#existing-one").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#existing-two")).toBeFocused();
  });
}
