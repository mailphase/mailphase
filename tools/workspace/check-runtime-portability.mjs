#!/usr/bin/env node
import { checkRuntimePortability } from "./lib/runtime-portability.mjs";

const { files, findings } = checkRuntimePortability();
if (findings.length > 0) {
  console.error("runtime portability audit FAILED\n");
  for (const finding of findings) {
    console.error(`  - ${finding.where}: ${finding.detail}`);
  }
  process.exit(1);
}

console.log("runtime portability audit OK");
console.log(`  ${files.length} @mailphase/message source files audited`);
console.log("  no Node built-in imports or Node-only globals");
