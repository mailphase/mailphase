#!/usr/bin/env node
/**
 * Verify the workspace against the frozen package topology of Product Doctrine §4.1 / §4.2.
 *
 * This runs before anything else in CI. It is the check that makes the architecture a constraint
 * rather than a comment.
 */

import { checkPolicy, FROZEN_TOPOLOGY, readWorkspace } from "./lib/policy.mjs";

const packages = readWorkspace();
const problems = checkPolicy(packages);

if (problems.length) {
  console.error("workspace dependency policy FAILED\n");
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`\n${problems.length} violation(s).`);
  process.exit(1);
}

console.log("workspace dependency policy OK");
for (const name of Object.keys(FROZEN_TOPOLOGY)) {
  const allowed = FROZEN_TOPOLOGY[name];
  console.log(`  ${name.padEnd(24)} -> ${allowed.length ? allowed.join(", ") : "(nothing)"}`);
}
console.log(`  ${packages.length} packages, lockstep version ${packages[0]?.manifest.version}, no cycles`);
