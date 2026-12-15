import { SiteAuthoringError } from "../errors.js";
import { problemsOf } from "../problems.js";
import { isRecipeStepLinkHref, recipeStepUnsupportedContentMessage } from "../_shared/recipe-step-contract.js";
import { readBlockquoteMetadata, validateBlockquoteMetadata } from "../_shared/blockquote-metadata.js";
import {
  canonicalizeComponentData,
  expandComponentAuthoringShorthand,
  isComponentType,
  mapComponentImages,
  validateComponentBlock,
} from "./components.js";
import {
  FREE_FORM_SECTION_REGISTRY,
  normalizeFreeFormSectionBackground,
  normalizeFreeFormSectionDecoration,
  sectionBorderWidthProblem,
} from "./free-form-sections.js";
import { columnsAttributes, isColumnEligibleBlock, normalizeColumnsBody, validateColumnsBody } from "../_shared/free-form-columns.js";
import { normalizeInlineFactsItems } from "./inline-facts.js";
import { validateDocument } from "./validate-document.js";
import {
  CONTENT_ERROR_CODES as CODES,
  CONTENT_LIMITS,
  documentIsPresent,
  identifier,
  isPlainObject,
  isSafeUrl,
  isUuid,
  LINK_REL_TOKENS,
  LINK_TARGETS,
  MARK_TYPES,
  pointerSegment,
} from "./vocabulary.js";

/**
 * Markdown → ProseMirror, as a bounded CommonMark subset with zero
 * dependencies.
 *
 * The subset is exactly the renderer's vocabulary: paragraphs, ATX headings
 * 1-4, hard breaks, bullet and ordered lists, blockquotes (including the
 * metadata envelope), fenced code with a
 * language, thematic breaks, images, bounded GFM pipe tables,
 * `component:<type>` fences, and `inline-facts` JSON-array fences; and the
 * bold, italic, strike, code, and link marks. **Anything outside it is a hard
 * error naming the construct and the line it appeared on.** That is the whole
 * design rule: a converter that
 * quietly flattened a malformed table into paragraphs, or an `<h5>` into an
 * `<h4>`, would hand an agent a page that looks converted and publishes wrong
 * — the same silent narrowing the renderer already does and this package
 * exists to prevent.
 *
 * Front matter is **not** this module's concern. `pages push` (TR00604 S2)
 * owns the page envelope — path, title, template type, description — and
 * strips the front-matter block before calling here. A document that still
 * starts with one is refused by name rather than parsed as a thematic break
 * followed by prose.
 */

const HARD_BREAK = "\n";
const MAX_LIST_ITEMS = 500;
const LANGUAGE_RE = /^[A-Za-z0-9_+#.-]{1,32}$/u;
const ATX_RE = /^ {0,3}(#{1,9})(?: +(.*?))? *$/u;
const THEMATIC_RE = /^ {0,3}(?:(?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$/u;
const SETEXT_RE = /^ {0,3}(?:=+|-+) *$/u;
const FENCE_RE = /^( {0,3})(`{3,}|~{3,})(.*)$/u;
const SECTION_HEADER_RE = /^:::section (\{.*\})$/u;
const SECTION_HEADER_LIKE_RE = /^ *:::section(?=\s|\{|$)/u;
const SECTION_CLOSE_RE = /^:::$/u;
const COLUMNS_DIRECTIVE_LIKE_RE = /^ *:::(columns|column|endcolumns|endcolumn)(?=\s|\{|$)/u;
const BULLET_RE = /^( *)([-*+])( +|$)(.*)$/u;
const ORDERED_RE = /^( *)(\d{1,9})([.)])( +|$)(.*)$/u;
const BLOCKQUOTE_RE = /^ {0,3}>/u;
const FOOTNOTE_DEFINITION_RE = /^ {0,3}\[\^[^\]]{1,64}\]:/u;
const REFERENCE_DEFINITION_RE = /^ {0,3}\[[^\]]{1,256}\]: *\S/u;
const STANDALONE_IMAGE_RE = /^!\[([^\]]*)\]\(([^()\s]+)\)$/u;
const ENTITY_RE = /^&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/u;
const AUTOLINK_RE = /^<(?:[A-Za-z][A-Za-z0-9+.-]{1,31}:[^<>\s]*|[^\s<>@]+@[^\s<>]+)>/u;
const HTML_TAG_RE = /^<(?:\/?[A-Za-z][A-Za-z0-9-]*(?:[\s/>])|!--|!|\?)/u;
const PUNCTUATION_RE = /[!-/:-@[-`{-~]/u;
const TABLE_CONTRACT = FREE_FORM_SECTION_REGISTRY.table;
const TABLE_NODE_TYPES = TABLE_CONTRACT.nodeTypes;
const TABLE_CAPTION_STEM = TABLE_CONTRACT.markdown.captionPrefix.trimEnd();
const INLINE_FACTS_CONTRACT = FREE_FORM_SECTION_REGISTRY.inlineFacts;
const BLOCKQUOTE_CONTRACT = FREE_FORM_SECTION_REGISTRY.blockquote;
const BLOCKQUOTE_HEADER_RE = new RegExp(`^${BLOCKQUOTE_CONTRACT.markdown.open} (\\{.*\\})$`, "u");
const BLOCKQUOTE_DIRECTIVE_LIKE_RE = new RegExp(
  `^ *(?:${BLOCKQUOTE_CONTRACT.markdown.open}|${BLOCKQUOTE_CONTRACT.markdown.close})(?=\\s|\\{|$)`,
  "u",
);
const TABLE_DELIMITER_TOKEN_RE = new RegExp(
  `^:?-{${TABLE_CONTRACT.markdown.delimiterMinHyphens},}:?$`,
  "u",
);
const TABLE_DELIMITERISH_TOKEN_RE = /^:?-*:?$/u;

function fail(code, construct, message, line, cause) {
  const error = new SiteAuthoringError(
    code,
    line === undefined ? message : `${message} (line ${line})`,
    { field: construct, cause },
  );
  if (line !== undefined) {
    Object.defineProperty(error, "markdownLine", { value: line });
    // A lone refusal serializes only its own list, so the line must ride in it (TR01427).
    error.withProblems([{ code: error.code, field: error.field, line, message: error.message }]);
  }
  return error;
}

// ---------------------------------------------------------------------------
// Line handling
// ---------------------------------------------------------------------------

function expandLeadingTabs(text) {
  let column = 0;
  let index = 0;
  while (index < text.length && (text[index] === " " || text[index] === "\t")) {
    column += text[index] === "\t" ? 4 - (column % 4) : 1;
    index += 1;
  }
  return " ".repeat(column) + text.slice(index);
}

function indentOf(text) {
  let indent = 0;
  while (indent < text.length && text[indent] === " ") indent += 1;
  return indent;
}

function isBlank(text) {
  return text.trim() === "";
}

/**
 * Splits the source into numbered lines, normalising line endings and refusing
 * control characters. The line numbers travel with the text so every error can
 * name the line the author has to look at, including inside a blockquote or a
 * list item where the text has been re-indented.
 */
function toLines(markdown, firstLine = 1) {
  const normalized = markdown.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  for (const character of normalized) {
    const codePoint = character.codePointAt(0);
    if ((codePoint <= 0x1f && character !== "\n" && character !== "\t") || codePoint === 0x7f) {
      throw fail(CODES.markdownControl, "control character", "The Markdown source contains a control character.");
    }
  }
  return normalized.split("\n").map((text, index) => ({ text, number: firstLine + index }));
}

/**
 * Front matter belongs to the caller. Recognising it here turns a confusing
 * "setext heading" error into a sentence that names the real problem.
 */
function rejectFrontMatter(lines) {
  if (lines.length === 0 || lines[0].text.trim() !== "---") return;
  for (let index = 1; index < lines.length; index += 1) {
    const text = lines[index].text.trim();
    if (text === "---" || text === "...") {
      throw fail(
        CODES.markdownFrontMatter,
        "front matter",
        "The Markdown source still carries a front-matter block. Strip it before converting: the page envelope "
          + "belongs to 'pages push', not to the body.",
        lines[0].number,
      );
    }
    if (text !== "" && !/^[A-Za-z_][A-Za-z0-9_-]*:/u.test(text)) return;
  }
}

function scalarLength(value, stopAfter = Number.POSITIVE_INFINITY) {
  let length = 0;
  for (const _character of value) {
    length += 1;
    if (length > stopAfter) break;
  }
  return length;
}

/**
 * Split one physical pipe row without interpreting its inline Markdown.
 * An escaped pipe is consumed here, after cell boundaries are known, so code
 * spans and link destinations receive the same literal pipe as ordinary inline
 * text. Other backslash escapes travel intact into `parseInline`. Unescaped
 * pipes are separators even inside code/link syntax: the bounded subset has
 * one unambiguous literal-pipe spelling.
 */
function tableRowCells(text) {
  const expanded = expandLeadingTabs(text);
  const indent = indentOf(expanded);
  if (indent > 3) return undefined;
  const source = expanded.slice(indent).trim();
  if (source === "") return undefined;

  const cells = [];
  let cell = "";
  let separators = 0;
  let endedWithSeparator = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\\" && index + 1 < source.length) {
      const escaped = source[index + 1];
      cell += escaped === "|" ? escaped : character + escaped;
      index += 1;
      endedWithSeparator = false;
      continue;
    }
    if (character === "|") {
      cells.push(cell.trim());
      cell = "";
      separators += 1;
      endedWithSeparator = index === source.length - 1;
      continue;
    }
    cell += character;
    endedWithSeparator = false;
  }
  cells.push(cell.trim());
  if (separators === 0) return undefined;
  if (source.startsWith("|") && cells[0] === "") cells.shift();
  if (endedWithSeparator && cells.at(-1) === "") cells.pop();
  return { cells, separators };
}

function tableDelimiter(text) {
  if (isBlockStart(text)) return undefined;
  const row = tableRowCells(text);
  if (!row || row.cells.length === 0) return undefined;
  const delimiterish = row.cells.every((cell) => TABLE_DELIMITERISH_TOKEN_RE.test(cell));
  const hasValidToken = row.cells.some((cell) => TABLE_DELIMITER_TOKEN_RE.test(cell));
  if (!delimiterish && !hasValidToken) return undefined;
  return {
    ...row,
    hasAlignment: row.cells.some((cell) => TABLE_DELIMITERISH_TOKEN_RE.test(cell) && cell.includes(":")),
    valid: row.cells.every((cell) => TABLE_DELIMITER_TOKEN_RE.test(cell)),
  };
}

/** A caption candidate is consumed only after the next two lines prove a table. */
function tablePrelude(lines, start) {
  const candidate = lines[start];
  if (!candidate) return undefined;

  if (candidate.text.startsWith(TABLE_CAPTION_STEM) && start + 2 < lines.length) {
    const headerText = lines[start + 1].text;
    const header = isBlockStart(headerText) ? undefined : tableRowCells(headerText);
    const delimiter = tableDelimiter(lines[start + 2].text);
    if (header && header.cells.length > 0 && delimiter) {
      return { captionLine: candidate, header, headerIndex: start + 1, delimiter, delimiterIndex: start + 2 };
    }
  }

  if (start + 1 >= lines.length) return undefined;
  const header = isBlockStart(candidate.text) ? undefined : tableRowCells(candidate.text);
  const delimiter = tableDelimiter(lines[start + 1].text);
  return header && header.cells.length > 0 && delimiter
    ? { header, headerIndex: start, delimiter, delimiterIndex: start + 1 }
    : undefined;
}

// ---------------------------------------------------------------------------
// Block parsing
// ---------------------------------------------------------------------------

function isBlockStart(text) {
  return ATX_RE.test(text)
    || THEMATIC_RE.test(text)
    || FENCE_RE.test(text)
    || BLOCKQUOTE_RE.test(text)
    || BULLET_RE.test(text)
    || ORDERED_RE.test(text)
    || FOOTNOTE_DEFINITION_RE.test(text)
    || REFERENCE_DEFINITION_RE.test(text)
    || SECTION_HEADER_LIKE_RE.test(text)
    || SECTION_CLOSE_RE.test(text)
    || COLUMNS_DIRECTIVE_LIKE_RE.test(text)
    || BLOCKQUOTE_DIRECTIVE_LIKE_RE.test(text);
}

function guardBlockConstructs(text, line, nextText) {
  if (FOOTNOTE_DEFINITION_RE.test(text)) {
    throw fail(CODES.markdownFootnote, "footnote", "Footnotes are outside the supported Markdown subset.", line.number);
  }
  if (REFERENCE_DEFINITION_RE.test(text)) {
    throw fail(
      CODES.markdownReferenceLink,
      "reference link definition",
      "Reference-style link definitions are outside the supported Markdown subset; write the URL inline.",
      line.number,
    );
  }
  const row = tableRowCells(text);
  const delimiter = tableDelimiter(text);
  const nextDelimiter = nextText === undefined ? undefined : tableDelimiter(nextText);
  if (delimiter || (row && text.trimStart().startsWith("|")) || (row && nextDelimiter)) {
    throw fail(
      CODES.markdownTable,
      "table",
      "This looks like a malformed pipe table. Use a header row, a matching hyphen delimiter row, at least one data row, and a blank line after the table.",
      line.number,
    );
  }
}

function nextRecipeStepLine(lines, start, keepGoing) {
  let next = start;
  while (next < lines.length && keepGoing(expandLeadingTabs(lines[next].text))) next += 1;
  return next;
}

// A step uses the same block recognizers. Skip discarded constructs without
// resolving their media or parsing their payload as if it belonged to a step.
function unsupportedRecipeStepBlock(lines, index, text) {
  const nextText = expandLeadingTabs(lines[index + 1]?.text ?? "");
  const table = tablePrelude(lines, index);
  if (table) {
    return ["table", nextRecipeStepLine(lines, table.headerIndex + 2, line => !isBlank(line) && tableRowCells(line) !== undefined)];
  }
  const fence = FENCE_RE.exec(text);
  if (fence) {
    const info = fence[3].trim();
    const end = fenceClosing(fence[2]);
    const type = info.startsWith("component:") ? "componentBlock"
      : info === INLINE_FACTS_CONTRACT.markdown.fence ? "inlineFacts" : "codeBlock";
    return [type, Math.min(lines.length, nextRecipeStepLine(lines, index + 1, line => !end.test(line)) + 1)];
  }
  if (indentOf(text) >= 4) {
    return ["indentedCodeBlock", nextRecipeStepLine(lines, index + 1, line => indentOf(line) >= 4 || isBlank(line))];
  }
  if (ATX_RE.test(text)) return ["heading", index + 1];
  if (SETEXT_RE.test(nextText) && !isBlockStart(text)) return ["heading", index + 2];
  if (THEMATIC_RE.test(text)) return ["horizontalRule", index + 1];
  if (BLOCKQUOTE_RE.test(text)) {
    return ["blockquote", nextRecipeStepLine(lines, index + 1, line =>
      BLOCKQUOTE_RE.test(line) || (!isBlank(line) && !isBlockStart(line)))];
  }
  if (STANDALONE_IMAGE_RE.test(text.trim())) return ["taprootImage", index + 1];
  const list = BULLET_RE.test(text) ? [BULLET_RE, "bulletList"] : ORDERED_RE.test(text) ? [ORDERED_RE, "orderedList"] : undefined;
  if (list) {
    const [marker, type] = list;
    return [type, nextRecipeStepLine(lines, index + 1, line => marker.test(line) || (!isBlank(line) && !isBlockStart(line)))];
  }
  if (BLOCKQUOTE_DIRECTIVE_LIKE_RE.test(text)) {
    const marker = BLOCKQUOTE_CONTRACT.markdown.close;
    const next = text.trim() === marker ? index + 1
      : Math.min(lines.length, nextRecipeStepLine(lines, index + 1, line => line.trim() !== marker) + 1);
    return ["blockquote", next];
  }
  if (SECTION_HEADER_LIKE_RE.test(text) || SECTION_CLOSE_RE.test(text)) {
    const next = SECTION_CLOSE_RE.test(text) ? index + 1
      : Math.min(lines.length, nextRecipeStepLine(lines, index + 1, line => !SECTION_CLOSE_RE.test(line)) + 1);
    return ["section", next];
  }
  if (COLUMNS_DIRECTIVE_LIKE_RE.test(text)) {
    const next = text.startsWith(":::columns")
      ? Math.min(lines.length, nextRecipeStepLine(lines, index + 1, line => line.trim() !== ":::endcolumns") + 1)
      : index + 1;
    return ["columns", next];
  }
  return undefined;
}

async function parseBlocks(lines, context, depth) {
  if (depth > CONTENT_LIMITS.markdownNesting) {
    throw fail(
      CODES.markdownNesting,
      "nesting",
      `Markdown may not nest more than ${CONTENT_LIMITS.markdownNesting} levels deep.`,
      lines[0]?.number,
    );
  }

  const nodes = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const text = expandLeadingTabs(line.text);

    if (isBlank(text)) {
      index += 1;
      continue;
    }

    if (context.recipeStepIssues !== undefined) {
      const unsupported = unsupportedRecipeStepBlock(lines, index, text);
      if (unsupported !== undefined) {
        const [type, next] = unsupported;
        context.recipeStepIssues.push({
          line: line.number,
          message: recipeStepUnsupportedContentMessage(type),
        });
        index = next;
        continue;
      }
    }

    // Four columns of indentation is an indented code block in CommonMark,
    // ahead of every other block type. It cannot interrupt a paragraph, so
    // this only ever fires on a line that starts a block.
    if (indentOf(text) >= 4) {
      throw fail(
        CODES.markdownIndentedCode,
        "indented code block",
        "Indented code blocks are outside the supported subset; use a fenced block so the language is explicit.",
        line.number,
      );
    }

    const table = tablePrelude(lines, index);
    if (table) {
      if (context.blockPlacement !== "root" && context.blockPlacement !== "section" && context.blockPlacement !== "column") {
        throw fail(
          CODES.tableShape,
          "table",
          "A table is valid only at the document root or directly inside a top-level section; move it out of the list or blockquote.",
          line.number,
        );
      }
      const consumed = consumeTable(lines, table, context);
      nodes.push(consumed.node);
      index = consumed.next;
      continue;
    }

    if (BLOCKQUOTE_DIRECTIVE_LIKE_RE.test(text)) {
      const consumed = await consumeBlockquoteEnvelope(lines, index, context, depth);
      nodes.push(consumed.node);
      index = consumed.next;
      continue;
    }

    if (COLUMNS_DIRECTIVE_LIKE_RE.test(text)) {
      if (context.blockPlacement !== "section" || !text.startsWith(":::columns ")) {
        throw fail(CODES.markdownColumns, "columns layout", "A columns layout belongs directly inside a section; its headers and closing markers must match.", line.number);
      }
      const consumed = await consumeColumns(lines, index, context, depth);
      nodes.push(consumed.node);
      index = consumed.next;
      continue;
    }

    if (SECTION_HEADER_LIKE_RE.test(text) || SECTION_CLOSE_RE.test(text)) {
      if (depth !== 0) {
        throw fail(
          CODES.markdownSectionNested,
          "section container",
          "A section container is valid only at the document root; it cannot be nested in a section, list, or blockquote.",
          line.number,
        );
      }
      if (SECTION_CLOSE_RE.test(text)) {
        throw fail(
          CODES.markdownSectionHeader,
          "section container",
          "A section closing marker appeared without a matching top-level section header.",
          line.number,
        );
      }
      const consumed = await consumeSection(lines, index, text, context, depth);
      nodes.push(consumed.node);
      index = consumed.next;
      continue;
    }

    const fence = FENCE_RE.exec(text);
    if (fence) {
      const consumed = await consumeFence(lines, index, fence, context);
      nodes.push(consumed.node);
      index = consumed.next;
      continue;
    }

    if (THEMATIC_RE.test(text)) {
      nodes.push({ type: "horizontalRule" });
      index += 1;
      continue;
    }

    const heading = ATX_RE.exec(text);
    if (heading) {
      const level = heading[1].length;
      if (level > 4) {
        throw fail(
          CODES.headingDepth,
          "heading",
          `Headings deeper than four levels are outside the supported subset; the renderer clamps '${
            "#".repeat(level)
          }' to an <h4>.`,
          line.number,
        );
      }
      const title = stripClosingHashes(heading[2] ?? "");
      const content = parseInline(title, context.scan, line.number, []);
      nodes.push(
        content.length > 0
          ? { type: "heading", attrs: { level }, content }
          : { type: "heading", attrs: { level } },
      );
      index += 1;
      continue;
    }

    if (BLOCKQUOTE_RE.test(text)) {
      const consumed = await consumeBlockquote(lines, index, context, depth);
      nodes.push(consumed.node);
      index = consumed.next;
      continue;
    }

    const marker = matchListMarker(text, line);
    if (marker) {
      const consumed = await consumeList(lines, index, marker, context, depth);
      nodes.push(consumed.node);
      index = consumed.next;
      continue;
    }

    try {
      const consumed = await consumeParagraph(lines, index, context);
      if (consumed.node) nodes.push(consumed.node);
      index = consumed.next;
    } catch (error) {
      if (context.recipeStepIssues === undefined || !(error instanceof SiteAuthoringError)) throw error;
      context.recipeStepIssues.push({
        line: error.markdownLine ?? line.number,
        message: error.message.replace(/ \(line \d+\)$/u, ""),
      });
      index = nextRecipeStepLine(lines, index + 1, line =>
        !isBlank(line) && !isBlockStart(line) && !STANDALONE_IMAGE_RE.test(line.trim()));
    }
  }

  return nodes;
}

// ---------------------------------------------------------------------------
// GFM pipe tables
// ---------------------------------------------------------------------------

function inlineTextFacts(nodes, stopAfter) {
  let scalars = 0;
  let hasNonWhitespace = false;
  for (const node of nodes) {
    if (node.type !== "text" || typeof node.text !== "string") continue;
    if (node.text.trim() !== "") hasNonWhitespace = true;
    scalars += scalarLength(node.text, stopAfter - scalars);
    if (scalars > stopAfter) break;
  }
  return { scalars, hasNonWhitespace };
}

function markdownTableCell(source, type, context, line) {
  const inline = parseInline(source, context.scan, line.number, []);
  const facts = inlineTextFacts(inline, TABLE_CONTRACT.cells.maxTextScalars);
  if (facts.scalars > TABLE_CONTRACT.cells.maxTextScalars) {
    throw fail(
      CODES.tableBounds,
      "table cell",
      `A table cell may contain at most ${TABLE_CONTRACT.cells.maxTextScalars} Unicode scalar values of text. Shorten this cell.`,
      line.number,
    );
  }
  if (type === TABLE_NODE_TYPES.header && TABLE_CONTRACT.cells.headerNonWhitespace && !facts.hasNonWhitespace) {
    throw fail(
      CODES.tableHeader,
      "table header",
      "Every table header cell must contain non-whitespace text.",
      line.number,
    );
  }

  const paragraph = inline.length > 0 ? { type: "paragraph", content: inline } : { type: "paragraph" };
  return { type, content: [paragraph] };
}

function consumeTable(lines, prelude, context) {
  const headerLine = lines[prelude.headerIndex];
  const delimiterLine = lines[prelude.delimiterIndex];
  let caption;
  if (prelude.captionLine) {
    if (!prelude.captionLine.text.startsWith(TABLE_CONTRACT.markdown.captionPrefix)) {
      throw fail(
        CODES.markdownTable,
        "table caption",
        `A table caption must use the exact '${TABLE_CONTRACT.markdown.captionPrefix}Caption text' form.`,
        prelude.captionLine.number,
      );
    }
    caption = prelude.captionLine.text.slice(TABLE_CONTRACT.markdown.captionPrefix.length);
    if (
      caption.trim() === ""
      || scalarLength(caption, TABLE_CONTRACT.attrs.caption.maxScalars) > TABLE_CONTRACT.attrs.caption.maxScalars
    ) {
      throw fail(
        CODES.tableBounds,
        "table caption",
        `A table caption must be non-empty and no longer than ${TABLE_CONTRACT.attrs.caption.maxScalars} Unicode scalar values.`,
        prelude.captionLine.number,
      );
    }
  }

  if (prelude.delimiter.hasAlignment) {
    throw fail(
      CODES.markdownTableAlignment,
      "table alignment",
      "Table-column alignment is unsupported. Remove the ':' characters from the delimiter row and use hyphens only.",
      delimiterLine.number,
    );
  }
  if (!prelude.delimiter.valid) {
    throw fail(
      CODES.markdownTable,
      "table delimiter",
      `Every delimiter cell must contain at least ${TABLE_CONTRACT.markdown.delimiterMinHyphens} hyphen and no other text.`,
      delimiterLine.number,
    );
  }
  if (prelude.delimiter.cells.length !== prelude.header.cells.length) {
    throw fail(
      CODES.tableRagged,
      "table delimiter",
      `The delimiter has ${prelude.delimiter.cells.length} cells but the header has ${prelude.header.cells.length}. Make every row the same width.`,
      delimiterLine.number,
    );
  }
  if (
    prelude.header.cells.length < TABLE_CONTRACT.columns.min
    || prelude.header.cells.length > TABLE_CONTRACT.columns.max
  ) {
    throw fail(
      CODES.tableBounds,
      "table columns",
      `A table must contain ${TABLE_CONTRACT.columns.min} through ${TABLE_CONTRACT.columns.max} columns.`,
      headerLine.number,
    );
  }

  const header = {
    type: TABLE_NODE_TYPES.row,
    content: prelude.header.cells.map((cell) => markdownTableCell(cell, TABLE_NODE_TYPES.header, context, headerLine)),
  };
  const data = [];
  let index = prelude.delimiterIndex + 1;
  while (index < lines.length && !isBlank(expandLeadingTabs(lines[index].text))) {
    const line = lines[index];
    const expanded = expandLeadingTabs(line.text);
    if (isBlockStart(expanded)) {
      guardBlockConstructs(expanded, line, lines[index + 1]?.text);
      throw fail(
        CODES.markdownTable,
        "table row",
        "A blank line must end a table. Before that blank line, every non-blank line must be a pipe-delimited data row.",
        line.number,
      );
    }
    const row = tableRowCells(line.text);
    if (!row) {
      throw fail(
        CODES.markdownTable,
        "table row",
        "A blank line must end a table. Before that blank line, every non-blank line must be a pipe-delimited data row.",
        line.number,
      );
    }
    if (data.length >= TABLE_CONTRACT.rows.maxData) {
      throw fail(
        CODES.tableBounds,
        "table rows",
        `A table may contain at most ${TABLE_CONTRACT.rows.maxData} data rows. Split this table or remove rows.`,
        line.number,
      );
    }
    if (row.cells.length < TABLE_CONTRACT.columns.min || row.cells.length > TABLE_CONTRACT.columns.max) {
      throw fail(
        CODES.tableBounds,
        "table columns",
        `Every table row must contain ${TABLE_CONTRACT.columns.min} through ${TABLE_CONTRACT.columns.max} cells.`,
        line.number,
      );
    }
    if (row.cells.length !== prelude.header.cells.length) {
      throw fail(
        CODES.tableRagged,
        "table row",
        `This row has ${row.cells.length} cells but the header has ${prelude.header.cells.length}. Make every row the same width.`,
        line.number,
      );
    }
    data.push({
      type: TABLE_NODE_TYPES.row,
      content: row.cells.map((cell) => markdownTableCell(cell, TABLE_NODE_TYPES.cell, context, line)),
    });
    index += 1;
  }

  if (data.length < TABLE_CONTRACT.rows.minData) {
    throw fail(
      CODES.tableBounds,
      "table rows",
      `A table must contain at least ${TABLE_CONTRACT.rows.minData} data row after its header and delimiter.`,
      delimiterLine.number,
    );
  }

  return {
    node: {
      type: TABLE_NODE_TYPES.table,
      ...(caption === undefined ? {} : { attrs: { caption } }),
      content: [header, ...data],
    },
    next: index,
  };
}

// ---------------------------------------------------------------------------
// Top-level section containers
// ---------------------------------------------------------------------------

async function sectionHeaderAttrs(text, line, markdownContext) {
  const match = SECTION_HEADER_RE.exec(text);
  if (!match) {
    throw fail(
      CODES.markdownSectionHeader,
      "section header",
      "A section header must be exactly ':::section {JSON object}' with no indentation or trailing text.",
      line.number,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(match[1]);
  } catch (error) {
    throw fail(
      CODES.markdownSectionHeader,
      "section header",
      "A section header must contain a valid JSON object.",
      line.number,
      error,
    );
  }
  if (!isPlainObject(parsed)) {
    throw fail(
      CODES.markdownSectionHeader,
      "section header",
      "A section header must contain a JSON object, not an array or scalar.",
      line.number,
    );
  }

  const definitions = FREE_FORM_SECTION_REGISTRY.section.attrs;
  for (const key of Object.keys(parsed)) {
    if (!Object.hasOwn(definitions, key)) {
      throw fail(
        CODES.attrUnknown,
        "section header",
        `Section attribute '${identifier(key)}' is not supported. Expected only ${
          Object.keys(definitions).join(", ")
        }.`,
        line.number,
      );
    }
  }

  const context = parsed.context;
  const contextDefinition = definitions.context;
  const contextPattern = new RegExp(contextDefinition.pattern, "u");
  if (
    context !== undefined
    && context !== null
    && (
      typeof context !== "string"
      || [...context].length > contextDefinition.maximumLength
      || !contextPattern.test(context)
    )
  ) {
    throw fail(
      CODES.attrInvalid,
      "section header",
      `Section context must match ${contextDefinition.pattern} and contain at most ${contextDefinition.maximumLength} characters.`,
      line.number,
    );
  }

  for (const name of ["contentPadding", "surface", "entrance", "entranceStagger"]) {
    const definition = definitions[name];
    const value = parsed[name];
    if (value !== undefined && (typeof value !== "string" || !definition.values.includes(value))) {
      throw fail(
        CODES.attrInvalid,
        "section header",
        `Section ${name} must be one of ${definition.values.map((entry) => JSON.stringify(entry)).join(", ")}.`,
        line.number,
      );
    }
  }

  const borderBlockStartWidth = parsed.borderBlockStartWidth;
  const borderWidthProblem = sectionBorderWidthProblem(borderBlockStartWidth);
  if (borderWidthProblem !== null) {
    throw fail(
      CODES.attrInvalid,
      "/attrs/borderBlockStartWidth",
      `Section top border width must be ${borderWidthProblem}.`,
      line.number,
    );
  }

  const recover = markdownContext.sectionProblems;
  const failedImages = new Set();
  for (const [owner, field] of [["decoration", "image"], ["background", "image"], ["background", "portraitImage"]]) {
    if (isPlainObject(parsed[owner]) && Object.hasOwn(parsed[owner], field)) {
      try {
        parsed[owner] = {
          ...parsed[owner],
          [field]: await authoredImageField(
            parsed[owner][field],
            `/${owner}/${field}`,
            markdownContext,
            line,
            "section header",
          ),
        };
      } catch (error) {
        if (recover === undefined || !(error instanceof SiteAuthoringError)) throw error;
        const { [field]: _dropped, ...rest } = parsed[owner];
        parsed[owner] = rest;
        failedImages.add(`${owner}.${field}`);
        recover.push({ ...error.problems[0], field: `${owner}.${field}` });
      }
    }
  }

  // A recovered image failure already reported the missing image, so the normalizer's own complaint is a duplicate.
  const recordFindings = (owner, errors) => {
    for (const finding of errors) {
      if (failedImages.has(`${owner}.image`) && finding.path === `/attrs/${owner}/image`) continue;
      const refusal = fail(finding.code, finding.path, finding.message, line.number);
      if (recover === undefined) throw refusal;
      recover.push(refusal.problems[0]);
    }
  };

  const normalizedDecoration = normalizeFreeFormSectionDecoration(
    parsed.decoration,
    "/attrs/decoration",
  );
  recordFindings("decoration", normalizedDecoration.errors);

  const normalizedBackground = normalizeFreeFormSectionBackground(
    parsed.background,
    "/attrs/background",
  );
  recordFindings("background", normalizedBackground.errors);

  return {
    ...(typeof context === "string" ? { context } : {}),
    contentPadding: parsed.contentPadding ?? definitions.contentPadding.default,
    surface: parsed.surface ?? definitions.surface.default,
    ...(borderBlockStartWidth === undefined ? {} : { borderBlockStartWidth }),
    ...(parsed.entrance === undefined ? {} : { entrance: parsed.entrance }),
    ...(parsed.entranceStagger === undefined ? {} : { entranceStagger: parsed.entranceStagger }),
    ...(normalizedBackground.background ? { background: normalizedBackground.background } : {}),
    ...(normalizedDecoration.decoration ? { decoration: normalizedDecoration.decoration } : {}),
  };
}

function fenceClosing(delimiter) {
  return new RegExp(`^ {0,3}${delimiter[0] === "\`" ? "`" : "~"}{${delimiter.length},} *$`, "u");
}

async function consumeSection(lines, start, headerText, context, depth) {
  const line = lines[start];
  const attrs = await sectionHeaderAttrs(headerText, line, context);
  const body = [];
  let index = start + 1;
  let activeFence;

  while (index < lines.length) {
    const bodyLine = lines[index];
    const text = expandLeadingTabs(bodyLine.text);
    if (activeFence) {
      body.push(bodyLine);
      if (activeFence.test(text)) activeFence = undefined;
      index += 1;
      continue;
    }
    const fence = FENCE_RE.exec(text);
    if (fence) {
      activeFence = fenceClosing(fence[2]);
      body.push(bodyLine);
      index += 1;
      continue;
    }
    if (SECTION_CLOSE_RE.test(text)) {
      const content = await parseBlocks(body, { ...context, blockPlacement: "section" }, depth + 1);
      if (content.length === 0) {
        throw fail(
          CODES.markdownEmpty,
          "section container",
          "A section container must contain at least one ordinary block.",
          line.number,
        );
      }
      return { node: { type: FREE_FORM_SECTION_REGISTRY.section.nodeType, attrs, content }, next: index + 1 };
    }
    if (SECTION_HEADER_LIKE_RE.test(text)) {
      throw fail(
        CODES.markdownSectionNested,
        "section container",
        "A section container cannot contain another section container.",
        bodyLine.number,
      );
    }
    body.push(bodyLine);
    index += 1;
  }

  throw fail(
    CODES.markdownSectionUnclosed,
    "section container",
    "A section container was opened but never closed with ':::'.",
    line.number,
  );
}

function columnsHeader(text, name, line) {
  const match = new RegExp(`^:::${name} (\\{.*\\})$`, "u").exec(text);
  if (!match) throw fail(CODES.markdownColumns, "columns layout", `Use exactly ':::${name} {JSON object}' without indentation or trailing text.`, line.number);
  let attrs;
  try { attrs = JSON.parse(match[1]); } catch (error) {
    throw fail(CODES.markdownColumns, "columns layout", "A layout header needs a valid JSON object.", line.number, error);
  }
  if (!isPlainObject(attrs) || name === "column" && Object.keys(attrs).length !== 0) {
    throw fail(CODES.markdownColumns, "columns layout", "A region header accepts only an empty JSON object.", line.number);
  }
  return attrs;
}

async function consumeColumns(lines, start, context, depth) {
  const attrs = columnsHeader(expandLeadingTabs(lines[start].text), "columns", lines[start]);
  const layout = columnsAttributes({ type: "columns", attrs });
  if (!layout) throw fail(CODES.markdownColumns, "columns layout", "Choose two or three columns and Equal, Narrow start or Wide start; three columns must be equal.", lines[start].number);
  const regions = [];
  let index = start + 1;
  while (index < lines.length) {
    const line = lines[index];
    const text = expandLeadingTabs(line.text);
    if (isBlank(text)) { index += 1; continue; }
    if (text === ":::endcolumns") {
      if (regions.length !== layout.count) throw fail(CODES.markdownColumns, "columns layout", `This layout needs exactly ${layout.count} non-empty regions.`, line.number);
      return { node: { type: "columns", attrs, content: regions }, next: index + 1 };
    }
    columnsHeader(text, "column", line);
    const regionLine = line;
    const body = [];
    let activeFence;
    let closed = false;
    for (index += 1; index < lines.length; index += 1) {
      const bodyLine = lines[index];
      const bodyText = expandLeadingTabs(bodyLine.text);
      if (activeFence) {
        body.push(bodyLine);
        if (activeFence.test(bodyText)) activeFence = undefined;
        continue;
      }
      const fence = FENCE_RE.exec(bodyText);
      if (fence) {
        activeFence = fenceClosing(fence[2]);
        body.push(bodyLine);
        continue;
      }
      if (bodyText === ":::endcolumn") { closed = true; index += 1; break; }
      if (COLUMNS_DIRECTIVE_LIKE_RE.test(bodyText) || SECTION_HEADER_LIKE_RE.test(bodyText) || SECTION_CLOSE_RE.test(bodyText)) {
        throw fail(CODES.markdownColumns, "columns layout", "Close each region with ':::endcolumn' before another layout marker.", bodyLine.number);
      }
      body.push(bodyLine);
    }
    if (!closed) throw fail(CODES.markdownColumns, "columns layout", "A region was opened but never closed with ':::endcolumn'.", regionLine.number);
    const content = await parseBlocks(body, { ...context, blockPlacement: "column" }, depth + 2);
    if (content.length === 0 || content.some(node => !isColumnEligibleBlock(node))) {
      throw fail(CODES.markdownColumns, "columns layout", "Each region needs ordinary flow blocks; sections and full-width components belong outside it.", regionLine.number);
    }
    regions.push({ type: "column", content });
    if (regions.length > layout.count) throw fail(CODES.markdownColumns, "columns layout", `This layout accepts only ${layout.count} regions.`, regionLine.number);
  }
  throw fail(CODES.markdownColumns, "columns layout", "A layout was opened but never closed with ':::endcolumns'.", lines[start].number);
}

function stripClosingHashes(title) {
  const trimmed = title.trimEnd();
  const closing = /^(.*?)\s+#+$/u.exec(trimmed);
  if (closing) return closing[1].trimEnd();
  return /^#+$/u.test(trimmed) ? "" : trimmed;
}

// ---------------------------------------------------------------------------
// Fenced blocks: code, components, and inline facts
// ---------------------------------------------------------------------------

async function consumeFence(lines, start, fence, context) {
  const [, indent, delimiter, rawInfo] = fence;
  const info = rawInfo.trim();
  const line = lines[start];
  const closing = fenceClosing(delimiter);
  const body = [];
  let index = start + 1;
  let closed = false;
  while (index < lines.length) {
    const text = lines[index].text;
    if (closing.test(expandLeadingTabs(text))) {
      closed = true;
      index += 1;
      break;
    }
    body.push(stripIndent(text, indent.length));
    index += 1;
  }
  if (!closed) {
    throw fail(
      CODES.markdownUnclosedFence,
      "fenced block",
      "A fenced block was opened but never closed.",
      line.number,
    );
  }

  if (info.startsWith("component:")) {
    return {
      node: await componentNode(info.slice("component:".length).trim(), body.join("\n"), line, context),
      next: index,
    };
  }
  if (info === INLINE_FACTS_CONTRACT.markdown.fence) {
    if (context.blockPlacement !== "root" && context.blockPlacement !== "section" && context.blockPlacement !== "column") {
      throw fail(
        CODES.markdownInlineFacts,
        "inline facts",
        "An inline-facts block is valid only at the document root or directly inside a top-level section.",
        line.number,
      );
    }
    return { node: inlineFactsNode(body.join("\n"), line), next: index };
  }
  if (info !== "" && !LANGUAGE_RE.test(info)) {
    throw fail(
      CODES.markdownCodeLanguage,
      "code fence info string",
      "A code fence takes a single language token; attributes and titles are outside the supported subset.",
      line.number,
    );
  }

  const attrs = info === "" ? undefined : { language: info };
  const text = body.join("\n");
  const node = { type: "codeBlock" };
  if (attrs) node.attrs = attrs;
  if (text !== "") node.content = [{ type: "text", text }];
  return { node, next: index };
}

function inlineFactsNode(body, line) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    throw fail(
      CODES.markdownInlineFacts,
      "inline facts",
      "An inline-facts fence body must be a valid JSON array.",
      line.number,
      error,
    );
  }
  const normalized = normalizeInlineFactsItems(parsed);
  if (normalized.errors.length > 0) {
    const [first] = normalized.errors;
    throw fail(first.code, first.path, first.message, line.number);
  }
  return {
    type: INLINE_FACTS_CONTRACT.nodeType,
    attrs: { items: normalized.items },
  };
}

function stripIndent(text, columns) {
  let removed = 0;
  let index = 0;
  while (index < text.length && removed < columns && text[index] === " ") {
    removed += 1;
    index += 1;
  }
  return text.slice(index);
}

function markdownQuoteIssues(parsed) {
  if (isPlainObject(parsed) && Object.hasOwn(parsed, "surfaceStyle")) {
    return [{ code: "blockquote.unknown_attribute", field: "surfaceStyle", message: "Use attrs.surfaceStyle in a .pm.json page to style a quote." }];
  }
  return validateBlockquoteMetadata(parsed);
}

function componentField(type, path) {
  return type === "form" && path === "/componentData/width" ? "width" : "component block";
}

async function componentNode(componentType, body, line, context) {
  if (!isComponentType(componentType) && componentType !== "section") {
    throw fail(
      CODES.componentUnknown,
      "component block",
      `Unknown component type '${identifier(componentType)}' in a component fence.`,
      line.number,
    );
  }
  const authored = body.trim() === "" ? "{}" : body;
  const expanded = expandComponentAuthoringShorthand(componentType, authored);
  if (expanded.error !== undefined) {
    throw fail(CODES.componentData, "component block", expanded.error, line.number);
  }
  let source = expanded.source;
  const parsed = parseJsonOrUndefined(source);
  if (parsed !== undefined) {
    const imageFields = [];
    mapComponentImages(componentType, parsed, (value, path) => {
      imageFields.push([path, value]);
      return value;
    });
    if (imageFields.length > 0) {
      const resolved = new Map();
      for (const [path, value] of imageFields) {
        resolved.set(path, await authoredImageField(value, path, context, line, "component block"));
      }
      source = JSON.stringify(mapComponentImages(componentType, parsed, (_value, path) => resolved.get(path)));
    }
  }
  const errors = validateComponentBlock(componentType, source, "");
  if (errors.length > 0) {
    const { code, path, message } = errors[0];
    throw fail(code, componentField(componentType, path), message, line.number);
  }
  return {
    type: "componentBlock",
    attrs: {
      componentType,
      componentData: canonicalizeComponentData(componentType, JSON.parse(source)),
    },
  };
}

// ---------------------------------------------------------------------------
// Blockquotes
// ---------------------------------------------------------------------------

async function consumeBlockquoteEnvelope(lines, start, context, depth) {
  const line = lines[start];
  const header = expandLeadingTabs(line.text);
  const match = BLOCKQUOTE_HEADER_RE.exec(header);
  if (!match) {
    throw fail(
      CODES.markdownBlockquote,
      "blockquote",
      `Use '${BLOCKQUOTE_CONTRACT.markdown.open} {JSON object}' and a matching '${BLOCKQUOTE_CONTRACT.markdown.close}' without indentation or trailing text. A closing marker needs an open blockquote.`,
      line.number,
    );
  }
  let parsed;
  try { parsed = JSON.parse(match[1]); } catch (error) {
    throw fail(CODES.markdownBlockquote, "blockquote", "A blockquote header needs a valid JSON object.", line.number, error);
  }
  const [issue] = markdownQuoteIssues(parsed);
  if (issue) {
    throw fail(issue.code, issue.code === "blockquote.attrs" ? "/attrs" : `/attrs/${pointerSegment(issue.field)}`, issue.message, line.number);
  }
  const attrs = readBlockquoteMetadata(parsed);
  const body = [];
  let nested = 0;
  let activeFence;
  for (let index = start + 1; index < lines.length; index += 1) {
    const bodyLine = lines[index];
    const text = expandLeadingTabs(bodyLine.text);
    if (activeFence) {
      body.push(bodyLine);
      if (activeFence.test(text)) activeFence = undefined;
      continue;
    }
    const fence = FENCE_RE.exec(text);
    if (fence) {
      activeFence = fenceClosing(fence[2]);
      body.push(bodyLine);
      continue;
    }
    if (BLOCKQUOTE_HEADER_RE.test(text)) {
      nested += 1;
      if (depth + nested > CONTENT_LIMITS.markdownNesting) {
        throw fail(CODES.markdownNesting, "nesting", `Markdown may not nest more than ${CONTENT_LIMITS.markdownNesting} levels deep.`, bodyLine.number);
      }
    }
    if (text === BLOCKQUOTE_CONTRACT.markdown.close) {
      if (nested === 0) {
        const content = await parseBlocks(body, { ...context, blockPlacement: "nested" }, depth + 1);
        if (content.length === 0) {
          throw fail(CODES.markdownEmpty, "blockquote", "A blockquote must contain content.", line.number);
        }
        return {
          node: { type: BLOCKQUOTE_CONTRACT.nodeType, ...(Object.keys(attrs).length > 0 ? { attrs } : {}), content },
          next: index + 1,
        };
      }
      nested -= 1;
    }
    body.push(bodyLine);
  }
  throw fail(CODES.markdownBlockquote, "blockquote", `A blockquote was opened but never closed with '${BLOCKQUOTE_CONTRACT.markdown.close}'.`, line.number);
}

async function consumeBlockquote(lines, start, context, depth) {
  const inner = [];
  let index = start;
  while (index < lines.length) {
    const text = expandLeadingTabs(lines[index].text);
    if (BLOCKQUOTE_RE.test(text)) {
      inner.push({ text: text.replace(/^ {0,3}> ?/u, ""), number: lines[index].number });
      index += 1;
      continue;
    }
    // A lazy continuation line carries on the quoted paragraph; a blank line
    // or a new block ends the quote.
    if (isBlank(text) || isBlockStart(text) || inner.length === 0 || isBlank(inner[inner.length - 1].text)) break;
    inner.push({ text, number: lines[index].number });
    index += 1;
  }

  const content = await parseBlocks(inner, { ...context, blockPlacement: "nested" }, depth + 1);
  if (content.length === 0) {
    throw fail(
      CODES.markdownEmpty,
      "blockquote",
      "A blockquote must contain content.",
      lines[start].number,
    );
  }
  return { node: { type: "blockquote", content }, next: index };
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

function matchListMarker(text, line) {
  const bullet = BULLET_RE.exec(text);
  if (bullet) {
    const [, indent, marker, spacing, rest] = bullet;
    if (marker === "+") {
      throw fail(
        CODES.markdownListMarker,
        "list marker",
        "'+' bullets are outside the supported subset; use '-' or '*'.",
        line.number,
      );
    }
    return {
      ordered: false,
      indent: indent.length,
      contentIndent: indent.length + 1 + Math.max(spacing.length, 1),
      rest,
    };
  }

  const ordered = ORDERED_RE.exec(text);
  if (!ordered) return undefined;
  const [, indent, number, delimiter, spacing, rest] = ordered;
  if (delimiter === ")") {
    throw fail(
      CODES.markdownListMarker,
      "list marker",
      "')' ordered-list delimiters are outside the supported subset; use '1.'.",
      line.number,
    );
  }
  return {
    ordered: true,
    number: Number(number),
    indent: indent.length,
    contentIndent: indent.length + number.length + 1 + Math.max(spacing.length, 1),
    rest,
  };
}

async function consumeList(lines, start, first, context, depth) {
  if (first.ordered && first.number !== 1) {
    throw fail(
      CODES.markdownListStart,
      "ordered list start",
      `An ordered list must start at 1; the document model carries no start attribute, so '${first.number}.' `
        + "would publish as '1.'.",
      lines[start].number,
    );
  }

  const items = [];
  let index = start;
  let marker = first;
  while (index < lines.length) {
    if (items.length >= MAX_LIST_ITEMS) {
      throw fail(
        CODES.markdownNesting,
        "list",
        `A list may not exceed ${MAX_LIST_ITEMS} items.`,
        lines[index].number,
      );
    }
    const itemLine = lines[index];
    const itemLines = [{ text: marker.rest, number: itemLine.number }];
    index += 1;

    while (index < lines.length) {
      const text = expandLeadingTabs(lines[index].text);
      if (isBlank(text)) {
        itemLines.push({ text: "", number: lines[index].number });
        index += 1;
        continue;
      }
      if (indentOf(text) >= marker.contentIndent) {
        itemLines.push({ text: text.slice(marker.contentIndent), number: lines[index].number });
        index += 1;
        continue;
      }
      // A lazy continuation keeps a paragraph going; anything else ends the item.
      const previous = itemLines[itemLines.length - 1];
      if (!isBlockStart(text) && previous && !isBlank(previous.text)) {
        itemLines.push({ text, number: lines[index].number });
        index += 1;
        continue;
      }
      break;
    }

    while (itemLines.length > 0 && isBlank(itemLines[itemLines.length - 1].text)) itemLines.pop();
    items.push(await listItem(itemLines, itemLine, context, depth));

    // The next item has to be a marker of the same kind at the same indent.
    let lookahead = index;
    while (lookahead < lines.length && isBlank(expandLeadingTabs(lines[lookahead].text))) lookahead += 1;
    if (lookahead >= lines.length) break;
    const nextText = expandLeadingTabs(lines[lookahead].text);
    const nextMarker = matchListMarker(nextText, lines[lookahead]);
    if (!nextMarker || nextMarker.ordered !== first.ordered || nextMarker.indent !== first.indent) break;
    marker = nextMarker;
    index = lookahead;
  }

  return {
    node: { type: first.ordered ? "orderedList" : "bulletList", content: items },
    next: index,
  };
}

async function listItem(itemLines, itemLine, context, depth) {
  const content = await parseBlocks(itemLines, { ...context, blockPlacement: "nested" }, depth + 1);
  if (content.length === 0) return { type: "listItem", content: [{ type: "paragraph" }] };
  if (content[0].type !== "paragraph") {
    throw fail(
      CODES.markdownListItem,
      "list item",
      "A list item must begin with text; the editor's schema requires a paragraph first.",
      itemLine.number,
    );
  }
  return { type: "listItem", content };
}

// ---------------------------------------------------------------------------
// Paragraphs
// ---------------------------------------------------------------------------

async function consumeParagraph(lines, start, context) {
  const collected = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    const text = expandLeadingTabs(line.text);
    if (isBlank(text)) break;
    try {
      if (collected.length > 0) {
        if (SETEXT_RE.test(text)) {
          throw fail(
            CODES.markdownSetext,
            "setext heading",
            "Setext headings are outside the supported subset; use '#' or '##'.",
            line.number,
          );
        }
        if (tablePrelude(lines, index)) break;
        if (isBlockStart(text)) break;
        if (context.recipeStepIssues !== undefined && STANDALONE_IMAGE_RE.test(text.trim())) break;
      }
      guardBlockConstructs(text, line, index + 1 < lines.length ? expandLeadingTabs(lines[index + 1].text) : undefined);
    } catch (error) {
      if (context.recipeStepIssues === undefined || !(error instanceof SiteAuthoringError)) throw error;
      // Parse the buffered inline text before resuming after the offending line.
      context.recipeStepIssues.push({
        line: error.markdownLine ?? line.number,
        message: error.message.replace(/ \(line \d+\)$/u, ""),
      });
      index += 1;
      break;
    }
    collected.push({ text: text.trim(), number: line.number, raw: text });
    index += 1;
  }

  const line = lines[start];
  // The line map is kept in every mode; only recipe steps also collect issues (`issues` is set).
  const inlineSource = { lineStarts: [], offset: 0, issues: context.recipeStepIssues };
  const joined = joinParagraphLines(collected, inlineSource?.lineStarts);
  const standalone = STANDALONE_IMAGE_RE.exec(joined);
  if (standalone) {
    return { node: await imageNode(standalone[1], standalone[2], context, line), next: index };
  }

  const content = parseInline(joined, context.scan, line.number, [], inlineSource);
  return { node: content.length > 0 ? { type: "paragraph", content } : undefined, next: index };
}

/**
 * Joins a paragraph's lines into one inline string. A line ending in two or
 * more spaces, or in a single backslash, is a hard break and becomes the
 * sentinel newline the inline scanner turns into a `hardBreak` node; any other
 * line ending is a soft break and becomes a space, exactly as the editor
 * stores continued text. Joining before the inline pass — rather than parsing
 * each line separately — is what lets `**bold` on one line close on the next.
 */
function joinParagraphLines(collected, lineStarts) {
  let joined = "";
  collected.forEach((entry, position) => {
    const last = position === collected.length - 1;
    const hardBySpaces = /[ ]{2,}$/u.test(entry.raw);
    const hardByBackslash = /(^|[^\\])\\$/u.test(entry.text);
    const text = hardByBackslash ? entry.text.slice(0, -1) : entry.text;
    lineStarts?.push({ offset: joined.length, line: entry.number });
    joined += text;
    if (last) return;
    joined += hardBySpaces || hardByBackslash ? HARD_BREAK : " ";
  });
  return joined;
}

// ---------------------------------------------------------------------------
// Inline parsing
// ---------------------------------------------------------------------------

const MARK_ORDER = new Map(MARK_TYPES.map((type, position) => [type, position]));

function sortMarks(marks) {
  return [...marks].sort((left, right) => MARK_ORDER.get(left.type) - MARK_ORDER.get(right.type));
}

function textNode(text, marks) {
  const node = { type: "text", text };
  if (marks.length > 0) node.marks = sortMarks(marks);
  return node;
}

function sameMarks(left, right) {
  if (left === right) return true;
  if (!left || !right || left.length !== right.length) return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Merges adjacent text nodes carrying identical marks, as ProseMirror does. */
function mergeText(nodes) {
  const merged = [];
  for (const node of nodes) {
    const previous = merged[merged.length - 1];
    if (node.type === "text" && previous?.type === "text" && sameMarks(previous.marks, node.marks)) {
      previous.text += node.text;
      continue;
    }
    merged.push(node);
  }
  return merged;
}

/**
 * CommonMark's left-flanking rule, simplified: a delimiter opens emphasis only
 * when it is followed by non-whitespace and preceded by the start of the text,
 * whitespace, or punctuation. Without it, `a * b * c` becomes italics.
 */
function isFlanking(text, index, length) {
  const before = index === 0 ? "" : text[index - 1];
  const after = text[index + length] ?? "";
  if (after === "" || after.trim() === "") return false;
  return before === "" || before.trim() === "" || PUNCTUATION_RE.test(before);
}

/** The mirror image: a delimiter closes only when it follows non-whitespace. */
function isClosing(text, index, length) {
  const before = text[index - 1] ?? "";
  const after = text[index + length] ?? "";
  if (before === "" || before.trim() === "") return false;
  return after === "" || after.trim() === "" || PUNCTUATION_RE.test(after);
}

/**
 * The inline scanner's work budget, carried per conversion.
 *
 * Every delimiter search below is linear, and an *unclosed* delimiter searches
 * to the end of its block before giving up — so a block of nothing but openers
 * costs a scan per opener and the whole thing is quadratic. `markdownBytes`
 * bounds the input, not the work: at the 1 MB ceiling that is minutes of
 * synchronous CPU no caller could interrupt. Each scanning step is charged
 * against this counter, and exhausting it is a refusal rather than a hang.
 */
function createScanBudget() {
  return { remaining: CONTENT_LIMITS.inlineScanBudget };
}

function scanExhausted(lineNumber) {
  return fail(
    CODES.markdownInput,
    "inline scanning",
    "This document needs more inline scanning than one conversion will do. Shorten the block, or close the "
      + "unmatched '*', '_', '~', '`', '[', or '(' that is making the scanner search to the end of it.",
    lineNumber,
  );
}

/**
 * Finds the closing run of `delimiter`, skipping escapes and code spans so
 * `` `a * b` `` never closes an emphasis opened outside it.
 */
function findClosing(text, from, delimiter, underscore, scan, lineNumber) {
  let index = from;
  while (index < text.length) {
    if ((scan.remaining -= 1) < 0) throw scanExhausted(lineNumber);
    const character = text[index];
    if (character === "\\") {
      index += 2;
      continue;
    }
    if (character === "`") {
      const span = matchCodeSpan(text, index, scan, lineNumber);
      index = span ? span.end : index + 1;
      continue;
    }
    if (text.startsWith(delimiter, index) && (!underscore || isClosing(text, index, delimiter.length))) {
      return index;
    }
    index += 1;
  }
  return -1;
}

function matchCodeSpan(text, start, scan, lineNumber) {
  let length = 0;
  while (text[start + length] === "`") length += 1;
  let index = start + length;
  while (index < text.length) {
    if ((scan.remaining -= 1) < 0) throw scanExhausted(lineNumber);
    if (text[index] !== "`") {
      index += 1;
      continue;
    }
    let run = 0;
    while (text[index + run] === "`") run += 1;
    if (run === length) {
      return { start: start + length, end: index + length, content: text.slice(start + length, index) };
    }
    index += run;
  }
  return undefined;
}

function findLinkTextEnd(text, start, scan, lineNumber) {
  let depth = 0;
  let index = start;
  while (index < text.length) {
    if ((scan.remaining -= 1) < 0) throw scanExhausted(lineNumber);
    const character = text[index];
    if (character === "\\") {
      index += 2;
      continue;
    }
    if (character === "`") {
      const span = matchCodeSpan(text, index, scan, lineNumber);
      index = span ? span.end : index + 1;
      continue;
    }
    if (character === "[") depth += 1;
    if (character === "]") {
      if (depth === 0) return index;
      depth -= 1;
    }
    index += 1;
  }
  return -1;
}

function inlineSourceLine(source, offset, fallback) {
  if (source === undefined) return fallback;
  // Find the last physical line whose joined-text offset starts at or before
  // this token. Recursive mark scans keep the same map with a shifted offset.
  const position = source.offset + offset;
  let start = 0;
  let end = source.lineStarts.length;
  while (start + 1 < end) {
    const middle = start + Math.floor((end - start) / 2);
    if (source.lineStarts[middle].offset <= position) start = middle;
    else end = middle;
  }
  return source.lineStarts[start].line;
}

function sliceInlineSource(source, start) {
  return source === undefined ? undefined : { ...source, offset: source.offset + start };
}

/** Only recipe steps collect inline issues; any other source carries just the line map. */
function isRecipeStepSource(source) {
  return source?.issues !== undefined;
}

function reportInlineIssue(error, source) {
  if (!isRecipeStepSource(source)) throw error;
  source.issues.push({
    line: error.markdownLine,
    message: error.message.replace(/ \(line \d+\)$/u, ""),
  });
}

function inlineImageEnd(text, index, scan, lineNumber) {
  const bracket = findLinkTextEnd(text, index + 2, scan, lineNumber);
  if (bracket < 0) return index + 2;
  const end = text[bracket + 1] === "(" ? findDestinationEnd(text, bracket + 2, scan, lineNumber) : -1;
  return Math.max(bracket, end) + 1;
}

function parseInline(text, scan, lineNumber, marks, source) {
  const nodes = [];
  let buffer = "";
  const flush = () => {
    if (buffer !== "") {
      nodes.push(textNode(buffer, marks));
      buffer = "";
    }
  };

  let index = 0;
  while (index < text.length) {
    const character = text[index];

    if (character === "\\") {
      const next = text[index + 1];
      if (next !== undefined && PUNCTUATION_RE.test(next)) {
        buffer += next;
        index += 2;
        continue;
      }
      buffer += character;
      index += 1;
      continue;
    }

    if (character === HARD_BREAK) {
      flush();
      nodes.push({ type: "hardBreak" });
      index += 1;
      continue;
    }

    const entity = character === "&" ? ENTITY_RE.exec(text.slice(index)) : null;
    if (entity) {
      reportInlineIssue(fail(
        CODES.markdownEntity,
        "HTML entity",
        "HTML entities are outside the supported subset; write the character itself.",
        inlineSourceLine(source, index, lineNumber),
      ), source);
      index += entity[0].length;
      continue;
    }

    if (character === "<") {
      const rest = text.slice(index);
      const autolink = AUTOLINK_RE.exec(rest);
      if (autolink) {
        reportInlineIssue(fail(
          CODES.markdownAutolink,
          "autolink",
          "Autolinks are outside the supported subset; write [text](url).",
          inlineSourceLine(source, index, lineNumber),
        ), source);
        index += autolink[0].length;
        continue;
      }
      if (HTML_TAG_RE.test(rest)) {
        reportInlineIssue(fail(
          CODES.markdownHtml,
          "inline HTML",
          "Inline HTML is outside the supported subset; it would publish verbatim and unsanitised.",
          inlineSourceLine(source, index, lineNumber),
        ), source);
        index = Math.max(index, text.indexOf(">", index + 1)) + 1;
        continue;
      }
      buffer += character;
      index += 1;
      continue;
    }

    if (character === "`") {
      const span = matchCodeSpan(text, index, scan, inlineSourceLine(source, index, lineNumber));
      if (span) {
        flush();
        nodes.push(textNode(normalizeCodeSpan(span.content), [...marks, { type: "code" }]));
        index = span.end;
        continue;
      }
      buffer += character;
      index += 1;
      continue;
    }

    if (character === "!" && text[index + 1] === "[") {
      const sourceLine = inlineSourceLine(source, index, lineNumber);
      reportInlineIssue(fail(
        CODES.markdownImage,
        "inline image",
        isRecipeStepSource(source)
          ? recipeStepUnsupportedContentMessage("inlineImage")
          : "An image must stand alone in its own block; the document model has no inline image.",
        sourceLine,
      ), source);
      index = inlineImageEnd(text, index, scan, sourceLine);
      continue;
    }

    if (character === "[") {
      if (text[index + 1] === "^") {
        reportInlineIssue(fail(
          CODES.markdownFootnote,
          "footnote",
          "Footnotes are outside the supported Markdown subset.",
          inlineSourceLine(source, index, lineNumber),
        ), source);
        index = Math.max(index, text.indexOf("]", index + 2)) + 1;
        continue;
      }
      const link = parseLink(text, index, scan, lineNumber, marks, source);
      if (link) {
        flush();
        nodes.push(...link.nodes);
        index = link.end;
        continue;
      }
      buffer += character;
      index += 1;
      continue;
    }

    const emphasis = parseEmphasis(text, index, scan, lineNumber, marks, source);
    if (emphasis) {
      flush();
      nodes.push(...emphasis.nodes);
      index = emphasis.end;
      continue;
    }

    buffer += character;
    index += 1;
  }

  flush();
  return mergeText(nodes);
}

/** CommonMark strips one space from each end of a code span that has both. */
function normalizeCodeSpan(content) {
  if (content.length > 2 && content.startsWith(" ") && content.endsWith(" ") && content.trim() !== "") {
    return content.slice(1, -1);
  }
  return content;
}

// Longest delimiter first: `***strong emphasis***` has to be recognised
// before the `**` and `*` runs inside it, or its asterisks end up as literal
// text either side of a half-marked run.
const EMPHASIS_DELIMITERS = Object.freeze([
  { delimiter: "***", types: Object.freeze(["bold", "italic"]), underscore: false },
  { delimiter: "___", types: Object.freeze(["bold", "italic"]), underscore: true },
  { delimiter: "~~", types: Object.freeze(["strike"]), underscore: false },
  { delimiter: "**", types: Object.freeze(["bold"]), underscore: false },
  { delimiter: "__", types: Object.freeze(["bold"]), underscore: true },
  { delimiter: "*", types: Object.freeze(["italic"]), underscore: false },
  { delimiter: "_", types: Object.freeze(["italic"]), underscore: true },
]);

function parseEmphasis(text, index, scan, lineNumber, marks, source) {
  for (const candidate of EMPHASIS_DELIMITERS) {
    if (!text.startsWith(candidate.delimiter, index)) continue;
    if (!isFlanking(text, index, candidate.delimiter.length)) continue;
    // `_` never opens emphasis inside a word, so snake_case_identifiers stay
    // literal instead of turning into silent italics.
    if (candidate.underscore && index > 0 && !/[\s\p{P}]/u.test(text[index - 1])) continue;
    if (candidate.types.some((type) => marks.some((mark) => mark.type === type))) continue;
    const from = index + candidate.delimiter.length;
    const close = findClosing(text, from, candidate.delimiter, candidate.underscore, scan, inlineSourceLine(source, index, lineNumber));
    if (close < 0) continue;
    const inner = text.slice(from, close);
    if (inner.trim() === "") continue;
    return {
      nodes: parseInline(inner, scan, lineNumber, [...marks, ...candidate.types.map((type) => ({ type }))], sliceInlineSource(source, from)),
      end: close + candidate.delimiter.length,
    };
  }
  return undefined;
}

function parseLink(text, index, scan, lineNumber, marks, source) {
  const line = inlineSourceLine(source, index, lineNumber);
  const textEnd = findLinkTextEnd(text, index + 1, scan, line);
  if (textEnd < 0) return undefined;
  const after = text[textEnd + 1];
  if (after === "[") {
    reportInlineIssue(fail(
      CODES.markdownReferenceLink,
      "reference link",
      "Reference-style links are outside the supported subset; write the URL inline.",
      line,
    ), source);
    const referenceEnd = findLinkTextEnd(text, textEnd + 2, scan, line);
    return { nodes: [], end: Math.max(textEnd + 1, referenceEnd) + 1 };
  }
  if (after !== "(") return undefined;

  const destinationEnd = findDestinationEnd(text, textEnd + 2, scan, line);
  if (destinationEnd < 0) return undefined;
  const destination = text.slice(textEnd + 2, destinationEnd).trim();
  const isAllowedDestination = isRecipeStepSource(source) ? isRecipeStepLinkHref : isSafeUrl;
  const before = source?.issues?.length;
  let refusal;
  if (marks.some((mark) => mark.type === "link")) {
    refusal = "Links cannot be nested.";
  } else if (destination.startsWith("<")) {
    refusal = "Pointy-bracket link destinations are outside the supported subset; write the URL directly.";
  } else if (/\s/u.test(destination)) {
    refusal = isRecipeStepSource(source)
      ? "Use a plain link destination and put the title in attribute braces."
      : "Link titles are outside the supported subset; the document model has nowhere to put one.";
  } else if (destination === "" || !isAllowedDestination(destination)) {
    refusal = "A link destination must be a safe HTTP(S), mailto, tel, non-protocol-relative root, fragment, query, or relative URL without backslashes or ASCII controls; the renderer drops an unsafe link and publishes only its text.";
  }
  if (refusal !== undefined) reportInlineIssue(fail(CODES.markdownLink, "link", refusal, line), source);

  const options = parseLinkAttributes(text, destinationEnd + 1, line, source);
  const attrs = { href: destination, ...options?.attrs };
  const inner = text.slice(index + 1, textEnd);
  const innerMarks = refusal === undefined ? [...marks, { type: "link", attrs }] : marks;
  const nodes = parseInline(inner, scan, lineNumber, innerMarks, sliceInlineSource(source, index + 1));
  if (nodes.length === 0 && before === source?.issues?.length) {
    reportInlineIssue(fail(CODES.markdownLink, "link", "A link must have text.", line), source);
  }
  return { nodes, end: options ? options.end : destinationEnd + 1 };
}

/** Where the first attribute that is not a double-quoted name="value" pair starts in the braces, else the brace. */
function malformedAttributeOffset(rest, recipeStep) {
  const close = rest.indexOf("}");
  if (close === -1) return 0;
  const body = rest.slice(1, close);
  const well = recipeStep ? /\s*[A-Za-z][\w-]*="[^"\\{}]*"/yu : /\s*(?:rel|target)="[^"\\{}]*"/yu;
  let at = 0;
  for (;;) {
    well.lastIndex = at;
    const found = well.exec(body);
    if (!found) break;
    at = well.lastIndex;
  }
  const rest2 = body.slice(at);
  const lead = rest2.length - rest2.trimStart().length;
  return rest2.trim() === "" ? 0 : 1 + at + lead;
}

/**
 * The optional `{rel="sponsored nofollow" target="_blank"}` right after a
 * link's destination (TR01190), either attribute alone or both in any order.
 * Braces that start `{rel=` or `{target=` are attributes and must be well
 * formed; any other brace after a link stays literal text.
 */
function parseLinkAttributes(text, from, lineNumber, source) {
  const recipeStep = isRecipeStepSource(source);
  const rest = text.slice(from);
  const prefix = recipeStep ? /^\{\s*[A-Za-z][\w-]*\s*=/u : /^\{\s*(?:rel|target)\s*=/u;
  if (!prefix.test(rest)) return undefined;
  const attributes = recipeStep ? /^\{((?:\s*[A-Za-z][\w-]*="[^"\\{}]*")+)\s*\}/u
    : /^\{((?:\s*(?:rel|target)="[^"\\{}]*")+)\s*\}/u;
  const match = attributes.exec(rest);
  const pairs = match ? [...match[1].matchAll(/([A-Za-z][\w-]*)="([^"]*)"/gu)] : [];
  if (!match) {
    reportInlineIssue(fail(
      CODES.markdownLink,
      "link attributes",
      'Write a link\'s attributes right after it as {rel="nofollow" target="_blank"}: each at most once, '
        + "double-quoted. Escape a literal brace as \\{.",
      inlineSourceLine(source, from + malformedAttributeOffset(rest, recipeStep), lineNumber),
    ), source);
    return { attrs: {}, end: from + Math.max(0, rest.indexOf("}")) + 1 };
  }
  const attrs = {};
  const seen = new Set();
  for (const pair of pairs) {
    const [, name, value] = pair;
    const line = inlineSourceLine(source, from + 1 + pair.index, lineNumber);
    if (seen.has(name)) {
      reportInlineIssue(fail(CODES.markdownLink, "link attributes", `A link repeats the ${name} attribute.`, line), source);
      continue;
    }
    seen.add(name);
    if (name === "title" && recipeStep) {
      attrs.title = value;
      continue;
    }
    if (name !== "rel" && name !== "target") {
      reportInlineIssue(fail(CODES.markdownLink, "link attributes", `A recipe step link does not support the ${name} attribute.`, line), source);
      continue;
    }
    if (name === "target") {
      const target = value.trim().toLowerCase();
      if (!LINK_TARGETS.includes(target)) {
        reportInlineIssue(fail(
          CODES.linkTarget,
          "link target",
          `A link's target is "_blank" (open in a new tab) or "_self"; "${value}" is not one.`,
          line,
        ), source);
        continue;
      }
      attrs.target = target;
      continue;
    }
    const tokens = value.trim().toLowerCase().split(/\s+/u).filter(Boolean);
    const unknown = tokens.filter((token) => !LINK_REL_TOKENS.includes(token));
    if (tokens.length === 0 || unknown.length > 0) {
      reportInlineIssue(fail(
        CODES.linkRel,
        "link rel",
        `A link's rel takes space-separated link types from ${LINK_REL_TOKENS.join(", ")}; ${
          unknown.length
            ? `${unknown.map((token) => `"${token}"`).join(", ")} ${unknown.length === 1 ? "is" : "are"} not one`
            : "this one is empty"
        }.`,
        line,
      ), source);
      continue;
    }
    // Vocabulary order, so a written rel can never read as the editor's old
    // default ("noopener noreferrer nofollow"), which means no choice.
    attrs.rel = LINK_REL_TOKENS.filter((token) => tokens.includes(token)).join(" ");
  }
  return { attrs, end: from + match[0].length };
}

// The same unbounded scan as `findLinkTextEnd`, and quadratic for the same
// reason: an unbalanced opening parenthesis searches to the end of the block.
function findDestinationEnd(text, from, scan, lineNumber) {
  let depth = 0;
  let index = from;
  while (index < text.length) {
    if ((scan.remaining -= 1) < 0) throw scanExhausted(lineNumber);
    const character = text[index];
    if (character === "\\") {
      index += 2;
      continue;
    }
    if (character === "(") depth += 1;
    if (character === ")") {
      if (depth === 0) return index;
      depth -= 1;
    }
    index += 1;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

function unescapePunctuation(text) {
  return text.replace(/\\([!-/:-@[-`{-~])/gu, "$1");
}

/**
 * Builds a `taprootImage` node from `![alt](reference)`. Like every Markdown
 * image it carries `"src": ""` and `"urls": []`; see `resolveAuthoredImage`.
 */
async function imageNode(alt, reference, context, line) {
  const resolved = await resolveAuthoredImage(unescapePunctuation(reference), context, line);
  const attrs = {
    imageId: resolved.imageId,
    src: "",
    urls: [],
    alt: unescapePunctuation(alt) || resolved.alt,
  };
  if (resolved.width !== undefined) attrs.width = resolved.width;
  if (resolved.height !== undefined) attrs.height = resolved.height;
  return { type: "taprootImage", attrs };
}

/**
 * The one way Markdown turns a media path into an image: body images,
 * component image fields and section images all resolve here (TR01187).
 *
 * The record always carries `"src": ""` and `"urls": []`, whatever the
 * resolver reported for delivery URLs. `PageImageDeliveryRewriter` fills them
 * from the image id at read time, but only where the keys already exist, so
 * they must be present and must not hold a URL this CLI invented: an image
 * missing the keys renders blank, and a hand-built URL is one the site cannot
 * sign. Width and height are left out when the media record does not know them.
 */
async function resolveAuthoredImage(source, context, line, field) {
  if (source.length > CONTENT_LIMITS.imageReferenceLength) {
    throw fail(CODES.markdownImage, "image", "The image reference is too long.", line.number);
  }

  let resolved;
  try {
    resolved = await context.resolveImage(source);
  } catch (error) {
    // The resolver talks to the API, so its message can carry a presigned URL
    // or the credential. It travels as `cause` and never into the diagnostic.
    throw fail(
      CODES.markdownImage,
      "image",
      `The image '${identifier(source)}'${field ? ` at ${field}` : ""} could not be resolved. `
        + "Record it in .taproot-site-media.json: 'media upload' does that in a workspace, and a fixture lists it "
        + "in its own copy.",
      line.number,
      error,
    );
  }
  if (!isPlainObject(resolved) || !isUuid(resolved.imageId)) {
    throw fail(
      CODES.markdownImage,
      "image",
      `Resolving the image '${identifier(source)}' produced no image id.`,
      line.number,
    );
  }
  const dimension = (value) => (Number.isSafeInteger(value) && value > 0 ? value : undefined);
  const width = dimension(resolved.width);
  const height = dimension(resolved.height);
  return {
    imageId: resolved.imageId,
    src: "",
    urls: [],
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    alt: typeof resolved.alt === "string" ? resolved.alt : "",
  };
}

/** A component or section image field in Markdown: a media path, or null. */
async function authoredImageField(value, path, context, line, label) {
  if (value === null) return null;
  if (typeof value !== "string" || value === "") {
    throw fail(
      CODES.markdownImage,
      label,
      `${path} takes a media path such as "media/photo.webp", or null. Markdown does not accept the upload record.`,
      line.number,
    );
  }
  return await resolveAuthoredImage(value, context, line, path);
}

function parseJsonOrUndefined(source) {
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * The converter's own gate. Every document this module returns has been
 * through `validateDocument`, so a converter bug surfaces here — named, with
 * the offending path — rather than as a page that publishes and renders wrong.
 * Exported for the tests that prove the gate is wired, not for callers.
 */
export function assertConvertedDocument(document) {
  const { errors } = validateDocument(document);
  if (errors.length === 0) return;
  const [first] = errors;
  throw new SiteAuthoringError(
    CODES.markdownInvariant,
    `The converted document failed validation at '${first.path}' with ${first.code}. `
      + "That is a bug in the Markdown converter, not in the source document.",
    { field: first.code },
  );
}

/**
 * One refusal for the recovered section problems and, when one stopped the conversion, that last error. The
 * top-level code, field and message are the first recovered problem's own (TR01427).
 */
function sectionProblemsError(recovered, stopping) {
  const [first] = recovered;
  return new SiteAuthoringError(first.code, first.message, { field: first.field })
    .withProblems([...recovered, ...stopping]);
}

/**
 * The checks every parsed document passes, in order; the first failure is returned, not thrown, so the
 * recovery path and the normal path share one list (TR01427). A recipe step skips them: it is a fragment.
 */
function firstPostParseFailure(document) {
  if (!documentIsPresent(document)) {
    return fail(
      CODES.markdownEmpty,
      "document",
      "The Markdown source produced an empty page body. A page needs text, an image, a component block, or inline facts.",
    );
  }
  const columns = validateColumnsBody(document);
  if (columns.errors.length > 0) {
    return fail(CODES.markdownColumns, columns.errors[0].path, "The columns layout has invalid nesting or exceeds its structural limits.");
  }
  try {
    assertConvertedDocument(document);
  } catch (error) {
    return error;
  }
  return undefined;
}

/**
 * Converts a Markdown document into a ProseMirror page body.
 *
 * `resolveImage(reference)` is called once per image with the raw reference
 * from `![alt](reference)` and must resolve to `{ imageId, src, urls, width,
 * height, alt }` — an already-uploaded image, resolved by `media upload` — or
 * throw. Only `imageId`, `width`, `height`, and `alt` are read: see
 * `imageNode` for why the delivery hints are deliberately discarded.
 */
export async function markdownToProseMirror(markdown, options = {}) {
  const resolveImage = options?.resolveImage;
  if (typeof resolveImage !== "function") {
    throw fail(
      CODES.markdownResolveImage,
      "resolveImage",
      "markdownToProseMirror requires a resolveImage(reference) callback.",
    );
  }
  if (typeof markdown !== "string") {
    throw fail(CODES.markdownInput, "markdown", "The Markdown source must be a string.");
  }
  if (Buffer.byteLength(markdown, "utf8") > CONTENT_LIMITS.markdownBytes) {
    throw fail(
      CODES.markdownInput,
      "markdown",
      `The Markdown source exceeds ${CONTENT_LIMITS.markdownBytes} bytes.`,
    );
  }

  const recipeStepIssues = options.recipeStep === true ? [] : undefined;
  // A page file's body starts below its front matter, so errors name the file's own lines (TR01427).
  const lines = toLines(markdown, options.firstLine ?? 1);
  if (recipeStepIssues === undefined) rejectFrontMatter(lines);
  const sectionProblems = options.recoverSectionProblems === true && recipeStepIssues === undefined ? [] : undefined;
  let content;
  try {
    content = await parseBlocks(
      lines,
      { resolveImage, scan: createScanBudget(), blockPlacement: "root", recipeStepIssues, sectionProblems },
      0,
    );
  } catch (error) {
    if (sectionProblems?.length > 0 && error instanceof SiteAuthoringError) {
      throw sectionProblemsError(sectionProblems, problemsOf(error));
    }
    throw error;
  }
  const document = { type: "doc", content };
  const failure = recipeStepIssues === undefined ? firstPostParseFailure(document) : undefined;
  if (sectionProblems?.length > 0) {
    // The recovered sections still get every normal check, so one run reports all of it.
    throw sectionProblemsError(sectionProblems, failure === undefined ? [] : problemsOf(failure));
  }
  if (recipeStepIssues !== undefined) {
    recipeStepIssues.sort((left, right) => left.line - right.line);
    return { doc: document, recipeStepIssues };
  }
  if (failure !== undefined) throw failure;
  return { doc: normalizeColumnsBody(document).body };
}
