# @mailphase/conformance

> **Status: shell only.** This milestone establishes the repository's authority
> structure and package topology. No Mailphase runtime behaviour is implemented in this
> package yet, and none may be added until it can be justified against
> `research/mailphase-product-doctrine.md` and demonstrated against `conformance/v1/`.

The conformance corpus, shipped as **data** (Product Doctrine §23.1, §4.1).

This package contains **no executable logic**, no runtime dependencies and no JavaScript.
It is a delivery vehicle for the language-neutral corpus so that a future Rust, Python or
Go implementation can consume the same authority without a JavaScript toolchain.

The physical source of authority is the repository's top-level `conformance/` directory.
The package's `corpus/` payload is staged from it at pack time and is verified by
`tools/workspace/check-package-contents.mjs`; it is derived content, never the authority.

Comparison tooling deliberately lives outside this package, in the repository's
`tools/conformance/`, so that shipping the data can never smuggle in an implementation.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

See the repository `README.md` for what that ordering means in practice.

## Licence

MIT — see `LICENSE`.
