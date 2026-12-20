// Generated from shared/woff2-tables.ts by scripts/sync-field-validation.mjs. Do not edit.
import { brotliDecompressSync } from "node:zlib";
// The WOFF2 directory uses these known tags in order. Later indexes still
// have their ordinary, untransformed lengths even when we do not name them.
const KNOWN_TABLE_TAGS = [
    "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ",
    "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS",
    "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc",
    "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar",
];
const CUSTOM_TAG_FLAG = 63;
const HEADER_BYTES = 48;
const SIGNATURE = 0x774f4632;
const COLLECTION_FLAVOR = 0x74746366;
const MAX_TABLE_BYTES = 32 * 1024 * 1024;
const MAX_UINT32 = 0xffffffff;
function readBase128(bytes, offset) {
    let value = 0;
    for (let index = 0; index < 5; index += 1) {
        const byte = bytes[offset + index];
        if (byte === undefined || (index === 0 && byte === 0x80))
            break;
        value = value * 128 + (byte & 0x7f);
        if (value > MAX_UINT32)
            break;
        if ((byte & 0x80) === 0)
            return { value, next: offset + index + 1 };
    }
    throw new Error("Invalid UIntBase128 in the WOFF2 table directory.");
}
function readHeader(bytes) {
    if (bytes.length < HEADER_BYTES || bytes.readUInt32BE(0) !== SIGNATURE || bytes.readUInt32BE(8) !== bytes.length) {
        throw new Error("Invalid WOFF2 header.");
    }
    if (bytes.readUInt32BE(4) === COLLECTION_FLAVOR)
        throw new Error("Expected a single WOFF2 font.");
    const tableCount = bytes.readUInt16BE(12);
    const compressedBytes = bytes.readUInt32BE(20);
    if (tableCount === 0 || compressedBytes === 0 || HEADER_BYTES + tableCount * 2 + compressedBytes > bytes.length) {
        throw new Error("The WOFF2 directory and compressed data must fit in the file.");
    }
    return { tableCount, compressedBytes };
}
function hasTableTransform(tag, version) {
    if (tag === "glyf" || tag === "loca") {
        if (version === 0 || version === 3)
            return version === 0;
    }
    else {
        if (version === 0 || (tag === "hmtx" && version === 1))
            return version === 1;
    }
    throw new Error("Invalid WOFF2 table transform.");
}
function readTable(directory, offset) {
    const flags = directory[offset];
    if (flags === undefined)
        throw new Error("Incomplete WOFF2 table directory.");
    const tagIndex = flags & 0x3f;
    offset += 1;
    let tag = KNOWN_TABLE_TAGS[tagIndex] ?? `#${tagIndex}`;
    if (tagIndex === CUSTOM_TAG_FLAG) {
        if (offset + 4 > directory.length)
            throw new Error("Incomplete WOFF2 table tag.");
        tag = directory.toString("latin1", offset, offset + 4);
        offset += 4;
    }
    const original = readBase128(directory, offset);
    const stored = hasTableTransform(tag, flags >> 6) ? readBase128(directory, original.next) : original;
    return { tag, originalSize: original.value, size: stored.value, next: stored.next };
}
/** Read the stored table payload without reconstructing transformed tables. */
export function readWoff2Tables(bytes) {
    const { tableCount, compressedBytes } = readHeader(bytes);
    const directory = bytes.subarray(HEADER_BYTES, bytes.length - compressedBytes);
    const tables = [];
    let offset = 0;
    let expandedSize = 0;
    let originalSize = 0;
    for (let index = 0; index < tableCount; index += 1) {
        const table = readTable(directory, offset);
        tables.push({ tag: table.tag, size: table.size });
        offset = table.next;
        expandedSize += table.size;
        originalSize += table.originalSize;
        if (expandedSize > MAX_TABLE_BYTES || originalSize > MAX_TABLE_BYTES) {
            throw new Error("The WOFF2 tables exceed the supported size.");
        }
    }
    if (expandedSize === 0)
        throw new Error("The WOFF2 font has no table data.");
    const dataStart = HEADER_BYTES + offset;
    const data = brotliDecompressSync(bytes.subarray(dataStart, dataStart + compressedBytes), {
        maxOutputLength: expandedSize,
    });
    if (data.length !== expandedSize)
        throw new Error("The WOFF2 table data has an unexpected size.");
    return { tables, data };
}
