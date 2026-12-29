Tests in this directory are converted from Web Platform Tests:
https://github.com/web-platform-tests/wpt/blob/master/html/interaction/focus/focusgroup/

All tests in this directory need to work when FocusGroup is natively supported and when it’s not.
Tests should focus on user-driven behaviors, and don’t check on polyfill specific mechanism like
`tabindex` values, `data-fg-*` attributes, etc.
