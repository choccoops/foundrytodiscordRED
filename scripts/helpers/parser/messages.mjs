import { getThisModuleSetting } from "../modulesettings.mjs";
import { avatarURL } from "../avatar.mjs";
import { dataToBlob, generateimglink, getPublicBase } from "./images.mjs";
import { LIMITS, embedSize, splitEmbed } from "./limits.mjs";

export async function centerTextInWidth(text, totalWidth = 70) {
    if (typeof text !== "string") text = String(text);
    let reformattedText = text.replace(/\s+/g, ' ');
    // filler for spaces
    const SPACE = " ";

    function splitText(str, width) {
        const words = str.split(' ');
        const lines = [];
        let line = "";

        for (const word of words) {
            if ((line + (line ? " " : "") + word).length > width) {
                if (line) lines.push(line);
                line = word;
            } else {
                line += (line ? " " : "") + word;
            }
        }
        if (line) lines.push(line);
        return lines;
    }

    const lines = splitText(reformattedText, totalWidth);
    return lines.map(line => {
        if (line.length >= totalWidth) return `\`${line}\``;
        const spaces = totalWidth - line.length;
        const left = Math.floor(spaces / 2);
        const right = spaces - left;
        return `\`${SPACE.repeat(left) + line + SPACE.repeat(right)}\``;
    }).join('\n');
}

export async function addEmbedsToRequests(allRequests, hook, username, imgurl, embeds, user) {
    // The author line added below counts too.
    const room = LIMITS.total - (user?.name?.length ?? 0);
    const embedGroups = [];
    let size = Infinity;
    for (const embed of embeds.flatMap(embed => splitEmbed(embed))) {
        if (size + embedSize(embed) > room || embedGroups.at(-1).length >= LIMITS.embeds) {
            embedGroups.push([]);
            size = 0;
        }
        embedGroups.at(-1).push(embed);
        size += embedSize(embed);
    }
    let firstEmbedGroup = true;
    for (const embedGroup of embedGroups) {
        embedGroup.forEach((embed) => {
            // Add color to all embeds (unless a parser already chose a colour for the embed)
            if (user?.color && embed.color === undefined) {
                embed.color = hexToColor(user.color);
            }
        });
        if (firstEmbedGroup) {
            if (!embedGroup[0]?.author && embedSize(embedGroup[0]) <= room && getThisModuleSetting('showAuthor') && user && username !== user.name) {
                embedGroup[0]["author"] = {
                    name: user.name,
                    icon_url: avatarURL(user.avatar, getPublicBase()) || undefined
                }
            }
            allRequests[allRequests.length - 1].params.embeds = embedGroup;
            firstEmbedGroup = false;
        }
        else {
            allRequests.push({
                hook: hook,
                params: {
                    username: username,
                    avatar_url: imgurl,
                    content: "",
                    embeds: embedGroup
                }
            });
        }
    }
    return allRequests;
}

export function hexToColor(hex) {
    hex = hex?.css ?? String(hex); // Color object (v12+) or plain "#rrggbb" string
    // Remove the '#' character if it exists at the beginning of the hex string
    hex = hex.replace(/^#/, '');

    // Parse the hex string into a decimal number
    const decimalColor = parseInt(hex, 16);

    return decimalColor;
}

export function removeEmptyEmbeds(embeds) {
    return embeds.filter(embed => embed.title || embed.description || !embed.footer);
}

export function getPropertyByString(obj, propString) {
    let props = propString.split('.');
    let current = obj;

    for (let i = 0; i < props.length; i++) {
        if (current[props[i]] !== undefined) {
            current = current[props[i]];
        } else {
            return undefined;
        }
    }
    return current;
}


export function censorId(docid) {
    // Censors IDs for anonymized names
    const firstPart = docid.substring(0, 4);
    const censoredId = `${firstPart}****`;

    return censoredId;
}


let warnedNoInviteURL = false; // once per session, not once per message

/** @param {boolean} withMedia - attach the message's own pictures: for the first of its Discord messages only */
export async function postParse(message, request, hookOverride = undefined, withMedia = true) {
    if (!request.params.avatar_url) {
        delete request.params.avatar_url; // Discord then uses the webhook's own
        if (!warnedNoInviteURL && getThisModuleSetting("avatarSource") !== "none") {
            warnedNoInviteURL = true;
            console.warn(game.i18n.localize("foundrytodiscord.warning.inviteURLNotSet"));
        }
    }
    let formData = new FormData();
    if (message && withMedia && (game.modules.get("chat-media")?.active || game.modules.get("chatgifs")?.active)) {
        const { formDataTemp, contentTemp } = getChatMediaAttachments(formData, request.params.content, message.content);
        if (formDataTemp !== formData) {
            formData = formDataTemp;
        }
        request.params.content = contentTemp;
    }
    if (message) {
        if (request.params.content === "" && request.params.embeds.length === 0 && !formData.get('files[0]')) {
            if (!message.content.includes('<img') && !message.content.includes('<video')) {
                console.error(game.i18n.localize("foundrytodiscord.error.parserEmptyResult"));
                return { waitHook: undefined, formData: {} };
            }
            else {
                request.params.content += await addMediaLinks(message);
            }
            if (request.params.content === "") {
                console.error(game.i18n.localize("foundrytodiscord.error.failedParsing"));
                return { waitHook: undefined, formData: {} };
            }
        }
    }
    let waitHook;
    let hook;
    if (hookOverride) {
        hook = hookOverride;
    }
    else {
        hook = request.hook;
    }
    if (hook) {
        if (hook.includes("?")) {
            waitHook = hook + "&wait=true";
        }
        else {
            waitHook = hook + "?wait=true";
        }
    }
    else {
        waitHook = undefined;
    }
    formData.append('payload_json', JSON.stringify(request.params));
    return { waitHook: waitHook, formData: formData };
}

function getChatMediaAttachments(formData, msgText, content) {
    const parser = new DOMParser();
    let doc = parser.parseFromString(content, "text/html");
    let mediaDivs = doc.querySelectorAll('.chat-media-image, .giphy-container');
    let filecount = 0;
    if (mediaDivs.length > 0) {
        mediaDivs.forEach((div) => {
            const imgElement = div.querySelector('img');
            const videoElement = div.querySelector('video');
            if (imgElement) {
                const dataSrc = imgElement.getAttribute('data-src');
                const src = imgElement.getAttribute('src');
                const altText = imgElement.getAttribute('alt');
                let srcToUse;
                if (dataSrc) {
                    srcToUse = dataSrc;
                }
                else if (src) {
                    srcToUse = src;
                }
                if (srcToUse) {
                    if (srcToUse.startsWith("data")) {
                        const blob = dataToBlob(srcToUse);
                        formData.append(`files[${filecount}]`, blob, altText);
                        filecount++;
                    }
                    else if (srcToUse.includes('http')) {
                        if (msgText !== "") {
                            msgText += "\n";
                        }
                        msgText += srcToUse;
                    }
                }
            }

            if (videoElement) {
                const src = videoElement.getAttribute('src');

                if (src) {
                    if (src.includes('http')) {
                        if (msgText !== "") {
                            msgText += "\n";
                        }
                        msgText += src;
                    }
                }
            }
        });
    }
    return { formDataTemp: formData, contentTemp: msgText };
}

async function addMediaLinks(message) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(message.content, "text/html");
    const images = doc.querySelectorAll('img');
    let links = "";
    for (const imgElement of images) {
        const src = imgElement.getAttribute('src');
        if (src.includes('http')) {
            if (links !== "") {
                links += "\n";
            }
            links += src;
        }
        else if (src) {
            links += await generateimglink(src, false);
        }
    }
    const videos = doc.querySelectorAll('video');
    for (const videoElement of videos) {
        const src = videoElement.getAttribute('src');
        if (src.includes('http')) {
            if (links !== "") {
                links += "\n";
            }
            links += src;
        }
    }
    if (links) {
        console.log(game.i18n.format("foundrytodiscord.info.mediaLinksFound", { links }));
    }
    return links;
}

export async function getMessageInfo(webhook, messageID) {
    if (webhook.split('?').length > 1) {
        const querysplit = webhook.split('?');
        webhook = querysplit[0] + '/messages/' + messageID + '?' + querysplit[1];
    } else {
        webhook = webhook + '/messages/' + messageID;
    }
    const requestOptions = {
        method: "GET"
    };
    return await fetch(webhook, requestOptions)
        .catch(error => {
            console.error(game.i18n.localize("foundrytodiscord.error.getMessageInfo"), error);
        });
}