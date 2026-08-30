/**
 * What would actually ship.
 *
 * `@mailphase/conformance` is the vehicle by which a future Rust or Python implementation receives
 * the same authority this repository uses. If it ever shipped executable logic, research prose,
 * workspace internals or a stray observation, it would stop being a neutral specification and
 * start being an artefact of one repository's habits.
 */

import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import test from "node:test";
import { listTarGz, packageFiles } from "../lib/tar.mjs";
import { verifyPackages } from "../check-package-contents.mjs";

test("every package tarball contains exactly what it should", () => {
  const { failures } = verifyPackages();
  assert.deepEqual(failures, []);
});

// --- the tar reader the check depends on -------------------------------------------

function tarBlock(name, content, typeflag = "0") {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, "utf8");
  header.write("000644 \0", 100, 8, "utf8");
  header.write("000000 \0", 108, 8, "utf8");
  header.write("000000 \0", 116, 8, "utf8");
  header.write(`${content.length.toString(8).padStart(11, "0")} `, 124, 12, "utf8");
  header.write("00000000000 ", 136, 12, "utf8");
  header.write(typeflag, 156, 1, "utf8");
  header.write("ustar\0" + "00", 257, 8, "utf8");
  // checksum: spaces during computation, then the octal sum
  header.write("        ", 148, 8, "utf8");
  let sum = 0;
  for (const b of header) sum += b;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "utf8");

  const data = Buffer.alloc(Math.ceil(content.length / 512) * 512);
  Buffer.from(content).copy(data);
  return Buffer.concat([header, data]);
}

test("the tar reader lists regular files and strips the package/ prefix", () => {
  const archive = gzipSync(Buffer.concat([
    tarBlock("package/package.json", "{}"),
    tarBlock("package/corpus/v1/cases/mime.01.json", "{}"),
    tarBlock("package/corpus/", "", "5"),
    Buffer.alloc(1024),
  ]));
  assert.deepEqual(packageFiles(archive), ["corpus/v1/cases/mime.01.json", "package.json"]);
  assert.equal(listTarGz(archive).length, 3);
});

test("the tar reader stops at the end-of-archive marker", () => {
  const archive = gzipSync(Buffer.concat([tarBlock("package/a", "x"), Buffer.alloc(1024), tarBlock("package/b", "y")]));
  assert.deepEqual(packageFiles(archive), ["a"]);
});
