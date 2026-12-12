// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Unit tests for the unstable Focusgroup V2 helpers in `src/v2/utils.js`. The
// V1 helpers in `src/utils.js` are covered by `src/utils.spec.js`.

import { expect, test } from "@playwright/test";

test.describe("parseV2Definition()", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/test.html");
  });

  function parse(page, attr) {
    return page.evaluate(async (attr) => {
      const { parseV2Definition } = await import("/src/v2/utils.js");
      const el = document.createElement("div");
      if (attr !== null) {
        el.setAttribute("focusgroup", attr);
      }
      return parseV2Definition(el);
    }, attr);
  }

  test("adds the V2 modifiers to V1 behaviors", async ({ page }) => {
    expect(await parse(page, "toolbar")).toEqual({
      behavior: "toolbar",
      wrap: false,
      axis: "inline",
      memory: true,
      itemcontrols: false,
      noitemcontrols: false,
    });
  });

  test("parses V2 defaults and noitemcontrols precedence", async ({ page }) => {
    expect(await parse(page, "feed")).toMatchObject({
      behavior: "feed",
      axis: "block",
      wrap: false,
      itemcontrols: true,
    });
    expect((await parse(page, "grid")).itemcontrols).toBe(true);
    expect((await parse(page, "toolbar itemcontrols")).itemcontrols).toBe(true);
    for (const attr of [
      "feed noitemcontrols",
      "grid itemcontrols noitemcontrols",
      "toolbar noitemcontrols itemcontrols",
    ]) {
      expect((await parse(page, attr)).itemcontrols).toBe(false);
    }
  });

  test("parses grid modifiers only for grids", async ({ page }) => {
    expect(await parse(page, "grid manual rowwrap colflow")).toMatchObject({
      behavior: "grid",
      manual: true,
      rowEdge: "wrap",
      colEdge: "flow",
    });
    expect(await parse(page, "grid wrap")).toMatchObject({
      manual: false,
      rowEdge: "wrap",
      colEdge: "wrap",
    });
    expect(await parse(page, "toolbar manual rowwrap")).not.toHaveProperty(
      "manual",
    );
  });

  test("V2 tokens force the polyfill unless native V2 is allowed", async ({
    page,
  }) => {
    const result = await page.evaluate(async () => {
      const { hasV2Tokens, parseV2Definition, shouldDeferToNativeV2 } =
        await import("/src/v2/utils.js");
      Object.defineProperty(document.body, "focusGroup", {
        configurable: true,
        value: { supports: () => true },
      });
      const check = (attr) => {
        const el = document.createElement("div");
        el.setAttribute("focusgroup", attr);
        const def = parseV2Definition(el);
        return { v2: hasV2Tokens(def), defer: shouldDeferToNativeV2(def) };
      };
      const attrs = ["toolbar", "feed", "grid", "toolbar noitemcontrols"];
      const forced = attrs.map(check);
      globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = true;
      try {
        return { forced, allowed: attrs.map(check) };
      } finally {
        delete globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__;
      }
    });
    expect(result.forced).toEqual([
      { v2: false, defer: true },
      { v2: true, defer: false },
      { v2: true, defer: false },
      { v2: true, defer: false },
    ]);
    expect(result.allowed.map(({ defer }) => defer)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
