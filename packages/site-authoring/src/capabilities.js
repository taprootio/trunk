/**
 * The delegation capabilities an exchanged site credential can carry (TR00645).
 *
 * These are the client's copy of `SiteAuthoringKeyEnvelope.CapabilityKeys`, and
 * the copy is deliberate: the CLI has to name them in `--capabilities` help and
 * in `whoami` before it has talked to any server, and a value it cannot print
 * without a network round trip is a value it cannot validate a typo against.
 *
 * The server remains the authority. It refuses anything outside its own
 * envelope rather than trusting this list, so the worst a stale copy here can
 * do is offer a capability the exchange then declines by name — a clear
 * refusal, never a silently wider credential.
 */
export const CAPABILITY_CONTENT = "delegation.content";
export const CAPABILITY_DESIGN = "delegation.design";
export const CAPABILITY_DEPLOYMENTS = "delegation.deployments";
export const CAPABILITY_SOCIAL = "delegation.social";
export const CAPABILITY_TASKS = "delegation.tasks";
export const CAPABILITY_MANAGED_STRUCTURED_DATA = "delegation.managed-structured-data";
export const CAPABILITY_LEGAL_DRAFTS = "delegation.legal-drafts";
export const CAPABILITY_LEGAL_MAP = "delegation.legal-map";

/**
 * A legal draft sign-in holds these, whatever else a site credential can carry.
 * A saved sign-in must match its list exactly, so a longer list here would make
 * the credentials saved by an earlier release unreadable (TR01626).
 */
const LEGAL_GRANT_AUTHORING_CAPABILITIES = Object.freeze([
  CAPABILITY_CONTENT,
  CAPABILITY_DESIGN,
  CAPABILITY_DEPLOYMENTS,
]);

export function legalGrantCapabilities(granted) {
  const capabilities = [...LEGAL_GRANT_AUTHORING_CAPABILITIES, CAPABILITY_LEGAL_DRAFTS];
  if (Array.isArray(granted) && granted.includes(CAPABILITY_LEGAL_MAP)) capabilities.push(CAPABILITY_LEGAL_MAP);
  return capabilities;
}

export const SITE_AUTHORING_CAPABILITIES = Object.freeze([
  CAPABILITY_CONTENT,
  CAPABILITY_DESIGN,
  CAPABILITY_DEPLOYMENTS,
  CAPABILITY_SOCIAL,
  CAPABILITY_TASKS,
]);

/** What each capability lets an exchanged credential do, for help and `whoami`. */
export const SITE_AUTHORING_CAPABILITY_SUMMARIES = Object.freeze({
  "delegation.content": "write pages, media, form definitions, campaigns, and placements, and read visit reports",
  "delegation.design": "set the theme, navigation, and footer",
  "delegation.deployments": "stage and deploy",
  "delegation.social": "submit social posts for the owner's approval, read them, change them, cancel them, and send the site owner a message",
  "delegation.tasks": "write, change, start, complete, postpone, pause, resume, and delete the site's tasks for AI tools, and send the site owner a message",
});
