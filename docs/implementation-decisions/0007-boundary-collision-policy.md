# 0007 — Colliding MIME boundaries are refused

- **Status:** accepted implementation-governance decision
- **Date:** 2026-08-30
- **Milestone:** 4B — MIME tree and multipart assembly kernel
- **Tracks:** `conformance/v1/CONTRADICTIONS.md` → `CORPUS-GAP-002`, case `bnd.02`
- **Kind:** selection between two outcomes explicitly permitted by the frozen corpus

## Decision

When a boundary supplied to the MIME kernel collides with the fully encoded material it would
delimit, v1 throws `BoundaryCollisionError` with code `MP_BOUNDARY_COLLISION`.

The kernel does not regenerate. It calls the boundary provider once for each multipart node in
pre-order, validates and reserves that value, serializes the children, and refuses the assembly if
the value could be interpreted as a delimiter or delimiter prefix at the start of a child line.

## Why this is not a product semantic change

The frozen `bnd.02` case expressly permits either regeneration or
`MP_BOUNDARY_COLLISION`; it requires only that colliding output is never emitted. The doctrine does
not specify how regeneration would obtain a replacement, and `CORPUS-GAP-002` records that gap.
Choosing the error branch preserves determinism without inventing a retry count, replacement path,
or provider-call protocol.

No authored case, golden, or product doctrine text changes as a result of this decision.
