/**
 * Shared ProseMirror JSON helpers for Taproot rich-text page bodies.
 *
 * Run `node scripts/sync-field-validation.mjs` to refresh the standalone CLI copy.
 */

import { blockquoteCaptionParts, readBlockquoteMetadata } from "./blockquote-metadata.js";
import {
  decorationPosition,
  escapeCssString,
  isSafeDecorationUrl as isSafeSectionImageUrl,
} from "./cta-decoration-paint.js";
import { isFormWidth } from "./form-placement-presentation.js";
import { columnsAttributes, isColumnEligibleBlock } from "./free-form-columns.js";
import freeFormSectionRegistry from "./free-form-section-registry.json" with { type: "json" };
import { imageDescriptionIssues } from "./image-description-validation.js";
import { isSafeUrl } from "./url-safety.js";

import { isExternalLink, NEW_TAB_CUE_HTML, relWithNewTabTokens } from "./external-link.js";
import {
  explicitImageMaxHeight,
  mediaOverrideStyleParts,
  normalizeBorderWidthOverride,
  normalizeCssLengthOverride,
  normalizeMaxHeightOverride,
  TIPTAP_SITE_DEFAULT,
  type TiptapImageMaxHeightVh,
} from "./media-presentation.js";

export const DEFAULT_TIPTAP_IMAGE_MAX_IMAGES_PER_ROW = 2;
export const TIPTAP_IMAGE_MAX_IMAGES_PER_ROW_OPTIONS = [1, 2, 3] as const;
export const TIPTAP_IMAGE_NARROW_CONTENT_REM = 40;

export function normalizeTiptapImageMaxImagesPerRow(value: unknown): number {
  const count = Number(value);
  return TIPTAP_IMAGE_MAX_IMAGES_PER_ROW_OPTIONS.some(option => option === count)
    ? count
    : DEFAULT_TIPTAP_IMAGE_MAX_IMAGES_PER_ROW;
}

const SECTION_CONTEXT_PATTERN = new RegExp(
  freeFormSectionRegistry.section.attrs.context.pattern,
  "u",
);

export type TiptapImagePresentationPlacement =
  | "left"
  | "left-text-right"
  | "center"
  | "right"
  | "right-text-left";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface ProseMirrorMark {
  type: string;
  attrs?: Record<string, JsonValue | undefined>;
}

export interface ProseMirrorNode {
  type: string;
  attrs?: Record<string, JsonValue | undefined>;
  content?: ProseMirrorNode[];
  marks?: ProseMirrorMark[];
  text?: string;
}

export interface ProseMirrorDocument extends ProseMirrorNode {
  type: "doc";
  content?: ProseMirrorNode[];
}

/** Sanitized immutable page input supplied by Taproot, never trusted from node attributes. */
export interface SelectedIntegrationPlacement {
  placementId: string;
  installationId: string;
  componentId: string;
  status: string;
  fragmentRevision: number;
  html: string;
  frozen: boolean;
}

interface RichTextSurfacePaint {
  attributes: Record<string, string>;
  styles: string[];
  texture: string;
  edgeToEdge?: boolean;
}

export interface RenderProseMirrorOptions {
  /** Wraps each top-level block or consecutive image run in a layout track. */
  wrapRootBlock?: (nodes: readonly ProseMirrorNode[], html: string) => string;
  integrationPlacements?: readonly SelectedIntegrationPlacement[];
  integrationPreview?: boolean;
  /** Normalize free-form root flow into full-bleed Espalier sections. */
  freeFormSections?: boolean;
  readingProse?: boolean;
  /** The selected release supplies paint for the authored box. Implicit layout wrappers never ask for it. */
  surfacePaint?: (
    type: "section" | "raised" | "elevated" | "callout",
    attrs: ProseMirrorNode["attrs"],
    articleEnd: boolean,
  ) => RichTextSurfacePaint | undefined;
  /** Marks the top-level section of a separately rendered automatic Article end band. */
  articleEnd?: boolean;
  imageDefaults?: {
    maxImagesPerRow?: number | null;
    placement?: TiptapImagePresentationPlacement | string | null;
    /** The page shell emits this default once so rich-text formats inherit it. */
    maxHeightVh?: TiptapImageMaxHeightVh | number | null;
  };
  headingSpacing?: { imagePlacement: unknown };
  /** The published shell makes the code itself the scroll area, beside the block's action. */
  codeScrollRegion?: boolean;
  keepInlineCodePunctuation?: boolean;
  /** Generator-only render hooks for structured nodes that need page context. */
  nodeRenderers?: {
    componentBlock?: (node: ProseMirrorNode, headingFlow: boolean) => string | undefined;
    codeBlockDecoration?: (node: ProseMirrorNode) => string;
    /** Returns the code as colored HTML, or undefined to render it plain (TR01572). */
    codeBlockContent?: (code: string, language: unknown) => string | undefined;
    taprootImage?: (
      node: ProseMirrorNode,
      context: { groupColumns?: number; fullWidth: boolean; root: boolean },
    ) => string | undefined;
    /** Emits an adopted fragment's canonical bytes; without it the node renders nothing. */
    integrationFragment?: (node: ProseMirrorNode) => string | undefined;
  };
  /** Records visible document-order content after each node is rendered. */
  onRenderedNode?: (node: ProseMirrorNode, html: string) => void;
  /** Maps an authored heading level (1–4) to the level rendered; defaults to the authored level. */
  headingLevel?: (authored: number) => number;
  /** Claims the page's one LCP slot before rendering a section photo. */
  claimSectionBackgroundImage?: () => boolean;
  /**
   * The site's own hosts (TR01327). With it, external links open in a new tab
   * unless the author chose otherwise; without it nothing is decided here, so
   * previews and PDFs render as before.
   */
  siteHosts?: ReadonlySet<string>;
  /** Recipe step links carry their stored, validated title. */
  linkTitles?: boolean;
  /** A release prints a text link to an address it does not serve as plain words (TR01623). */
  isBrokenLink?: (href: string) => boolean;
  /**
   * Marks each divider the renderer owns, so a site's rule artwork reaches it and not an adopted fragment's (TR01475).
   * The value is the use's paint mode, which the shared artwork rules read from the divider (TR01479).
   */
  ruleMarker?: "mask" | "original";
  /** Preserve authored separators in a sample, even before it has divider artwork. */
  designSample?: { divider: "data-design-divider" };
}

export function createEmptyProseMirrorDocument(): ProseMirrorDocument {
  return {
    type: "doc",
    content: [{ type: "paragraph" }],
  };
}

export function isProseMirrorDocument(value: unknown): value is ProseMirrorDocument {
  if (!isRecord(value)) return false;
  if (value.type !== "doc") return false;
  return value.content === undefined || Array.isArray(value.content);
}

export function renderProseMirrorDocumentToHtml(
  document: ProseMirrorDocument | null | undefined,
  options: RenderProseMirrorOptions = {},
): string {
  if (!document?.content?.length) return "";
  const layout = options.headingSpacing
    ? { ...options, headingSpacingAllowed: headingSpacingEligibility(document, options.headingSpacing.imagePlacement) }
    : options;
  return options.freeFormSections
    ? renderFreeFormRootNodes(document.content, layout)
    : renderNodes(document.content, layout, "root");
}

export function renderRichTextBodyToHtml(
  body: unknown,
  options: RenderProseMirrorOptions = {},
): string {
  if (!isProseMirrorDocument(body)) return "";
  return renderProseMirrorDocumentToHtml(body, options);
}

/**
 * Extracts the reader-visible text from a ProseMirror document for metadata
 * that only accepts plain text, such as Schema.org recipe instructions.
 */
export function extractRichTextBodyText(body: unknown): string {
  if (!isProseMirrorDocument(body)) return "";
  const parts: string[] = [];
  collectText(body, parts);
  return parts.join("").replace(/\s+/gu, " ").trim();
}

function collectText(node: ProseMirrorNode, parts: string[]): void {
  if (node.type === "text") {
    if (node.text) parts.push(node.text);
    return;
  }

  for (const child of node.content ?? []) {
    collectText(child, parts);
  }

  if (node.type === "hardBreak" || isTextBlock(node.type)) {
    parts.push(" ");
  }
}

function isTextBlock(type: string): boolean {
  return type === "paragraph"
    || type === "heading"
    || type === "listItem"
    || type === "blockquote"
    || type === "codeBlock"
    || type === "tableCell"
    || type === "tableHeader";
}

type RenderPlacement = "root" | "section" | "column" | "nested";
type RenderOptionsWithLayout = RenderProseMirrorOptions & {
  fullWidthImages?: boolean;
  headingSpacingAllowed?: (nodes: readonly ProseMirrorNode[]) => boolean;
};

function anyNode(
  nodes: readonly ProseMirrorNode[],
  matches: (node: ProseMirrorNode) => boolean,
  skipDescendants?: (node: ProseMirrorNode) => boolean,
): boolean {
  return nodes.some(node =>
    matches(node)
    || (!skipDescendants?.(node) && anyNode(node.content ?? [], matches, skipDescendants))
  );
}

export function headingSpacingEligibility(
  document: ProseMirrorDocument,
  effectivePlacement: unknown,
): (nodes: readonly ProseMirrorNode[]) => boolean {
  if (
    anyNode(document.content ?? [], node => node.type === "integrationFragment" || node.type === "integrationPlacement")
  ) {
    return () => false;
  }
  return nodes =>
    !anyNode(nodes, node => {
      if (node.type !== "taprootImage") return false;
      const attrs = node.attrs ?? {};
      if (effectivePlacement === undefined && inheritsImagePlacement(attrs)) return true;
      const placement = resolvePlacement(attrs, effectivePlacement);
      return placement === "left-text-right" || placement === "right-text-left";
    }, node => node.type === "columns" || node.type === "section");
}

function textHasLineBox(node: ProseMirrorNode): boolean {
  return anyNode(node.content ?? [], child =>
    child.type === "hardBreak"
    || (child.type === "text" && (
      /[^ \t\n\r\f]/u.test(child.text ?? "")
      || (Boolean(child.text) && child.marks?.some(mark => mark.type === "code") === true)
    )));
}

function headingFlowAttrs(
  node: ProseMirrorNode,
  kind: "heading" | "paragraph",
  allowed: boolean,
): Record<string, string> {
  return allowed ? { "data-heading-flow": textHasLineBox(node) ? kind : "empty" } : {};
}

function headingNeighborAttrs(kind: string, allowed: boolean): Record<string, string> {
  return allowed ? { "data-heading-flow-neighbor": kind } : {};
}

function renderNodes(
  nodes: readonly ProseMirrorNode[],
  options: RenderOptionsWithLayout,
  placement: RenderPlacement,
): string {
  const headingFlow = placement !== "nested" && options.headingSpacingAllowed?.(nodes) === true;
  let imageRunEnd = 0;
  let groupColumns: number | undefined;
  const wrapBlock = placement === "root" ? options.wrapRootBlock : undefined;
  const imageColumns = (count: number) =>
    count > 1
      ? Math.min(count, normalizeTiptapImageMaxImagesPerRow(options.imageDefaults?.maxImagesPerRow))
      : undefined;
  let imageRunStart = 0;
  let imageRunHtml = "";
  return nodes.map((node, index) => {
    const isImage = node.type === "taprootImage";
    if (isImage && index >= imageRunEnd) {
      imageRunStart = index;
      imageRunEnd = index + 1;
      while (imageRunEnd < nodes.length && nodes[imageRunEnd].type === "taprootImage") imageRunEnd++;
      groupColumns = imageColumns(imageRunEnd - index);
    }
    const html = renderNode(node, options, placement, false, isImage ? groupColumns : undefined, headingFlow);
    options.onRenderedNode?.(node, html);
    if (!wrapBlock) return html;
    if (!isImage) return wrapBlock([node], html);
    imageRunHtml += html;
    if (index + 1 < imageRunEnd) return "";
    const wrapped = wrapBlock(nodes.slice(imageRunStart, imageRunEnd), imageRunHtml);
    imageRunHtml = "";
    return wrapped;
  }).join("");
}

function renderFreeFormRootNodes(
  nodes: readonly ProseMirrorNode[],
  options: RenderOptionsWithLayout,
): string {
  const rendered: string[] = [];
  let flow: ProseMirrorNode[] = [];
  let compactFollowing = false;
  const flushFlow = () => {
    if (flow.length === 0) return;
    rendered.push(renderSection(flow, {}, "implicit", options, "root", compactFollowing));
    compactFollowing = false;
    flow = [];
  };

  for (const node of nodes) {
    if (node.type === freeFormSectionRegistry.section.nodeType || isRootBandComponent(node)) {
      flushFlow();
      rendered.push(renderNode(node, options, "root", compactFollowing));
      compactFollowing = joinsFollowingSection(node);
      continue;
    }
    flow.push(node);
  }
  flushFlow();
  return rendered.join("");
}

function joinsFollowingSection(node: ProseMirrorNode): boolean {
  if (node.type === "section") {
    return node.attrs?.contentPadding === "none" && node.content?.length === 1
      && joinsFollowingSection(node.content[0]);
  }
  if (node.type !== "componentBlock" || node.attrs?.componentType !== "image-banner") return false;
  try {
    const data = JSON.parse(stringAttr(node.attrs?.componentData) ?? "{}");
    return data?.followingSpacing === "compact";
  } catch {
    return false;
  }
}

function isRootBandComponent(node: ProseMirrorNode): boolean {
  if (node.type !== "componentBlock") return false;
  const componentType = stringAttr(node.attrs?.componentType);
  if (!componentType || !Object.prototype.hasOwnProperty.call(freeFormSectionRegistry.components, componentType)) {
    return false;
  }
  return freeFormSectionRegistry.components[componentType as keyof typeof freeFormSectionRegistry.components]
    .rootPlacement === "root-band";
}

function renderNode(
  node: ProseMirrorNode,
  options: RenderOptionsWithLayout,
  placement: RenderPlacement,
  compactFollowing = false,
  groupColumns?: number,
  headingFlow = false,
): string {
  switch (node.type) {
    case "doc":
      return renderNodes(node.content ?? [], options, "nested");
    case "paragraph":
      return renderElement(
        "p",
        withProseMeasure(
          { ...textBlockAttrs(node.attrs), ...headingFlowAttrs(node, "paragraph", headingFlow) },
          node.type,
          options,
        ),
        renderInlineNodes(node.content ?? [], options),
      );
    case "text":
      return renderTextNode(node, options);
    case "hardBreak":
      return "<br>";
    case "heading":
      return renderHeading(node, options, headingFlow);
    case "bulletList":
      return renderElement(
        "ul",
        withProseMeasure(headingNeighborAttrs("list", headingFlow), node.type, options),
        renderNodes(node.content ?? [], options, "nested"),
      );
    case "orderedList":
      return renderElement(
        "ol",
        withProseMeasure(headingNeighborAttrs("list", headingFlow), node.type, options),
        renderNodes(node.content ?? [], options, "nested"),
      );
    case "listItem":
      return renderElement("li", {}, renderNodes(node.content ?? [], options, "nested"));
    case "blockquote":
      return renderBlockquote(node, options, headingFlow);
    case "codeBlock":
      return renderCodeBlock(node, options, headingFlow);
    case "horizontalRule":
      return renderRule(options, headingFlow);
    case "table":
      return placement === "root" || placement === "section" || placement === "column"
        ? renderTable(node, options)
        : "";
    case "taprootImage":
      return options.nodeRenderers?.taprootImage?.(node, {
        groupColumns,
        fullWidth: options.fullWidthImages === true,
        root: placement === "root",
      })
        ?? renderTaprootImage(node, options);
    case "inlineFacts":
      return renderInlineFacts(node, options, placement);
    case "componentBlock":
      return options.nodeRenderers?.componentBlock?.(node, headingFlow) ?? renderComponentBlock(node, headingFlow);
    case "integrationPlacement":
      return renderIntegrationPlacement(node, options);
    case "columns":
      return placement === "section" ? renderColumns(node, options) : "";
    case "column":
      return "";
    case "section":
      return renderExplicitSection(node, options, placement, compactFollowing);
    case "integrationFragment":
      // Root only: a fragment nested in a section, list or quote is not one
      // adoption wrote, so it renders nothing whatever hook is supplied.
      return placement === "root" ? options.nodeRenderers?.integrationFragment?.(node) ?? "" : "";
    default:
      return renderNodes(node.content ?? [], options, "nested");
  }
}

function renderRule({ ruleMarker: marker, designSample }: RenderOptionsWithLayout, headingFlow: boolean): string {
  return `<hr${
    serializeAttributes({
      ...headingNeighborAttrs("rule", headingFlow),
      ...(designSample ? { [designSample.divider]: true } : {}),
      ...(marker ? { "data-taproot-rule": true, "data-paint": marker } : {}),
    })
  }>`;
}

function renderIntegrationPlacement(node: ProseMirrorNode, options: RenderProseMirrorOptions): string {
  const placementId = stringAttr(node.attrs?.placementId);
  const installationId = stringAttr(node.attrs?.installationId);
  const componentId = stringAttr(node.attrs?.componentId);
  const selected = options.integrationPlacements?.find((item) =>
    item.placementId === placementId && item.installationId === installationId && item.componentId === componentId
  );
  if (!selected || selected.status === "removed" || selected.status === "deleted") {
    return options.integrationPreview && !selected
      ? "<p role=\"status\">Save this page to request content from the integration.</p>"
      : "";
  }
  if (!selected.fragmentRevision || !selected.html) {
    return options.integrationPreview && !selected.frozen
      ? "<p role=\"status\">Content pending from the integration.</p>"
      : "";
  }
  return renderElement("taproot-integration-placement", {
    "data-placement-id": selected.placementId,
    "data-component": selected.componentId,
  }, selected.html);
}

function isInlineCodeText(node: ProseMirrorNode): boolean {
  return node.type === "text" && Boolean(node.text) && node.marks?.some(mark => mark.type === "code") === true;
}

function inlineCodePunctuation(left: ProseMirrorNode, right?: ProseMirrorNode): string {
  if (!isInlineCodeText(left)) return "";
  if (right?.type !== "text" || right.marks?.some(mark => mark.type === "code" || mark.type === "link")) return "";
  return right.text?.match(/^[.,:)?!;]+/u)?.[0] ?? "";
}

function renderInlineNodes(nodes: readonly ProseMirrorNode[], options: RenderOptionsWithLayout): string {
  if (!options.keepInlineCodePunctuation) return renderNodes(nodes, options, "nested");
  const html: string[] = [];
  let consumed = 0;
  for (const [index, node] of nodes.entries()) {
    const next = nodes[index + 1];
    const punctuation = inlineCodePunctuation(node, next);
    if (punctuation && next) {
      const code = renderTextNode(node, options);
      const suffix = renderTextNode({ ...next, text: punctuation }, options);
      html.push(`<span class="taproot-inline-code-phrase"><span>${code}</span><span>${suffix}</span></span>`);
      consumed = punctuation.length;
    } else if (consumed > 0) {
      const remaining = (node.text ?? "").slice(consumed);
      if (remaining) html.push(renderTextNode({ ...node, text: remaining }, options));
      consumed = 0;
    } else {
      html.push(renderNode(node, options, "nested"));
    }
  }
  return html.join("");
}

function renderTextNode(node: ProseMirrorNode, options: RenderProseMirrorOptions): string {
  let rendered = escapeHtml(node.text ?? "");
  for (const mark of node.marks ?? []) {
    rendered = wrapMark(rendered, mark, options);
  }
  return rendered;
}

function wrapMark(html: string, mark: ProseMirrorMark, options: RenderProseMirrorOptions): string {
  switch (mark.type) {
    case "bold":
      return `<strong>${html}</strong>`;
    case "italic":
      return `<em>${html}</em>`;
    case "underline":
      return `<u>${html}</u>`;
    case "strike":
      return `<s>${html}</s>`;
    case "code":
      return `<code>${html}</code>`;
    case "link":
      return renderLinkMark(html, mark, options);
    default:
      return html;
  }
}

function renderLinkMark(html: string, mark: ProseMirrorMark, options: RenderProseMirrorOptions): string {
  const href = stringAttr(mark.attrs?.href);
  if (!href || !isSafeUrl(href)) return html;
  return renderLink(href, mark.attrs, html, options);
}

function renderHeading(node: ProseMirrorNode, options: RenderOptionsWithLayout, headingFlow: boolean): string {
  const rawLevel = numberAttr(node.attrs?.level) ?? 1;
  const authored = Math.min(4, Math.max(1, Math.trunc(rawLevel)));
  const level = Math.min(6, Math.max(1, options.headingLevel?.(authored) ?? authored));
  return renderElement(
    `h${level}`,
    withProseMeasure(
      { ...textBlockAttrs(node.attrs), ...headingFlowAttrs(node, "heading", headingFlow) },
      node.type,
      options,
    ),
    renderInlineNodes(node.content ?? [], options),
  );
}

function renderBlockquote(node: ProseMirrorNode, options: RenderOptionsWithLayout, headingFlow: boolean): string {
  const metadata = readBlockquoteMetadata(node.attrs) ?? {};
  const parts = blockquoteCaptionParts(metadata);
  const paint = options.surfacePaint?.("callout", node.attrs, false);
  const body = renderNodes(node.content ?? [], { ...options, freeFormSections: false }, "nested");
  const quoteAttributes = withProseMeasure({
    ...(metadata.cite ? { cite: metadata.cite } : {}),
    ...headingNeighborAttrs("quote", headingFlow),
  }, node.type, options);
  const quote = renderElement(
    "blockquote",
    paintedRichTextAttrs(quoteAttributes, paint),
    quoteBody(body, paint),
  );
  if (parts.length === 0) return quote;
  const caption = parts.map(part => {
    const text = escapeHtml(part.text);
    const content = part.href ? renderLink(part.href, undefined, text, options) : text;
    return part.kind === "title" ? renderElement("cite", {}, content) : content;
  }).join("");
  return renderElement("figure", {
    "data-taproot-quote": "",
    "data-attribution": metadata.attribution,
    "data-source-title": metadata.sourceTitle,
  }, quote + renderElement("figcaption", {}, caption));
}

function quoteBody(body: string, paint?: RichTextSurfacePaint): string {
  return sectionTexture(paint) + body;
}

function paintedRichTextAttrs(attrs: Record<string, string | undefined>, paint?: RichTextSurfacePaint) {
  if (!paint) return attrs;
  return {
    ...attrs,
    ...paint.attributes,
    ...(paint.edgeToEdge ? { "data-compact-panel-edge": "" } : {}),
    style: [attrs.style, ...paint.styles].filter(Boolean).join("; ") || undefined,
  };
}

function codeElementAttributes(language: string | undefined, scrollRegion: boolean | undefined) {
  return {
    // A name with a space in it would add a second class of the author's choosing.
    ...(language && !/\s/u.test(language.trim()) ? { class: `language-${language.trim()}` } : {}),
    ...(scrollRegion ? { role: "region", "aria-label": "Code block", tabindex: "0" } : {}),
  };
}

function renderCodeBlock(node: ProseMirrorNode, options: RenderProseMirrorOptions, headingFlow: boolean): string {
  const language = stringAttr(node.attrs?.language);
  const attrs = codeElementAttributes(language, options.codeScrollRegion);
  const text = (node.content ?? [])
    .map((child) => child.text ?? "")
    .join("");
  const preAttributes = withProseMeasure(
    headingNeighborAttrs("code", headingFlow),
    node.type,
    options,
  );
  // A browser reads a bare carriage return as a line feed, which would change the code a reader copies.
  const content = (options.nodeRenderers?.codeBlockContent?.(text, language) ?? escapeHtml(text)).replaceAll("\r", "&#13;");
  return `<pre${serializeAttributes(preAttributes)}><code${serializeAttributes(attrs)}>${content}</code>${
    options.nodeRenderers?.codeBlockDecoration?.(node) ?? ""
  }</pre>`;
}

type NormalizedTable = {
  caption?: string;
  headerCells: string[];
  // The plain text of each header cell, shown as the label of its column in card layout.
  headerLabels: string[];
  dataRows: string[][];
};

/**
 * Render the closed table contract only after re-checking its complete shape.
 * Publish readiness provides detailed diagnostics; display-only callers can
 * also receive stored JSON directly, so the renderer's safe failure is to
 * omit one malformed table rather than reinterpret arbitrary blocks as cells.
 */
function renderTable(node: ProseMirrorNode, options: RenderProseMirrorOptions): string {
  const table = normalizeTable(node, options);
  if (!table) return "";

  const headerRow = renderElement(
    "tr",
    { role: "row" },
    table.headerCells.map((cell) => renderElement("th", { scope: "col", role: "columnheader" }, cell)).join(""),
  );
  const header = renderElement("thead", { role: "rowgroup" }, headerRow);
  // Card layout shows each column's header text above its value. Explicit roles keep the table
  // semantics in browsers that drop them when the display of table elements changes.
  const body = renderElement(
    "tbody",
    { role: "rowgroup" },
    table.dataRows.map((row) =>
      renderElement(
        "tr",
        { role: "row" },
        row.map((cell) => renderElement("td", { role: "cell" }, cell)).join(""),
      )
    ).join(""),
  );
  const caption = table.caption === undefined
    ? ""
    : renderElement("caption", {}, escapeHtml(table.caption));
  const accessibleLabel = table.caption === undefined
    ? "Scrollable table"
    : `Scrollable table: ${table.caption}`;

  return renderElement(
    "div",
    withProseMeasure(
      {
        class: "taproot-table-scroll",
        "data-taproot-table": "",
        // A header link stays visible above the cards, so the runtime and CSS keep that row (TR01460).
        ...(table.headerCells.some((cell) => cell.includes("<a ")) ? { "data-header-links": "" } : {}),
        role: "region",
        tabindex: "0",
        "aria-label": accessibleLabel,
      },
      node.type,
      options,
    ),
    renderElement("table", { role: "table", style: tableLabelStyle(table.headerLabels) }, `${caption}${header}${body}`),
  );
}

// Each column's card label is stored once per table, as a CSS string the card rules read by
// column, so a long header is not repeated in every cell (TR01460).
function tableLabelStyle(labels: readonly string[]): string {
  return labels.map((label, index) => `--taproot-table-label-${index + 1}: "${escapeCssString(label)}"`).join("; ");
}

function normalizeTable(node: ProseMirrorNode, options: RenderProseMirrorOptions): NormalizedTable | undefined {
  const definition = freeFormSectionRegistry.table;
  if (!hasOnlySerializedKeys(node, ["type", "attrs", "content"])) return undefined;
  const attrs = node.attrs;
  if (attrs !== undefined && attrs !== null && (!isRecord(attrs) || !hasOnlyKeys(attrs, ["caption"]))) {
    return undefined;
  }

  const captionValue = attrs && hasOwn(attrs, "caption") ? attrs.caption : undefined;
  if (
    captionValue !== undefined
    && captionValue !== null
    && (
      typeof captionValue !== "string"
      || captionValue.trim() === ""
      || countUnicodeScalars(captionValue) < definition.attrs.caption.minScalars
      || countUnicodeScalars(captionValue) > definition.attrs.caption.maxScalars
    )
  ) return undefined;

  if (!Array.isArray(node.content)) return undefined;
  const minimumRows = definition.rows.header + definition.rows.minData;
  const maximumRows = definition.rows.header + definition.rows.maxData;
  if (node.content.length < minimumRows || node.content.length > maximumRows) return undefined;

  const [headerRow, ...dataRows] = node.content;
  if (
    !isRecord(headerRow)
    || !hasOnlySerializedKeys(headerRow, ["type", "attrs", "content"])
    || headerRow.type !== definition.nodeTypes.row
    || !hasNoAttrs(headerRow)
  ) {
    return undefined;
  }
  if (!Array.isArray(headerRow.content)) return undefined;
  const columnCount = headerRow.content.length;
  if (columnCount < definition.columns.min || columnCount > definition.columns.max) {
    return undefined;
  }

  const header = normalizeTableRow(headerRow, definition.nodeTypes.header, true, options);
  if (!header) return undefined;
  const normalizedDataRows: string[][] = [];
  for (const row of dataRows) {
    if (
      !isRecord(row)
      || !hasOnlySerializedKeys(row, ["type", "attrs", "content"])
      || row.type !== definition.nodeTypes.row
      || !hasNoAttrs(row)
      || !Array.isArray(row.content)
      || row.content.length !== columnCount
    ) return undefined;
    const normalized = normalizeTableRow(row, definition.nodeTypes.cell, false, options);
    if (!normalized) return undefined;
    normalizedDataRows.push(normalized.cells);
  }

  return {
    ...(typeof captionValue === "string" ? { caption: captionValue } : {}),
    headerCells: header.cells,
    headerLabels: header.labels,
    dataRows: normalizedDataRows,
  };
}

function normalizeTableRow(
  row: ProseMirrorNode,
  expectedCellType: string,
  header: boolean,
  options: RenderProseMirrorOptions,
): { cells: string[]; labels: string[] } | undefined {
  if (!Array.isArray(row.content)) return undefined;
  const cells: string[] = [];
  const labels: string[] = [];
  for (const cell of row.content) {
    if (
      !isRecord(cell)
      || !hasOnlySerializedKeys(cell, ["type", "attrs", "content"])
      || cell.type !== expectedCellType
      || !hasNoAttrs(cell)
    ) return undefined;
    const normalized = normalizeTableCell(cell, options, header);
    if (!normalized) return undefined;
    if (header && freeFormSectionRegistry.table.cells.headerNonWhitespace && normalized.text.trim() === "") {
      return undefined;
    }
    cells.push(normalized.html);
    // Only header cells name a column, so only they pay for the card label.
    if (header) labels.push(cardLabel(normalized.label));
  }
  return { cells, labels };
}

function normalizeTableCell(
  cell: ProseMirrorNode,
  options: RenderProseMirrorOptions,
  header: boolean,
): { html: string; text: string; label: string } | undefined {
  const paragraphs = cell.content;
  const paragraph = paragraphs?.[0];
  if (
    !Array.isArray(paragraphs)
    || paragraphs.length !== freeFormSectionRegistry.table.cells.paragraphs
    || !isRecord(paragraph)
    || !hasOnlySerializedKeys(paragraph, ["type", "attrs", "content"])
    || paragraph.type !== "paragraph"
    || (!freeFormSectionRegistry.table.cells.paragraphAttrs && !hasNoAttrs(paragraph))
  ) return undefined;

  const inlineContent = paragraph.content;
  if (inlineContent !== undefined && inlineContent !== null && !Array.isArray(inlineContent)) return undefined;
  const inlineNodes = inlineContent ?? [];
  const allowedInlineNodes = freeFormSectionRegistry.table.cells.inlineNodes as readonly string[];
  const allowedMarks = freeFormSectionRegistry.table.cells.marks as readonly string[];
  let text = "";
  let label = "";
  const html: string[] = [];
  for (const inlineNode of inlineNodes) {
    if (!isRecord(inlineNode) || !allowedInlineNodes.includes(inlineNode.type)) return undefined;
    if (!validTableMarks(inlineNode.marks, allowedMarks)) return undefined;
    if (inlineNode.type === "text") {
      if (
        !hasOnlySerializedKeys(inlineNode, ["type", "attrs", "marks", "text"])
        || !hasNoAttrs(inlineNode)
        || typeof inlineNode.text !== "string"
        || inlineNode.text === ""
      ) return undefined;
      text += inlineNode.text;
      if (header) label += inlineNode.text;
      html.push(renderTextNode(inlineNode, options));
    } else if (inlineNode.type === "hardBreak") {
      if (
        !hasOnlySerializedKeys(inlineNode, ["type", "attrs", "marks"])
        || !hasNoAttrs(inlineNode)
      ) return undefined;
      if (header) label += " ";
      html.push("<br>");
    }
  }
  if (countUnicodeScalars(text) > freeFormSectionRegistry.table.cells.maxTextScalars) {
    return undefined;
  }
  return { html: html.join(""), text, label };
}

// A card label only needs a short column name, and the cap keeps the per-table label style small
// (TR01460).
const CARD_LABEL_MAX_SCALARS = 80;

function cardLabel(text: string): string {
  const scalars = Array.from(text.replace(/\s+/gu, " ").trim());
  if (scalars.length <= CARD_LABEL_MAX_SCALARS) return scalars.join("");
  return `${scalars.slice(0, CARD_LABEL_MAX_SCALARS - 1).join("").trimEnd()}\u2026`;
}

const TABLE_LINK_ATTRS = ["href", "target", "rel", "class", "title"] as const;

function validTableMarks(marks: unknown, allowedMarks: readonly string[]): boolean {
  if (marks === undefined || marks === null) return true;
  if (!Array.isArray(marks)) return false;
  const seen = new Set<string>();
  for (const mark of marks) {
    const markType = isRecord(mark) ? stringAttr(mark.type) : undefined;
    if (
      !isRecord(mark)
      || !hasOnlySerializedKeys(mark, ["type", "attrs"])
      || !markType
      || !allowedMarks.includes(markType)
      || seen.has(markType)
    ) return false;
    seen.add(markType);
    const attrs = mark.attrs;
    if (markType !== "link") {
      if (attrs !== undefined && attrs !== null && (!isRecord(attrs) || Object.keys(attrs).length > 0)) return false;
      continue;
    }
    if (!isRecord(attrs) || typeof attrs.href !== "string" || attrs.href === "") return false;
    if (!hasOnlyKeys(attrs, TABLE_LINK_ATTRS)) return false;
    if (
      TABLE_LINK_ATTRS.slice(1).some((key) =>
        attrs[key] !== undefined && attrs[key] !== null && typeof attrs[key] !== "string"
      )
    ) return false;
  }
  return true;
}

function hasOnlySerializedKeys(value: object, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function hasNoAttrs(node: ProseMirrorNode): boolean {
  return node.attrs === undefined || node.attrs === null
    || (isRecord(node.attrs) && Object.keys(node.attrs).length === 0);
}

function countUnicodeScalars(value: string): number {
  return [...value].length;
}

type NormalizedInlineFact = {
  value: string;
  label?: string;
  url?: string;
};

/**
 * The row is a list, not a description list: a fact whose value names itself
 * carries no label, and `dl` has no valid shape for a `dd` without a `dt`.
 * Source order matches the visual order: value, then label. The list roles
 * are explicit because `list-style: none` makes WebKit drop them, and the
 * label is separated from the value by a space: search indexers take adjacent
 * inline elements as one word, and a whitespace-only anonymous flex item is
 * not rendered, so the row looks the same.
 */
function renderInlineFacts(
  node: ProseMirrorNode,
  options: RenderProseMirrorOptions,
  placement: RenderPlacement,
): string {
  if (placement !== "root" && placement !== "section" && placement !== "column") return "";
  const facts = normalizeInlineFacts(node);
  if (!facts) return "";
  const items = facts.map((fact) => {
    const value = fact.url
      ? renderLink(fact.url, {}, escapeHtml(fact.value), options)
      : escapeHtml(fact.value);
    const label = fact.label === undefined
      ? ""
      : ` ${renderElement("span", { class: "taproot-inline-fact__label" }, escapeHtml(fact.label))}`;
    return renderElement(
      "li",
      { class: "taproot-inline-fact", role: "listitem" },
      `${renderElement("span", { class: "taproot-inline-fact__value" }, value)}${label}`,
    );
  }).join("");
  return renderElement(
    "ul",
    withProseMeasure({ class: "taproot-inline-facts", role: "list" }, node.type, options),
    items,
  );
}

function normalizeInlineFacts(node: ProseMirrorNode): NormalizedInlineFact[] | undefined {
  const definition = freeFormSectionRegistry.inlineFacts.attrs.items;
  if (
    !hasOnlySerializedKeys(node, ["type", "attrs"])
    || !isRecord(node.attrs)
    || !hasOnlyKeys(node.attrs, ["items"])
    || !hasOwn(node.attrs, "items")
    || !Array.isArray(node.attrs.items)
    || node.attrs.items.length < definition.minItems
    || node.attrs.items.length > definition.maxItems
  ) return undefined;

  const fieldKeys = Object.keys(definition.fields);
  const facts: NormalizedInlineFact[] = [];
  for (const value of node.attrs.items) {
    if (!isRecord(value) || !hasOnlyKeys(value, fieldKeys)) return undefined;
    const factValue = stringAttr(value.value);
    if (
      !factValue
      || factValue.trim() === ""
      || countUnicodeScalars(factValue) > definition.fields.value.maxScalars
    ) return undefined;
    // An omitted or null label is the standalone fact; an empty string is a
    // half-authored one and still fails the row closed.
    const label = value.label === undefined || value.label === null ? undefined : stringAttr(value.label);
    if (
      value.label !== undefined && value.label !== null
      && (!label || label.trim() === "" || countUnicodeScalars(label) > definition.fields.label.maxScalars)
    ) return undefined;
    const url = value.url === undefined || value.url === null ? undefined : stringAttr(value.url);
    if (value.url !== undefined && value.url !== null && (!url || !isSafeUrl(url))) return undefined;
    facts.push({ value: factValue, label, url });
  }
  return facts;
}

function renderColumns(node: ProseMirrorNode, options: RenderOptionsWithLayout): string {
  const attrs = columnsAttributes(node);
  const regions = node.content;
  if (
    !attrs || !regions || regions.length !== attrs.count
    || regions.some(region =>
      region.type !== "column" || !region.content?.length || region.content.some(block => !isColumnEligibleBlock(block))
    )
  ) return "";
  return renderElement(
    "esp-columns",
    {
      "data-taproot-columns": true,
      ratio: attrs.ratio === "equal" ? undefined : attrs.ratio,
    },
    regions.map(region =>
      renderElement("div", { "data-taproot-column": true }, renderNodes(region.content ?? [], options, "column"))
    ).join(""),
  );
}

function isReadingProseSection(
  options: RenderProseMirrorOptions,
  padding: string,
  surface: string,
  context: string | undefined,
  hasBackground: boolean,
): boolean {
  return options.readingProse === true && padding === "standard" && surface === "none" && !context && !hasBackground;
}

function renderExplicitSection(
  node: ProseMirrorNode,
  options: RenderOptionsWithLayout,
  placement: RenderPlacement,
  compactFollowing: boolean,
): string {
  const section = renderSection(
    node.content ?? [],
    node.attrs ?? {},
    "explicit",
    { ...options, freeFormSections: true },
    placement === "root" ? "section" : "nested",
    compactFollowing,
    placement === "root" && options.articleEnd,
  );
  // Embedded sections keep their own layout without wrapping adjacent article text.
  return options.freeFormSections ? section : renderElement("div", { class: "taproot-reusable-section" }, section);
}

function renderSection(
  nodes: readonly ProseMirrorNode[],
  attrs: Record<string, JsonValue | undefined>,
  kind: "explicit" | "implicit",
  options: RenderProseMirrorOptions,
  contentPlacement: RenderPlacement,
  compactFollowing = false,
  articleEnd = false,
): string {
  const definitions = freeFormSectionRegistry.section.attrs;
  const contentPadding = attrs.contentPadding === "none" ? "none" : definitions.contentPadding.default;
  const { surface, entrance, entranceStagger, context } = sectionPresentation(kind, attrs);
  const paint = explicitSurfacePaint(kind, surface, options, attrs, articleEnd);
  const sectionStyleParts: string[] = [];
  const borderWidth = attrs.borderBlockStartWidth;
  if (
    kind === "explicit"
    && !ownsSurfaceBorder(paint)
    && isBoundedNumber(
      borderWidth,
      definitions.borderBlockStartWidth.minimum,
      definitions.borderBlockStartWidth.maximum,
    )
    && Number.isInteger(borderWidth)
    && borderWidth > 0
  ) {
    sectionStyleParts.push(`border-block-start: ${borderWidth}px solid var(--esp-color-border)`);
  }
  if (contentPadding === "none") {
    sectionStyleParts.push(
      "--esp-section-max-width: none",
      "--esp-section-padding-inline: 0",
      "--esp-section-padding-block: 0",
    );
  } else {
    // The inset sits inside the well while the band retains its block padding (TR01395).
    sectionStyleParts.push("--esp-section-padding-inline: 0", "--esp-section-padding-block: var(--esp-size-padding)");
  }

  // Espalier paints the decoration plane only on a section carrying the
  // `decoration` attribute, so the hooks and the attribute travel together.
  const decorationStyle = kind === "explicit" ? normalizedSectionDecorationStyle(attrs.decoration) : undefined;
  if (decorationStyle) sectionStyleParts.push(...decorationStyle);
  const background = kind === "explicit" ? normalizeSectionBackground(attrs.background) : undefined;
  const backgroundPicture = background
    ? renderSectionBackgroundPicture(background, options.claimSectionBackgroundImage?.() === true)
    : "";
  if (background) {
    sectionStyleParts.push(
      `--esp-section-background: color-mix(in oklab, var(--esp-color-background) ${background.scrimOpacityPercent}%, transparent)`,
    );
  } else if (!context) {
    // A section with no theme context lets the page background show through; Espalier would paint the
    // plain page colour over a page background image. (A photo background's scrim above replaces it.)
    sectionStyleParts.push("--esp-section-background: transparent");
  }
  const sectionStyle = sectionStyleParts.length > 0 ? sectionStyleParts.join("; ") : undefined;
  const inset = "var(--taproot-content-inset, var(--esp-size-small-to-normal))";
  const content = renderElement(
    "div",
    {
      "data-section-content": true,
      "data-reading-prose-section": isReadingProseSection(
        options,
        contentPadding,
        surface,
        context,
        Boolean(background),
      ),
      style: contentPadding !== "none" && surface === "none" ? `padding-inline: ${inset}` : undefined,
    },
    renderNodes(nodes, { ...options, fullWidthImages: contentPadding === "none" }, contentPlacement),
  );
  const surfaced = surface === "none"
    ? content
    : renderElement(
      "esp-box",
      raisedSectionAttrs(surface, contentPadding, inset, paint),
      sectionTexture(paint) + content,
    );
  const section = renderElement(
    "esp-section",
    {
      "data-taproot-section": kind,
      "data-content-padding": contentPadding,
      "data-following-spacing": compactFollowing && contentPadding === "standard" ? "compact" : undefined,
      "data-surface": surface,
      "data-entrance": entrance,
      "data-entrance-stagger": entranceStagger,
      context,
      decoration: decorationStyle ? true : undefined,
      ...paintedRichTextAttrs({ style: sectionStyle }, surface === "none" ? paint : undefined),
    },
    (surface === "none" ? sectionTexture(paint) : "") + surfaced,
  );
  if (!background) return section;

  return renderElement(
    "div",
    {
      "data-taproot-section-background": true,
      style:
        `--taproot-section-focus: ${background.focus}; --taproot-section-portrait-focus: ${background.portraitFocus}`,
    },
    `${backgroundPicture}${section}`,
  );
}

function sectionPresentation(kind: "explicit" | "implicit", attrs: NonNullable<ProseMirrorNode["attrs"]>) {
  const definitions = freeFormSectionRegistry.section.attrs;
  const surface = attrs.surface === "raised" || attrs.surface === "elevated" ? attrs.surface : definitions.surface.default;
  return {
    surface,
    entrance: sectionEnum(attrs.entrance, definitions.entrance),
    entranceStagger: sectionEnum(attrs.entranceStagger, definitions.entranceStagger),
    context: kind === "explicit" ? sectionThemeContext(stringAttr(attrs.context)) : undefined,
  };
}

function sectionEnum(value: JsonValue | undefined, definition: { values: string[]; default: string }): string {
  return typeof value === "string" && definition.values.includes(value) ? value : definition.default;
}

function sectionThemeContext(value: string | undefined) {
  return value && countUnicodeScalars(value) <= freeFormSectionRegistry.section.attrs.context.maximumLength
      && SECTION_CONTEXT_PATTERN.test(value) ? value : undefined;
}

function sectionTexture(paint?: RichTextSurfacePaint): string {
  return paint?.texture ?? "";
}

function raisedSectionAttrs(surface: string, padding: string, inset: string, paint?: RichTextSurfacePaint) {
  return {
    "data-surface": surface,
    transparent: Boolean(paint),
    "data-surface-box-fill": Boolean(paint),
    ...paintedRichTextAttrs({ style: raisedSectionStyle(surface, padding, inset, paint) }, paint),
  };
}

function explicitSurfacePaint(
  kind: "explicit" | "implicit",
  surface: string,
  options: RenderProseMirrorOptions,
  attrs: ProseMirrorNode["attrs"],
  articleEnd: boolean,
) {
  if (kind === "explicit") {
    const type = surface === "raised" || surface === "elevated" ? surface : "section";
    return options.surfacePaint?.(type, attrs, articleEnd);
  }
  return undefined;
}

function ownsSurfaceBorder(paint: RichTextSurfacePaint | undefined): boolean {
  return paint?.attributes["data-surface-edges"]?.split(" ").includes("border") === true;
}

function raisedSectionStyle(surface: string, padding: string, inset: string, paint: RichTextSurfacePaint | undefined) {
  const margin = paint ? `var(--taproot-surface-raised-margin, ${inset})` : inset;
  return [
    padding !== "none" ? `margin-inline: ${margin}` : undefined,
    surface === "elevated" && !paint
      ? "--esp-color-box-background: var(--esp-color-layer-2); --esp-box-shadow: var(--esp-shadow-2)"
      : undefined,
  ].filter(Boolean).join("; ") || undefined;
}

type NormalizedSectionImage = {
  imageId: string;
  src: string;
  urls: Array<{ minWidth: number; url: string }>;
  width?: number;
  height?: number;
  alt?: string;
  descriptionMode?: string | null;
  defaultDescription?: string | null;
  descriptionRevision?: number | string | null;
};

type NormalizedSectionBackground = {
  image: NormalizedSectionImage;
  portraitImage?: NormalizedSectionImage;
  focus: string;
  portraitFocus: string;
  scrimOpacityPercent: number;
};

type SectionImageDefinition = {
  requiredKeys: readonly string[];
  optionalKeys: readonly string[];
  urls: {
    minItems: number;
    maxItems: number;
    fields: {
      minWidth: { minimum: number };
      type: { values: readonly string[] };
    };
  };
  srcMustMatchUrls: boolean;
};

function normalizeSectionBackground(value: unknown): NormalizedSectionBackground | undefined {
  if (!isRecord(value)) return undefined;
  const definition = freeFormSectionRegistry.section.attrs.background;
  const fields = definition.fields;
  if (!hasOnlyKeys(value, Object.keys(fields))) return undefined;

  const image = normalizeSectionImage(value.image, fields.image);
  if (!image) return undefined;
  const portraitImage = value.portraitImage === undefined || value.portraitImage === null
    ? undefined
    : normalizeSectionImage(value.portraitImage, fields.portraitImage);
  if (value.portraitImage !== undefined && value.portraitImage !== null && !portraitImage) return undefined;

  const focus = normalizeSectionFocus(value.focus, fields.focus);
  if (!focus) return undefined;
  const portraitFocus = value.portraitFocus === undefined || value.portraitFocus === null
    ? focus
    : normalizeSectionFocus(value.portraitFocus, fields.portraitFocus);
  if (!portraitFocus) return undefined;

  const scrimStrength = value.scrimStrength ?? fields.scrimStrength.default;
  if (typeof scrimStrength !== "string" || !fields.scrimStrength.values.includes(scrimStrength as never)) {
    return undefined;
  }
  const opacity = fields.scrimStrength.opacityByValue[
    scrimStrength as keyof typeof fields.scrimStrength.opacityByValue
  ];
  if (typeof opacity !== "number") return undefined;

  return {
    image,
    portraitImage,
    focus,
    portraitFocus,
    scrimOpacityPercent: Number((opacity * 100).toFixed(4)),
  };
}

function normalizeSectionImage(
  value: unknown,
  definition: SectionImageDefinition,
): NormalizedSectionImage | undefined {
  if (!isRecord(value)) return undefined;
  const keys = [...definition.requiredKeys, ...definition.optionalKeys];
  if (!hasOnlyKeys(value, keys) || definition.requiredKeys.some((key) => !hasOwn(value, key))) return undefined;
  if (!isCanonicalUuid(value.imageId)) return undefined;
  const src = stringAttr(value.src);
  if (!src || !isSafeSectionImageUrl(src)) return undefined;
  if (
    !Array.isArray(value.urls)
    || value.urls.length < definition.urls.minItems
    || value.urls.length > definition.urls.maxItems
  ) return undefined;
  const urls = value.urls.map((candidate) => normalizeSectionResponsiveUrl(candidate, definition.urls));
  if (urls.some((candidate) => !candidate)) return undefined;
  const candidates = (urls as Array<{ minWidth: number; url: string }>)
    .sort((left, right) => left.minWidth - right.minWidth);
  if (definition.srcMustMatchUrls && !candidates.some((candidate) => candidate.url === src)) return undefined;
  if (
    (hasOwn(value, "width") && !isPositiveInteger(value.width))
    || (hasOwn(value, "height") && !isPositiveInteger(value.height))
    || (hasOwn(value, "alt") && typeof value.alt !== "string")
  ) return undefined;
  if (imageDescriptionIssues(value).length > 0) return undefined;
  return {
    imageId: value.imageId as string,
    src,
    urls: candidates,
    width: isPositiveInteger(value.width) ? value.width : undefined,
    height: isPositiveInteger(value.height) ? value.height : undefined,
    alt: typeof value.alt === "string" ? value.alt : undefined,
    descriptionMode: value.descriptionMode as string | null | undefined,
    defaultDescription: value.defaultDescription as string | null | undefined,
    descriptionRevision: value.descriptionRevision as number | string | null | undefined,
  };
}

function normalizeSectionResponsiveUrl(
  value: unknown,
  definition: SectionImageDefinition["urls"],
): { minWidth: number; url: string } | undefined {
  if (!isRecord(value) || !hasOnlyKeys(value, Object.keys(definition.fields))) return undefined;
  if (
    !isPositiveInteger(value.minWidth)
    || value.minWidth < definition.fields.minWidth.minimum
    || typeof value.url !== "string"
    || !isSafeSectionImageUrl(value.url)
  ) {
    return undefined;
  }
  if (
    value.type !== undefined
    && (typeof value.type !== "string" || !definition.fields.type.values.includes(value.type))
  ) return undefined;
  return { minWidth: value.minWidth, url: value.url };
}

function normalizeSectionFocus(
  value: unknown,
  definition: {
    default: { x: number; y: number } | null;
    fields: {
      x: { default: number; minimum: number; maximum: number };
      y: { default: number; minimum: number; maximum: number };
    };
  },
): string | undefined {
  if (value === undefined || value === null) {
    if (!definition.default) return undefined;
    return `${definition.default.x * 100}% ${definition.default.y * 100}%`;
  }
  if (!isRecord(value) || !hasOnlyKeys(value, ["x", "y"])) return undefined;
  const x = value.x ?? definition.fields.x.default;
  const y = value.y ?? definition.fields.y.default;
  if (
    !isBoundedNumber(x, definition.fields.x.minimum, definition.fields.x.maximum)
    || !isBoundedNumber(y, definition.fields.y.minimum, definition.fields.y.maximum)
  ) return undefined;
  return `${x * 100}% ${y * 100}%`;
}

function renderSectionBackgroundPicture(background: NormalizedSectionBackground, hero: boolean): string {
  const portraitSource = background.portraitImage
    ? renderVoidElement("source", {
      media: "(max-width: 48rem)",
      srcset: sectionImageSrcset(background.portraitImage),
      sizes: "100vw",
      type: "image/webp",
    })
    : "";
  const image = renderVoidElement("img", {
    src: background.image.src,
    srcset: sectionImageSrcset(background.image),
    sizes: "100vw",
    width: background.image.width,
    height: background.image.height,
    alt: "",
    decoding: "async",
    loading: hero ? undefined : "lazy",
    fetchpriority: hero ? "high" : undefined,
  });
  return renderElement(
    "picture",
    {
      "data-taproot-section-background-picture": true,
      "data-taproot-section-background-alt": background.image.alt,
      "aria-hidden": "true",
    },
    `${portraitSource}${image}`,
  );
}

function sectionImageSrcset(image: NormalizedSectionImage): string {
  return image.urls.map((candidate) => `${candidate.url} ${candidate.minWidth}w`).join(", ");
}

type NormalizedSectionDecoration = {
  imageUrl: string;
  anchor: string;
  inlineOffsetPercent: number;
  blockOffsetPercent: number;
  size: string;
  repeat: string | undefined;
  opacity: number;
  tintToken: string;
};

function normalizedSectionDecorationStyle(value: unknown): string[] | undefined {
  const decoration = normalizeSectionDecoration(value);
  if (!decoration) return undefined;
  return [
    `--esp-section-decoration-image: url("${escapeCssString(decoration.imageUrl)}")`,
    `--esp-section-decoration-color: var(${decoration.tintToken})`,
    `--esp-section-decoration-position: ${
      decorationPosition(decoration.anchor, decoration.inlineOffsetPercent, decoration.blockOffsetPercent)
    }`,
    `--esp-section-decoration-size: ${decoration.size}`,
    // Espalier's default is no-repeat, so only a tiling decoration emits the hook (TR01416, TR01421).
    ...(decoration.repeat ? [`--esp-section-decoration-repeat: ${decoration.repeat}`] : []),
    `--esp-section-decoration-opacity: ${decoration.opacity}`,
  ];
}

/**
 * Re-check the document boundary before emitting inline CSS. Authoring and
 * readiness validation report the actionable diagnostic; the renderer's safe
 * failure is to omit every hook rather than partially paint an invalid or
 * attacker-controlled decoration.
 */
function normalizeSectionDecoration(value: unknown): NormalizedSectionDecoration | undefined {
  if (!isRecord(value)) return undefined;
  const fields = freeFormSectionRegistry.section.attrs.decoration.fields;
  if (!hasOnlyKeys(value, Object.keys(fields))) return undefined;

  const image = normalizeSectionImage(value.image, fields.image);
  if (!image) return undefined;

  const anchor = value.anchor ?? fields.anchor.default;
  const inlineOffsetPercent = value.inlineOffsetPercent ?? fields.inlineOffsetPercent.default;
  const blockOffsetPercent = value.blockOffsetPercent ?? fields.blockOffsetPercent.default;
  // TR01329: width and height sizes are exclusive. Read the raw keys, because
  // the width default is filled in below.
  if (value.inlineSizePercent !== undefined && value.blockSizePercent !== undefined) return undefined;
  if (
    value.repeat !== undefined
    && (typeof value.repeat !== "string" || !(fields.repeat.values as readonly string[]).includes(value.repeat))
  ) return undefined;
  const repeatKeyword = value.repeat as string | undefined;
  if (value.sizeMode !== undefined && (value.sizeMode !== "natural" || repeatKeyword === undefined)) return undefined;
  // Two-axis repeat has always used the image's natural size.
  const naturalSize = repeatKeyword === "repeat" || value.sizeMode === "natural";
  if (naturalSize && (value.inlineSizePercent !== undefined || value.blockSizePercent !== undefined)) return undefined;
  const blockSizePercent = value.blockSizePercent;
  const inlineSizePercent = value.inlineSizePercent ?? fields.inlineSizePercent.default;
  const opacity = value.opacity ?? fields.opacity.default;
  const tint = value.tint ?? fields.tint.default;
  if (typeof anchor !== "string" || !fields.anchor.values.includes(anchor as never)) return undefined;
  if (!isBoundedNumber(inlineOffsetPercent, fields.inlineOffsetPercent.minimum, fields.inlineOffsetPercent.maximum)) {
    return undefined;
  }
  if (!isBoundedNumber(blockOffsetPercent, fields.blockOffsetPercent.minimum, fields.blockOffsetPercent.maximum)) {
    return undefined;
  }
  // A tile has no size to check: it paints at the image's natural size.
  if (!naturalSize) {
    if (blockSizePercent !== undefined) {
      if (
        !isBoundedNumber(blockSizePercent, fields.blockSizePercent.minimum, fields.blockSizePercent.maximum)
        || !Number.isInteger(blockSizePercent)
      ) return undefined;
    } else if (
      !isBoundedNumber(inlineSizePercent, fields.inlineSizePercent.minimum, fields.inlineSizePercent.maximum)
      || !Number.isInteger(inlineSizePercent)
    ) return undefined;
  }
  if (!isBoundedNumber(opacity, fields.opacity.minimum, fields.opacity.maximum)) return undefined;
  if (typeof tint !== "string" || !fields.tint.values.includes(tint as never)) return undefined;
  const tintToken = fields.tint.tokenByValue[tint as keyof typeof fields.tint.tokenByValue];
  if (!tintToken) return undefined;

  return {
    imageUrl: image.src,
    anchor,
    inlineOffsetPercent,
    blockOffsetPercent,
    size: naturalSize
      ? "auto"
      : blockSizePercent !== undefined
      ? `auto ${blockSizePercent}%`
      : `${inlineSizePercent}% auto`,
    repeat: repeatKeyword,
    opacity,
    tintToken,
  };
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isCanonicalUuid(value: unknown): boolean {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isBoundedNumber(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function hasReferenceFields(type: unknown, data: Record<string, unknown>): boolean {
  const override = type === "form" && isFormWidth(data.width);
  return hasOnlyKeys(data, override ? ["reusableKey", "width"] : ["reusableKey"]);
}

/** Only a form reference can override the reusable block's width. */
export function reusableReferenceKey(type: unknown, source: unknown): string | undefined {
  if (!["cta", "form", "section"].some(kind => kind === type)) return;
  let data = source;
  if (typeof source === "string") {
    try {
      data = JSON.parse(source);
    } catch {
      return;
    }
  }
  if (!isRecord(data) || !hasReferenceFields(type, data)) return;
  const key = data.reusableKey;
  return typeof key === "string" && key.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(key) ? key : undefined;
}

export function componentRenderData(componentType: string, raw: unknown): string {
  if (typeof raw === "string") return raw || "{}";
  if (isRecord(raw) && (componentType === "cta" || reusableReferenceKey(componentType, raw))) {
    return JSON.stringify(raw);
  }
  return "{}";
}

function renderComponentBlock(node: ProseMirrorNode, headingFlow: boolean): string {
  const componentType = stringAttr(node.attrs?.componentType) || "placeholder";
  const componentData = componentRenderData(componentType, node.attrs?.componentData);
  return renderElement(
    "div",
    {
      "data-component-block": "",
      "data-heading-flow-component": headingFlow || undefined,
      "data-component-type": componentType,
      "data-component-data": componentData,
      class: "component-block",
    },
    `Component: ${escapeHtml(componentType)}`,
  );
}

export interface ResolvedTiptapImage {
  src: string;
  urls: Array<{ minWidth: number; url: string; type?: string }>;
  width: number;
  height: number;
  alt: string;
  imageId: string;
  preserveStoredSrc: boolean;
  extraAttributes: Record<string, string | number | undefined>;
}

export function resolveTiptapImage(
  node: ProseMirrorNode,
  imageDefaults: RenderProseMirrorOptions["imageDefaults"],
): ResolvedTiptapImage {
  const attrs = node.attrs ?? {};
  const crop = jsonAttr(attrs.crop);
  const resolved = resolveImagePresentation(attrs, imageDefaults);
  return {
    src: stringAttr(attrs.src) ?? "",
    urls: validResponsiveImageUrls(attrs.urls),
    width: numberAttr(attrs.width) ?? 0,
    height: numberAttr(attrs.height) ?? 0,
    alt: stringAttr(attrs.alt) ?? "",
    imageId: stringAttr(attrs.imageId) ?? "",
    preserveStoredSrc: Boolean(crop && crop !== "null"),
    extraAttributes: {
      ...(crop ? { "data-crop": crop } : {}),
      ...resolved,
    },
  };
}

function renderTaprootImage(node: ProseMirrorNode, options: RenderProseMirrorOptions): string {
  const image = resolveTiptapImage(node, options.imageDefaults);
  const imageAttrs: Record<string, string | number | boolean | null | undefined> = {
    "low-res": image.src,
    "original-width": image.width,
    "original-height": image.height,
    "data-image-id": image.imageId,
    caption: image.alt,
    ...image.extraAttributes,
  };
  const optionsHtml = image.urls
    .map((url) =>
      renderVoidElement("esp-image-option", {
        width: url.minWidth,
        url: url.url,
        type: url.type,
      })
    )
    .join("");
  return renderElement("esp-image", imageAttrs, optionsHtml);
}

function resolveImagePresentation(
  attrs: Record<string, JsonValue | undefined>,
  defaults: RenderProseMirrorOptions["imageDefaults"],
): Record<string, string | number | undefined> {
  const explicitMaxHeight = explicitImageMaxHeight(attrs.maxHeightVh);
  const maxHeightOverride = normalizeMaxHeightOverride(attrs.maxHeight);
  const borderWidthOverride = normalizeBorderWidthOverride(attrs.borderWidth);
  const placement = resolvePlacement(attrs, defaults?.placement);
  const placementAttrs = imagePresentationAttributesForPlacement(placement);
  const styleParts = mediaOverrideStyleParts({ maxHeight: maxHeightOverride, borderWidth: borderWidthOverride });
  return {
    "data-tiptap-image": normalizeTiptapImageMaxImagesPerRow(defaults?.maxImagesPerRow),
    // The page shell owns the inherited site default so HTML and structured
    // rich text share it. Serialize only an explicit legacy choice; this
    // includes 60vh when it intentionally overrides a taller site default.
    // An explicit CSS max height supersedes the legacy vh enum entirely.
    ...(maxHeightOverride === null && explicitMaxHeight !== null
      ? { "data-image-max-height-vh": explicitMaxHeight }
      : {}),
    ...(maxHeightOverride ? { "data-image-max-height": maxHeightOverride } : {}),
    ...(borderWidthOverride ? { "data-image-border-width": borderWidthOverride } : {}),
    ...(styleParts.length > 0 ? { style: styleParts.join("; ") } : {}),
    ...(placementAttrs.imageAlign ? { "data-image-align": placementAttrs.imageAlign } : {}),
    ...(placementAttrs.imagePlacement ? { "data-image-placement": placementAttrs.imagePlacement } : {}),
  };
}

function resolvePlacement(
  attrs: Record<string, JsonValue | undefined>,
  defaultValue: unknown,
): TiptapImagePresentationPlacement {
  const explicitPresentation = attrs.presentationPlacement;
  if (typeof explicitPresentation === "string" && explicitPresentation !== TIPTAP_SITE_DEFAULT) {
    return normalizeImagePresentationPlacement(explicitPresentation);
  }
  // "site-default" (or absent) means the presentation dialog made no explicit
  // choice. The node's own alignment attributes still win — mirroring the
  // editor's node view — and the site default applies only when those are
  // absent too.
  if (inheritsImagePlacement(attrs)) return normalizeImagePresentationPlacement(defaultValue);
  return imagePresentationPlacementForAttrs(attrs);
}

function inheritsImagePlacement(attrs: Record<string, JsonValue | undefined>): boolean {
  const explicit = attrs.presentationPlacement;
  return (typeof explicit !== "string" || explicit === TIPTAP_SITE_DEFAULT)
    && isAbsentPresentationValue(attrs.imageAlign)
    && isAbsentPresentationValue(attrs.imagePlacement)
    && isAbsentPresentationValue(attrs.textAlign);
}

function isAbsentPresentationValue(value: unknown): boolean {
  return value === undefined || value === null;
}

export function normalizeImagePresentationPlacement(value: unknown): TiptapImagePresentationPlacement {
  switch (value) {
    case "left":
    case "LEFT":
      return "left";
    case "left-text-right":
    case "left-wrap":
    case "LEFT_TEXT_RIGHT":
      return "left-text-right";
    case "center":
    case "CENTER":
      return "center";
    case "right":
    case "RIGHT":
      return "right";
    case "right-text-left":
    case "right-wrap":
    case "RIGHT_TEXT_LEFT":
      return "right-text-left";
    default:
      return "left";
  }
}

export function imagePresentationPlacementForAttrs(attrs: {
  imageAlign?: unknown;
  imagePlacement?: unknown;
  textAlign?: unknown;
}): TiptapImagePresentationPlacement {
  if (attrs.imagePlacement === "float-start") return "left-text-right";
  if (attrs.imagePlacement === "float-end") return "right-text-left";
  if (attrs.imageAlign === "center" || attrs.textAlign === "center") return "center";
  if (attrs.imageAlign === "end" || attrs.imageAlign === "right" || attrs.textAlign === "right") return "right";
  return "left";
}

export function imagePresentationAttributesForPlacement(value: unknown): {
  textAlign: string | null;
  imageAlign: string | null;
  imagePlacement: string | null;
} {
  switch (normalizeImagePresentationPlacement(value)) {
    case "left-text-right":
      return { textAlign: null, imageAlign: null, imagePlacement: "float-start" };
    case "center":
      return { textAlign: "center", imageAlign: "center", imagePlacement: null };
    case "right":
      return { textAlign: "right", imageAlign: "end", imagePlacement: null };
    case "right-text-left":
      return { textAlign: "right", imageAlign: "end", imagePlacement: "float-end" };
    case "left":
    default:
      return { textAlign: null, imageAlign: null, imagePlacement: null };
  }
}

function validResponsiveImageUrls(value: unknown): Array<{ minWidth: number; url: string; type?: string }> {
  if (!Array.isArray(value)) return [];
  const urls: Array<{ minWidth: number; url: string; type?: string }> = [];
  for (const option of value) {
    if (!isRecord(option)) continue;
    const minWidth = numberAttr(option.minWidth);
    const url = stringAttr(option.url);
    if (!minWidth || !url) continue;
    const type = stringAttr(option.type);
    urls.push({ minWidth, url, ...(type ? { type } : {}) });
  }
  return urls;
}

function textBlockAttrs(attrs: Record<string, JsonValue | undefined> | undefined): Record<string, string> {
  const styleParts: string[] = [];
  const textAlign = stringAttr(attrs?.textAlign);
  if (["left", "center", "right", "justify"].includes(textAlign ?? "")) {
    styleParts.push(`text-align: ${textAlign}`);
  }
  // Advanced text setting: per-block font-size override. Validated because it
  // is emitted into published inline styles.
  const fontSize = normalizeCssLengthOverride(attrs?.fontSize);
  if (fontSize) styleParts.push(`font-size: ${fontSize}`);
  return styleParts.length > 0 ? { style: styleParts.join("; ") } : {};
}

function withProseMeasure(
  attrs: Record<string, string>,
  nodeType: string,
  options: RenderProseMirrorOptions,
): Record<string, string> {
  if (
    !options.freeFormSections
    || !Object.prototype.hasOwnProperty.call(freeFormSectionRegistry.rootNodes, nodeType)
  ) return attrs;
  const presentation = freeFormSectionRegistry.rootNodes[nodeType as keyof typeof freeFormSectionRegistry.rootNodes];
  if (presentation.measure !== "prose") return attrs;
  const width = options.readingProse ? "var(--taproot-prose-max-width, var(--esp-measure))" : "var(--esp-measure)";
  const measure = `max-width: ${width}`;
  return {
    ...attrs,
    "data-content-measure": "prose",
    style: attrs.style ? `${attrs.style}; ${measure}` : measure,
  };
}

function renderElement(
  tag: string,
  attrs: Record<string, string | number | boolean | null | undefined>,
  content: string,
): string {
  return `<${tag}${serializeAttributes(attrs)}>${content}</${tag}>`;
}

function renderVoidElement(
  tag: string,
  attrs: Record<string, string | number | boolean | null | undefined>,
): string {
  return `<${tag}${serializeAttributes(attrs)}>`;
}

function serializeAttributes(attrs: Record<string, string | number | boolean | null | undefined>): string {
  const serialized = Object.entries(attrs)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => value === true ? key : `${key}="${escapeAttribute(String(value))}"`);
  return serialized.length ? ` ${serialized.join(" ")}` : "";
}

/**
 * The rel tokens a link may carry (TR01190): every HTML link type valid on
 * `<a>` except `opener`, which hands a new tab a handle on the page.
 */
export const LINK_REL_TOKENS = [
  "nofollow",
  "sponsored",
  "ugc",
  "me",
  "noopener",
  "noreferrer",
  "external",
  "author",
  "license",
  "tag",
  "bookmark",
  "help",
  "prev",
  "next",
  "privacy-policy",
  "terms-of-service",
] as const;
/**
 * The targets a link may carry. `_blank` opens a new tab and `_self` keeps the
 * tab; with a site host set, any other value leaves the choice to the external
 * link rule (TR01327).
 */
export const LINK_TARGETS = ["_blank", "_self"] as const;
/**
 * The editor stored this rel, with `target="_blank"`, on every link before
 * authors could choose, so a mark carrying it records no choice of either.
 */
export const LEGACY_EDITOR_LINK_REL = "noopener noreferrer nofollow";

/**
 * An author's chosen tokens as a stored rel. Those three tokens in the old
 * default's order would read as no choice, so they are stored in vocabulary
 * order instead.
 */
export function spellLinkRel(tokens: readonly string[]): string {
  const rel = tokens.join(" ");
  return rel === LEGACY_EDITOR_LINK_REL
    ? LINK_REL_TOKENS.filter((token) => tokens.includes(token)).join(" ")
    : rel;
}

/** A stored rel as tokens, or undefined when it is the editor's old default (no choice). */
export function chosenLinkRelTokens(rel: unknown): string[] | undefined {
  const tokens = stringAttr(rel)?.trim().toLowerCase().split(/\s+/u).filter(Boolean) ?? [];
  return tokens.join(" ") === LEGACY_EDITOR_LINK_REL ? undefined : tokens;
}

/**
 * The `rel` and `target` a link publishes with: the author's allowed tokens in
 * their order, and noopener and noreferrer whenever it opens a new tab.
 * `_blank` opens a new tab and `_self` keeps the tab. Any other target, or a
 * mark with the old editor rel (whose target was never a choice), follows the
 * external link rule when a host set is supplied, and otherwise stays in the
 * tab. Anything else stored is ignored.
 */
export function linkRelAttributes(
  attrs: Record<string, unknown> | undefined,
  href?: string,
  siteHosts?: ReadonlySet<string>,
): { rel?: string; target?: string } {
  const stored = chosenLinkRelTokens(attrs?.rel);
  const target = stringAttr(attrs?.target)?.trim().toLowerCase();
  const byRule = () => siteHosts !== undefined && isExternalLink(href, siteHosts);
  const newTab = stored && (target === "_blank" || target === "_self")
    ? target === "_blank"
    : byRule();
  const allowed: readonly string[] = LINK_REL_TOKENS;
  const kept = (stored ?? []).filter((token) => allowed.includes(token));
  const rel = newTab ? relWithNewTabTokens(kept.join(" ")) : [...new Set(kept)].join(" ");
  return { ...(rel ? { rel } : {}), ...(newTab ? { target: "_blank" } : {}) };
}

/**
 * An anchor with the attributes `linkRelAttributes` chooses. Only a publish
 * passes a host set, and only then does a new-tab link carry its hidden cue,
 * because the editor preview and legal PDFs have no rule to hide it (TR01327).
 */
function renderLink(
  href: string,
  attrs: Record<string, unknown> | undefined,
  html: string,
  options: RenderProseMirrorOptions,
): string {
  if (options.isBrokenLink?.(href)) return html;
  const linkAttributes = linkRelAttributes(attrs, href, options.siteHosts);
  const cue = options.siteHosts !== undefined && linkAttributes.target === "_blank" ? NEW_TAB_CUE_HTML : "";
  const title = options.linkTitles ? stringAttr(attrs?.title) : undefined;
  return renderElement("a", { href, title, ...linkAttributes }, `${html}${cue}`);
}

function jsonAttr(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function stringAttr(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function numberAttr(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

function isRecord(value: unknown): value is Record<string, JsonValue | undefined> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
