// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Type-checked (not run) with `strict` by
// `src/polyfill-tests/v2/unstable-v2-opt-in.spec.js`, resolving every
// subpath through `package.json#exports`; each `@ts-expect-error` must keep
// rejecting the line that follows it.

import {
  FocusGroup,
  type FocusGroupItemCollection,
  supportsFocusGroup,
} from "@microsoft/focusgroup-polyfill";
import * as minified from "@microsoft/focusgroup-polyfill/minified";
import * as shadowless from "@microsoft/focusgroup-polyfill/shadowless";
import * as shadowlessMinified from "@microsoft/focusgroup-polyfill/shadowless-minified";
import * as shadowlessUnminified from "@microsoft/focusgroup-polyfill/shadowless-unminified";
import * as unminified from "@microsoft/focusgroup-polyfill/unminified";
import {
  supportsFocusGroup as supportsV2FocusGroup,
  FocusGroup as V2FocusGroup,
  type FocusGroupDefinition as V2FocusGroupDefinition,
  type FocusGroupItemCollection as V2FocusGroupItemCollection,
} from "@microsoft/focusgroup-polyfill/unstable-v2";
import * as v2Minified from "@microsoft/focusgroup-polyfill/unstable-v2/minified";
import * as v2Shadowless from "@microsoft/focusgroup-polyfill/unstable-v2/shadowless";
import * as v2ShadowlessMinified from "@microsoft/focusgroup-polyfill/unstable-v2/shadowless-minified";
import * as v2ShadowlessUnminified from "@microsoft/focusgroup-polyfill/unstable-v2/shadowless-unminified";
import * as v2Unminified from "@microsoft/focusgroup-polyfill/unstable-v2/unminified";

declare const owner: HTMLElement;
declare const items: FocusGroupItemCollection;

// The stable entrypoint accepts only stable behavior tokens.
supportsFocusGroup();
supportsFocusGroup(null);
supportsFocusGroup("toolbar");
supportsFocusGroup("none");
// @ts-expect-error `grid` is an unstable V2 behavior.
supportsFocusGroup("grid");
// @ts-expect-error `feed` is an unstable V2 behavior.
supportsFocusGroup("feed");
// @ts-expect-error `itemcontrols` is an unstable V2 modifier.
supportsFocusGroup("itemcontrols");
// @ts-expect-error `noitemcontrols` is an unstable V2 modifier.
supportsFocusGroup("noitemcontrols");
// @ts-expect-error Behavior tokens are not arbitrary strings.
supportsFocusGroup("carousel");

const stable = new FocusGroup(owner, items, {
  definition: { behavior: "tablist", wrap: true },
});
stable.update({ definition: { behavior: "menu", axis: "block" } });
new FocusGroup(owner, items, {
  // @ts-expect-error `grid` is an unstable V2 behavior.
  definition: { behavior: "grid" },
});
new FocusGroup(owner, items, {
  // @ts-expect-error `feed` is an unstable V2 behavior.
  definition: { behavior: "feed" },
});
stable.update({
  // @ts-expect-error `feed` is an unstable V2 behavior.
  definition: { behavior: "feed" },
});
stable.update({
  // @ts-expect-error `grid` is an unstable V2 behavior.
  definition: { behavior: "grid" },
});

// Every stable variant shares the stable types.
for (const stableVariant of [
  minified,
  unminified,
  shadowless,
  shadowlessMinified,
  shadowlessUnminified,
]) {
  stableVariant.polyfill(owner);
  stableVariant.supportsFocusGroup("toolbar");
  const variantGroup: FocusGroup = new stableVariant.FocusGroup(owner, items);
  variantGroup.disconnect();
}
// Each stable variant rejects V2 behaviors on its own: through a union of
// the variants, one rejecting variant would satisfy every expectation.
// @ts-expect-error `grid` is an unstable V2 behavior.
minified.supportsFocusGroup("grid");
// @ts-expect-error `grid` is an unstable V2 behavior.
unminified.supportsFocusGroup("grid");
// @ts-expect-error `grid` is an unstable V2 behavior.
shadowless.supportsFocusGroup("grid");
// @ts-expect-error `grid` is an unstable V2 behavior.
shadowlessMinified.supportsFocusGroup("grid");
// @ts-expect-error `grid` is an unstable V2 behavior.
shadowlessUnminified.supportsFocusGroup("grid");

// The unstable V2 entrypoint accepts V2 behaviors and modifiers.
supportsV2FocusGroup("toolbar");
supportsV2FocusGroup("grid");
supportsV2FocusGroup("feed");
supportsV2FocusGroup("itemcontrols");
supportsV2FocusGroup("noitemcontrols");
// @ts-expect-error Behavior tokens are not arbitrary strings.
supportsV2FocusGroup("carousel");
// The unstable V2 entrypoint declares its native-support opt-in global.
globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = true;
globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = undefined;
// @ts-expect-error The opt-in is a boolean.
globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = "yes";

// A model-backed V2 grid reads V2 grid modifiers and updates with V2
// definitions.
const cells: HTMLElement[] = [];
const model: V2FocusGroupItemCollection = {
  items: () => cells.map((element) => ({ element })),
  first: () => cells[0] ?? null,
  last: () => cells.at(-1) ?? null,
  next: (current) => cells[cells.indexOf(current) + 1] ?? null,
  previous: (current) => cells[cells.indexOf(current) - 1] ?? null,
  contains: (node) => cells.some((cell) => cell === node),
  navigate(_event, current, definition) {
    const edge: "none" | "wrap" | "flow" | undefined = definition.rowEdge;
    return edge === "wrap" ? current : null;
  },
  observe(group) {
    group.update({
      definition: { behavior: "grid", rowEdge: "flow", colEdge: "wrap" },
    });
  },
  itemForNode: (node) => cells.find((cell) => cell.contains(node)) ?? null,
};
const grid = new V2FocusGroup(owner, model, {
  definition: { behavior: "grid", manual: true },
});
grid.update({ definition: { behavior: "feed", itemcontrols: true } });
const definition: V2FocusGroupDefinition = {
  behavior: "toolbar",
  noitemcontrols: true,
};
grid.update({ definition });
// V2 instances are also stable instances.
const core: FocusGroup = grid;
core.disconnect();

// Every V2 variant shares the unstable V2 types.
for (const v2Variant of [
  v2Minified,
  v2Unminified,
  v2Shadowless,
  v2ShadowlessMinified,
  v2ShadowlessUnminified,
]) {
  v2Variant.polyfill(owner);
  v2Variant.supportsFocusGroup("grid");
  v2Variant.supportsFocusGroup("itemcontrols");
  // @ts-expect-error Behavior tokens are not arbitrary strings.
  v2Variant.supportsFocusGroup("carousel");
  const variantGroup: V2FocusGroup = new v2Variant.FocusGroup(owner, model, {
    definition: { behavior: "feed" },
  });
  variantGroup.disconnect();
}
