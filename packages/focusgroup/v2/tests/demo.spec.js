// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { test } from "@playwright/test";
import { expect, pressTab } from "./utils.js";

test("demo exposes opt-in toolbar and opt-out feed examples", async ({ page }, {
  project,
}) => {
  await page.goto("/");
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const toolbar = page.locator('[focusgroup="toolbar itemcontrols"]');
  const tools = toolbar.locator(":scope > div");
  await tools.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tools.last()).toBeFocused();
  await pressTab(page, project);
  await expect(
    toolbar.getByRole("button", { name: "Align left", exact: true }),
  ).toBeFocused();
  const feed = page.locator('[focusgroup="feed noitemcontrols"]');
  await feed.locator(":scope > div").first().focus();
  await pressTab(page, project);
  await expect(
    feed.getByRole("button", { name: "Like first", exact: true }),
  ).toBeFocused();
});
