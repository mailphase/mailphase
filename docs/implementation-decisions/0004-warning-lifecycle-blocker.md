# 0004 — Context-dependent warning lifecycle is unresolved

- **Status:** unresolved — affected warning computation blocked
- **Date:** 2026-08-30
- **Milestone:** 3B — message safety validation kernel
- **Tracks:** `conformance/v1/CONTRADICTIONS.md` → `CONTRADICTION-004`
- **Kind:** product-authority contradiction; no lifecycle choice has been made

## Conflict

Product Doctrine §5.3 says all warnings are computed during `compose()`, and §5.4 says
`compose()` returns them on `Message`. The frozen public `compose(input)` takes no
`SerializationContext`, yet three warning conditions require context or serialized output:

- `nonAsciiFilenameCompat` depends on `SerializationContext.filenameEncoding` (§5.4, §8.4,
  §9.1).
- `largeMessage` depends on final serialized size (§5.4, §8.7).
- `dateFarFromNow` depends on `SerializationContext.now()` (§5.4, §9.1).

No pure, context-free analysis of `MessageInput` can know those values.

## Rejected local interpretations

Milestone 3B does not add context to `compose()`, use ambient time, assume a filename profile,
estimate serialized size, or silently move the warnings to serialization. Any of those choices
would amend frozen lifecycle semantics without product authority.

## Implementation consequence

The internal analyzer may compute only `htmlWithoutText`, `inlineWithoutReference`,
`referenceWithoutInline`, `duplicateRecipient`, `attachmentWithoutFilename`,
`calendarWithoutText`, and `listUnsubscribeWithoutOneClick`. `messageIdDomainMismatch` remains
blocked with the Message-ID lifecycle, and `bccOnlyNoVisibleRecipients` remains blocked by
`CORPUS-AMBIGUITY-002`.

Stewardship must assign context-dependent warnings to a phase and reconcile §5.3, §5.4, §8.7,
§9.1 and the frozen public signatures before the three affected warnings are implemented.
