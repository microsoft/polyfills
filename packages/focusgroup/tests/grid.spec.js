// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { test } from "@playwright/test";
import { expect, setupPage } from "./utils.js";

test("polyfills grid unconditionally, even when the browser claims native grid support", async ({
  page,
}, { project }) => {
  await page.goto("/test.html");
  await page.evaluate(() => {
    Object.defineProperty(HTMLElement.prototype, "focusGroup", {
      configurable: true,
      get() {
        return { supports: () => true };
      },
    });
  });
  await page.setContent(`
    <table role="grid" focusgroup="grid">
      <tbody>
        <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
        <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" data-testid="b2">B2</td></tr>
      </tbody>
    </table>
  `);
  const specifier = project.name.endsWith("Shadowless")
    ? "/build/index-shadowless.mjs"
    : "/build/index.mjs";
  await page.evaluate(async (moduleSpecifier) => {
    const { polyfill } = await import(moduleSpecifier);
    polyfill();
  }, specifier);

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("polyfills a grid when an observed native owner changes behavior", async ({
  page,
}, { project }) => {
  await page.goto("/test.html");
  await page.evaluate(() => {
    Object.defineProperty(HTMLElement.prototype, "focusGroup", {
      configurable: true,
      get() {
        return { supports: () => true };
      },
    });
  });
  await page.setContent(`
    <table role="grid" focusgroup="toolbar">
      <tbody>
        <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
        <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" data-testid="b2">B2</td></tr>
      </tbody>
    </table>
  `);
  const specifier = project.name.endsWith("Shadowless")
    ? "/build/index-shadowless.mjs"
    : "/build/index.mjs";
  await page.evaluate(async (moduleSpecifier) => {
    const { polyfillBodyAndObserve } = await import(moduleSpecifier);
    polyfillBodyAndObserve();
  }, specifier);

  await page.locator("table").evaluate((node) => {
    node.setAttribute("focusgroup", "grid");
  });
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("defers to native grid support when the compatibility opt-out flag is set", async ({
  page,
}, { project }) => {
  await page.goto("/test.html");
  await page.evaluate(() => {
    Object.defineProperty(HTMLElement.prototype, "focusGroup", {
      configurable: true,
      get() {
        return { supports: () => true };
      },
    });
    globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = true;
  });
  await page.setContent(`
    <table role="grid" focusgroup="grid">
      <tbody>
        <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
        <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" data-testid="b2">B2</td></tr>
      </tbody>
    </table>
  `);
  const specifier = project.name.endsWith("Shadowless")
    ? "/build/index-shadowless.mjs"
    : "/build/index.mjs";
  await page.evaluate(async (moduleSpecifier) => {
    const { polyfill } = await import(moduleSpecifier);
    polyfill();
  }, specifier);

  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
});

test("native tables support two-dimensional navigation", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <table role="grid" focusgroup="grid">
        <tbody>
          <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
          <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" data-testid="b2">B2</td></tr>
        </tbody>
      </table>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b2")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("non-rendered table rows are excluded from the grid", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <table role="grid" focusgroup="grid">
        <tbody>
          <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
          <tr style="display: none"><td tabindex="0">H1</td><td tabindex="0">H2</td></tr>
          <tr><td tabindex="0" data-testid="c1">C1</td><td tabindex="0" data-testid="c2">C2</td></tr>
        </tbody>
      </table>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("c1")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("c2")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("hidden and inert manual rows are excluded from the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
        </div>
        <div focusgrouprow hidden><button>H1</button></div>
        <div focusgrouprow hidden="until-found"><button>U1</button></div>
        <div focusgrouprow inert><button>I1</button><button>I2</button></div>
        <div focusgrouprow>
          <button data-testid="d1">D1</button><button data-testid="d2">D2</button>
        </div>
      </div>
    `,
  );

  await page.getByTestId("a2").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("d2")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("rows under an inert owner ancestor are excluded from the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div inert>
        <div focusgroup="grid manual">
          <div focusgrouprow><button data-testid="a1">A1</button></div>
          <div focusgrouprow><button data-testid="b1">B1</button></div>
        </div>
      </div>
    `,
  );

  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
  await expect(page.getByTestId("b1")).not.toHaveAttribute("data-fg-item");
});

test("a grid in an open modal dialog escapes outer inertness", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div inert>
        <dialog>
          <div focusgroup="grid manual">
            <div focusgrouprow><button data-testid="a1">A1</button></div>
            <div focusgrouprow><button data-testid="b1">B1</button></div>
          </div>
        </dialog>
      </div>
      <script>document.querySelector("dialog").showModal();</script>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("content-visibility: hidden rows and cells are excluded from the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
        </div>
        <div focusgrouprow style="content-visibility: hidden">
          <button>H1</button><button>H2</button><button>H3</button>
        </div>
        <div focusgrouprow>
          <button data-testid="c1">C1</button><button data-testid="c2">C2</button>
          <div style="content-visibility: hidden"><button>C3</button></div>
        </div>
      </div>
    `,
  );

  await page.getByTestId("a2").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("c2")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("focusables inside inert subtrees don't count as grid targets", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <div>
            <button data-testid="a1">A1</button>
            <div inert><button>Inert</button></div>
          </div>
        </div>
        <div focusgrouprow><div><button data-testid="b1">B1</button></div></div>
        <div inert><button>Stray</button></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("a1")).toBeFocused();
});

test("a grid behind an open modal dialog is excluded", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <dialog><button>Close</button></dialog>
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow><button data-testid="b1">B1</button></div>
      </div>
      <script>document.querySelector("dialog").showModal();</script>
    `,
  );

  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
  await expect(page.getByTestId("b1")).not.toHaveAttribute("data-fg-item");
});

test("an open modal dialog row escapes an inert owner ancestor", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div inert>
        <div focusgroup="grid manual">
          <dialog focusgrouprow>
            <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
          </dialog>
        </div>
      </div>
      <script>document.querySelector("dialog").showModal();</script>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("a hidden=until-found row rendered by author CSS participates", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <style>
        [hidden="until-found"] { display: block; content-visibility: visible; }
      </style>
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow hidden="until-found">
          <button data-testid="b1">B1</button>
        </div>
        <div focusgrouprow><button data-testid="c1">C1</button></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("CSS interactivity: inert rows, cells and targets are excluded", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <div>
            <button data-testid="a1">A1</button>
            <span style="interactivity: inert"><button>N</button></span>
          </div>
          <div style="interactivity: inert"><button>C</button></div>
        </div>
        <div focusgrouprow style="interactivity: inert">
          <div><button>R1</button></div><div><button>R2</button></div>
        </div>
        <div focusgrouprow><div><button data-testid="c1">C1</button></div></div>
      </div>
    `,
  );
  test.skip(
    !(await page.evaluate(() => CSS.supports("interactivity", "inert"))),
    "CSS interactivity is unsupported",
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("c1")).toBeFocused();
});

test("rows made inert by an open modal dialog row don't invalidate the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <dialog focusgrouprow>
          <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
        </dialog>
        <div focusgrouprow><button>B1</button><button>B2</button></div>
      </div>
      <script>document.querySelector("dialog").showModal();</script>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("content-visibility: hidden doesn't exclude display: contents rows", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow style="display: contents; content-visibility: hidden">
          <button data-testid="b1">B1</button>
        </div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("stray focusables made inert by an open modal dialog row don't invalidate the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <dialog focusgrouprow>
          <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
        </dialog>
        <button>Stray</button>
      </div>
      <script>document.querySelector("dialog").showModal();</script>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("display: contents rows with content-visibility: hidden participate without native checkVisibility", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <script>delete Element.prototype.checkVisibility;</script>
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow style="display: contents; content-visibility: hidden">
          <button data-testid="b1">B1</button>
        </div>
      </div>
    `,
  );

  expect(
    await page.evaluate(() => "checkVisibility" in Element.prototype),
  ).toBe(false);
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("inline rows with content-visibility: hidden participate without native checkVisibility", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <script>delete Element.prototype.checkVisibility;</script>
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <span focusgrouprow style="content-visibility: hidden">
          <button data-testid="b1">B1</button>
        </span>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

for (const nativeCheckVisibility of [true, false]) {
  test(`content-visibility: hidden doesn't exclude native table rows or row groups${nativeCheckVisibility ? "" : " without native checkVisibility"}`, async ({
    page,
  }, { project }) => {
    await setupPage(
      page,
      project,
      `
        ${nativeCheckVisibility ? "" : "<script>delete Element.prototype.checkVisibility;</script>"}
        <table focusgroup="grid">
          <tbody>
            <tr><td><button data-testid="a1">A1</button></td></tr>
          </tbody>
          <tbody style="content-visibility: hidden">
            <tr style="content-visibility: hidden">
              <td><button data-testid="b1">B1</button></td>
            </tr>
          </tbody>
        </table>
      `,
    );

    await page.getByTestId("a1").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("b1")).toBeFocused();
  });
}

test("a modal dialog row assigned to an inert slot participates @shadow", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual" id="grid">
        <dialog focusgrouprow>
          <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
        </dialog>
      </div>
      <script>
        grid.attachShadow({ mode: "open" }).innerHTML = "<slot inert></slot>";
        grid.querySelector("dialog").showModal();
      </script>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("a content-visibility: hidden cell that is itself a target participates", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow>
          <div tabindex="0" data-testid="b1" style="content-visibility: hidden">
            <button>Suppressed</button>
            <div focusgrouprow>Suppressed row marker</div>
          </div>
        </div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("visible targets inside visibility: hidden rows participate without native checkVisibility", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <script>delete Element.prototype.checkVisibility;</script>
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow style="visibility: hidden">
          <button data-testid="b1" style="visibility: visible">B1</button>
        </div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("grids initialize when the :modal selector is unsupported", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <script>
        for (const proto of [Element.prototype, Document.prototype, DocumentFragment.prototype]) {
          for (const name of ["matches", "querySelector"]) {
            const original = proto[name];
            if (!original) continue;
            proto[name] = function (selector) {
              if (String(selector).includes(":modal")) {
                throw new DOMException("unsupported", "SyntaxError");
              }
              return original.call(this, selector);
            };
          }
        }
      </script>
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow><button data-testid="b1">B1</button></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("toggling hidden or inert on a row updates the grid", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow data-testid="row">
          <button data-testid="b1">B1</button>
        </div>
        <div focusgrouprow><button data-testid="c1">C1</button></div>
      </div>
    `,
  );

  const row = page.getByTestId("row");
  const arrowDownFromA1 = async (target) => {
    await page.getByTestId("a1").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId(target)).toBeFocused();
  };
  await arrowDownFromA1("b1");
  await row.evaluate((el) => {
    el.hidden = true;
  });
  await arrowDownFromA1("c1");
  await row.evaluate((el) => {
    el.hidden = false;
  });
  await arrowDownFromA1("b1");
  await row.evaluate((el) => {
    el.inert = true;
  });
  await arrowDownFromA1("c1");
  await row.evaluate((el) => {
    el.inert = false;
  });
  await arrowDownFromA1("b1");
});

test("closed disclosure content inside a cell does not invalidate the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <div>
            <details>
              <summary tabindex="0" data-testid="a1">A1</summary>
              <div focusgrouprow><button>Hidden</button></div>
            </details>
          </div>
        </div>
        <div focusgrouprow><button data-testid="b1">B1</button></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("visibility: collapse rows are excluded from the grid", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <table role="grid" focusgroup="grid">
        <tbody>
          <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0">A2</td></tr>
          <tr style="visibility: collapse"><td tabindex="0">H1</td><td tabindex="0">H2</td></tr>
          <tr><td tabindex="0" data-testid="c1">C1</td><td tabindex="0">C2</td></tr>
        </tbody>
      </table>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("c1")).toBeFocused();
});

test("closed disclosure content does not participate in a manual grid row", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <details focusgrouprow>
          <summary tabindex="0" data-testid="a1">A1</summary>
          <div><button>Hidden</button></div>
        </details>
        <div focusgrouprow><button data-testid="b1">B1</button></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("a1")).toBeFocused();
});

test("rows forwarded through a non-rendered slot are excluded @shadow", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div>
        <template shadowrootmode="open">
          <div focusgroup="grid manual">
            <template shadowrootmode="open">
              <div focusgrouprow><button data-testid="a1">A1</button></div>
              <div focusgrouprow><button data-testid="b1">B1</button></div>
              <slot name="forwarded" style="display: none"></slot>
            </template>
            <slot name="extra" slot="forwarded"></slot>
          </div>
        </template>
        <div focusgrouprow slot="extra"><button>X1</button><button>X2</button></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("display: contents rows still participate in a manual grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow style="display: contents"><button data-testid="a1">A1</button></div>
        <div focusgrouprow style="display: contents"><button data-testid="b1">B1</button></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("hiding the same column in every row yields a narrower grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <table role="grid" focusgroup="grid">
        <tbody>
          <tr><td tabindex="0" data-testid="a1">A1</td><td hidden tabindex="0">A2</td><td tabindex="0" data-testid="a3">A3</td></tr>
          <tr><td tabindex="0" data-testid="b1">B1</td><td hidden tabindex="0">B2</td><td tabindex="0" data-testid="b3">B3</td></tr>
        </tbody>
      </table>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a3")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b3")).toBeFocused();
});

test("hiding cells inconsistently across rows invalidates the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <table role="grid" focusgroup="grid">
        <tbody>
          <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
          <tr><td tabindex="0" data-testid="b1">B1</td><td hidden tabindex="0">B2</td></tr>
        </tbody>
      </table>
    `,
  );

  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
  await expect(page.getByTestId("b1")).not.toHaveAttribute("data-fg-item");
});

test("a rendered row with no participating cells invalidates the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><button data-testid="a1">A1</button></div>
        <div focusgrouprow><button hidden>B1</button></div>
      </div>
    `,
  );

  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
});

test("manual grids enroll focusgrouprow rows", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual flow">
        <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div><div tabindex="0" data-testid="a2">A2</div></div>
        <div focusgrouprow><div tabindex="0" data-testid="b1">B1</div><div tabindex="0" data-testid="b2">B2</div></div>
      </div>
    `,
  );

  await expect(page.getByTestId("a1")).toHaveAttribute("role", "gridcell");
  await page.getByTestId("a2").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("b1")).toBeFocused();
  await expect(page.locator("[focusgrouprow]").first()).toHaveAttribute(
    "role",
    "row",
  );
});

test("manual grids discover rows and cells in shadow roots @shadow", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <template shadowrootmode="open">
          <div focusgrouprow>
            <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
          </div>
          <div focusgrouprow>
            <button data-testid="b1">B1</button><button data-testid="b2">B2</button>
          </div>
        </template>
      </div>
    `,
  );

  await expect(page.getByTestId("a1")).toHaveAttribute("data-fg-item", "");
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("manual grids discover slotted rows and cells @shadow", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <template shadowrootmode="open"><slot></slot></template>
        <div focusgrouprow>
          <template shadowrootmode="open"><slot></slot></template>
          <button data-testid="a1">A1</button><button data-testid="a2">A2</button>
        </div>
        <div focusgrouprow>
          <template shadowrootmode="open"><slot></slot></template>
          <button data-testid="b1">B1</button><button data-testid="b2">B2</button>
        </div>
      </div>
    `,
  );

  await expect(page.getByTestId("a1")).toHaveAttribute("data-fg-item", "");
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b2")).toBeFocused();
});

test("a disabled sole cell target invalidates the grid", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <button data-testid="a1">A1</button>
          <button data-testid="a2" disabled>A2</button>
          <button data-testid="a3">A3</button>
        </div>
      </div>
    `,
  );

  // A disabled control is not a valid candidate. With no other candidate in
  // that cell, the grid has an empty cell and is invalid — none of the
  // items should be decorated.
  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
  await expect(page.getByTestId("a3")).not.toHaveAttribute("data-fg-item");
});

test("a disabled control alongside a valid target still yields a single candidate", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <button data-testid="a1">A1</button>
          <div data-testid="a2-cell"><button disabled>Disabled</button><button data-testid="a2">A2</button></div>
        </div>
      </div>
    `,
  );

  // The disabled descendant should not count as a candidate, so the cell
  // still resolves to its single valid target.
  await expect(page.getByTestId("a1")).toHaveAttribute("data-fg-item", "");
  await expect(page.getByTestId("a2")).toHaveAttribute("data-fg-item", "");
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test.describe("grid edge behavior", () => {
  for (const [modifier, expected] of [
    ["rowwrap", "a1"],
    ["colwrap", "a1"],
    ["rowflow", "b1"],
    ["colflow", "a2"],
  ]) {
    test(`${modifier} resolves the corresponding edge`, async ({ page }, {
      project,
    }) => {
      await setupPage(
        page,
        project,
        `
          <div focusgroup="grid manual ${modifier}">
            <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div><div tabindex="0" data-testid="a2">A2</div></div>
            <div focusgrouprow><div tabindex="0" data-testid="b1">B1</div><div tabindex="0" data-testid="b2">B2</div></div>
          </div>
        `,
      );

      const source =
        modifier === "rowwrap" || modifier === "rowflow" ? "a2" : "b1";
      const key =
        modifier === "rowwrap" || modifier === "rowflow"
          ? "ArrowRight"
          : "ArrowDown";
      await page.getByTestId(source).focus();
      await page.keyboard.press(key);
      await expect(page.getByTestId(expected)).toBeFocused();
    });
  }

  test("default grid edges are hard", async ({ page }, { project }) => {
    await setupPage(
      page,
      project,
      `
        <div focusgroup="grid manual">
          <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div><div tabindex="0" data-testid="a2">A2</div></div>
          <div focusgrouprow><div tabindex="0" data-testid="b1">B1</div><div tabindex="0" data-testid="b2">B2</div></div>
        </div>
      `,
    );

    await page.getByTestId("a2").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("a2")).toBeFocused();
  });

  test("Ctrl+Home and Ctrl+End target the grid bounds", async ({ page }, {
    project,
  }) => {
    await setupPage(
      page,
      project,
      `
        <table role="grid" focusgroup="grid">
          <tbody>
            <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
            <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" data-testid="b2">B2</td></tr>
          </tbody>
        </table>
      `,
    );

    await page.getByTestId("a1").focus();
    await page.keyboard.press("Control+End");
    await expect(page.getByTestId("b2")).toBeFocused();
    await page.keyboard.press("Control+Home");
    await expect(page.getByTestId("a1")).toBeFocused();
  });
});

test("a focusable descendant outside the resolved cell targets invalidates the grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <button data-testid="a1">A1</button>
          <div data-testid="a2-cell">
            <span data-testid="stray" tabindex="0">Stray</span>
            <button data-testid="a2">A2</button>
          </div>
        </div>
      </div>
    `,
  );

  // "stray" is keyboard-focusable, positive tabindex, and not the resolved
  // single candidate for its cell (a2 is). A full-scope walk should find it
  // and invalidate the whole grid rather than silently ignoring it.
  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
  await expect(page.getByTestId("a2")).not.toHaveAttribute("data-fg-item");
});

test("a focusgrouprow marker outside the enrolled rows invalidates a manual grid", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <button data-testid="a1">A1</button>
          <button data-testid="a2">A2</button>
        </div>
        <div>
          <div focusgrouprow>
            <button data-testid="b1">B1</button>
          </div>
        </div>
      </div>
    `,
  );

  // The nested focusgrouprow marker is not one of the top-level enrolled
  // rows in the resolved topology, so the whole grid should be invalidated.
  await expect(page.getByTestId("a1")).not.toHaveAttribute("data-fg-item");
  await expect(page.getByTestId("b1")).not.toHaveAttribute("data-fg-item");
});

test("a negative-tabindex descendant can initiate navigation from its cell without being a destination", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow>
          <div data-testid="a1-cell"><span data-testid="a1-source" tabindex="-1">Source</span><button data-testid="a1">A1</button></div>
          <button data-testid="a2">A2</button>
        </div>
      </div>
    `,
  );

  await page.getByTestId("a1-source").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
});

test("invalid ragged grids do not take over navigation", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div><div tabindex="0" data-testid="a2">A2</div></div>
        <div focusgrouprow><div tabindex="0" data-testid="b1">B1</div></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a1")).toBeFocused();
  await expect(page.getByTestId("a2")).toHaveAttribute("tabindex", "0");
});

test("spanned tables are rejected as grid topology", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <table role="grid" focusgroup="grid">
        <tbody>
          <tr><td colspan="2" tabindex="0" data-testid="spanned">Spanned</td></tr>
          <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" data-testid="b2">B2</td></tr>
        </tbody>
      </table>
    `,
  );

  await page.getByTestId("spanned").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("spanned")).toBeFocused();
  await expect(page.getByTestId("spanned")).toHaveAttribute("tabindex", "0");
});

test("grid state is rebuilt after adding a row", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div></div>
      </div>
    `,
  );

  await page.locator("[focusgrouprow]").evaluate((row) => {
    const next = document.createElement("div");
    next.setAttribute("focusgrouprow", "");
    next.innerHTML = '<div tabindex="0" data-testid="b1">B1</div>';
    row.parentElement.append(next);
  });
  await expect(page.getByTestId("b1")).toHaveAttribute("data-fg-item", "");
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test("editable grid targets keep their native arrow-key behavior", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><input tabindex="0" data-testid="input"></div>
        <div focusgrouprow><input tabindex="0" data-testid="other"></div>
      </div>
    `,
  );

  await page.getByTestId("input").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("input")).toBeFocused();
});

test("grid decoration is cleaned up after removing a row", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div></div>
        <div focusgrouprow><div tabindex="0" data-testid="b1">B1</div></div>
      </div>
    `,
  );

  await page
    .locator("[focusgrouprow]")
    .last()
    .evaluate((row) => {
      window.removedCell = row.firstElementChild;
      row.remove();
    });
  await expect
    .poll(() =>
      page.evaluate(() => [
        window.removedCell.getAttribute("data-fg-item"),
        window.removedCell.getAttribute("tabindex"),
      ]),
    )
    .toEqual([null, "0"]);
});

test("author tabindex changes are preserved during reconciliation", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="grid manual">
        <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div></div>
        <div focusgrouprow><div tabindex="0" data-testid="b1">B1</div></div>
      </div>
    `,
  );

  await page
    .getByTestId("b1")
    .evaluate((cell) => cell.setAttribute("tabindex", "-1"));
  await expect(page.getByTestId("b1")).toHaveAttribute("tabindex", "-1");
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("a1")).toBeFocused();
});

test("nested tables do not become outer-grid rows", async ({ page }, {
  project,
}) => {
  await setupPage(
    page,
    project,
    `
      <table role="grid" focusgroup="grid">
        <tbody>
          <tr>
            <td tabindex="0" data-testid="outer">Outer</td>
            <td tabindex="0">
              <table><tbody><tr><td tabindex="0" data-testid="nested">Nested</td></tr></tbody></table>
            </td>
          </tr>
        </tbody>
      </table>
    `,
  );

  await expect(page.getByTestId("outer")).toHaveAttribute("data-fg-item", "");
  await expect(page.getByTestId("nested")).not.toHaveAttribute("data-fg-item");
});

test("vertical writing modes map physical arrows to grid axes", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div style="writing-mode: vertical-rl" focusgroup="grid manual">
        <div focusgrouprow><div tabindex="0" data-testid="a1">A1</div><div tabindex="0" data-testid="a2">A2</div></div>
        <div focusgrouprow><div tabindex="0" data-testid="b1">B1</div><div tabindex="0" data-testid="b2">B2</div></div>
      </div>
    `,
  );

  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("b1")).toBeFocused();
});

test.describe("focusgroupstart in grids", () => {
  test("initial Tab entry honors a non-first marked target in a manual grid", async ({
    page,
  }, { project }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <div role="grid" focusgroup="grid manual">
          <div role="row" focusgrouprow>
            <button role="gridcell" data-testid="first">First cell</button>
            <button role="gridcell" focusgroupstart data-testid="start">Requested start</button>
          </div>
        </div>
        <button tabindex="0" data-testid="after">After</button>
      `,
    );

    await expect(page.getByTestId("first")).toHaveAttribute("tabindex", "-1");
    await expect(page.getByTestId("start")).toHaveAttribute("tabindex", "0");
    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("start")).toBeFocused();
  });

  test("initial Tab entry honors a marked target in a native-table grid", async ({
    page,
  }, { project }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <table focusgroup="grid">
          <tbody>
            <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
            <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" focusgroupstart data-testid="b2">B2</td></tr>
          </tbody>
        </table>
      `,
    );

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("b2")).toBeFocused();
  });

  test("a marker on a non-target cell wrapper is ignored", async ({ page }, {
    project,
  }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <div focusgroup="grid manual">
          <div focusgrouprow>
            <div><button data-testid="a1">A1</button></div>
            <div focusgroupstart><span><button data-testid="a2">A2</button></span></div>
          </div>
        </div>
      `,
    );

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("a1")).toBeFocused();
  });

  test("a marker on a focusable cell target is honored", async ({ page }, {
    project,
  }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <table focusgroup="grid">
          <tr>
            <td tabindex="0" data-testid="a1"><button tabindex="-1">1</button></td>
            <td tabindex="0" focusgroupstart data-testid="a2"><button tabindex="-1">2</button></td>
          </tr>
        </table>
      `,
    );

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("a2")).toBeFocused();
  });

  test("without a marker, the first target is the initial tab stop", async ({
    page,
  }, { project }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <div focusgroup="grid manual">
          <div focusgrouprow>
            <button data-testid="a1">A1</button>
            <button data-testid="a2">A2</button>
          </div>
        </div>
      `,
    );

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("a1")).toBeFocused();
  });

  test("remembered reentry returns to the last focused target, not the marker", async ({
    page,
  }, { project }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <div focusgroup="grid manual">
          <div focusgrouprow>
            <button data-testid="a1">A1</button>
            <button focusgroupstart data-testid="a2">A2</button>
            <button data-testid="a3">A3</button>
          </div>
        </div>
        <button tabindex="0" data-testid="after">After</button>
      `,
    );

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("a2")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("a3")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("after")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("a3")).toBeFocused();
  });

  test("nomemory reentry returns to the marked start", async ({ page }, {
    project,
  }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <div focusgroup="grid manual nomemory">
          <div focusgrouprow>
            <button data-testid="a1">A1</button>
            <button focusgroupstart data-testid="a2">A2</button>
            <button data-testid="a3">A3</button>
          </div>
        </div>
        <button tabindex="0" data-testid="after">After</button>
      `,
    );

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("a2")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("a3")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("after")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("a2")).toBeFocused();
  });

  test("moving the marker updates the start when no target is remembered", async ({
    page,
  }, { project }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <div focusgroup="grid manual">
          <div focusgrouprow>
            <button data-testid="a1">A1</button>
            <button focusgroupstart data-testid="a2">A2</button>
            <button data-testid="a3">A3</button>
          </div>
        </div>
      `,
    );

    await expect(page.getByTestId("a2")).toHaveAttribute("tabindex", "0");
    await page.evaluate(() => {
      document
        .querySelector("[focusgroupstart]")
        .removeAttribute("focusgroupstart");
      document
        .querySelector('[data-testid="a3"]')
        .setAttribute("focusgroupstart", "");
    });
    await expect(page.getByTestId("a3")).toHaveAttribute("tabindex", "0");
    await expect(page.getByTestId("a2")).toHaveAttribute("tabindex", "-1");

    await page.evaluate(() =>
      document
        .querySelector("[focusgroupstart]")
        .removeAttribute("focusgroupstart"),
    );
    await expect(page.getByTestId("a1")).toHaveAttribute("tabindex", "0");

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("a1")).toBeFocused();
  });

  test("an ineligible marked element is not chosen as the start", async ({
    page,
  }, { project }) => {
    await setupPage(
      page,
      project,
      `
        <button tabindex="0" data-testid="before">Before</button>
        <div focusgroup="grid manual">
          <div focusgrouprow focusgroupstart>
            <div><button data-testid="a1">A1</button></div>
            <div><button data-testid="a2">A2</button><span tabindex="-1" focusgroupstart data-testid="src">src</span></div>
          </div>
        </div>
      `,
    );

    await page.getByTestId("before").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("a1")).toBeFocused();
  });

  test("an invalid grid does not resolve a marked start", async ({ page }, {
    project,
  }) => {
    await setupPage(
      page,
      project,
      `
        <div focusgroup="grid manual">
          <div focusgrouprow>
            <button data-testid="a1">A1</button>
            <button focusgroupstart data-testid="a2">A2</button>
          </div>
          <div focusgrouprow>
            <button data-testid="b1">B1</button>
          </div>
        </div>
      `,
    );

    await expect(page.getByTestId("a2")).not.toHaveAttribute("tabindex", "0");
    await expect(page.getByTestId("a1")).not.toHaveAttribute("tabindex", "-1");
  });
});
