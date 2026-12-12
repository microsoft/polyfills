# Testing the polyfill

## Overview

The project uses [Playwright](https://playwright.dev) for testing. There are three groups of tests:

* `src/**/*.spec.js` (outside `src/polyfill-tests`) are unit tests for utilities
* `src/polyfill-tests/**` are regression tests for polyfill implementation details. See
  [Polyfill implementation regressions](./tests/README.md#polyfill-implementation-regressions)
* `tests/**` are tests ported from
  [Web Platform Tests](https://github.com/web-platform-tests/wpt/tree/master/html/interaction/focus/focusgroup)
  as integration tests to make sure the polyfill behaves correctly as per
  [`focusgroup` spec](https://open-ui.org/components/scoped-focusgroup.explainer/)
    * These tests are also run against Chrome Canary, in which the polyfill would disable itself based on feature
      detection, so they reflect how `focusgroup`’s native implementation

## V1 and unstable V2 layout

Stable (V1) and [unstable V2](./README.md#unstable-v2-features-opt-in) code and
tests are kept in separate directories. V2 source and V2 behavior tests live in
`v2/` directories. The root of `src/polyfill-tests/` contains only the shared
`utils.js`, `bundle-compatibility.spec.js`, which checks that V1, V2 and
older bundles coexist and passes `{ unstableV2: true }` explicitly where it
needs it, and `test-build-routing.spec.js`, which checks that every polyfill
spec loads the `FOCUSGROUP_TEST_BUILD` build when it is set.
`src/polyfill-tests/v2/batched-writes.spec.js` exercises the shared
managed-write batching and observer protocol, but lives in `v2/` because its
fixtures use `feed`.

| | V1 and shared | Unstable V2 |
| --- | --- | --- |
| Source | `src/*.js`, `src/shadow-utils/` (entrypoint `src/index.js`) | `src/v2/` (entrypoint `src/v2/index.js`, built as `build/unstable-v2*.mjs`) |
| Unit tests | `src/utils.spec.js`, `src/shadow-utils/*.spec.js` | `src/v2/utils.spec.js` |
| Polyfill regressions | `src/polyfill-tests/bundle-compatibility.spec.js` (cross-bundle compatibility), `src/polyfill-tests/test-build-routing.spec.js` (`FOCUSGROUP_TEST_BUILD` routing) | `src/polyfill-tests/v2/*.spec.js` |
| WPT-style behavior | `tests/*.spec.js` | `tests/v2/*.spec.js` |

`setupPage()` in `tests/utils.js` and `src/polyfill-tests/utils.js` imports the
stable V1 build unless passed `{ unstableV2: true }`. The helpers in
`tests/v2/utils.js` and `src/polyfill-tests/v2/utils.js` re-export the same
functions with `setupPage()` defaulting to the unstable V2 build.

`tests/types/consumer.ts` checks the public types of every `package.json#exports`
subpath, stable and `/unstable-v2` together, and `tests/types/stable-consumer.ts`
checks that the stable entrypoint does not declare the unstable V2 global. Both
are compiled by `src/polyfill-tests/v2/unstable-v2-opt-in.spec.js`.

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

To run only the V1 and shared tests (every spec outside a `v2/` directory):

```sh
npm test -- '^(?!.*/v2/)'
```

To run only the unstable V2 tests:

```sh
npm test -- tests/v2/ src/polyfill-tests/v2/ src/v2/
```

Each Playwright project runs both sets, so the two commands together run the
whole suite. Add `--project=<name>` to limit either set to one browser.
