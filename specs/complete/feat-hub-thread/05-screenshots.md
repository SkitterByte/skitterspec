---
github_issue_id: "#571"
---

# Phase 5 — Screenshots as attachments ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done · steps open

**Goal:** on a phone, "It didn't work" offers Screenshot, and the image reaches the agent as a file path with the reply (decision 6).

## Tasks

- [x] Accept an image on the reply route: PNG, JPEG or WebP by magic bytes (not the declared type), capped (e.g. 5 MB), refused with 413/415 otherwise
- [x] Store it under `<spec>.attachments/` with a generated name; never take a name from the client
- [x] Serve it back only as an image with `Content-Type` from the stored type and `X-Content-Type-Options: nosniff`
- [x] Show it as an attachment chip (and thumbnail) on your message; deliver the absolute path to the agent with the reply, and say so in `turn.md` so the skill reads the image
- [x] Offer the Screenshot button on phone widths; Paste output stays on desktop
- [x] Pass uploads through the hub's forward route with the same limit, and through the relay where it forwards replies
- [x] Add cases to `thread-steps.test.js`: a non-image refused, an oversized one refused, a client filename ignored, the path delivered
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] From a phone, answer a step "It didn't work" with a screenshot
  - Where: a spec waiting on a step, opened on the phone through the hub
  - Result: the agent's reply mentions what the screenshot shows
