# 0008 — Local timezone serialization is blocked by the determinism contract

- **Status:** unresolved product-authority contradiction
- **Date:** 2026-08-31
- **Milestone:** 4C — whole-message serialization and projection kernel
- **Tracks:** `CONTRADICTION-006`

## Conflict

Product Doctrine §9.1 makes `"local"` a `SerializationContext.timezone` value. Section 9.2 promises
byte-identical serialization across every supported runtime and platform when all context fields
are equal.

The string `"local"` supplies neither an offset nor a time-zone identifier. Identical contexts on
hosts in different zones therefore produce different RFC 5322 Date fields if the implementation
consults host state. That violates the promise even though all stated inputs are equal.

## Milestone boundary

Milestone 4C formats `"utc"` and explicit numeric-minute offsets. Its internal result reports
`CONTRADICTION-006` for `"local"`. It does not alias local to UTC, capture ambient host state, use
locale formatting, or add a hidden input.

Product stewardship must redefine one of the conflicting clauses before local mode can emit bytes.
