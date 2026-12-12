import { resolve } from "node:path";

import { readBoundedFile } from "./bounded-file.js";
import { SiteAuthoringError } from "./errors.js";
import { parseJsonWithDuplicateGuard } from "./json-guard.js";
import rules from "./_shared/structured-data-rules.json" with { type: "json" };
import { isSafeUrl } from "./_shared/url-safety.js";

const properties = new Set(rules.properties);
const types = new Set(rules.types);
const forbiddenTypes = new Set(rules.forbiddenTypes);
const protectedKeys = {
  page: new Set(rules.protectedPage),
  place: new Set(rules.protectedPlace),
  nested: new Set(rules.protectedNested),
};
const countryCodes = new Set(rules.countryCodes);

export const STRUCTURED_DATA_TARGETS = Object.freeze({
  "site-place": "STRUCTURED_DATA_TARGET_PLACE",
  page: "STRUCTURED_DATA_TARGET_PAGE",
});
export const STRUCTURED_DATA_FRONT_MATTER_EXAMPLE = 'structuredData: {"page":{"keywords":"Filipino food, Tacoma"}}';

export function structuredDataObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fieldPath(keys) {
  return keys.reduce((path, key) => {
    if (typeof key === "number") return `${path}[${key}]`;
    return /^[A-Za-z@_][A-Za-z0-9@_-]{0,79}$/u.test(key) ? `${path}.${key}` : path;
  }, "structuredData");
}

function refusal(code, path, message) {
  return new SiteAuthoringError(`structured_data.${code}`, message, { field: fieldPath(path) });
}

function duplicate(_key, path) {
  return refusal("duplicate_key", path, "Each structured data property may appear only once.");
}

export function parseAuthoredPageJson(raw, invalid) {
  return parseJsonWithDuplicateGuard(raw, {
    checkDuplicates: (path) => path[0] === "structuredData",
    onDuplicate: (key, path) => duplicate(key, path.slice(1)),
    onInvalid: invalid,
    maximumDepth: 256,
    preserveObjectPrototype: true,
  });
}

function nonblank(value) {
  return typeof value === "string" && value.trim() !== "";
}

function validWebsite(value) {
  if (typeof value !== "string" || !/^https?:\/\//iu.test(value) || /\s/u.test(value) || !isSafeUrl(value)) return false;
  const url = URL.parse(value);
  return url !== null && url.username === "" && url.password === "";
}

function validPlaceValue(path, value) {
  switch (path.join(".")) {
    case "url":
      return validWebsite(value);
    case "address":
      return structuredDataObject(value) && (value["@type"] === undefined || value["@type"] === "PostalAddress");
    case "address.addressCountry":
      return typeof value === "string" && countryCodes.has(value);
    case "geo":
      return structuredDataObject(value) && (value["@type"] === undefined || value["@type"] === "GeoCoordinates")
        && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90
        && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180;
    case "servesCuisine":
      return nonblank(value) || (Array.isArray(value) && value.length > 0 && value.every(nonblank));
    case "priceRange":
      return nonblank(value) && [...value].length < 100;
    case "amenityFeature":
      return (Array.isArray(value) ? value : [value]).every((item) => structuredDataObject(item)
        && item["@type"] === "LocationFeatureSpecification" && nonblank(item.name)
        && (typeof item.value === "boolean" || typeof item.value === "string" || Number.isFinite(item.value)));
    case "publicAccess":
      return typeof value === "boolean";
    default:
      return true;
  }
}

function validateNode(value, { path, depth, target, customRoot, locationPath }) {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw refusal("invalid_value", path, "Use a finite JSON number.");
  }
  if (!structuredDataObject(value) && !Array.isArray(value)) return;
  if (depth > rules.limits.maxDepth) {
    throw refusal("too_deep", path, `Use at most ${rules.limits.maxDepth} levels of structured data objects and arrays.`);
  }
  if (Array.isArray(value)) {
    value.forEach((child, index) => validateNode(child, {
      path: [...path, index], depth: depth + 1, target, customRoot: false, locationPath: undefined,
    }));
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const childPath = [...path, key];
    if (protectedKeys.nested.has(key) || (customRoot && protectedKeys[target].has(key))) {
      throw refusal("protected", childPath, "This structured data property is reserved for Taproot.");
    }
    if (customRoot && rules.protectedDirectObjectTypes.includes(key) && structuredDataObject(child) && Object.hasOwn(child, "@type")) {
      throw refusal("protected", [...childPath, "@type"], "Taproot owns the type of this structured data property.");
    }
    if (key === "@type" && !customRoot) {
      if (typeof child !== "string" || !types.has(child) || forbiddenTypes.has(child)) {
        throw refusal("invalid_type", childPath, "Use a supported Schema.org type for this value.");
      }
      continue;
    }
    if (!properties.has(key) || key.startsWith("@")) {
      throw refusal("unknown_property", childPath, "Use a bare property from the supported Schema.org vocabulary.");
    }
    const childLocation = locationPath === undefined ? undefined : [...locationPath, key];
    if (target === "place" && child !== null && childLocation !== undefined && !validPlaceValue(childLocation, child)) {
      throw refusal("invalid_value", childPath, "This value has the wrong shape for the place property.");
    }
    validateNode(child, { path: childPath, depth: depth + 1, target, customRoot: false, locationPath: childLocation });
  }
}

export function validateStructuredData(value, target) {
  if (!structuredDataObject(value)) throw refusal("object_required", [], "Supply a JSON object for the structured data patch.");
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > rules.limits.maxBytes) {
    throw refusal("too_large", [], `Keep the structured data patch within ${rules.limits.maxBytes} UTF-8 bytes.`);
  }
  if (target === "site-place") {
    validateNode(value, { path: [], depth: 1, target: "place", customRoot: true, locationPath: [] });
    return value;
  }
  for (const [key, patch] of Object.entries(value)) {
    if (key !== "page" && key !== "place") {
      throw refusal("unknown_property", [key], "A page patch accepts only the page and place targets.");
    }
    if (!structuredDataObject(patch)) throw refusal("object_required", [key], "Supply a JSON object for this target.");
    validateNode(patch, {
      path: [key], depth: 1, target: key, customRoot: true, locationPath: key === "place" ? [] : undefined,
    });
  }
  return value;
}

export function parseStructuredData(raw, target) {
  if (Buffer.byteLength(raw, "utf8") > rules.limits.maxBytes) {
    throw refusal("too_large", [], `Keep the structured data patch within ${rules.limits.maxBytes} UTF-8 bytes.`);
  }
  return validateStructuredData(
    parseJsonWithDuplicateGuard(raw, {
      onDuplicate: duplicate,
      maximumDepth: rules.limits.maxDepth + (target === "page" ? 1 : 0),
      onExcessDepth: (path) => refusal("too_deep", path, `Use at most ${rules.limits.maxDepth} levels of structured data objects and arrays.`),
      onInvalid: () => refusal("invalid_json", [], "Supply valid JSON for the structured data patch."),
    }),
    target,
  );
}

export async function readStructuredDataFile(cwd, file, target) {
  return parseStructuredData(await readJsonFile(cwd, file), target);
}

export async function readJsonFile(cwd, file) {
  const readFailure = () => new SiteAuthoringError("structured_data.file_invalid",
    "Provide a readable regular JSON file.", { field: file, exitCode: 2 });
  const bytes = await readBoundedFile(resolve(cwd ?? process.cwd(), file), {
    maximumBytes: rules.limits.maxBytes,
    failures: {
      inspect: readFailure, notRegular: readFailure, changed: readFailure, read: readFailure,
      tooLarge: () => refusal("too_large", [], `Keep the JSON file within ${rules.limits.maxBytes} UTF-8 bytes.`),
      isOwn: (error) => error instanceof SiteAuthoringError,
    },
  });
  if (bytes === undefined) throw readFailure();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw refusal("invalid_json", [], "Encode the JSON file as UTF-8.");
  }
}

export function requireStructuredDataPlace(patch, placeId) {
  if (patch?.place !== undefined && Object.keys(patch.place).length > 0 && !placeId) {
    throw refusal("place_required", ["place"], "Attach a place before supplying place overrides.");
  }
}
