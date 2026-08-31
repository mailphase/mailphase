# 0010 — Custom-header Message-ID values need runtime reification

- **Status:** unresolved authority gap
- **Date:** 2026-08-31
- **Milestone:** 4C — whole-message serialization and projection kernel
- **Tracks:** `AUTHORITY-GAP-003`

The public `HeaderValue` union distinguishes ordinary `string` from branded `MessageId`, but the
brand is erased at runtime. A future `compose()` cannot determine whether one string should be
RFC-2047/unstructured-formatted or angle-bracketed as a Message-ID without guessing from syntax.

The 4C byte kernel avoids that guess because its already-normalized internal model uses explicit
tagged variants, including `messageIds`. Both byte paths are implemented and tested. This decision
does not change the public contract and does not resolve how public input becomes those variants.
That normalization remains blocked until product authority supplies a reified representation or a
different unambiguous rule.
