import { CLI_BINARY_NAME } from "../../constants.js";
import {
  formatDefaultRendering,
  formatReferenceDefault,
  formatSettingSizes,
  formatSettingsReference,
} from "../../setting-reference.js";
import { formatFixedValues } from "../../styling-fixed-values.js";
import { withSharedValues } from "./appearance.js";

const FIELD_COUNT_BOUNDS = [
  ["warningMaximum", "warning above", ""],
  ["maximumItems", "maximum", " items"],
  ["maximumEntries", "maximum", " entries"],
  ["maximumLength", "maximum", " characters"],
  ["maximumCharacters", "maximum", " characters total"],
  ["maximumParagraphs", "maximum", " paragraphs"],
  ["maximumNameScalars", "maximum", " name characters"],
];

function appendFieldBounds(details, field) {
  if (field.minimum !== undefined) details.push(`minimum ${field.minimum}`);
  if (field.exclusiveMinimum !== undefined) details.push(`greater than ${field.exclusiveMinimum}`);
  if (field.maximum !== undefined) details.push(`maximum ${field.maximum}`);
  if (field.targetMaximums !== undefined) {
    details.push(`maximum Lc per token ${Object.entries(field.targetMaximums).map(([token, lc]) => `${token} ${lc}`).join(", ")}`);
  }
  for (const [name, label, unit] of FIELD_COUNT_BOUNDS) {
    if (field[name] !== undefined) details.push(`${label} ${field[name]}${unit}`);
  }
}

function fieldConstraint(field) {
  const details = [];
  if (field.readOnly) details.push("read-only");
  if (field.required) details.push("required");
  if (field.requiredWhen) details.push(`required when ${field.requiredWhen}`);
  if (field.requiredWith) details.push(`required with ${field.requiredWith}`);
  if (field.exclusiveWith) details.push(`exclusive with ${field.exclusiveWith}`);
  const defaultDetail = formatReferenceDefault(field);
  if (defaultDetail) details.push(defaultDetail);
  if (field.inheritedWhenOmitted) details.push("inherits when omitted");
  if (field.additionalProperties === true) details.push("open named map");
  if (field.additionalProperties === false) details.push("unlisted keys rejected");
  if (field.values) details.push(`values ${field.values.join(", ")}`);
  if (field.allowedTokens) details.push(`tokens ${field.allowedTokens.join(", ")}`);
  if (field.customForms) {
    details.push(
      "custom colors " + field.customForms.map((form) =>
        form.lightness
          ? `${form.syntax} with lightness ${form.lightness.minimum}..${form.lightness.maximum}, `
            + `chroma ${form.chroma.minimum}..${form.chroma.maximum}, hue ${form.hue.minimum}..${form.hue.maximum}`
          : form.syntax
      ).join(" or "),
    );
  }
  if (field.keys) details.push(`keys ${field.keys.join(", ")}`);
  appendFieldBounds(details, field);
  if (field.namePattern) details.push(`names are ${field.namePattern}`);
  if (field.sourceValues) details.push(`sources ${field.sourceValues.join(", ")}`);
  if (field.lightnessValues) details.push(`lightness ${field.lightnessValues.join(", ")}`);
  if (field.step !== undefined) details.push(`step ${field.step}`);
  if (field.stepMinimum !== undefined) {
    details.push(`steps ${field.stepMinimum}..${field.stepMaximum}; default ${field.stepDefault}`);
  }
  if (field.exact !== undefined) details.push(`exactly ${JSON.stringify(field.exact)}`);
  return (field.type ?? "object") + (details.length > 0 ? `; ${details.join("; ")}` : "");
}

function formatComponentProperties(entries, { tables = false } = {}) {
  const guidance = [
    "Set componentProperties at a scheme root or within one of its contexts. Context values override root values for that context.",
    'For colors, use a semantic token name such as "--esp-color-border" or a mapping such as {"source":"analogous-left","lightness":"border"}.',
    // TR01464: a brand hex is the natural first try, and the theme refuses it.
    'A color takes no hex literal. Declare the brand color under anchors and a lightness under tones, then map it with {"source":"anchor:<name>","lightness":"tone:<name>"}.',
    'For lengths, use the listed unit and inclusive range, or the string "0". Set the same lengths and keywords in both schemes to keep layout and decoration consistent.',
    "Theme push compares each context value with the other scheme. An omitted value uses the scheme root and then the listed default. Some footer link roles have their own native CSS fallback.",
    "CSS defaults describe what Espalier renders when a property is omitted. Use the listed authored forms when setting it.",
    ...(tables
      ? ["Taproot paints the --esp-table-* properties and supplies their fallbacks, which reproduce the default table look."]
      : []),
  ];
  const rows = entries.map((entry) => {
    const constraints = [`Authored syntax ${entry.syntax}.`];
    if (entry.unit !== undefined) constraints.push(`Range ${entry.min}${entry.unit} to ${entry.max}${entry.unit}.`);
    if (entry.allowedValues !== undefined) constraints.push(`Allowed values ${entry.allowedValues.join(", ")}.`);
    if (entry.pairsWith !== undefined) constraints.push(`Pairs with ${entry.pairsWith} at APCA Lc ${entry.targetLc}.`);
    const cssDefault = entry.default === undefined ? [] : [`CSS default ${entry.default}.`];
    // A search row names its group as `help theme <group>` accepts it, so a shared hook reads `shared-hooks`.
    return `  ${entry.name} (${entry.group ?? entry.component ?? "shared hook"})\n    ${entry.description}\n`
      + `    ${[...cssDefault, ...constraints].join(" ")}`;
  });
  return ["Component properties", ...guidance, "", ...rows].join("\n");
}

export function formatPresentationReference(reference) {
  if (reference.referenceKind === "theme-search") {
    const lines = [
      reference.title,
      `Usage: ${reference.usage}`,
      `Searched ${reference.searched}; ${reference.matchCount} ${reference.matchCount === 1 ? "property matches" : "properties match"}.`,
      `Each property's group is in parentheses. Run '${CLI_BINARY_NAME} help theme <group>' for the whole group: ${reference.groups.join(", ")}.`,
      ...(reference.truncated ? [reference.narrowWith] : []),
    ];
    return lines.join("\n") + "\n\n" + formatComponentProperties(reference.componentProperties, {
      tables: reference.componentProperties.some(({ name }) => name.startsWith("--esp-table-")),
    }) + "\n";
  }
  if (reference.referenceKind === "theme-component") {
    return reference.title + "\nUsage: " + reference.usage + "\n\n" + formatComponentProperties(reference.componentProperties, {
      tables: reference.componentProperties.some(({ name }) => name.startsWith("--esp-table-")),
    }) + "\n";
  }
  if (reference.referenceKind === "theme") {
    const groups = reference.groups.map((group) =>
      "\n" + group.name + ": " + group.summary + "\n"
      + group.fields.map((field) => "  " + field.name.padEnd(30) + field.description + " " + fieldConstraint(field))
        .join("\n")
    ).join("\n");
    return reference.title + "\nWorkspace: " + reference.workspaceFile + " ("
      + reference.themePaths.join(", ") + ")\nComplete pulled baseline required: yes\nNested merge groups: "
      + reference.nestedMergeGroups.join(", ") + "\n\nDesign workflow:\n"
      + reference.workflow.map((step, index) => "  " + (index + 1) + ". " + step).join("\n")
      + "\n\nRole slots:\n"
      + Object.entries(reference.roleResolution.slots).map(([role, slots]) =>
        "  " + role.padEnd(10) + (slots.length === 0 ? "color only" : "color, " + slots.join(", "))
      ).join("\n")
      + "\n\nHow a binding resolves:\n"
      + reference.roleResolution.bindingForms.map((line) => "  - " + line).join("\n")
      + "\n\nPrecedence:\n"
      + reference.roleResolution.precedence.map((line, index) => "  " + (index + 1) + ". " + line).join("\n")
      + "\n\nTheme groups:\n" + groups + "\n\n" + formatComponentProperties(reference.componentProperties, { tables: true })
      + "\n\nElevation\n" + reference.elevationRule.map((line) => "  " + line).join("\n")
      + "\n\nHeading and quote colors\n" + reference.headingAndQuoteColors.map((line) => "  " + line).join("\n")
      + "\n\nContext chroma and contrast targets\n" + reference.contextChromaAndContrast.map((line) => "  " + line).join("\n")
      + "\n\nNewer settable properties\n" + reference.newerProperties.map((line) => "  " + line).join("\n")
      + "\n\nValid complete pair (both schemes resolved and contrast-checked):\n"
      + JSON.stringify(reference.example, null, 2) + "\n";
  }
  if (reference.referenceKind === "appearance") {
    return reference.title + "\nUsage: " + reference.usage + "\n\nWritable fields:\n"
      + reference.fields.map((field) => withSharedValues(reference, field)).map((field) =>
        "  " + field.file + " :: " + field.path + " — " + fieldConstraint(field)
        + "\n      app: " + field.appLabel + ". " + field.description
        + (field.renders === undefined ? "" : "\n      renders: " + field.renders)
        + (field.defaultRendering === undefined ? "" : "\n      " + formatDefaultRendering(field))
        + formatSettingSizes(field)
      ).join("\n")
      + "\n\nRead-only server projections:\n"
      + reference.readOnlyProjections.map((field) =>
        "  " + field.file + " :: " + field.path + " — " + formatReferenceDefault(field)
        + "\n      renders: " + field.renders
      ).join("\n")
      + "\n\nDesign loop: " + reference.designLoop
      + "\n\nPage background image versus canvas image:\n  - " + reference.pageBackgroundVersusCanvas.pageBackground
      + "\n  - " + reference.pageBackgroundVersusCanvas.canvas
      + "\n  - " + reference.pageBackgroundVersusCanvas.shared
      + "\n\nBuild a tag listing\n" + reference.tagListingWorkflow.map(step => "  - " + step).join("\n")
      + "\n\nField map: " + reference.fieldMap
      + "\n\nImages: " + reference.imageReferences + "\nLogos: " + reference.logoContract
      + "\nLogo contrast: " + reference.logoContrastContract
      + "\nHeader and footer contrast\n  " + reference.chromeContrastContract
      + "\nFavicon: " + reference.faviconContract
      + "\nHeader width: " + reference.headerWidthContract
      + "\nBlock spacing: " + reference.blockSpacingContract
      + "\nBreadcrumbs: " + reference.breadcrumbContract
      + "\nMobile menu and menu font: " + reference.menuContract
      + "\nSurface contexts: " + reference.surfaceContexts
      + "\nRetired footer colors: help footer gives the migration to a footer context (appearance.retired_footer_color)."
      + "\nFooter: " + reference.footerBoundary
      + "\nFooter content guard: " + reference.footerContentGuard + "\n\nAtomic change set (one transaction):\n"
      + reference.changeSet.map((step, index) => "  " + (index + 1) + ". " + step).join("\n")
      + "\nRevision: " + reference.revision
      + "\nDry run: " + reference.dryRun
      + "\nRetry: " + reference.retry
      + "\nRecovery: " + reference.recovery + formatFixedValues(reference.fixedValues);
  }
  if (reference.referenceKind === "settings") return formatSettingsReference(reference);
  if (reference.referenceKind === "footer") {
    const messages = reference.messages.map((message) =>
      message.name + " (unlisted fields rejected)\n"
      + message.fields.map((field) =>
        "  " + field.name.padEnd(30) + fieldConstraint(field)
        + (field.description ? "; " + field.description : "")
        + (field.renders ? "\n    renders: " + field.renders : "")
      ).join("\n")
    ).join("\n\n");
    return reference.title + "\nUsage: " + reference.usage + "\nWorkspace: "
      + reference.workspaceFile + " :: " + reference.workspacePath + "\n\nClosed schema:\n"
      + messages + "\n\nTargets: " + reference.targetRule + "\nSocial links: " + reference.socialLinkRule
      + "\nImages: " + reference.imageRule
      + "\nNavigation: " + reference.navigationRule + "\nGroup layout: " + reference.groupLayoutRule
      + "\nLayout: " + reference.layoutRule + "\nAlignment: " + reference.alignmentRule
      + "\nLogo space: " + reference.logoSpaceRule + "\nFit check: " + reference.fitCheck
      + "\n\nFooter styling: " + reference.footerStyleRule + "\nFooter border: " + reference.borderRule
      + "\nFooter artwork: " + reference.artworkRule + "\n"
      + formatComponentProperties(reference.componentProperties)
      + "\nDefault link appearance by role:\n"
      + Object.entries(reference.linkDefaults).map(([role, values]) => `  ${role}: ${JSON.stringify(values)}`).join("\n")
      + "\nConcurrency: " + reference.concurrency
      + "\nTheme interaction: " + reference.themeInteraction
      + "\nRetired footer color recipe: " + reference.colorMigration + "\nRead-only projections: "
      + reference.readOnlyProjections.join(", ") + "\n\nWorkflow:\n"
      + reference.workflow.map((step, index) => "  " + (index + 1) + ". " + step).join("\n")
      + "\n\nValid marketing-site example:\n"
      + JSON.stringify(reference.example, null, 2)
      + "\n\nFooter border and divider example (scheme or footer context):\n"
      + JSON.stringify(reference.borderExample, null, 2)
      + "\n\nFooter artwork example (" + reference.stylesExample.file + "; " + reference.stylesExample.note + "):\n"
      + JSON.stringify(reference.stylesExample.settings, null, 2) + formatFixedValues(reference.fixedValues);
  }
  throw new TypeError("Unknown presentation reference kind '" + reference.referenceKind + "'.");
}
