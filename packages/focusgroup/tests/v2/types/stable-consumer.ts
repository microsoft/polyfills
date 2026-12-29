// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import {
  polyfill,
  polyfillBodyAndObserve,
  supportsFocusGroup,
} from "@microsoft/focusgroup-polyfill";

polyfill(document.body);
polyfillBodyAndObserve();
supportsFocusGroup();
// @ts-expect-error Only the V2 entrypoint declares the native-V2 opt-in.
globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = true;
