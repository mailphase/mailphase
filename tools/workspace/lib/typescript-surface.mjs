/**
 * Compiler-backed inspection of `@mailphase/message`'s public surface.
 *
 * Everything here asks the TypeScript compiler rather than a regular expression. That matters for
 * this particular gate: the properties being enforced — "no `any` in a public signature", "no Node
 * type leaked into a runtime-agnostic package", "exactly the frozen export list" — are properties
 * of the *type system*, and a regex over source text would be fooled by a comment, a string
 * literal, or an alias one level down.
 *
 * The declaration output is parsed into a real AST and walked. `any` is an `AnyKeyword` node, not
 * a substring; a Node import is a module specifier, not the letters `node:` in prose.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve, dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "..", "..", "..");
export const MESSAGE_PACKAGE = join(REPO_ROOT, "packages", "message");

/** The 43 shared type names frozen in Product Doctrine §24.1. Order follows the doctrine's listing. */
export const FROZEN_PUBLIC_TYPES = Object.freeze([
  "MessageInput", "Message", "SerializedMessage", "MimeNode", "PreparedSubmission", "StructuredProjection",
  "HeaderMailbox", "EnvelopeMailbox", "ReversePath", "Recipient", "AddrSpec", "ContentId", "MessageId",
  "Attachment", "InlineResource", "Source", "CalendarPart", "ListHeaders", "HeaderValue",
  "Envelope", "EnvelopeOverride", "Dsn", "SerializationContext",
  "Transport", "TransportCapabilities", "Capability", "SubmitOptions",
  "SendResult", "Accepted", "PartiallyAccepted", "NotSent", "CompletionUnknown",
  "RecipientOutcome", "Diagnostics", "Phase", "Reason", "RetryGuidance", "Mitigation", "SendRecord",
  "Observer", "MailphaseEvent", "Warning", "TlsState",
]);

/** Runtime values authorized by Milestone 3A, and no others. */
export const MILESTONE_3A_RUNTIME_EXPORTS = Object.freeze([
  "mailbox", "parseMailbox", "parseMailboxList", "envelopeMailbox",
  "contentId", "cidUrl",
  "MailphaseError", "MessageError", "InvalidAddressError", "HeaderInjectionError",
]);

/** Runtime classes have both a value side and a TypeScript type side. */
export const MILESTONE_3A_ERROR_CLASSES = Object.freeze([
  "MailphaseError", "MessageError", "InvalidAddressError", "HeaderInjectionError",
]);

/** The four additional §24.1 error classes whose runtime behavior Milestone 3B authorizes. */
export const MILESTONE_3B_ERROR_CLASSES = Object.freeze([
  "ReservedHeaderError", "OrphanedInlineError", "EmptyMessageError", "InvalidListUnsubscribeError",
]);

/** The serializer-kernel programmer error whose runtime behavior Milestone 4A authorizes. */
export const MILESTONE_4A_ERROR_CLASSES = Object.freeze([
  "UnfoldableHeaderError",
]);

/** The MIME-assembly programmer error whose runtime behavior Milestone 4B authorizes. */
export const MILESTONE_4B_ERROR_CLASSES = Object.freeze([
  "BoundaryCollisionError",
]);

/** The explicit-envelope constructor and frozen programmer error authorized by Milestone 5A. */
export const MILESTONE_5A_RUNTIME_EXPORTS = Object.freeze([
  "envelope", "NoRecipientsError",
]);

/** The frozen result helpers and assertion error authorized by Milestone 5C. */
export const MILESTONE_5C_RUNTIME_EXPORTS = Object.freeze([
  "assertAccepted", "describeResult", "isRetryable", "SendFailedError",
]);

export const AUTHORIZED_RUNTIME_EXPORTS = Object.freeze([
  ...MILESTONE_3A_RUNTIME_EXPORTS,
  ...MILESTONE_3B_ERROR_CLASSES,
  ...MILESTONE_4A_ERROR_CLASSES,
  ...MILESTONE_4B_ERROR_CLASSES,
  ...MILESTONE_5A_RUNTIME_EXPORTS,
  ...MILESTONE_5C_RUNTIME_EXPORTS,
]);

export const AUTHORIZED_ERROR_CLASSES = Object.freeze([
  ...MILESTONE_3A_ERROR_CLASSES,
  ...MILESTONE_3B_ERROR_CLASSES,
  ...MILESTONE_4A_ERROR_CLASSES,
  ...MILESTONE_4B_ERROR_CLASSES,
  "NoRecipientsError",
  "SendFailedError",
]);

/** Repo-relative when the file is inside the repository, absolute otherwise. */
function displayPath(file) {
  const rel = relative(REPO_ROOT, file);
  return rel.startsWith("..") || isAbsolute(rel) ? file : rel;
}

/** Load the compiler from the workspace's own dependency graph, never from PATH. */
export function loadTypeScript() {
  const require = createRequire(join(REPO_ROOT, "package.json"));
  try {
    return require("typescript");
  } catch {
    throw new Error(
      "TypeScript is not installed. The public-signature gates need the compiler version pinned " +
        "in pnpm-lock.yaml. Run `pnpm install --frozen-lockfile` at the repository root.",
    );
  }
}

/** Build a Program over the package's sources, using its own tsconfig verbatim. */
export function createMessageProgram(ts) {
  const configPath = join(MESSAGE_PACKAGE, "tsconfig.json");
  const read = ts.readConfigFile(configPath, (p) => readFileSync(p, "utf8"));
  if (read.error) {
    throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, "\n"));
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, MESSAGE_PACKAGE);
  return ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
}

/**
 * The names the package barrel actually exports, and whether each has a value side.
 *
 * Milestones 3A–5C permit only their explicitly authorized runtime functions and error classes.
 * All other names remain type-only.
 */
export function readBarrelExports(ts, program) {
  const checker = program.getTypeChecker();
  const entry = program.getSourceFile(join(MESSAGE_PACKAGE, "src", "index.ts"));
  if (!entry) throw new Error("could not load packages/message/src/index.ts into the program");

  const moduleSymbol = checker.getSymbolAtLocation(entry);
  if (!moduleSymbol) throw new Error("packages/message/src/index.ts is not a module");

  return checker.getExportsOfModule(moduleSymbol).map((symbol) => {
    const resolved =
      symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const meaning = resolved.flags;
    return {
      name: symbol.getName(),
      isType: Boolean(
        meaning & (ts.SymbolFlags.Type | ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Interface),
      ),
      isValue: Boolean(meaning & ts.SymbolFlags.Value),
    };
  });
}

/**
 * The string-literal members of a union type alias, in declaration order.
 *
 * Used to prove that `Capability`, `Reason`, `Phase` and the retry vocabulary are exactly what the
 * doctrine froze — read from the compiled type, not from the source text that declares it.
 */
export function unionMembers(ts, program, typeName) {
  const checker = program.getTypeChecker();
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile) continue;
    for (const statement of file.statements) {
      if (!ts.isTypeAliasDeclaration(statement)) continue;
      if (statement.name.text !== typeName) continue;
      const type = checker.getTypeAtLocation(statement.name);
      const parts = type.isUnion() ? type.types : [type];
      return parts.map((t) =>
        t.isStringLiteral() ? t.value : checker.typeToString(t),
      );
    }
  }
  throw new Error(`type alias "${typeName}" not found in the program`);
}

/** Every `.d.ts` file under a directory. */
export function declarationFiles(dir) {
  const out = [];
  const walk = (current) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".d.ts")) out.push(full);
    }
  };
  walk(dir);
  return out;
}

/**
 * Walk a declaration file's AST and report every banned construct.
 *
 * The four bans, and why each is a ban rather than a preference:
 *
 * - **`any`** — §3.4 freezes "no `any` in any public signature". An `any` in a contract is a hole
 *   through which every other guarantee in the type layer leaks.
 * - **`node:` specifiers** — §3.4 freezes `@mailphase/message` as running on Deno, Bun, Workers and
 *   in browsers. One `node:` import makes that false everywhere at once.
 * - **`Buffer`** and **`NodeJS.*`** — the same leak wearing different clothes. These compile
 *   silently when an ambient `@types/node` is in scope, and fail only for the user on the runtime
 *   that has no Node globals.
 */
export function auditDeclarations(ts, files) {
  const findings = [];

  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const shown = displayPath(file);

    const at = (node) => {
      const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
      return `${shown}:${line + 1}:${character + 1}`;
    };

    const visit = (node) => {
      if (node.kind === ts.SyntaxKind.AnyKeyword) {
        findings.push({ kind: "any", where: at(node), detail: "`any` in a public signature" });
      }

      // `import("node:fs")`, `import ... from "node:fs"`, `export ... from "node:fs"`.
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        node.moduleSpecifier.text.startsWith("node:")
      ) {
        findings.push({
          kind: "node-import",
          where: at(node),
          detail: `imports ${node.moduleSpecifier.text}`,
        });
      }
      if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal) &&
        node.argument.literal.text.startsWith("node:")
      ) {
        findings.push({
          kind: "node-import",
          where: at(node),
          detail: `import type of ${node.argument.literal.text}`,
        });
      }

      // `Buffer`, and any `NodeJS.*` qualified name.
      if (ts.isTypeReferenceNode(node)) {
        const name = node.typeName;
        if (ts.isIdentifier(name) && name.text === "Buffer") {
          findings.push({ kind: "node-type", where: at(node), detail: "`Buffer` is Node-only" });
        }
        if (
          ts.isQualifiedName(name) &&
          ts.isIdentifier(name.left) &&
          name.left.text === "NodeJS"
        ) {
          findings.push({
            kind: "node-type",
            where: at(node),
            detail: `\`NodeJS.${name.right.text}\` is Node-only`,
          });
        }
      }

      ts.forEachChild(node, visit);
    };

    ts.forEachChild(source, visit);
  }

  return findings;
}

/**
 * Every property signature in the declaration output that is not `readonly`.
 *
 * The doctrine's immutability is not decorative: §5.1 freezes `Message` as deeply frozen, §11.1
 * freezes the envelope's forward paths, and §15.2 freezes the whole result shape. A mutable
 * property in a contract invites a consumer to write through it and then be surprised by
 * `Object.freeze`.
 *
 * Method signatures are exempt — a method is not state.
 */
export function mutableProperties(ts, files) {
  const findings = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const shown = displayPath(file);

    const visit = (node) => {
      if (ts.isPropertySignature(node)) {
        const isReadonly = (node.modifiers ?? []).some(
          (m) => m.kind === ts.SyntaxKind.ReadonlyKeyword,
        );
        if (!isReadonly) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
          findings.push({
            where: `${shown}:${line + 1}`,
            name: node.name.getText(source),
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(source, visit);
  }
  return findings;
}
