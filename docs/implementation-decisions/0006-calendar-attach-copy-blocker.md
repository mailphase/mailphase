# 0006 — Default calendar attach-copy placement is unresolved

- **Status:** unresolved — final calendar tree placement blocked
- **Date:** 2026-08-30
- **Milestone:** 4B — MIME tree and multipart assembly kernel
- **Tracks:** `conformance/v1/CONTRADICTIONS.md` → `CONTRADICTION-005`
- **Kind:** product-authority contradiction; no default tree has been selected

## Conflict

Product Doctrine §7.2 row 9 freezes `text + html + calendar` as an alternative containing
`text/plain`, `text/html`, and `text/calendar`, with no outer mixed level. Section 7.4 freezes
`calendar.attachCopy` as defaulting to `true` and says a true value adds an `application/ics`
attachment at the outer mixed level as well as the calendar alternative.

The same default input therefore requires both an alternative-only tree and a mixed tree with a
duplicate calendar attachment.

The corpus demonstrates explicit choices without settling the default: `mime.09` explicitly uses
`attachCopy: false` and expects alternative-only bytes; `mime.10` explicitly uses
`attachCopy: true` and expects the application/ics copy at the outer mixed level.

## Rejected local interpretations

Milestone 4B does not change the default, add an implicit "only with ordinary attachments" rule,
treat §7.2 row 9 as though it said `attachCopy: false`, change either authored case, or choose the
golden that is easiest to reproduce.

## Implementation consequence

The internal serializer kernel may format a `text/calendar; method=<METHOD>; charset=UTF-8` leaf,
but any requested final MIME tree containing calendar data reports `CONTRADICTION-005` as blocked.
The primitive adapter reports `calendarTree: blocked` for both `mime.09` and `mime.10`; full
message serialization remains `notEvaluated`.

Product stewardship must reconcile §7.2 and §7.4 before calendar tree placement or attach-copy
behavior is implemented.
