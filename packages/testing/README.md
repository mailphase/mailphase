# @mailphase/testing

> **Status: shell only.** This milestone establishes the repository's authority
> structure and package topology. No Mailphase runtime behaviour is implemented in this
> package yet, and none may be added until it can be justified against
> `research/mailphase-product-doctrine.md` and demonstrated against `conformance/v1/`.

The testing kit (Product Doctrine §22).

It will own `memoryTransport`, `scriptedTransport`, `fakeSmtpServer`,
`deterministicContext`, `assertConformingTransport` and the golden-file helpers.

`deterministicContext({ at, domain })` is the context the conformance corpus is authored
against (see `conformance/v1/README.md`). It is a *consumer* of that authority, never its
source.

It depends on `@mailphase/message` and on nothing else of ours.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

See the repository `README.md` for what that ordering means in practice.

## Licence

MIT — see `LICENSE`.
