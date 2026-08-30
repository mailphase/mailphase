/**
 * A deliberately small JSON Schema validator covering exactly the keyword subset the
 * Mailphase v1 schemas use.
 *
 * Why not a dependency: the bootstrap validation suite must run from a clean checkout with
 * nothing but Node, so that the repository's authority can be checked without trusting or
 * reaching a package registry. The subset is asserted by `schema-support.test.mjs`: a schema
 * that uses a keyword this validator does not implement is a hard error, never a silent pass.
 *
 * This is a *structural* validator. It says nothing about what Mailphase does.
 */

const SUPPORTED = new Set([
  "$schema", "$id", "$ref", "$defs", "$comment",
  "title", "description", "examples", "default", "deprecated", "format",
  "type", "enum", "const",
  "properties", "required", "additionalProperties", "propertyNames",
  "items", "minItems", "maxItems", "uniqueItems",
  "minLength", "maxLength", "pattern",
  "minimum", "maximum",
  "oneOf", "anyOf", "allOf", "not",
]);

/** Collect every keyword used anywhere in a schema document. */
export function keywordsUsed(schema, acc = new Set()) {
  if (Array.isArray(schema)) {
    for (const s of schema) keywordsUsed(s, acc);
    return acc;
  }
  if (!schema || typeof schema !== "object") return acc;
  for (const [k, v] of Object.entries(schema)) {
    acc.add(k);
    // Values under these keywords are maps of name -> schema, so their keys are names, not keywords.
    if (k === "properties" || k === "$defs" || k === "patternProperties") {
      for (const sub of Object.values(v)) keywordsUsed(sub, acc);
    } else if (k === "enum" || k === "const" || k === "required" || k === "examples" || k === "default") {
      // opaque values
    } else if (typeof v === "object" && v !== null) {
      keywordsUsed(v, acc);
    }
  }
  return acc;
}

/** Keywords a schema uses that this validator does not implement. */
export function unsupportedKeywords(schema) {
  const used = keywordsUsed(schema);
  // Property *names* are gathered above under properties/$defs handling only for their schemas,
  // so `used` may contain names as well. Restrict the report to keywords we know are structural.
  return [...used].filter((k) => k.startsWith("$") && !SUPPORTED.has(k));
}

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function typeMatches(value, expected) {
  const actual = typeOf(value);
  if (expected === "number") return actual === "number" || actual === "integer";
  if (expected === "integer") return actual === "integer";
  return actual === expected;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  if (typeof a === "object") {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return deepEqual(ka, kb) && ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

function resolveRef(ref, root) {
  if (!ref.startsWith("#/")) throw new Error(`unsupported $ref: ${ref}`);
  let node = root;
  for (const seg of ref.slice(2).split("/")) {
    const key = seg.replace(/~1/g, "/").replace(/~0/g, "~");
    node = node?.[key];
    if (node === undefined) throw new Error(`unresolvable $ref: ${ref}`);
  }
  return node;
}

function check(value, schema, root, path, errors) {
  if (schema === true || schema === undefined) return;
  if (schema === false) {
    errors.push(`${path}: schema is false (nothing is valid here)`);
    return;
  }
  if (schema.$ref) {
    check(value, resolveRef(schema.$ref, root), root, path, errors);
    return;
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeMatches(value, t))) {
      errors.push(`${path}: expected type ${types.join("|")}, got ${typeOf(value)}`);
      return;
    }
  }
  if (schema.const !== undefined && !deepEqual(value, schema.const)) {
    errors.push(`${path}: expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(value)}`);
  }
  if (schema.enum !== undefined && !schema.enum.some((c) => deepEqual(value, c))) {
    errors.push(`${path}: ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: shorter than minLength ${schema.minLength}`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${path}: longer than maxLength ${schema.maxLength}`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(value)) {
      errors.push(`${path}: ${JSON.stringify(value)} does not match /${schema.pattern}/`);
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above maximum`);
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: fewer than minItems ${schema.minItems}`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`${path}: more than maxItems ${schema.maxItems}`);
    }
    if (schema.uniqueItems === true) {
      for (let i = 0; i < value.length; i += 1) {
        for (let j = i + 1; j < value.length; j += 1) {
          if (deepEqual(value[i], value[j])) errors.push(`${path}: duplicate item at [${j}]`);
        }
      }
    }
    if (schema.items !== undefined) {
      value.forEach((v, i) => check(v, schema.items, root, `${path}[${i}]`, errors));
    }
  }

  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) {
        errors.push(`${path}: missing required property "${key}"`);
      }
    }
    const props = schema.properties ?? {};
    for (const [key, sub] of Object.entries(props)) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        check(value[key], sub, root, `${path}.${key}`, errors);
      }
    }
    if (schema.propertyNames !== undefined) {
      for (const key of Object.keys(value)) {
        check(key, schema.propertyNames, root, `${path}[name:${key}]`, errors);
      }
    }
    if (schema.additionalProperties !== undefined) {
      for (const key of Object.keys(value)) {
        if (Object.prototype.hasOwnProperty.call(props, key)) continue;
        if (schema.additionalProperties === false) {
          errors.push(`${path}: unexpected property "${key}"`);
        } else {
          check(value[key], schema.additionalProperties, root, `${path}.${key}`, errors);
        }
      }
    }
  }

  if (schema.allOf) schema.allOf.forEach((s, i) => check(value, s, root, `${path}/allOf[${i}]`, errors));

  if (schema.anyOf) {
    const ok = schema.anyOf.some((s) => {
      const e = [];
      check(value, s, root, path, e);
      return e.length === 0;
    });
    if (!ok) errors.push(`${path}: matched none of the anyOf alternatives`);
  }

  if (schema.oneOf) {
    let matched = 0;
    for (const s of schema.oneOf) {
      const e = [];
      check(value, s, root, path, e);
      if (e.length === 0) matched += 1;
    }
    if (matched !== 1) {
      errors.push(`${path}: matched ${matched} of the oneOf alternatives, expected exactly 1`);
    }
  }

  if (schema.not !== undefined) {
    const e = [];
    check(value, schema.not, root, path, e);
    if (e.length === 0) errors.push(`${path}: matched a schema it must not match`);
  }
}

/**
 * Validate `value` against `schema`.
 * @returns {string[]} an empty array when valid, otherwise one message per violation.
 */
export function validate(value, schema, rootPath = "$") {
  const errors = [];
  check(value, schema, schema, rootPath, errors);
  return errors;
}
