import { ANALYTICS_REFERENCE } from "./workflow-analytics.js";
import { ARTWORK_REFERENCE } from "../artwork-reference.js";
import { shippedFixtureDirectory } from "../fixture-contract.js";
import { DELIVERY_REFERENCE } from "./workflow-delivery.js";
import { FIXTURE_REFERENCE, shippedFixtureManifest } from "./workflow-fixture.js";
import { FORMS_REFERENCE } from "./workflow-forms.js";
import { IMPORT_REFERENCE } from "./workflow-import.js";
import { LINK_REFERENCE } from "./workflow-link.js";
import { MARKETING_REFERENCE } from "./workflow-marketing.js";
import { MEDIA_REFERENCE } from "./workflow-media.js";
import { NAV_REFERENCE } from "./workflow-nav.js";
import { NOTIFY_REFERENCE } from "./workflow-notify.js";
import { PREVIEW_REFERENCE } from "./workflow-preview.js";
import { REDIRECTS_REFERENCE } from "./workflow-redirects.js";
import { SCHEDULE_REFERENCE } from "./workflow-schedule.js";
import { SOCIAL_REFERENCE } from "./workflow-social.js";
import { STRUCTURED_DATA_REFERENCE } from "./workflow-structured-data.js";
import { TASKS_REFERENCE } from "./workflow-tasks.js";
import { WALKTHROUGH_REFERENCE } from "./workflow-walkthrough.js";

const WORKFLOW_REFERENCES = Object.freeze({
  artwork: ARTWORK_REFERENCE,
  "structured-data": STRUCTURED_DATA_REFERENCE,
  import: IMPORT_REFERENCE,
  delivery: DELIVERY_REFERENCE,
  walkthrough: WALKTHROUGH_REFERENCE,
  nav: NAV_REFERENCE,
  redirects: REDIRECTS_REFERENCE,
  forms: FORMS_REFERENCE,
  marketing: MARKETING_REFERENCE,
  link: LINK_REFERENCE,
  analytics: ANALYTICS_REFERENCE,
  media: MEDIA_REFERENCE,
  preview: PREVIEW_REFERENCE,
  schedule: SCHEDULE_REFERENCE,
  social: SOCIAL_REFERENCE,
  tasks: TASKS_REFERENCE,
  notify: NOTIFY_REFERENCE,
  fixture: FIXTURE_REFERENCE,
});

export function getWorkflowReference(topic) {
  if (!Object.hasOwn(WORKFLOW_REFERENCES, topic)) return undefined;
  const reference = WORKFLOW_REFERENCES[topic];
  if (topic !== "fixture") return reference;
  const example = shippedFixtureManifest();
  // The directory is resolved from this package rather than from the caller's
  // directory, so the path is right for a global install as well as a
  // checkout. Both it and the example are reported only when the fixture is
  // actually present: a pruned install has nothing to locate or to validate.
  return example === undefined
    ? reference
    : Object.freeze({ ...reference, fixtureDirectory: shippedFixtureDirectory(), example });
}
