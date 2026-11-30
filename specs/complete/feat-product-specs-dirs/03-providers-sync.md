---
github_issue_id: "#363"
---

# Phase 3 — Providers and sync ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `spec-sync` in every provider finds, plans, pushes and lists specs
in any product root, and Azure files by the folder's product. Proven by each
provider's sync tests over the two-product fixture.

## Tasks

- [x] Route `provider-kit/src/{specs,list-rows}.js` and
      `sync-core/src/{normalize,retarget,summary}.js` through `products.js`.
- [x] Route `linear/src/cli-sync.js` (~l.935, 1333) and every other provider
      `cli-sync.js` spec walk through the same helper.
- [x] Azure: take the product from the folder, keeping the `Product:` header
      as a cross-check. `spec-sync plan` warns on a mismatch and files by the
      folder. With no `products.json`, keep today's header-driven behaviour
      unchanged.
- [x] Make `spec-sync products` read the base products. It shows each
      product's code, `specsDir` and provider `areaPath`, and warns on an
      `azure.products` key that the base doesn't declare.
- [x] Tests: each provider's `plan`/`linked` find a spec under a non-default
      `specsDir`; Azure takes the area from the folder; a mismatch warns; and
      a stays-silent test that an existing `azure.products`-only config is
      unchanged. Run `pnpm build && pnpm test` until green.
