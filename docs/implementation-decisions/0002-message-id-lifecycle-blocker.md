# 0002 — Message-ID lifecycle blocks `compose()`

- **Status:** unresolved — implementation blocked
- **Date:** 2026-08-30
- **Milestone:** 3A — address and identity safety primitives
- **Tracks:** `conformance/v1/CONTRADICTIONS.md` → `CONTRADICTION-003`
- **Kind:** product-authority contradiction. No implementation choice has been made.

## The blocker

The Product Doctrine freezes six statements that cannot all be implemented together:

1. **§5.1:** `compose(input)` is pure, synchronous, total-or-throwing, resolves defaults, and takes
   no context.
2. **§5.2 / §5.3 / §18.4:** when input omits `messageId`, the ID is minted at `compose()` rather
   than at send and is stable across retries.
3. **§5.2:** the absent ID comes from `SerializationContext.newMessageId()`.
4. **§9.1 and §24.1:** the serialization context is supplied to `serialize(message, context?)`,
   while the frozen public composition signature is `compose(input: MessageInput): Message`.
5. **§9.1:** the default generator uses a UUIDv7 token at the `From` domain, hence system time and
   cryptographic randomness.
6. **§24.5:** the deterministic worked example requires two independent compositions to serialize
   to identical bytes under one deterministic context:

   ```ts
   const a = await serialize(compose(input), ctx);
   const b = await serialize(compose(input), ctx);
   assert.deepEqual(a.bytesSync, b.bytesSync);
   ```

A pure function cannot call a time/randomness-dependent generator. A context-free function cannot
call the caller's `SerializationContext`. And two random compose-time IDs make the deterministic
example unequal before serialization begins.

## Rejected local interpretations

Milestone 3A deliberately does not:

- add a context parameter to `compose()`;
- move ID generation silently to `serialize()`;
- derive the ID from message content;
- introduce hidden global deterministic state;
- make `compose()` impure while continuing to call it pure;
- change the deterministic example; or
- change the `mid.*` cases or their goldens.

Each would select one frozen statement over another without product authority.

## Implementation consequence

`compose()`, `revise()`, Message construction, Message-ID generation, and Message-ID warning
behavior remain unimplemented. Milestone 3A may implement only the independent address and
Content-ID primitives whose semantics do not require a Message-ID lifecycle decision.

No placeholder export is added. The runtime API will continue to omit `compose` entirely until
stewardship resolves `CONTRADICTION-003`.

## Required stewardship resolution

The Product Doctrine must name one coherent owner for Message-ID generation and one injection point
for deterministic generation, then reconcile §5.1–§5.3, §9.1, §18.4, §24.1, and §24.5. The
implementation must follow that amended authority; this record does not recommend which clause
should move.
