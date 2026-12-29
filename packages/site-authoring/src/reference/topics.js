import { CLI_BINARY_NAME } from "../constants.js";

export const REFERENCE_TOPICS = Object.freeze([
  Object.freeze({ name: "pages", usage: `${CLI_BINARY_NAME} help pages`, summary: "List page types and the command that refreshes page block choices." }),
  Object.freeze({
    name: "page",
    usage: `${CLI_BINARY_NAME} help page <page-type>`,
    summary: "Describe one page type.",
  }),
  Object.freeze({
    name: "structured-data",
    usage: `${CLI_BINARY_NAME} help structured-data`,
    summary: "Add, validate, and preview JSON-LD overrides for pages and places.",
  }),
  Object.freeze({
    name: "sections",
    usage: `${CLI_BINARY_NAME} help sections`,
    summary: "Describe free-form sections: fields, photo backgrounds, decorations, contexts, and where each block may sit.",
  }),
  Object.freeze({
    name: "components",
    usage: `${CLI_BINARY_NAME} help components`,
    summary: "List free-form components.",
  }),
  Object.freeze({
    name: "component",
    usage: `${CLI_BINARY_NAME} help component <component-type>`,
    summary: "Describe one component schema and show a valid example.",
  }),
  Object.freeze({ name: "designs", usage: `${CLI_BINARY_NAME} help designs`, summary: "List composable design blueprints." }),
  Object.freeze({
    name: "design",
    usage: `${CLI_BINARY_NAME} help design <design-type>`,
    summary: "Describe one composable design blueprint.",
  }),
  Object.freeze({ name: "nav", usage: `${CLI_BINARY_NAME} help nav`, summary: "Describe nav.json item shapes." }),
  Object.freeze({
    name: "redirects",
    usage: `${CLI_BINARY_NAME} help redirects`,
    summary: "Author redirects.json: entry shape, normalization, and the refusals.",
  }),
  Object.freeze({
    name: "forms",
    usage: `${CLI_BINARY_NAME} help forms`,
    summary: "Author a form as forms/<key>.json: file shape, field types, validate, pull, push, and placing it on a page.",
  }),
  Object.freeze({
    name: "marketing",
    usage: `${CLI_BINARY_NAME} help marketing`,
    summary: "Keep a site's campaigns and placements as marketing/*.json: file shape, pull, push, archive, and what an agent may do.",
  }),
  Object.freeze({
    name: "link",
    usage: `${CLI_BINARY_NAME} help link`,
    summary: "Build a tracked address: path, source, optional campaign and placement; what counts and when it goes live.",
  }),
  Object.freeze({
    name: "analytics",
    usage: `${CLI_BINARY_NAME} help analytics`,
    summary: "Read a site's visit report: periods, what each figure means, and how to use it.",
  }),
  Object.freeze({
    name: "media",
    usage: `${CLI_BINARY_NAME} help media`,
    summary: "Describe media selection, naming, and where the uploaded media is recorded.",
  }),
  Object.freeze({
    name: "preview",
    usage: `${CLI_BINARY_NAME} help preview`,
    summary: "The no-deploy design loop: render up to five pages under the draft theme, with limits and recovery.",
  }),
  Object.freeze({
    name: "schedule",
    usage: `${CLI_BINARY_NAME} help schedule`,
    summary: "Publish pages at a set time: time zone, approve and schedule, reschedule, cancel, and every code.",
  }),
  Object.freeze({
    name: "social",
    usage: `${CLI_BINARY_NAME} help social`,
    summary: "Submit and change posts for a social network, which a manager approves: times, images, states and every refusal.",
  }),
  Object.freeze({
    name: "tasks",
    usage: `${CLI_BINARY_NAME} help tasks`,
    summary: "Short tasks that AI tools pick up at a set time: the working loop, repeats, and every refusal.",
  }),
  Object.freeze({
    name: "notify",
    usage: `${CLI_BINARY_NAME} help notify`,
    summary: "Send the site owner a short message from an AI tool: the limits, lost answers and every refusal.",
  }),
  Object.freeze({
    name: "delivery",
    usage: `${CLI_BINARY_NAME} help delivery`,
    summary: "Verify visitor-facing delivery after a deployment: routes, assets, runtime, browser.",
  }),
  Object.freeze({
    name: "walkthrough",
    usage: `${CLI_BINARY_NAME} help walkthrough`,
    summary: "Design a site end to end: select, pull, edit both schemes, validate, push, review staging, promote.",
  }),
  Object.freeze({
    name: "theme",
    usage: `${CLI_BINARY_NAME} help theme [component|--find <text>]`,
    summary: "Design and validate a complete Espalier light/dark theme pair; name a component for its full settable properties, or --find a word in any property's name or description.",
  }),
  Object.freeze({
    name: "tokens",
    usage: `${CLI_BINARY_NAME} help tokens`,
    summary: "See what each semantic color paints and which theme role drives it.",
  }),
  Object.freeze({
    name: "appearance",
    usage: `${CLI_BINARY_NAME} help appearance`,
    summary: "Map site presentation decisions to theme-push workspace fields.",
  }),
  Object.freeze({
    name: "artwork",
    usage: `${CLI_BINARY_NAME} help artwork`,
    summary: "The artwork library and the artwork block: keys, color tokens, contexts, formats, sizes, budget and accessibility.",
  }),
  Object.freeze({
    name: "settings",
    usage: `${CLI_BINARY_NAME} help settings [surfaces]`,
    summary: "Find a pulled setting, app control, rendering and write command. Add surfaces for the panel style schema and examples.",
  }),
  Object.freeze({
    name: "footer",
    usage: `${CLI_BINARY_NAME} help footer`,
    summary: "Author and concurrency-safely push the complete footer document.",
  }),
  Object.freeze({
    name: "import",
    usage: `${CLI_BINARY_NAME} help import`,
    summary: "Import an existing WordPress site from its export: mapping rules, order of work, and what to report.",
  }),
  Object.freeze({
    name: "fonts",
    usage: `${CLI_BINARY_NAME} help fonts [category]`,
    summary: "List the font families a published site can load, for the theme's font fields.",
  }),
  Object.freeze({
    name: "fixture",
    usage: `${CLI_BINARY_NAME} help fixture`,
    summary: "State the offline fixture manifest contract and locate the shipped example.",
  }),
]);
