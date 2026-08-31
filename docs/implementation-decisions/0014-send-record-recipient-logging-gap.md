# 0014 — result records use the safe hashed-recipient default only

- **Status:** accepted safe subset; plaintext opt-in remains blocked
- **Date:** 2026-08-31
- **Milestone:** 5C — Total SendResult runtime and result helpers
- **Authority:** Product Doctrine §§15.2, 15.5, 17.5, 21.4, 24.1 and 26.3

The frozen `SendResult.toJSON()` signature is synchronous and parameterless. The doctrine also
says recipient addresses appear only when `logRecipients: true`, but no result, helper, transport,
observer or constructor signature owns that option. The environment variable in §26.3 is
described for events, not as mutable global input to an already-created result.

Milestone 5C implements only the fully authoritative safe default. Every recipient-address
occurrence in a `SendRecord` is replaced with
`sha256(lowercased addr-spec)[0:16]`. Result serialization neither reads environment state nor
adds an options parameter. Plaintext-recipient records remain unimplemented until product
authority assigns `logRecipients` to a lifecycle owner.

This is recorded as `AUTHORITY-GAP-004` in `conformance/v1/CONTRADICTIONS.md`.
