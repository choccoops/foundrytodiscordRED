import { getThisModuleSetting } from "./modulesettings.mjs";
import { isUserPoster } from "./userfilter.mjs";

/**
 * Where messages went on Discord: a world setting for those a GM's client posted, a client setting for those a
 * player's client did. Edits and deletions are followed by one client only: the player's own for what it posted
 * (also after a GM has come back), the one that mirrors chat for the rest.
 */
const WORLD = "messageList";
const CLIENT = "clientMessageList";

/** This message's Discord messages, if this client is the one to follow them; otherwise undefined. */
export function linksOf(id) {
    const own = getThisModuleSetting(CLIENT)?.[id];
    if (own) {
        // The client setting belongs to the browser, and somebody else may have used it. Older entries have no name on them.
        const by = Object.values(own[0] ?? {})[0]?.by;
        if (by ? by === game.user.id : isUserPoster()) return own;
    }
    return isUserPoster() ? getThisModuleSetting(WORLD)?.[id] : undefined;
}

export function addSentMessage(id, params, linkedMsgNum) {
    const key = game.user.isGM ? WORLD : CLIENT;
    const list = getThisModuleSetting(key);
    const links = ((list[id] ??= {})[linkedMsgNum] ??= {});
    links[Object.keys(links).length] = { ...params, by: game.user.id };
    const keys = Object.keys(list);
    if (keys.length > 100) {
        delete list[keys[0]]; // Remove the oldest property from the object
    }
    return game.settings.set("foundrytodiscord", key, list);
}

export async function forgetSentMessage(id) {
    for (const key of [WORLD, CLIENT]) {
        // A player can't write the world's list: an entry left there only names Discord messages that are gone.
        if (key === WORLD && !game.user.isGM) continue;
        const list = getThisModuleSetting(key);
        if (!Object.hasOwn(list ?? {}, id)) continue;
        delete list[id];
        await game.settings.set("foundrytodiscord", key, list);
    }
}
