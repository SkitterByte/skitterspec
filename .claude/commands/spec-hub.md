---
description: The hub's links — one page for every project on this machine, at an address that survives a restart. Prints local, network and remote, and whether it is running
allowed-tools: Bash(pnpm exec skitterspec hub url:*)
disable-model-invocation: true
---
!`pnpm exec skitterspec hub url --qr`

Relay the engine output above verbatim. Add nothing and run nothing else.

**It prints, and nothing more.** It does not start the hub: where the output
says it is not running, `skitterspec hub start` in a terminal is what starts
it, once per machine.

**The QR code is the phone's way in.** It encodes the best link a phone can
reach: the tailnet name where there is one, else the network address. Over
the tailnet it opens with nothing asked; on the LAN it asks once for the hub
password (`skitterspec hub password`), and the phone is in from then on.

**The link is the same every time.** It is the bare
`http://<machine>:7790/`, with no token in it, so it can be bookmarked on this
machine and on a phone.

**Only you can run it**, for `/spec-board`'s reason: there is no judgement to
apply, so no model turn is spent finding one.
