# Testing the polyfill

## Overview

The project uses [Playwright](https://playwright.dev) for testing. There are two groups of tests:

* `src/**/*.spec.js` are unit tests for utilities
* `tests/**` are tests ported from
  [Web Platform Tests](https://github.com/web-platform-tests/wpt/tree/master/html/interaction/focus/focusgroup)
  as integration tests to make sure the polyfill behaves correctly as per
  [`focusgroup` spec](https://open-ui.org/components/scoped-focusgroup.explainer/)
    * These tests are also run against Chrome Canary, in which the polyfill would disable itself based on feature
      detection, so they reflect how `focusgroup`’s native implementation

Stable tests match the tree before `53d8a15` (the grid-support commit). Stable
source has the same behavior, refactored so V2 can extend it. V2 implementation lives in `v2/src/`. Following the same split,
V2 browser-behavior tests live in `v2/tests/`, while tests that check
implementation state live next to their modules as `v2/src/<module>.spec.js` or
`v2/src/<module>.<topic>.spec.js`. Unlike the stable unit tests, the V2 specs in
`v2/src/` also run in the shadowless and Canary projects.
The V2 tests load `unstable-v2` rather than the stable entrypoint. See
[`v2/tests/README.md`](v2/tests/README.md) for native comparison and benchmarks.
The demo also loads V2 so its feed and grid examples remain interactive.

Run the stable and V2 suites together with `npm test`, or select just V2:

```sh
npm test -- --project=chromium 'v2/'
```

Both entrypoints reuse unchanged shadow DOM traversal and utility functions.
V2's `FocusGroup`, `TreeWalkerItemCollection`, and shadow `MutationObserver`
extend the stable classes through their `_`-prefixed protected members and
override hooks. V2 keeps its observer protocol and native-support policy
separate.

## Prerequisites

1. Install the repo if you haven’t:

    ```sh
    npm ci
    ```

2. Install browser binaries needed for Playwright tests:

    ```sh
    npx playwright install
    ```

3. Install Chrome Canary manually, as Playwright cannot install it automatically.


## Running the tests

This will run Playwright tests.

```sh
npm test
```

If you’d like to run with UI mode:

```sh
npm test -- --ui
```
