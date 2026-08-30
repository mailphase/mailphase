import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { MESSAGE_PACKAGE, REPO_ROOT, loadTypeScript } from "./typescript-surface.mjs";

const BANNED_MODULES = new Set(["fs", "path", "net", "tls", "dns", "punycode"]);
const BANNED_GLOBALS = new Set(["Buffer", "process", "NodeJS", "__dirname", "__filename"]);

function moduleProblem(specifier) {
  if (specifier.startsWith("node:")) return `Node built-in import ${JSON.stringify(specifier)}`;
  const root = specifier.split("/")[0];
  if (BANNED_MODULES.has(root)) return `Node-only module import ${JSON.stringify(specifier)}`;
  return undefined;
}

/** Audit one TypeScript source using the compiler AST, not text matching. */
export function auditRuntimeSource(ts, sourceText, fileName = "probe.ts") {
  const findings = [];
  const source = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);

  const at = (node) => {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    return `${fileName}:${line + 1}:${character + 1}`;
  };

  const checkModule = (literal, node) => {
    if (!literal || !ts.isStringLiteral(literal)) return;
    const detail = moduleProblem(literal.text);
    if (detail !== undefined) findings.push({ kind: "node-import", where: at(node), detail });
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      checkModule(node.moduleSpecifier, node);
    }
    if (
      ts.isCallExpression(node) &&
      node.arguments.length === 1 &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      checkModule(node.arguments[0], node);
    }
    if (ts.isIdentifier(node) && BANNED_GLOBALS.has(node.text)) {
      const parent = node.parent;
      const isDeclarationName =
        (ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent)) &&
        parent.name === node;
      const isPropertyName =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        ((ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent)) &&
          parent.name === node);
      if (!isDeclarationName && !isPropertyName) {
        findings.push({
          kind: "node-global",
          where: at(node),
          detail: `Node-only global ${JSON.stringify(node.text)}`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(source, visit);
  return findings;
}

function sourceFiles(directory) {
  const files = [];
  const walk = (current) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".ts")) files.push(full);
    }
  };
  walk(directory);
  return files;
}

export function checkRuntimePortability() {
  const ts = loadTypeScript();
  const files = sourceFiles(join(MESSAGE_PACKAGE, "src"));
  const findings = [];
  for (const file of files) {
    const shown = relative(REPO_ROOT, file).replaceAll("\\", "/");
    findings.push(...auditRuntimeSource(ts, readFileSync(file, "utf8"), shown));
  }
  return { files, findings };
}
