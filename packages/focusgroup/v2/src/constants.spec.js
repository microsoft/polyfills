// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/test.html");
});

test("itemcontrols defaults belong to behavior config, not behavior tokens", async ({
  page,
}) => {
  expect(
    await page.evaluate(async () => {
      const { BehaviorMap, BehaviorToken } = await import(
        "/v2/src/constants.js"
      );
      return {
        feed: BehaviorMap.feed.itemControls,
        grid: BehaviorMap.grid.itemControls,
        toolbar: BehaviorMap.toolbar.itemControls,
        modifierIsBehavior:
          Object.values(BehaviorToken).includes("itemcontrols") ||
          Object.values(BehaviorToken).includes("noitemcontrols"),
      };
    }),
  ).toEqual({
    feed: true,
    grid: true,
    toolbar: false,
    modifierIsBehavior: false,
  });
});
