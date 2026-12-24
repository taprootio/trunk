import {
  DATE_ANCHORS,
  FIELD_TYPES,
  MAX_AFTER_SUBMIT_MESSAGE_LENGTH,
  MAX_CONSENT_LABEL_LENGTH,
  MAX_DATE_OFFSET_DAYS,
  MAX_FIELDS,
  MAX_HINT_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_PLACEHOLDER_LENGTH,
  MAX_SUBMISSION_BYTES,
  MAX_SUBMIT_LABEL_LENGTH,
  RELATIVE_BOUND_GRACE_DAYS,
} from "../_shared/field-validation.js";
import { DEFAULT_SUCCESS_MESSAGE, NEWSLETTER_SUCCESS_MESSAGE } from "../_shared/form-confirmation.js";
import { CLI_BINARY_NAME } from "../constants.js";
import {
  FORMS_DIRECTORY,
  FORM_FILE_EXTENSION,
  FORM_KEY_MAXIMUM_LENGTH,
  FORM_LIMITS,
  FORM_RETENTION_DAYS,
  FORM_SINKS,
} from "../forms-contract.js";

// The date-limit examples `help forms` prints; tests run them through the form validator.
export const FORM_DATE_WINDOW_FIELD = Object.freeze({
  id: "visit_day",
  type: "date",
  label: "Day of your visit",
  min: Object.freeze({ from: "today" }),
  max: Object.freeze({ from: "today", offset_days: 30 }),
});
export const FORM_NEXT_MONTH_FIELD = Object.freeze({
  id: "start_day",
  type: "date",
  label: "A day next month",
  min: Object.freeze({ from: "start_of_next_month" }),
  max: Object.freeze({ from: "end_of_next_month" }),
});

export const FORMS_REFERENCE = Object.freeze({
  title: "Form workspace contract",
  summary: `A form is one JSON file, ${FORMS_DIRECTORY}/<key>${FORM_FILE_EXTENSION}. 'forms validate' proves it offline, `
    + "'forms push' creates or updates it on the site, and 'forms pull' reads the site's copy back.",
  usage: `${CLI_BINARY_NAME} forms validate [key...] | ${CLI_BINARY_NAME} forms pull | ${CLI_BINARY_NAME} forms push [key...]`,
  details: Object.freeze([
    `Run 'pull' once first: 'forms pull' and 'forms push' need the pulled workspace's manifest, which records the `
    + "version of each form this workspace last saw. 'forms validate' needs only taproot-site.json.",
    `The file is { key, name, sink, retention_days, notify_owner, definition }. key must equal the file's name `
    + `and is lowercase letters, digits, and single hyphens, at most ${FORM_KEY_MAXIMUM_LENGTH} characters. name is `
    + `1 to ${FORM_LIMITS.nameCharacters} characters and unique on the site, ignoring case: two files, or a file and another form on the site, with the same name `
    + "are refused (forms.name_duplicate, forms.name_taken) before anything is written. "
    + `sink is one of ${FORM_SINKS.join(", ")} and defaults to `
    + "'none' (store submissions only); 'newsletter' requests double-opt-in confirmation for the contact address. "
    + "A newsletter sink requires exactly one email field, and it must be required. A consent checkbox is optional: with none, submitting the form is the signup and the confirmation email is the proof. "
    + "A form that has consent checkboxes needs every one of them checked. "
    + "If forms push reports forms.newsletter_disabled, use sink: none or ask a Taproot platform administrator to enable "
    + "Newsletter sink enabled under Site Forms. "
    + `retention_days is ${FORM_RETENTION_DAYS.minimum} to ${FORM_RETENTION_DAYS.maximum} (a site's plan may cap it lower): `
    + "submissions are deleted that many days after they arrive. Leave it out and the site chooses on creation (its "
    + "plan's default, usually 365) and keeps the current value on an update. Shortening it deletes the submissions that fall outside it, "
    + "so a key cannot do it; the site refuses it, and an owner or admin must make that change.",
    "For a newsletter signup, the site needs a license that includes newsletters, a saved physical mailing address "
    + "and an enabled Newsletter. Place the form on a published page. On the live site, a visitor submits the "
    + "contact email (and consent, when the form has a consent field), then follows the confirmation link in their inbox. Staging test submissions "
    + "send no confirmation email and do not add subscribers. In Newsletter → Subscribers "
    + "the address stays pending until it confirms. To route confirmed readers to a specific manual audience, "
    + "choose an active audience in the form editor or set definition.newsletter_audience_id to that audience's ID. "
    + "The confirmation adds the reader to the chosen audience. Leave the after-submit message out and a newsletter form says "
    + `'${NEWSLETTER_SUCCESS_MESSAGE}' The words are the same for a new, a pending and a confirmed address, so they never tell a visitor who is on the list. `
    + "A message or page of your own replaces them. A staging test shows the same words, beside the staging notice.",
    "For a reusable newsletter signup, put heading, introduction, context and finePrint beside formKey in the reusable Form definition in settings/reusable-blocks.json. "
    + "Place the block with just reusableKey. Edit the definition once, then include publishing preferences in the next stage. "
    + "Pair finePrint.linkLabel with finePrint.linkUrl. Use taproot-legal:privacy for the mapped policy or a path such as /privacy for a literal link. See help component form for the inline fields.",
    "In Newsletter → Templates, publish an email template version. In Campaigns, create a draft, choose that "
    + "version and a saved audience or all eligible subscribers, write the issue, preview it and send a test. "
    + "Then send or schedule the campaign. Every campaign includes unsubscribe links for that site's newsletter.",
    "Use Newsletter → Subscribers → Export subscribers to download addresses, subscription status and consent "
    + "history as CSV. Form submission retention controls the Forms inbox separately from newsletter consent "
    + "and subscription history. Unsubscribing stops this site's newsletter sends. Subscription erasure removes identifying "
    + "newsletter records while keeping anonymous delivery counts.",
    "notify_owner is an optional top-level boolean, independent of the sink. New forms default to false; omitting it "
    + "on an existing form preserves the site's preference. It opts into hourly counts-only email to the current site "
    + "account owner, never visitor answers or addresses. This setting takes effect without a new version or publishing. "
    + "Delivery also requires Taproot's rollout and email provider readiness; opt-in enables neither, and earlier submissions are not backfilled.",
    `definition is { fields, contact_field?, submitters?, submit_label?, after_submit? } (contact_field only with several email fields). Each field is { id, type, label, hint?, ...constraints }; the closed `
    + `field types are ${FIELD_TYPES.join(", ")}. hint is optional helper text of up to ${MAX_HINT_LENGTH} `
    + "characters, drawn under the field on the published form. The published form marks a required field itself: a visible label "
    + "ends with ' *'. Use the field label or hint for the visitor's instructions. The "
    + "stored label stays exactly as written. "
    + `The six text-like types (text, long_text, email, tel, url, number) also take placeholder, text of up to ${MAX_PLACEHOLDER_LENGTH} `
    + "characters shown inside the empty box, and hide_label, a boolean that hides the label from view while it still names the field for a screen reader. "
    + "With hide_label and no placeholder, the label shows inside the box. A hidden label carries no required mark, so the error on an empty required field names it, as in 'Email address is required.' A placeholder is drawn softer than typed text, or slanted where the field leaves no room for a softer color. Every other type refuses both as unknown_constraint. "
    + `At most ${MAX_FIELDS} fields and ${MAX_SUBMISSION_BYTES} bytes `
    + "per submission. There are no author-supplied regular expressions: use 'format' from its closed list. "
    + "The exact constraints per type are in shared/field-schema.json, which 'forms validate' enforces by "
    + "running the same validator the published form and the site use. Each refusal names the field path and a "
    + "stable code such as duplicate_id or unknown_constraint.",
    "A date field's min and max are each a fixed 'YYYY-MM-DD' date or a relative limit, { from, offset_days? }. "
    + `from is one of ${DATE_ANCHORS.join(", ")}, the site's calendar date today or that day of this or next month; `
    + `offset_days is a whole number of days from -${MAX_DATE_OFFSET_DAYS} to ${MAX_DATE_OFFSET_DAYS} (default 0; a `
    + "year either way covers a leap year, and further out is a fixed date). There is no expression language. "
    + "'Today' is the site's date in the site's time zone, which is UTC until one is set ('taproot-site schedule "
    + "defaults --time-zone <Zone>' or Site settings); 'pull' shows it as timeZone in settings/site-publishing-preferences.json, read-only there. "
    + "The published form sets the date picker's limits when the page loads and checks them again when the visitor "
    + `submits; the site lets a relative minimum reach back ${RELATIVE_BOUND_GRACE_DAYS} day so a visitor who loaded `
    + "the page before midnight and submits after it is not refused for a date the page offered (a relative maximum "
    + `and a fixed date are never loosened). Within the next 30 days: ${JSON.stringify(FORM_DATE_WINDOW_FIELD)}. `
    + `A day next month: ${JSON.stringify(FORM_NEXT_MONTH_FIELD)}. A fixed and a relative limit may be mixed. 'forms `
    + "validate' refuses an unknown anchor or an offset out of range as invalid_constraint, and a minimum after the "
    + "maximum as min_exceeds_max only when both are fixed dates or both start from the same anchor; other pairs "
    + "depend on the day and are not compared.",
    `submit_label is the text on the submit button, up to ${MAX_SUBMIT_LABEL_LENGTH} characters; leave it out for "Send". `
    + "after_submit says what the visitor sees once a response is sent. Leave it out, or write "
    + `{ "show": "message" }, for Taproot's own confirmation: '${DEFAULT_SUCCESS_MESSAGE}', or the newsletter words above on a form with the newsletter sink. { "show": "message", "message": "..." } replaces `
    + `its words (up to ${MAX_AFTER_SUBMIT_MESSAGE_LENGTH} characters, line breaks kept). { "show": "page", `
    + `"page_path": "/thanks" } sends the visitor to that page on this site instead. The page is written as `
    + "its path: a leading slash, no trailing slash, '/' for the home page. 'forms push' looks the page up "
    + "and stores it by its resource id, so the form keeps pointing at the page if it is renamed, and 'forms "
    + "pull' writes the page's current path back. A page_resource_id is accepted in place of page_path, and a "
    + "pull keeps it only for a page that no longer exists. A file whose page_path names no page on the site is "
    + "refused as forms.page_not_found, so push the page first. It need not be published to save the form, but "
    + "a deploy whose release does not publish that page is refused, naming the form and the page. The path in "
    + "each release is the one the page has in that release, so the published form never asks the site where "
    + "to go. The page must be one you created, the home page included: a generated page (a folder index or "
    + "the published archive), the 404 page, a legal page (help page legal) and an integration-managed page are refused as forms.page_not_allowed. The button text and the confirmation belong to the form, not to the page that places it: "
    + "a direct form block takes formKey and optional placement presentation. Compact layout needs a form whose only fields are a required contact email and, optionally, one consent checkbox.",
    'For an embedded form, use width "reading", "content" or a custom rem value as a string, such as "47.25". '
    + "A page reference can override a reusable Form width, and an omitted placement width inherits. "
    + "Set the site default under Settings > Features > Form appearance or in site-publishing-preferences.json. "
    + "A change applies after deployment. See help component form and help settings for width and precedence.",
    "On a form open to anyone, the contact address is the value of one email field, stored with each submission. That is what lets the "
    + "owner find and delete every row for a visitor who asks. With exactly one email field, that field is the "
    + "contact address and the file leaves contact_field out (a file that names it anyway is accepted, and a pull "
    + "writes it without). With two or more email fields, contact_field must name one of them; leaving it out is "
    + "refused as contact_field_required. A form with no email field has no contact address, and contact_field "
    + "there is refused as invalid_contact_field.",
    "submitters says who can send the form. Leave it out for anyone. { \"who\": \"signed_in\" } asks the visitor to "
    + "sign in with a Taproot account. { \"who\": \"members\" } asks for any membership on this site, and "
    + "{ \"who\": \"members\", \"membership_slugs\": [\"supporter\"] } for one of the 1 to 20 memberships listed. A "
    + "membership's slug is the Slug shown when you edit it under Memberships. Each response then "
    + "shows who sent it, and the account's address is the contact address, so contact_field is refused as "
    + "contact_field_not_used. An email field is an ordinary question there. A newsletter form takes anyone, so submitters "
    + "is refused with the newsletter sink. Saving a members form needs a license that includes memberships, and "
    + "naming a paid membership needs Grow or Scale; 'forms validate' cannot check either, or that a slug exists.",
    `A consent field's label is the exact words the visitor agrees to, up to ${MAX_CONSENT_LABEL_LENGTH} characters `
    + `(every other field's label is at most ${MAX_LABEL_LENGTH}). Consent checkboxes are always required, and `
    + "a consent field rejects the required key, including required: true. A form has no separate consent text. "
    + "Each version freezes the labels, and every submission records the hash of each consent field's label as "
    + "the visitor saw it, so a response shows what each box agreed to.",
    "Editing a definition appends a version on the site; versions are never changed. A page keeps the form "
    + "version it was published with until the next deploy, and a rollback restores the form it shipped with.",
    "definition.presentation optionally overrides the site's form appearance: background, border and shadow are "
    + "optional booleans. Omit a property to inherit the corresponding site preference (formBoxBackground, "
    + "formBoxBorder, formBoxShadow). False turns that surface choice off. Site defaults are background on, "
    + "border off and shadow on. Use formBoxBorderColor in site publishing preferences for the panel outline. "
    + "Use a placement's compact.edgeToEdge or compact.borderWidth at the phone breakpoint, including zero for no border. "
    + "Omit presentation when it has no choices. The release freezes the form choices and the site defaults.",
    "Both verbs write the file in one canonical key order, so a pulled file pushed back unchanged reports "
    + "'unchanged' and leaves the bytes as they were. Write your own files in that order and a push rewrites "
    + "nothing you did not change.",
    "'forms push' validates every file and compares every form with the site before the first write. It refuses "
    + "forms.concurrent_modification when the site's version or operational settings moved since this workspace last read it, "
    + "forms.pull_required when the site has a form with that key this workspace never pulled, and forms.archived "
    + "when the form is archived on the site. Reconcile with 'forms pull' and retry; nothing was written.",
    "Submissions are never pulled or pushed. They are visitors' personal data: read, mark, export and delete "
    + "them on the site's Forms page.",
    "To show a form, place the free-form component 'form' on a page (a component:form block) with formKey set "
    + "to the form's key ('help component form' lists its properties). Push the form first: 'pages push' turns the "
    + "key into the form's id for the site and refuses a key the site does not have or has archived, and 'pages pull' "
    + "turns the id back into the key. Use the same block between paragraphs of an article ('help page article'). "
    + "Then deploy: the release freezes the form it was built with.",
    "The delegation.content capability carries site.forms.manage, which every forms verb needs: it covers "
    + "definitions, settings and status. Visitors' submissions are in no capability: reading them "
    + "(site.forms.submissions.read) belongs to the site's owners, admins and moderators, and finding, marking or "
    + "deleting them (site.forms.submissions.manage) to its owners and admins, on the site's Forms page, never to "
    + "a key. A refusal names the missing permission.",
  ]),
  example: Object.freeze({
    key: "contact",
    name: "Contact",
    sink: "none",
    retention_days: 365,
    notify_owner: false,
    definition: Object.freeze({
      fields: Object.freeze([
        Object.freeze({ id: "name", type: "text", label: "Your name", required: true, max_length: 120 }),
        Object.freeze({ id: "email", type: "email", label: "Email", required: true }),
        Object.freeze({ id: "message", type: "long_text", label: "Message", required: true, max_length: 2000 }),
        Object.freeze({ id: "agree", type: "consent", label: "I agree that you may store this message and reply to me." }),
      ]),
      submit_label: "Send message",
      after_submit: Object.freeze({ show: "page", page_path: "/thanks" }),
    }),
  }),
});
