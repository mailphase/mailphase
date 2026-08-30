# @mailphase/message

> **Status: type contracts only.** This package exports the shared TypeScript vocabulary and
> **no runtime behaviour**. There is no `compose()`, no serializer, no address parser, no envelope
> derivation. Those arrive in later milestones. Nothing here throws "not implemented", because a
> placeholder that throws is a runtime lie: it makes a package look implemented to anything that
> only checks whether an export exists.

The dependency root of the Mailphase product topology (Product Doctrine §4.1, §4.2). Every other
first-party package depends on this one and on nothing else of ours, and this one depends on
nothing at all — **zero runtime dependencies, permanently**.

It owns the shared types as well as the message model, including the `Transport`, `SendResult`,
`RetryGuidance` and `TransportCapabilities` contracts. That is deliberate: it is what lets a
third-party transport author take exactly one dependency, and it is why the root is named for the
message rather than called `core`.

## The semantic boundaries this package exists to make mechanical

Mailphase's design is a set of distinctions that other libraries collapse. The type system is where
they stop being documentation and start being enforced.

### `MessageInput` → `Message` → `SerializedMessage` → `PreparedSubmission`

Four types, three arrows, and no shortcuts between them.

| Type | What it is | Why it is not the next one |
|---|---|---|
| `MessageInput` | what a caller writes | un-validated, un-normalized, and ergonomic — addresses are strings |
| `Message` | the composed, immutable, branded value | validated, normalized, deeply frozen, carrying its warnings and its **minted Message-ID** |
| `SerializedMessage` | bytes, plus the tree that was built and what it requires | produced **once**, as a pure function of `(Message, SerializationContext)` |
| `PreparedSubmission` | bytes plus envelope plus requirements | the only thing a transport ever sees |

The last boundary is the load-bearing one. `PreparedSubmission` has **no `message` field**, so a
transport cannot re-serialize. That is not a style preference: re-serialization at submit time is
how DKIM signatures get invalidated, and how two transports produce different bytes for one logical
message. `compose → serialize (once) → sign → submit` is enforced by there being no other path.

There is also no mutable builder. A message that can change after serialization is the mechanism
behind the DKIM-invalidation class of bugs; one that can change after envelope derivation is the
mechanism behind Bcc leaks. Immutability removes both categories rather than documenting them.

### Message headers ≠ SMTP envelope

`HeaderMailbox` may carry a display name. `EnvelopeMailbox` is a bare `AddrSpec` — there is nowhere
for a display name to go, because `MAIL FROM` and `RCPT TO` have nowhere to put one.

`ReversePath` is `EnvelopeMailbox | null`, and the `null` is the whole reason a plain string cannot
model the sender: RFC 3464 §2 requires DSNs to use `MAIL FROM:<>`, and `<>` is simultaneously a
legal envelope sender and an illegal `From:`.

Headers and envelope are computed **independently**. `To:` and `Cc:` render what the caller wrote,
including duplicates; the envelope is de-duplicated. They are different authorities with different
purposes — the header is a display of intent, the envelope is a delivery instruction — and silently
rewriting one to match the other would change the message's visible content.

Bcc recipients reach the envelope and never the transmitted bytes. There is no option that changes
that, so there is no field here that could turn it off.

### Submission acceptance ≠ delivery

No type in this package has a field called `delivered`, and no result variant implies delivery.
RFC 5321 §4.1.1.4 says a `250` means the receiver *"takes full responsibility"* — a custody
receipt, not a delivery report. The vocabulary is `acceptedForDelivery`, and "delivered" is banned
in code, docs and CLI output.

### Transport outcomes are values, not exceptions

```ts
type SendResult = Accepted | PartiallyAccepted | NotSent | CompletionUnknown;
```

Anything the network or a server did is a returned value. Anything the programmer did wrong throws.
A `switch` on `kind` with a `never` check in the default branch is a compile-time totality proof.

`CompletionUnknown` is the reason this matters. It means the terminating `CRLF.CRLF` reached the
socket and no reply came back — the message may or may not have been accepted. It is a **first-class
value, never an exception**, and that is the anti-blind-retry mechanism made structural rather than
advisory: the dominant idiom in this ecosystem is `try { await send() } catch { throw }` inside a
job that retries on throw, and because Mailphase never throws for an outcome, that idiom *cannot*
blind-retry an ambiguous send. To retry, code has to read `result.retry.action` — and the string it
reads is `"retryMayDuplicate"`.

Which is why `RetryGuidance.action` has three values and not a boolean:

```ts
"doNotRetry" | "retry" | "retryMayDuplicate"
```

A boolean `retryable` cannot hold the difference between "safe to retry" and "retrying may deliver
a second copy". There is deliberately no such field, and a negative type test asserts it stays
absent.

### Message requirements ≠ transport capabilities

`Capability` is what a message *requires* — a small closed union of string literals, computed at
serialization and never guessed. `TransportCapabilities` is what a transport *can do* — a rich
record, because several of its answers are not booleans: `perRecipientResults` has three
meaningfully different values, and `idempotencyKeys` carries limits when it is supported.
Flattening the second into the first would lose exactly the information the capability check exists
to use.

## Capability spellings: two representations, one meaning

`Capability` uses camelCase literals — `"smtpUtf8"`, `"eightBitMime"`. That is the **TypeScript**
representation, frozen by Product Doctrine §20.1.

The language-neutral conformance corpus in `conformance/v1/` names the same two capabilities
`SMTPUTF8` and `8BITMIME`. That is the **protocol** representation: they are the SMTP extension
keywords registered by RFC 6531 and RFC 6152, and a corpus that a future Rust or Python
implementation must read has no business carrying one language's naming convention.

Six of the eight capabilities are spelled identically. Exactly two differ, and the explicit mapping
between them lives in `tools/conformance/typescript/capability-map.mjs`. Neither authority was
rewritten to accommodate the other — see
`docs/implementation-decisions/0001-capability-representation.md`.

## Runtime support

Frozen by §3.4: Node ≥ 22, and additionally Deno, Bun, Cloudflare Workers and browsers.

That is enforced, not asserted. The package compiles with `types: []` and
`lib: ["ES2022", "WebWorker"]`, so an ambient `@types/node` anywhere in the workspace cannot make
`Buffer` or `process` compile here, and `document` is not available either. The declaration output
is then audited with the TypeScript AST for `any`, for `node:` module specifiers, for `Buffer` and
for `NodeJS.*` — see `tools/workspace/check-public-signatures.mjs`.

Dual ESM + CJS ship through an `exports` map, and both are resolved from a real external consumer
on every run by `tools/workspace/check-package-resolution.mjs`.

## What is exported

Exactly the 43 shared type names frozen in Product Doctrine §24.1, all type-only. Helper types
exist inside the package where a shape would otherwise be repeated, but they are not re-exported
and the `exports` map allows no deep import, so the public namespace is precisely the frozen one. A
gate fails the build if a name goes missing, an extra one appears, or anything acquires a value
side.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

These contracts answer to the doctrine and to the corpus, in that order. The corpus must be able to
contradict this package — types are never generated from it, and it is never regenerated from them.

## Licence

MIT — see `LICENSE`.
