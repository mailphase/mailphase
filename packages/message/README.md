# @mailphase/message

> **Status: shell only.** This milestone establishes the repository's authority
> structure and package topology. No Mailphase runtime behaviour is implemented in this
> package yet, and none may be added until it can be justified against
> `research/mailphase-product-doctrine.md` and demonstrated against `conformance/v1/`.

The dependency root of the Mailphase product topology (Product Doctrine §4.1, §4.2).

It will own `Message`, `MessageInput`, the four address types, the header model, the MIME
builder, the deterministic serializer, `Envelope` and its derivation, warnings, and the
`Transport` / `SendResult` / `RetryGuidance` / `TransportCapabilities` contract **types**
(types only — no transport code).

Two properties are frozen from the first commit and enforced by
`tools/workspace/check-dependency-policy.mjs`:

- it depends on **nothing** — no Mailphase package and no third-party runtime dependency;
- it performs no I/O and imports no `node:` module.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

See the repository `README.md` for what that ordering means in practice.

## Licence

MIT — see `LICENSE`.
