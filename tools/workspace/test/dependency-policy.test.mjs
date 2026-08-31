/**
 * The frozen package topology, and proof that the check enforcing it can fail.
 *
 * A boundary that is only written down in a README is a suggestion. These tests exist so that the
 * topology of Product Doctrine §4.1/§4.2 is a constraint the build applies, and so that a future
 * milestone cannot widen it by editing one manifest.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  checkPolicy, findCycles, FROZEN_TOPOLOGY, PACKAGES_DIR, readWorkspace, REPO_ROOT,
} from "../lib/policy.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));

test("the committed workspace satisfies the frozen topology", () => {
  assert.deepEqual(checkPolicy(), []);
});

test("exactly seven packages exist, with the frozen names", () => {
  const names = readWorkspace().map((p) => p.manifest.name).sort();
  assert.equal(names.length, 7);
  assert.deepEqual(names, Object.keys(FROZEN_TOPOLOGY).sort());
});

test("@mailphase/message has zero dependencies of any kind", () => {
  const message = readWorkspace().find((p) => p.manifest.name === "@mailphase/message");
  assert.deepEqual(message.manifest.dependencies, {});
  assert.equal(message.manifest.peerDependencies, undefined);
  assert.equal(message.manifest.optionalDependencies, undefined);
});

test("versions are lockstep", () => {
  const versions = new Set(readWorkspace().map((p) => p.manifest.version));
  assert.equal(versions.size, 1, `expected one version line, found ${[...versions].join(", ")}`);
});

test("every package is private, MIT, and targets Node >= 22", () => {
  for (const { manifest } of readWorkspace()) {
    assert.equal(manifest.private, true, `${manifest.name} must not be publishable yet`);
    assert.equal(manifest.license, "MIT");
    assert.equal(manifest.engines.node, ">=22");
  }
});

test("the root manifest pins the package manager and the Node line", () => {
  const root = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.match(root.packageManager, /^pnpm@\d+\.\d+\.\d+$/);
  assert.equal(root.engines.node, ">=22");
  assert.equal(root.private, true);
});

test("the TypeScript compiler is the repository's only external dependency", () => {
  // Milestone 1 had no external dependencies at all. Milestone 2 adds exactly one — the compiler,
  // which cannot be avoided and must be pinned so that a declaration file is a function of the
  // repository rather than of whoever ran the build. Everything else the tooling needs (the JSON
  // Schema validator, the tar reader, the comparator, the test runner) is Node's standard library.
  //
  // The point of this test is that the second external dependency has to be a deliberate decision
  // rather than a drive-by `pnpm add`.
  const root = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(root.dependencies, undefined, "the root workspace has no runtime dependencies");

  const dev = Object.keys(root.devDependencies ?? {});
  const allowed = ["typescript"];
  const unexpected = dev.filter((d) => !allowed.includes(d));
  assert.deepEqual(unexpected, [], `unexpected root devDependencies: ${unexpected.join(", ")}`);

  // And no package may carry one of its own.
  for (const { manifest } of readWorkspace()) {
    assert.equal(manifest.devDependencies, undefined, `${manifest.name} must not pin its own toolchain`);
  }
});

// --- proof that the check can fail --------------------------------------------------

function mutated(name, patch) {
  return readWorkspace().map((p) =>
    (p.manifest.name === name ? { ...p, manifest: { ...clone(p.manifest), ...patch } } : p));
}

test("a widened dependency boundary fails", () => {
  const packages = mutated("@mailphase/dkim", {
    dependencies: { "@mailphase/message": "workspace:*", "@mailphase/smtp": "workspace:*" },
  });
  assert.match(
    checkPolicy(packages).join("\n"),
    /@mailphase\/dkim: Mailphase dependencies must be exactly \[@mailphase\/message\]/,
  );
});

test("a runtime dependency on @mailphase/message fails", () => {
  const packages = mutated("@mailphase/message", { dependencies: { "some-mime-helper": "^1.0.0" } });
  assert.match(checkPolicy(packages).join("\n"), /must have zero runtime dependencies, found some-mime-helper/);
});

test("a dependency smuggled through peerDependencies fails", () => {
  const packages = mutated("@mailphase/conformance", { peerDependencies: { ajv: "^8" } });
  const problems = checkPolicy(packages).join("\n");
  assert.match(problems, /must have zero runtime dependencies, found ajv/);
  assert.match(problems, /must not declare peerDependencies/);
});

test("a dependency cycle fails", () => {
  const packages = mutated("@mailphase/message", { dependencies: { "@mailphase/smtp": "workspace:*" } });
  assert.match(checkPolicy(packages).join("\n"), /dependency cycle: /);
});

test("cycle detection finds an indirect cycle", () => {
  const byName = new Map([
    ["a", { manifest: { name: "a", dependencies: { "@mailphase/b": "workspace:*" } } }],
    ["@mailphase/b", { manifest: { name: "@mailphase/b", dependencies: { "@mailphase/c": "workspace:*" } } }],
    ["@mailphase/c", { manifest: { name: "@mailphase/c", dependencies: { "@mailphase/b": "workspace:*" } } }],
  ]);
  assert.match(findCycles(byName).join("\n"), /dependency cycle: @mailphase\/b -> @mailphase\/c -> @mailphase\/b/);
});

test("breaking lockstep versioning fails", () => {
  const packages = mutated("@mailphase/resend", { version: "0.0.1-bootstrap.0" });
  assert.match(checkPolicy(packages).join("\n"), /packages must release in lockstep/);
});

test("a non-workspace specifier for a first-party dependency fails", () => {
  const packages = mutated("@mailphase/smtp", { dependencies: { "@mailphase/message": "^0.0.0" } });
  assert.match(checkPolicy(packages).join("\n"), /must use a workspace: protocol specifier/);
});

test("making a package publishable fails while nothing is meant to be published", () => {
  const packages = mutated("mailphase", { private: false });
  assert.match(checkPolicy(packages).join("\n"), /must stay private until release work begins/);
});

test("a non-MIT licence fails", () => {
  const packages = mutated("@mailphase/testing", { license: "Apache-2.0" });
  assert.match(checkPolicy(packages).join("\n"), /licence must be MIT/);
});

test("removing a package from the workspace fails", () => {
  const packages = readWorkspace().filter((p) => p.manifest.name !== "@mailphase/resend");
  assert.match(checkPolicy(packages).join("\n"), /workspace package set drift/);
});

test("@mailphase/conformance may not stage executable directories", () => {
  const packages = mutated("@mailphase/conformance", { files: ["corpus", "scripts", "README.md", "LICENSE"] });
  assert.match(checkPolicy(packages).join("\n"), /"files" must not stage scripts\//);
});

test("the packages that are still shells export nothing at all", () => {
  // `@mailphase/message` graduated to a contract package in milestone 2. The other five stay
  // shells until a milestone authors their contracts against the doctrine, and this is what stops
  // one of them from quietly acquiring an API in the meantime.
  const shells = ["@mailphase/smtp", "@mailphase/dkim", "@mailphase/testing", "@mailphase/resend", "mailphase"];
  for (const { manifest, path } of readWorkspace()) {
    if (!shells.includes(manifest.name)) continue;
    const source = readFileSync(join(path, "src", "index.ts"), "utf8");
    assert.match(source, /export \{\};/, `${manifest.name} must remain a shell`);
    assert.ok(
      !/export (const|function|class|type|interface|default)/.test(source),
      `${manifest.name}: no API may be authored before its own contracts milestone`,
    );
  }
});

test("@mailphase/message implements only the Milestones 3A–5C public runtime boundary", () => {
  // The compiler-backed exact export assertion lives in `public-signatures.test.mjs`; this is the
  // complementary check that every later runtime API remains absent from the package barrel.
  const message = readWorkspace().find((p) => p.manifest.name === "@mailphase/message");
  const unimplemented = [
    "compose", "revise", "serialize", "defaultContext", "deriveEnvelope", "prepared",
  ];
  const barrel = readFileSync(join(message.path, "src", "index.ts"), "utf8");
  const publicNames = [...barrel.matchAll(/^export(?: type)? \{([^}]*)\}/gm)]
    .flatMap((match) => match[1].split(","))
    .map((name) => name.trim().split(/\s+as\s+/)[1] ?? name.trim().split(/\s+as\s+/)[0])
    .filter(Boolean);
  for (const name of unimplemented) {
    assert.ok(!publicNames.includes(name), `${name}() belongs to a later milestone`);
  }
  for (const name of [
    "mailbox", "parseMailbox", "parseMailboxList", "envelopeMailbox", "contentId", "cidUrl",
    "MailphaseError", "MessageError", "InvalidAddressError", "HeaderInjectionError",
    "ReservedHeaderError", "OrphanedInlineError", "EmptyMessageError",
    "InvalidListUnsubscribeError", "UnfoldableHeaderError", "BoundaryCollisionError",
    "envelope", "NoRecipientsError",
    "assertAccepted", "describeResult", "isRetryable", "SendFailedError",
  ]) {
    assert.ok(publicNames.includes(name), name);
  }
});

test("no placeholder throws a not-implemented error anywhere in the workspace", () => {
  // A placeholder that throws is a runtime lie: it makes a package look implemented to anything
  // that only checks whether an export exists.
  for (const { manifest, path } of readWorkspace()) {
    if (manifest.name === "@mailphase/conformance") continue;
    const sourceFiles = [];
    const walk = (directory) => {
      for (const file of readdirSync(directory, { withFileTypes: true })) {
        const full = join(directory, file.name);
        if (file.isDirectory()) walk(full);
        else if (file.name.endsWith(".ts")) sourceFiles.push(full);
      }
    };
    walk(join(path, "src"));
    for (const file of sourceFiles) {
      const source = readFileSync(file, "utf8");
      assert.ok(
        !/not implemented|notImplemented|NOT_IMPLEMENTED/i.test(source),
        `${manifest.name}/${file} contains a not-implemented placeholder`,
      );
    }
  }
});

test("the conformance package carries no source directory", () => {
  const files = readWorkspace().find((p) => p.manifest.name === "@mailphase/conformance").manifest.files;
  assert.deepEqual(files, ["corpus", "README.md", "LICENSE"]);
  assert.ok(!files.includes("src"));
});
