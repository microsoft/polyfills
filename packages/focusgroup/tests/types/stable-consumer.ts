// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

// Type-checked (not run) with `strict` by
// `src/polyfill-tests/v2/unstable-v2-opt-in.spec.js`, on its own: a consumer
// of the stable entrypoint alone gets no unstable V2 declarations. Each
// `@ts-expect-error` must keep rejecting the line that follows it.

import { polyfill } from "@microsoft/focusgroup-polyfill";

polyfill();
// @ts-expect-error Only the unstable V2 entrypoint declares this global.
globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = true;
