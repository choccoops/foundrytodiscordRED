/**
 * Card handler registry for the Cyberpunk RED parser (Foundry to Discord RED).
 *
 * Every handler module exports:
 *   export const handlers = [{ id, test(message, doc), async build(message, doc, parser) }];
 *   export const htmlTransforms = [(root, parser) => { ... }];   // optional
 *
 * build() results:
 *   - a non-empty array of Discord embeds  → the handler claims the message;
 *   - `false` (exported as SUPPRESS from ./util.mjs) → SUPPRESS: the handler claims the message and NOTHING
 *     is posted to Discord (GM-only / blind cards, masked rolls). An already-posted Discord message is
 *     left untouched if a later edit of the same Foundry message resolves to suppressed;
 *   - [] / null / undefined → not handled, the next handler is tried.
 *
 * Optional `roll` property: `true`, or `(message, doc) => boolean` for a handler that covers both dice
 * results and other cards. A card resolved as a roll is routed to the Roll Webhook when the world setting
 * "cprRollsToRollWebhook" is on and a Roll Webhook URL is set (see MessageParserCPR._selectHook).
 * Default: not a roll.
 *
 * Modules are listed in order of precedence: the first handler whose test() returns true and whose
 * build() returns a non-empty array of embeds (or `false`) wins. The Cyberpunk RED system cards come last so that
 * companion modules can claim their own cards (which may reuse system markup) first.
 */
import * as neonCombatManager from "./neon-combat-manager.mjs";
import * as neonAtHome from "./neon-at-home.mjs";
import * as neonHub from "./neon-hub.mjs";
import * as neonMarket from "./neon-market.mjs";
import * as nightCityMessenger from "./night-city-messenger.mjs";
import * as cyberpunkCalendar from "./cyberpunk-calendar.mjs";
import * as systemCards from "./system-cards.mjs";
import { localizeWithPrefix } from "../../helpers/localization.mjs";
import { SUPPRESS, debugSuppressed } from "./util.mjs";

export const HANDLER_MODULES = [
    { name: "neon-combat-manager", module: neonCombatManager },
    { name: "neon-at-home", module: neonAtHome },
    { name: "neon-hub", module: neonHub },
    { name: "neon-market", module: neonMarket },
    { name: "night-city-messenger", module: nightCityMessenger },
    { name: "cyberpunk-calendar", module: cyberpunkCalendar },
    { name: "system-cards", module: systemCards }
];

function collectHandlers() {
    const list = [];
    for (const { name, module } of HANDLER_MODULES) {
        const moduleHandlers = Array.isArray(module?.handlers) ? module.handlers : [];
        for (const handler of moduleHandlers) {
            if (handler && typeof handler.test === "function" && typeof handler.build === "function") {
                list.push({ ...handler, id: String(handler.id ?? `${name}.unnamed`), source: name });
            }
        }
    }
    return list;
}

function collectTransforms() {
    const list = [];
    for (const { name, module } of HANDLER_MODULES) {
        const moduleTransforms = Array.isArray(module?.htmlTransforms) ? module.htmlTransforms : [];
        moduleTransforms.forEach((transform, index) => {
            if (typeof transform === "function") {
                list.push({ id: `${name}.htmlTransforms[${index}]`, fn: transform });
            }
        });
    }
    return list;
}

/** All registered card handlers, in order of precedence. */
export const handlers = collectHandlers();
/** All registered HTML transforms, in registration order. */
export const htmlTransforms = collectTransforms();

function warn(key, data, error) {
    let text;
    try {
        text = localizeWithPrefix(key, data);
    }
    catch (e) {
        text = `foundrytodiscord | ${key} ${JSON.stringify(data)}`;
    }
    console.warn(text, error);
}

/**
 * Finds the first handler that claims the message and builds its embeds.
 * @param {object} message - enriched ChatMessage clone
 * @param {HTMLElement} doc - detached div whose innerHTML is message.content
 * @param {object} parser - the MessageParserCPR instance
 * @returns {Promise<{handlerId: string|null, source: string|undefined, embeds: object[], suppressed: boolean, isRoll: boolean}>}
 */
export async function resolveCard(message, doc, parser) {
    for (const handler of handlers) {
        let claimed = false;
        try {
            claimed = Boolean(handler.test(message, doc));
        }
        catch (e) {
            warn("foundrytodiscord.logs.cprHandlerFailed", { id: handler.id, error: e?.message ?? e }, e);
            continue;
        }
        if (!claimed) {
            continue;
        }
        try {
            const embeds = await handler.build(message, doc, parser);
            if (embeds === SUPPRESS) {
                debugSuppressed(handler.id, message);
                return { handlerId: handler.id, embeds: [], suppressed: true, isRoll: false };
            }
            if (Array.isArray(embeds) && embeds.length > 0) {
                const cleaned = embeds.filter(embed => embed && typeof embed === "object").map(clampEmbed);
                if (cleaned.length > 0) {
                    return { handlerId: handler.id, source: handler.source, embeds: cleaned.slice(0, 10), suppressed: false, isRoll: isRollCard(handler, message, doc) };
                }
            }
        }
        catch (e) {
            warn("foundrytodiscord.logs.cprHandlerFailed", { id: handler.id, error: e?.message ?? e }, e);
        }
    }
    return { handlerId: null, embeds: [], suppressed: false, isRoll: false };
}

/** Evaluates a handler's optional `roll` declaration (boolean or predicate). Never throws. */
export function isRollCard(handler, message, doc) {
    try {
        const roll = handler.roll;
        return typeof roll === "function" ? Boolean(roll(message, doc)) : roll === true;
    }
    catch (e) {
        return false;
    }
}

/**
 * Runs every registered HTML transform on root (mutated in place). A failing transform is skipped.
 */
export function runHtmlTransforms(root, parser) {
    for (const transform of htmlTransforms) {
        try {
            transform.fn(root, parser);
        }
        catch (e) {
            warn("foundrytodiscord.logs.cprTransformFailed", { id: transform.id, error: e?.message ?? e }, e);
        }
    }
    return root;
}

// Discord embed limits
const LIMITS = {
    title: 256,
    description: 4096,
    fields: 25,
    fieldName: 256,
    fieldValue: 1024,
    footer: 2048,
    author: 256,
    total: 6000
};

function truncate(text, max) {
    const str = String(text);
    if (str.length <= max) {
        return str;
    }
    return `${str.slice(0, Math.max(0, max - 1))}…`;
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
    const size = () => (out.title?.length ?? 0) + (out.description?.length ?? 0) + (out.footer?.text?.length ?? 0)
        + (out.author?.name?.length ?? 0) + (out.fields ?? []).reduce((sum, f) => sum + f.name.length + f.value.length, 0);
    while (out.fields?.length && size() > LIMITS.total) {
        out.fields.pop();
    }
    if (size() > LIMITS.total && out.description) {
        out.description = truncate(out.description, Math.max(1, out.description.length - (size() - LIMITS.total)));
    }
    return out;
}
