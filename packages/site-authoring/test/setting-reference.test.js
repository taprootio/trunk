import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { APPEARANCE_SCALAR_FIELDS, appearanceScalarInput, checkPlaceTaxonomyTargets } from "../src/appearance-contract.js";
import { ARTICLE_APPEARANCE_FIELDS } from "../src/_shared/article-appearance.js";
import { HEADING_SPACING_FIELDS } from "../src/_shared/block-flow.js";
import { resolveHeaderHeightMultiplier } from "../src/_shared/header-presentation.js";
import { SURFACE_POSITIONS } from "../src/_shared/surface-styles.js";
import { validateDocument } from "../src/content/validate-document.js";
import { readReusableWorkspace, resolveReusableWorkspace } from "../src/reusable-blocks.js";
import {
  getAppearanceReference,
  getFooterReference,
  getThemeComponentReference,
  getThemeReference,
  withSharedValues,
} from "../src/presentation-reference.js";
import {
  formatSettingsReference,
  getSettingsReference,
  PAGE_BACKGROUND_IMAGE_RENDERING,
  describeSettingField,
  SETTING_FIELD_REFERENCE,
} from "../src/setting-reference.js";
import { parsePlaceTaxonomy } from "../src/_shared/place-taxonomy.js";
import { projectSettingsGroup, SETTINGS_GROUPS, SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES, SETTINGS_TYPE_TAPROOT_STYLES } from "../src/settings-catalog.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

/**
 * The settings reference is the one owner of what each pulled field means and
 * where it renders (TR01222). These tests fail when a field is added to the
 * catalog without an entry, or an entry outlives its field.
 */

test("every catalogued setting has an app control and a one-sentence description", () => {
  const reference = getSettingsReference();
  assert.equal(reference.groups.length, SETTINGS_GROUPS.length);
  for (const [index, group] of SETTINGS_GROUPS.entries()) {
    assert.deepEqual(
      reference.groups[index].fields.map((field) => field.path),
      group.fields.map((field) => `settings.${field.name}`),
    );
    for (const field of reference.groups[index].fields) {
      assert.match(field.appLabel, /\S/u, `${field.path} has no app label`);
      assert.match(field.description, /\S/u, `${field.path} has no description`);
      assert.match(field.write, /\S/u, `${field.path} says nothing about how it is written`);
    }
  }
});

test("surface help distinguishes the workspace object from the wire string and lists the closed options", () => {
  const settings = getSettingsReference();
  const field = settings.groups.flatMap(group => group.fields).find(field => field.path === "settings.surfaceStyles");
  assert.equal(field.workspaceType, "object");
  assert.equal(field.wireType, "string");
  const summary = formatSettingsReference(settings);
  assert.match(summary, /settings\.surfaceStyles\s+\(object/u);
  assert.match(summary, /help settings surfaces/u);
  const reference = getSettingsReference("surfaces");
  const { textures, styles } = reference.schema.properties;
  const light = textures.additionalProperties.properties.light;
  assert.deepEqual(light.required, ["art"]);
  assert.deepEqual(light.properties.position.enum, SURFACE_POSITIONS);
  assert.deepEqual(Object.keys(styles.additionalProperties.properties.bleed.properties).sort(), ["border", "radius", "shadow"]);
  assert.deepEqual(reference.example, settings.surfaceStyles.example);
  const details = formatSettingsReference(reference);
  for (const option of [...SURFACE_POSITIONS, "compact.borderWidth", "bleed.border", "pages.pull_conflict", "surfaceStyleWarnings"]) {
    assert.ok(details.includes(option), option);
  }
});

test("the documented reusable section accepts a style and misplaced CTA or form settings point to the assignment", async t => {
  const reference = getSettingsReference("surfaces");
  const workspace = await mkdtemp(join(tmpdir(), "taproot-help-surfaces-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  await mkdir(join(workspace, "settings"));
  const read = async blocks => {
    await writeFile(join(workspace, reference.reusableFile), JSON.stringify({ blocks }));
    return readReusableWorkspace(workspace, { style: { lightTheme: {}, darkTheme: {} } });
  };
  const { blocks } = reference.reusableExample;
  const definitions = resolveReusableWorkspace(await read(blocks), {
    forms: [{ key: "email-signup", formId: "11111111-1111-4111-8111-111111111111", compactEligible: true }],
  });
  const { reusableKey } = JSON.parse(reference.placement.attrs.componentData);
  const { section } = definitions.find(block => block.key === reusableKey);
  assert.ok(Object.hasOwn(reference.example.styles, section.data.attrs.surfaceStyle));
  assert.deepEqual(validateDocument({ type: "doc", content: [reference.placement] }).errors, []);
  for (const block of blocks.filter(block => block.type !== "section")) {
    await assert.rejects(read([{ ...block, data: { ...block.data, surfaceStyle: "paper" } }]), {
      code: "theme.reusable_blocks_invalid", field: reference.reusableFile + ":/blocks/0/data/surfaceStyle",
      message: /surfaceStyles\.reusable/u,
    });
  }
});

test("place taxonomy pulls the same canonical document it accepts for authoring", () => {
  const resource = "11111111-1111-4111-8111-111111111111";
  const group = SETTINGS_GROUPS.find(group => group.settingsType === SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES);
  const definition = APPEARANCE_SCALAR_FIELDS.find(definition => definition.name === "placeTaxonomy");
  const input = { restaurant: { tags: { filipino: resource }, hideCategory: true }, cafe: { hideCategory: false } };
  const expected = { restaurant: { hideCategory: true, tags: { filipino: resource } } };
  const projected = projectSettingsGroup(group, { sitePublishingPreferences: { placeTaxonomy: JSON.stringify(input) } });
  assert.deepEqual(projected.placeTaxonomy, expected);
  assert.deepEqual(appearanceScalarInput(definition, input), expected);
  assert.equal(parsePlaceTaxonomy({ restaurant: { destination: "/travel" } }), undefined);
  assert.equal(parsePlaceTaxonomy({ restaurant: { tags: { filipino: resource + "\n" } } }), undefined);
  assert.throws(() => appearanceScalarInput(definition, '{"restaurant":{},"restaurant":{}}'), { code: "theme.setting_invalid" });
  assert.throws(() => checkPlaceTaxonomyTargets(input, {}, { pages: [] }), {
    code: "theme.tag_destination_page_unknown", field: "site-publishing-preferences.placeTaxonomy.restaurant.tags.filipino",
  });
  assert.doesNotThrow(() => checkPlaceTaxonomyTargets(input, input, { pages: [] }));
});

test("no setting reference outlives its catalog field", () => {
  for (const group of SETTINGS_GROUPS) {
    const documented = Object.keys(SETTING_FIELD_REFERENCE[group.settingsType]);
    assert.deepEqual(documented.toSorted(), group.fields.map((field) => field.name).toSorted());
  }
});

const READ_ONLY_SETTINGS = [
  "settings.lightLogoUrl", "settings.darkLogoUrl", "settings.lightCompactLogoUrl", "settings.darkCompactLogoUrl",
  "settings.lightCanvasImageUrl", "settings.darkCanvasImageUrl", "settings.faviconUrl",
];

const FOOTER_TOP_LEVEL = ["FooterSettings", "FooterSchemeSettings"];
const NESTED_FOOTER_MESSAGES = [
  "FooterAlignment", "FooterFeatureImageSettings", "FooterFeatureResponsiveImageUrl", "FooterInlineAlignment",
  "FooterInlineLink", "FooterLink", "FooterLinkColumn", "FooterLinkGroup", "FooterResponsiveAlignment",
  "FooterResponsiveInlineAlignment", "FooterRichText", "FooterRichTextParagraph", "FooterRichTextRun",
  "FooterSocialLink",
];

function assertRenderingAndDefault(field, name, readOnly = false) {
  assert.match(field.renders ?? "", /\S/u, `${name} has no render location`);
  assert.equal(Object.hasOwn(field, "default"), !readOnly, `${name} has the wrong default marker`);
  assert.equal(Object.hasOwn(field, "noDefault"), readOnly, `${name} has the wrong noDefault marker`);
  if (readOnly) {
    assert.equal(field.noDefault, true, name);
    assert.match(field.renders, /read-only/iu, `${name} needs the reason it has no default`);
  } else {
    assert.notEqual(field.default, undefined, name);
  }
}

test("public settings fields report where they render and their default or read-only reason", () => {
  for (const group of getSettingsReference().groups) {
    for (const field of group.fields) {
      assertRenderingAndDefault(field, field.path, READ_ONLY_SETTINGS.includes(field.path));
    }
  }
});

test("appearance fields and all seven response projections report render and default metadata", () => {
  const { fields, readOnlyProjections } = getAppearanceReference();
  assert.deepEqual(readOnlyProjections.map((field) => field.path).toSorted(), READ_ONLY_SETTINGS.toSorted());
  for (const field of fields) {
    // The complete default themes stay in help settings to keep this topic inside the output bound.
    if (field.defaultReference === undefined) assertRenderingAndDefault(field, field.path);
    else assert.equal(field.type, "complete-espalier-theme", field.path);
  }
  for (const field of readOnlyProjections) assertRenderingAndDefault(field, field.path, true);
});

test("footer and scheme fields report metadata, with only the named nested messages exempt", () => {
  const { messages } = getFooterReference();
  assert.deepEqual(messages.map((message) => message.name).toSorted(),
    [...FOOTER_TOP_LEVEL, ...NESTED_FOOTER_MESSAGES].toSorted());
  for (const { name, fields } of messages.filter((message) => FOOTER_TOP_LEVEL.includes(message.name))) {
    for (const field of fields) {
      const path = `${name}.${field.name}`;
      assertRenderingAndDefault(field, path, ["FooterSchemeSettings.logoUrl", "FooterSchemeSettings.backgroundImageUrl"].includes(path));
    }
  }
  const footer = messages.find((message) => message.name === "FooterSettings");
  for (const name of ["asideCta", "featureImage", "alignment", "brandAlignment", "asideAlignment", "bottomAlignment"]) {
    assert.equal(footer.fields.find((field) => field.name === name).default, null, name);
  }
});

const DOMAIN_SETTINGS = monorepoPath("api", "src", "Taproot.Domain", "Entities", "SiteSettings.cs");
const SETTINGS_SERVICE = monorepoPath("api", "src", "Taproot.API", "gRPC", "SettingsService.cs");
const SETTINGS_PROTO = monorepoPath("protos", "Settings.proto");
const HEADER_HEIGHT_FIELDS = new Set(["headerHeightMultiplier", "headerMinHeightMultiplier"]);
const OPTIONAL_EMPTY_SETTINGS = new Set([...HEADER_HEIGHT_FIELDS, "logoVariant", "readingWidth", "readingMediaWidth"]);

function lowerInitial(name) {
  return name[0].toLowerCase() + name.slice(1);
}

// Read the primary constructor and its named default overrides. This covers
// the simple C# initializers that seed sites without copying their values here.
function domainDefaultExpressions(source, recordName, factory = "Defaults") {
  const declaration = source.match(new RegExp(
    `record ${recordName}\\(([\\s\\S]*?)\\)\\s*\\n\\{([\\s\\S]*?)\\n\\}`, "u",
  ));
  assert.ok(declaration, recordName);
  const parameters = [...declaration[1].matchAll(/^ {4}[\w.<>?]+ (\w+)(?: = (.*?))?,?$/gmu)];
  const expressions = Object.fromEntries(parameters.map(([, name, value]) => [lowerInitial(name), value]));
  const initializer = declaration[2].match(new RegExp(` ${factory} => new\\(([\\s\\S]*?)\\);`, "u"));
  assert.ok(initializer, `${recordName}.${factory}`);
  if (initializer[1].trim() !== "") {
    for (const [index, argument] of initializer[1].split(",").entries()) {
      const [first, second] = argument.trim().split(/:\s+/u);
      const property = second === undefined ? parameters[index][1] : first;
      assert.ok(Object.hasOwn(expressions, lowerInitial(property)), `${recordName}.${property}`);
      expressions[lowerInitial(property)] = second ?? first;
    }
  }
  return expressions;
}

function enumWireMembers(proto, type) {
  const body = proto.match(new RegExp(`enum ${type} \\{([\\s\\S]*?)\\n\\}`, "u"));
  assert.ok(body, type);
  return [...body[1].matchAll(/^\s*([A-Z_]+)\s*=\s*(\d+);/gmu)]
    .map(([, name, number]) => [name, Number(number)]);
}

function enumWireName(proto, type, member) {
  const prefix = type.replace(/(?!^)[A-Z]/gu, "_$&").toUpperCase() + "_";
  const name = enumWireMembers(proto, type)
    .map(([candidate]) => candidate)
    .find((candidate) => candidate.startsWith(prefix) && candidate.slice(prefix.length).replaceAll("_", "").toLowerCase() === member.toLowerCase());
  assert.ok(name, `${type}.${member}`);
  return name;
}

function upperInitial(name) {
  return name[0].toUpperCase() + name.slice(1);
}

function compactExpression(value) {
  return value.trim().replace(/\s+/gu, " ").replace(/\( /gu, "(");
}

function responseAssignments(source, marker) {
  const initializer = source.match(new RegExp(`${marker}\\s*\\n( +)\\{([\\s\\S]*?)\\n\\1\\};`, "u"));
  assert.ok(initializer, `response initializer ${marker}`);
  const indentation = initializer[1].length + 4;
  const fields = new RegExp(
    `^ {${indentation}}([A-Z]\\w*)\\s*=\\s*([\\s\\S]*?),(?=\\n {${indentation}}(?:[A-Z]\\w*\\s*=|//)|(?![\\s\\S]))`,
    "gmu",
  );
  return Object.fromEntries([...initializer[2].matchAll(fields)]
    .map(([, name, value]) => [lowerInitial(name), compactExpression(value)]));
}

function responseMethod(source, name) {
  const match = source.match(new RegExp(
    `^ {4}(?:private|internal) [^\\n]*\\b${name}\\([\\s\\S]*?\\n {4}\\{([\\s\\S]*?)\\n {4}\\}`,
    "mu",
  ));
  assert.ok(match, `response mapper ${name}`);
  return match[1];
}

function assignedResponseFields(body) {
  return Object.fromEntries([...body.matchAll(/^ {8}response\.([A-Z]\w*) = ([^;]+);/gmu)]
    .map(([, name, value]) => [lowerInitial(name), compactExpression(value)]));
}

function mappedResponseFields(source, method) {
  const body = responseMethod(source, method);
  const fields = assignedResponseFields(body);
  // Walk the response-writing helpers reached from the entry point.
  for (const [, helper] of body.matchAll(/^ {8}(\w+)\(response, \w+\);$/gmu)) {
    Object.assign(fields, mappedResponseFields(source, helper));
  }
  return fields;
}

function readResponseMapper(name) {
  return readFileSync(monorepoPath("api", "src", "Taproot.API", "gRPC", `${name}.cs`), "utf8");
}

function settingsResponseProjections(service) {
  const readers = {
    styleSettings: "ReadStyleSettingsAsync",
    brandSettings: "ReadBrandSettingsAsync",
    headerSettings: "ReadHeaderSettingsAsync",
    sitePublishingPreferences: "ReadPublishingPreferencesAsync",
  };
  for (const [field, method] of Object.entries(readers)) {
    assert.match(service, new RegExp(`response\\.${upperInitial(field)} = await ${method}\\(`, "u"));
  }

  const style = responseMethod(service, readers.styleSettings);
  const header = responseMethod(service, readers.headerSettings);
  const publishing = responseMethod(service, readers.sitePublishingPreferences);
  assert.match(style, /var response = StyleSettingsMapping\.ToProto\(styleSettings, styleUrls, compactUrls\);/u);
  assert.match(style, /if \(includeArtworkLibrary\)\s*\{\s*StyleSettingsMapping\.AddArtwork\(response, styleSettings\);/u);
  assert.match(header, /return HeaderSettingsMapping\.ToProto\(headerSettings\);/u);
  assert.match(publishing, /SitePreferencesMapping\.AddCardAndRecipeSettings\(response, sitePrefs\);/u);

  assert.match(publishing, /SitePreferencesMapping\.AddBindings\(response, sitePrefs, environment, includeTagDestinationBindings, includePublishedLegalDocuments\);/u);
  const preferenceMapper = readResponseMapper("SitePreferencesMapping");
  assert.match(responseMethod(preferenceMapper, "AddBindings"), /AddFormAppearance\(response, sitePrefs\);/u);
  const formAppearance = responseMethod(preferenceMapper, "AddFormAppearance");
  const optionalColor = formAppearance.match(/if \(sitePrefs\.(FormBoxBorderColor) is \{ \} borderColor\) response\.FormBoxBorderColor = borderColor;/u);
  const optionalWidth = formAppearance.match(/if \((FormWidthValues\.Normalize\(sitePrefs\.FormBoxWidth\)) is \{ \} width\) response\.FormBoxWidth = width;/u);
  assert.ok(optionalColor);
  assert.ok(optionalWidth);
  const styleMapper = readResponseMapper("StyleSettingsMapping");
  const surfaces = styleMapper.match(/if \(SurfaceStyles\.Canonicalize\((styleSettings\.SurfaceStyles)\)\.Canonical is \{ Length: > 0 \} surfaceStyles\)\s*response\.SurfaceStyles = surfaceStyles;/u);
  assert.ok(surfaces);
  return {
    styleSettings: {
      ...mappedResponseFields(styleMapper, "ToProto"),
      ...mappedResponseFields(styleMapper, "AddArtwork"),
      surfaceStyles: surfaces[1],
    },
    brandSettings: responseAssignments(
      responseMethod(service, readers.brandSettings),
      "var response = new Services\\.Settings\\.V1\\.BrandSettings",
    ),
    headerSettings: mappedResponseFields(readResponseMapper("HeaderSettingsMapping"), "ToProto"),
    sitePublishingPreferences: {
      formBoxBorderColor: "sitePrefs." + optionalColor[1],
      formBoxWidth: optionalWidth[1],
      ...responseAssignments(publishing, "var response = new SitePublishingPreferencesSettings"),
      ...mappedResponseFields(readResponseMapper("SitePreferencesMapping"), "AddCardAndRecipeSettings"),
    },
  };
}

// A direct projection is the default. List the transport conversions that
// this contract models before reusing the domain value in the wire document.
function assertResponseFields(assignments, names, local, conversions = {}) {
  for (const name of names) {
    const property = upperInitial(name);
    assert.equal(assignments[name], conversions[name] ?? `${local}.${property}`, `${local}.${property} response mapping`);
  }
}

function assertFooterResponse(service, messages) {
  const start = service.indexOf("private async Task<Taproot.Services.Settings.V1.FooterSettings> MapFooterSettingsToResponseAsync(");
  const end = service.indexOf("private string ResolveFooterBackgroundImageUrl(", start);
  assert.ok(start >= 0 && end > start, "footer response mappers");
  const source = service.slice(start, end);
  assert.match(source, /settings = DomainFooterSettings\.NormalizePersisted\(settings\);/u);
  const footer = responseAssignments(source, "var response = new Taproot\\.Services\\.Settings\\.V1\\.FooterSettings");
  const scheme = responseAssignments(source, "logoUrls\\) =>\\s+new\\(\\)");
  const names = (message) => messages.find((item) => item.name === message).fields.map((field) => field.name);

  const deferred = {
    linkColumns: "response.LinkColumns.AddRange(settings.LinkColumns.Select(MapFooterLinkColumnToResponse));",
    bottomLinks: "response.BottomLinks.AddRange(settings.BottomLinks.Select(MapFooterLinkToResponse));",
    socialLinks: "response.SocialLinks.AddRange((settings.SocialLinks ?? []).Select(MapFooterSocialLinkToResponse));",
    asideCta: "if (settings.AsideCta is not null) { response.AsideCta = MapFooterLinkToResponse(settings.AsideCta); }",
    featureImage: "if (settings.FeatureImage is not null) { response.FeatureImage = new Taproot.Services.Settings.V1.FooterFeatureImageSettings",
  };
  const body = compactExpression(source);
  for (const [field, code] of Object.entries(deferred)) {
    assert.ok(body.includes(code), `FooterSettings.${field} response mapping`);
  }
  assertResponseFields(footer, names("FooterSettings").filter((name) => !Object.hasOwn(deferred, name)), "settings", {
    brandSpan: "settings.BrandSpan ?? 1",
    asideSpan: "settings.AsideSpan ?? 1",
    logoScale: "settings.LogoScale!",
    alignment: "MapFooterAlignmentToResponse(settings.Alignment)",
    brandAlignment: "MapFooterAlignmentToResponse(settings.BrandAlignment)",
    asideAlignment: "MapFooterAlignmentToResponse(settings.AsideAlignment)",
    bottomAlignment: "MapFooterInlineAlignmentToResponse(settings.BottomAlignment)",
    asideHeadingContent: "MapFooterRichTextToResponse(settings.AsideHeadingContent)",
    asideBodyContent: "MapFooterRichTextToResponse(settings.AsideBodyContent)",
    bottomContent: "MapFooterRichTextToResponse(settings.BottomContent)",
    light: "MapFooterSchemeToResponse(siteId, useSiteAttribution, settings.Light, urls, logoUrls)",
    dark: "MapFooterSchemeToResponse(siteId, useSiteAttribution, settings.Dark, urls, logoUrls)",
  });
  assertResponseFields(scheme, names("FooterSchemeSettings"), "scheme", {
    logoId: 'scheme.LogoId == Guid.Empty ? "" : scheme.LogoId.ToString()',
    logoUrl: "ResolveImageUrl(scheme.LogoId.ToString(), logoUrls)",
    backgroundImageId: 'scheme.BackgroundImageId == Guid.Empty ? "" : scheme.BackgroundImageId.ToString()',
    backgroundImageUrl: "ResolveFooterBackgroundImageUrl(siteId, useSiteAttribution, scheme, urls)",
    backgroundPresentation: "(Taproot.Services.Settings.V1.FooterBackgroundPresentation)(int)scheme.BackgroundPresentation",
    backgroundFade: "(Taproot.Services.Settings.V1.FooterFadeMode)(int)scheme.BackgroundFade",
  });
  for (const kind of ["", "Inline"]) {
    assert.match(service, new RegExp(
      `MapFooter${kind}AlignmentToResponse\\(\\s*DomainFooterResponsive${kind}Alignment\\? profile\\) => profile is null \\? null`, "u",
    ));
  }
}

const NAMED_ARTWORK_FIELDS = ["artworkLibrary", "cornerArtwork", "horizontalRuleArtwork", "placeVerdictArtwork", "pageArtwork", "footerArtwork"];

const RESPONSE_CONVERSIONS = {
  styleSettings: {
    ...Object.fromEntries([
      ...ARTICLE_APPEARANCE_FIELDS,
      "lightTheme", "darkTheme", "lightLogoId", "darkLogoId", "lightCompactLogoId",
      "darkCompactLogoId", "lightCanvasImageId", "darkCanvasImageId", "breadcrumbSeparatorArtwork", "breadcrumbTrailEndArtwork",
    ].map((name) => [name, `styleSettings.${upperInitial(name)} ?? ""`])),
    ...Object.fromEntries([
      "lightLogo", "darkLogo", "lightCompactLogo", "darkCompactLogo", "lightCanvasImage", "darkCanvasImage",
    ].map((name) => [`${name}Url`, `SettingsService.ResolveImageUrl(styleSettings.${upperInitial(name)}Id, ${name.includes("Compact") ? "compactUrls" : "styleUrls"})`])),
    ...Object.fromEntries(NAMED_ARTWORK_FIELDS.map(name => [name, `styleSettings.${upperInitial(name)} ?? ""`])),
    defaultScheme: "styleSettings.DefaultScheme ?? DefaultColorScheme.Light",
    blockSpacing: "BlockSpacing.Resolve(styleSettings.BlockSpacing)",
    ...Object.fromEntries(HEADING_SPACING_FIELDS.map(name => [
      name, `HeadingSpacingValues.Resolve(styleSettings.${upperInitial(name)})`,
    ])),
    contentInset: "ContentInsetValues.Resolve(styleSettings.ContentInset)",
    breadcrumbSeparator: "BreadcrumbSeparatorValues.ResolveSeparator(styleSettings.BreadcrumbSeparator)",
    breadcrumbTrailEnd: "BreadcrumbSeparatorValues.ResolveTrailEnd(styleSettings.BreadcrumbTrailEnd)",
    breadcrumbWidth: "BreadcrumbLayoutValues.ResolveWidth(styleSettings.BreadcrumbWidth)",
    breadcrumbAlignment: "BreadcrumbLayoutValues.ResolveAlignment(styleSettings.BreadcrumbAlignment)",
  },
  brandSettings: {
    faviconId: 'brandSettings.FaviconId ?? ""',
    faviconUrl: "ResolveImageUrl(brandSettings.FaviconId, brandUrls)",
  },
  headerSettings: {
    ...Object.fromEntries(["context", "brandText"].map((name) => [name, `headerSettings.${upperInitial(name)} ?? ""`])),
    ...Object.fromEntries([...HEADER_HEIGHT_FIELDS].map((name) => [
      name, `HeaderPresentation.NormalizeHeightMultiplier(headerSettings.${upperInitial(name)})`,
    ])),
    logoVariant: "SurfaceLogoVariant.Normalize(headerSettings.LogoVariant)",
    headerLayout: "headerSettings.HeaderLayout ?? HeaderLayout.Standard",
    headerWidth: "headerSettings.HeaderWidth ?? HeaderWidth.Contained",
    headerPosition: "headerSettings.HeaderPosition ?? HeaderPosition.Normal",
    navMenuDisplay: "headerSettings.NavMenuDisplay ?? HeaderNavigationDisplay.Auto",
    navDrawerStyle: "headerSettings.NavDrawerStyle ?? HeaderNavDrawerStyle.FullScreen",
    navDrawerTransition: "headerSettings.NavDrawerTransition ?? HeaderNavDrawerTransition.Fade",
    brandLogoSize: "headerSettings.BrandLogoSize ?? HeaderBrandLogoSize.Standard",
  },
  sitePublishingPreferences: {
    formBoxWidth: "FormWidthValues.Normalize(sitePrefs.FormBoxWidth)",
    recipeJumpControl: "RecipeJumpControlValues.Resolve(sitePrefs.RecipeJumpControl)",
    recipeTagsIcon: "RecipeTagsIconValues.Resolve(sitePrefs.RecipeTagsIcon)",
    recipeTagsContent: "RecipeTagsContentValues.Resolve(sitePrefs.RecipeTagsContent)",
    ...Object.fromEntries(["recipeTagsBarBackground", "recipeTagsBarBorderColor", "recipeTagsBarColor"]
      .map(name => [name, `sitePrefs.${upperInitial(name)} ?? ""`])),
    pageTagBadges: "PageTagBadgeValues.Resolve(sitePrefs.PageTagBadges)",
    listingCardInteraction: "ListingCardValues.ResolveInteraction(sitePrefs.ListingCardInteraction)",
    listingCardBorderWidth: "ListingCardValues.ResolveBorderWidth(sitePrefs.ListingCardBorderWidth)",
    listingCardContext: 'sitePrefs.ListingCardContext ?? ""',
    listingCardLayout: "ListingCardValues.ResolveLayout(sitePrefs.ListingCardLayout)",
    listingCardImageShape: "ListingCardValues.ResolveImageShape(sitePrefs.ListingCardImageShape)",
    saveButtonStyle: "PlaceReviewValues.ResolveSaveButtonStyle(sitePrefs.SaveButtonStyle)",
    saveButtonAlignment: "PlaceReviewValues.ResolveSaveButtonAlignment(sitePrefs.SaveButtonAlignment)",
    placeCardLayout: "PlaceReviewValues.ResolveCardLayout(sitePrefs.PlaceCardLayout)",
    placeCardWidth: "PlaceReviewValues.ResolveCardWidth(sitePrefs.PlaceCardWidth)",
    placeTaxonomy: 'sitePrefs.PlaceTaxonomy ?? ""',
    placeVerdictPosition: "PlaceReviewValues.ResolveVerdictPosition(sitePrefs.PlaceVerdictPosition)",
    placeVerdictAlignment: "PlaceReviewValues.ResolveVerdictAlignment(sitePrefs.PlaceVerdictAlignment)",
    placeVerdictLabel: "PlaceReviewValues.ResolveVerdictLabel(sitePrefs.PlaceVerdictLabel)",
    placeCardContext: 'sitePrefs.PlaceCardContext ?? ""',
    placeVerdictContext: 'sitePrefs.PlaceVerdictContext ?? ""',
    saveButtonContext: 'sitePrefs.SaveButtonContext ?? ""',
    commentsMode: "MapSiteCommentsMode(sitePrefs.CommentsMode)",
    timeZone: "SiteTimeZone.Resolve(sitePrefs.TimeZone)",
    googleAnalyticsMeasurementId: "Taproot.Domain.Entities.GoogleAnalyticsMeasurementId.Resolve(sitePrefs.GoogleAnalyticsMeasurementId)",
    tiptapImageMaxHeightVh: "TiptapImageMaxHeight.Resolve(sitePrefs.TiptapImageMaxHeightVh)",
    tiptapImageMaxImagesPerRow: "TiptapImageRowLayout.ResolveMaxImagesPerRow(sitePrefs.TiptapImageMaxImagesPerRow)",
    tiptapImageBorderWidth: "TiptapImageBorder.Resolve(sitePrefs.TiptapImageBorderWidth)",
    albumBorderWidth: "AlbumPresentation.ResolveBorderWidth(sitePrefs.AlbumBorderWidth)",
    albumMaxImagesPerRow: "AlbumPresentation.ResolveMaxImagesPerRow(sitePrefs.AlbumMaxImagesPerRow)",
    albumMaxRowHeightVh: "AlbumPresentation.ResolveMaxRowHeightVh(sitePrefs.AlbumMaxRowHeightVh)",
    footerSettings: "await MapFooterSettingsToResponseAsync(entityId, useSiteAttribution, sitePrefs.FooterSettings ?? DomainFooterSettings.Defaults, ct)",
  },
};

test("documented defaults agree with new Standard site settings after the response and pull projections", { skip: MONOREPO_ONLY }, () => {
  const domain = readFileSync(DOMAIN_SETTINGS, "utf8");
  const service = readFileSync(SETTINGS_SERVICE, "utf8");
  const proto = readFileSync(SETTINGS_PROTO, "utf8");
  const theme = JSON.parse(readFileSync(monorepoPath("shared", "default-site-theme.json"), "utf8"));
  const imageProcessing = JSON.parse(readFileSync(monorepoPath("shared", "image-processing.json"), "utf8"));
  const constants = new Map();
  for (const [, className, classBody] of domain.matchAll(/public static class (\w+)\s*\n\{([\s\S]*?)\n\}/gu)) {
    for (const [, name, expression] of classBody.matchAll(/public const \w+ (\w+) = ([^;]+);/gu)) {
      constants.set(`${className}.${name}`, expression.includes(".") || !/^[A-Z]\w*$/u.test(expression)
        ? expression : `${className}.${expression}`);
    }
  }

  const values = new Map([
    ["string.Empty", ""], ["default", ""], ["FooterRichText.Empty", { paragraphs: [] }],
    ["Styling.DefaultSiteTheme.Light", theme.light.encoded], ["Styling.DefaultSiteTheme.Dark", theme.dark.encoded],
    ["ImageProcessingConstants.FooterRepeatHeightDefault", imageProcessing.onDemandDelivery.footerRepeatHeight.default],
  ]);
  for (const type of ["FooterBackgroundPresentation", "FooterFadeMode"]) {
    const declaration = domain.match(new RegExp(`public enum ${type}\\s*\\n\\{([\\s\\S]*?)\\n\\}`, "u"));
    assert.ok(declaration, type);
    const namesByNumber = new Map(enumWireMembers(proto, type).map(([name, number]) => [number, name]));
    for (const [, member, number] of declaration[1].matchAll(/(\w+) = (\d+),/gu)) {
      const wireName = namesByNumber.get(Number(number));
      assert.ok(wireName, `${type}.${member} must map to a proto value`);
      values.set(`${type}.${member}`, wireName);
    }
  }

  function readDefault(expression) {
    const name = expression.replace(/^Taproot\.Domain\.Entities\./u, "");
    if (values.has(name)) return values.get(name);
    if (constants.has(name)) return readDefault(constants.get(name));
    return JSON.parse(name);
  }

  function readRecord(name, factory) {
    return Object.fromEntries(Object.entries(domainDefaultExpressions(domain, name, factory))
      .map(([key, expression]) => [key, readDefault(expression)]));
  }

  const footerMessages = getFooterReference().messages;
  assertFooterResponse(service, footerMessages);
  values.set("FooterSchemeSettings.Defaults", readRecord("FooterSchemeSettings"));
  values.set("FooterSettings.Defaults", readRecord("FooterSettings"));
  const settings = getSettingsReference();
  const projectionSources = [
    ["TaprootStyleSettings", "SiteDefaults", "styleSettings"],
    ["BrandSettings", "SiteDefaults", "brandSettings"],
    ["HeaderSettings", "Defaults", "headerSettings"],
    ["SitePublishingPreferences", "Defaults", "sitePrefs"],
  ];
  const projections = settingsResponseProjections(service);
  const expected = new Map();
  for (const [index, group] of SETTINGS_GROUPS.entries()) {
    const [record, factory, local] = projectionSources[index];
    const sourceFields = readRecord(record, factory);
    const assignments = projections[group.responseProperty];
    assertResponseFields(assignments, group.fields.filter(({ name }) => !["tagDestinations", "recipeMetadataDestinations"].includes(name)).map(({ name }) => name),
      local, RESPONSE_CONVERSIONS[group.responseProperty]);
    const responseFields = {};
    for (const field of group.fields) {
      const key = field.name;
      if (READ_ONLY_SETTINGS.includes(`settings.${key}`)) continue;
      if (key === "commentsMode") {
        const member = [...constants.keys()]
          .find((name) => name.startsWith("CommentsMode.") && readDefault(name) === sourceFields[key])
          ?.split(".")[1];
        assert.ok(member, sourceFields[key]);
        const mapped = service.match(new RegExp(`DomainCommentsMode\\.${member} => SiteCommentsMode\\.(\\w+),`, "u"));
        assert.ok(mapped, `MapSiteCommentsMode maps ${member}`);
        responseFields[key] = enumWireName(proto, "SiteCommentsMode", mapped[1]);
      } else if (key === "tagDestinations" || key === "recipeMetadataDestinations") {
        responseFields[key] = sourceFields[key] ?? {};
      } else if (key === "formBoxWidth" || key === "surfaceStyles") {
        assert.equal(sourceFields[key], null);
      } else if (HEADER_HEIGHT_FIELDS.has(key)) {
        responseFields[key] = resolveHeaderHeightMultiplier(sourceFields[key]).canonical;
      } else {
        responseFields[key] = sourceFields[key];
      }
    }
    const workspace = projectSettingsGroup(group, { [group.responseProperty]: responseFields });
    for (const field of settings.groups[index].fields) {
      if (READ_ONLY_SETTINGS.includes(field.path)) continue;
      const key = field.path.slice("settings.".length);
      if (key === "formBoxWidth" || key === "surfaceStyles") assert.equal(Object.hasOwn(workspace, key), false, field.path);
      else if (!OPTIONAL_EMPTY_SETTINGS.has(key)) assert.ok(Object.hasOwn(workspace, key), field.path);
      const value = Object.hasOwn(workspace, key) ? workspace[key] : key === "formBoxWidth" || key === "surfaceStyles" ? null : "";
      expected.set(field.path, value);
      assert.deepEqual(field.default, value, field.path);
    }
  }

  const footer = expected.get("settings.footerSettings");
  const rawFooter = values.get("FooterSettings.Defaults");
  for (const { name, fields } of footerMessages.filter((message) => FOOTER_TOP_LEVEL.includes(message.name))) {
    const normalized = name === "FooterSettings" ? footer : footer.light;
    for (const field of fields.filter((entry) => !entry.readOnly)) {
      const value = Object.hasOwn(normalized, field.name) ? normalized[field.name]
        : rawFooter[field.name];
      assert.deepEqual(field.default, value, `${name}.${field.name}`);
    }
  }
  for (const field of getAppearanceReference().fields.filter((entry) => entry.defaultReference === undefined)) {
    const prefix = "settings.footerSettings.";
    const value = field.path.startsWith(prefix)
      ? rawFooter[field.path.slice(prefix.length)]
      : expected.get(field.path);
    assert.deepEqual(field.default, value, field.path);
  }
  for (const scalar of APPEARANCE_SCALAR_FIELDS) {
    assert.equal(Object.hasOwn(SETTING_FIELD_REFERENCE[scalar.settingsType][scalar.name], "default"), false, scalar.name);
  }
});

test("the page texture and gutter are findable: both texture fields, their control and the canvas property", () => {
  const surfaceAssets = getThemeReference().groups.find((group) => group.name === "surface-assets");
  const names = surfaceAssets.fields.map((field) => field.name);
  assert.ok(names.includes("pageBackgroundImageSize"));
  assert.ok(names.includes("pageBackgroundImageBlendMode"));
  const control = getSettingsReference().themeControls
    .find((candidate) => candidate.fields.includes("pageBackgroundImageSize"));
  assert.deepEqual(control.fields, ["pageBackgroundImageSize", "pageBackgroundImageBlendMode"]);
  assert.match(control.appLabel, /Advanced settings$/u);
  // The gutter is a theme property of esp-page, not a Taproot setting.
  const page = getThemeComponentReference("esp-page").componentProperties;
  assert.ok(page.some((property) => property.name === "--esp-page-canvas-background"));
  assert.ok(getThemeReference().newerProperties.some((line) => line.includes("--esp-page-canvas-background")));
  const entry = getSettingsReference().groups[0].fields.find((field) => field.path === "settings.pageArtwork");
  assert.match(entry.appLabel, /Advanced settings$/u);
});

test("the canvas image and the page background image are told apart, with where each renders", () => {
  const reference = getSettingsReference();
  const { pageBackground, canvas } = reference.pageBackgroundVersusCanvas;
  assert.ok(pageBackground.includes(PAGE_BACKGROUND_IMAGE_RENDERING));
  assert.notEqual(pageBackground, canvas);
  const canvasField = reference.groups[0].fields.find((field) => field.path === "settings.lightCanvasImageId");
  assert.equal(canvasField.appLabel, "Settings > Brand > Advanced settings");
  assert.match(canvasField.renders, /\S/u);
  assert.ok(reference.themeControls.some((control) => control.fields.includes("pageBackgroundImage")));
});

test("help theme describes the page background image from the same source as help settings", () => {
  const description = getThemeReference().groups
    .flatMap((group) => group.fields)
    .find((field) => field.name === "pageBackgroundImage").description;
  assert.ok(description.includes(PAGE_BACKGROUND_IMAGE_RENDERING));
});

test("appearance and footer share the context and artwork field metadata", () => {
  const footer = getFooterReference().messages.find((message) => message.name === "FooterSettings");
  const appearanceFields = getAppearanceReference().fields.filter((field) =>
    field.path.startsWith("settings.footerSettings.")
  );
  assert.deepEqual(appearanceFields.map((field) => field.path), ["settings.footerSettings.context", "settings.footerSettings.logoVariant"]);
  for (const field of appearanceFields) {
    const source = footer.fields.find((entry) => field.path === `settings.footerSettings.${entry.name}`);
    for (const key of ["appLabel", "description", "renders", "default"]) {
      assert.equal(field[key], source[key], `${field.path}.${key}`);
    }
  }
});

test("every theme-backed app control names real theme fields", () => {
  const themeFields = new Set(getThemeReference().groups.flatMap((group) => group.fields.map((field) => field.name)));
  for (const control of getSettingsReference().themeControls) {
    for (const name of control.fields) assert.ok(themeFields.has(name), `${control.appLabel}: ${name}`);
  }
});

test("a default is a typed value that matches the field's wire type", () => {
  for (const group of getSettingsReference().groups) {
    for (const field of group.fields) {
      if (field.default === undefined) continue;
      const expected = { boolean: "boolean", int: "number", double: "number" }[field.wireType];
      if (expected !== undefined) assert.equal(typeof field.default, expected, field.path);
    }
  }
});

test("help appearance shares settings metadata for writable fields and read-only projections", () => {
  const appearance = getAppearanceReference();
  const settings = getSettingsReference();
  const catalogued = new Map(settings.groups.flatMap((group) => group.fields.map((field) => [field.path, field])));
  const resolved = appearance.fields.map((field) => withSharedValues(appearance, field));
  for (const field of [...resolved, ...appearance.readOnlyProjections]) {
    assert.match(field.description, /\S/u, `${field.path} has no description`);
    const source = catalogued.get(field.path);
    if (source !== undefined) {
      for (const key of ["appLabel", "description", "renders", "default", "noDefault", "defaultRendering"]) {
        if (key === "default" && field.defaultReference !== undefined) continue;
        assert.deepEqual(field[key], source[key], `${field.path}.${key}`);
      }
    }
  }
});

test("the Save button style normalizes to the two styles and defaults to filled (TR01473)", async () => {
  const { normalizeSaveButtonStyle } = await import("../src/_shared/save-button-styles.js");
  assert.equal(normalizeSaveButtonStyle("outline"), "outline");
  assert.equal(normalizeSaveButtonStyle("filled"), "filled");
  for (const value of ["", undefined, "ghost", 3]) assert.equal(normalizeSaveButtonStyle(value), "filled");
});

test("every artwork slot entry in help appearance and help settings points to help artwork", () => {
  const appearance = getAppearanceReference().fields;
  for (const name of ["artworkLibrary", "cornerArtwork", "horizontalRuleArtwork", "placeVerdictArtwork"]) {
    const field = appearance.find((entry) => entry.path.endsWith(`.${name}`));
    assert.ok(field?.description.includes("help artwork"), `help appearance ${name}`);
    assert.ok(describeSettingField(SETTINGS_TYPE_TAPROOT_STYLES, name).description.includes("help artwork"), `help settings ${name}`);
  }
});
