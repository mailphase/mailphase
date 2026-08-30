# 0003 — Dependency-free IDNA2008 profile for Web Platform runtimes

- **Status:** accepted implementation constraint
- **Date:** 2026-08-30
- **Milestone:** 3A — address and identity safety primitives
- **Kind:** runtime portability decision; not a product-semantic change

## Requirement and platform gap

Product Doctrine §6.2 requires IDNA2008 domain validation, retains both the U-label and A-label
representations of one validated interpretation, and forbids transliteration. Product Doctrine
§3.4 simultaneously requires `@mailphase/message` to have zero runtime dependencies and to run on
Node, Deno, Bun, Workers and browsers without `node:` imports.

ECMAScript supplies Unicode normalization, Unicode general-category property escapes and Web
Platform primitives. It does **not** supply the RFC 5892 derived-property table, the RFC 5893 bidi
property table, or an IDNA2008 ToASCII/ToUnicode operation. The WHATWG `URL` host algorithm is not
a substitute: it implements the UTS-46 compatibility-processing family, which can map inputs that
strict IDNA2008 would reject. Node's `url.domainToASCII()` and `punycode` APIs are additionally
Node-specific and therefore prohibited here.

## Decision

The package implements RFC 3492 Punycode itself and validates the dependency-free IDNA2008 core:

- each label is NFC-normalized and domain case is canonicalized;
- ASCII LDH rules, the IDNA hyphen restriction, empty labels and the 63-octet label limit apply;
- Unicode labels accept only letters, marks and numbers plus permitted ASCII LDH characters;
- a leading combining mark is rejected;
- A-label decoding, validation and byte-for-byte re-encoding are required;
- the 253-octet A-label domain limit applies; and
- the same result retains both U-label and A-label forms.

Code points needing ContextJ or ContextO evaluation and labels needing RFC 5893 right-to-left bidi
evaluation are conservatively rejected. This is deliberately narrower than the full set of valid
IDNA2008 labels, but it never substitutes UTS-46 mapping and never accepts one of those labels by an
approximation. Supporting those labels later requires checked-in, versioned IDNA derived-property
and bidi data (or a portable audited dependency) plus conformance vectors; it must not be achieved
by calling WHATWG or Node host conversion.

## Compatibility consequence

The accepted Latin-script U-label/A-label behavior, rejection rules, local-part preservation and
SMTPUTF8 distinction introduced in Milestone 3A are compatibility-sensitive. The conservative
ContextJ/ContextO/RTL refusal is explicitly a known limitation, not permission to reinterpret
IDNA through a different standard.
