# `products.json` — a specs folder per product

Opt-in config for a repo that holds **several products**, each with its own
releases. Each product keeps its specs in its own lifecycle folders
(`backlog/`, `in-progress/`, `complete/`, `cancelled/`), so
`ls <specsDir>/backlog/` is that product's backlog, and a product can later
leave for its own repo with its specs.

**While this file is absent nothing changes**: every spec lives under
`specs/`, exactly as before.

**Adopt it** by copying `products.json.example` to `products.json` here and
editing it.

## Fields

```jsonc
{
  "products": {
    // The key is what a spec's `> **Product:**` header names, and what a
    // provider's own per-product settings (e.g. azure.products.<key>) use.
    "app": {
      // Where this product's buckets live, relative to the project. It must
      // stay inside the project and outside specs/.core. One product may keep
      // `specs`, so the existing specs need no move.
      "specsDir": "specs",
      // Three letters, unique. Shown in status, tada and epic tables, and the
      // value of the {product} token in branch.pattern (lower-cased).
      "code": "APP"
    },
    "service": { "specsDir": "services/service/specs", "code": "SVC" }
  },
  // Where a spec goes when no product is named. Required with two or more.
  "defaultProduct": "app"
}
```

## What stays shared

`specs/.core/` stays where it is, whatever the products say: one tracker
connection, one `env.config.json`, one gating config, and one base-snapshot
store. Only the buckets and `ideas.md` belong to a product.

## Rules

- **A spec's product is the folder it sits in.** The `Product:` header is a
  cross-check. A mismatch is reported, and never silently fixed.
- **Spec names are unique across products.** A bare name resolves from any
  product. A name held by two products is refused, naming both.
- **A product whose folder doesn't exist yet is empty, not an error.** The
  first spec written into it creates the folder.
- **A malformed file is refused as a whole.** `skitterspec products` names the
  problem. Nothing falls back to `specs/` without saying so.

`skitterspec products` prints what this file resolves to (`--json` for tools).
