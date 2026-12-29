// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { expect, test } from "@playwright/test";

const GROUP = `
  <div focusgroup="toolbar">
    <button data-testid="item1">One</button>
    <button data-testid="item2">Two</button>
    <button data-testid="item3">Three</button>
  </div>`;

async function polyfillThenRender(page, project, html, render) {
  await page.goto("/test.html");
  await page.setContent(html);

  const specifier = project.name.endsWith("Shadowless")
    ? "/build/unstable-v2-shadowless.mjs"
    : "/build/unstable-v2.mjs";
  if (process.env.FOCUSGROUP_NATIVE_ONLY !== "1") {
    await page.evaluate(async (specifier) => {
      const { polyfillBodyAndObserve } = await import(specifier);
      polyfillBodyAndObserve();
    }, specifier);
  }
  await page.evaluate((render) => {
    const script = document.createElement("script");
    script.textContent = render;
    document.head.append(script);
  }, render);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );
}

test.describe("V2 focusgroup rendered into a shadow root after polyfilling", () => {
  test(
    "is polyfilled when the host upgrades after polyfilling",
    { tag: "@shadow" },
    async ({ page }, { project }) => {
      await polyfillThenRender(
        page,
        project,
        "<x-group></x-group>",
        `customElements.define("x-group", class extends HTMLElement {
          connectedCallback() {
            const root = this.attachShadow({ mode: "open" });
            queueMicrotask(() => { root.innerHTML = \`${GROUP}\`; });
          }
        });`,
      );
      await page.getByTestId("item1").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("item2")).toBeFocused();
    },
  );

  test(
    "is polyfilled when the shadow root already exists",
    { tag: "@shadow" },
    async ({ page }, { project }) => {
      await polyfillThenRender(
        page,
        project,
        `<div id="host"><template shadowrootmode="open"></template></div>`,
        `document.getElementById("host").shadowRoot.innerHTML = \`${GROUP}\`;`,
      );
      await page.getByTestId("item1").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("item2")).toBeFocused();
    },
  );
});
