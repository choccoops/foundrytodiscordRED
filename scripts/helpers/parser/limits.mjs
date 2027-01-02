/** What Discord accepts in an embed; "total" goes for all the embeds of a message together. */
export const LIMITS = {
    title: 256,
    description: 4096,
    fields: 25,
    fieldName: 256,
    fieldValue: 1024,
    footer: 2048,
    author: 256,
    embeds: 10,
    total: 6000
};

function truncate(text, max) {
    const str = String(text);
    if (str.length <= max) {
        return str;
    }
    return `${str.slice(0, Math.max(0, max - 1)).replace(/[\uD800-\uDBFF]$/, "")}…`; // not half an emoji
}

/** The characters of an embed that count towards the total. */
export function embedSize(embed) {
    return (embed.title?.length ?? 0) + (embed.description?.length ?? 0) + (embed.footer?.text?.length ?? 0)
        + (embed.author?.name?.length ?? 0) + (embed.fields ?? []).reduce((sum, f) => sum + f.name.length + f.value.length, 0);
}

/**
 * Cuts a text in pieces of at most max characters: at a line break, else at a space, else anywhere. Never in the middle
 * of an emoji. Blank pieces are left out, as Discord refuses them.
 */
export function splitText(text, max) {
    const pieces = [];
    let rest = text;
    while (rest.length > max) {
        let at = rest.lastIndexOf("\n", max);
        if (at < max / 2) at = Math.max(at, rest.lastIndexOf(" ", max));
        const atBreak = at > 0;
        if (!atBreak) at = /[\uD800-\uDBFF]/.test(rest[max - 1]) ? max - 1 : max;
        pieces.push(rest.slice(0, at));
        rest = rest.slice(atBreak ? at + 1 : at);
    }
    pieces.push(rest);
    const filled = pieces.filter(piece => piece.trim() !== "");
    return filled.length > 0 ? filled : [text.slice(0, max)];
}

/**
 * An embed as one or more that Discord accepts: a long description goes on in the next embed. The title and author stay
 * on the first, the fields, footer and image on the last.
 */
export function splitEmbed(embed, max = 3500) {
    const description = embed.description ?? "";
    if (description.length <= max && embedSize(clampEmbed({ ...embed, description: "" })) + description.length <= LIMITS.total) {
        return [clampEmbed(embed)];
    }
    const pieces = splitText(description, max);
    const { title, author, url, thumbnail, fields, footer, image, timestamp, description: _, ...shared } = embed;
    const head = { title, author, url, thumbnail };
    const tail = { fields, footer, image, timestamp };
    const given = (part) => Object.fromEntries(Object.entries(part).filter(([, value]) => value !== undefined));
    const parts = pieces.map((piece, i) => ({
        ...(i === 0 ? given(head) : {}), ...shared, description: piece, ...(i === pieces.length - 1 ? given(tail) : {})
    }));
    const last = parts.at(-1);
    if (fields?.length && embedSize(clampEmbed({ ...last, description: "" })) + last.description.length > LIMITS.total) {
        for (const key of Object.keys(tail)) delete last[key];
        parts.push({ ...shared, ...given(tail) });
    }
    return parts.map(clampEmbed);
}

/**
 * Applies Discord's embed size limits to an embed (returns a shallow copy).
 */
export function clampEmbed(embed) {
    const out = { ...embed };
    if (out.title !== undefined && out.title !== null) {
        out.title = truncate(out.title, LIMITS.title);
    }
    if (out.description !== undefined && out.description !== null) {
        out.description = truncate(out.description, LIMITS.description);
    }
    if (Array.isArray(out.fields)) {
        out.fields = out.fields
            .filter(field => field && typeof field === "object")
            .slice(0, LIMITS.fields)
            .map(field => {
                const name = String(field.name ?? "").trim();
                const value = String(field.value ?? "").trim();
                const clamped = {
                    name: name === "" ? "​" : truncate(name, LIMITS.fieldName),
                    value: value === "" ? "​" : truncate(value, LIMITS.fieldValue)
                };
                if (field.inline !== undefined) {
                    clamped.inline = Boolean(field.inline);
                }
                return clamped;
            });
        if (out.fields.length === 0) {
            delete out.fields;
        }
    }
    else if (out.fields !== undefined) {
        delete out.fields;
    }
    if (out.footer && typeof out.footer === "object" && out.footer.text !== undefined) {
        out.footer = { ...out.footer, text: truncate(out.footer.text, LIMITS.footer) };
    }
    if (out.author && typeof out.author === "object" && out.author.name !== undefined) {
        out.author = { ...out.author, name: truncate(out.author.name, LIMITS.author) };
    }
    // Total size: title + description + fields + footer + author must stay under 6000 characters.
    while (out.fields?.length && embedSize(out) > LIMITS.total) {
        out.fields.pop();
    }
    if (embedSize(out) > LIMITS.total && out.description) {
        out.description = truncate(out.description, Math.max(1, out.description.length - (embedSize(out) - LIMITS.total)));
    }
    return out;
}
