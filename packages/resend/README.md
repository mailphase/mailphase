# @mailphase/resend

> **Status: shell only.** This milestone establishes the repository's authority
> structure and package topology. No Mailphase runtime behaviour is implemented in this
> package yet, and none may be added until it can be justified against
> `research/mailphase-product-doctrine.md` and demonstrated against `conformance/v1/`.

The single reference provider adapter (Product Doctrine §4.3, §19).

Resend is the reference precisely because it is the hardest adapter to write correctly: it
accepts no raw MIME, so it forces the architecture to answer what happens when a transport
cannot consume our bytes (`rawMime: false`, a structured projection, and a hard refusal when
signing was requested).

It depends on `@mailphase/message` and on nothing else of ours.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

See the repository `README.md` for what that ordering means in practice.

## Licence

MIT — see `LICENSE`.
