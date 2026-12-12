import { sharedDeclaredThemeContextNames } from "../_shared/theme-contexts.js";
import registry from "../_shared/free-form-section-registry.json" with { type: "json" };
import { isSafeDecorationUrl as decorationDeliveryUrlIsSafe } from "../_shared/cta-decoration-paint.js";
import { imageDescriptionIssues, pickImageDescriptionFields } from "../_shared/image-description-validation.js";

import {
  CONTENT_ERROR_CODES as CODES,
  CONTENT_LIMITS,
  contentError,
  identifier,
  isPlainObject,
  isUuid,
  pointerSegment,
} from "./vocabulary.js";

function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export const FREE_FORM_SECTION_REGISTRY = deepFreeze(registry);

export function sectionBorderWidthProblem(value) {
  const { minimum, maximum } = FREE_FORM_SECTION_REGISTRY.section.attrs.borderBlockStartWidth;
  return value === undefined || (Number.isInteger(value) && value >= minimum && value <= maximum)
    ? null
    : `an integer from ${minimum} through ${maximum}`;
}

/**
 * An image converted from a Markdown media path carries `"src": ""` and
 * `"urls": []`, like body and component images: the API fills both from the
 * image id at read time (TR01187). Only that exact pair is unfilled; any other
 * empty value is still refused.
 */
function isUnfilledDelivery(image) {
  return image.src === "" && Array.isArray(image.urls) && image.urls.length === 0;
}

function validateImageDescription(image, path, label, report) {
  for (const issue of imageDescriptionIssues(image)) {
    report(`${path}/${issue.field}`, CODES.attrInvalid, `${label} ${issue.field} must ${issue.expected}.`);
  }
}

function normalizeProcessedSectionImage(value, definition, path, label, report) {
  let valid = true;
  const reject = (errorPath, code, message) => {
    valid = false;
    report(errorPath, code, message);
  };

  if (!isPlainObject(value)) {
    reject(path, CODES.attrInvalid, `${label} must be an object.`);
    return undefined;
  }

  const imageKeys = [...definition.requiredKeys, ...definition.optionalKeys];
  for (const key of Object.keys(value)) {
    if (!imageKeys.includes(key)) {
      reject(
        `${path}/${pointerSegment(key)}`,
        CODES.attrUnknown,
        `${label} field '${identifier(key)}' is not part of the processed-image shape.`,
      );
    }
  }
  for (const key of definition.requiredKeys) {
    if (!Object.hasOwn(value, key)) {
      reject(
        `${path}/${key}`,
        CODES.imageKeys,
        `${label} must include '${key}' so ownership and delivery rewriting can resolve it.`,
      );
    }
  }

  if (Object.hasOwn(value, "imageId") && !isUuid(value.imageId)) {
    reject(`${path}/imageId`, CODES.attrInvalid, `${label} imageId must be a canonical lowercase UUID.`);
  }
  const unfilled = isUnfilledDelivery(value);
  if (Object.hasOwn(value, "src")) {
    if (typeof value.src !== "string") {
      reject(`${path}/src`, CODES.attrInvalid, `${label} src must be a string.`);
    } else if (!unfilled && !decorationDeliveryUrlIsSafe(value.src)) {
      reject(
        `${path}/src`,
        value.src === "" ? CODES.imageKeys : CODES.attrInvalid,
        value.src === ""
          ? `${label} src has no usable delivery URL. Use the complete processed-image object returned by media upload.`
          : `${label} src must be an HTTPS or non-protocol-relative root URL without credentials, whitespace, controls, or backslashes.`,
      );
    }
  }

  if (Object.hasOwn(value, "urls")) {
    if (!Array.isArray(value.urls)) {
      reject(`${path}/urls`, CODES.attrInvalid, `${label} urls must be an array.`);
    } else {
      if (!unfilled && (value.urls.length < definition.urls.minItems || value.urls.length > definition.urls.maxItems)) {
        reject(
          `${path}/urls`,
          CODES.attrInvalid,
          `${label} urls must contain ${definition.urls.minItems} through ${definition.urls.maxItems} responsive candidates.`,
        );
      }
      for (let index = 0; index < value.urls.length; index += 1) {
        const option = value.urls[index];
        const optionPath = `${path}/urls/${index}`;
        if (!isPlainObject(option)) {
          reject(optionPath, CODES.attrInvalid, `A responsive ${label.toLowerCase()} URL must be an object.`);
          continue;
        }
        for (const key of Object.keys(option)) {
          if (!Object.hasOwn(definition.urls.fields, key)) {
            reject(
              `${optionPath}/${pointerSegment(key)}`,
              CODES.attrUnknown,
              `Responsive ${label.toLowerCase()} field '${identifier(key)}' is not supported.`,
            );
          }
        }
        if (
          typeof option.minWidth !== "number"
          || !Number.isInteger(option.minWidth)
          || option.minWidth < definition.urls.fields.minWidth.minimum
        ) {
          reject(`${optionPath}/minWidth`, CODES.attrInvalid, `Responsive ${label.toLowerCase()} minWidth must be a positive integer.`);
        }
        if (typeof option.url !== "string" || !decorationDeliveryUrlIsSafe(option.url)) {
          reject(
            `${optionPath}/url`,
            CODES.attrInvalid,
            `A responsive ${label.toLowerCase()} URL must be HTTPS or a non-protocol-relative root URL without credentials, whitespace, controls, or backslashes.`,
          );
        }
        if (
          option.type !== undefined
          && (typeof option.type !== "string" || !definition.urls.fields.type.values.includes(option.type))
        ) {
          reject(
            `${optionPath}/type`,
            CODES.attrInvalid,
            `Responsive ${label.toLowerCase()} type must be ${definition.urls.fields.type.values.map((entry) => JSON.stringify(entry)).join(" or ")} when present.`,
          );
        }
      }
      if (
        definition.srcMustMatchUrls
        && !unfilled
        && typeof value.src === "string"
        && !value.urls.some((option) => isPlainObject(option) && option.url === value.src)
      ) {
        reject(`${path}/src`, CODES.attrInvalid, `${label} src must equal one of its responsive urls[].url candidates.`);
      }
    }
  }

  for (const name of ["width", "height"]) {
    if (
      Object.hasOwn(value, name)
      && (typeof value[name] !== "number" || !Number.isInteger(value[name]) || value[name] <= 0)
    ) {
      reject(`${path}/${name}`, CODES.attrInvalid, `${label} ${name} must be a positive integer.`);
    }
  }
  if (Object.hasOwn(value, "alt") && typeof value.alt !== "string") {
    reject(`${path}/alt`, CODES.attrInvalid, `${label} alt must be a string.`);
  }

  validateImageDescription(value, path, label, reject);
  if (!valid) return undefined;
  return Object.freeze({
    imageId: value.imageId,
    src: value.src,
    urls: Object.freeze(value.urls.map((option) => Object.freeze({
      minWidth: option.minWidth,
      url: option.url,
      ...(option.type === undefined ? {} : { type: option.type }),
    }))),
    ...(Object.hasOwn(value, "width") ? { width: value.width } : {}),
    ...(Object.hasOwn(value, "height") ? { height: value.height } : {}),
    ...(Object.hasOwn(value, "alt") ? { alt: value.alt } : {}),
    ...pickImageDescriptionFields(value),
  });
}

function normalizeSectionFocus(value, definition, path, label, report) {
  if (value === undefined) value = definition.default;
  if (value === null && definition.nullable === true) return null;
  if (!isPlainObject(value)) {
    report(path, CODES.attrInvalid, `${label} must be a closed { x, y } point.`);
    return undefined;
  }

  let valid = true;
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(definition.fields, key)) {
      valid = false;
      report(`${path}/${pointerSegment(key)}`, CODES.attrUnknown, `${label} field '${identifier(key)}' is not supported.`);
    }
  }
  const normalized = {};
  for (const [name, coordinate] of Object.entries(definition.fields)) {
    const entry = Object.hasOwn(value, name) ? value[name] : coordinate.default;
    if (
      typeof entry !== "number"
      || !Number.isFinite(entry)
      || entry < coordinate.minimum
      || entry > coordinate.maximum
    ) {
      valid = false;
      report(
        `${path}/${name}`,
        CODES.attrInvalid,
        `${label} ${name} must be a finite number from ${coordinate.minimum} through ${coordinate.maximum}.`,
      );
    }
    normalized[name] = entry;
  }
  return valid ? Object.freeze(normalized) : undefined;
}

/** Validate and canonicalize the registry-owned section photo substrate. */
export function normalizeFreeFormSectionBackground(
  value,
  path = "/attrs/background",
  source = FREE_FORM_SECTION_REGISTRY,
) {
  const errors = [];
  const report = (errorPath, code, message) => {
    if (errors.length < CONTENT_LIMITS.documentErrors) errors.push(contentError(errorPath, code, message));
  };
  const finish = (background) => Object.freeze({ background, errors: Object.freeze(errors) });

  if (value === undefined || value === null) return finish(undefined);
  if (!isPlainObject(value)) {
    report(path, CODES.attrInvalid, "Section background must be an object when present.");
    return finish(undefined);
  }

  const fields = source.section.attrs.background.fields;
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(fields, key)) {
      report(`${path}/${pointerSegment(key)}`, CODES.attrUnknown, `Section background field '${identifier(key)}' is not supported.`);
    }
  }

  if (!Object.hasOwn(value, "image")) {
    report(`${path}/image`, CODES.imageKeys, "Section background must include a site-owned processed image.");
  }
  const image = Object.hasOwn(value, "image")
    ? normalizeProcessedSectionImage(value.image, fields.image, `${path}/image`, "Section background image", report)
    : undefined;
  const portraitImage = value.portraitImage === undefined || value.portraitImage === null
    ? null
    : normalizeProcessedSectionImage(
      value.portraitImage,
      fields.portraitImage,
      `${path}/portraitImage`,
      "Section background portrait image",
      report,
    );
  const focus = normalizeSectionFocus(value.focus, fields.focus, `${path}/focus`, "Section background focus", report);
  const portraitFocus = normalizeSectionFocus(
    value.portraitFocus,
    fields.portraitFocus,
    `${path}/portraitFocus`,
    "Section background portrait focus",
    report,
  );
  const scrimStrength = Object.hasOwn(value, "scrimStrength")
    ? value.scrimStrength
    : fields.scrimStrength.default;
  if (typeof scrimStrength !== "string" || !fields.scrimStrength.values.includes(scrimStrength)) {
    report(
      `${path}/scrimStrength`,
      CODES.attrInvalid,
      `Section background scrimStrength must be one of ${fields.scrimStrength.values.map((item) => JSON.stringify(item)).join(", ")}.`,
    );
  }

  if (errors.length > 0 || image === undefined || focus === undefined || portraitFocus === undefined) {
    return finish(undefined);
  }
  return finish(Object.freeze({
    image,
    portraitImage,
    focus,
    portraitFocus,
    scrimStrength,
  }));
}

/**
 * Validate and canonicalize one section decoration from the registry.
 *
 * The returned image keeps the standard `imageId`/`src`/`urls` delivery keys:
 * the API's ownership rewriter only replaces keys already present in the
 * document. URLs are still restricted here because pulled `.pm.json` files and
 * Markdown headers are untrusted authoring input, even though an owned image is
 * re-enriched before the generator sees it.
 */
export function normalizeFreeFormSectionDecoration(
  value,
  path = "/attrs/decoration",
  source = FREE_FORM_SECTION_REGISTRY,
) {
  const errors = [];
  const report = (errorPath, code, message) => {
    if (errors.length < CONTENT_LIMITS.documentErrors) errors.push(contentError(errorPath, code, message));
  };
  const finish = (decoration) => Object.freeze({
    decoration,
    errors: Object.freeze(errors),
  });

  if (value === undefined || value === null) return finish(undefined);
  if (!isPlainObject(value)) {
    report(path, CODES.attrInvalid, "Section decoration must be an object when present.");
    return finish(undefined);
  }

  const fields = source.section.attrs.decoration.fields;
  for (const key of Object.keys(value)) {
    if (errors.length >= CONTENT_LIMITS.documentErrors) break;
    if (!Object.hasOwn(fields, key)) {
      report(
        `${path}/${pointerSegment(key)}`,
        CODES.attrUnknown,
        `Section decoration field '${identifier(key)}' is not supported.`,
      );
    }
  }

  const imagePath = `${path}/image`;
  const imageDefinition = fields.image;
  const image = value.image;
  if (!Object.hasOwn(value, "image")) {
    report(imagePath, CODES.imageKeys, "Section decoration must include a site-owned processed image.");
  } else if (!isPlainObject(image)) {
    report(imagePath, CODES.attrInvalid, "Section decoration image must be an object.");
  } else {
    const imageKeys = [...imageDefinition.requiredKeys, ...imageDefinition.optionalKeys];
    for (const key of Object.keys(image)) {
      if (errors.length >= CONTENT_LIMITS.documentErrors) break;
      if (!imageKeys.includes(key)) {
        report(
          `${imagePath}/${pointerSegment(key)}`,
          CODES.attrUnknown,
          `Section decoration image field '${identifier(key)}' is not part of the processed-image shape.`,
        );
      }
    }
    for (const key of imageDefinition.requiredKeys) {
      if (!Object.hasOwn(image, key)) {
        report(
          `${imagePath}/${key}`,
          CODES.imageKeys,
          `Section decoration image must include '${key}' so ownership and delivery rewriting can resolve it.`,
        );
      }
    }

    if (Object.hasOwn(image, "imageId") && !isUuid(image.imageId)) {
      report(`${imagePath}/imageId`, CODES.attrInvalid, "Section decoration imageId must be a canonical lowercase UUID.");
    }

    const unfilled = isUnfilledDelivery(image);
    if (Object.hasOwn(image, "src")) {
      if (typeof image.src !== "string") {
        report(`${imagePath}/src`, CODES.attrInvalid, "Section decoration image src must be a string.");
      } else if (!unfilled && !decorationDeliveryUrlIsSafe(image.src)) {
        report(
          `${imagePath}/src`,
          image.src === "" ? CODES.imageKeys : CODES.attrInvalid,
          image.src === ""
            ? "Section decoration image src has no usable delivery URL. Use the complete processed-image object returned by media upload."
            : "Section decoration image src must be an HTTPS or non-protocol-relative root URL without credentials, whitespace, controls, or backslashes.",
        );
      }
    }

    if (Object.hasOwn(image, "urls")) {
      if (!Array.isArray(image.urls)) {
        report(`${imagePath}/urls`, CODES.attrInvalid, "Section decoration image urls must be an array.");
      } else {
        if (
          !unfilled
          && (image.urls.length < imageDefinition.urls.minItems || image.urls.length > imageDefinition.urls.maxItems)
        ) {
          report(
            `${imagePath}/urls`,
            CODES.attrInvalid,
            `Section decoration image urls must contain ${imageDefinition.urls.minItems} through ${imageDefinition.urls.maxItems} responsive candidates.`,
          );
        }
        for (let index = 0; index < image.urls.length && errors.length < CONTENT_LIMITS.documentErrors; index += 1) {
          const option = image.urls[index];
          const optionPath = `${imagePath}/urls/${index}`;
          if (!isPlainObject(option)) {
            report(optionPath, CODES.attrInvalid, "A responsive decoration image URL must be an object.");
            continue;
          }
          for (const key of Object.keys(option)) {
            if (!Object.hasOwn(imageDefinition.urls.fields, key)) {
              report(
                `${optionPath}/${pointerSegment(key)}`,
                CODES.attrUnknown,
                `Responsive decoration image field '${identifier(key)}' is not supported.`,
              );
            }
          }
          if (
            typeof option.minWidth !== "number"
            || !Number.isInteger(option.minWidth)
            || option.minWidth < imageDefinition.urls.fields.minWidth.minimum
          ) {
            report(`${optionPath}/minWidth`, CODES.attrInvalid, "Responsive decoration minWidth must be a positive integer.");
          }
          if (typeof option.url !== "string" || !decorationDeliveryUrlIsSafe(option.url)) {
            report(
              `${optionPath}/url`,
              CODES.attrInvalid,
              "A responsive decoration URL must be HTTPS or non-protocol-relative root URL without credentials, whitespace, controls, or backslashes.",
            );
          }
          if (
            option.type !== undefined
            && (
              typeof option.type !== "string"
              || !imageDefinition.urls.fields.type.values.includes(option.type)
            )
          ) {
            report(`${optionPath}/type`, CODES.attrInvalid, "Responsive decoration image type must be 'image/webp'.");
          }
        }
        if (
          imageDefinition.srcMustMatchUrls
          && !unfilled
          && typeof image.src === "string"
          && !image.urls.some((option) => isPlainObject(option) && option.url === image.src)
        ) {
          report(`${imagePath}/src`, CODES.attrInvalid, "Section decoration image src must equal one of its responsive urls[].url candidates.");
        }
      }
    }

    for (const name of ["width", "height"]) {
      if (
        Object.hasOwn(image, name)
        && (typeof image[name] !== "number" || !Number.isInteger(image[name]) || image[name] <= 0)
      ) {
        report(`${imagePath}/${name}`, CODES.attrInvalid, `Section decoration image ${name} must be a positive integer.`);
      }
    }
    if (Object.hasOwn(image, "alt") && typeof image.alt !== "string") {
      report(`${imagePath}/alt`, CODES.attrInvalid, "Section decoration image alt must be a string.");
    }
    validateImageDescription(image, imagePath, "Section decoration image", report);
  }

  const usesNaturalSize = validateSectionDecorationOptions(value, fields, path, report);

  if (errors.length > 0 || !isPlainObject(image)) return finish(undefined);
  const normalizedImage = {
    imageId: image.imageId,
    src: image.src,
    urls: Object.freeze(image.urls.map((option) => Object.freeze({
      minWidth: option.minWidth,
      url: option.url,
      ...(option.type === undefined ? {} : { type: option.type }),
    }))),
    ...(Object.hasOwn(image, "width") ? { width: image.width } : {}),
    ...(Object.hasOwn(image, "height") ? { height: image.height } : {}),
    ...(Object.hasOwn(image, "alt") ? { alt: image.alt } : {}),
    ...pickImageDescriptionFields(image),
  };
  const normalized = { image: Object.freeze(normalizedImage) };
  for (const [name, definition] of Object.entries(fields)) {
    if (name === "image") continue;
    // A field with no default stays absent. The width default applies only without a height size
    // or natural sizing (TR01416, TR01454).
    const fallback = name === "inlineSizePercent" && (Object.hasOwn(value, "blockSizePercent") || usesNaturalSize)
      ? undefined
      : definition.default;
    const resolved = value[name] ?? fallback;
    if (resolved !== undefined) normalized[name] = resolved;
  }
  return finish(Object.freeze(normalized));
}

/** The Section paint fields also apply when a settings document stores only the image identity. */
export function sectionDecorationOptionProblems(value, path) {
  const errors = [];
  const report = (errorPath, code, message) => errors.push(contentError(errorPath, code, message));
  validateSectionDecorationOptions(value, FREE_FORM_SECTION_REGISTRY.section.attrs.decoration.fields, path, report);
  return errors;
}

function validateSectionDecorationOptions(value, fields, path, report) {
  const naturalSize = value.sizeMode === "natural";
  if (naturalSize && !fields.repeat.values.includes(value.repeat)) {
    report(`${path}/sizeMode`, CODES.attrInvalid, "Section decoration natural size requires a repeat keyword.");
  }

  // Two-axis repeat uses natural sizing even when the mode is omitted (TR01416).
  const usesNaturalSize = naturalSize || value.repeat === "repeat";
  // TR01329: width and height sizes are exclusive, so one conflict replaces both range checks.
  const sizeConflict = !usesNaturalSize && Object.hasOwn(value, "inlineSizePercent") && Object.hasOwn(value, "blockSizePercent");
  if (sizeConflict) {
    report(
      `${path}/blockSizePercent`,
      CODES.attrInvalid,
      "Section decoration blockSizePercent cannot be combined with inlineSizePercent. Use only one of the two sizes.",
    );
  }

  if (usesNaturalSize) {
    const setting = naturalSize ? 'sizeMode "natural"' : 'repeat "repeat"';
    for (const name of ["inlineSizePercent", "blockSizePercent"]) {
      if (!Object.hasOwn(value, name)) continue;
      report(
        `${path}/${name}`,
        CODES.attrInvalid,
        `Section decoration ${name} cannot be combined with ${setting}. A repeating decoration tiles at the image's natural size, so leave the size out.`,
      );
    }
  }

  for (const [name, definition] of Object.entries(fields)) {
    if (name === "image" || !Object.hasOwn(value, name)) continue;
    if ((sizeConflict || usesNaturalSize) && (name === "inlineSizePercent" || name === "blockSizePercent")) continue;
    const fieldPath = `${path}/${name}`;
    const entry = value[name];
    if (definition.type === "boolean") {
      if (typeof entry !== "boolean") report(fieldPath, CODES.attrInvalid, `Section decoration ${name} must be true or false.`);
      continue;
    }
    if (definition.type === "enum") {
      if (typeof entry !== "string" || !definition.values.includes(entry)) {
        report(
          fieldPath,
          CODES.attrInvalid,
          `Section decoration ${name} must be one of ${definition.values.map((item) => JSON.stringify(item)).join(", ")}.`,
        );
      }
      continue;
    }
    if (
      typeof entry !== "number"
      || !Number.isFinite(entry)
      || (definition.type === "integer" && !Number.isInteger(entry))
      || entry < definition.minimum
      || entry > definition.maximum
    ) {
      report(
        fieldPath,
        CODES.attrInvalid,
        `Section decoration ${name} must be ${definition.type === "integer" ? "an integer" : "a finite number"} from ${definition.minimum} through ${definition.maximum}.`,
      );
    }
  }

  return usesNaturalSize;
}

/** The exact, sorted context names present in both staged site themes. */
export function sharedThemeContextNames(lightTheme, darkTheme) {
  return Object.freeze(sharedDeclaredThemeContextNames(lightTheme, darkTheme));
}

/**
 * Resolve one root document node through the declarative placement registry.
 * Components carry their own placement row; ordinary nodes use `rootNodes`.
 */
export function freeFormRootPresentation(node, source = FREE_FORM_SECTION_REGISTRY) {
  if (!isPlainObject(node) || typeof node.type !== "string") return undefined;
  if (node.type === "componentBlock") {
    const componentType = isPlainObject(node.attrs) ? node.attrs.componentType : undefined;
    return typeof componentType === "string" && Object.hasOwn(source.components, componentType)
      ? source.components[componentType]
      : undefined;
  }
  return Object.hasOwn(source.rootNodes, node.type) ? source.rootNodes[node.type] : undefined;
}

/**
 * The theme context a Section, CTA or Form names in its authored data.
 * Returns the field's location relative to the node, or undefined.
 */
export function namedContext(node, source = FREE_FORM_SECTION_REGISTRY) {
  if (!isPlainObject(node) || !isPlainObject(node.attrs)) return undefined;
  if (node.type === source.section.nodeType) {
    return typeof node.attrs.context === "string"
      ? { context: node.attrs.context, field: "/attrs/context" }
      : undefined;
  }
  if (node.type !== "componentBlock" || !["cta", "form"].includes(node.attrs.componentType)) return undefined;
  if (typeof node.attrs.componentData !== "string") return undefined;
  let data;
  try {
    data = JSON.parse(node.attrs.componentData);
  } catch {
    return undefined;
  }
  return isPlainObject(data) && typeof data.context === "string"
    ? { context: data.context, field: node.attrs.componentType === "form" ? "/attrs/componentData/context" : "/attrs/componentData" }
    : undefined;
}

/** Whether a structurally validated document needs staged theme settings. */
export function hasNamedFreeFormSectionContext(document, source = FREE_FORM_SECTION_REGISTRY) {
  let found = false;

  function visit(node) {
    if (found || !isPlainObject(node)) return;
    if (namedContext(node, source)?.context) {
      found = true;
      return;
    }
    if (Array.isArray(node.content)) node.content.forEach(visit);
  }

  visit(document);
  return found;
}

/**
 * Validate explicit section contexts without I/O or mutation. The same helper
 * can guard editor documents and generator inputs once those runtimes consume
 * the registry. Document-shape validation remains `validateDocument`'s job.
 */
export function validateFreeFormSectionContexts(
  document,
  allowedContexts,
  source = FREE_FORM_SECTION_REGISTRY,
) {
  const allowed = new Set(
    Array.isArray(allowedContexts) ? allowedContexts.filter((name) => typeof name === "string") : [],
  );
  const alternatives = [...allowed].sort();
  const suffix = alternatives.length > 0
    ? `Declared alternatives: ${alternatives.join(", ")}.`
    : "The staged light and dark themes declare no shared context alternatives.";
  const errors = [];

  function visit(node, path) {
    if (errors.length >= CONTENT_LIMITS.documentErrors) return false;
    if (!isPlainObject(node)) return true;
    const named = namedContext(node, source);
    if (named) {
      const { context } = named;
      if (!allowed.has(context)) {
        const owner = node.type === source.section.nodeType ? "Section" : node.attrs.componentType === "form" ? "Form" : "Call to action";
        errors.push(contentError(
          `${path}${named.field}`,
          CODES.sectionContextUnknown,
          `${owner} context '${context}' is not declared by both staged themes. ${suffix}`,
        ));
        if (errors.length >= CONTENT_LIMITS.documentErrors) return false;
      }
    }
    if (!Array.isArray(node.content)) return true;
    for (let index = 0; index < node.content.length; index += 1) {
      if (!visit(node.content[index], `${path}/content/${index}`)) return false;
    }
    return true;
  }

  visit(document, "");
  return Object.freeze({ errors: Object.freeze(errors) });
}
