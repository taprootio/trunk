// Generated from shared/authored-tag-names.ts by scripts/sync-field-validation.mjs. Do not edit.
import { isSystemPageTypeTag } from "./page-type-tags.js";
export const MAX_AUTHORED_TAGS = 100;
export const MAX_AUTHORED_TAG_NAME_SCALARS = 100;
export const AUTHORED_TAG_SLUG = /^[a-z0-9-]+$/u;
// UrlHelpers.Slugify uses the ASCII output of .NET's ISO-8859-5 best-fit
// encoding. These are the non-ASCII inputs that survive its slug filter.
// The encoding drops some letters that Unicode decomposition would keep.
const asciiByBestFit = new Map(Object.entries({
    " ": "\u2000\u2001\u2002\u2003\u2004\u2005\u2006",
    "-": "‐‑–—－",
    "0": "０",
    "1": "¹１",
    "2": "²２",
    "3": "³３",
    "4": "４",
    "5": "５",
    "6": "６",
    "7": "７",
    "8": "８",
    "9": "９",
    a: "ªÀÁÂÃÄÅÆàáâãäåæĀāĂăĄąǍǎǞǟＡａ",
    b: "ƀＢｂ",
    c: "¢©ÇçĆćĈĉĊċČčＣｃ",
    d: "ÐĎďĐđƉＤｄ",
    e: "ÈÉÊËèéêëĒēĔĕĖėĘęĚěＥｅ",
    f: "ƑƒＦｆ",
    g: "ĜĝĞğĠġĢģǤǥǦǧɡＧｇ",
    h: "ĤĥĦħＨｈ",
    i: "ÌÍÎÏìíîïĨĩĪīĬĭĮįİıƗǏǐＩｉ",
    j: "ĴĵǰＪｊ",
    k: "ĶķǨǩＫｋ",
    l: "ĹĺĻļĽľŁłƚＬｌ",
    m: "Ｍｍ",
    n: "ÑñŃńŅņŇňＮｎ",
    o: "ºÒÓÔÕÖØòóôõöøŌōŎŏŐőŒœƟƠơǑǒǪǫǬǭＯｏ",
    p: "Ｐｐ",
    q: "Ｑｑ",
    r: "®ŔŕŖŗŘřＲｒ",
    s: "ŚśŜŝŞşŠšＳｓ",
    t: "ŢţŤťŦŧƫƮ™Ｔｔ",
    u: "ÙÚÛÜùúûüŨũŪūŬŭŮůŰűŲųƯưǓǔǕǖǗǘǙǚǛǜＵｕ",
    v: "Ｖｖ",
    w: "ŴŵＷｗ",
    x: "Ｘｘ",
    y: "¥ÝýÿŶŷŸＹｙ",
    z: "ŹźŻżŽžƶＺｚ",
}).flatMap(([ascii, characters]) => [...characters].map((character) => [character, ascii])));
export function authoredTagSlug(name) {
    let ascii = "";
    for (const character of name) {
        ascii += character.charCodeAt(0) < 128 ? character : asciiByBestFit.get(character) ?? "";
    }
    return ascii.toLowerCase().replace(/[^a-z0-9\s-]/gu, "").trim().replace(/\s+/gu, "-");
}
// String.Trim() in .NET includes these whitespace characters and Unicode separators.
const NAME_PADDING = /^\p{White_Space}+|\p{White_Space}+$/gu;
const NAME_CONTROL_OR_SURROGATE = /[\p{Cc}\p{Cs}]/u;
/** Preserve label order and spelling for a write, and sort identities for comparisons. */
export function validateAuthoredTagNames(value) {
    if (!Array.isArray(value) || value.length > MAX_AUTHORED_TAGS) {
        return { field: "tags", reason: `Use a list of up to ${MAX_AUTHORED_TAGS} tag names.` };
    }
    const names = [];
    const slugs = new Set();
    for (const [index, rawName] of value.entries()) {
        const field = `tags[${index}]`;
        if (typeof rawName !== "string")
            return { field, reason: "Use a string for each tag name." };
        const name = rawName.replace(NAME_PADDING, "");
        if (NAME_CONTROL_OR_SURROGATE.test(name)) {
            return { field, reason: "Tag names cannot contain control characters or invalid Unicode." };
        }
        if ([...name].length > MAX_AUTHORED_TAG_NAME_SCALARS) {
            return { field, reason: `Use at most ${MAX_AUTHORED_TAG_NAME_SCALARS} characters in each tag name.` };
        }
        const slug = authoredTagSlug(name);
        if (slug === "")
            return { field, reason: "Use a name that can form a tag slug." };
        if (isSystemPageTypeTag(name, slug))
            return { field, reason: "Taproot reserves this tag for a page type." };
        if (slugs.has(slug))
            return { field, reason: "That tag has the same slug as an earlier tag in this list." };
        names.push(name);
        slugs.add(slug);
    }
    return { names, slugs: [...slugs].sort() };
}
