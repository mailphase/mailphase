# 0011 — `NoRecipientsError` uses `MP_NO_RECIPIENTS`

- **Status:** accepted implementation-governance decision
- **Date:** 2026-08-31
- **Milestone:** 5A — envelope semantics and DSN kernel
- **Authority:** Product Doctrine §11.1 and §24.1

The Product Doctrine freezes `NoRecipientsError`, requires both `envelope()` and
`deriveEnvelope()` to throw it after the final de-duplicated recipient set becomes empty, and
requires stable machine-readable programmer-error codes. The supplied corpus does not spell this
class's exact code.

Milestone 5A assigns:

```text
NoRecipientsError → MP_NO_RECIPIENTS
```

This follows the existing `MP_<CONCEPT>` error vocabulary and names the frozen condition without
adding semantics. The class remains under `MailphaseError → MessageError`; no DSN-specific or SMTP
error class is introduced.
