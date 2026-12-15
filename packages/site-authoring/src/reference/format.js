import { CLI_BINARY_NAME } from "../constants.js";
import { CONTENT_ERROR_CODES } from "../content/vocabulary.js";
import { formatFontCatalog } from "../font-catalog.js";
import { formatPresentationReference } from "./presentation/format.js";
import { formatFixedValues } from "../styling-fixed-values.js";
import { formatTokenPaints } from "../token-reach.js";
import { formatNewPageManifest, formatTypedPageReference } from "../typed-page-reference.js";
import { REUSABLE_BLOCK_CATALOG_COMMAND, REUSABLE_BLOCK_RELEASE_GUIDANCE } from "./components.js";

function formatTokenReference({ tokens, paintCatalog, pinning }) {
  const derivations = Object.entries(tokens).map(([name, { derivation, note }]) => {
    const rolePlan = derivation === null ? note : `${derivation.role}.${derivation.slot} — ${derivation.defaultStop}`;
    return `  ${name.padEnd(18)} ${rolePlan}`;
  });
  return [
    "What each token paints",
    ...formatTokenPaints(tokens, paintCatalog),
    "",
    "Static role plan and default lightness stops",
    ...derivations,
    "",
    pinning,
    "",
  ].join("\n");
}

function formatPageTokenReach(rows = []) {
  if (!rows.length) return "";
  return "\n\nTemplate token reach\n" + rows.map(({ token, file, markup, part, label }) =>
    `  ${label} — ${token} (${file}, ${markup}, ${part})`
  ).join("\n") + "\n";
}

function schemaLabel(schema) {
  if (schema.anyOf) return schema.anyOf.map(schemaLabel).join(" | ");
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (schema.type === "array") return `array<${schemaLabel(schema.items)}>`;
  if (Array.isArray(schema.type)) return schema.type.join(" | ");
  if (schema.format) return `${schema.type} (${schema.format})`;
  return schema.type;
}

function schemaConstraints(schema) {
  const constraints = [];
  if (schema.minimum !== undefined) constraints.push(`minimum ${schema.minimum}`);
  if (schema.maximum !== undefined) constraints.push(`maximum ${schema.maximum}`);
  if (schema.minItems !== undefined) constraints.push(`minimum ${schema.minItems} items`);
  if (schema.maxItems !== undefined) constraints.push(`maximum ${schema.maxItems} items`);
  if (schema.minLength !== undefined) constraints.push(`minimum length ${schema.minLength}`);
  if (schema.maxLength !== undefined) constraints.push(`maximum length ${schema.maxLength}`);
  if (schema.pattern !== undefined) constraints.push(`pattern ${JSON.stringify(schema.pattern)}`);
  if (schema.allowedUnits !== undefined) constraints.push(`allowed units ${schema.allowedUnits.join(", ")}`);
  if (schema.builtInValues !== undefined) constraints.push(`built-ins ${schema.builtInValues.join(", ")}`);
  if (schema.applicationRegistered?.accepted === true) {
    constraints.push(`application-registered names accepted; ${schema.applicationRegistered.requirement}`);
  }
  if (schema.valueDescriptions !== undefined) {
    for (const [value, text] of Object.entries(schema.valueDescriptions)) constraints.push(`${value}: ${text.replace(/\.$/u, "")}`);
  }
  if (schema.description) constraints.push(schema.description);
  return constraints;
}

function formatSchemaLine(name, schema, required, indent) {
  const constraints = schemaConstraints(schema);
  // A required image (TR01322) takes no null in either form.
  const label = schema.markdownType
    ? Array.isArray(schema.type)
      ? "media path | null in Markdown; object | null in .pm.json"
      : "media path in Markdown; object in .pm.json"
    : schemaLabel(schema);
  return `${indent}${name.padEnd(Math.max(1, 28 - indent.length))} ${label}; ${
    required ? "required" : "optional"
  }${constraints.length > 0 ? `; ${constraints.join("; ")}` : ""}`;
}

function nestedSchemaLines(schema, path, indent = "    ") {
  const valueSchema = schema.type === "array" ? schema.items : schema;
  const valuePath = schema.type === "array" ? `${path}[]` : path;
  if (!valueSchema?.properties) return [];

  const lines = valueSchema.markdownType ? [`${indent}${valuePath} in a .pm.json document:`] : [];
  for (const property of valueSchema.properties) {
    const propertyPath = `${valuePath}.${property.name}`;
    lines.push(formatSchemaLine(propertyPath, property.schema, property.required, indent));
    lines.push(...nestedSchemaLines(property.schema, propertyPath, `${indent}  `));
  }
  return lines;
}

function formatSurfaceChoice(component) {
  return component.surfaceStyle ? "\n\n" + component.surfaceStyle : "";
}

function formatComponentProperty(property) {
  const firstLine = `${formatSchemaLine(property.name, property.schema, property.required, "  ")}; ${
    formatOmission(property)
  }`;
  return [firstLine, ...nestedSchemaLines(property.schema, property.name)].join("\n");
}

function formatOmission(property) {
  const initial = property.editorInitial.kind === "value"
    ? `editor initial ${JSON.stringify(property.editorInitial.value)}`
    : "editor initial omitted";
  const omitted = property.whenOmitted.kind === "value"
    ? `when omitted ${JSON.stringify(property.whenOmitted.value)}`
    : property.whenOmitted.kind === "invalid"
    ? "when omitted invalid"
    : property.whenOmitted.kind === "conditional"
    ? `when omitted ${property.whenOmitted.then} if ${property.whenOmitted.condition}, otherwise ${property.whenOmitted.otherwise}`
    : "when omitted unspecified";
  return `${initial}; ${omitted}`;
}

function formatMetadata(field) {
  const defaultForNew = field.defaultForNew === undefined
    ? "omitted for a new page"
    : `default for a new page ${JSON.stringify(field.defaultForNew)}`;
  const requirement = field.requiredForNew
    ? "required for a new page; inherited for a tracked page"
    : `optional; ${defaultForNew}; inherited for a tracked page`;
  return `  ${field.name.padEnd(20)} ${field.type}; ${requirement}${field.description ? `; ${field.description}` : ""}`;
}

function formatSectionAttr(attr) {
  const type = attr.values ? attr.values.map((value) => JSON.stringify(value)).join(" | ") : attr.type;
  return `  ${attr.name.padEnd(20)} ${type}; default ${JSON.stringify(attr.default)}; ${attr.help}`;
}

function formatRegistryField(field, indent = "  ") {
  if (field.type === "processed-image") {
    return `${indent}${field.name.padEnd(Math.max(1, 20 - indent.length))} media path${
      field.nullable ? " | null" : ""
    } in Markdown; processed-image${
      field.nullable ? " | null" : ""
    } in .pm.json; ${field.required ? "required" : `default ${JSON.stringify(field.default)}`}; .pm.json required keys ${
      field.requiredKeys.join(", ")
    }; optional keys ${
      field.optionalKeys.join(", ")
    }; responsive candidates ${field.responsiveUrls.minItems} through ${field.responsiveUrls.maxItems}; minWidth positive integer; optional type ${
      field.responsiveUrls.fields.find((item) => item.name === "type").values.map((value) => JSON.stringify(value))
        .join(" | ")
    }; src must match one candidate; unlisted keys rejected`;
  }
  const type = field.values ? field.values.map((value) => JSON.stringify(value)).join(" | ") : field.type;
  const bounds = field.minimum === undefined ? "" : `; bounds ${field.minimum} through ${field.maximum}`;
  const itemBounds = field.minItems === undefined ? "" : `; items ${field.minItems} through ${field.maxItems}`;
  const scalarBounds = field.maxScalars === undefined
    ? ""
    : `; ${field.minScalars} through ${field.maxScalars} Unicode scalar values${
      field.nonWhitespace ? "; non-whitespace" : ""
    }`;
  // TR01329: a field with no default key is absent until an author sets it.
  const requirement = field.required
    ? "required"
    : Object.hasOwn(field, "default")
    ? `default ${JSON.stringify(field.default)}`
    : "optional; no default";
  const line = `${indent}${field.name.padEnd(Math.max(1, 20 - indent.length))} ${type}${
    field.nullable ? " | null" : ""
  }; ${requirement}${bounds}${itemBounds}${scalarBounds}`;
  return [line, ...(field.fields ?? []).map((child) => formatRegistryField(child, `${indent}  `))].join("\n");
}

function formatPlacement(row) {
  const name = `${row.kind}:${row.type}`;
  return `  ${name.padEnd(29)} ${row.rootPlacement.padEnd(13)} full bleed ${
    row.fullBleed ? "yes" : "no"
  }; ${row.contentPadding}; ${row.well}; measure ${row.measure}`;
}

function formatDesignRecipe(recipe) {
  return `  ${recipe.name}: ${recipe.purpose}\n    section entrance ${recipe.section.entrance}; stagger ${recipe.section.entranceStagger}\n${
    recipe.components.map((component) =>
      `    ${component.type}: ${Object.entries(component.properties).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join(", ")}`
    ).join("\n")
  }`;
}

function formatSectionsReference(sections) {
  return `Top-level section container:\n${sections.example}\n\nSection attributes:\n${
        sections.node.attrs.map(formatSectionAttr).join("\n")
      }\n\nDirect ProseMirror section:\n${JSON.stringify(sections.pmJsonExample, null, 2)}\n\nSection photo background (closed object):\n${
        sections.background.fields.map((field) => formatRegistryField(field)).join("\n")
      }\n  delivery URLs         ${sections.background.deliveryUrlPolicy}\n  compact behavior      ${sections.background.compactBehavior}\n\nScrim opacity mapping:\n${
        Object.entries(sections.background.scrimOpacityByValue).map(([name, opacity]) =>
          `  ${name.padEnd(20)} ${opacity}`
        ).join("\n")
      }\n\nResponsive background example:\n${sections.background.markdownExample}\n\nSection decoration (closed object):\n${
        sections.decoration.fields.map((field) => formatRegistryField(field)).join("\n")
      }\n  delivery URLs         ${sections.decoration.deliveryUrlPolicy}\n\nTint mapping:\n${
        Object.entries(sections.decoration.tintTokens).map(([name, token]) => `  ${name.padEnd(20)} ${token}`)
          .join("\n")
      }\n\nTransparent-mask example:\n${sections.decoration.markdownExample}\n\nMask guidance: ${sections.decoration.maskGuidance}\nSize guidance: ${sections.decoration.sizeGuidance}\nWarning: ${sections.decoration.opaqueWarning}\n\nRoot defaults and placement:\n${
        sections.placementMatrix.map(formatPlacement).join("\n")
      }\n`;
}

export function formatReferenceResult(result) {
  switch (result.topic) {
    case "fonts":
      return formatFontCatalog(result.fonts);
    case "tokens":
      return formatTokenReference(result);
    case "sections":
      return formatSectionsReference(result.sections);
    case "topics":
      return `Usage: ${CLI_BINARY_NAME} help <topic> [name] [--json]\n\nReference topics:\n${
        result.topics.map((topic) => `  ${topic.usage.padEnd(48)} ${topic.summary}`).join("\n")
      }\n\nAdd --json for stable machine-readable output.\n`;
    case "page-types":
      return `Page types:\n${
        result.pageTypes.map((page) =>
          `  ${page.type.padEnd(16)} ${page.summary}\n${" ".repeat(19)}Help: ${page.helpCommand}`
        ).join("\n")
      }\n\n${result.sourceRule}\n\n${result.changeSequence}\n\nPage blocks: ${result.pageBlockCatalog.command}\n${result.pageBlockCatalog.description}\n`;
    case "component-types":
      return `Free-form components:\n${
        result.components.map((component) =>
          `  ${component.type.padEnd(16)} ${component.summary}\n${" ".repeat(19)}Help: ${component.helpCommand}`
        ).join("\n")
      }\n`;
    case "design-types":
      return `Composable design blueprints:\nThese are starting points, not templates or instructions to copy protected assets or trade dress. Site purpose, visual language, and interaction intensity are intentionally orthogonal decisions.\n\n${
        result.designs.map((design) =>
          `  ${design.type.padEnd(24)} ${design.summary}\n${" ".repeat(27)}Purpose: ${design.sitePurpose}\n${" ".repeat(27)}Visual language: ${design.visualLanguage}\n${" ".repeat(27)}Interaction intensity: ${design.interactionIntensity}\n${" ".repeat(27)}Help: ${design.helpCommand}`
        ).join("\n")
      }\n`;
    case "design": {
      const design = result.design;
      return `${design.displayName} (${design.type})\n${design.summary}\n\nThese are composable starting points, not templates or instructions to copy protected assets or trade dress.\n\nSite purpose: ${design.sitePurpose}\nVisual language: ${design.visualLanguage}\nInteraction intensity: ${design.interactionIntensity}\n\nContent model:\n  Primary: ${design.contentModel.primary.join("; ")}\n  Supporting: ${design.contentModel.supporting.join("; ")}\n\nRepresentative pages:\n${
        design.representativePages.map((page) => `  ${page.title}: ${page.purpose}`).join("\n")
      }\n\nNavigation shape: ${design.navigationShape}\nTheme direction: ${design.themeDirection}\n\nComponent and section recipes:\n${
        design.recipes.map(formatDesignRecipe).join("\n")
      }\n\nMotion ceiling: ${design.motionCeiling}\nMedia brief: ${design.mediaBrief}\nIntegration boundaries: ${design.integrationBoundaries}\n\nAccessibility cautions:\n${
        design.accessibilityCautions.map((caution) => `  - ${caution}`).join("\n")
      }\n\nUse --json for the stable structured recipes.\n`;
    }
    case "page": {
      const page = result.page;
      const inset = page.contentInset;
      const styling = `\n\nContent inset uses ${inset.path} in ${inset.file}. See ${inset.helpCommand}.\n`
        + formatFixedValues(page.fixedValues) + formatPageTokenReach(page.tokenReach);
      if (page.type !== "free-form") {
        const badges = page.tagBadges;
        const badgeText = badges
          ? "\n\nTag badges (" + badges.setting + ", default " + badges.default + ")\n  "
            + [badges.renders, badges.visibility, badges.preview, badges.destinations, badges.recipeMetadata, badges.focusRing].filter(Boolean).join(" ")
            + "\n  Theme properties: " + badges.componentProperties.join(", ")
          : "";
        const reusable = page.reusableBlocks === undefined ? "" : `\n\nReusable CTA and Form blocks:\nRun '${REUSABLE_BLOCK_CATALOG_COMMAND}' to read the site's draft keys. Use reusableKey for the reference. A Form can also override width.\n${REUSABLE_BLOCK_RELEASE_GUIDANCE}\n\n${page.reusableBlocks.map(({ markdown }) => markdown).join("\n\n")}`;
        return `${formatTypedPageReference(page).trimEnd()}${badgeText}${reusable}${styling}`;
      }
      const markdownFormat = page.workspace.formats.find((format) => format.extension === ".md");
      const sourceRule = page.workspace.sourceRule;
      return `${page.displayName} (${page.type})\n${page.summary}\n\nWorkspace:\n${
        page.workspace.formats.map((format) => `  ${format.extension.padEnd(9)} ${format.purpose}`).join("\n")
      }\n${formatNewPageManifest(page.workspace.newPageManifest)}\nOne source per page:\n  rule                  ${sourceRule.rule}\n  manifest fields       ${
        sourceRule.manifestFields.join(", ")
      }\n  pull                  ${sourceRule.pull}\n  internal state        ${sourceRule.internalState}\n  format change         ${sourceRule.formatChange} (${sourceRule.formatChangeError})\n  renamed source        ${sourceRule.renamedSource} (${sourceRule.renamedSourceError})\n  conflicts             ${sourceRule.conflict} (${sourceRule.conflictError})\n  conflict detail       ${sourceRule.conflictDetail}\n  push conflicts        ${sourceRule.pushConflict} (${sourceRule.pushConflictError})\n  revision              ${sourceRule.revisionSource}\n  recovery              ${sourceRule.conflictRecovery}\n  push selection        ${sourceRule.pushSelection}\n  authors               ${sourceRule.authorship} (${sourceRule.authorshipErrors.join(", ")})\n\nSystem pages: ${page.workspace.systemPages}\n\nMarkdown front matter:\n${
        markdownFormat.metadata.map(formatMetadata).join("\n")
      }\n\nDocument root: { "type": "doc", "content": [...] }\nSupported nodes: ${
        page.document.nodes.join(", ")
      }\nSupported marks: ${
        page.document.marks.join(", ")
      }\nHard break: ${page.document.hardBreak}\n\nLinks:\n  markdown              ${page.document.links.markdown}\n  rel                   ${
        page.document.links.rel.join(", ")
      }\n  default               ${page.document.links.default}\n  in Markdown           ${page.document.links.markdownRule}\n  in .pm.json           ${page.document.links.pmJson}\n  refusals              ${page.document.links.refusals}\n\nBlockquotes:\n  appearance            ${page.document.blockquotes.appearance}\n  attribution           ${page.document.blockquotes.attribution}\n  example\n${page.document.blockquotes.example.split("\n").map(line => `    ${line}`).join("\n")}\n  optional caption      ${page.document.blockquotes.metadata}\n  values                ${page.document.blockquotes.valuePolicy}\n  source URL            ${page.document.blockquotes.urlPolicy}\n  placement             ${page.document.blockquotes.placement}\n  round trip            ${page.document.blockquotes.roundTrip}\n\nBlockquote attributes (closed object):\n${page.document.blockquotes.attrs.map(attr => `  ${attr.name}: ${attr.type} | null; optional; maximum ${attr.maxScalars} Unicode characters. ${attr.help}`).join("\n")}\n\nAttributed Markdown quote:\n${page.document.blockquotes.metadataExample}\n\nDirect ProseMirror blockquote:\n${JSON.stringify(page.document.blockquotes.pmJsonExample, null, 2)}\n\nHeadings and the h1:\n  rule                  ${page.document.headings.rule}\n  banner and hero       ${page.document.headings.claimedFirst}\n  later headings        ${page.document.headings.laterHeadings}\n  depth                 ${page.document.headings.depth}\n  example\n${
        page.document.headings.example.split("\n").map((line) => `    ${line}`).join("\n")
      }\n\nLegal and privacy pages:\n  linking Taproot       ${page.document.legalAndPrivacyPages.rule}\n  example               ${page.document.legalAndPrivacyPages.example}\n  versioned policies    ${page.document.legalAndPrivacyPages.choosing}\n\n${page.sectionsPointer}\n\nColumns inside sections:\n${page.columns.markdownSyntax}\n  placement             ${page.columns.placement}\n  defaults              ${page.columns.defaults}\n  responsive            ${page.columns.responsive}\n  markers               ${page.columns.markers}\n  limits                ${page.columns.node.limits.rowsPerSection} rows per section; ${page.columns.node.limits.blocksPerRegion} blocks per region; ${page.columns.node.limits.nodesPerDocument} nodes and depth ${page.columns.node.limits.nodeDepth}\n  transport             ${page.columns.transport}\n\nSemantic tables:\n  placement             document root or directly inside a top-level section; wide/full-well measure\n  rows                  exactly ${page.tables.structure.headerRows} header row, then ${page.tables.limits.dataRows.min} through ${page.tables.limits.dataRows.max} data rows\n  columns               ${page.tables.limits.columns.min} through ${page.tables.limits.columns.max}; delimiter and every row must match the header width\n  caption               optional non-empty plain text; maximum ${page.tables.limits.captionScalars.max} Unicode scalar values; syntax ${page.tables.markdown.captionSyntax}\n  caption guidance      ${page.tables.captionGuidance}\n  cells                 exactly ${page.tables.structure.paragraphChildrenPerCell} paragraph; headers need non-whitespace text; data cells may be empty; maximum ${page.tables.limits.cellTextScalars.max} text scalars\n  inline                ${
        page.tables.structure.inlineNodes.join(", ")
      }; marks ${
        page.tables.structure.marks.join(", ")
      }\n  pipes                 outer pipes ${page.tables.markdown.outerPipes}; write a literal pipe as ${page.tables.markdown.literalPipeEscape}\n  spans                 unsupported: ${
        page.tables.structure.unsupportedSpanAttrs.join(", ")
      }\n  alignment             ${page.tables.markdown.alignment}; delimiter cells contain hyphens only\n  termination           a blank line ends the table before another block\n\nRate table example:\n${page.tables.examples.rateTable}\n\nComparison table example:\n${page.tables.examples.comparisonTable}\n\nRejected alignment example (${CONTENT_ERROR_CODES.markdownTableAlignment}):\n${page.tables.examples.rejectedAlignment}\nRemove the ':' characters from the delimiter row.\n\nDirect ProseMirror table example:\n${
        JSON.stringify(page.tables.examples.proseMirror, null, 2)
      }\n\nTable error corrections:\n${
        page.tables.corrections.map((entry) => `  ${entry.code.padEnd(34)} ${entry.correction}`).join("\n")
      }\n\nInline facts:\n  placement             document root or directly inside a top-level section; ${page.inlineFacts.placement.measure} measure\n  items                 ${page.inlineFacts.attrs.items.minItems} through ${page.inlineFacts.attrs.items.maxItems}; closed objects in ${
        page.inlineFacts.attrs.items.itemFieldOrder.join(", ")
      } order\n  value                 ${page.inlineFacts.valuePolicy}\n  label                 ${page.inlineFacts.labelPolicy}\n  url                   ${page.inlineFacts.urlPolicy}\n  Markdown              fenced ${page.inlineFacts.markdown.fence} block whose body is a JSON array\n\nInline-facts Markdown example:\n${page.inlineFacts.markdown.example}\n\nDirect ProseMirror inlineFacts example:\n${
        JSON.stringify(page.inlineFacts.examples.proseMirror, null, 2)
      }\n\n${page.document.integrationFragmentNode.type}: ${page.document.integrationFragmentNode.note}\n\nComponents:\n${
        page.components.map((component) => `  ${component.type.padEnd(16)} ${component.summary}`).join("\n")
      }\n\nWorkflow:\n${
        page.workflow.map((step) => `  ${step.command}: ${step.result}`).join("\n")
      }${styling}\nUse --json for exact metadata and component-node shapes.\n`;
    }
    case "component": {
      const component = result.component;
      const reusable = component.reusablePlacement === undefined ? "" : `\n\nReusable placement:\nRun '${component.reusablePlacement.catalog}' for the site's draft keys. ${component.reusablePlacement.fields}\n${component.reusablePlacement.release}\n\n${component.reusablePlacement.markdown}`;
      return `${component.displayName} (${component.type})\n${component.summary}\n\nProperties:\n${
        component.properties.map(formatComponentProperty).join("\n")
      }\n\nUnlisted properties are rejected at every object level.\ncomponentData maximum: ${component.componentDataMaxUtf8Bytes} UTF-8 bytes.\n\nAccessibility:\n${
        component.accessibility.map((note) => `  - ${note}`).join("\n")
      }\n\nValid componentData object:\n${
        JSON.stringify(component.example, null, 2)
      }\n\nMarkdown component fence:\n${component.markdownExample}${
        component.authoringNotes === undefined
          ? ""
          : `\n\nAuthoring by link:\n${component.authoringNotes.map((note) => `  - ${note}`).join("\n")}\n${component.authoringMarkdownExample}`
      }${reusable}${formatSurfaceChoice(component)}\n\nRemember: componentData stores the JSON string. Use --json for the exact nested schema and a complete componentBlock example.\n`;
    }
    case "workflow": {
      const reference = result.reference;
      // Only the fixture reference carries a shipped directory; every other
      // workflow topic renders exactly as it did.
      const shipped = reference.fixtureDirectory === undefined
        ? ""
        : `\nShipped example: ${reference.fixtureDirectory}\nValidate it: ${CLI_BINARY_NAME} validate "${reference.fixtureDirectory}"\n`;
      // A pruned install may omit the shipped fixture and its example (TR00647).
      const example = reference.example === undefined
        ? ""
        : `\n\nExample:\n${JSON.stringify(reference.example, null, 2)}`;
      return `${reference.title}\n${reference.summary}\n\nUsage: ${reference.usage}\n${shipped}\n${
        reference.details.map((detail) => `  - ${detail}`).join("\n")
      }${example}\n`;
    }
    case "presentation":
      return formatPresentationReference(result.reference);
    default:
      throw new TypeError(`Unknown reference topic '${result.topic}'.`);
  }
}
