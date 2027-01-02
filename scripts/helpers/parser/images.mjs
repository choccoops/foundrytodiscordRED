import { getThisModuleSetting } from "../modulesettings.mjs";
import { avatarURL, encodePath, isAbsolute, publicBase } from "../avatar.mjs";

//Convert base64 to a blob
export function dataToBlob(base64String) {
    const byteCharacters = atob(base64String.split(',')[1]);
    const byteArrays = [];
    for (let offset = 0; offset < byteCharacters.length; offset += 1024) {
        const slice = byteCharacters.slice(offset, offset + 1024);
        const byteNumbers = new Array(slice.length);
        for (let i = 0; i < slice.length; i++) {
            byteNumbers[i] = slice.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        byteArrays.push(byteArray);
    }
    const parts = base64String.split(',');
    let mimeType;
    if (parts.length > 0) {
        // Get the part before the semicolon in the first segment
        const mimeTypeSegment = parts[0].split(';')[0];
        // Extract the actual MIME type
        mimeType = mimeTypeSegment.split(':')[1];
    }
    return new Blob(byteArrays, { type: mimeType });
}

/** Foundry's public address, or "": see publicBase in ../avatar.mjs. */
export function getPublicBase() {
    return publicBase({
        inviteURL: getThisModuleSetting("inviteURL"),
        origin: globalThis.window?.location?.origin,
        routePrefix: globalThis.ROUTE_PREFIX
    });
}

/**
 * The address of one of Foundry's images, or "" without a usable one.
 * @param {boolean} requireAvatarCompatible - for avatars and embed icons: only what Discord can fetch and draw,
 *   else the default avatar
 */
export async function generateimglink(imgSrc, requireAvatarCompatible = false) {
    if (!imgSrc) return getDefaultAvatarLink();
    const base = getPublicBase();
    if (requireAvatarCompatible) return avatarURL(imgSrc, base) || getDefaultAvatarLink();
    if (isAbsolute(imgSrc)) return imgSrc;
    if (/^(?:data|blob):/i.test(imgSrc)) return "";
    // A link in a message may point into a home network, if that's the Invite URL somebody chose.
    const invite = getThisModuleSetting("inviteURL") ?? "";
    const linkBase = base || (/^https?:\/\/[^/]/i.test(invite) ? invite.replace(/\/*$/, "/") : "");
    return linkBase ? `${linkBase}${encodePath(imgSrc)}` : "";
}

export function getDefaultAvatarLink() {
    return avatarURL("modules/foundrytodiscord/src/images/defaultavatar.png", getPublicBase());
}
