/**
 * The frozen package topology, and proof that the check enforcing it can fail.
 *
 * A boundary that is only written down in a README is a suggestion. These tests exist so that the
 * topology of Product Doctrine §4.1/§4.2 is a constraint the build applies, and so that a future
 * milestone cannot widen it by editing one manifest.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("the bootstrap suite has no external dependencies", () => {
  // The authority checks must run from a clean checkout without reaching a registry. If this
  // ever needs to change, it is a deliberate decision, not a drive-by `pnpm add`.
  const root = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(root.dependencies, undefined);
  assert.equal(root.devDependencies, undefined);
  const lock = readFileSync(join(REPO_ROOT, "pnpm-lock.yaml"), "utf8");
  assert.ok(!lock.includes("registry.npmjs.org"), "the lockfile resolves nothing from a registry");
  assert.ok(!/^packages:/m.test(lock), "the lockfile has no third-party package graph");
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

test("no package shell exports an API yet", () => {
  for (const { manifest, path } of readWorkspace()) {
    if (manifest.name === "@mailphase/conformance") continue;
    const source = readFileSync(join(path, "src", "index.ts"), "utf8");
    assert.match(source, /export \{\};/, `${manifest.name} must remain a shell in this milestone`);
    assert.ok(
      !/export (const|function|class|type|interface|default)/.test(source),
      `${manifest.name}: no public API may be authored before the contracts milestone`,
    );
  }
});

test("the conformance package carries no source directory", () => {
  const files = readWorkspace().find((p) => p.manifest.name === "@mailphase/conformance").manifest.files;
  assert.deepEqual(files, ["corpus", "README.md", "LICENSE"]);
  assert.ok(!files.includes("src"));
});
