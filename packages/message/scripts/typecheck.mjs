#!/usr/bin/env node
/**
 * Typecheck `@mailphase/message` and its contract test fixtures.
 *
 * The compiler is the authority for this milestone: there is no runtime behaviour to test, so
 * "does it work" means "does the type system agree with the Product Doctrine". Both the package
 * sources and `test/types/` are checked, and `test/types/` contains deliberate `@ts-expect-error`
 * assertions — which means a *missing* error fails the build just as loudly as an unexpected one.
 */

import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(here, "..");

const require = createRequire(join(packageDir, "package.json"));
let tsc;
let version;
try {
  tsc = require.resolve("typescript/lib/tsc.js");
  version = require("typescript/package.json").version;
} catch {
  console.error(
    "typecheck: TypeScript is not installed.\n" +
      "          Run `pnpm install --frozen-lockfile` at the repository root.",
  );
  process.exit(1);
}

const projects = [
  ["tsconfig.json", "contracts"],
  ["test/types/tsconfig.json", "type tests"],
];

console.log(`typechecking @mailphase/message with TypeScript ${version}`);
for (const [config, label] of projects) {
  process.stdout.write(`  ${label.padEnd(12)} `);
  execFileSync(process.execPath, [tsc, "-p", join(packageDir, config)], {
    cwd: packageDir,
    stdio: ["ignore", "inherit", "inherit"],
  });
  process.stdout.write("ok\n");
}
