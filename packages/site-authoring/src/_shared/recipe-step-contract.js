// Generated from shared/recipe-step-contract.ts by scripts/sync-field-validation.mjs. Do not edit.
import contract from "./recipe-step-contract.json" with { type: "json" };
export const RECIPE_STEP_CONTRACT = contract;
function record(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}
export function isRecipeStepLinkHref(value) {
    if (/[\x00-\x1f\x7f\\]/u.test(value))
        return false;
    const href = value.trim();
    if (!href || href.startsWith("//"))
        return false;
    const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/u.exec(href)?.[1].toLowerCase();
    if (!scheme)
        return true;
    if (!RECIPE_STEP_CONTRACT.linkSchemes.includes(scheme))
        return false;
    if (scheme !== "mailto" && scheme !== "tel")
        return true;
    const body = href.slice(scheme.length + 1);
    return href.length <= 2048 && !/[\u0080-\u009f]/u.test(href)
        && !body.startsWith("//") && /^[^?#]/u.test(body);
}
export function isRecipeStepLinkTarget(value) {
    const target = value.trim().toLowerCase();
    return target === "" || RECIPE_STEP_CONTRACT.linkTargets.includes(target);
}
export function isRecipeStepLinkRel(value) {
    return value.trim().toLowerCase().split(/\s+/u)
        .every(token => token === "" || RECIPE_STEP_CONTRACT.linkRelTokens.includes(token));
}
export function recipeStepUnsupportedContentMessage(type) {
    const { unsupportedContentLabels, unsupportedContentActions } = RECIPE_STEP_CONTRACT;
    const label = Object.prototype.hasOwnProperty.call(unsupportedContentLabels, type)
        ? unsupportedContentLabels[type] : `a '${type}' node`;
    const action = Object.prototype.hasOwnProperty.call(unsupportedContentActions, type)
        ? unsupportedContentActions[type] : unsupportedContentActions.default;
    return `This step contains ${label}. ${action}`;
}
export function recipeStepProblems(value, { allowEmpty = false } = {}) {
    const problems = [];
    const { requiresText, nodes, marks } = RECIPE_STEP_CONTRACT;
    const add = (path, message) => problems.push({ path, message });
    function checkAttributes(entry, allowed, path, label) {
        if (entry.attrs === undefined)
            return;
        const attrs = record(entry.attrs);
        if (!attrs) {
            add(path + ".attrs", `Use an attribute object for ${label}.`);
            return;
        }
        for (const [key, attr] of Object.entries(attrs)) {
            if (!allowed.includes(key))
                add(path + ".attrs." + key, `${label} does not support the ${key} attribute.`);
            else if (attr !== null && typeof attr !== "string")
                add(path + ".attrs." + key, `Use text for the ${key} attribute.`);
        }
    }
    function checkMark(value, path, seen) {
        const mark = record(value);
        const type = mark?.type;
        if (!mark || typeof type !== "string" || !Object.prototype.hasOwnProperty.call(marks, type)) {
            add(path, typeof type === "string" ? `Formatting '${type}' is not supported in a recipe step.` : "Use a supported inline formatting mark.");
            return;
        }
        if (seen.has(type))
            add(path, `Formatting '${type}' is listed more than once.`);
        seen.add(type);
        for (const key of Object.keys(mark)) {
            if (key !== "type" && key !== "attrs")
                add(path + "." + key, `Formatting '${type}' does not support the ${key} field.`);
        }
        checkAttributes(mark, marks[type], path, `Formatting '${type}'`);
        if (type === "link") {
            const attrs = record(mark.attrs);
            if (mark.attrs !== undefined && !attrs)
                return;
            const { href, target, rel } = attrs ?? {};
            if (href == null || (typeof href === "string" && !isRecipeStepLinkHref(href))) {
                add(path + ".attrs.href", "Use a safe link address.");
            }
            if (typeof target === "string" && !isRecipeStepLinkTarget(target)) {
                add(path + ".attrs.target", "Use _blank, _self, or leave the link target empty.");
            }
            if (typeof rel === "string" && !isRecipeStepLinkRel(rel)) {
                add(path + ".attrs.rel", "Use supported space-separated link relations.");
            }
        }
    }
    function checkNode(value, allowed, path) {
        const node = record(value);
        const type = node?.type;
        if (!node || typeof type !== "string" || !allowed.includes(type)) {
            if (typeof type === "string") {
                add(path, recipeStepUnsupportedContentMessage(type));
            }
            else
                add(path, "Use a ProseMirror document with plain paragraphs and inline formatting.");
            return;
        }
        const rule = nodes[type];
        const fields = ["type", "attrs"];
        if (rule.children)
            fields.push("content");
        if (rule.text)
            fields.push("text");
        if (rule.marks)
            fields.push("marks");
        for (const key of Object.keys(node)) {
            if (!fields.includes(key))
                add(path + "." + key, `A ${type} node does not support the ${key} field.`);
        }
        checkAttributes(node, [], path, `A ${type} node`);
        if (rule.text && (typeof node.text !== "string" || node.text.length === 0)) {
            add(path + ".text", "A text node needs a nonempty string.");
        }
        if (rule.marks && node.marks !== undefined) {
            if (Array.isArray(node.marks)) {
                const seen = new Set();
                node.marks.forEach((mark, index) => checkMark(mark, `${path}.marks[${index}]`, seen));
            }
            else
                add(path + ".marks", "Use an array of inline formatting marks.");
        }
        if (rule.children && (type === "doc" || node.content !== undefined)) {
            const children = rule.children;
            if (Array.isArray(node.content) && (type !== "doc" || node.content.length > 0)) {
                node.content.forEach((child, index) => checkNode(child, children, `${path}.content[${index}]`));
            }
            else {
                add(path + ".content", type === "doc" ? "A step needs at least one paragraph." : "Use an array of inline nodes.");
            }
        }
    }
    checkNode(value, ["doc"], "");
    if (requiresText && !allowEmpty && problems.length === 0 && !hasVisibleStepText(value)) {
        add("", "This step has no text. Add text or remove the step.");
    }
    return problems;
}
/** Plain text for JSON-LD, including soft line breaks and paragraph boundaries. */
export function recipeStepText(value) {
    const paragraphs = record(value)?.content;
    if (!Array.isArray(paragraphs))
        return "";
    return paragraphs.map(paragraph => {
        const inline = record(paragraph)?.content;
        if (!Array.isArray(inline))
            return "";
        return inline.map(value => {
            const node = record(value);
            return node?.type === "hardBreak" ? "\n" : typeof node?.text === "string" ? node.text : "";
        }).join("");
    }).join("\n\n").trim();
}
function hasVisibleStepText(value) {
    const { visibleTextIgnoredRanges } = RECIPE_STEP_CONTRACT;
    for (const character of recipeStepText(value)) {
        const point = character.codePointAt(0);
        if (!visibleTextIgnoredRanges.some(([first, last]) => point >= first && point <= last))
            return true;
    }
    return false;
}
