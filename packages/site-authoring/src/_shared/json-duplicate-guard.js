// Generated from shared/json-duplicate-guard.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * A JSON parser that refuses a repeated object name. `JSON.parse` keeps the last of two equal names, so text a person
 * edited could show one value and apply another (TR00645). The site-authoring CLI and the app's JSON dialog use it.
 */
const QUOTE = "\"";
export function parseJsonWithDuplicateGuard(text, { onDuplicate, onInvalid, onExcessDepth = onInvalid, maximumDepth = 16, checkDuplicates = () => true, preserveObjectPrototype = false, isRefusal, }) {
    let offset = 0;
    const raised = [];
    const refuse = (error) => {
        raised.push(error);
        return error;
    };
    const whitespace = () => {
        while (/[\t\n\r ]/u.test(text[offset] ?? ""))
            offset += 1;
    };
    const string = () => {
        if (text[offset] !== QUOTE)
            throw new Error("Expected a JSON string.");
        const start = offset;
        offset += 1;
        while (offset < text.length) {
            const character = text[offset];
            if (character === QUOTE) {
                offset += 1;
                return JSON.parse(text.slice(start, offset));
            }
            if (character === "\\") {
                offset += 1;
                if (text[offset] === "u")
                    offset += 4;
            }
            offset += 1;
        }
        throw new Error("Unterminated JSON string.");
    };
    const value = (path = []) => {
        if (path.length > maximumDepth)
            throw refuse(onExcessDepth(path));
        whitespace();
        if (text[offset] === QUOTE)
            return string();
        if (text[offset] === "{") {
            offset += 1;
            whitespace();
            const result = preserveObjectPrototype ? {} : Object.create(null);
            const keys = new Set();
            if (text[offset] === "}") {
                offset += 1;
                return result;
            }
            while (offset < text.length) {
                whitespace();
                const key = string();
                const keyPath = [...path, key];
                if (keys.has(key) && checkDuplicates(keyPath))
                    throw refuse(onDuplicate(key, keyPath));
                keys.add(key);
                whitespace();
                if (text[offset] !== ":")
                    throw new Error("Expected ':' after a JSON key.");
                offset += 1;
                const member = value(keyPath);
                if (key === "__proto__" && preserveObjectPrototype) {
                    Object.defineProperty(result, key, { value: member, enumerable: true, configurable: true, writable: true });
                }
                else {
                    result[key] = member;
                }
                whitespace();
                if (text[offset] === "}") {
                    offset += 1;
                    return result;
                }
                if (text[offset] !== ",")
                    throw new Error("Expected ',' between JSON fields.");
                offset += 1;
            }
            throw new Error("Unterminated JSON object.");
        }
        if (text[offset] === "[") {
            offset += 1;
            whitespace();
            const result = [];
            if (text[offset] === "]") {
                offset += 1;
                return result;
            }
            while (offset < text.length) {
                result.push(value([...path, result.length]));
                whitespace();
                if (text[offset] === "]") {
                    offset += 1;
                    return result;
                }
                if (text[offset] !== ",")
                    throw new Error("Expected ',' between JSON values.");
                offset += 1;
            }
            throw new Error("Unterminated JSON array.");
        }
        const remaining = text.slice(offset);
        const token = /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/u.exec(remaining)?.[0];
        if (!token)
            throw new Error("Invalid JSON value.");
        offset += token.length;
        return JSON.parse(token);
    };
    try {
        const parsed = value();
        whitespace();
        if (offset !== text.length)
            throw new Error("Unexpected data after the JSON value.");
        return parsed;
    }
    catch (error) {
        if (isRefusal ? isRefusal(error) : raised.includes(error))
            throw error;
        throw onInvalid();
    }
}
