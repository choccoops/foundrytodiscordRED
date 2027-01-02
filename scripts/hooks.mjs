import { dataToBlob, generateimglink } from "./helpers/parser/images.mjs";
import { postParse, addEmbedsToRequests } from "./helpers/parser/messages.mjs";
import { toHTML } from "./helpers/parser/enrich.mjs";
import { getThisModuleSetting } from "./helpers/modulesettings.mjs";
import { forgetSentMessage } from "./helpers/sentmessages.mjs";
import { localizeWithPrefix } from "./helpers/localization.mjs";
import { canRead, isUserMainGM } from "./helpers/userfilter.mjs";
import * as api from '../api.js';
import { messageParser } from "../main.js";


// Application header buttons and other stuff
export async function initOtherHooks() {
    Hooks.on('deleteScene', async scene => {
        if (isUserMainGM()) {
            const threadedChatMap = getThisModuleSetting('threadedChatMap');
            if (threadedChatMap.hasOwnProperty(scene.id)) {
                delete threadedChatMap[scene.id];
                game.settings.set('foundrytodiscord', 'threadedChatMap', threadedChatMap);
            }
        }
    });
    const canSend = () => getThisModuleSetting('allowPlayerSend') || game.user.isGM;
    const hasNotes = () => (getThisModuleSetting('notesWebHookURL') ?? "") !== "";

    Hooks.on("getHeaderControlsImagePopout", (app, controls) => {
        controls.unshift(
            {
                action: "ftdSendImage",
                label: "Send Image (Main Channel)",
                icon: 'fa-brands fa-discord',
                onClick: () => sendImage(app),
                visible: canSend()
            },
            {
                action: "ftdSendImageNotes",
                label: "Send Image (Notes)",
                icon: 'fa-brands fa-discord',
                onClick: () => sendImage(app, getThisModuleSetting('notesWebHookURL')),
                visible: hasNotes() && canSend()
            }
        );
    });

    const sendFromChat = async (li, hookOverride = undefined) => {
        let failed = false;
        const response = await api.sendMessageFromID(li.dataset.messageId, hookOverride)
            .catch(error => {
                failed = true;
                ui.notifications.error(localizeWithPrefix("foundrytodiscord.error.sendToDiscord", {}, false));
                console.error(error);
            });
        if (response?.ok) {
            ui.notifications.info(localizeWithPrefix("foundrytodiscord.info.successfullySent", {}, false));
        }
        else {
            // Nothing came back: there was nothing to send, or the parser keeps this card to the GM.
            if (!failed) {
                ui.notifications.warn(localizeWithPrefix("foundrytodiscord.info.notSent", {}, false));
            }
            console.warn(localizeWithPrefix("foundrytodiscord.error.generic", {}, false));
        }
    };
    /** What a player can't read, such as somebody's private roll, they can't send either. */
    const readable = li => canRead(game.messages.get(li?.dataset?.messageId));
    Hooks.on("getChatMessageContextOptions", (app, options) => {
        options.unshift(
            {
                name: "Send (Main Webhook)",
                icon: '<i class="fa-brands fa-discord"></i>',
                condition: li => canSend() && readable(li),
                callback: li => sendFromChat(li)
            },
            {
                name: "Send (Player Notes)",
                icon: '<i class="fa-brands fa-discord"></i>',
                condition: li => hasNotes() && canSend() && readable(li),
                callback: li => sendFromChat(li, getThisModuleSetting('notesWebHookURL'))
            },
            {
                name: "Delete (Foundry Chat Only)",
                icon: '<i class="fa-brands fa-discord"></i>',
                condition: () => game.user.isGM,
                callback: async li => {
                    const message = game.messages.get(li.dataset.messageId);
                    if (!message) {
                        return;
                    }
                    // Forget the linked Discord messages first, so that deleting this one leaves them alone.
                    await forgetSentMessage(message.id);
                    // A player's client may be the one that posted it, and has to leave it alone too.
                    await message.delete({ ftdFoundryOnly: true });
                }
            });
    });

    Hooks.on("getHeaderControlsJournalEntrySheet", (sheet, controls) => {
        controls.unshift({
            action: "ftdSendPage",
            label: "Send Page (Main Channel)",
            icon: 'fa-brands fa-discord',
            onClick: () => sendJournal(sheet),
            visible: canSend()
        });
    });

    //Forien's Quest Log
    if (game.modules.get("forien-quest-log")?.active) {
        Hooks.on('getQuestPreviewHeaderButtons', (app, buttons) => {
            if (!canSend()) {
                return;
            }
            buttons.unshift({
                label: "Send Quest Details to Discord",
                class: 'send-to-discord',
                icon: 'fa-brands fa-discord',
                onclick: async () => {
                    const questData = app.quest;
                    let embeds = [];
                    //Build author object
                    let author = { name: "", icon_url: "" };
                    if (questData.giverData) {
                        author.name = questData.giverData.name;
                        author.icon_url = await generateimglink(questData.giverData.img, true);
                    }
                    //
                    let thumbnail = { url: "" };
                    if (questData.splash) {
                        thumbnail.url = await generateimglink(questData.splash);
                    } 
                    //Build embed title
                    let title = "QUEST: " + questData.name;
                    switch (questData.status) {
                        case "active":
                            title = ":arrow_forward: " + title;
                            break;
                        case "inactive":
                            title = ":stop_button: " + title;
                            break;
                        case "available":
                            title = ":clipboard: " + title;
                            break;
                        case "completed":
                            title = ":white_check_mark: " + title;
                            break;
                        case "failed":
                            title = ":x: " + title;
                            break;
                        default:
                            break;
                    }
                    // Build Description
                    let description = await messageParser.formatText(questData.description);

                    let fields = [];
                    // Build Objectives field
                    const shownTasks = questData.tasks.filter(task => !task.hidden);
                    if (shownTasks && shownTasks.length > 0) {
                        let value = ""
                        shownTasks.forEach(task => {
                            if (task.completed) {
                                value += ":white_check_mark: ";
                            }
                            else if (task.failed) {
                                value += ":no_entry: ";
                            }
                            else {
                                value += ":blue_square: ";
                            }
                            value += task.name + "\n";
                        });
                        fields.push({
                            name: "Objectives",
                            value: value.trim()
                        })
                    }

                    // Build Rewards field
                    const shownRewards = questData.rewards.filter(reward => !reward.hidden);
                    if (shownRewards && shownRewards.length > 0) {
                        let value = ""
                        shownRewards.forEach(reward => {
                            value += reward.name + "\n";
                        });
                        fields.push({
                            name: "Rewards",
                            value: value.trim()
                        })
                    }
                    embeds = [{
                        author: author,
                        title: title,
                        thumbnail: thumbnail,
                        description: description,
                        fields: fields
                    }];
                    const params = {
                        username: game.user.name,
                        avatar_url: await generateimglink(game.user.avatar, true) || undefined,
                        content: "",
                        embeds: embeds
                    };
                    const formData = new FormData();
                    formData.append('payload_json', JSON.stringify(params));
                    const response = await api.sendMessage(formData, false, game.user.viewedScene)
                        .catch(error => {
                            ui.notifications.error(localizeWithPrefix("foundrytodiscord.notifications.errorSendingToDiscord", {}, false));
                            console.error(error);
                        });
                    if (response?.ok) {
                        ui.notifications.info(localizeWithPrefix("foundrytodiscord.notifications.successfullySentToDiscord", {}, false));
                    } else {
                        throw new Error(localizeWithPrefix("foundrytodiscord.error.generic", {}, false));
                    }
                }
            });
        });
    }
}

/** The page a journal sheet is showing (a JournalEntryPage), or undefined. */
export function shownPage(sheet) {
    const pages = (sheet.document ?? sheet.entry)?.pages;
    // The sheet's own list is in display order and leaves out the pages this user can't see.
    const shown = Object.values(sheet._pages ?? {});
    const id = sheet.pageId ?? shown[sheet.pageIndex]?._id ?? shown[sheet.pageIndex]?.id;
    return pages?.get(id);
}

async function sendJournal(sheet, hookOverride = undefined) {
    const pageData = shownPage(sheet);
    if (!pageData) {
        ui.notifications.warn(localizeWithPrefix("foundrytodiscord.notifications.journalPageNotSupported", {}, false));
        return;
    }
    let formData = new FormData();
    let embeds = [];
    let msgText = "";
    switch (pageData.type) {
        case "text":
            embeds = [{
                author: { name: "From Journal " + sheet.title },
                title: pageData.name,
                description: await messageParser.formatText(await toHTML(pageData.text.content))
            }];
            break;
        case "image":
            embeds = [{
                author: { name: "From Journal " + sheet.title },
                title: pageData.name,
                image: {
                    url: await generateimglink(pageData.src)
                },
                footer: {
                    text: pageData.image.caption
                }
            }];
            break;
        case "video":
            if (pageData.src.includes("http")) {
                msgText = pageData.src;
            } else {
                if (getThisModuleSetting('inviteURL') !== "http://") {
                    msgText = (getThisModuleSetting('inviteURL') + pageData.src);
                }
                else {
                    ui.notifications.error(localizeWithPrefix("foundrytodiscord.error.inviteURLNotSet", {}, false));
                }
            }
            break;
        default:
            ui.notifications.warn(localizeWithPrefix("foundrytodiscord.notifications.journalPageNotSupported", {}, false));
            break;
    }
    if (embeds.length > 0 || msgText !== "") {
        const user = game.user;
        const username = user.name;
        const imgurl = await generateimglink(game.user.avatar, true);
        let allRequests = await addEmbedsToRequests([{
            hook: undefined,
            params: {
                username: username,
                avatar_url: imgurl,
                content: msgText,
                embeds: []
            }
        }], undefined, username, imgurl, embeds, user);
        for (const request of allRequests) {
            const { waitHook, formData } = await postParse(undefined, request, hookOverride);
            const response = await api.sendMessage(formData, false, game.user.viewedScene, waitHook)
                .catch(error => {
                    ui.notifications.error(localizeWithPrefix("foundrytodiscord.notifications.errorSendingToDiscord", {}, true));
                    console.error(error);
                });
            if (response?.ok) {
                ui.notifications.info(localizeWithPrefix("foundrytodiscord.notifications.successfullySentToDiscord", {}, true));
            }
            else {
                throw new Error(localizeWithPrefix("foundrytodiscord.error.generic", {}, true));
            }
        }
    }
}

async function sendImage(app, hookOverride = undefined) {
    let formData = new FormData();
    let msgText = "";
    let imgblob;
    const src = app.options.src;
    if (src.startsWith("data")) { //if src is data string
        imgblob = dataToBlob(src);
        const parts = src.split(';');
        if (parts.length < 2) {
            return 'jpg';
        }
        const mimeType = parts[0].split(':')[1];
        const fileExt = mimeType.split('/')[1];
        const supportedFormats = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4'];
        if (supportedFormats.includes(fileExt)) {
            const params = {
                username: game.user.name,
                avatar_url: await generateimglink(game.user.avatar, true) || undefined,
                content: ""
            }
            formData.append('files[0]', imgblob, "foundrytodiscord_sharedimage." + fileExt);
            formData.append('payload_json', JSON.stringify(params));
            const response = await api.sendMessage(formData, false, game.user.viewedScene, hookOverride)
                .catch(error => {
                    ui.notifications.error(localizeWithPrefix("foundrytodiscord.notifications.errorSendingToDiscord", {}, true));
                    console.error(error);
                });
            if (response?.ok) {
                ui.notifications.info(localizeWithPrefix("foundrytodiscord.notifications.successfullySentToDiscord", {}, true));
            }
            else {
                throw new Error(localizeWithPrefix("foundrytodiscord.error.generic", {}, true));
            }
        }
    }
    else { //if src is a URL
        let link;
        link = await generateimglink(src);
        if (link === "") {
            console.error(localizeWithPrefix("foundrytodiscord.logs.inviteURLNotSet"));
            return;
        }
        msgText += link;
        const params = {
            username: game.user.name,
            avatar_url: await generateimglink(game.user.avatar, true) || undefined,
            content: msgText
        }
        formData.append('payload_json', JSON.stringify(params));
        const response = await api.sendMessage(formData, false, game.user.viewedScene, hookOverride)
            .catch(error => {
                ui.notifications.error(localizeWithPrefix("foundrytodiscord.notifications.errorSendingToDiscord", {}, true));
                console.error(error);
            });
        if (response?.ok) {
            ui.notifications.info(localizeWithPrefix("foundrytodiscord.notifications.successfullySentToDiscord", {}, true));
        }
        else {
            throw new Error(localizeWithPrefix("foundrytodiscord.error.generic", {}, true));
        }
    }
}
