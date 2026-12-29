// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import * as v2 from "@microsoft/focusgroup-polyfill/unstable-v2";
import * as minified from "@microsoft/focusgroup-polyfill/unstable-v2/minified";
import * as shadowless from "@microsoft/focusgroup-polyfill/unstable-v2/shadowless";
import * as shadowlessMinified from "@microsoft/focusgroup-polyfill/unstable-v2/shadowless-minified";
import * as shadowlessUnminified from "@microsoft/focusgroup-polyfill/unstable-v2/shadowless-unminified";
import * as unminified from "@microsoft/focusgroup-polyfill/unstable-v2/unminified";

for (const api of [
  v2,
  minified,
  shadowless,
  shadowlessMinified,
  shadowlessUnminified,
  unminified,
]) {
  api.polyfill(document.body);
  api.polyfillBodyAndObserve();
  api.supportsFocusGroup("grid");
  api.supportsFocusGroup("feed");
  api.supportsFocusGroup("itemcontrols");
}

globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = true;
// @ts-expect-error The native-V2 opt-in is a boolean, not a string.
globalThis.__FOCUSGROUP_POLYFILL_ALLOW_NATIVE_V2__ = "true";
