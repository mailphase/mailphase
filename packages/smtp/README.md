# @mailphase/smtp

> **Status: shell only.** This milestone establishes the repository's authority
> structure and package topology. No Mailphase runtime behaviour is implemented in this
> package yet, and none may be added until it can be justified against
> `research/mailphase-product-doctrine.md` and demonstrated against `conformance/v1/`.

The SMTP transport (Product Doctrine §14, §18).

It will own the client state machine, connection security, authentication, extension
handling, per-phase timeouts, pooling, redacted transcripts and `probe()`.

It depends on `@mailphase/message` and on nothing else of ours.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

See the repository `README.md` for what that ordering means in practice.

## Licence

MIT — see `LICENSE`.
