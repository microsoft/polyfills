// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { test } from "@playwright/test";
import { expect, setupPage } from "../tests/utils.js";

test.beforeEach(async ({ page }) => {
  await page.goto("/test.html");
});

test("an invalidated grid clears its lookup indexes", async ({ page }) => {
  await page.setContent(
    `<table id="grid"><tbody><tr><td><button id="first">A</button></td><td><button>B</button></td></tr></tbody></table>`,
  );
  const result = await page.evaluate(async () => {
    const { GridItemCollection } = await import(
      "/v2/src/grid-item-collection.js"
    );
    const owner = document.getElementById("grid");
    const collection = new GridItemCollection(owner, false);
    const first = document.getElementById("first");
    const initiallyValid = collection.valid;
    owner.tBodies[0].insertAdjacentHTML(
      "beforeend",
      "<tr><td><button>C</button></td></tr>",
    );
    collection.decorate();
    return {
      initiallyValid,
      validAfterInvalidation: collection.valid,
      isItem: collection.isItem(first),
      contains: collection.contains(first),
      itemForNode: collection.itemForNode(first),
    };
  });
  expect(result).toEqual({
    initiallyValid: true,
    validAfterInvalidation: false,
    isItem: false,
    contains: false,
    itemForNode: null,
  });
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
