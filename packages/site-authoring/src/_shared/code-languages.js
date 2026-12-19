// Generated from shared/code-languages.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The languages Taproot highlights in published code blocks (TR01572). The
 * generator, the editor's language picker and the CLI help all read this list.
 * To add one, add it here and add its grammar to generator/src/code-highlighter.ts.
 */
export const CODE_LANGUAGES = [
    { id: "bash", label: "Bash", aliases: ["sh", "shell", "zsh"] },
    { id: "csharp", label: "C#", aliases: ["cs", "c#"] },
    { id: "html", label: "HTML", aliases: ["htm"] },
    { id: "javascript", label: "JavaScript", aliases: ["js", "mjs", "cjs", "jsx"] },
    { id: "json", label: "JSON", aliases: [] },
    { id: "markdown", label: "Markdown", aliases: ["md"] },
    { id: "protobuf", label: "Protocol Buffers", aliases: ["proto"] },
    { id: "python", label: "Python", aliases: ["py"] },
    { id: "typescript", label: "TypeScript", aliases: ["ts", "mts", "cts"] },
    { id: "xml", label: "XML", aliases: [] },
];
const IDS = new Map(CODE_LANGUAGES.flatMap(({ id, aliases }) => [id, ...aliases].map(name => [name, id])));
/** The supported language an authored name means, or undefined when the code stays plain. */
export function resolveCodeLanguage(name) {
    return typeof name === "string" ? IDS.get(name.trim().toLowerCase()) : undefined;
}
