# mailphase

> **Status: shell only.** This milestone establishes the repository's authority
> structure and package topology. No Mailphase runtime behaviour is implemented in this
> package yet, and none may be added until it can be justified against
> `research/mailphase-product-doctrine.md` and demonstrated against `conformance/v1/`.

The facade (Product Doctrine §4.1 rule 4, §24.2, §25).

It will re-export `@mailphase/message` and `@mailphase/smtp`, add `createMailer`, and ship
the four-command CLI as its `bin`. It contains no unique logic: a user who outgrows it drops
to the two packages with no rewrite.

It depends on `@mailphase/message` and `@mailphase/smtp`, and on nothing else of ours.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

See the repository `README.md` for what that ordering means in practice.

## Licence

MIT — see `LICENSE`.
