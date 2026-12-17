---
github_identifier: "#636"
github_url: "https://github.com/SkitterByte/skitterspec/issues/636"
---

# Bug: the reply box prints a raw HTML error page

> **Type:** Bug
> **Name:** bug-reply-raw-error (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/636
> **Author:** Reuben Greaves
> **Raised:** 2026-12-17
> **Area:** packages/common/src/env/specpage.js (REPLY_SCRIPT)
> **Docs:** none: the docs say a refusal is said in the box, which stays true

## Symptom

Pressing Send in a thread's reply box, against a server that answered
`501` with an HTML error page, filled the box's error line with the whole
document: `<!DOCTYPE HTML> <html lang="en"> <head> … Error code: 501 …
</html>`. Seen 2026-12-17 on a demo thread served by a static file server.
The same happens for any refusal that is not a sentence: a proxy's error
page, a crash, an upstream that answers in HTML.

## Root cause

`REPLY_SCRIPT` in `packages/common/src/env/specpage.js` takes a refusal's
body as the sentence to show, whatever it is. On submit it does
`r.ok ? null : r.text()` and then `say(refused)`. The screenshot attach path
does the same through `r.text().then(function (t) { throw new Error(t) })`.
The page's own server refuses in a short `text/plain` sentence (the reply
route's 422, 413, 400 and 404 in `serve.js`), and so does the hub's
`forward failed:` 502. So the script only ever saw sentences in testing,
and nothing checks the type or length of what came back.

## Failing test (red)

`packages/common/test/reply-refusal.test.js` runs the reply script in a vm
over a fake reply form with a typed note:

- an HTML `501` is said as one line naming the status, ending
  `Your text is kept.`, and the note stays in the box
- a `text/plain` refusal too long to be a sentence is said as its status
- the attach path no longer throws the raw body
- stays silent: the server's own `422` sentence is still said as it came

Run: `node --test packages/common/test/reply-refusal.test.js`

```
✖ an HTML error page is said as one line naming its status, and the note is kept
  AssertionError [ERR_ASSERTION]: no markup reaches the box
✖ a text refusal too long to be a sentence is said as its status
  AssertionError [ERR_ASSERTION]: The input did not match the regular expression /502/.
✖ the screenshot attach path reads its refusal the same way
```

## Fix

- [x] Add one `refused(r)` helper to `REPLY_SCRIPT`: the body when the
      response is `text/plain` and at most 300 characters on one line;
      otherwise `Not sent: the server answered <status>. Your text is kept.`
- [x] Use it on the submit path and the screenshot attach path
- [x] Failing test now passes (GREEN); run `pnpm build` and `pnpm test`,
      and confirm there are no regressions

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | thread reply box: how a refusal is said |

## Changelog

- 2026-12-17 — Bug reproduced; failing test added (red).
- 2026-12-17 — Fixed: one refused() helper says a non-sentence refusal as its status, on reply and attach; test green.
- 2026-12-17 — Completed; fix done, tests green.
