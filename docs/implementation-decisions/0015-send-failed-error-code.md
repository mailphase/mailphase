# 0015 — SendFailedError uses `MP_SEND_FAILED`

- **Status:** accepted implementation-governance decision
- **Date:** 2026-08-31
- **Milestone:** 5C — Total SendResult runtime and result helpers
- **Authority:** Product Doctrine §§15.1, 24.1 and 24.5

Product Doctrine §24.1 freezes the public `SendFailedError` class and stable machine-code posture,
but the supplied corpus does not spell this class's code. Milestone 5C assigns:

```text
SendFailedError → MP_SEND_FAILED
```

The error is thrown only by the caller-invoked `assertAccepted()` helper when the supplied result
is not `accepted`. Transport outcomes themselves remain values and do not enter the error
hierarchy. The error retains the exact immutable result so callers can inspect the complete
outcome after choosing assertion-style semantics.

The name follows the repository's established `MP_` plus uppercase semantic-name convention and
completes an already-frozen class without adding a result variant or transport behavior.
