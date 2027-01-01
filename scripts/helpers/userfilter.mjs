import { getThisModuleSetting } from "./modulesettings.mjs";

export function isUserMainGM() {
    return game.user === game.users.activeGM;
}

export function isUserMainNonGM() {
    // By id, not by name: names sort differently in different browser languages, and every client has to agree on one.
    return game.user === game.users.filter(user => user.active && !user.isGM).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
}

/** Is this the one client that mirrors chat: the main GM's, or without a GM (if that's allowed) the first player's? */
export function isUserPoster() {
    return isUserMainGM() || (!game.users.activeGM && !!getThisModuleSetting("allowNoGM") && isUserMainNonGM());
}

/**
 * May this client mirror the message by itself? Not one a module asked to leave alone, not a whisper or private roll
 * while those are ignored, and from a player's client never anything that player can't read.
 */
export function mayMirror(msg) {
    if (msg.flags?.foundrytodiscord?.ignore) return false;
    if (getThisModuleSetting("ignoreWhispers") && msg.whisper.length > 0) return false;
    return canRead(msg);
}

/** Foundry shows everyone that a private roll was made, and only some what it says: this is about what it says. */
export function canRead(msg) {
    return game.user.isGM || msg?.isContentVisible !== false;
}
