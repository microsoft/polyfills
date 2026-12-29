# Focusgroup Polyfill

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![npm version](https://badge.fury.io/js/%40microsoft%2Ffocusgroup-polyfill.svg)](https://badge.fury.io/js/%40microsoft%2Ffocusgroup-polyfill)

Applications can adopt `focusgroup` before it is widely available in the Web Platform.

The polyfill follows these principles:

- **Performance**: Small in terms of bytes and fast in terms of runtime execution.
- **Correctness**: Where performance is in conflict with correctness and spec-compliance, we will favor a correct, spec-compliant implementation.
- **Updates**: Ship updates as the spec evolves so the latest version of the polyfill implements the latest version of the spec.
- **Migration**: Make it easy to migrate to new updates if/when the spec evolves.

For more information about focusgroup itself, see the [V1 explainer](https://open-ui.org/components/scoped-focusgroup.explainer/) and [V2 explainer](https://open-ui.org/components/focusgroup-v2.explainer/).

The default exports implement V1. V2 is opt-in through
`@microsoft/focusgroup-polyfill/unstable-v2`, with matching `/minified`,
`/unminified`, `/shadowless`, `/shadowless-minified`, and
`/shadowless-unminified` variants. Each variant has its own V2 type entrypoint.
V2 is experimental and may change or be removed in a minor release.

```js
import { polyfill } from "@microsoft/focusgroup-polyfill/unstable-v2";

polyfill();
```

Choose either the stable entrypoint or the V2 entrypoint for a page. V2 also
supports V1 behaviors, so importing both is unnecessary. Importing V2 does not
upgrade instances that the stable entrypoint has already created.

### V2 features

The V2 entrypoint supports `focusgroup="feed"` for block-axis navigation between
articles and the `itemcontrols` modifier on other linear behaviors (for example,
`focusgroup="toolbar itemcontrols"`). `feed` and
`grid` default to `itemcontrols`; `noitemcontrols` disables either default or
an explicit modifier. Mark individual controls with `focusgroup="none"`, or
place a compound control in an independent nested focusgroup. Tab reaches
controls of the focused item, while inactive items' controls are skipped;
Shift+Tab enters a group at the item boundary. Script or pointer focus on a
nested control activates its containing item without making a negative-`tabindex`
control sequentially focusable.
Generic feed items infer the `article` role; native button items retain their
button semantics rather than receiving an invalid `article` role.

The V2 entrypoint also supports `focusgroup="grid"` for rectangular native tables and
`focusgroup="grid manual"` for generic markup whose direct-child rows carry
`focusgrouprow`. Grid movement supports Arrow keys, Home/End, Ctrl+Home/Ctrl+End,
and the `wrap`, `flow`, `rowwrap`, `rowflow`, `colwrap`, and `colflow` modifiers.

### V2 compatibility

`feed`, `grid`, and `itemcontrols` are based on an early-stage explainer/spec: the
attribute's shape and behaviors can still change before any browser ships a
matching implementation. To avoid a compatibility trap where a browser ships
a native V2 implementation that follows an older iteration of the spec than
the one your site (and the polyfill) has moved on to, **the V2 entrypoint always
polyfills `feed` and `grid`, even when the browser reports native support**, until
there's confidence the API has stabilized (e.g. once a browser ships it).
The same applies to the `itemcontrols` and `noitemcontrols` modifiers on any
behavior: `focusgroup="toolbar itemcontrols"` is polyfilled even when the
browser supports both `toolbar` and `itemcontrols`.

When polyfilling one of these owners in a browser that natively supports its
V1 behavior (for example `toolbar`), the native and polyfilled behaviors both
see the element. The polyfill handles and cancels the arrow keys it navigates
with, but this combination has not been verified against a shipping native
implementation yet.

If you need to exercise a browser's native implementation directly — for
example, for an origin trial, a demo site, or a test — opt back into deferring
to it by setting the following flag before the polyfill runs:

```js
globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = true;
```

## Usage

```bash
# npm
npm install @microsoft/focusgroup-polyfill

# yarn
yarn add @microsoft/focusgroup-polyfill
```

```js
import { polyfill } from "@microsoft/focusgroup-polyfill";
// Polyfill the entire document
polyfill();

// Polyfill a subtree of the document
const myElement = document.querySelector(".my-element");
polyfill(myElement);
```

If your project doesn’t need Shadow DOM support, you can use the “shadowless” bundle, which has smaller file size:

```js
import { polyfill } from "@microsoft/focusgroup-polyfill/shadowless";
// Polyfill the entire document
polyfill();

// Polyfill a subtree of the document
const myElement = document.querySelector(".my-element");
polyfill(myElement);
```

Even if you use custom elements with Shadow DOM, you can still use the shadowless bundle as long as all focusgroup items are in the light DOM and only slotted into their parent shadow trees.

Alternatively, you can polyfill the entire `document.body` and observe DOM changes. If new focusgroup elements are added to the light DOM, they will be automatically polyfilled:

```js
import { polyfillBodyAndObserve } from "@microsoft/focusgroup-polyfill";

polyfillBodyAndObserve();
```

The same function also exists in the “shadowless” bundle.

## Limitations

While one of the polyfill’s principles is “correctness”, it’s still bound to the web platform’s limitations, especially when considering performance.

* The `focusgroup` spec is still evolving, the polyfill may not reflect the latest spec changes and the native implementations, check the [CHANGELOG.md](./CHANGELOG.md) for details
* Doesn’t support `focusGroup` property
    * If the polyfill adds the `focusGroup` property to `HTMLElement.prototype`, it will break feature detection when `polyfill()` is called again. But if it only adds the `focusGroup` property to individual HTML elements, it can’t change the `focusGroup` property’s value on an arbitrary element
* Polyfill explicitly manipulates `tabindex` attributes
    * It does save the attribute’s value that the author defined, so that it can restore the attribute to its original value when needed
* Polyfill doesn’t work with CSS’s `reading-flow`
* Role inferring
    * Polyfill only considers `div`, `span`, and custom elements to have a `generic` role, hence only infers roles on these elements, plus `button` for item role inferring
    * Polyfill will not be able to avoid role inference on items that have non-generic roles defined via their `ElementInternals`
* When a focusgroup item has arrow/home/end key handlers, polyfill is inconsistent with the native implementation because it can’t access author event listeners:
    * Custom element: unless the custom element calls `event.preventDefault()`, adding arrow/home/end key handler will not stop the polyfill from handling directional navigation
    * Built-in elements that have key conflict (e.g. `<input>`): cancelling default arrow/home/end key behavior won’t enable the polyfill to add directional navigation
* If an item’s keyboard focusability is changed by a method that doesn’t reflect on any attribute changes, polyfill will not be able to exclude the item from continuing participating the directional navigation
    * For example, a custom element (as a focusgroup item) gets disabled through a property change or other mechanism without reflecting its disabled state in a `disabled` attribute
* In the V2 entrypoint, adding or removing items reconciles the whole group, so the cost of an append grows with the number of items already in it. For feeds with thousands of rendered articles, prefer virtualization, as the explainer's feed guidance also anticipates.
* The V2 entrypoint's visibility reconciliation observes `hidden` and `inert` changes within all owners, and `class`/`style` changes within itemcontrols owners and grids.
    * Other linear groups do not observe `class`/`style`: revealing a nested menu through CSS alone may leave its segment boundaries unchanged until the next relevant mutation.
    * Changes outside the observed owner, stylesheet edits, media queries, and animations do not themselves trigger reconciliation. Applications with their own collections can call `FocusGroup.update()` when such changes affect their items.

## Common patterns

### Using with custom elements that have nested custom elements

If you have a custom element that is a focusgroup, and its items are also custom elements, you may run into issues that the children aren’t ready when focusgroup polyfill kicks in. While the polyfill does observe mutations, there might be racing conditions between the polyfill and child elements, we’d recommend to call the `polyfill()` function inside a `queueMicrotask()` callback function:

```js
import { polyfill } from "@microsoft/focusgroup-polyfill";

class MyTablist extends HTMLElement {
  connectedCallback() {
    // Other tasks for initiating the tablist component

    queueMicrotask(() => {
      polyfill(this);
    });
  }
}
```

### Toggling visibilities of focusgroup items

Currently the polyfill doesn’t support observing visibility changes on items or nested groups. As a workaround, you should add `tabindex="0"` to all items, and if an item is nested inside a hidden container, or itself is hidden, also add `focusgroup="none"` to opt out of the directional navigation. When the item becomes visible, remove the `focusgroup="none"` attribute.
You may want to make the `focusgroup="none"` attribute changes after the visibility changes and inside a `requestAnimationFrame` callback function.

### Selecting focusgroup items

In some UI design patterns, e.g. tab list and tabs, you’ll not only need to handle directional navigation, but also changing an item’s selection state, e.g. activating a tab and deactivating another. Since focusgroup is designed to only handle directional navigation, as a developer, you’ll still have to handle selection by yourself.

Take the tab list and tab patterns as an example, to manage selection, here are some recommendations:

* Set tab list’s `focusgroup` with no memory
* Update selection in a `focusin` event handler
* Add `focusgroupstart` attribute to the selected tab (and remove from the deselected one)

```html
<my-tablist focusgroup="tablist nomemory">
  <my-tab>tab 1</my-tab>
  <my-tab>tab 2</my-tab>
  <my-tab>tab 3</my-tab>
  <my-tab>tab 4</my-tab>
</my-tablist>
```

```js
class MyTablist extends HTMLElement {
  // ...

  // This method listens to the `focusin` event on the tab list element itself.
  handleFocusInEvent(event) {
    const { target } = event;

    // Assuming no nested focusable element inside each tab element.
    if (!isTab(target) || target.disabled) {
      return;
    }

    const currentSelected = this.querySelector("my-tab[aria-selected='true']");
    if (currentSelected) {
      currentSelected.removeAttribute("aria-selected");
      currentSelected.removeAttribute("focusgroupstart");
      // Hide the associated tab panel.
    }

    target.setAttribute("aria-selected", "true");
    target.setAttribute("focusgroupstart", "");
    // Show the associated tab panel.
  }
}
```

If the focusgroup’s reentry point doesn’t need to align with the element that has the selected state within a group, you can skip the `focusgroupstart` attribute manipulation and feel free to remove `nomemory` as you see fit, but it’s still recommended to use `focusin` event on the focusgroup owner element to update selection states.

## Advanced usage

The `polyfill()` and `polyfillBodyAndObserve()` functions can be a bit heavy-handed, and some of what they do may overlap with logic your application already has. If most of the following statements are true, the lower-level `FocusGroup` API documented in this section may be a better fit:

* Your code already maintains its own list of focusgroup items — often the case when you also need to manage selection.
* You’re using focusgroup on a component whose definition is fixed, so you don’t need the polyfill to read the `focusgroup` attribute and infer a definition.
* You already set ARIA roles on your owner and item elements yourself.

The package exports a `FocusGroup` class that handles just directional keyboard navigation and tab-stops (`tabindex`). You supply:

1. The owner element.
2. A `FocusGroupItemCollection` — an adapter that exposes your items to `FocusGroup`.
3. An options bag with the `definition`, and optional decoration hooks.

### Implementing a `FocusGroupItemCollection`

`FocusGroupItemCollection` is an interface — `FocusGroup` only depends on the shape of the object you pass in, not on any specific implementation. You can implement it however is most natural for your code: as a plain object literal, a class, an instance of an existing data structure with the right methods bolted on, or anything else that satisfies the contract.

The minimum surface is `items()`, `first()`, `last()`, `next()`, `previous()`, and `contains()`. Optional members add support for segments, mutation observation, and a designated start item. See the per-property JSDoc and a minimal array-backed example in [`src/focusgroup-items.js`](./src/focusgroup-items.js). For a fully featured, class-based reference implementation, see `TreeWalkerItemCollection` in [`src/tree-walker-item-collection.js`](./src/tree-walker-item-collection.js).

For `definition.itemcontrols: true`, import `FocusGroup` from
`@microsoft/focusgroup-polyfill/unstable-v2` and supply the optional `controls`
adapter. Its collection contract is documented in
[`v2/src/focusgroup-items.js`](./v2/src/focusgroup-items.js):

```js
itemCollection.controls = {
  // Sequentially eligible nested controls and their containing item boundaries.
  items: () => controlEntries, // [{ element: button, item: article }, ...]
  // Also resolve non-tabbable controls for pointer/script focus and memory.
  itemForNode: (element) => controlToItem.get(element) ?? null,
};
```

`FocusGroup` applies focus state and filtering to this model; it does not walk
the DOM to discover controls or parse their enclosing owners. The built-in linear
and grid collections supply a shared DOM adapter. Custom collections that do not
use it avoid importing its tree-walking and eligibility code.

When multiple bundle versions coexist, controls inside a nested owner with a
legacy observer protocol remain unfiltered by enclosing itemcontrols owners.
Legacy observers cannot distinguish suppression writes from authored tabindex
changes; preserving their own navigation takes precedence over outer filtering.
Use the same current bundle version for all owners to get full nested filtering.

### Constructing a `FocusGroup`

```js
import { FocusGroup } from "@microsoft/focusgroup-polyfill";

const owner = document.querySelector("my-tablist");
const focusGroup = new FocusGroup(owner, itemCollection, {
  definition: {
    behavior: "tablist",
    wrap: false,
    axis: "inline",
    memory: false,
  },
});
```

If you don’t need the polyfill to infer ARIA roles (because your component already sets them), simply omit `decorateOwner` and `decorateItem`. Each hook receives `(element, behavior)` during decoration. The V2 class additionally calls both hooks with `(element, null)` on teardown:

```js
new FocusGroup(owner, itemCollection, {
  definition: { behavior: "toolbar" },
  decorateOwner: (el, behavior) => {
    if (el.hasAttribute("role")) {
      // Don’t infer role if the element has an explicit role.
      return;
    }

    if (!behavior || behavior === "none") {
      el.removeAttribute("role");
    } else {
      el.setAttribute("role", behavior);
    }
  },
});
```

### Reacting to changes

`FocusGroup` does not observe the DOM on its own — it relies on the collection (or your application) to tell it when to reconcile. Whenever your item list, the focusgroup definition, or an item’s author-set `tabindex` changes, call `update()`:

```js
// Items added or removed.
myItems.push(newItem);
focusGroup.update();

// The component’s focusgroup definition changed.
focusGroup.update({
  definition: { behavior: "tablist", wrap: true, memory: true },
});

// One or more items’ author-set `tabindex` changed and should be re-snapshotted.
focusGroup.update({ authorTabindexChanges: [changedItem] });
```

If your collection has its own observation (e.g. a `MutationObserver`), it can call `focusGroup.update()` directly — `TreeWalkerItemCollection` does this.

In the V2 class, the owner-decoration hook runs after each collection rebuild and receives the
optional `valid` property as its third argument. This keeps inferred grid roles
in sync with changing topology, not just changes to the behavior definition.

## Testing

See [TESTING.md](./TESTING.md) for details on how to test this project.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Support

See [SUPPORT.md](./SUPPORT.md).
