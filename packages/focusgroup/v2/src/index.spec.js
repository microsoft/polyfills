// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { routeTestBuild } from "../tests/utils.js";

const root = resolve(import.meta.dirname, "../..");
const execute = promisify(execFile);

async function moduleGraph(entry, declarations = false, visited = new Set()) {
  const file = declarations ? entry.replace(/\.js$/, ".d.ts") : entry;
  if (visited.has(file)) {
    return visited;
  }
  visited.add(file);
  const source = await readFile(file, "utf8");
  const code = declarations
    ? source
    : source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  for (const match of code.matchAll(
    /(?:from\s*|import\s*\(\s*|import\s*)["'](\.[^"']+)["']/g,
  )) {
    await moduleGraph(resolve(dirname(file), match[1]), declarations, visited);
  }
  return visited;
}

test("stable runtime and declaration graphs never import V2", async () => {
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  for (const [name, entry] of Object.entries(pkg.exports)) {
    if (name.startsWith("./unstable-v2")) {
      continue;
    }
    for (const file of await moduleGraph(resolve(root, entry.default))) {
      expect(file).not.toContain("/v2/");
    }
    for (const file of await moduleGraph(resolve(root, entry.types), true)) {
      expect(file).not.toContain("/v2/");
    }
  }
});

test("every stable and V2 export resolves to its own API and declarations", async () => {
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  for (const [name, entry] of Object.entries(pkg.exports)) {
    const api = await import(pkg.name + name.slice(1));
    expect(Object.keys(api).sort()).toEqual([
      "FocusGroup",
      "polyfill",
      "polyfillBodyAndObserve",
      "supportsFocusGroup",
    ]);
    await readFile(resolve(root, entry.types), "utf8");
  }
  const stable = await import("@microsoft/focusgroup-polyfill");
  const v2 = await import("@microsoft/focusgroup-polyfill/unstable-v2");
  expect(v2.FocusGroup).not.toBe(stable.FocusGroup);

  for (const fixture of ["tsconfig.stable.json", "tsconfig.json"]) {
    await execute(
      "tsc",
      ["--project", resolve(root, "v2/tests/types", fixture)],
      { cwd: root },
    );
  }
});

for (const minified of [false, true]) {
  test(`V2 entrypoint handles feed, grid, and itemcontrols${minified ? " (minified)" : ""}`, async ({
    page,
  }, { project }) => {
    await routeTestBuild(page);
    await page.goto("/test.html");
    await page.setContent(`
      <div focusgroup="feed">
        <article tabindex="0" data-testid="one">One<button focusgroup="none" data-testid="action">Action</button></article>
        <article tabindex="0" data-testid="two">Two<button focusgroup="none">Action</button></article>
      </div>
      <table focusgroup="grid"><tbody>
        <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
        <tr><td tabindex="0">B1</td><td tabindex="0">B2</td></tr>
      </tbody></table>`);
    const variant = project.name.endsWith("Shadowless") ? "-shadowless" : "";
    await page.evaluate(
      async (specifier) => {
        Object.defineProperty(document.body, "focusGroup", {
          configurable: true,
          value: { supports: () => false },
        });
        const { polyfill } = await import(specifier);
        polyfill();
        await new Promise(requestAnimationFrame);
      },
      `/build/unstable-v2${variant}${minified ? ".min" : ""}.mjs`,
    );
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("two")).toBeFocused();
    await expect(page.getByTestId("action")).toHaveAttribute("tabindex", "-1");
    await page.getByTestId("a1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("a2")).toBeFocused();
  });
}
