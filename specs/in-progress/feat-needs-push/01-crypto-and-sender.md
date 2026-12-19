---
github_issue_id: "#585"
---

# Phase 1 — Web Push crypto and the sender ✅

> Spec: [00-overview.md](00-overview.md)
> **Status:** Done

**Goal:** the relay can encrypt and send one Web Push message with no dependency. Proven against the RFC test vectors and a stub push service.

## Tasks

- [x] Add `packages/relay/src/push.js`: VAPID key pair mint (P-256), the RFC 8292 `Authorization` header (ES256 JWT, 12h expiry, `sub` from relay config), and RFC 8291 `aes128gcm` payload encryption
- [x] Keep the key pair in `store.js`, minted on first use; a key file that will not parse is cannot-tell: refuse to push and say so, never mint over it
- [x] `send(subscription, payload)`: POST with `TTL`, `Urgency: high` and a 10s timeout; return `sent`, `gone` (404/410) or `failed` with the status
- [x] Add `push-crypto.test.js`: the RFC 8291 appendix vector decrypts, the JWT verifies with the public key, a corrupt key file refuses
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.
