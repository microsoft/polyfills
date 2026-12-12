// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Focusgroup V2 (`feed`, `grid`, `itemcontrols`, `noitemcontrols`) is opt-in
// through `@microsoft/focusgroup-polyfill/unstable-v2`. The stable entrypoint
// must leave V2 markup alone, and both entrypoints must share one page.

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildSpecifier,
  expect,
  pressTab,
  routeTestBuild,
  test,
} from "./utils.js";

const buildDir =
  process.env.FOCUSGROUP_TEST_BUILD ??
  fileURLToPath(new URL("../../../build/", import.meta.url));

/**
 * Loads `html`, stubs native focusgroup support, then calls `polyfill()` from
 * each entrypoint in order.
 *
 * Without native support (`native: false`) unknown behaviors stay tracked as
 * inert owners; with a native `focusGroup` they are handed to the browser.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} html
 * @param {string[]} specifiers
 * @param {{supports?: string[], allowNativeV2?: boolean, native?: boolean}} [options]
 */
async function polyfillWith(
  page,
  html,
  specifiers,
  { supports = [], allowNativeV2, native = true } = {},
) {
  await routeTestBuild(page);
  await page.goto("about:blank");
  await page.goto("/test.html");
  await page.setContent(html);
  await page.evaluate(
    async ({ specifiers, supports, allowNativeV2, native }) => {
      if (allowNativeV2 !== undefined) {
        globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = allowNativeV2;
      }
      if (native) {
        Object.defineProperty(document.body, "focusGroup", {
          configurable: true,
          value: { supports: (token) => supports.includes(token) },
        });
      } else {
        // `focusGroup` may be inherited from `HTMLElement.prototype` in
        // browsers with native support; mask it with an own property.
        Object.defineProperty(document.body, "focusGroup", {
          configurable: true,
          value: undefined,
        });
      }
      for (const specifier of specifiers) {
        const { polyfill } = await import(specifier);
        polyfill();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    },
    { specifiers, supports, allowNativeV2, native },
  );
}

/** Resolves after the polyfill's rAF-scheduled initialization. */
function frame(page) {
  return page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );
}

const V2_MARKUP = `
  <table focusgroup="grid" data-testid="grid"><tbody>
    <tr><td tabindex="0" data-testid="a1">A1</td><td tabindex="0" data-testid="a2">A2</td></tr>
    <tr><td tabindex="0" data-testid="b1">B1</td><td tabindex="0" data-testid="b2">B2</td></tr>
  </tbody></table>
  <div focusgroup="feed" data-testid="feed">
    <div tabindex="0" data-testid="one">One</div>
    <div tabindex="0" data-testid="two">Two</div>
  </div>
  <div focusgroup="toolbar itemcontrols" data-testid="controls">
    <div tabindex="0" data-testid="c1">C1
      <button focusgroup="none" data-testid="c1-action">Action</button>
    </div>
    <div tabindex="0" data-testid="c2">C2
      <button focusgroup="none" data-testid="c2-action">Action</button>
    </div>
  </div>
  <div focusgroup="toolbar" data-testid="toolbar">
    <button data-testid="t1">T1</button><button data-testid="t2">T2</button>
  </div>
  <button data-testid="after">After</button>`;

/** `V2_MARKUP` with an untabbable descendant in the first grid cell. */
const V2_MARKUP_WITH_SPAN = V2_MARKUP.replace(
  ">A1<",
  '>A1 <span tabindex="-1" data-testid="a1-span">!</span><',
);

/**
 * Asserts that `grid` and `feed` received no polyfill decoration. Without
 * native focusgroup support, which could navigate them itself, also asserts
 * that their inert owners leave focus and `tabindex` alone.
 *
 * @param {import('@playwright/test').Page} page
 * @param {boolean} native
 */
async function expectV2Untouched(page, native) {
  for (const id of ["grid", "feed"]) {
    await expect(page.getByTestId(id)).not.toHaveAttribute("role");
    await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-ir");
  }
  for (const id of ["a1", "a2", "b1", "b2", "one", "two"]) {
    await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-item");
    await expect(page.getByTestId(id)).not.toHaveAttribute("role");
    await expect(page.getByTestId(id)).toHaveAttribute("tabindex", "0");
  }
  if (native) {
    return;
  }
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a1")).toBeFocused();
  // Focusing an untabbable descendant does not move the tab stop to it.
  await page.getByTestId("a1-span").focus();
  await expect(page.getByTestId("a1")).toHaveAttribute("tabindex", "0");
  await expect(page.getByTestId("a1-span")).toHaveAttribute("tabindex", "-1");
  await page.getByTestId("one").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("one")).toBeFocused();
}

/** Asserts that `grid`, `feed` and `itemcontrols` are polyfilled. */
async function expectV2Polyfilled(page) {
  await expect(page.getByTestId("a1")).toHaveAttribute("data-fg-item");
  await expect(page.getByTestId("a2")).toHaveAttribute("tabindex", "-1");
  await expect(page.getByTestId("feed")).toHaveComputedRole("feed");
  await expect(page.getByTestId("one")).toHaveComputedRole("article");
  await page.getByTestId("a1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("a2")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("b2")).toBeFocused();
  await page.getByTestId("one").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("two")).toBeFocused();
  await page.getByTestId("c1").focus();
  await expect(page.getByTestId("c2-action")).toHaveAttribute("tabindex", "-1");
}

/**
 * An owner with two items that each contain an opted-out control.
 * @param {string} focusgroup
 * @param {string} [tag] - The second item's tag name.
 */
function controlsMarkup(focusgroup, tag = "div") {
  return `<section data-testid="host"><div focusgroup="${focusgroup}" data-testid="owner">
    <div tabindex="0" data-testid="c1">C1
      <button focusgroup="none" data-testid="c1-action">Action</button>
    </div>
    <${tag} tabindex="0" data-testid="c2">C2
      <button focusgroup="none" data-testid="c2-action">Action</button>
    </${tag}>
  </div></section>`;
}

/**
 * Which entrypoint's `FocusGroup` polyfills the element with `testId`:
 * `"v2"`, `"v1"`, or `""` when it is not polyfilled.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').FullProject} project
 * @param {string} testId
 */
function groupKind(page, project, testId) {
  return page.evaluate(
    async ({ v1, v2, testId }) => {
      const V1 = (await import(v1)).FocusGroup;
      const V2 = (await import(v2)).FocusGroup;
      const group = globalThis.__FOCUSGROUP_POLYFILL__.m?.get(
        document.querySelector(`[data-testid="${testId}"]`),
      );
      return group instanceof V2 ? "v2" : group instanceof V1 ? "v1" : "";
    },
    {
      v1: buildSpecifier(project),
      v2: buildSpecifier(project, { unstableV2: true }),
      testId,
    },
  );
}

/**
 * Defines `globalThis.__collection(owner, extra)` in the page: a minimal
 * model-backed collection over `owner`'s children.
 *
 * @param {import('@playwright/test').Page} page
 */
function defineModelCollection(page) {
  return page.evaluate(() => {
    globalThis.__collection = (owner, extra = {}) => {
      const items = [...owner.children];
      return {
        items: () => items.map((element) => ({ element })),
        first: () => items[0],
        last: () => items.at(-1),
        next: (item) => items[items.indexOf(item) + 1] ?? null,
        previous: (item) => items[items.indexOf(item) - 1] ?? null,
        contains: (element) => items.includes(element),
        ...extra,
      };
    };
  });
}

for (const minified of [false, true]) {
  const suffix = minified ? " (minified)" : "";

  for (const native of [true, false]) {
    test(`stable entrypoint leaves grid and feed unpolyfilled${native ? "" : " without native focusgroup"}${suffix}`, async ({
      page,
    }, { project }) => {
      await polyfillWith(
        page,
        V2_MARKUP_WITH_SPAN,
        [buildSpecifier(project, { minified })],
        { native },
      );
      // The stable entrypoint did run: its V1 toolbar is polyfilled.
      await expect(page.getByTestId("t1")).toHaveAttribute("data-fg-item");
      await expect(page.getByTestId("t2")).toHaveAttribute("tabindex", "-1");
      await expectV2Untouched(page, native);
    });
  }

  test(`stable entrypoint ignores itemcontrols modifiers${suffix}`, async ({
    page,
  }, { project }) => {
    await polyfillWith(page, V2_MARKUP, [
      buildSpecifier(project, { minified }),
    ]);
    await expect(page.getByTestId("controls")).toHaveComputedRole("toolbar");
    await expect(page.getByTestId("c2")).toHaveAttribute("data-fg-item");
    await page.getByTestId("c1").focus();
    // No item controls filtering: inactive items' controls keep their stop.
    await expect(page.getByTestId("c2-action")).not.toHaveAttribute("tabindex");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("c2")).toBeFocused();
    await page.getByTestId("c1").focus();
    const visited = [];
    for (let i = 0; i < 4; i++) {
      await pressTab(page, project);
      visited.push(
        await page.evaluate(() => document.activeElement?.dataset.testid),
      );
    }
    expect(visited).toContain("c1-action");
    expect(visited).toContain("c2-action");
  });

  test(`stable entrypoint defers toolbar itemcontrols to native toolbar${suffix}`, async ({
    page,
  }, { project }) => {
    await polyfillWith(
      page,
      V2_MARKUP,
      [buildSpecifier(project, { minified })],
      { supports: ["toolbar"] },
    );
    for (const id of ["c1", "c2", "t1", "t2"]) {
      await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-item");
    }
    expect(
      await page.evaluate(
        () => globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__,
      ),
    ).toBeUndefined();
  });

  test(`unstable V2 entrypoint polyfills grid, feed and itemcontrols${suffix}`, async ({
    page,
  }, { project }) => {
    await polyfillWith(page, V2_MARKUP, [
      buildSpecifier(project, { unstableV2: true, minified }),
    ]);
    await expect(page.getByTestId("t2")).toHaveAttribute("tabindex", "-1");
    await expectV2Polyfilled(page);
  });

  for (const allowNativeV2 of [false, true]) {
    test(`unstable V2 entrypoint ${allowNativeV2 ? "defers to" : "overrides"} native V2 support${allowNativeV2 ? " when allowed" : ""}${suffix}`, async ({
      page,
    }, { project }) => {
      await polyfillWith(
        page,
        V2_MARKUP,
        [buildSpecifier(project, { unstableV2: true, minified })],
        {
          supports: [
            "toolbar",
            "feed",
            "grid",
            "itemcontrols",
            "noitemcontrols",
          ],
          allowNativeV2,
        },
      );
      // V1 owners always defer to native support.
      await expect(page.getByTestId("t1")).not.toHaveAttribute("data-fg-item");
      for (const id of ["a1", "one", "c1"]) {
        if (allowNativeV2) {
          await expect(page.getByTestId(id)).not.toHaveAttribute(
            "data-fg-item",
          );
        } else {
          await expect(page.getByTestId(id)).toHaveAttribute("data-fg-item");
        }
      }
    });
  }
}

for (const native of [false, true]) {
  for (const behavior of ["grid", "feed"]) {
    test(`stable entrypoint tears down a toolbar that switches to ${behavior}${native ? " with native focusgroup" : ""}`, async ({
      page,
    }, { project }) => {
      await polyfillWith(
        page,
        `<div focusgroup="toolbar" data-testid="owner">
          <button data-testid="one">One</button><button data-testid="two">Two</button>
        </div>`,
        [buildSpecifier(project)],
        { native },
      );
      const owner = page.getByTestId("owner");
      await expect(owner).toHaveAttribute("role", "toolbar");
      await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
      await owner.evaluate(
        (el, behavior) => el.setAttribute("focusgroup", behavior),
        behavior,
      );
      await expect(owner).not.toHaveAttribute("role");
      for (const id of ["one", "two"]) {
        await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-item");
        await expect(page.getByTestId(id)).not.toHaveAttribute("tabindex");
      }
      await page.getByTestId("one").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("one")).toBeFocused();
      if (!native) {
        // Without native support the owner stays tracked, like any other
        // unknown behavior, and comes back when it is valid again.
        await owner.evaluate((el) => el.setAttribute("focusgroup", "toolbar"));
        await expect(owner).toHaveAttribute("role", "toolbar");
        await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
      }
    });
  }
}

test("stable entrypoint forgets the remembered item of a toolbar native support took over", async ({
  page,
}, { project }) => {
  await polyfillWith(
    page,
    `<button data-testid="before">Before</button>
    <div focusgroup="toolbar" data-testid="owner">
      <button data-testid="one">One</button><button data-testid="two">Two</button>
    </div>`,
    [buildSpecifier(project)],
    { supports: ["radiogroup"] },
  );
  await page.getByTestId("one").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("two")).toBeFocused();
  await page.getByTestId("before").focus();
  expect(
    await page.evaluate(async (v1) => {
      const stable = await import(v1);
      const owner = document.querySelector('[data-testid="owner"]');
      owner.setAttribute("focusgroup", "radiogroup");
      // Queued before the toolbar's own observer hands it to native support.
      const handedOver = new Promise((resolve) =>
        queueMicrotask(() => {
          const tracked = globalThis.__FOCUSGROUP_POLYFILL__.m.has(owner);
          owner.setAttribute("focusgroup", "toolbar");
          stable.polyfill(owner);
          resolve(!tracked);
        }),
      );
      return handedOver;
    }, buildSpecifier(project)),
  ).toBe(true);
  await frame(page);
  await expect(page.getByTestId("owner")).toHaveAttribute("role", "toolbar");
  await expect(page.getByTestId("one")).toHaveAttribute("tabindex", "0");
  await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
  await pressTab(page, project);
  await expect(page.getByTestId("one")).toBeFocused();
});

test("stable model-backed collections flush pending records while navigating", async ({
  page,
}, { project }) => {
  await polyfillWith(
    page,
    `<div data-testid="owner">
      <button data-testid="one">One</button><button data-testid="two">Two</button>
    </div>`,
    [],
    { native: false },
  );
  await defineModelCollection(page);
  await page.evaluate(async (v1) => {
    const { FocusGroup } = await import(v1);
    const owner = document.querySelector('[data-testid="owner"]');
    // Author records pending when the group writes must be taken by flush().
    const observer = new MutationObserver(() => {});
    observer.observe(owner, { attributes: true, subtree: true });
    globalThis.__flushed = [];
    new FocusGroup(
      owner,
      globalThis.__collection(owner, {
        flush: () =>
          globalThis.__flushed.push(
            ...observer
              .takeRecords()
              .filter((record) => record.attributeName === "data-author")
              .map((record) => record.target.dataset.testid),
          ),
      }),
      { definition: { behavior: "toolbar" } },
    );
    // An author focus handler writes while the group moves focus, leaving a
    // pending record when the group applies the transition.
    owner.addEventListener(
      "focus",
      (event) => {
        event.target.dataset.author = "focused";
      },
      { capture: true },
    );
  }, buildSpecifier(project));
  await page.getByTestId("one").focus();
  await page.evaluate(() => {
    globalThis.__flushed = [];
  });
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("two")).toBeFocused();
  expect(await page.evaluate(() => globalThis.__flushed)).toEqual(["two"]);
});

for (const unstableV2 of [false, true]) {
  // A definition without a behavior only sets modifiers; it is not inert.
  for (const definition of [undefined, { axis: "inline", wrap: true }]) {
    test(`${unstableV2 ? "unstable V2" : "stable"} FocusGroup navigates ${definition ? "with a modifier-only definition" : "without options"}`, async ({
      page,
    }, { project }) => {
      await polyfillWith(
        page,
        `<div data-testid="owner">
          <button data-testid="one">One</button><button data-testid="two">Two</button>
        </div>`,
        [],
        { native: false },
      );
      await defineModelCollection(page);
      await page.evaluate(
        async ({ specifier, definition }) => {
          const { FocusGroup } = await import(specifier);
          const owner = document.querySelector('[data-testid="owner"]');
          new FocusGroup(
            owner,
            globalThis.__collection(owner),
            definition && { definition },
          );
        },
        { specifier: buildSpecifier(project, { unstableV2 }), definition },
      );
      await page.getByTestId("one").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("two")).toBeFocused();
      if (definition) {
        await page.keyboard.press("ArrowRight");
        await expect(page.getByTestId("one")).toBeFocused();
      }
    });
  }
}

test("stable entrypoint keeps toolbar itemcontrols a plain toolbar after a change", async ({
  page,
}, { project }) => {
  await polyfillWith(page, V2_MARKUP, [buildSpecifier(project)]);
  await page
    .getByTestId("toolbar")
    .evaluate((el) => el.setAttribute("focusgroup", "toolbar itemcontrols"));
  await page
    .getByTestId("controls")
    .evaluate((el) => el.setAttribute("focusgroup", "toolbar noitemcontrols"));
  await frame(page);
  await expect(page.getByTestId("t2")).toHaveAttribute("tabindex", "-1");
  await page.getByTestId("t1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("t2")).toBeFocused();
  await page
    .getByTestId("controls")
    .evaluate((el) => el.setAttribute("focusgroup", "toolbar itemcontrols"));
  await frame(page);
  await page.getByTestId("c1").focus();
  await expect(page.getByTestId("c2-action")).not.toHaveAttribute("tabindex");
});

test("stable entrypoint keeps inert owners from moving focus or tab stops", async ({
  page,
}, { project }) => {
  await polyfillWith(
    page,
    `<table focusgroup="toolbar" data-testid="owner"><tbody><tr>
      <td tabindex="0" data-testid="one">One</td>
      <td tabindex="0" data-testid="two">Two
        <span tabindex="-1" data-testid="inner">Inner</span>
      </td>
    </tr></tbody></table>
    <button data-testid="after">After</button>`,
    [buildSpecifier(project)],
    { native: false },
  );
  const owner = page.getByTestId("owner");
  await page.getByTestId("one").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("two")).toBeFocused();
  await page.getByTestId("after").focus();
  // The stable entrypoint does not know `grid`: the owner becomes inert.
  await owner.evaluate((el) => el.setAttribute("focusgroup", "grid"));
  await expect(page.getByTestId("two")).not.toHaveAttribute("data-fg-item");
  await page.evaluate(() => {
    globalThis.__prevented = [];
    document.addEventListener("keydown", (evt) =>
      globalThis.__prevented.push(evt.defaultPrevented),
    );
  });
  await page.getByTestId("one").focus();
  await page.getByTestId("inner").focus();
  for (const key of ["ArrowLeft", "Home", "End"]) {
    await page.keyboard.press(key);
    await expect(page.getByTestId("inner")).toBeFocused();
  }
  await page.getByTestId("after").focus();
  for (const [id, tabindex] of [
    ["one", "0"],
    ["two", "0"],
    ["inner", "-1"],
  ]) {
    await expect(page.getByTestId(id)).toHaveAttribute("tabindex", tabindex);
  }
  expect(await page.evaluate(() => globalThis.__prevented)).toEqual([
    false,
    false,
    false,
  ]);
  // Focus moves while inert leave the remembered item alone.
  await owner.evaluate((el) => el.setAttribute("focusgroup", "toolbar"));
  await expect(page.getByTestId("one")).toHaveAttribute("tabindex", "-1");
  await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "0");
});

test.describe("stable and unstable V2 entrypoints on one page", () => {
  for (const native of [false, true]) {
    test(`V2 polyfill() upgrades V1 owners that use V2 features${native ? " with native focusgroup" : ""}`, async ({
      page,
    }, { project }) => {
      const v1 = buildSpecifier(project);
      const v2 = buildSpecifier(project, { unstableV2: true });
      await polyfillWith(page, V2_MARKUP, [v1], { native });
      // Without native support, V1 tracks `grid` and `feed` as inert owners
      // that V2 replaces; with it, V1 hands them to the browser.
      const before = await page.evaluate(() => {
        const state = globalThis.__FOCUSGROUP_POLYFILL__;
        const toolbar = document.querySelector('[data-testid="toolbar"]');
        globalThis.__toolbarGroup = state.m.get(toolbar);
        const untracked = ["grid", "feed"].filter(
          (id) => !state.m.has(document.querySelector(`[data-testid="${id}"]`)),
        );
        return state.m.size + untracked.length;
      });
      await page.evaluate(async (v2) => {
        const { polyfill } = await import(v2);
        polyfill();
      }, v2);
      await frame(page);
      await expectV2Polyfilled(page);
      expect(
        await page.evaluate(
          async ({ v1, v2 }) => {
            const V1 = (await import(v1)).FocusGroup;
            const V2 = (await import(v2)).FocusGroup;
            const state = globalThis.__FOCUSGROUP_POLYFILL__;
            const kind = (id) => {
              const group = state.m.get(
                document.querySelector(`[data-testid="${id}"]`),
              );
              return group instanceof V2
                ? "v2"
                : group instanceof V1
                  ? "v1"
                  : "";
            };
            const toolbar = document.querySelector('[data-testid="toolbar"]');
            return {
              owners: state.m.size,
              grid: kind("grid"),
              feed: kind("feed"),
              controls: kind("controls"),
              toolbar: kind("toolbar"),
              toolbarKept: state.m.get(toolbar) === globalThis.__toolbarGroup,
            };
          },
          { v1, v2 },
        ),
      ).toEqual({
        owners: before,
        grid: "v2",
        feed: "v2",
        controls: "v2",
        toolbar: "v1",
        toolbarKept: true,
      });
    });
  }

  test("V1 polyfill() leaves V2 owners alone", async ({ page }, {
    project,
  }) => {
    const v1 = buildSpecifier(project);
    const v2 = buildSpecifier(project, { unstableV2: true });
    await polyfillWith(page, V2_MARKUP, [v2]);
    await page.evaluate(async (v1) => {
      const state = globalThis.__FOCUSGROUP_POLYFILL__;
      globalThis.__groups = new Map(state.m);
      const { polyfill } = await import(v1);
      polyfill();
    }, v1);
    await frame(page);
    expect(
      await page.evaluate(() => {
        const state = globalThis.__FOCUSGROUP_POLYFILL__;
        return (
          state.m.size === globalThis.__groups.size &&
          [...globalThis.__groups].every(
            ([owner, group]) => state.m.get(owner) === group,
          )
        );
      }),
    ).toBe(true);
    await expectV2Polyfilled(page);
  });

  for (const order of ["v1-first", "v2-first"]) {
    test(`${order}: polyfillBodyAndObserve() keeps V2 observing the body`, async ({
      page,
    }, { project }) => {
      const v1 = buildSpecifier(project);
      const v2 = buildSpecifier(project, { unstableV2: true });
      await polyfillWith(
        page,
        `<div focusgroup="feed" data-testid="feed">
          <div tabindex="0" data-testid="one">One</div>
          <div tabindex="0" data-testid="two">Two</div>
        </div>`,
        [],
        { native: false },
      );
      const levels = await page.evaluate(
        async (specifiers) => {
          for (const specifier of specifiers) {
            (await import(specifier)).polyfillBodyAndObserve();
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          const state = globalThis.__FOCUSGROUP_POLYFILL__;
          return [state.v.get(state.g), state.v.get(state.r)];
        },
        order === "v1-first" ? [v1, v2] : [v2, v1],
      );
      // V2 takes over the V1 observers, and V1 never takes them back.
      expect(levels).toEqual([2, 2]);
      expect(await groupKind(page, project, "feed")).toBe("v2");
      await page.getByTestId("one").focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("two")).toBeFocused();
      await page.evaluate(() => {
        document.body.insertAdjacentHTML(
          "beforeend",
          `<div focusgroup="grid manual" data-testid="added">
            <div focusgrouprow><button data-testid="x1">X1</button><button data-testid="x2">X2</button></div>
          </div>`,
        );
      });
      await expect(page.getByTestId("x1")).toHaveAttribute("data-fg-item");
      await page.getByTestId("x1").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("x2")).toBeFocused();
    });
  }

  test("V2 takes over a V1 body observer", async ({ page }, { project }) => {
    await polyfillWith(
      page,
      `<section data-testid="host">
        <div focusgroup="feed" data-testid="feed">
          <div tabindex="0" data-testid="one">One</div>
          <div tabindex="0" data-testid="two">Two</div>
        </div>
        <div focusgroup="toolbar" data-testid="toolbar">
          <button data-testid="t1">T1</button><button data-testid="t2">T2</button>
        </div>
      </section>`,
      [],
      { native: false },
    );
    await page.evaluate(
      async ({ v1, v2 }) => {
        (await import(v1)).polyfillBodyAndObserve();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        (await import(v2)).polyfill(
          document.querySelector('[data-testid="feed"]'),
        );
        await new Promise((resolve) => requestAnimationFrame(resolve));
      },
      {
        v1: buildSpecifier(project),
        v2: buildSpecifier(project, { unstableV2: true }),
      },
    );
    expect(await groupKind(page, project, "feed")).toBe("v2");
    expect(await groupKind(page, project, "toolbar")).toBe("v1");

    // Detached and reinserted owners are restored with V2 support.
    await page.evaluate(async () => {
      const host = document.querySelector('[data-testid="host"]');
      const owners = [...host.children];
      host.replaceChildren();
      await new Promise((resolve) => setTimeout(resolve, 0));
      host.append(...owners);
    });
    await frame(page);
    expect(await groupKind(page, project, "feed")).toBe("v2");
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("two")).toBeFocused();
    await page.getByTestId("t1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("t2")).toBeFocused();

    // Added V2 owners are polyfilled too.
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div focusgroup="feed" data-testid="other">
          <div tabindex="0" data-testid="other-one">One</div>
          <div tabindex="0" data-testid="other-two">Two</div>
        </div>`,
      );
    });
    await expect(page.getByTestId("other")).toHaveComputedRole("feed");
    await page.getByTestId("other-one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("other-two")).toBeFocused();
  });

  test("a V1 toolbar nested in a V2 feed shares item controls state", async ({
    page,
  }, { project }) => {
    await routeTestBuild(page);
    await page.goto("/test.html");
    await page.setContent(
      `<div focusgroup="feed" data-testid="feed">
        <article tabindex="0" data-testid="one">One</article>
        <article tabindex="0" data-testid="two">Two
          <div focusgroup="toolbar" data-testid="toolbar">
            <button data-testid="like">Like</button>
            <button data-testid="share">Share</button>
          </div>
        </article>
      </div>
      <button data-testid="after">After</button>`,
    );
    await page.evaluate(
      async ({ v1, v2 }) => {
        Object.defineProperty(document.body, "focusGroup", {
          configurable: true,
          value: { supports: () => false },
        });
        (await import(v1)).polyfill(
          document.querySelector('[data-testid="toolbar"]'),
        );
        await new Promise((resolve) => requestAnimationFrame(resolve));
        (await import(v2)).polyfill(
          document.querySelector('[data-testid="feed"]'),
        );
        await new Promise((resolve) => requestAnimationFrame(resolve));
      },
      {
        v1: buildSpecifier(project),
        v2: buildSpecifier(project, { unstableV2: true }),
      },
    );
    expect(
      await page.evaluate(
        async (v2) => {
          const { FocusGroup } = await import(v2);
          const state = globalThis.__FOCUSGROUP_POLYFILL__;
          return (
            state.m.get(
              document.querySelector('[data-testid="toolbar"]'),
            ) instanceof FocusGroup
          );
        },
        buildSpecifier(project, { unstableV2: true }),
      ),
    ).toBe(false);

    // The feed suppresses the V1 toolbar's tab stop while its item is
    // inactive, and restores it when the item becomes active.
    await page.getByTestId("one").focus();
    await expect(page.getByTestId("like")).toHaveAttribute("tabindex", "-1");
    await pressTab(page, project);
    await expect(page.getByTestId("after")).toBeFocused();
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("two")).toBeFocused();
    await pressTab(page, project);
    await expect(page.getByTestId("like")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("share")).toBeFocused();
    await page.getByTestId("one").focus();
    await expect(page.getByTestId("share")).toHaveAttribute("tabindex", "-1");
    await expect(page.getByTestId("like")).toHaveAttribute("tabindex", "-1");
  });

  test("V2 polyfill() claims a live V1 toolbar that later uses item controls", async ({
    page,
  }, { project }) => {
    await polyfillWith(
      page,
      controlsMarkup("toolbar"),
      [buildSpecifier(project)],
      { native: false },
    );
    expect(await groupKind(page, project, "owner")).toBe("v1");
    await page.evaluate(
      async (v2) =>
        (await import(v2)).polyfill(
          document.querySelector('[data-testid="owner"]'),
        ),
      buildSpecifier(project, { unstableV2: true }),
    );
    await frame(page);
    // A plain toolbar keeps its V1 instance...
    expect(await groupKind(page, project, "owner")).toBe("v1");
    await page
      .getByTestId("owner")
      .evaluate((el) => el.setAttribute("focusgroup", "toolbar itemcontrols"));
    await frame(page);
    await frame(page);
    // ...until it uses V2 features.
    expect(await groupKind(page, project, "owner")).toBe("v2");
    await page.getByTestId("c1").focus();
    await expect(page.getByTestId("c2-action")).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });

  test("V2 upgrades a pending V1 owner that gains item controls before its frame", async ({
    page,
  }, { project }) => {
    await polyfillWith(page, controlsMarkup("toolbar"), [], { native: false });
    await page.evaluate(
      async ({ v1, v2 }) => {
        const stable = await import(v1);
        const unstable = await import(v2);
        stable.polyfill();
        // A plain toolbar: V2 leaves V1's pending reservation in place.
        unstable.polyfill();
        document
          .querySelector('[data-testid="owner"]')
          .setAttribute("focusgroup", "toolbar itemcontrols");
      },
      {
        v1: buildSpecifier(project),
        v2: buildSpecifier(project, { unstableV2: true }),
      },
    );
    await frame(page);
    await frame(page);
    expect(await groupKind(page, project, "owner")).toBe("v2");
    await page.getByTestId("c1").focus();
    await expect(page.getByTestId("c2-action")).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });

  test("V2 keeps the remembered item of a V1 owner it takes over", async ({
    page,
  }, { project }) => {
    await polyfillWith(
      page,
      `${controlsMarkup("toolbar itemcontrols")}<button data-testid="after">After</button>`,
      [buildSpecifier(project)],
      { native: false },
    );
    expect(await groupKind(page, project, "owner")).toBe("v1");
    await page.getByTestId("c1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("c2")).toBeFocused();
    await page.getByTestId("after").focus();
    await page.evaluate(
      async (v2) => (await import(v2)).polyfill(),
      buildSpecifier(project, { unstableV2: true }),
    );
    await frame(page);
    expect(await groupKind(page, project, "owner")).toBe("v2");
    await expect(page.getByTestId("c1")).toHaveAttribute("tabindex", "-1");
    await expect(page.getByTestId("c2")).toHaveAttribute("tabindex", "0");
    await pressTab(page, project, true);
    await expect(page.getByTestId("c2")).toBeFocused();
  });

  const toolbarMarkup = `<div focusgroup="toolbar" data-testid="owner">
      <div tabindex="0" data-testid="one">One</div>
      <div tabindex="0" data-testid="two">Two</div>
    </div>
    <button data-testid="after">After</button>`;

  test("V2 takes over a V1 toolbar that V1 hands to native support as a feed", async ({
    page,
  }, { project }) => {
    await polyfillWith(
      page,
      toolbarMarkup,
      [buildSpecifier(project), buildSpecifier(project, { unstableV2: true })],
      { native: true, supports: [] },
    );
    expect(await groupKind(page, project, "owner")).toBe("v1");
    // V1's owner observer runs first and hands its unknown `feed` to native.
    await page
      .getByTestId("owner")
      .evaluate((el) => el.setAttribute("focusgroup", "feed"));
    await frame(page);
    expect(await groupKind(page, project, "owner")).toBe("v2");
    await expect(page.getByTestId("owner")).toHaveComputedRole("feed");
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("two")).toBeFocused();
  });

  test("V2 keeps the remembered item of a V1 toolbar that becomes a feed", async ({
    page,
  }, { project }) => {
    await polyfillWith(
      page,
      toolbarMarkup,
      [buildSpecifier(project), buildSpecifier(project, { unstableV2: true })],
      { native: false },
    );
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("two")).toBeFocused();
    await page.getByTestId("after").focus();
    // V1's owner observer runs first and makes its unknown `feed` inert.
    await page
      .getByTestId("owner")
      .evaluate((el) => el.setAttribute("focusgroup", "feed"));
    await frame(page);
    expect(await groupKind(page, project, "owner")).toBe("v2");
    await expect(page.getByTestId("one")).toHaveAttribute("tabindex", "-1");
    await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "0");
  });

  test("V2 shadowless restores its detached feed beside full V1", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    await polyfillWith(
      page,
      `<section data-testid="host"><div focusgroup="feed" data-testid="feed">
        <div tabindex="0" data-testid="one">One</div>
        <div tabindex="0" data-testid="two">Two</div>
      </div></section>`,
      ["/build/index.mjs", "/build/unstable-v2-shadowless.mjs"],
      { native: false },
    );
    await page.evaluate(async () => {
      const feed = document.querySelector('[data-testid="feed"]');
      feed.remove();
      // Both removal observers run; V1's first.
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.querySelector('[data-testid="host"]').append(feed);
    });
    await frame(page);
    expect(
      await page.evaluate(async () => {
        const { FocusGroup } = await import(
          "/build/unstable-v2-shadowless.mjs"
        );
        return (
          globalThis.__FOCUSGROUP_POLYFILL__.m.get(
            document.querySelector('[data-testid="feed"]'),
          ) instanceof FocusGroup
        );
      }),
    ).toBe(true);
    await expect(page.getByTestId("feed")).toHaveComputedRole("feed");
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("two")).toBeFocused();
  });

  test("V2 shadowless restores its feed changed while detached beside full V1", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    await polyfillWith(
      page,
      `<section data-testid="host"><div focusgroup="feed" data-testid="feed">
        <div tabindex="0" data-testid="one">One</div>
        <div tabindex="0" data-testid="two">Two</div>
      </div></section>`,
      ["/build/index.mjs", "/build/unstable-v2-shadowless.mjs"],
      { native: false },
    );
    await page.evaluate(async () => {
      const feed = document.querySelector('[data-testid="feed"]');
      feed.remove();
      // Delivered to V2's owner observer after V1's removal observer swept
      // the feed.
      feed.setAttribute("focusgroup", "feed wrap");
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.querySelector('[data-testid="host"]').append(feed);
    });
    await frame(page);
    expect(
      await page.evaluate(async () => {
        const { FocusGroup } = await import(
          "/build/unstable-v2-shadowless.mjs"
        );
        return (
          globalThis.__FOCUSGROUP_POLYFILL__.m.get(
            document.querySelector('[data-testid="feed"]'),
          ) instanceof FocusGroup
        );
      }),
    ).toBe(true);
    await expect(page.getByTestId("feed")).toHaveComputedRole("feed");
    await page.getByTestId("two").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("one")).toBeFocused();
  });

  test("V2 restores a V1 owner detached before it took over", async ({ page }, {
    project,
  }) => {
    await polyfillWith(
      page,
      `<section data-testid="host">
        <div focusgroup="toolbar" data-testid="toolbar">
          <button data-testid="t1">T1</button><button data-testid="t2">T2</button>
        </div>
      </section>`,
      [],
      { native: false },
    );
    await page.evaluate(
      async ({ v1, v2 }) => {
        (await import(v1)).polyfill();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const toolbar = document.querySelector('[data-testid="toolbar"]');
        toolbar.remove();
        // V1's removal observer tears the detached owner down.
        await new Promise((resolve) => setTimeout(resolve, 0));
        (await import(v2)).polyfill();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        document.querySelector('[data-testid="host"]').append(toolbar);
      },
      {
        v1: buildSpecifier(project),
        v2: buildSpecifier(project, { unstableV2: true }),
      },
    );
    await frame(page);
    await expect(page.getByTestId("t2")).toHaveAttribute("tabindex", "-1");
    await page.getByTestId("t1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("t2")).toBeFocused();
  });

  test("V2 shadowless keeps full V1 body observers watching shadow roots @shadow", async ({
    page,
  }) => {
    await polyfillWith(page, `<div data-testid="host"></div>`, [], {
      native: false,
    });
    const kept = await page.evaluate(async () => {
      (await import("/build/index.mjs")).polyfillBodyAndObserve();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const state = globalThis.__FOCUSGROUP_POLYFILL__;
      const observers = [state.g, state.r];
      (
        await import("/build/unstable-v2-shadowless.mjs")
      ).polyfillBodyAndObserve();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      // A shadow root attached and rendered into afterwards.
      const root = document
        .querySelector('[data-testid="host"]')
        .attachShadow({ mode: "open" });
      root.innerHTML = `<div focusgroup="toolbar">
        <button data-testid="s1">S1</button><button data-testid="s2">S2</button>
      </div>`;
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div focusgroup="feed" data-testid="feed">
          <div tabindex="0">One</div><div tabindex="0">Two</div>
        </div>`,
      );
      return state.g === observers[0] && state.r === observers[1];
    });
    await expect(page.getByTestId("s2")).toHaveAttribute("tabindex", "-1");
    await page.getByTestId("s1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("s2")).toBeFocused();
    // V2 still polyfills owners added to the light DOM.
    await expect(page.getByTestId("feed")).toHaveComputedRole("feed");
    // The V1 observers stay installed, so a full V2 bundle can still take
    // them over.
    expect(kept).toBe(true);
    expect(
      await page.evaluate(async () => {
        await import("/build/unstable-v2.mjs");
        const state = globalThis.__FOCUSGROUP_POLYFILL__;
        return [
          state.v.get(state.g),
          state.v.get(state.r),
          state.g instanceof MutationObserver,
        ];
      }),
    ).toEqual([2, 2, false]);
  });

  test("V2 polyfill() replaces many V1 owners in one batch", async ({ page }, {
    project,
  }) => {
    const count = 200;
    await polyfillWith(
      page,
      Array.from(
        { length: count },
        (_, i) =>
          `<div focusgroup="toolbar itemcontrols"><button>A${i}</button><button>B${i}</button></div>`,
      ).join(""),
      [buildSpecifier(project)],
      { native: false },
    );
    const result = await page.evaluate(
      async (v2) => {
        const { FocusGroup, polyfill } = await import(v2);
        const state = globalThis.__FOCUSGROUP_POLYFILL__;
        let captures = 0;
        for (const observer of state.p) {
          const capture = observer.capture;
          observer.capture = function (...args) {
            captures++;
            return capture.apply(this, args);
          };
        }
        const observers = state.p.size;
        polyfill();
        const teardown = captures;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return {
          observers,
          teardown,
          upgraded: [...state.m.values()].filter(
            (group) => group instanceof FocusGroup,
          ).length,
        };
      },
      buildSpecifier(project, { unstableV2: true }),
    );
    expect(result.observers).toBeGreaterThanOrEqual(count);
    expect(result.upgraded).toBe(count);
    // One batch captures each observer when it opens and closes; one batch
    // per owner would capture every remaining observer per owner (~count²).
    expect(result.teardown).toBeLessThanOrEqual(3 * result.observers);
  });

  test("V2 keeps managing a closed shadow root V1 found first @shadow", async ({
    page,
  }, { project }) => {
    await polyfillWith(page, `<div data-testid="host"></div>`, [], {
      native: false,
    });
    await page.evaluate(
      async ({ v1, v2 }) => {
        (await import(v1)).polyfillBodyAndObserve();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        // Only V1's observer, which saw it attached, can find this root.
        globalThis.__root = document
          .querySelector('[data-testid="host"]')
          .attachShadow({ mode: "closed" });
        (await import(v2)).polyfillBodyAndObserve();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        globalThis.__root.innerHTML = `<div focusgroup="toolbar">
            <button id="t1">T1</button><button id="t2">T2</button>
          </div>
          <div focusgroup="feed" id="feed">
            <div tabindex="0" id="one">One</div><div tabindex="0" id="two">Two</div>
          </div>`;
      },
      {
        v1: buildSpecifier(project),
        v2: buildSpecifier(project, { unstableV2: true }),
      },
    );
    /** @param {string} [id] - Focuses it; returns the focused element's. */
    const focusInRoot = (id) =>
      page.evaluate((id) => {
        globalThis.__root.getElementById(id)?.focus();
        return globalThis.__root.activeElement?.id;
      }, id);
    await expect
      .poll(() =>
        page.evaluate(() =>
          ["t2", "feed"].map((id) =>
            globalThis.__root
              .getElementById(id)
              .getAttribute(id === "feed" ? "role" : "tabindex"),
          ),
        ),
      )
      .toEqual(["-1", "feed"]);
    await focusInRoot("t1");
    await page.keyboard.press("ArrowRight");
    expect(await focusInRoot()).toBe("t2");
    await focusInRoot("one");
    await page.keyboard.press("ArrowDown");
    expect(await focusInRoot()).toBe("two");
  });

  test("standalone V2 bundle keeps finding shadow roots after taking over V1 @shadow", async ({
    page,
  }, { project }) => {
    await polyfillWith(page, `<div data-testid="host"></div>`, [], {
      native: false,
    });
    await page.evaluate(
      async (specifiers) => {
        for (const specifier of specifiers) {
          (await import(specifier)).polyfillBodyAndObserve();
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        // Only the V1 bundle's observers learn of roots attached from now on.
        const root = document
          .querySelector('[data-testid="host"]')
          .attachShadow({ mode: "open" });
        root.innerHTML = `<div focusgroup="toolbar">
            <button data-testid="s1">S1</button><button data-testid="s2">S2</button>
          </div>
          <div focusgroup="feed" data-testid="feed">
            <div tabindex="0" data-testid="one">One</div>
            <div tabindex="0" data-testid="two">Two</div>
          </div>`;
      },
      [
        buildSpecifier(project, { minified: true }),
        buildSpecifier(project, { unstableV2: true, minified: true }),
      ],
    );
    await expect(page.getByTestId("s2")).toHaveAttribute("tabindex", "-1");
    await page.getByTestId("s1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("s2")).toBeFocused();
    await expect(page.getByTestId("feed")).toHaveComputedRole("feed");
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("two")).toBeFocused();
  });

  test("standalone V2 bundle finds a shadow root attached in a toolbar it created after taking over V1 @shadow", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    await polyfillWith(page, "", [], { native: false });
    const createdByV2 = await page.evaluate(async () => {
      // Each standalone bundle has its own copy of the shadow-aware
      // observer; V1's is the one that patches `attachShadow`.
      for (const specifier of [
        "/build/index.min.mjs",
        "/build/unstable-v2.min.mjs",
      ]) {
        (await import(specifier)).polyfillBodyAndObserve();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      // No light-DOM items: every item arrives in the shadow root below.
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div focusgroup="toolbar" data-testid="toolbar"><span data-testid="host"></span></div>`,
      );
      // V2's body observer reserves it, then creates it in a frame.
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const { FocusGroup } = await import("/build/unstable-v2.min.mjs");
      return (
        globalThis.__FOCUSGROUP_POLYFILL__.m.get(
          document.querySelector('[data-testid="toolbar"]'),
        ) instanceof FocusGroup
      );
    });
    expect(createdByV2).toBe(true);
    // Only V1's patched `attachShadow` sees this root attached.
    await page.evaluate(() => {
      const host = document.querySelector('[data-testid="host"]');
      const root = host.attachShadow({ mode: "open" });
      root.append(
        ...["A", "B"].map((label) => {
          const button = document.createElement("button");
          button.dataset.testid = label.toLowerCase();
          button.textContent = label;
          return button;
        }),
      );
    });
    await expect(page.getByTestId("b")).toHaveAttribute("tabindex", "-1");
    await page.getByTestId("a").focus();
    expect(
      await page.evaluate(
        () =>
          document.querySelector('[data-testid="host"]').shadowRoot
            .activeElement?.dataset.testid,
      ),
    ).toBe("a");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("b")).toBeFocused();
  });

  for (const pending of [false, true]) {
    test(`V2 retires a ${pending ? "pending" : "live"} V1 toolbar it hands to native V2 support`, async ({
      page,
    }, { project }) => {
      const v1 = buildSpecifier(project);
      await polyfillWith(
        page,
        `<div focusgroup="feed toolbar" data-testid="owner">
          <button data-testid="one">One</button><button data-testid="two">Two</button>
        </div>`,
        pending ? [] : [v1],
        { supports: ["feed", "itemcontrols"], allowNativeV2: true },
      );
      const owner = page.getByTestId("owner");
      if (!pending) {
        // V1 ignores `feed` and polyfills the fallback `toolbar`.
        await expect(owner).toHaveAttribute("role", "toolbar");
      }
      await page.evaluate(
        async ({ v1, v2, pending }) => {
          const stable = await import(v1);
          const unstable = await import(v2);
          if (pending) {
            // Reserved until its frame.
            stable.polyfill();
          }
          unstable.polyfill();
          await new Promise((resolve) => requestAnimationFrame(resolve));
        },
        { v1, v2: buildSpecifier(project, { unstableV2: true }), pending },
      );
      await frame(page);
      await expect(owner).not.toHaveAttribute("role");
      for (const id of ["one", "two"]) {
        await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-item");
        await expect(page.getByTestId(id)).not.toHaveAttribute("tabindex");
      }
      await page.getByTestId("one").focus();
      // A synthetic key has no native default action, so only a polyfill
      // listener could cancel it, even where `toolbar` is native.
      expect(
        await page.getByTestId("one").evaluate((el) => {
          const evt = new KeyboardEvent("keydown", {
            key: "ArrowRight",
            bubbles: true,
            cancelable: true,
          });
          el.dispatchEvent(evt);
          return [
            evt.defaultPrevented,
            globalThis.__FOCUSGROUP_POLYFILL__.m.has(el.parentElement),
          ];
        }),
      ).toEqual([false, false]);
      await expect(page.getByTestId("one")).toBeFocused();
    });
  }

  test("full V2 keeps a shadowless V1 toolbar reinserted in the task it takes V1's removal over", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    await polyfillWith(
      page,
      `<section data-testid="host"><div focusgroup="toolbar" data-testid="toolbar">
        <button data-testid="t1">T1</button><button data-testid="t2">T2</button>
      </div></section>
      <button data-testid="after">After</button>`,
      ["/build/index-shadowless.mjs"],
      { native: false },
    );
    await page.getByTestId("t1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("t2")).toBeFocused();
    await page.getByTestId("after").focus();
    const kept = await page.evaluate(async () => {
      const state = globalThis.__FOCUSGROUP_POLYFILL__;
      const toolbar = document.querySelector('[data-testid="toolbar"]');
      const group = state.m.get(toolbar);
      globalThis.__toolbar = toolbar;
      // A module graph evaluates in one task, so V1's removal record is still
      // queued when full V2 replaces its observer, and the toolbar is back
      // before that task ends.
      const module = (code) =>
        URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      await import(
        module(
          [
            module("globalThis.__toolbar.remove();"),
            new URL("/build/unstable-v2.mjs", location.href).href,
            module(
              `document.querySelector('[data-testid="host"]').append(globalThis.__toolbar);`,
            ),
          ]
            .map((url) => `import ${JSON.stringify(url)};`)
            .join(""),
        )
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return state.m.get(toolbar) === group;
    });
    expect(kept).toBe(true);
    await expect(page.getByTestId("t1")).toHaveAttribute("tabindex", "-1");
    await expect(page.getByTestId("t2")).toHaveAttribute("tabindex", "0");
    await pressTab(page, project, true);
    await expect(page.getByTestId("t2")).toBeFocused();
  });

  for (const observe of [false, true]) {
    test(`V1 polyfill() leaves owners V2 hands to native V2 support until they change${observe ? " (observing)" : ""}`, async ({
      page,
    }, { project }) => {
      const v1 = buildSpecifier(project);
      await polyfillWith(
        page,
        `<div focusgroup="feed toolbar" data-testid="owner">
          <button data-testid="one">One</button><button data-testid="two">Two</button>
        </div>
        <div focusgroup="feed toolbar" data-testid="fresh">
          <button data-testid="three">Three</button><button data-testid="four">Four</button>
        </div>`,
        [],
        { supports: ["feed", "itemcontrols"], allowNativeV2: true },
      );
      await page.evaluate(
        async ({ v1, v2, observe }) => {
          const stable = await import(v1);
          const unstable = await import(v2);
          // V1 polyfills only `owner`, as a `toolbar`, before V2 retires it.
          // V2 is first to see `fresh`.
          stable.polyfill(document.querySelector('[data-testid="owner"]'));
          await new Promise((resolve) => requestAnimationFrame(resolve));
          unstable[observe ? "polyfillBodyAndObserve" : "polyfill"]();
          await new Promise((resolve) => requestAnimationFrame(resolve));
          // Their markup is unchanged.
          stable.polyfill();
          await new Promise((resolve) => requestAnimationFrame(resolve));
        },
        { v1, v2: buildSpecifier(project, { unstableV2: true }), observe },
      );
      await frame(page);
      for (const id of ["owner", "fresh"]) {
        await expect(page.getByTestId(id)).not.toHaveAttribute("role");
        expect(await groupKind(page, project, id)).toBe("");
      }
      for (const id of ["one", "two", "three", "four"]) {
        await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-item");
      }
      // Once it no longer uses V2 features, V1 may polyfill it again.
      await page.evaluate(
        async ({ v1, observe }) => {
          const owner = document.querySelector('[data-testid="owner"]');
          owner.setAttribute("focusgroup", "toolbar");
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (!observe) {
            (await import(v1)).polyfill(owner);
          }
          await new Promise((resolve) => requestAnimationFrame(resolve));
        },
        { v1, observe },
      );
      await frame(page);
      await expect(page.getByTestId("owner")).toHaveAttribute(
        "role",
        "toolbar",
      );
      await expect(page.getByTestId("one")).toHaveAttribute("data-fg-item");
      await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
      expect(await groupKind(page, project, "owner")).toBe(
        observe ? "v2" : "v1",
      );
      await expect(page.getByTestId("fresh")).not.toHaveAttribute("role");
    });
  }

  /**
   * Asserts that `owner` is not polyfilled: no role, its items keep their
   * `tabindex`, and no polyfill listener intercepts arrow keys.
   *
   * @param {import('@playwright/test').Page} page
   * @param {import('@playwright/test').FullProject} project
   */
  async function expectUnmanagedOwner(page, project) {
    expect(await groupKind(page, project, "owner")).toBe("");
    await expect(page.getByTestId("owner")).not.toHaveAttribute("role");
    for (const id of ["one", "two"]) {
      await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-item");
      await expect(page.getByTestId(id)).not.toHaveAttribute("tabindex");
    }
    // A synthetic key has no native default action, so only a polyfill
    // listener could cancel it.
    expect(
      await page.getByTestId("one").evaluate((el) => {
        el.focus();
        const evt = new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        });
        el.dispatchEvent(evt);
        return evt.defaultPrevented;
      }),
    ).toBe(false);
  }

  /**
   * Asserts that the stable entrypoint polyfills `owner` as a toolbar.
   *
   * @param {import('@playwright/test').Page} page
   * @param {import('@playwright/test').FullProject} project
   */
  async function expectV1Toolbar(page, project) {
    expect(await groupKind(page, project, "owner")).toBe("v1");
    await expect(page.getByTestId("owner")).toHaveAttribute("role", "toolbar");
    await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("two")).toBeFocused();
  }

  test("V1 polyfill() leaves an owner V2 handed to native V2 support while its changed markup still needs V2", async ({
    page,
  }, { project }) => {
    const v1 = buildSpecifier(project);
    await polyfillWith(
      page,
      `<div focusgroup="feed toolbar" data-testid="owner">
        <button data-testid="one">One</button><button data-testid="two">Two</button>
      </div>`,
      [],
      { supports: ["feed", "itemcontrols"], allowNativeV2: true },
    );
    await page.evaluate(
      async ({ v1, v2 }) => {
        const stable = await import(v1);
        const unstable = await import(v2);
        const owner = document.querySelector('[data-testid="owner"]');
        // V1 polyfills a fallback `toolbar`, which V2 retires.
        stable.polyfill(owner);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        unstable.polyfill(owner);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        // Native V2 support still handles the changed markup, though no
        // `polyfill()` observes it changing.
        owner.setAttribute("focusgroup", "feed toolbar nomemory");
        await new Promise((resolve) => setTimeout(resolve, 0));
        stable.polyfill(owner);
        await new Promise((resolve) => requestAnimationFrame(resolve));
      },
      { v1, v2: buildSpecifier(project, { unstableV2: true }) },
    );
    await frame(page);
    await expectUnmanagedOwner(page, project);
    // Once it no longer uses V2 features, V1 polyfills it again.
    await page.evaluate(async (v1) => {
      const owner = document.querySelector('[data-testid="owner"]');
      owner.setAttribute("focusgroup", "toolbar");
      await new Promise((resolve) => setTimeout(resolve, 0));
      (await import(v1)).polyfill(owner);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }, v1);
    await frame(page);
    await expectV1Toolbar(page, project);
  });

  test("V2 leaves a pending V1 owner it handed to native V2 support to later polyfill() calls", async ({
    page,
  }, { project }) => {
    const v1 = buildSpecifier(project);
    await polyfillWith(
      page,
      `<div focusgroup="feed toolbar" data-testid="owner">
        <button data-testid="one">One</button><button data-testid="two">Two</button>
      </div>`,
      [],
      { supports: ["feed", "itemcontrols"], allowNativeV2: true },
    );
    await page.evaluate(
      async ({ v1, v2 }) => {
        const stable = await import(v1);
        const unstable = await import(v2);
        const owner = document.querySelector('[data-testid="owner"]');
        // V1 reserves a fallback `toolbar`; V2 retires it before its frame.
        stable.polyfill(owner);
        unstable.polyfill(owner);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        // No `polyfill()` observes it changing.
        owner.setAttribute("focusgroup", "feed");
        await new Promise((resolve) => setTimeout(resolve, 0));
        await new Promise((resolve) => requestAnimationFrame(resolve));
      },
      { v1, v2: buildSpecifier(project, { unstableV2: true }) },
    );
    await frame(page);
    await expectUnmanagedOwner(page, project);
    await page.evaluate(async () => {
      document
        .querySelector('[data-testid="owner"]')
        .setAttribute("focusgroup", "toolbar");
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await frame(page);
    await expectUnmanagedOwner(page, project);
    await page.evaluate(async (v1) => {
      (await import(v1)).polyfill(
        document.querySelector('[data-testid="owner"]'),
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }, v1);
    await frame(page);
    await expectV1Toolbar(page, project);
  });

  test("V1 polyfill() claims an owner V2 handed to native V2 support in the task its markup changes", async ({
    page,
  }, { project }) => {
    await polyfillWith(
      page,
      `<div focusgroup="feed toolbar" data-testid="owner">
        <button data-testid="one">One</button><button data-testid="two">Two</button>
      </div>`,
      [buildSpecifier(project, { unstableV2: true })],
      { supports: ["feed", "itemcontrols"], allowNativeV2: true },
    );
    await expect(page.getByTestId("owner")).not.toHaveAttribute("role");
    await page.evaluate(async (v1) => {
      const stable = await import(v1);
      const owner = document.querySelector('[data-testid="owner"]');
      // Before its attribute record is delivered.
      owner.setAttribute("focusgroup", "toolbar");
      stable.polyfill(owner);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }, buildSpecifier(project));
    await frame(page);
    expect(await groupKind(page, project, "owner")).toBe("v1");
    await expect(page.getByTestId("owner")).toHaveAttribute("role", "toolbar");
    await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
  });

  for (const pending of [false, true]) {
    test(`V1 polyfill() leaves ${pending ? "a pending" : "a live"} V2 owner that becomes native V2 markup${pending ? " before its frame" : ""}`, async ({
      page,
    }, { project }) => {
      await polyfillWith(
        page,
        `<div focusgroup="toolbar" data-testid="owner">
          <button data-testid="one">One</button><button data-testid="two">Two</button>
        </div>`,
        pending ? [] : [buildSpecifier(project, { unstableV2: true })],
        { supports: ["feed", "itemcontrols"], allowNativeV2: true },
      );
      await page.evaluate(
        async ({ v1, v2, pending }) => {
          const stable = await import(v1);
          const owner = document.querySelector('[data-testid="owner"]');
          if (pending) {
            // V2 reserves the toolbar no browser supports natively.
            (await import(v2)).polyfill(owner);
          }
          owner.setAttribute("focusgroup", "feed toolbar");
          // V2 hands it to native V2 support in its frame, or, once live,
          // when its own observer sees the change.
          await new Promise((resolve) => requestAnimationFrame(resolve));
          stable.polyfill(owner);
          await new Promise((resolve) => requestAnimationFrame(resolve));
        },
        {
          v1: buildSpecifier(project),
          v2: buildSpecifier(project, { unstableV2: true }),
          pending,
        },
      );
      await frame(page);
      expect(await groupKind(page, project, "owner")).toBe("");
      await expect(page.getByTestId("owner")).not.toHaveAttribute("role");
      for (const id of ["one", "two"]) {
        await expect(page.getByTestId(id)).not.toHaveAttribute("data-fg-item");
      }
    });
  }

  test("shadowless V2 claims a feed that full V1 handed to native support as a radiogroup", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    // Full V1's body observer, which V1's handoff leaves a level-1 marker
    // for, sees each change before shadowless V2's beside it (in `a`).
    await polyfillWith(
      page,
      toolbarMarkup,
      ["/build/index.mjs", "/build/unstable-v2-shadowless.mjs"],
      { supports: ["radiogroup"] },
    );
    const owner = page.getByTestId("owner");
    await owner.evaluate((el) => el.setAttribute("focusgroup", "radiogroup"));
    await expect(owner).not.toHaveAttribute("role");
    await owner.evaluate((el) => el.setAttribute("focusgroup", "feed"));
    await expect(owner).toHaveComputedRole("feed");
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("two")).toBeFocused();
  });

  test("V2 forgets the remembered item of a V1 toolbar it hands to native V2 support", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    // V1's own observer runs before full V2's, so V1 hands `feed` to native
    // support before V2 does.
    await polyfillWith(
      page,
      `<button data-testid="before">Before</button>${toolbarMarkup}`,
      ["/build/index-shadowless.mjs", "/build/unstable-v2.mjs"],
      { supports: ["feed", "itemcontrols"], allowNativeV2: true },
    );
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("two")).toBeFocused();
    await page.getByTestId("before").focus();
    await page.evaluate(async () => {
      const owner = document.querySelector('[data-testid="owner"]');
      owner.setAttribute("focusgroup", "feed");
      await new Promise((resolve) => setTimeout(resolve, 0));
      owner.setAttribute("focusgroup", "toolbar");
      await new Promise((resolve) => setTimeout(resolve, 0));
      (await import("/build/unstable-v2.mjs")).polyfill(owner);
    });
    await frame(page);
    expect(await groupKind(page, project, "owner")).toBe("v2");
    await expect(page.getByTestId("one")).toHaveAttribute("tabindex", "0");
    await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
    await pressTab(page, project);
    await expect(page.getByTestId("one")).toBeFocused();
  });

  test("V2 forgets the remembered item of a V1 toolbar it reclaims right after handing it to native V2 support", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    // V1's own observer runs before full V2's, so V1 hands `feed` to native
    // support, remembering its item for a claim, before V2 does.
    await polyfillWith(
      page,
      `<button data-testid="before">Before</button>${toolbarMarkup}`,
      ["/build/index-shadowless.mjs", "/build/unstable-v2.mjs"],
      { supports: ["feed", "itemcontrols"], allowNativeV2: true },
    );
    await page.getByTestId("one").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("two")).toBeFocused();
    await page.getByTestId("before").focus();
    await page.evaluate(async () => {
      const unstable = await import("/build/unstable-v2.mjs");
      const owner = document.querySelector('[data-testid="owner"]');
      owner.setAttribute("focusgroup", "feed");
      // After both observers ran, before V1 lets its remembered item go.
      queueMicrotask(() => {
        owner.setAttribute("focusgroup", "toolbar");
        unstable.polyfill(owner);
      });
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await frame(page);
    expect(await groupKind(page, project, "owner")).toBe("v2");
    await expect(page.getByTestId("one")).toHaveAttribute("tabindex", "0");
    await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "-1");
    await pressTab(page, project);
    await expect(page.getByTestId("one")).toBeFocused();
  });

  for (const shadowlessV1 of [false, true]) {
    test(`V2 keeps the remembered item of a V1 toolbar handed to native support as a feed${shadowlessV1 ? " (shadowless V1, full V2)" : ""}`, async ({
      page,
    }, { project }) => {
      test.skip(
        shadowlessV1 && project.name !== "chromium",
        "Loads fixed bundles once",
      );
      await polyfillWith(
        page,
        toolbarMarkup,
        shadowlessV1
          ? ["/build/index-shadowless.mjs", "/build/unstable-v2.mjs"]
          : [
              buildSpecifier(project),
              buildSpecifier(project, { unstableV2: true }),
            ],
        { native: true, supports: [] },
      );
      await page.getByTestId("one").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("two")).toBeFocused();
      await page.getByTestId("after").focus();
      await page
        .getByTestId("owner")
        .evaluate((el) => el.setAttribute("focusgroup", "feed"));
      await frame(page);
      await expect(page.getByTestId("owner")).toHaveComputedRole("feed");
      await expect(page.getByTestId("one")).toHaveAttribute("tabindex", "-1");
      await expect(page.getByTestId("two")).toHaveAttribute("tabindex", "0");
      await pressTab(page, project, true);
      await expect(page.getByTestId("two")).toBeFocused();
    });
  }

  for (const shadowlessV1 of [false, true]) {
    test(`V2 polyfills an owner added in the task it takes over V1${shadowlessV1 ? " (shadowless V1, full V2)" : ""}`, async ({
      page,
    }, { project }) => {
      test.skip(
        shadowlessV1 && project.name !== "chromium",
        "Loads fixed bundles once",
      );
      await polyfillWith(page, `<section data-testid="host"></section>`, [], {
        native: false,
      });
      await page.evaluate(
        async ({ v1, v2 }) => {
          (await import(v1)).polyfillBodyAndObserve();
          await new Promise((resolve) => requestAnimationFrame(resolve));
          // A module graph evaluates in one task, so the addition is still
          // queued on V1's observer when V2's module takes it over.
          const module = (code) =>
            URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
          const add = module(
            `document.querySelector('[data-testid="host"]').innerHTML = ${JSON.stringify(
              `<div focusgroup="feed" data-testid="feed">
                <div tabindex="0" data-testid="one">One</div>
                <div tabindex="0" data-testid="two">Two</div>
              </div>`,
            )};`,
          );
          await import(
            module(
              `import ${JSON.stringify(add)}; import ${JSON.stringify(
                new URL(v2, location.href).href,
              )};`,
            )
          );
        },
        shadowlessV1
          ? { v1: "/build/index-shadowless.mjs", v2: "/build/unstable-v2.mjs" }
          : {
              v1: buildSpecifier(project),
              v2: buildSpecifier(project, { unstableV2: true }),
            },
      );
      await expect(page.getByTestId("feed")).toHaveComputedRole("feed");
      await page.getByTestId("one").focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("two")).toBeFocused();
    });
  }

  test("full V2 takes over from full V1 and shadowless V2 @shadow", async ({
    page,
  }, { project }) => {
    test.skip(project.name !== "chromium", "Loads fixed bundles once");
    await polyfillWith(page, "", [], { native: false });
    const aux = await page.evaluate(async () => {
      const state = () => globalThis.__FOCUSGROUP_POLYFILL__;
      /**
       * The records a body mutation queues on each of `observers`. Taking
       * them leaves nothing to deliver.
       * @param {MutationObserver[]} observers
       */
      const probe = (observers) => {
        document.body.append(document.createElement("i"));
        return observers.map((observer) => observer.takeRecords().length);
      };
      /** @type {MutationObserver[]} */
      let captured = [];
      let before = [];
      for (const specifier of [
        "/build/index.mjs",
        "/build/unstable-v2-shadowless.mjs",
        "/build/unstable-v2.mjs",
      ]) {
        if (specifier === "/build/unstable-v2.mjs") {
          // Shadowless V2's plain observers, beside full V1's.
          captured = [state().a.g, state().a.r];
          before = probe(captured);
        }
        (await import(specifier)).polyfillBodyAndObserve();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      const result = {
        plain: captured.map((observer) => observer instanceof MutationObserver),
        before,
        after: probe(captured),
        cleared: [state().a.g === undefined, state().a.r === undefined],
      };
      // A light-DOM owner whose items are in a shadow root.
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div focusgroup="toolbar" data-testid="toolbar"><span data-testid="host"></span></div>`,
      );
      const root = document
        .querySelector('[data-testid="host"]')
        .attachShadow({ mode: "open" });
      root.innerHTML = `<button data-testid="s1">S1</button><button data-testid="s2">S2</button>`;
      return result;
    });
    // Full V2 took the full V1 observers over, then retired shadowless V2's.
    expect(aux).toEqual({
      plain: [true, true],
      before: [1, 1],
      after: [0, 0],
      cleared: [true, true],
    });
    await expect(page.getByTestId("s2")).toHaveAttribute("tabindex", "-1");
    await page.getByTestId("s1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("s2")).toBeFocused();
    expect(
      await page.evaluate(async () => {
        const { FocusGroup } = await import("/build/unstable-v2.mjs");
        return (
          globalThis.__FOCUSGROUP_POLYFILL__.m.get(
            document.querySelector('[data-testid="toolbar"]'),
          ) instanceof FocusGroup
        );
      }),
    ).toBe(true);
  });

  // The minifier may rewrite a negated level comparison as its inverse,
  // which is not equivalent for an observer without a level.
  test("minified V1 and V2 keep a legacy global observer", async ({ page }, {
    project,
  }) => {
    await polyfillWith(page, "", [], { native: false });
    expect(
      await page.evaluate(
        async (specifiers) => {
          // A legacy bundle's body observer has no level.
          let calls = 0;
          const legacy = new MutationObserver(() => calls++);
          legacy.observe(document.body, { childList: true, subtree: true });
          globalThis.__FOCUSGROUP_POLYFILL__ ??= { o: new Set(), b: false };
          const state = globalThis.__FOCUSGROUP_POLYFILL__;
          state.g = legacy;
          for (const specifier of specifiers) {
            (await import(specifier)).polyfillBodyAndObserve();
          }
          document.body.append(document.createElement("div"));
          await new Promise((resolve) => setTimeout(resolve, 0));
          return [state.g === legacy, calls, state.v.get(state.r)];
        },
        [
          buildSpecifier(project, { minified: true }),
          buildSpecifier(project, { unstableV2: true, minified: true }),
        ],
      ),
    ).toEqual([true, 1, 2]);
  });
});

test("declarations keep unstable V2 types out of the stable entrypoint", async () => {
  const types = join(buildDir, "types");
  const stable = await Promise.all(
    [
      "index.d.ts",
      "focusgroup.d.ts",
      "focusgroup-items.d.ts",
      "polyfill.d.ts",
      "utils.d.ts",
      "constants.d.ts",
    ].map((file) => readFile(join(types, file), "utf8")),
  );
  for (const source of stable) {
    expect(source).not.toMatch(
      /"grid"|"feed"|\bGRID\b|\bFEED\b|itemcontrols|\bmanual\b|rowEdge|colEdge|\/v2\//,
    );
  }
  const unstable = await readFile(join(types, "v2", "index.d.ts"), "utf8");
  expect(unstable).toContain("@experimental");
  expect(unstable).toContain("minor release");
  expect(unstable).toContain('export { FocusGroup } from "./focusgroup.js"');
  const v2Types = await readFile(join(types, "v2", "constants.d.ts"), "utf8");
  expect(v2Types).toMatch(/\bFEED\b/);
  expect(v2Types).toMatch(/\bGRID\b/);
});

/**
 * Reads `entry` and every module it statically imports from `buildDir`.
 *
 * @param {string} entry
 * @returns {Promise<Map<string, string>>} Source by file name.
 */
async function readImportGraph(entry) {
  /** @type {Map<string, string>} */
  const graph = new Map();
  const visit = async (file) => {
    if (graph.has(file)) {
      return;
    }
    const source = await readFile(join(buildDir, file), "utf8");
    graph.set(file, source);
    for (const [, specifier] of source.matchAll(
      /^\s*(?:import|export)\b[^;]*?["'](\.{1,2}\/[^"']+)["']/gm,
    )) {
      await visit(join(file, "..", specifier));
    }
  };
  await visit(entry);
  return graph;
}

test("stable bundles exclude unstable V2 code", async () => {
  // Item controls' rendering observation (fullscreen, popover toggles and
  // class/style changes) is V2-only too.
  const unstable =
    /itemcontrols|rendering-observer|fullscreenchange|popover|"toggle"|gridcell|focusgrouprow|feed|__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__/;
  // Item controls' writers and the V2 item lookup keep their names in the
  // minified bundles (they are class members or exports).
  const v2Only = /itemForNode|setControlActive|releaseControl/;
  // Not even comments or literals name the V2 entrypoint or the `grid`
  // behavior.
  const v2Words = /unstable-v2|\bgrid\b/i;
  for (const file of ["index.min.mjs", "index-shadowless.min.mjs"]) {
    const source = await readFile(join(buildDir, file), "utf8");
    expect(source).not.toMatch(unstable);
    expect(source).not.toMatch(v2Only);
    expect(source).not.toMatch(v2Words);
  }
  // The unminified ESM graphs keep JSDoc, so shared modules must not even
  // mention V2 features.
  for (const entry of ["index.mjs", "index-shadowless.mjs"]) {
    const graph = await readImportGraph(entry);
    expect(
      [...graph.keys()].filter((file) =>
        /^(?:tree-walker|observable)-item-collection/.test(file),
      ),
    ).toHaveLength(2);
    expect(
      [...graph.keys()].filter((file) => /item-controls|\bv2\//.test(file)),
    ).toEqual([]);
    for (const [file, source] of graph) {
      expect(source, file).not.toMatch(unstable);
      expect(source, file).not.toMatch(v2Only);
      expect(source, file).not.toMatch(v2Words);
    }
  }
  // Both V2 graphs carry them.
  for (const entry of ["unstable-v2.mjs", "unstable-v2-shadowless.mjs"]) {
    const sources = [...(await readImportGraph(entry)).values()].join("\n");
    for (const name of ["itemForNode", "setControlActive", "releaseControl"]) {
      expect(sources).toContain(name);
    }
  }
  for (const file of [
    "unstable-v2.min.mjs",
    "unstable-v2-shadowless.min.mjs",
  ]) {
    const source = await readFile(join(buildDir, file), "utf8");
    expect(source).toMatch(/__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__/);
    expect(source).toMatch(/focusgrouprow/);
    expect(source).toMatch(/fullscreenchange/);
  }
});

test("TypeScript consumers get entrypoint-specific behavior types", async () => {
  test.skip(test.info().project.name !== "chromium", "Type-checks once");
  const { default: ts } = await import("typescript");
  const packageDir = fileURLToPath(new URL("../../../", import.meta.url));
  const consumers = join(packageDir, "tests", "types");
  const { exports } = JSON.parse(
    await readFile(join(packageDir, "package.json"), "utf8"),
  );
  const consumer = await readFile(join(consumers, "consumer.ts"), "utf8");
  /** @type {Record<string, string[]>} */
  const paths = {};
  for (const [subpath, { types }] of Object.entries(exports)) {
    const specifier = `@microsoft/focusgroup-polyfill${subpath.slice(1)}`;
    expect(consumer).toContain(`from "${specifier}";`);
    if (process.env.FOCUSGROUP_TEST_BUILD) {
      // Another build's types, where `package.json#exports` maps them; the
      // current build's resolve through the package's own exports.
      paths[specifier] = [join(buildDir, types.replace(/^\.\/build\//, ""))];
    }
  }
  /**
   * @param {string} file
   */
  const diagnose = (file) =>
    ts
      .getPreEmitDiagnostics(
        ts.createProgram([join(consumers, file)], {
          strict: true,
          noEmit: true,
          skipLibCheck: false,
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
          types: [],
          paths,
        }),
      )
      .map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      );
  // Every `package.json#exports` subpath, and the unstable V2 global.
  expect(diagnose("consumer.ts")).toEqual([]);
  // A stable-only consumer does not get the unstable V2 global.
  expect(diagnose("stable-consumer.ts")).toEqual([]);
});

test("every runtime subpath export loads its entrypoint's behavior", async ({
  page,
}) => {
  test.skip(test.info().project.name !== "chromium", "Loads every bundle once");
  const packageDir = fileURLToPath(new URL("../../../", import.meta.url));
  const { name, exports } = JSON.parse(
    await readFile(join(packageDir, "package.json"), "utf8"),
  );
  const require = createRequire(join(packageDir, "package.json"));
  expect(Object.keys(exports)).toHaveLength(12);
  for (const [subpath, { default: file }] of Object.entries(exports)) {
    const resolved = require.resolve(`${name}${subpath.slice(1)}`);
    expect(resolved, subpath).toBe(join(packageDir, file));
    await page.goto("about:blank");
    await page.goto("/test.html");
    await page.setContent(`
      <div focusgroup="toolbar" id="toolbar"><button>One</button><button>Two</button></div>
      <div focusgroup="feed" id="feed"><article tabindex="0">One</article><article tabindex="0">Two</article></div>
      <div focusgroup="toolbar" id="shadow"><span id="host"></span></div>`);
    const loaded = await page.evaluate(
      async (url) => {
        // Mask native support, which chromium may inherit on `HTMLElement`.
        Object.defineProperty(document.body, "focusGroup", {
          configurable: true,
          value: undefined,
        });
        document
          .getElementById("host")
          .attachShadow({ mode: "open" }).innerHTML =
          "<button>One</button><button>Two</button>";
        const { polyfill } = await import(url);
        polyfill();
        await new Promise(requestAnimationFrame);
        const decorated = (root) =>
          root
            .querySelector(":is(button, article)")
            .hasAttribute("data-fg-ati");
        return {
          toolbar: decorated(document.getElementById("toolbar")),
          feed: decorated(document.getElementById("feed")),
          shadow: decorated(document.getElementById("host").shadowRoot),
        };
      },
      `/${relative(packageDir, resolved).split(sep).join("/")}`,
    );
    expect(loaded, subpath).toEqual({
      toolbar: true,
      feed: subpath.startsWith("./unstable-v2"),
      shadow: !subpath.includes("shadowless"),
    });
  }
});
