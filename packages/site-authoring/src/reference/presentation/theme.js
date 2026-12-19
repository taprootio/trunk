import { readFileSync } from "node:fs";

import { DATA_SERIES_KEYS } from "@taprootio/espalier/shared/data-colors";
import {
  COLOR_SOURCES,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  LIGHTNESS_KEYS,
  NESTED_THEME_KEYS,
  ROLE_NAMES,
  SEMANTIC_COLOR_NAMES,
  STATUS_COLOR_SOURCES,
} from "@taprootio/espalier/shared/theme";

import { CTA_ART_GUIDANCE } from "../../_shared/cta-decoration-paint.js";
import { SYNTAX_ROLES } from "../../_shared/syntax-roles.js";
import { APPEARANCE_FILES } from "../../appearance-contract.js";
import { CLI_BINARY_NAME, PREVIEW_DESIGN_LOOP_POINTER } from "../../constants.js";
import { getSettableComponentProperties } from "../../espalier-shared.js";
import { withinByteBudget } from "../../problems.js";
import { CODE_LANGUAGE_NAMES } from "../../setting-reference.js";
import { SETTINGS_TYPE_TAPROOT_STYLES } from "../../settings-catalog.js";
import { THEME_GROUPS } from "./theme-fields.js";

const SYNTAX_COLOR_PROPERTIES = SYNTAX_ROLES.map((role) => `--esp-syntax-${role}`).join(", ");

let espalierVersion;

function getEspalierVersion() {
  espalierVersion ??= JSON.parse(
    readFileSync(new URL("package.json", import.meta.resolve("@taprootio/espalier/espalier.token-manifest.json")), "utf8"),
  ).version;
  return espalierVersion;
}

export { OPTIONAL_THEME_FIELDS, THEME_FIELD_NAMES } from "../../theme-validation.js";
export { getContrastTargetMaximums } from "./theme-fields.js";

function exampleTheme(defaults, scheme) {
  return {
    ...structuredClone(defaults),
    seedColor: scheme === "light" ? "oklch(0.58 0.14 305)" : "oklch(0.72 0.11 305)",
    pageBackgroundImage: "",
    pageBackgroundImageOpacity: 0,
    // The shape pull writes for a theme authored through its roles: no cached
    // mappings and a marker that claims none. The defaults' complete
    // semanticMappings would hand every agent who copies this twenty entries
    // the resolver never applies, each one a warning.
    semanticMappings: {},
    explicitMappingTokens: [],
    anchors: {
      plum: { color: "#6f2a78", text: "#4b1553", hover: "#8a3d92" },
      paper: "#fffaf4",
      midnight: "#21172b",
    },
    // Contrasting on purpose: light headings sit in the dark anchor on the
    // light canvas, dark headings in the paper anchor on the dark canvas. The
    // pair is resolved and contrast-checked by assertPresentationExamples.
    roles: scheme === "light"
      ? {
        canvas: "primary",
        ink: { color: "primary", heading: "anchor:midnight" },
        accent: { color: "anchor:plum", text: "anchor:plum.text", hover: "anchor:plum.hover" },
        action: { color: "anchor:plum", ink: "anchor:paper" },
        structure: "primary",
      }
      : {
        canvas: "primary",
        ink: { color: "primary", heading: "anchor:paper" },
        accent: { color: "anchor:plum", text: "anchor:plum.hover", hover: "anchor:paper" },
        action: { color: "anchor:plum", ink: "anchor:paper" },
        structure: "primary",
      },
    contexts: {
      inverted: {
        canvas: "anchor:midnight",
        ink: { color: "anchor:paper", heading: "anchor:paper" },
        accent: { color: "anchor:plum", text: "anchor:paper", hover: "anchor:plum.hover" },
        action: { color: "anchor:paper", ink: "anchor:midnight" },
        structure: "anchor:paper",
        // Left to the engine, the paper action compiles to a grey button with
        // a pale label — the wrong way round for a swatch that wants dark ink.
        // A context declares its own action, so it needs its own pin; 0.88
        // carries the midnight label at Lc 83 without crowding the status
        // colours, which a paler stop does.
        tones: { "paper-band": 0.88 },
        // The band runs quieter than the root and relaxes its links to Lc 60.
        chroma: { background: { min: 0.01, max: 0.04 } },
        contrastTargets: { link: 60 },
        semanticMappings: { actionBackground: { source: "anchor:paper", lightness: "tone:paper-band" } },
        lightness: scheme === "light"
          ? { surface: 0.16, raised1: 0.2, raised2: 0.25, raised3: 0.3, raised4: 0.36, text: 0.96, ink: 0.99 }
          : { surface: 0.12, raised1: 0.16, raised2: 0.21, raised3: 0.27, raised4: 0.34, text: 0.96, ink: 0.99 },
      },
    },
    intents: { info: "#1467a8", danger: "#9c2433" },
    // Captions sit below body contrast on purpose: a deliberate theme choice, never below WCAG AA.
    contrastTargets: { typeCaption: 75 },
  };
}

export const THEME_EXAMPLE = Object.freeze({
  lightTheme: Object.freeze(exampleTheme(DEFAULT_LIGHT_THEME, "light")),
  darkTheme: Object.freeze(exampleTheme(DEFAULT_DARK_THEME, "dark")),
});

/**
 * How a role binding becomes a rendered token, in the order the resolver
 * applies it. Stated once here so help theme, the walkthrough and the
 * validation warnings describe the same model (TR00801, TR00806).
 */
export const ROLE_RESOLUTION = Object.freeze({
  slots: Object.freeze({
    canvas: Object.freeze([]),
    ink: Object.freeze(["heading"]),
    accent: Object.freeze(["text", "hover"]),
    action: Object.freeze(["ink"]),
    structure: Object.freeze([]),
  }),
  bindingForms: Object.freeze([
    "A role takes one mapping source, or { color, ...slots } to bind its slots separately.",
    "A geometric source (" + COLOR_SOURCES.filter((source) => !STATUS_COLOR_SOURCES.includes(source)).join(", ")
    + ") is relative: it takes the seed hue through that family's angle and the token's lightness stop, so it moves "
    + "with seedColor and the lightness ramp. A status family (" + STATUS_COLOR_SOURCES.join(", ")
    + ") keeps its fixed hue from semanticHues (or its intents override) and does not move with seedColor.",
    "anchor:<name> is absolute in hue and chroma: the anchor's declared colour supplies both, and the token's own "
    + "lightness stop (with APCA enforcement) still sets its lightness. anchor:<name>.<slot> selects one of the "
    + "anchor's declared slots (text, hover, ...) as that hue-and-chroma source and resolves the same way; neither "
    + "form renders the declared colour verbatim.",
    "Because an anchor supplies the chroma, a near-white anchor makes a near-grey ramp. A canvas anchor around "
    + "#FFFDF4 carries about 1% chroma, so background, every layer, and every border resolve at that 1% however "
    + "vivid the rest of the palette is: the page reads grey and no role, lightness stop or seedColor can add the "
    + "colour back. Give the canvas anchor the brand's own colour at full strength and let the lightness stops do "
    + "the lightening — a violet #6136C9 canvas resolves to a pale violet background and carries about 11% chroma "
    + "by the third layer, where a pale lavender picked to 'look like a light background' caps the whole ramp at "
    + "its own 6%. Choose the hue before the chroma: saturating toward whichever hue holds the most chroma near "
    + "white gives a tan page whatever the brand is, because pale yellows survive there and pale violets and blues "
    + "do not.",
    "A canvas anchor needs to be its own anchor. The light ink on a dark band is usually the same near-white the "
    + "light scheme wanted for its page, so one anchor ends up serving both, and then it cannot be saturated "
    + "without putting brand-coloured text on a brand-coloured band. Declare a second anchor for the canvas and "
    + "leave the pale one to its ink duty.",
    "Anchors resolve per scheme: the same anchor:<name> in lightTheme and darkTheme reads each scheme's own anchors "
    + "table, so a dark scheme usually declares darker or lighter anchors under the same names.",
  ]),
  precedence: Object.freeze([
    "A mapping in semanticMappings wins for its token only when explicitMappingTokens names it. The marker is what "
    + "makes a mapping a pin: the resolver recompiles every token the marker leaves out, so a mapping it does not "
    + "name is a cached value that is never applied. To pin a token, set the mapping and add the token to the "
    + "marker; to let a role reach it, drop the token from the marker or delete the mapping. A document that "
    + "carries no explicitMappingTokens at all predates the marker, and every mapping in it is still a pin. The "
    + "marker is the root's alone: a mapping in a context's semanticMappings is a pin by itself, needs no marker, "
    + "and a context cannot carry one.",
    "Otherwise the token is compiled from the roles, and an APCA contrast check may nudge an action or ink stop so "
    + "the pair stays readable.",
    "Otherwise the Espalier default mapping applies.",
    "A context rebinds roles, lightness, tones and pins for one zone with the same precedence inside that zone. A root "
    + "pin applies inside every context unless that context pins the token itself. theme resolve shows the inherited "
    + "pin as inherited_pin. A root layer pin therefore reaches the header and footer contexts and the header drawer "
    + "(the header bar and footer paint their context's layer2, the drawer and vertical rail paint layer1) unless that "
    + "context pins the layer itself.",
  ]),
});

const HEADING_AND_QUOTE_COLORS = Object.freeze([
  "Per-level colors apply to native h1–h4 under esp-root, including prose, folder, archive, not-found, and Docs headings. The published page title uses the h1 color and the recipe card title uses the h2 color. Ingredients and group headings use their own rendered levels.",
  "Component titles take their level from the page outline, not their color. A form block's heading uses the h3 color at every level, and product, card, feature and post titles use --esp-color-headings. A post title over an image takes the image's overlay ink, and a poster card title takes the card's body text color, or the fitted heading ink on a textured panel or in a named theme context. Component shadow headings and locally styled chrome headings keep the semantic headings color. This is guidance about the per-level heading tokens: --esp-footer-heading-color sets the footer heading ink.",
  "The editor and app draft preview color an authored h3 as h3. If publishing normalizes it to h2, the published page uses the h2 color.",
  "Set --esp-blockquote-bar-color for the quote bar and --esp-blockquote-glyph-color for the glyph. The glyph follows the bar when unset. --esp-blockquote-font-family sets the font of the quote's own paragraphs and lists. The quote fill defaults to layer 1, and --esp-blockquote-surface (layer1, layer2 or background) sets it.",
  "Espalier measures the native --esp-heading-N-color overrides against the scheme or context background at APCA Lc 60. The footer heading color is checked at WCAG 4.5:1 against the footer surface, or against the heading fill when one is set. The recipe card paints on layer1, where the same heading may have lower contrast.",
]);

/** TR01414: one elevation scale; components take a level, never their own geometry. */
const ELEVATION_RULE = Object.freeze([
  "Shadows have three levels, --esp-shadow-1 to --esp-shadow-3. A scheme root or a context sets each level's offsets and blur with --esp-shadow-N-geometry (an inline offset, a block offset and an optional blur), and every consumer of that level there follows. --esp-button-shadow-color recolors the theme elevation levels used for button rest and hover; other elevations and the focus glow keep the theme's shadow color, and a raw CSS shadow keeps its declared color. An outline button casts the theme shadow only when the theme sets --esp-button-outline-background in componentProperties.",
  "A component that takes a shadow takes a level (none, 1, 2 or 3), never its own geometry: --esp-box-shadow and --esp-button-shadow are examples. Raised and elevated sections, boxes and cards read the same levels.",
  "A card grid with interaction press rests on level 2, moves 0.125rem toward its shadow on hover and shows level 1, and moves 0.25rem with no shadow when pressed. It looks like a press when levels 1 and 2 are hard offsets, so set the geometry to match the steps.",
  'Example componentProperties for a hard-offset look: {"--esp-shadow-1-geometry": "2px 2px 0", "--esp-shadow-2-geometry": "4px 4px 0"}.',
]);

/** ESP0285: a zone's own chroma, and deliberately lowered contrast targets. */
const CONTEXT_CHROMA_AND_CONTRAST = Object.freeze([
  "A context may set chroma, a { min, max } range per semantic color. Its range replaces the root's for that color only, so one zone can run muted or saturated while the rest of the theme keeps its palette. Layered themes merge it per color.",
  "contrastTargets lowers a paired ink's APCA target from its default toward Lc 60, at the root or in a context: typeOverline and typeCaption (default Lc 90), and typeLabel, typeLead, text, link, linkHover and dangerText (default Lc 75). A theme only lowers a target, never raises it, and actionText cannot be set. A lowered ink still holds WCAG AA 4.5:1, so on a mid-tone ground it can land short of the declared Lc; theme resolve reports each pair against its full effective target and where it came from (theme or context). The apca-target-unmet lint judges against the lower of that target and Lc 75, so a caption lowered to Lc 85 that reaches Lc 80 is below target in resolve while the lint stays quiet. A context's map merges over the root's per token, so a context can set a token back to its default. Example: {\"typeCaption\": 75} at the root, and {\"link\": 60} in a chrome band's context.",
]);

/**
 * Example for the shared header control properties (ESP0291). The help text and the
 * tests share it, so the example cannot drift from what validate accepts.
 */
export const HEADER_CONTROLS_EXAMPLE = Object.freeze({
  "--esp-header-button-style": "plain",
  "--esp-header-plain-icon-color": "--esp-color-headings",
});

/** Where to find component properties frequently used to decorate a Standard site. */
const NEWER_PROPERTIES = Object.freeze([
  "These component properties are available in Espalier 8.0.0. help theme <component> lists each with its range and default, and help theme --find <text> finds a property by a word in its name or description.",
  "Breadcrumb pills (esp-breadcrumb): --esp-breadcrumb-background, --esp-breadcrumb-border-color, --esp-breadcrumb-border-width, --esp-breadcrumb-shape. The link and current-page inks are fitted to an authored fill.",
  "Header buttons (esp-header-button): --esp-header-button-background, --esp-header-button-color, --esp-header-button-border-color, --esp-header-button-border-width, --esp-header-button-shadow, --esp-header-button-shape. Use shadow elevation 1 or 2: a step-3 shadow can be clipped by a standard header.",
  "Button shape (esp-button): --esp-button-shape. Shapes take pill, theme or square.",
  "Image frame and banner overlay ink (esp-image): --esp-image-border-color, --esp-image-overlay-color.",
  "Info cards (esp-info): --esp-info-background, --esp-info-color, --esp-info-border-color, --esp-info-border-width, --esp-info-border-style, --esp-info-icon-color. The text color is fitted to an authored fill.",
  "Elevation opacity (esp-root): --esp-shadow-1-opacity, --esp-shadow-2-opacity, --esp-shadow-3-opacity.",
  "Heading glow (esp-root): --esp-heading-glow-color, --esp-heading-glow-blur, --esp-heading-glow-opacity. A context can turn it off or back on.",
  "Header controls (esp-header, 8.0.0). Set --esp-header-button-style to button (the default) or plain for the theme toggle, menu and search. Add it to componentProperties in each scheme or in the context used by your header. The compiler fits --esp-header-plain-icon-color against solid grounds and checks the glyph and its focus ring at 3:1. It measures layer 2 in the header bar and layer 1 for the full-screen drawer's close control. Check the rendered icons and keyboard focus in both schemes when the header is tinted, photographic or transparent, including before scroll. Example componentProperties: " + JSON.stringify(HEADER_CONTROLS_EXAMPLE) + ".",
  "The page sheet is not a theme property: its width, corners and canvas inset are Taproot page settings.",
  "The gutter beside a page sheet is the page canvas fill, --esp-page-canvas-background (esp-page), and it is a theme property: set it per scheme under componentProperties, to a semantic color token such as --esp-color-layer-3 or a { source, lightness } mapping, never a literal color. It is layer 1 until you set it. A named context changes the gutter only when it contains esp-page.",
]);

export function getThemeReference() {
  const version = getEspalierVersion();
  return {
    title: "Espalier " + version + " complete site-theme contract",
    referenceKind: "theme",
    espalierVersion: version,
    workspaceFile: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
    themePaths: ["settings.lightTheme", "settings.darkTheme"],
    completeBaselineRequired: true,
    nestedMergeGroups: NESTED_THEME_KEYS,
    groups: THEME_GROUPS,
    componentProperties: structuredClone(getSettableComponentProperties()),
    headingAndQuoteColors: HEADING_AND_QUOTE_COLORS,
    elevationRule: ELEVATION_RULE,
    contextChromaAndContrast: CONTEXT_CHROMA_AND_CONTRAST,
    newerProperties: NEWER_PROPERTIES,
    vocabulary: {
      roles: ROLE_NAMES,
      colorSources: COLOR_SOURCES,
      statusFamilies: STATUS_COLOR_SOURCES,
      lightnessStops: LIGHTNESS_KEYS,
      semanticColors: SEMANTIC_COLOR_NAMES,
      dataSeries: DATA_SERIES_KEYS,
    },
    roleResolution: ROLE_RESOLUTION,
    workflow: [
      "Run taproot-site pull and edit its complete light/dark pair. It resolves stored values over the same defaults used to render the site.",
      "Define brand anchors, then canvas, ink, accent, action and structure roles in both schemes. Canvas chroma applies to the background, layers and borders, so use the saturation you want on those surfaces.",
      "Check filled actions early. The engine picks a mid-band stop independently of ramp seating and the action role. Set semanticMappings.actionBackground to pin it. Around L 0.55–0.83 no ink reaches APCA Lc 75 for a button label. An L 0.81 gold may compile to a brown fill with a pale label. Pinning L 0.85 instead reached Lc 76 with a dark label.",
      "Name custom tones with lowercase slugs such as gold-band. theme push refuses a mapping to an undeclared tone.",
      "Run taproot-site theme resolve offline after editing. Use --scheme, --context, --json or --site for stored values. It reports oklch and hex, origin (compiled, pinned, inherited_pin), and WCAG AA ratios (4.5:1 text, 3:1 large text and UI) for semantic and site-chrome pairs. Paired component properties include APCA measurements and adjustment. theme.contrast_text_below_aa flags the field without failing the run. When the printed report lists omittedSurfaces, add --out <file.json> to also write the complete report to a new file: every scheme and context, every token paint, no omissions; stdout still prints the bounded result with outFile.",
      "theme push, its --dry-run, and offline validate report each Espalier fit lint <id> in both schemes. A component pair is linted where it is authored or where a context changes its ground. Read action-anchor-inversion (a flipped fill), apca-target-unmet (an unresolved pair), action-canvas-separation and link-hover-ordering. Where available, 'Nearest passing value: …' was checked against the theme for new warnings. validate and theme push refuse missing font faces with theme.font_weight_unavailable and name the nearest weight.",
      "Use contexts for whole zones. When brightness changes, rebind lightness. A context's own action needs its own actionBackground pin to avoid the compiled mid-band or inherited root pin.",
      "Style place reviews through three site-publishing-preferences contexts: placeCardContext for the address card (esp-info), placeVerdictContext for the verdict badge (esp-badge) and saveButtonContext for the Save button (esp-button). Set componentProperties inside each named context.",
      "Set a published comments band's surface or top divider with the properties in help theme esp-section. "
      + "Use the scheme's componentProperties, or add them to a context named comments declared in both schemes. "
      + "Use transparent to show the page's texture, and set --esp-section-band-border-width to 0rem or "
      + "--esp-section-band-border-style to none to hide the divider.",
      "In the context named by saveButtonContext, set --esp-button-font-family to body or heading and "
      + "--esp-button-font-size to a size from 0.75rem through 2rem. See help theme esp-button.",
      "Set purpose to artwork on a context reserved for artwork tint. The compiler still checks semantic colors and component paint you explicitly opt into.",
      "Tune type, space ratios, radii and viewport interpolation together. Each scheme can use different heading, body and brand faces.",
      "For published preformatted code, set --esp-pre-background and --esp-pre-color together. Espalier checks "
      + "the pair for contrast. --esp-pre-shadow chooses an elevation using the theme’s shadow geometry. Set these "
      + "properties per scheme or context. Long lines scroll inside the code block. Inline code keeps its existing styling. "
      + "On Standard sites, enable codeCopyEnabled in site publishing preferences to add a keyboard-accessible copy button.",
      "For syntax highlighting on a Standard site, enable codeHighlightingEnabled in site publishing preferences and name a language after each opening fence, "
      + `such as \`\`\`csharp. Languages: ${CODE_LANGUAGE_NAMES}. Any other block stays plain. The colors come from the site theme by default. To choose them, `
      + `set these componentProperties per scheme or context: ${SYNTAX_COLOR_PROPERTIES}. Each is fitted to --esp-pre-background at 4.5:1 or better, and validate warns `
      + "when an authored color had to change.",
      `For call-to-action panels, the artwork's mask uses the tint token from the panel context. ${CTA_ART_GUIDANCE} Run validate for possible low contrast in each scheme, and see help component cta for the Markdown fields.`,
      "Retune status intents at the root and data palettes separately. Statuses and action are re-rendered at the action color's lightness stop and chroma. Fills closer than 0.045 apart in OKLab raise an advisory warning. Intents are set per scheme at the root; a context cannot set its own. For a context warning involving action, adjust that context's action color. For a warning between two statuses, adjust the root intents. statusWarningPaints shows which components paint the color and statusWarningPaintsOmitted counts dropped warnings. A proposal stays within 16 degrees of its hue. When none passes, adjust the action stop, chroma or other hue family.",
      "theme resolve reports contextUsage for every named context. scope is workspace or site, status is complete, partial or unavailable, and contexts holds { context, usedBy } rows. usedBy gives header, footer, listingCards, placeCard, placeVerdict and saveButton booleans (null if unknown), plus folders (folder pages that name the context as their card colors), sections and ctas counts (null without page evidence, including --site and settings-only Docs workspaces). Partial counts cover valid readable sources. Inventory errors supply reason. omitted counts rows left out of JSON. Use narrowWith or --context to narrow. An omitted report sets contextUsageOmitted if it fits, or prints progress. The text view prints usage rows. "
      + "Context warnings retain usedBy (null when no uses were found). The first paint record for each warning can include usedIn: { items: [{ file, kind, position }], total, truncated }, at most 20 in document order. position is the one-based ordinal among all sections or CTAs of that kind. contextUsageSkipped has the same limit and { file, code } rows for sources that fail the offline content checks. Text shows 'Not counted' and explains an unreadable inventory. JSON may omit these bounded details. validate reports skipped sources in progress.",
      "Use semanticMappings only for meanings roles and contexts cannot express; scattered pins shadow the coherent model. pull keeps only authored pins there and lists them in explicitMappingTokens; a mapping the marker does not name is never applied, so a hand-added pin at the root needs its token added to the marker or theme push reports it as inert. A pin inside a context needs no marker.",
      "Run theme push --dry-run and clear its warnings, fit lints included (a status-color warning in a context that renders no status UI may stay); then run theme push and verify text, actions, focus states, and both schemes in authoring previews. " + PREVIEW_DESIGN_LOOP_POINTER,
    ],
    example: THEME_EXAMPLE,
  };
}

/** The group name of the manifest entries that belong to no component. */
export const SHARED_HOOKS_GROUP = "shared-hooks";

function withoutRepeatedFields(entries) {
  return entries.map(({ category: _category, settable: _settable, ...entry }) => entry);
}

function propertyGroups(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const name = entry.component ?? SHARED_HOOKS_GROUP;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(entry);
  }
  return groups;
}

/**
 * `help theme --json` must fit the GitHub output limit (TR01476), so its default response lists each
 * component with its property names and counts, and `help theme <component>` returns the full entries.
 * `getThemeReference()` and the text listing stay complete.
 */
export function getThemeIndexReference() {
  const { componentProperties, ...reference } = getThemeReference();
  return {
    ...reference,
    componentPropertyGroups: [...propertyGroups(componentProperties)].map(([group, entries]) => ({
      group,
      count: entries.length,
      properties: entries.map(({ name }) => name),
      helpCommand: `${CLI_BINARY_NAME} help theme ${group}`,
    })),
  };
}

/** One component's full settable entries, or undefined for a name with none. */
export function getThemeComponentReference(group) {
  const entries = propertyGroups(getThemeReference().componentProperties).get(group);
  if (entries === undefined) return undefined;
  return {
    title: `Espalier ${getEspalierVersion()} settable properties: ${group}`,
    referenceKind: "theme-component",
    espalierVersion: getEspalierVersion(),
    group,
    usage: `${CLI_BINARY_NAME} help theme ${group} [--json]`,
    componentProperties: withoutRepeatedFields(entries),
  };
}

export function listThemeComponentGroups() {
  return [...propertyGroups(getSettableComponentProperties()).keys()];
}

// A search answer keeps well inside the 64 KiB output bound beside its envelope.
const THEME_SEARCH_BYTES = 40 * 1024;

/**
 * The settable properties whose name contains `text`, or, with `inDescriptions`, whose name or description does,
 * across every group (TR01485 F9). A designer who knows a feature by its words (`esp-heading`, `glow`) finds the
 * property and its owning group without reading each group. Undefined when nothing matches.
 */
export function searchThemeProperties(text, { inDescriptions = false } = {}) {
  // The trimmed term is what matches and what every echo below shows, so padding cannot grow the answer.
  const term = text.trim();
  const needle = term.toLowerCase();
  if (needle === "") return undefined;
  const properties = getSettableComponentProperties();
  const searchable = inDescriptions ? properties.map((entry) => entry.name === "--esp-header-button-style"
    ? { ...entry, description: entry.description + " In Taproot, this applies to the search button when enabled." }
    : entry) : properties;
  const matches = searchable.filter((entry) =>
    entry.name.toLowerCase().includes(needle) || (inDescriptions && entry.description?.toLowerCase().includes(needle) === true)
  );
  if (matches.length === 0) return undefined;
  const entries = withoutRepeatedFields(matches).map((entry) => ({ group: entry.component ?? SHARED_HOOKS_GROUP, ...entry }));
  const shown = withinByteBudget(entries, THEME_SEARCH_BYTES);
  const flag = inDescriptions ? `--find ${JSON.stringify(term)}` : term;
  return {
    title: `Espalier ${getEspalierVersion()} settable properties matching '${term}'`,
    referenceKind: "theme-search",
    espalierVersion: getEspalierVersion(),
    search: term,
    searched: inDescriptions ? "names and descriptions" : "names",
    usage: `${CLI_BINARY_NAME} help theme ${flag} [--json]`,
    matchCount: matches.length,
    ...(shown.length < matches.length
      ? { truncated: true, narrowWith: `Search a longer term; ${matches.length - shown.length} more properties match.` }
      : {}),
    groups: [...new Set(matches.map((entry) => entry.component ?? SHARED_HOOKS_GROUP))].sort(),
    componentProperties: shown,
  };
}
