Tests in this directory exercise keyboard navigation and computed accessibility
semantics. They are converted from Web Platform Tests, with V2 cases for behavior
not yet covered there:
https://github.com/web-platform-tests/wpt/blob/master/html/interaction/focus/focusgroup/

`*.spec.js` in this directory test the stable (V1) entrypoints only. Tests for
the unstable V2 entrypoints are in [`v2/`](./v2/). See
[TESTING.md](../TESTING.md#v1-and-unstable-v2-layout) for the layout of all V1
and V2 code and tests, and for commands that run each set separately.

## Stable and unstable V2 entrypoints

The default build entrypoints (`/build/index.mjs`, `/build/index-shadowless.mjs`
and their `.min.mjs` variants) are V1-only. They ignore `grid`, `feed`,
`itemcontrols` and `noitemcontrols`. V2 behavior is only polyfilled by the opt-in
`@microsoft/focusgroup-polyfill/unstable-v2` entrypoints, which are built to
`/build/unstable-v2.mjs`, `/build/unstable-v2-shadowless.mjs` and their
`.min.mjs` variants.

V2 tests track an unstable proposal. As the
[unstable V2 warning](../README.md#unstable-v2-features-opt-in) states, the
`/unstable-v2` API, supported tokens, DOM/ARIA behavior and defaults may change
or be removed in a minor release without being a SemVer breaking change. V2
expectations can therefore change in a minor release along with the proposal;
breaking changes to V1 (stable entrypoint) expectations still require a major
release.

`setupPage(page, project, html, { forcePolyfill, unstableV2 })` in
[`utils.js`](./utils.js) imports the V1 build for the project by default. Pass
`unstableV2: true` to import the unstable V2 build. `buildSpecifier(project,
{ unstableV2, minified })` returns the matching module path for tests that
import a bundle themselves. Specs in [`v2/`](./v2/) import
[`v2/utils.js`](./v2/utils.js) instead, which re-exports the same helpers with
`setupPage()` defaulting to `unstableV2: true`, so every test there covers the
V2 build: `grid.spec.js`, `itemcontrols.spec.js`, `itemcontrols-nesting.spec.js`,
`feed.spec.js` (the `feed` behavior token) and `role-inference.spec.js` (roles
inferred for `feed` items). The V1 cases of the behavior-token and
role-inference tests stay in `behavior-token.spec.js` and
`role-inference.spec.js` in this directory.

The polyfill regression helper in
[`../src/polyfill-tests/utils.js`](../src/polyfill-tests/utils.js) also defaults
to the stable entrypoint, and
[`../src/polyfill-tests/v2/utils.js`](../src/polyfill-tests/v2/utils.js)
defaults to `unstableV2: true` for the V2 regression specs next to it.
`../src/polyfill-tests/v2/unstable-v2-opt-in.spec.js` covers the opt-in
boundary:

- The stable standard, shadowless and minified bundles leave `grid` and `feed`
  untouched and treat `toolbar itemcontrols` as a plain V1 toolbar, including
  native toolbar deferral.
- The unstable V2 bundles polyfill all V2 features and respect
  `__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__`.
- Stable and unstable bundles loaded on the same page coexist, in either load
  order, with both `polyfill()` and `polyfillBodyAndObserve()`: V2 takes over
  V1 owners that use V2 features and the page-wide observers, and V1 never
  downgrades them.
- The emitted declarations and bundles keep V2 out of the stable surface, and
  every `package.json#exports` subpath resolves to its entrypoint's runtime and
  types.

## Browser-behavior fixtures

`v2/itemcontrols.spec.js` checks actual Tab/Shift+Tab entry, active-item controls,
`noitemcontrols`, nested control eligibility, and grid roles after mutations.
Assertions do not depend on polyfill-added roles, tabindex values, or markers.

Run the same E2E fixtures without importing any polyfill to compare with a native
implementation (requires a Canary installation with focusgroup enabled):

```sh
FOCUSGROUP_NATIVE_ONLY=1 npm test -- --project="Google Chrome Canary" '/focusgroup/tests/'
```

Native-only mode does not replace feature detection or relax expectations.
Canary 157.0.8102.0 with experimental web platform features enabled reports the
tokens as supported, but differs from the current explainers in these fixtures:

- `v2/itemcontrols.spec.js`: Tab visits inactive items/actions; reverse entry lands
  on an action rather than the selected item boundary. V2's
  [itemcontrols rules](https://open-ui.org/components/focusgroup-v2.explainer/#itemcontrols)
  require active-item filtering and boundary entry.
- `v2/grid.spec.js`: directional navigation is a no-op in the compared fixtures.
  The [V2 directional operations](https://open-ui.org/components/focusgroup-v2.explainer/#grid-directional-navigation)
  remain the expected behavior.
- `v2/itemcontrols.spec.js`: hiding the sole target inside a rendered cell leaves
  the native owner exposed as `grid`, contrary to the
  [invalid-state rules](https://open-ui.org/components/focusgroup-v2.explainer/#grid-state-and-invalid-structures).
  Hiding an entire structural cell is different: exclusion precedes
  rectangularity and can leave a smaller valid grid. That is not a browser
  discrepancy; the tests cover both cases separately.
- `role-inference.spec.js`: a button in an inferred listbox remains `button`.
  V1 permits the mapped `option` role, which appears in the current
  [ARIA-in-HTML button allowlist](https://www.w3.org/TR/html-aria/#el-button).

These are reproducible differences from the cited proposals, not an assertion
that every failure establishes a Chromium defect. Keep failures visible when
comparing engines; the ordinary test mode retains the package's native-deferral
policy, which polyfills V2 behaviors and the `itemcontrols`/`noitemcontrols`
modifiers even where the browser reports support for them.

`pressTab()` uses Option on macOS WebKit only for sequences that include native
buttons/controls. Polyfilled item boundaries with explicit tabindex work with
plain Tab; the helper also needs to visit unmodified controls and outside
buttons, which Safari otherwise skips.

## Polyfill implementation regressions

Implementation-specific tests live in [`../src/polyfill-tests`](../src/polyfill-tests/),
separately from these browser-behavior fixtures. Its root contains only the
shared [`utils.js`](../src/polyfill-tests/utils.js), the cross-bundle
compatibility spec (`bundle-compatibility.spec.js`) and
`test-build-routing.spec.js`, which checks that every spec loads the
`FOCUSGROUP_TEST_BUILD` build when it is set; all V2 specs, including
`batched-writes.spec.js`, are in
[`../src/polyfill-tests/v2`](../src/polyfill-tests/v2/). Spec paths below are
relative to `src/polyfill-tests`. Their shared setup deliberately
disables native support detection so even Canary tests the polyfill itself;
native feature-policy tests install their own support matrices with own-property
`focusGroup` stubs rather than assigning to its native PutForwards setter.
All six standard/shadowless projects include these tests.

`v2/itemcontrols-config.spec.js` covers behavior/modifier configuration, authored
tabindex parsing against native IDL behavior, the demo examples, and a
model-backed `FocusGroup` whose item controls do not require any DOM tree walking.
`v2/itemcontrols-focus.spec.js` covers reverse grid entry followed by Tab,
synchronous author focus redirection (including opted-out controls and exits),
and overlapping observer registration orders for nested owners.
`v2/itemcontrols-shadow.spec.js` covers shadow-internal script/pointer focus and
listener teardown, focus inside slotted grid cells, and slot assignment changes
for shadow-owned items and controls, including dialog transitions.
`v2/itemcontrols-lifecycle.spec.js` covers dialog opening, closing and rapid
non-modal/modal transitions in feeds and grids, plus popover state changes,
dynamic `popover` attributes, and listener teardown. Popover `toggle` listeners
are attached directly because the event neither bubbles nor crosses shadow
boundaries; shadow-internal and assigned popovers are also covered.
A Chromium fullscreen regression checks that
shadow-internal fullscreen content remains a top-layer boundary even though
`document.fullscreenElement` is retargeted to its host.
The shadow-aware observer reports an empty
batch for `slotchange`, since no DOM mutation record exists under a shadow-owned
group for light-DOM reassignment. It also observes assigned subtrees for
attribute mutations, preserving authored tabindex changes (including same-value
writes) even when the assigned content is outside the owner's DOM subtree;
subscriptions are released on reassignment and disconnect.
`v2/role-inference.spec.js` covers native button semantics in grids and nested
owner roles across parent reconciliation and teardown.
`bundle-compatibility.spec.js` also covers mixed-bundle detached cleanup and
current feeds enclosing actual legacy toolbars. Its "current" bundle is the
minified unstable V2 build (`unstable-v2*.min.mjs`) because those cases use
feeds, while legacy fixtures keep their original `index*.min.mjs` names. It
also loads the minified stable and unstable V2 bundles together in both orders.
Legacy-owned subtrees retain
their own navigation without ancestor control suppression; current owners
continue to use full nested filtering. Set `FOCUSGROUP_LEGACY_BUILD` to built
bundles from `53d8a15` (or `88cb793`, which predates V2) to exercise the
original grid/V1 observer protocol in both load orders. Without it those cases
are skipped.

`v2/itemcontrols-rendering.spec.js` covers class/style visibility changes (including
sibling selectors), ownership state, and native control eligibility.
`v2/itemcontrols-pending-mutations.spec.js` covers author changes and focus movement
in the same task, including nested owners, shadow trees, and custom element
reactions. Managed tabindex writes must not discard these pending author changes.
`v2/native-itemcontrols.spec.js` also runs in the `Google Chrome Canary` project. It
records actual feature detection and uses a deterministic toolbar-only support
stub when the browser either lacks V1 or already supports V2; an ordinary native
toolbar remains untouched by the polyfill. It also covers native takeover and
observer cleanup when `noitemcontrols` is removed, and reinstallation when it
returns. A support matrix covers `itemcontrols` and `noitemcontrols` on a V1
behavior being polyfilled unless `__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__` is set.

`v2/itemcontrols-lifecycle.spec.js` covers pending authored tabindex on subtree
removal (including shared nested controls), native deferral changing between
reservation and frame-delayed installation, detached reparenting and
reinsertion, connected moves (which retain ownership), safe repeated
`disconnect()`, grid invalidation, and destination-first transfer of decorated
items between owners. Removal cleanup restores authored attributes. `bundle-compatibility.spec.js`
always checks the legacy observer protocol. Its additional real-bundle cases
need a separately built pre-provenance version: set `FOCUSGROUP_LEGACY_BUILD` to
the absolute directory containing its `index.min.mjs` and
`index-shadowless.min.mjs`, then run that spec. Without this fixture those cases
are explicitly skipped; no historical code is downloaded during normal tests.
Both load orders exercise sibling and nested owners, arrow keys, and pending
author records during legacy focus handling. The review regression was measured
against bundles built from `f71d77b` using the same library build commands.
Set `FOCUSGROUP_TEST_BUILD` to a separately built revision to reproduce a
regression against that revision instead of the working tree; test helpers
serve its emitted modules without modifying the checkout. Builds from before
the `/unstable-v2` split have no `unstable-v2*.mjs` files, so requests for them
fall back to the matching `index*.mjs` bundle (for example
`unstable-v2-shadowless.min.mjs` → `index-shadowless.min.mjs`).

Run the isolated Chromium mutation benchmark from this package:

```sh
npm test -- --project=chromium src/polyfill-tests/v2/itemcontrols-performance.spec.js --workers=1 --repeat-each=3 --reporter=line
```

The fixture has 1,000 articles and opted-out buttons. Each of the class and inline
style cases has five warm-up toggles and twenty measured toggles. Timings include
the real mutation observer work through the next MessageChannel task, not just
the attribute assignment. The regression requires a median below 8 ms and no
managed role/tabindex/item-marker writes for measured cosmetic toggles. Raw
samples are logged and attached to the test result. Run without concurrent tests
for comparable timings; these are local interaction measurements, not a Core Web
Vitals score or a guarantee about slower devices.

The nested-toolbar benchmark adds 1,000 article owners with three controls each.
It measures text-mutation reconciliation, appending twenty nested toolbars, and
arrow navigation, including observer capture counts as the feed grows. Managed
writes capture overlapping owner observers through a root index, preserving
synchronous author reactions and the previous `beginWrite`/`endWrite` protocol.
Writes that would not change an item or control's tabindex skip the capture.
The fixed-depth fixture requires fewer than ten captures per registered
observer per reconciliation; latency medians must stay below 250 ms for
reconciliation, 400 ms for append, and 16 ms for directional dispatch.
`v2/batched-writes.spec.js` covers interleaved author reactions that repeat a
managed old/new value pair, and calls from the previous observer protocol. The
batching and protocol are shared V1 core, but its fixtures use `feed`, so it
lives in `v2/` and loads the unstable V2 build through `v2/utils.js`.
