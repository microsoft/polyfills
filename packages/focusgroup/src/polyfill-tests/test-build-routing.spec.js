// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// `FOCUSGROUP_TEST_BUILD` replaces the working tree's build for every spec
// here, including those that navigate to `/test.html` themselves.

import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "./utils.js";

const specsDir = fileURLToPath(new URL("./", import.meta.url));

test("direct navigations load FOCUSGROUP_TEST_BUILD", async ({ page }) => {
  test.skip(
    !process.env.FOCUSGROUP_TEST_BUILD,
    "Set FOCUSGROUP_TEST_BUILD to a build directory",
  );
  const buildDir = process.env.FOCUSGROUP_TEST_BUILD;
  await page.goto("/test.html");
  const served = await page.evaluate(() =>
    fetch("/build/index.mjs").then((response) => response.text()),
  );
  expect(served).toBe(await readFile(join(buildDir, "index.mjs"), "utf8"));
});

test("every polyfill spec uses the routed test fixture", async () => {
  const unrouted = [];
  for (const file of await readdir(specsDir, { recursive: true })) {
    if (!file.endsWith(".spec.js")) {
      continue;
    }
    const source = await readFile(join(specsDir, file), "utf8");
    if (
      /import\s*\{[^}]*\btest\b[^}]*\}\s*from\s*"@playwright\/test"/.test(
        source,
      )
    ) {
      unrouted.push(relative(specsDir, join(specsDir, file)));
    }
  }
  expect(unrouted).toEqual([]);
});
