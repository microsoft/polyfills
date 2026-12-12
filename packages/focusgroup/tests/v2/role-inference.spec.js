// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { test } from "@playwright/test";
import { expect, setupPage } from "./utils.js";

test("feed items preserve button semantics while generic items infer article", async ({
  page,
}, { project }) => {
  await setupPage(
    page,
    project,
    `
      <div focusgroup="feed" data-testid="feed">
        <button data-testid="button">Button item</button>
        <div tabindex="0" data-testid="article">Generic item</div>
      </div>
    `,
  );

  await expect(page.getByTestId("button")).toHaveComputedRole("button");
  await expect(page.getByTestId("article")).toHaveComputedRole("article");

  await page
    .getByTestId("feed")
    .evaluate((element) => element.setAttribute("focusgroup", "tablist"));
  await expect(page.getByTestId("button")).toHaveComputedRole("tab");
  await page
    .getByTestId("feed")
    .evaluate((element) => element.setAttribute("focusgroup", "feed"));
  await expect(page.getByTestId("button")).toHaveComputedRole("button");
  await expect(page.getByTestId("article")).toHaveComputedRole("article");
});
