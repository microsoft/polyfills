// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { expect, test } from "@playwright/test";
import { pressTab } from "../tests/utils.js";

test.beforeEach(async ({ page }) => {
  await page.goto("/test.html");
});

test("model-backed item controls need no DOM discovery", async ({ page }, {
  project,
}) => {
  await page.setContent(`
    <div id="owner"><div id="one" tabindex="0">One<button id="action">Action</button></div>
    <div id="two" tabindex="0">Two</div></div>`);
  await page.evaluate(async () => {
    const { FocusGroup } = await import("/v2/src/focusgroup.js");
    const [owner, one, two, action] = ["owner", "one", "two", "action"].map(
      (id) => document.getElementById(id),
    );
    const items = [one, two];
    const original = document.createTreeWalker;
    document.createTreeWalker = () => {
      throw new Error("Model-backed groups must not walk the DOM");
    };
    try {
      new FocusGroup(
        owner,
        {
          items: () => items.map((element) => ({ element })),
          first: () => one,
          last: () => two,
          next: (item) => (item === one ? two : null),
          previous: (item) => (item === two ? one : null),
          contains: (element) => items.includes(element),
          controls: {
            items: () => [{ element: action, item: one }],
            itemForNode: (element) => (element === action ? one : null),
          },
        },
        {
          definition: { behavior: "feed", axis: "block", itemcontrols: true },
        },
      );
    } finally {
      document.createTreeWalker = original;
    }
  });
  await page.locator("#one").focus();
  await pressTab(page, project);
  await expect(page.locator("#action")).toBeFocused();
  await page.locator("#one").focus();
  await pressTab(page, project);
  await expect(page.locator("#action")).toBeFocused();
  await page.locator("#one").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#two")).toBeFocused();
});

test("disconnect() is safe on deferred and already disconnected instances", async ({
  page,
}) => {
  await page.setContent(
    `<div focusgroup="toolbar" data-testid="toolbar"><button>A</button></div>`,
  );
  const errors = await page.evaluate(async () => {
    const { FocusGroup } = await import("/v2/src/focusgroup.js");
    const errors = [];
    const owner = document.querySelector('[data-testid="toolbar"]');
    // A definition that defers to native support never initializes.
    Object.defineProperty(document.body, "focusGroup", {
      configurable: true,
      value: { supports: () => true },
    });
    try {
      new FocusGroup(
        owner,
        {},
        { definition: { behavior: "toolbar" } },
      ).disconnect();
    } catch (error) {
      errors.push(`deferred: ${error.message}`);
    }
    Object.defineProperty(document.body, "focusGroup", {
      configurable: true,
      value: { supports: () => false },
    });
    const decorated = [];
    const fg = new FocusGroup(
      owner,
      {
        items: () => [],
        contains: () => false,
        first: () => null,
      },
      {
        definition: { behavior: "toolbar" },
        decorateOwner: (element, behavior) =>
          decorated.push([element, behavior]),
      },
    );
    try {
      fg.disconnect();
      fg.disconnect();
    } catch (error) {
      errors.push(`twice: ${error.message}`);
    }
    if (decorated.some(([element]) => !element)) {
      errors.push("decorateOwner received a null owner");
    }
    if (
      decorated.length !== 2 ||
      decorated[0][1] !== "toolbar" ||
      decorated[1][1] !== null
    ) {
      errors.push("Expected one decoration and one teardown");
    }
    return errors;
  });
  expect(errors).toEqual([]);
});
