/**
 * Helpers shared by the Cyberpunk RED card handlers (Foundry to Discord RED).
 */

/**
 * Value a handler's build() returns to suppress a message entirely (nothing is posted to Discord).
 * See the handler contract in ./registry.mjs.
 */
export const SUPPRESS = false;

/** The whisper list of a message, as user ids (accepts ids or User documents). */
export function whisperIds(message) {
    const list = Array.isArray(message?.whisper) ? message.whisper : [];
    return list.map(u => (typeof u === "string" ? u : u?.id)).filter(Boolean);
}

/**
 * True when players never see this message: a blind message, or a non-empty whisper list in which every
 * id resolves to a GM user. Ids that can't be resolved (or no game.users) count as players, so only
 * provably GM-only messages are reported.
 */
export function isGmOnly(message) {
    if (message?.blind) return true;
    const ids = whisperIds(message);
    if (ids.length === 0) return false;
    const users = globalThis.game?.users;
    if (typeof users?.get !== "function") return false;
    return ids.every(id => users.get(id)?.isGM === true);
}

/** Debug-level log for suppressed messages (silent unless the browser console shows verbose output). */
export function debugSuppressed(handlerId, message) {
    try {
        console.debug(`foundrytodiscord | Message ${message?.id ?? "?"} suppressed by card handler "${handlerId}" (not posted to Discord).`);
    }
    catch (e) {
        // ignore
    }
}
