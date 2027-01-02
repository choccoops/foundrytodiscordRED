/**
 * Font Awesome icons as emoji. Discord can't draw an icon font, so an icon in a card becomes the emoji listed here;
 * icons that aren't listed (buttons, arrows, decoration) are left out. Other modules add theirs with the API's addIconEmojis.
 */
import { getThisModuleSetting } from "../modulesettings.mjs";

const ICONS = new Map(Object.entries({
    // Weather (Neon Hub's conditions first)
    "sun": "☀️", "cloud": "☁️", "cloud-rain": "🌧️", "cloud-showers-heavy": "🌧️", "radiation": "☢️", "fire": "🔥",
    "house-flood-water": "🌊", "droplet": "🩸", "flask": "🧪", "cloud-bolt": "⛈️", "smog": "🌫️", "temperature-low": "🥶",
    "temperature-high": "🥵", "wind": "💨", "power-off": "🔌",
    "umbrella": "☔", "snowflake": "❄️", "cloud-sun": "⛅", "cloud-sun-rain": "🌦️", "cloud-moon": "☁️", "cloud-moon-rain": "🌧️",
    "moon": "🌙", "temperature-half": "🌡️", "tornado": "🌪️", "hurricane": "🌀", "rainbow": "🌈", "water": "🌊", "meteor": "☄️",
    // Money and trade
    "wallet": "👛", "coins": "🪙", "sack-dollar": "💰", "money-bill": "💵", "money-bill-wave": "💵", "credit-card": "💳",
    "hand-holding-dollar": "💸", "file-invoice-dollar": "🧾", "receipt": "🧾", "cart-shopping": "🛒", "cart-plus": "🛒",
    "bag-shopping": "🛍️", "store": "🏪", "shop": "🏪", "tags": "🏷️", "scale-balanced": "⚖️", "handshake": "🤝", "gift": "🎁",
    "box": "📦", "box-open": "📦", "boxes-stacked": "📦", "suitcase": "🧳", "briefcase": "💼", "gem": "💎",
    // Places
    "house": "🏠", "house-chimney": "🏠", "house-chimney-window": "🏠", "house-signal": "🏠", "home": "🏠", "building": "🏢",
    "building-columns": "🏛️", "city": "🏙️", "warehouse": "🏭", "industry": "🏭", "dungeon": "🏰", "door-open": "🚪", "door-closed": "🚪",
    "location-dot": "📍", "map-marker-alt": "📍", "map-pin": "📍", "map": "🗺️", "map-location-dot": "🗺️", "earth-americas": "🌎", "globe": "🌐",
    "bed": "🛏️", "couch": "🛋️",
    // People
    "user": "👤", "user-plus": "👤", "user-tie": "👔", "user-secret": "🕵️", "user-ninja": "🥷", "user-doctor": "🧑‍⚕️", "user-astronaut": "🧑‍🚀",
    "users": "👥", "user-group": "👥", "people-group": "👥", "people-roof": "👪", "person-running": "🏃", "person-walking": "🚶",
    "person-falling": "🤕", "id-card": "🪪", "id-badge": "🪪", "robot": "🤖", "ghost": "👻", "masks-theater": "🎭", "handcuffs": "⛓️",
    "face-smile": "🙂", "face-angry": "😠", "brain": "🧠",
    // Dice, combat and health
    "dice": "🎲", "dice-d20": "🎲", "dice-d10": "🎲", "dice-d6": "🎲", "dice-six": "🎲", "dice-one": "🎲", "skull": "💀", "skull-crossbones": "☠️",
    "heart": "❤️", "heart-pulse": "💓", "heart-crack": "💔", "crosshairs": "🎯", "bullseye": "🎯", "gun": "🔫", "person-rifle": "🔫",
    "hand-fist": "👊", "burst": "💥", "explosion": "💥", "bomb": "💣", "shield": "🛡️", "shield-halved": "🛡️", "shield-alt": "🛡️",
    "shield-heart": "🛡️", "shield-virus": "🛡️", "biohazard": "☣️", "virus": "🦠", "syringe": "💉", "pills": "💊", "capsules": "💊",
    "kit-medical": "🩹", "bandage": "🩹", "truck-medical": "🚑", "stethoscope": "🩺", "bone": "🦴", "lungs": "🫁", "dumbbell": "🏋️",
    // Time
    "clock": "🕒", "stopwatch": "⏱️", "hourglass-start": "⏳", "hourglass-half": "⏳", "hourglass-end": "⌛", "bell": "🔔",
    "calendar": "📅", "calendar-day": "📅", "calendar-days": "📅", "calendar-week": "📅", "calendar-plus": "📅", "calendar-check": "📅", "calendar-xmark": "📅",
    // Messages and media
    "phone": "📞", "phone-volume": "📞", "mobile-screen-button": "📱", "envelope": "✉️", "paper-plane": "📨", "comment": "💬", "comments": "💬",
    "comment-dots": "💬", "bullhorn": "📢", "newspaper": "📰", "tower-broadcast": "📡", "satellite-dish": "📡", "book": "📕", "book-open": "📖",
    "scroll": "📜", "note-sticky": "📝", "file-lines": "📄", "image": "🖼️", "camera": "📷", "film": "🎞️", "clapperboard": "🎬",
    "music": "🎵", "microphone-lines": "🎤", "palette": "🎨", "gamepad": "🎮",
    // Vehicles
    "car": "🚗", "car-side": "🚗", "car-burst": "💥", "taxi": "🚕", "truck-pickup": "🛻", "truck-monster": "🛻", "motorcycle": "🏍️", "bicycle": "🚲",
    "helicopter": "🚁", "plane": "✈️", "ship": "🚢", "train-subway": "🚇", "horse": "🐎", "gas-pump": "⛽", "road": "🛣️", "rocket": "🚀",
    // Tech and tools
    "bolt": "⚡", "bolt-lightning": "⚡", "plug": "🔌", "plug-circle-xmark": "🔌", "microchip": "💾", "memory": "💾", "sd-card": "💾",
    "network-wired": "🌐", "terminal": "💻", "laptop-code": "💻", "server": "🗄️", "screwdriver-wrench": "🛠️", "wrench": "🔧", "hammer": "🔨",
    "toolbox": "🧰", "gear": "⚙️", "gears": "⚙️", "puzzle-piece": "🧩", "lightbulb": "💡", "magnifying-glass": "🔍", "wand-magic-sparkles": "✨",
    "key": "🔑", "lock": "🔒", "lock-open": "🔓", "link": "🔗", "gavel": "🔨",
    // Food, style and leisure
    "mug-hot": "☕", "utensils": "🍴", "martini-glass": "🍸", "champagne-glasses": "🥂", "shirt": "👕", "seedling": "🌱", "dumpster": "🗑️",
    "dumpster-fire": "🔥", "graduation-cap": "🎓",
    // Verdicts and signs
    "check": "✅", "circle-check": "✅", "check-double": "✅", "xmark": "❌", "circle-xmark": "❌", "ban": "🚫", "hand": "✋",
    "triangle-exclamation": "⚠️", "exclamation-triangle": "⚠️", "circle-exclamation": "❗", "circle-info": "ℹ️", "circle-question": "❓",
    "star": "⭐", "ranking-star": "🏆", "crown": "👑", "award": "🏅", "medal": "🏅", "flag": "🚩", "flag-checkered": "🏁",
    "arrow-trend-up": "📈", "arrow-trend-down": "📉", "chart-line": "📈", "eye": "👁️"
}));

const BARE = /^(?:fa-)?([a-z0-9][a-z0-9-]*)$/;
/** Links, rolls and buttons are written out (or dropped) as a whole: their icons are decoration. */
const NOT_IN = "a[data-uuid], a[data-action], .content-link, .inline-roll, .inline-request-roll, button, pre, code";
const INLINE = new Set(["a", "b", "strong", "i", "em", "u", "s", "small", "span", "sup", "sub", "label"]);

const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const isBlank = (node) => node.textContent.trim() === "";
const enabled = () => getThisModuleSetting("iconEmoji") !== false;

/**
 * Adds icons, or changes what they turn into. In the API as addIconEmojis.
 * @param {Object<string, string>} entries - icon name ("fa-dragon" or "dragon") → emoji; "" leaves the icon out
 */
export function addIconEmojis(entries) {
    for (const [name, emoji] of Object.entries(entries ?? {})) {
        const icon = BARE.exec(name)?.[1];
        if (!icon || typeof emoji !== "string") {
            console.warn(`foundrytodiscord | addIconEmojis: "${name}" needs a Font Awesome icon name and an emoji.`);
            continue;
        }
        ICONS.set(icon, emoji.trim());
    }
}

/** The emoji of an icon element, or "" (not an icon, not listed, or the setting is off). */
export function iconEmoji(element) {
    if (!element || !enabled()) return "";
    for (const name of element.classList) {
        const emoji = name.startsWith("fa-") ? ICONS.get(name.slice(3)) : "";
        if (emoji) return emoji;
    }
    return "";
}

/** Every icon with an emoji in root. */
function iconsIn(root) {
    return [...root.querySelectorAll('i[class*="fa-"], span[class*="fa-"]')].filter(el =>
        el.children.length === 0 && isBlank(el) && !el.closest(NOT_IN) && iconEmoji(el) !== "");
}

/** Puts emoji in place of the icons in root. */
export function replaceIcons(root) {
    for (const icon of iconsIn(root)) {
        const emoji = document.createTextNode(iconEmoji(icon));
        icon.replaceWith(emoji);
        addSpace(emoji, root);
    }
}

/** One space between the emoji and what follows it on its line. Outside <b> and the like: "**☀️ **" isn't bold on Discord. */
function addSpace(emoji, root) {
    const isLast = (node) => {
        for (let next = node.nextSibling; next; next = next.nextSibling) if (!isBlank(next)) return false;
        return true;
    };
    let node = emoji;
    while (isLast(node) && node.parentNode !== root && INLINE.has(node.parentNode?.localName)) node = node.parentNode;
    if (isLast(node)) return;
    for (let next = node.nextSibling; next && !trimLead(next); next = next.nextSibling);
    node.after(" ");
}

/** Removes the white space a node starts with; false if there is nothing else in it. */
function trimLead(node) {
    if (node.nodeType === 3) {
        node.textContent = node.textContent.trimStart();
        return node.textContent !== "";
    }
    if (node.localName === "br") return true;
    for (const child of [...node.childNodes]) if (trimLead(child)) return true;
    return false;
}

/** A card's title with the icon it has in the card: parsers read a title as plain text, which has no icon. */
export function withTitleIcon(title, html) {
    if (!title || !enabled() || !String(html ?? "").includes("fa-")) return title;
    const root = document.createElement("div");
    root.innerHTML = html;
    const plain = clean(title);
    for (const icon of iconsIn(root)) {
        const text = clean(textAfter(icon, root));
        if (text && (plain === text || (plain.startsWith(text) && icon.closest("header, h1, h2, h3, h4, h5, h6")))) {
            return `${iconEmoji(icon)} ${title}`;
        }
    }
    return title;
}

/** The first text after an element. */
function textAfter(element, root) {
    let passed = false;
    const walk = (node) => {
        if (node === element) passed = true;
        else if (node.nodeType === 3) return passed && !isBlank(node) ? node.textContent : "";
        else for (const child of node.childNodes) {
            const text = walk(child);
            if (text) return text;
        }
        return "";
    };
    return walk(root);
}
