export async function newEnrichedMessage(message, options = {}) {
    const enrichedMessage = message;
    enrichedMessage.content = await toHTML(enrichedMessage.content, options);
    return enrichedMessage;
}

export async function toHTML(content, options = {}) {
    const html = await foundry.applications.ux.TextEditor.implementation.enrichHTML(content, options);
    // Newlines are dropped (HTML decides the layout), except inside <pre> blocks where they are the layout.
    return html.split(/(<pre\b[\s\S]*?<\/pre>)/gi).map((part, i) => (i % 2 === 1 ? part : part.replaceAll("\n", ""))).join("");
}
