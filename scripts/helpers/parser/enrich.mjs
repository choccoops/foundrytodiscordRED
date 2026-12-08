export async function newEnrichedMessage(message, options = {}) {
    const enrichedMessage = message;
    enrichedMessage.content = await toHTML(enrichedMessage.content, options);
    return enrichedMessage;
}

export async function toHTML(content, options = {}) {
    // v13+: foundry.applications.ux.TextEditor.implementation. v12: the global TextEditor class.
    const TextEditorImplementation = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
    const html = await TextEditorImplementation.enrichHTML(content, options);
    // Newlines are dropped (HTML decides the layout), except inside <pre> blocks where they are the layout.
    return html.split(/(<pre\b[\s\S]*?<\/pre>)/gi).map((part, i) => (i % 2 === 1 ? part : part.replaceAll("\n", ""))).join("");
}
