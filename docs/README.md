# docs/

Marketing + docs site for **skitterspec** and the **skitterspec-linear**,
**skitterspec-jira**, **skitterspec-github** and **skitterspec-azure-boards**
supersets.

Eight pages, each self-contained — no build step, no dependencies, all CSS/JS
and the favicon inlined:

| Page | Owns |
|------|------|
| `index.html` | The landing page and the **tracker-free base**: the loop, the walkthrough, the review teaser, and getting started with no tracker. |
| `review.html` | The **review system** in full (arrives with the restructure's phase 2): the page, the verdicts, the local/network/remote tiers, and the pass-back. |
| `runbook.html` | The **runbook**: what runs where (the hub, each project's review server and host, hosted sessions and tabs), a day as a template, an *Is it stuck?* triage table, then the autonomous approach: two human touches per feature, the board's five groups, the wait grammar (`Blocked on:` kinds, dates, `Proven by:`), proof phases, and the periodic check. Generic, with no project's details. |
| `hub.html` | **The hub**: one server per machine and its page. Starting it, the three doors and the kept link, the three views (by status, by project, yesterday and today), what a row links to, and what the page will not do or claim. |
| `reference.html` | The **command reference**, whole on one page: every lifecycle skill and every `spec-env` engine verb, so one page still answers "what are all the commands?". |
| `linear.html` | The **Linear superset**, end to end: a new team, `/spec-linear-setup`, the API key, checking with `spec-sync doctor`, and repairing a renamed team with `spec-sync retarget`. |
| `github.html` | The **GitHub superset**, end to end: the Projects v2 board that carries workflow state, the classic token, `/spec-github-setup`, `spec-sync doctor`, and CI-driven GitHub Releases. |
| `jira.html` | The **Jira Cloud superset**, end to end: `/spec-jira-setup`, the email + API-token pair, statuses moved by workflow transition, and checking with `spec-sync doctor`. |
| `azure-boards.html` | The **Azure Boards superset**, end to end: `/spec-azure-boards-setup`, the PAT, and checking with `spec-sync doctor`. |

The pages share one nav (Home · Review · Reference · Linear). Two sibling assets support link previews: `og.png` (the 1200×630 social
card, referenced by absolute URL because scrapers require a real raster image)
and `favicon.svg` (the icon source; also inlined into `index.html`). It all lives
outside the `packages/*` pnpm workspace glob, so it has no effect on
`pnpm install` or the release tooling.

`og.png` is regenerated from `../scratchpad`-style source by screenshotting an
HTML card at 1200×630 with headless Chrome — re-render it if the headline or brand
changes.

> Named `docs/` (not `site/`) because branch-based GitHub Pages only serves the
> repo root or a `/docs` folder — an arbitrary `/site` folder isn't selectable.

## Preview locally

Just open the file:

```
open docs/index.html          # macOS
open docs/linear.html
```

Or serve them (any static server works — needed if you want the cross-page links
to behave exactly as deployed):

```
npx serve docs
```

## Deploy (GitHub Pages, no CI needed)

1. Repo **Settings → Pages**.
2. **Source:** Deploy from a branch.
3. **Branch:** `main`, **Folder:** `/docs`.

GitHub serves `docs/index.html` at the site root and every other page at its
filename (`/reference.html`, `/linear.html`, …) — no extra configuration for
the additional pages. (No `.nojekyll`
needed — both are self-contained files with no `_`-prefixed asset paths.)

Prefer to keep an arbitrary folder name / more control? Switch the Pages source to
**GitHub Actions** and add `.github/workflows/pages.yml` using
`actions/upload-pages-artifact` pointed at the folder — but for a single static
file the `/docs` branch deploy above is the least machinery.

## Editing

Both pages are theme-aware (light/dark, with a manual toggle), responsive, and
respect `prefers-reduced-motion`. Keep them dependency-free — inline any new CSS
or JS rather than linking a CDN. `og.png` is shared deliberately: one social card
for the project, with only `og:url` and the title/description differing per page.

**Content is verified by test, not by a version note.** `scripts/docs-claims.test.js`
asserts that every `spec-sync` verb and every `/spec-…` skill named on either page
really exists in the engine, that no in-page or cross-page link is dead, that
neither page fetches anything off-origin, and that each carries its own canonical
`og:url`. Those hold at any version, which a pinned number does not — this note
used to read "verified against v13 / v6" long after both had moved on.

Two things the tests cannot check, so check them yourself when editing: that the
prose is still true, and that the pasted command output still matches what the
command prints.

**When to re-check is answered by git, via each page's coverage block.** Every
page opens with a `<!-- coverage -->` comment: `covers`, the repo-relative globs
of the code the page describes, and `verified`, the commit someone last read the
page against. `node scripts/docs-freshness.js stale` (run as part of
`scripts/release.js`) lists pages whose covered code has commits since their
`verified`; `impact [base]` lists pages a branch changed out from under. Both
are advisory and always exit 0 — a hit means *re-read this page*, not *this page
is wrong*. After re-reading, fix whatever moved and run
`node scripts/docs-freshness.js verify <page>` to stamp it — even when nothing
moved, since a re-read with no stamp is invisible to `stale`. `impact` runs at
every spec completion, as this repo's `complete.checks` entry. A stamp made on a
spec branch survives the rebase that lands it: `stale` matches the rewritten
commit to its twin on HEAD by patch-id, and says `cannot tell` when there is
none.

This does not reopen the no-version-notes rule above. That rejected a
**displayed** claim, which rots visibly and helplessly; `verified` is
machine-read input to the stale report, and its aging is precisely what makes
the report fire. The one blocking check lives in `scripts/docs-freshness.test.js`:
a `covers` glob matching no tracked file fails the build, because a dead glob
would silence both reports for that page for good.
