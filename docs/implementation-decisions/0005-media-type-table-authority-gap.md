# 0005 — The frozen v1 media-type table is missing from authority

- **Status:** unresolved authority gap — inference blocked
- **Date:** 2026-08-30
- **Milestone:** 3B — message safety validation kernel
- **Tracks:** `conformance/v1/CONTRADICTIONS.md` → `AUTHORITY-GAP-001`
- **Kind:** required product data is absent; no replacement source has been selected

## Gap

Product Doctrine §5.3 requires missing attachment media types to be inferred using §8.6. Section
8.6 freezes an embedded, approximately 120-entry extension table seeded from IANA at v1 and says
the package reference documents it in full. The supplied Product Doctrine, conformance corpus,
goldens, implementation decisions, deep research and dossiers contain no such table.

The rule is frozen, but the data needed to execute it is not present.

## Rejected substitutes

Milestone 3B does not reconstruct the table from memory, query the host OS, import `mime-db` or
another package, consult live IANA data, sniff content, or treat a URL/file extension service as
authority. Each would make mutable external state define the supposedly frozen v1 mapping.

## Implementation consequence

An explicitly supplied `mediaType` is syntax-checked and preserved, including unknown but valid
vendor-style types. Missing media types remain missing in the internal normalized structure;
inference is unimplemented and §8.6 is not claimed complete.

Stewardship must supply the complete, versioned v1 extension table before inference can be added.
