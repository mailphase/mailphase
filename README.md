# mailphase

> **Mailphase composes email that is correct by construction, serializes it to bytes you can
> reproduce exactly, and tells you what the server actually did with it — including when it cannot
> know.**

This is the **Mailphase implementation monorepo**: the seven first-party packages, the frozen
research and product authority they must satisfy, and the language-neutral conformance corpus that
decides whether they do.

Two other repositories exist and are out of scope here: `mailphase/website` (documentation site)
and `mailphase/.github` (organization profile).

---

## Contracts and the message/envelope/submission/result safety foundation exist

Milestones 3A–5C establish the narrow public address/identity, explicit-envelope, and result-helper runtime plus the
internal, context-independent message-safety, serialization, MIME-assembly, whole-message, envelope
derivation, PreparedSubmission, and capability-gate kernels in `@mailphase/message`: address constructors and readers,
dependency-free internationalized-domain normalization, SMTPUTF8 requirement metadata, Content-ID
helpers, quoted-local policy support, custom-header and structured `List-*` validation, body and
content-source structural validation, calendar normalization, deterministic warning analysis,
final-authority header bytes, RFC 2047, legal folding, CRLF normalization, quoted-printable,
Base64, transfer selection, canonical MIME-tree derivation, multipart assembly, deterministic
boundary allocation and collision refusal, immutable `MimeNode` reporting, Content-ID part
serialization, canonical top-level header ordering, mailbox/identity/List/priority/custom-header
emission, whole-message MIME integration, transmitted and archival Bcc projections, explicit
immutable Envelope construction, null reverse paths, recipient de-duplication, DSN request
normalization, exact sizing, replayable prepared-byte ownership, transmitted-projection refusal,
hard/soft capability evaluation, immutable total SendResult construction, deterministic queue-safe
recipient-redacted records, capability-refusal mapping, and stable programmer-error codes. There is still no `compose()`, `revise()`,
`Message` construction, public `serialize()`, `SerializedMessage`,
calendar final-tree placement, filename profiles, source I/O, media-type inference, public
`deriveEnvelope(Message)`, public `prepared()`, SMTP/provider result classifier, testing transport,
SMTP client, DKIM signer, transport, facade, or CLI.

Message headers and the SMTP envelope are independent authorities. The explicit `envelope()` API
validates and freezes delivery paths without rewriting visible `To`, `Cc`, or `Bcc` fields; the
internal derivation kernel preserves the same separation for the future Message runtime.

Input validation catches mistakes early; the header writer independently enforces safety again at
byte emission and does not trust validated objects. The encoding machinery remains internal and is
not advertised as an alternate public serialization path.

The Milestone 2 **shared TypeScript contract layer** remains intact: all 43 shared type names frozen
in Product Doctrine §24.1 are still present. The distinctions the product is built on remain
mechanical — `MessageInput` is not a `Message`, a transport cannot receive something it could
re-serialize, `CompletionUnknown` is a value rather than an exception, and `retryMayDuplicate` is
not `retry`.

Transport outcomes now have one runtime construction authority for `Accepted`,
`PartiallyAccepted`, `NotSent`, and `CompletionUnknown`. Results are deeply immutable, always carry
one ordered recipient outcome per envelope path, and produce synchronous queue-safe `SendRecord`
values with recipient references hashed as `sha256(lowercased addr-spec)[0:16]`. Transport outcomes
remain values. `assertAccepted()` exists only for callers who deliberately opt into assertion-style
exception semantics, and `isRetryable(completionUnknown) === false` because
`retryMayDuplicate` is not an ordinary retry.

`compose()` is specifically blocked by a contradiction between the doctrine's purity, context and
Message-ID generation requirements. The conflict is recorded without a local workaround in
[implementation decision 0002](docs/implementation-decisions/0002-message-id-lifecycle-blocker.md).

Context-dependent warning ownership is separately blocked by
[implementation decision 0004](docs/implementation-decisions/0004-warning-lifecycle-blocker.md),
and the missing frozen media-type extension table is recorded in
[implementation decision 0005](docs/implementation-decisions/0005-media-type-table-authority-gap.md).
Default calendar attach-copy placement is blocked by
[implementation decision 0006](docs/implementation-decisions/0006-calendar-attach-copy-blocker.md),
while the corpus-permitted decision to refuse boundary collisions is recorded in
[implementation decision 0007](docs/implementation-decisions/0007-boundary-collision-policy.md).
Local-timezone determinism, the absent `list.post: false` wire representation, and runtime
reification of custom-header Message-ID values are isolated in
[implementation decisions 0008](docs/implementation-decisions/0008-local-timezone-determinism-blocker.md),
[0009](docs/implementation-decisions/0009-list-post-false-authority-gap.md), and
[0010](docs/implementation-decisions/0010-custom-header-message-id-reification-gap.md).
The stable machine code for the frozen `NoRecipientsError` class is recorded in
[implementation decision 0011](docs/implementation-decisions/0011-no-recipients-error-code.md).
Preparation's structural reliance on the transmitted projection identity is recorded in
[implementation decision 0012](docs/implementation-decisions/0012-prepared-projection-identity.md).
The unresolved CompletionUnknown recipient-status mapping, parameterless `toJSON()` recipient-log
option gap, and stable `SendFailedError` code are recorded in
[implementation decisions 0013](docs/implementation-decisions/0013-completion-unknown-recipient-status-blocker.md),
[0014](docs/implementation-decisions/0014-send-record-recipient-logging-gap.md), and
[0015](docs/implementation-decisions/0015-send-failed-error-code.md).
The dependency-free IDNA behavior is recorded in
[implementation decision 0003](docs/implementation-decisions/0003-idna2008-web-platform-profile.md).
None of those gaps is filled with host state, current registry data, or a local lifecycle invention.

That order is deliberate. An implementation that arrives before its authority ends up defining its
own truth, and then the tests are written to agree with the code. So the authority came first — the
frozen doctrine, 70 concrete conformance cases with authored golden bytes, a comparator that
provably rejects wrong observations, and package boundaries a later change cannot quietly widen —
and then the contracts those authorities constrain. Runtime code arrives next, and it has something
to be wrong against.

---

## The authority hierarchy

```
Product Doctrine                          research/mailphase-product-doctrine.md
        ↓
Authored conformance cases + goldens      conformance/v1/cases/, conformance/v1/goldens/
        ↓
Public TypeScript contracts               packages/message/src/  (authored; others pending)
        ↓
Runtime implementation                    public identity/envelope/result API + internal safety kernels
```

Each level answers to the one above it. Generated schemas, manifests, reports and documentation are
**derived artifacts** and may never override authored authority — if a manifest and a golden
disagree, the golden is right and the manifest is stale.

Two consequences worth stating plainly:

- **A golden is expected data, not an implementation snapshot.** No golden in this repository was
  produced by running the behaviour it tests, and there is no "regenerate the goldens" path in CI.
  A golden generated from an implementation asserts only that the code agrees with itself.
- **An implementation that disagrees with a golden is wrong** until the Product Doctrine says
  otherwise. Changing emitted bytes that the corpus covers is a major version change (doctrine
  §9.6) and must change the corpus in the same pull request (§23.3).

---

## Where the authority lives

| Path | What it is |
|---|---|
| `research/mailphase-product-doctrine.md` | **The product.** Frozen. Everything else answers to it. |
| `research/mailphase-deep-research.md` | The deep-research report the doctrine was compiled from. |
| `research/dossiers/` | Nine evidence dossiers plus the full bibliography (795 URLs). |
| `conformance/v1/` | The language-neutral conformance corpus: 70 cases, 52 goldens, schemas. |
| `conformance/v1/DERIVATION.md` | Why each golden says what it says, rule by rule, with authority marks. |
| `conformance/v1/CONTRADICTIONS.md` | Where the authority disagrees with itself. Recorded; closed only by a dated `RESOLVED` section that never deletes the original. |
| `docs/implementation-decisions/` | Decisions the implementation had to make, and why. Governance, never product semantics. |
| `tools/conformance/` | The corpus validator, manifest generator and comparator. Repository tooling. |
| `tools/workspace/` | Dependency-policy, public-signature, resolution and package-content verification. |
| `tools/conformance/typescript/` | Capability-representation and implementation-primitive adapters between TypeScript and the language-neutral corpus. |

Research prose is imported verbatim and is never rewritten as part of implementation work.

---

## The seven packages

| Package | Depends on | Role |
|---|---|---|
| `@mailphase/message` | **nothing** | The dependency root: 43 shared contracts, address/identity and explicit-envelope primitives, public result helpers, plus internal validation/serialization/envelope/prepared-submission/result kernels. Compose, public serialization, public Message-derived envelopes and public preparation remain pending. Zero runtime dependencies, permanently. |
| `@mailphase/smtp` | `@mailphase/message` | SMTP submission with a total typed outcome. |
| `@mailphase/dkim` | `@mailphase/message` | The signer, over already-serialized bytes. |
| `@mailphase/testing` | `@mailphase/message` | Memory and scripted transports, in-process fake SMTP server, deterministic context. |
| `@mailphase/resend` | `@mailphase/message` | The one reference HTTP provider adapter. |
| `@mailphase/conformance` | **nothing** | The corpus as data. No executable logic, ever. |
| `mailphase` | `@mailphase/message`, `@mailphase/smtp` | The facade: `createMailer`, re-exports, and the CLI. |

`@mailphase/message` is the only dependency root; every other package depends on it and on nothing
else of ours; there are no cycles, ever (doctrine §4.2). All seven release in lockstep on one
version line.

These relationships are not a diagram — `tools/workspace/check-dependency-policy.mjs` fails the
build if a manifest widens a boundary, introduces a cycle, breaks lockstep versioning, or gives
`@mailphase/message` a dependency.

Nothing is published from this milestone. Every package is `private`.

---

## Running the bootstrap validation suite

Requires Node ≥ 22 and pnpm (pinned by `packageManager`). The only external dependency in the whole
repository is the TypeScript compiler, pinned in `pnpm-lock.yaml`; everything else — the JSON Schema
validator, the tar reader, the comparator, the test runner — is Node's standard library, so the
authority checks stay auditable and the dependency surface stays close to zero.

```bash
pnpm install --frozen-lockfile
pnpm run verify
```

`verify` runs, in order:

| Step | Command | What it proves |
|---|---|---|
| Workspace policy | `pnpm run workspace:policy` | The seven packages exist with exactly the frozen dependency boundaries, in lockstep, with no cycles. |
| Runtime portability | `pnpm run runtime:portability` | Package source has no Node built-in imports or Node-only globals. |
| Typecheck | `pnpm run typecheck` | The contracts compile under `strict`, and the positive and negative type fixtures hold — every `@ts-expect-error` still errors. |
| Build | `pnpm run build` | `@mailphase/message` emits declarations plus ESM and CommonJS entries. |
| Build determinism | `pnpm run build:verify-determinism` | Two clean declaration builds have the same file set and byte-for-byte SHA-256 digests. |
| Public signatures | `pnpm run signatures:verify` | The 43 frozen types plus only the 22 authorized Milestones 3A–5C runtime exports; no `any`, `node:`, `Buffer`, or `NodeJS.*` leaks. |
| Resolution | `pnpm run resolution:verify` | Real external ESM and CommonJS consumers resolve and exercise equivalent runtime behavior; types resolve under both. |
| Corpus validation | `pnpm run conformance:validate` | All 70 cases validate structurally; counts, ids, references and golden bytes are intact; every manifest hash matches the repository. |
| Generated no-diff | `pnpm run conformance:check-generated` | Regenerating the manifest from unchanged authority produces no diff. |
| Tests | `pnpm test` | Address, IDNA, Content-ID, message-safety, header-emission, RFC 2047, folding, EOL, QP, Base64, transfer-selection, MIME derivation, multipart layout, boundaries, whole-message ordering/projections/size, explicit and derived envelopes, DSN normalization, prepared-byte replay, hard/soft capability evaluation, all four send-result variants, queue-safe SHA-256 redaction, helpers, determinism, primitive and complete-golden kernel conformance, falsification, schema, manifest and workspace tests. |
| Pack verification | `pnpm run pack:verify` | `@mailphase/conformance` ships the corpus and nothing else; no package would publish research, tooling, workspace internals or credentials. |

Individual commands:

```bash
pnpm run conformance:validate      # validate the authored corpus
pnpm run conformance:manifest      # regenerate manifest.generated.json
pnpm run conformance:compare -- my-runner.observation.json
pnpm run typecheck                 # contracts and type fixtures
pnpm run build                     # @mailphase/message dist/{esm,cjs,types}
pnpm run build:verify-determinism  # build twice and compare declaration bytes
pnpm run runtime:portability       # reject Node-only runtime imports and globals
```

No step writes to a committed file, and no step needs the network.

### The falsification self-test

Before any product code exists, the repository proves that its authority mechanism can **reject** a
wrong implementation. `tools/conformance/test/` builds synthetic observation bundles and asserts
that the comparator fails them: one changed byte in a golden, a wrong error code, an omitted
required warning, a wrong capability, a false invariant, an unknown or missing case id, duplicate
case ids, and case- or category-count drift.

These tests say nothing about whether Mailphase conforms to anything — there is nothing to conform
yet. They exist because an authority that cannot fail an implementation is decoration.

---

## Capability spellings

`Capability` uses camelCase literals (`"smtpUtf8"`) in TypeScript; the language-neutral corpus uses
the SMTP extension keywords (`SMTPUTF8`). Both are correct in their own domain, an explicit mapping
connects them, and neither authority was rewritten to suit the other — see
`docs/implementation-decisions/0001-capability-representation.md`, which closes
`CONTRADICTION-001`.

## Other languages

`conformance/v1/` is consumable without a JavaScript toolchain: JSON case definitions, `.eml`
goldens, and a JSON observation format any language can emit. See `conformance/v1/README.md` for
what a runner must do. This is how cross-language equivalence survives without shared code
(doctrine §3.5, §23.1).

---

## Contributing

See `CONTRIBUTING.md`. The short version: work on `dev`, read the doctrine before proposing
behaviour, never edit a golden to make something pass, and record an unresolved question rather
than guessing past it.

## Licence

MIT. See `LICENSE`.
