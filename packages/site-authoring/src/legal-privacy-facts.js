import { SiteAuthoringError } from "./errors.js";

const FACTS_HASH = /^sha256:[a-f0-9]{64}$/u;
const FACT_KEY = /^[a-z][a-z0-9.-]{0,79}$/u;
const LICENSE_TIER = /^[a-z][a-z0-9-]{0,63}$/u;
const BOOLEAN_FIELDS = ["basicAnalytics", "advancedAnalytics", "newsletter", "unlimitedEntitlementOverride"];

export function isPrivacyFactsHash(value) {
  return typeof value === "string" && FACTS_HASH.test(value);
}

function contractError(field) {
  return new SiteAuthoringError("api.privacy_facts_contract", "Taproot returned invalid site privacy facts.", { field });
}

export function normalizeSiteAuthoringLicense(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    (value.tier !== undefined && (typeof value.tier !== "string" || !LICENSE_TIER.test(value.tier))) ||
    BOOLEAN_FIELDS.some((key) => value[key] !== undefined && typeof value[key] !== "boolean")) {
    throw contractError("siteLicense");
  }
  return {
    ...(value.tier === undefined ? {} : { tier: value.tier }),
    basicAnalytics: value.basicAnalytics === true,
    advancedAnalytics: value.advancedAnalytics === true,
    newsletter: value.newsletter === true,
    unlimitedEntitlementOverride: value.unlimitedEntitlementOverride === true,
  };
}

function normalizeFact(fact) {
  if (!fact || typeof fact.key !== "string" || !FACT_KEY.test(fact.key)
    || !boundedText(fact.value) || !boundedText(fact.detail)) {
    throw contractError("facts");
  }
  return { key: fact.key, value: fact.value, detail: fact.detail };
}

function boundedText(value) {
  return typeof value === "string" && value.isWellFormed() && value.trim() !== ""
    && value.length <= 4_096 && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function normalizeSitePrivacyFacts(value) {
  if (!value || value.factsVersion !== 1 || !isPrivacyFactsHash(value.factsHash)
    || !optionalBoolean(value.productionAvailable) || !optionalBoolean(value.newsletterSignupEnabled)) {
    throw contractError("facts");
  }
  return {
    factsVersion: value.factsVersion,
    factsHash: value.factsHash,
    siteLicense: normalizeSiteAuthoringLicense(value.siteLicense),
    productionAvailable: value.productionAvailable === true,
    newsletterSignupEnabled: value.newsletterSignupEnabled ?? null,
    facts: normalizeFacts(value.facts),
  };
}

function optionalBoolean(value) {
  return value === undefined || typeof value === "boolean";
}

function normalizeFacts(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) throw contractError("facts");
  const facts = items.map(normalizeFact);
  if (new Set(facts.map((fact) => fact.key)).size !== facts.length) throw contractError("facts");
  return facts;
}

function eligibility(value) {
  return value ? "included" : "unavailable";
}

export function describeSiteAuthoringLicense(license) {
  const tier = license.tier === undefined ? "no active license" : license.tier[0].toUpperCase() + license.tier.slice(1);
  const override = license.unlimitedEntitlementOverride ? " (unlimited entitlement override active)" : "";
  return `Site license: ${tier}${override}. Basic analytics ${eligibility(license.basicAnalytics)}, `
    + `advanced analytics ${eligibility(license.advancedAnalytics)}, newsletter ${eligibility(license.newsletter)}.`;
}

function label(key) {
  const title = key.replaceAll("-", " ").replace(".", " · ");
  return title[0].toUpperCase() + title.slice(1);
}

export function describePrivacyFact(fact) {
  return `${label(fact.key)} (${fact.value.replaceAll("-", " ")}). ${fact.detail}`;
}

export function formatLegalFacts(result) {
  const { factsVersion, factsHash, siteLicense, facts } = result.privacy;
  const lines = [describeSiteAuthoringLicense(siteLicense), "", `Privacy facts version ${factsVersion}`, `Facts hash ${factsHash}`, ""];
  for (const fact of facts) lines.push(describePrivacyFact(fact));
  return `${lines.join("\n")}\n`;
}
