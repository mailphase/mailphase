# 0009 — `list.post: false` lacks an authoritative wire representation

- **Status:** unresolved authority gap
- **Date:** 2026-08-31
- **Milestone:** 4C — whole-message serialization and projection kernel
- **Tracks:** `AUTHORITY-GAP-002`

Product Doctrine §6.5 freezes the typed value `list.post?: string | false`, but no supplied
authority fixes the bytes for `false`. The doctrine specifies only the one-click unsubscribe
fields, and no v1 case or golden exercises no-post output.

Milestone 4C therefore emits string-valued `List-Post` and blocks `false`. It does not assume
`List-Post: NO`, omit the field, or import a convention from an external library. Product authority
must freeze the exact representation before this branch can serialize.
