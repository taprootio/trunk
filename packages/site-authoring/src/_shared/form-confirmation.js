// Generated from shared/form-confirmation.ts by scripts/sync-field-validation.mjs. Do not edit.
/** What a form says once a response is sent, when its author wrote no message of their own. */
export const DEFAULT_SUCCESS_MESSAGE = "Thank you. We received your submission.";
/**
 * The same for a form that feeds the newsletter. It reads the same for a new, a pending and a
 * confirmed address, so it never tells a visitor who is on the list (TR01557).
 */
export const NEWSLETTER_SUCCESS_MESSAGE = "Thanks! If your subscription still needs confirmation, check your inbox for a confirmation link.";
export const defaultSuccessMessage = (feedsNewsletter) => feedsNewsletter ? NEWSLETTER_SUCCESS_MESSAGE : DEFAULT_SUCCESS_MESSAGE;
