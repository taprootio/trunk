import { CLI_BINARY_NAME, LIMITS } from "../constants.js";

export const NAV_REFERENCE = Object.freeze({
  title: "Navigation workspace contract",
  summary: "nav push replaces the complete tree in nav.json, fenced by the revision pull recorded; item IDs are author-minted canonical lowercase UUIDs.",
  usage: `${CLI_BINARY_NAME} nav push`,
  details: Object.freeze([
    "nav push --dry-run validates the replacement without writing. The result lists item IDs and titles in navigation.added and navigation.removed. If diffTruncated is true, addedTotal and removedTotal still count all changes.",
    "nav.json is { siteId, navItems }, not a bare array. Defaults are left out: an item has no resourceId or "
    + "externalUrl unless its kind uses one, and no children when it has none. pull and nav push both write that "
    + "form (nav push rewrites the file after it saves), and either form is accepted on the way in, so a pull after "
    + "a push shows no change you did not make.",
    "nav push is fenced by the navigation revision that pull recorded in the manifest (navigation.revision), as "
    + "theme push, footer push and redirects push are fenced by theirs. A tree edited in the app since is refused "
    + "with nav.concurrent_modification and nothing is written: keep a copy of nav.json, run pull, re-apply the "
    + "edits, and push again. A manifest with no navigation revision is refused with nav.pull_required; run pull. "
    + "A successful push records the revision it saved, so the next push is fenced against that state.",
    "kind is NAV_ITEM_KIND_PAGE, NAV_ITEM_KIND_EXTERNAL_URL, or NAV_ITEM_KIND_GROUP_HEADER.",
    "position is optional: omit it for Menu, or use NAV_ITEM_POSITION_HEADER_END for Header end beside the header controls. "
    + "NAV_ITEM_POSITION_UNSPECIFIED and NAV_ITEM_POSITION_MENU are accepted Menu aliases; pull omits both. "
    + "Only top-level PAGE or EXTERNAL_URL leaves can use Header end; dropdown headers and nested items stay in Menu. "
    + "Invalid position is refused at its exact navItems[n].position or nested path before saving. "
    + "Header end links precede the search and theme controls inline. In auto mode they join the collapsed menu "
    + "in original navigation order, including phones; drawer mode always combines them. Minimal layout uses the drawer. "
    + "The existing auto and drawer navigation display choices are unchanged.",
    "appearance is optional: omit it for Link, or use NAV_ITEM_APPEARANCE_BUTTON for Button styling. "
    + "NAV_ITEM_APPEARANCE_UNSPECIFIED and NAV_ITEM_APPEARANCE_LINK are accepted Link aliases; pull omits both. "
    + "PAGE and EXTERNAL_URL leaves can use Button at any depth, in Menu or Header end where that position is available. "
    + "GROUP_HEADER cannot use Button. An invalid appearance is refused at its exact navItems[n].appearance or nested path before saving. "
    + "Button links keep their destination and link behavior in inline menus and the drawer; the current page stays noninteractive. "
    + "In the app, choose Display as in the navigation item dialog.",
    `The tree allows at most ${LIMITS.navigationItems} items. nav.json is bounded to `
    + `${LIMITS.navigationWorkspaceBytes / (1024 * 1024)} MiB; navigation GET and PUT replies are bounded to `
    + `${LIMITS.navigationResponseBytes / (1024 * 1024)} MiB to allow the API's printed defaults.`,
    "PAGE uses resourceId from .taproot-site-manifest.json, never pageId or path.",
    "EXTERNAL_URL uses externalUrl. Only GROUP_HEADER may carry children; it has no destination and may be empty. "
    + "Items with children cannot have an address. Move the address into a child item and use a dropdown header. "
    + "nav push refuses PAGE or EXTERNAL_URL items with children locally as nav.group_target_unexpected at the item path, before saving.",
    "pull preserves an existing linked parent's destination as a same-title first child, followed by its existing "
    + "children, and exposes the parent as GROUP_HEADER. Its ID and the children's IDs stay stable across pulls. "
    + "A normal nav push saves this migrated draft; existing published pages change at the next regeneration and deployment.",
    "externalUrl is an absolute credential-free http/https URL, or a mailto:/tel: contact URL such as "
    + "tel:+15555550123, published exactly as authored. An http or https address on another host opens in a new tab, "
    + "and the link says so to a screen reader.",
  ]),
  example: Object.freeze({
    siteId: "<site-uuid>",
    navItems: Object.freeze([Object.freeze({
      id: "<author-minted-lowercase-uuid>",
      kind: "NAV_ITEM_KIND_PAGE",
      title: "Classes",
      resourceId: "<resourceId-from-manifest>",
    }), Object.freeze({
      id: "<another-author-minted-lowercase-uuid>",
      kind: "NAV_ITEM_KIND_EXTERNAL_URL",
      title: "Sign in",
      externalUrl: "https://app.example.com/sign-in",
      position: "NAV_ITEM_POSITION_HEADER_END",
      appearance: "NAV_ITEM_APPEARANCE_BUTTON",
    })]),
  }),
});
