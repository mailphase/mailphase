# 0013 — CompletionUnknown recipient-status mapping remains blocked

- **Status:** unresolved product-authority blocker
- **Date:** 2026-08-31
- **Milestone:** 5C — Total SendResult runtime and result helpers
- **Authority:** Product Doctrine §§15.2 and 15.5

Section 15.2 says a recipient outcome preserves what the server actually said. Therefore an SMTP
recipient that received a positive `RCPT TO` reply has status `accepted`. Section 15.5's
`CompletionUnknown` example instead marks every at-risk recipient `unknown`, even though DATA can
only follow successful RCPT replies.

Milestone 5C does not decide which rule the future SMTP classifier follows. Its generic result
kernel preserves explicitly supplied recipient statuses, permits `unknown` only on
`CompletionUnknown`, and can represent both the §15.2-preserving and §15.5-example shapes. It does
not rewrite `accepted` to `unknown` and makes no claim that either shape is the canonical SMTP
mapping.

Product authority must reconcile the general rule and the example before SMTP post-dot ambiguity
classification is implemented. The full conflict is recorded as `CONTRADICTION-007` in
`conformance/v1/CONTRADICTIONS.md`.
