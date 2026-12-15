import { supportsSurfaceStyle } from "../_shared/surface-styles.js";
import { CLI_BINARY_NAME } from "../constants.js";
import {
  COMPONENT_TYPES,
  canonicalizeComponentData,
  getComponentDefinition,
  getComponentPropertyReference,
  mapComponentImages,
} from "../content/components.js";
import { CONTENT_LIMITS } from "../content/vocabulary.js";
import { FORM_KEY_MAXIMUM_LENGTH, FORM_KEY_PATTERN } from "../forms-contract.js";

function componentSummary(type) {
  const definition = getComponentDefinition(type);
  return {
    type,
    displayName: definition.displayName,
    summary: definition.summary,
    helpCommand: `${CLI_BINARY_NAME} help component ${type}`,
  };
}

export function listComponentTypeReferences() {
  return COMPONENT_TYPES.map(componentSummary);
}

const EXAMPLE_MEDIA_PATH = "media/photo.webp";

export const REUSABLE_BLOCK_CATALOG_COMMAND = `${CLI_BINARY_NAME} pages blocks pull`;
export const REUSABLE_BLOCK_RELEASE_GUIDANCE =
  "Include publishing preferences in the release when the definition exists only in draft. "
  + "The draft catalog cannot identify a selected release's definitions.";

export function reusablePlacementReference(type) {
  const key = type === "cta" ? "open-house" : "newsletter";
  const formWidth = type === "form" ? getComponentPropertyReference(type).find(({ name }) => name === "width").schema : undefined;
  const properties = { reusableKey: { type: "string", pattern: FORM_KEY_PATTERN.source, maxLength: FORM_KEY_MAXIMUM_LENGTH } };
  if (formWidth !== undefined) properties.width = formWidth;
  const data = formWidth === undefined ? { reusableKey: key } : { reusableKey: key, width: "content" };
  return {
    fields: formWidth === undefined ? "Use reusableKey as the only field." : "Use reusableKey and an optional width override.",
    data,
    schema: {
      type: "object", required: ["reusableKey"], additionalProperties: false,
      properties,
    },
    markdown: "```component:" + type + "\n" + JSON.stringify(data) + "\n```",
    componentBlock: {
      type: "componentBlock",
      attrs: { componentType: type, componentData: canonicalizeComponentData(type, data) },
    },
    catalog: REUSABLE_BLOCK_CATALOG_COMMAND,
    release: REUSABLE_BLOCK_RELEASE_GUIDANCE,
  };
}

export function getComponentReference(type) {
  const definition = getComponentDefinition(type);
  if (!definition) return undefined;
  const example = definition.example;
  // Markdown names each image by its media path; pages push resolves it (TR01187).
  const markdownData = mapComponentImages(type, example, (value) => (value === null ? null : EXAMPLE_MEDIA_PATH));
  const markdownExample = `\`\`\`component:${type}\n${JSON.stringify(markdownData, null, 2)}\n\`\`\``;
  return {
    type,
    displayName: definition.displayName,
    summary: definition.summary,
    dataEncoding:
      type === "cta" || type === "form"
        ? "Use a JSON string in componentData. A reusable reference also accepts an object, which the CLI sends as the canonical JSON string."
        : "componentData is a JSON string containing an object.",
    ...(supportsSurfaceStyle("componentBlock", type) ? {
      surfaceStyle: "In .pm.json set attrs.surfaceStyle beside componentData. A preset overrides the reusable key and site defaults field by field. Omit to inherit or choose none to turn it off. See help settings.",
    } : {}),
    componentDataMaxUtf8Bytes: CONTENT_LIMITS.componentDataBytes,
    additionalProperties: false,
    properties: getComponentPropertyReference(type),
    editorInitialData: definition.defaultData,
    accessibility: definition.accessibility,
    example,
    markdownExample,
    ...(definition.authoring
      ? {
        authoringNotes: definition.authoring.notes,
        authoringMarkdownExample: definition.authoring.markdownExample,
      }
      : {}),
    ...(type === "cta" || type === "form" ? { reusablePlacement: reusablePlacementReference(type) } : {}),
    componentBlockExample: {
      type: "componentBlock",
      attrs: {
        componentType: type,
        componentData: canonicalizeComponentData(type, example),
      },
    },
  };
}
