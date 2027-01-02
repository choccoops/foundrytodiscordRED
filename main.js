import { initModuleSettings, getThisModuleSetting, getSystemParser } from './scripts/helpers/modulesettings.mjs';
import { initOtherHooks } from './scripts/hooks.mjs';
import { postParse } from './scripts/helpers/parser/messages.mjs';
import { updateServerStatus, initSystemStatus } from './scripts/helpers/monitor/serverstatus.mjs';
import { sendUserMonitorMessage } from './scripts/helpers/monitor/loginmonitor.mjs';
import { initLoginMonitor } from './scripts/helpers/monitor/loginmonitor.mjs';
import { canRead, isUserMainGM, isUserMainNonGM, isUserPoster, mayMirror } from './scripts/helpers/userfilter.mjs';
import { isGmOnly } from './scripts/systemparsers/cpr/util.mjs';
import { addSentMessage, forgetSentMessage, linksOf } from './scripts/helpers/sentmessages.mjs';
import { DiscordRequestQueue, delay } from './src/objects/requestQueue.mjs';

export let messageParser;
export const requestQueue = new DiscordRequestQueue();

Hooks.once("init", function () {
    initModuleSettings();
    initLoginMonitor();
    initOtherHooks();
});

Hooks.once("ready", async () => {
    messageParser = getSystemParser();
    
    if (isUserMainGM()) {
        const curInviteURL = getThisModuleSetting('inviteURL');
        if (curInviteURL !== "" && !curInviteURL.endsWith("/")) {
            game.settings.set('foundrytodiscord', 'inviteURL', curInviteURL + "/");
        }
        else if (curInviteURL === "") {
            game.settings.set('foundrytodiscord', 'inviteURL', "http://");
        }
        await initSystemStatus();
    }
    console.log(game.i18n.localize("foundrytodiscord.ready"));
    //PLACEHOLDER
    if ((isUserMainGM() || (!game.users.activeGM && isUserMainNonGM())) || game.users.filter(user => user.active).length === 1) {
        await sendUserMonitorMessage(game.user, true);
    }
});

Hooks.on('createChatMessage', async (msg) => {
    const user = msg.author;
    if (msg.content === "ftd serveroff" && user?.isGM) {
        // Everybody's client hears this: the one it was typed on does the work.
        if (user.isSelf && getThisModuleSetting('serverStatusMessage')) {
            if (getThisModuleSetting('messageID') && getThisModuleSetting('messageID') !== "") {
                const response = await updateServerStatus(false);
                if (response.ok) {
                    console.log(game.i18n.localize("foundrytodiscord.serverStateOffline"));
                    ChatMessage.create({ content: game.i18n.localize("foundrytodiscord.serverStateOfflineMessage"), speaker: { alias: game.i18n.localize("foundrytodiscord.moduleName") }, whisper: [game.user.id] });
                    msg.delete();
                }
                else {
                    console.error(game.i18n.format("foundrytodiscord.errorEditingEmbed", { status: response.status, statusText: response.statusText }));
                }
            }
        }
        return;
    }
    if (getThisModuleSetting('disableMessages') || !isUserPoster() || !mayMirror(msg)) {
        return;
    }
    // A card claimed by a system parser that routes its own cards (Cyberpunk RED) picks its webhook itself.
    const ownRouting = !!messageParser.claimsMessage?.(msg);
    if (isRollKept(msg, ownRouting)) {
        return;
    }
    if (!ownRouting && !msg.isRoll && (messageParser.isCard(msg.content) && msg.rolls.length < 1) && getThisModuleSetting("webHookURL") === "") {
        return;
    }

    await tryPOST(msg);
});

Hooks.on('updateChatMessage', async (msg, change) => {
    if (getThisModuleSetting('disableMessages') || (!isUserPoster() && !linksOf(msg.id))) {
        return;
    }
    // The message may still be on its way to Discord.
    const waitForLinks = async () => {
        for (let tries = 10; tries > 0 && !linksOf(msg.id); tries--) {
            await delay(500);
        }
        return linksOf(msg.id);
    };
    if (change.whisper?.length > 0 && !mayMirror(msg)) {
        // Made private: take it back.
        if (await waitForLinks()) {
            deleteAll(msg);
        }
        return;
    }
    if (change.whisper?.length === 0 && !linksOf(msg.id)) {
        // Revealed: it wasn't posted before.
        if (isUserPoster() && mayMirror(msg) && !isRollKept(msg)) {
            await tryPOST(msg);
        }
        return;
    }
    if (!canRead(msg) || (!linksOf(msg.id) && !mayMirror(msg))) {
        return;
    }
    const msgObjects = await waitForLinks();
    if (!msgObjects) {
        console.log(game.i18n.format("foundrytodiscord.info.unsuccessfulAttempt", { msgChange: "edit" }));
        return;
    }
    // Edit all linked messages
    const requestParams = await messageParser.parseMessage(msg, true);
    if (requestParams?.length === 0 && (msg.whisper.length > 0 || msg.blind)) {
        // The parser doesn't post this any more: it's for the GM alone now.
        deleteAll(msg);
        return;
    }
    const forms = await formsOf(msg, requestParams ?? []);
    for (const linkedMsgObjects of Object.values(msgObjects)) {
        // A long message is several on Discord: each gets its own part.
        Object.values(linkedMsgObjects).forEach(({ url, message }, part) => {
            if (forms[part]) {
                requestQueue.editMessage(linkedURL(url, message.id), forms[part].formData);
            }
        });
    }
});

Hooks.on('deleteChatMessage', async (msg, options) => {
    if (!options?.ftdFoundryOnly && !getThisModuleSetting('disableDeletions') && linksOf(msg.id)) {
        deleteAll(msg);
    }
});

/**
 * Dice that stay in Foundry: all of them with "Send rolls to Discord" off. Also, without a Roll Webhook, a plain
 * roll only GMs can read, which "Ignore whispers" off would otherwise now put in the main channel.
 */
function isRollKept(msg, ownRouting = !!messageParser.claimsMessage?.(msg)) {
    if (!messageParser.isRollMessage(msg)) return false;
    if (getThisModuleSetting("sendRolls") === false) return true;
    return !ownRouting && (getThisModuleSetting("rollWebHookURL") ?? "").trim() === "" && isGmOnly(msg);
}

/** The address of one Discord message, from the webhook address it was posted to. */
function linkedURL(url, id) {
    const [hook, query] = url.split('?');
    return `${hook}/messages/${id}${query ? `?${query}` : ""}`;
}

export async function tryPOST(msg, hookOverride = undefined) {
    let requestParams = await messageParser.parseMessage(msg);
    // do post-parse checks, such as adding images to upload and editing webhook links
    if (requestParams && requestParams.length > 0) {
        let messageList;
        if (game.user.isGM) {
            messageList = getThisModuleSetting('messageList');
        }
        else {
            messageList = getThisModuleSetting('clientMessageList');
        }
        let linkedMsgNum;
        if (!messageList[msg.id]) {
            linkedMsgNum = 0;
        }
        else {
            linkedMsgNum = Object.keys(messageList[msg.id]).length;
        }
        // All parts go in the queue together, so that no other message comes between them.
        const forms = (await formsOf(msg, requestParams, hookOverride)).filter(({ waitHook }) => waitHook);
        const results = await Promise.allSettled(forms.map(({ waitHook, formData }) => requestQueue.sendMessage(waitHook, formData)));
        if (!hookOverride) {
            for (const { value: response } of results) {
                if (response) {
                    const message = await response.json();
                    await addSentMessage(msg.id, { url: response.url, message: message }, linkedMsgNum);
                }
            }
        }
        const failed = results.find(({ status }) => status === "rejected");
        if (failed) {
            throw failed.reason;
        }
        return results[0]?.value;
    }
}

/** The form data and webhook address of every part of a message. */
async function formsOf(msg, requests, hookOverride = undefined) {
    const forms = [];
    for (const [part, request] of requests.entries()) {
        forms.push(await postParse(msg, request, hookOverride, part === 0));
    }
    return forms;
}

function deleteAll(msg) {
    for (const linkedMsgObjects of Object.values(linksOf(msg.id) ?? {})) {
        for (const { url, message } of Object.values(linkedMsgObjects)) {
            requestQueue._deleteLinkedMessage(linkedURL(url, message.id), message.id);
        }
    }
    forgetSentMessage(msg.id);
}
