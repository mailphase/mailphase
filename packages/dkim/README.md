# @mailphase/dkim

> **Status: shell only.** This milestone establishes the repository's authority
> structure and package topology. No Mailphase runtime behaviour is implemented in this
> package yet, and none may be added until it can be justified against
> `research/mailphase-product-doctrine.md` and demonstrated against `conformance/v1/`.

The DKIM signer (Product Doctrine §10).

It signs the exact bytes a `PreparedSubmission` already carries. It never re-serializes a
`Message`, because `compose → serialize (once) → sign → submit` is the frozen order and the
enforcement of that order is structural rather than documentary.

Verification is a permanent non-goal (Product Doctrine §29).

It depends on `@mailphase/message` and on nothing else of ours.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

See the repository `README.md` for what that ordering means in practice.

## Licence

MIT — see `LICENSE`.
