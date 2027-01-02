/**
 * Picture addresses for Discord. No Foundry globals, see tests/avatar.test.mjs.
 *
 * Discord fetches a webhook's avatar_url itself, so the address has to work from the internet, and the picture has to
 * be a raster image: it never draws SVG, and it can't use video. PNG, JPEG and GIF are safe. WebP is accepted here, as
 * the original module always did; Discord's webhook documentation has no list of formats. AVIF is left out.
 */
const AVATAR_FORMATS = ["jpg", "jpeg", "png", "webp", "gif"];
/** Foundry's and Cyberpunk RED's stock icons: they say nothing about who is speaking. */
const STOCK_ICON = /(?:^|\/)icons\/(?:svg|compendium\/default)\//i;
const ABSOLUTE = /^(?:https?:)?\/\//i;

export const isAbsolute = (src) => ABSOLUTE.test(String(src ?? ""));

export function isAvatarImage(src) {
    if (typeof src !== "string" || src === "" || src.includes("*")) return false; // "*": a wildcard token
    const path = src.split(isAbsolute(src) ? /[?#]/ : "?")[0]; // "#" is allowed in a file's name
    return AVATAR_FORMATS.includes(/\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase());
}

export const isStockIcon = (src) => STOCK_ICON.test(String(src ?? ""));

/** Can the internet reach this host? No for this machine, private networks and names without a domain. */
export function isPublicHost(hostname) {
    const host = String(hostname ?? "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (host.includes(":")) return !/^(?:::|f[cd]|fe[89ab])/.test(host); // IPv6 (also ::1 and IPv4 in IPv6)
    const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
    if (ip) {
        const [a, b] = [Number(ip[1]), Number(ip[2])];
        return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168));
    }
    return host.includes(".") && !/\.(?:localhost|local|lan|home|internal|intranet|test|home\.arpa)$/.test(host);
}

function parse(url) {
    try {
        const parsed = new URL(url);
        return /^https?:$/.test(parsed.protocol) && parsed.hostname ? parsed : null;
    }
    catch (e) {
        return null;
    }
}

/**
 * The public address of Foundry's files, ending in "/", or "" when there is none.
 * The Game Invite URL wins; without a usable one, the address this browser has Foundry open at.
 * @param {object} o
 * @param {string} [o.inviteURL]   - the setting; "http://" is its placeholder
 * @param {string} [o.origin]      - window.location.origin
 * @param {string} [o.routePrefix] - Foundry's route prefix, if it runs under one
 */
export function publicBase({ inviteURL = "", origin = "", routePrefix = "" } = {}) {
    const prefix = String(routePrefix ?? "").replace(/^\/+|\/+$/g, "");
    for (const address of [String(inviteURL ?? "").trim(), origin]) {
        const url = parse(address);
        if (!url || !isPublicHost(url.hostname)) continue;
        // The Forge's own site (an invitation link) has no game files: those are on the game's subdomain.
        if (/^(?:www\.)?forge-vtt\.com$/i.test(url.hostname)) continue;
        const path = url.pathname.replace(/\/(?:join|game|setup|auth|players)\/?$/i, "").replace(/^\/+|\/+$/g, "");
        return `${url.origin}/${[path || prefix].filter(Boolean).map(p => `${p}/`).join("")}`;
    }
    return "";
}

/** A path in Foundry's files as part of an address. Paths that are encoded already stay as they are. */
export function encodePath(path) {
    const clean = String(path).replace(/^\/+/, "");
    let encoded;
    try {
        encoded = decodeURI(clean) !== clean ? clean : encodeURI(clean);
    }
    catch (e) {
        encoded = encodeURI(clean);
    }
    return encoded.replaceAll("#", "%23");
}

/** The address Discord can fetch this picture from, or "" when it can't use it. */
export function avatarURL(src, base) {
    if (!isAvatarImage(src) || isStockIcon(src)) return "";
    if (isAbsolute(src)) {
        const url = parse(src.startsWith("//") ? `https:${src}` : src);
        return url && isPublicHost(url.hostname) ? url.href : "";
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return ""; // data:, blob:
    return base ? `${base}${encodePath(src)}` : "";
}

/** The first picture of the list Discord can use, or "". */
export function firstAvatar(sources, base) {
    for (const src of sources) {
        const url = avatarURL(src, base);
        if (url) return url;
    }
    return "";
}

/**
 * The pictures to try for somebody who speaks, best first.
 * @param {object} o
 * @param {"portrait"|"token"|"user"} o.source - the "Avatar picture" setting
 * @param {object} [o.token]     - the speaking TokenDocument
 * @param {object} [o.actor]     - the Actor in message.speaker
 * @param {object} [o.character] - the author's assigned character, for a post out of character
 * @param {object} [o.author]    - the User, when their picture may stand in
 * @param {string} [o.chatPortrait] - the picture the Chat Portrait module put on the message
 */
export function avatarSources({ source, token, actor, character, author, chatPortrait }) {
    const user = author?.avatar;
    if (source === "user") return [user];
    const of = (who, placed) => {
        const portrait = [who?.img];
        const art = [placed?.texture?.src, who?.prototypeToken?.texture?.src];
        return source === "token" ? [...art, ...portrait] : [...portrait, ...art];
    };
    return [chatPortrait, ...(token ? of(token.actor, token) : []), ...of(actor), ...of(character), user];
}

/**
 * The pictures a card names for whoever posts it: data-discord-avatar on its outermost element, then an <img> that element
 * starts with. Pictures further inside are of something else.
 */
export function cardPictures(html) {
    const root = document.createElement("div");
    root.innerHTML = html ?? "";
    if (root.children.length !== 1) return [];
    const card = root.children[0];
    const first = card.firstElementChild;
    return [card.getAttribute("data-discord-avatar"), first?.localName === "img" ? first.getAttribute("src") : null].filter(Boolean);
}
