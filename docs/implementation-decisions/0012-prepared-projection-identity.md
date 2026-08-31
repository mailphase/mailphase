# 0012 — preparation trusts the serialization projection identity

- **Status:** accepted implementation-governance decision
- **Date:** 2026-08-31
- **Milestone:** 5B — PreparedSubmission and capability-gate kernel
- **Authority:** Product Doctrine §12.2 and §13.3

Product Doctrine §12.2 freezes `transmitted` and `archival` as deliberately distinct serialization
projections. Only `transmitted` bytes may enter a `PreparedSubmission`; archival bytes include the
sender's private Bcc record and are never transport input.

Milestone 4C records that distinction structurally on its serialization result. Milestone 5B uses
that projection identity as the preparation authority:

```text
projection === transmitted → eligible for preparation
projection === archival    → synchronous TypeError
```

Preparation does not scan MIME or search bytes for a `Bcc:` string, does not strip headers, and does
not regenerate a transmitted form. Byte inspection would be an unreliable substitute for the
semantic tag: an archival message with no Bcc recipients could happen to contain the same bytes,
while a textual body may legitimately contain the characters `Bcc:`.

No frozen public error class or machine code exists for this programmer mistake, so the internal
constructor uses an ordinary `TypeError`. This decision adds no public API or product semantic; it
records how the already-frozen projection rule is enforced.
