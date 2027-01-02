/**
 * Whose name players may not see, and taking those names out of text. One rule for the whole module:
 *  - "Force show names" on: nobody is hidden;
 *  - with Anonymous (and "Use Replacement Names" on): who Anonymous hides;
 *  - otherwise: a token whose "Display Name" isn't shown to everyone, unless players own it.
 */
import { anonEnabled, getThisModuleSetting } from "./modulesettings.mjs";

const UNKNOWN = "Unknown";

/** The speaking token and actor of a message. A speaker can have a scene without a token. */
export function speakerOf(message) {
    const { scene, token: tokenId, actor: actorId } = message?.speaker ?? {};
    const token = scene && tokenId ? game.scenes?.get(scene)?.tokens?.get(tokenId) : undefined;
    return { token, actor: token?.actor ?? (actorId ? game.actors?.get(actorId) : undefined) };
}

/** null when players may see this token's or actor's name, else the name to use in its place. */
export function hiddenName(token, actor = token?.actor) {
    if (getThisModuleSetting("forceShowNames")) return null;
    if (anonEnabled() && actor) {
        const anon = game.modules.get("anonymous").api;
        return anon.playersSeeName(actor) ? null : anon.getName(actor);
    }
    if (!token) return null;
    const { NONE, OWNER, OWNER_HOVER, CONTROL } = CONST.TOKEN_DISPLAY_MODES;
    return [NONE, OWNER, OWNER_HOVER, CONTROL].includes(token.displayName) && !(actor?.hasPlayerOwner && token.hasPlayerOwner) ? UNKNOWN : null;
}

/** The same, for somebody who isn't speaking: several of them stay apart, as "Unknown (HdDj)". */
export function hiddenTarget(token, actor = token?.actor) {
    const name = hiddenName(token, actor);
    const id = token?.id ?? actor?.id;
    return name === UNKNOWN && id ? `${name} (${id.substring(0, 4)})` : name;
}

/** A token by its id alone, on the message's scene first. */
export function findToken(tokenId, message) {
    if (!tokenId) return undefined;
    const scenes = scenesOf(message);
    const token = scenes.map(scene => scene.tokens?.get(tokenId)).find(Boolean);
    return token ?? game.actors?.tokens?.[tokenId]?.token ?? undefined;
}

function scenesOf(message) {
    const ids = [message?.speaker?.scene, message?.author?.viewedScene, game.scenes?.active?.id];
    return [...new Set(ids)].map(id => (id ? game.scenes?.get(id) : undefined)).filter(Boolean);
}

const namesOf = (token, actor) => [token?.name, actor?.name, token?.baseActor?.name].filter(Boolean);

/**
 * What to take out of a message's text: [{ name, label, anyCase }].
 * @param {boolean} everyone - also every other hidden token on the message's scenes, for text a card made. Left out
 *   for what people typed: a name in there was written on purpose, and a hidden "Rat" shouldn't change "I smell a rat".
 */
export function hiddenNames(message, everyone = false) {
    const { token, actor } = speakerOf(message);
    const label = hiddenName(token, actor);
    const list = label ? [...namesOf(token, actor), message.speaker?.alias].filter(name => name && name !== message.author?.name).map(name => ({ name, label, anyCase: true })) : [];
    if (!everyone || getThisModuleSetting("forceShowNames")) return list;
    const shown = new Set(label ? [] : namesOf(token, actor));
    const others = [];
    for (const scene of scenesOf(message)) {
        for (const other of scene.tokens?.values?.() ?? []) {
            if (other === token || !other?.actor) continue;
            const replacement = hiddenTarget(other);
            if (replacement) others.push(...namesOf(other, other.actor).map(name => ({ name, label: replacement, anyCase: false })));
            else shown.add(other.name);
        }
    }
    // A name players can read on another token gives nothing away.
    return [...list, ...others.filter(({ name }) => !shown.has(name))];
}

/** Replaces whole names in a text, the longest first ("Tyger Claw Boss" before "Tyger Claw"). */
export function redact(text, names, { once = false } = {}) {
    if (typeof text !== "string" || text === "") return text;
    const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const key = (s) => s.replace(/\s+/g, " ").trim();
    const list = names.map(n => ({ ...n, name: key(n.name) })).filter(n => /[\p{L}\p{N}]/u.test(n.name)).sort((a, b) => b.name.length - a.name.length);
    if (list.length === 0) return text;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.map(n => escape(n.name)).join("|")})(?![\\p{L}\\p{N}_])`, once ? "iu" : "giu");
    return text.replace(pattern, (found) => {
        const name = key(found);
        const match = list.find(n => n.name === name) ?? list.find(n => n.anyCase && n.name.toLowerCase() === name.toLowerCase());
        return match ? match.label : found;
    });
}

/** The same for every text of a Discord embed, in place. */
export function redactEmbed(embed, names) {
    for (const key of ["title", "description"]) embed[key] = redact(embed[key], names);
    for (const field of Array.isArray(embed.fields) ? embed.fields : []) {
        field.name = redact(field.name, names);
        field.value = redact(field.value, names);
    }
    if (embed.footer) embed.footer.text = redact(embed.footer.text, names);
    if (embed.author) embed.author.name = redact(embed.author.name, names);
    return embed;
}
