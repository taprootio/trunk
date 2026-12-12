import { DEFAULT_PAGE_TAG_BADGES } from "../_shared/page-tag-badge-modes.js";
import { CLI_BINARY_NAME, legalPageChangeSequence, pageChangeSequence } from "../constants.js";
import { BADGE_FOCUS_RING, getSettableComponentProperties, supportsBadgeFocusRing } from "../espalier-shared.js";
import { getPageTokenReach } from "../token-reach.js";
import { TYPED_PAGE_TYPES, getTypedPageReference } from "../typed-page-reference.js";
import { listComponentTypeReferences, reusablePlacementReference } from "./components.js";
import { FREE_FORM_REFERENCE } from "./free-form.js";

export const PAGE_TYPES = Object.freeze(["free-form", ...TYPED_PAGE_TYPES]);

/** True of every page type, so `help pages` owns it and the type topics do not repeat it. */
export const PAGE_SOURCE_CONFLICT_RULE = "Two sources for one path are refused (pages.path_conflict).";

/** What follows a page change; `help pages` and `pages meta set` say it in the same words (TR01485 F10). */
export const PAGE_CHANGE_GUIDANCE = `After a page changes, run ${pageChangeSequence("<page-path>")}. `
  + `A legal page is the exception, because approve refuses it: run ${legalPageChangeSequence("<page-path>")}.`;

export function listPageTypeReferences() {
  return PAGE_TYPES.map((type) => {
    const reference = type === "free-form" ? FREE_FORM_REFERENCE : getTypedPageReference(type);
    return {
      type,
      displayName: reference.displayName,
      summary: reference.summary,
      helpCommand: `${CLI_BINARY_NAME} help page ${type}`,
    };
  });
}

const PAGE_INSET = Object.freeze({
  file: "settings/taproot-styles.json",
  path: "settings.contentInset",
  helpCommand: `${CLI_BINARY_NAME} help appearance`,
});

const RECIPE_ANCHOR = Object.freeze({
  name: "recipe.anchor",
  value: "#recipe",
  where: "the recipe card on every recipe page that renders it",
  source: "recipe card",
});

const BADGE_PAGE_TYPES = new Set(["article", "album", "recipe", "place-review"]);
function pageBadgeReference(type) {
  return {
    setting: "pageTagBadges",
    default: DEFAULT_PAGE_TAG_BADGES,
    renders: "On Standard sites, page displays authored tags in the page header. Page-and-cards also displays them in folder indexes and Latest Posts cards.",
    visibility: "Badges show explicitly assigned tags from the release’s selected page version, sorted alphabetically ignoring case. System tags and tags from member-only pages are omitted.",
    preview: "Generator-backed authoring preview shows the badges. The editor page preview and component previews keep their existing markup.",
    destinations: "Use settings.tagDestinations in settings/site-publishing-preferences.json to link a tag to a page resource ID. "
      + "Tags without a current published destination appear as plain badges. See help appearance for the complete tag listing workflow.",
    componentProperties: getSettableComponentProperties()
      .filter(property => property.component === "esp-badge" && property.syntax === "color").map(({ name }) => name),
    ...(supportsBadgeFocusRing() ? { focusRing: `Set the outside focus ring separately with ${BADGE_FOCUS_RING}. `
      + "It defaults to --esp-color-link. Theme resolve checks 3:1 against surrounding surfaces." } : {}),
    ...(type === "recipe" ? {
      recipeMetadata: "The bottom tag bar shows the same authored badges and links as the header, even when pageTagBadges is off. "
        + "Set recipeTagsContent to metadata or both to include category, cuisine and method. Both keeps the authored badge and its link for a shared name, ignoring case. "
        + "Metadata links can use a matching site tag's destination or an explicit recipeMetadataDestinations entry. See help settings.",
    } : {}),
  };
}

export function getPageTypeReference(type) {
  if (type === "free-form") {
    return {
      ...FREE_FORM_REFERENCE,
      components: listComponentTypeReferences(),
      contentInset: PAGE_INSET,
      fixedValues: Object.freeze([]),
      tokenReach: getPageTokenReach(type),
    };
  }
  const page = getTypedPageReference(type);
  if (!page) return undefined;
  return Object.freeze({
    ...page,
    ...(type === "article" ? { reusableBlocks: ["cta", "form"].map(reusablePlacementReference) } : {}),
    ...(BADGE_PAGE_TYPES.has(type) ? { tagBadges: pageBadgeReference(type) } : {}),
    contentInset: PAGE_INSET,
    fixedValues: Object.freeze(type === "recipe" ? [RECIPE_ANCHOR] : []),
    tokenReach: getPageTokenReach(type),
  });
}
