/*
 * Cyberpunk Calendar (module id "cyberpunk-calendar") card handler for MessageParserCPR.
 *
 * The module posts one kind of message (scripts/app.js postToChat, the window's "Show date in
 * chat" button), with no flags:
 *   <div class="cprcal-card" style="--cal: #ff1744">
 *     <div class="cprcal-card-kicker">// GROUP DATE</div>
 *     <div class="cprcal-card-name">{calendar name}</div>
 *     <div class="cprcal-card-date">
 *       <span class="cprcal-card-day">06</span>
 *       <span class="cprcal-card-rest"><span>October 2045</span><small>Saturday · 06.10.2045</small></span>
 *     </div>
 *   </div>
 * A calendar shared with some players only is whispered to them and the GMs.
 */

import { isGmOnly, SUPPRESS } from "./util.mjs";

const MODULE_ID = "cyberpunk-calendar";
const DEFAULT = 0xff1744;

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const clip = (s, n) => {
    const t = String(s ?? "");
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const escapeHTML = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function rootOf(doc) {
    try {
        return doc?.querySelector?.(".cprcal-card") ?? null;
    } catch (e) {
        return null;
    }
}

/** The calendar's colour (style="--cal: #00f0ff") as a Discord colour. */
function colorOf(root) {
    const m = /--cal\s*:\s*#([0-9a-f]{3}|[0-9a-f]{6})\b/i.exec(root?.getAttribute?.("style") ?? "");
    if (!m) return DEFAULT;
    const hex = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
    return parseInt(hex, 16);
}

/** The module's title when it is loaded ("Cyberpunk Calendar" otherwise). */
function moduleTitle() {
    try {
        if (game?.i18n?.has?.("CPRCAL.Title")) return game.i18n.localize("CPRCAL.Title");
    } catch (e) { /* not loaded */ }
    return "Cyberpunk Calendar";
}

export const handlers = [
    {
        // "Show date in chat": a calendar's current date.
        id: `${MODULE_ID}.date`,
        test(message, doc) {
            return !!rootOf(doc);
        },
        async build(message, doc) {
            if (isGmOnly(message)) return SUPPRESS; // a date shown to the GMs alone
            const root = rootOf(doc);
            if (!root) return [];
            const kicker = clean(root.querySelector(".cprcal-card-kicker")?.textContent).replace(/^\/\/\s*/, "");
            const name = clean(root.querySelector(".cprcal-card-name")?.textContent);
            const day = clean(root.querySelector(".cprcal-card-day")?.textContent);
            const rest = root.querySelector(".cprcal-card-rest");
            const monthYear = clean(rest?.querySelector(":scope > span")?.textContent);
            const small = clean(rest?.querySelector("small")?.textContent);
            const date = [day, monthYear].filter(Boolean).join(" ");
            if (!name && !date) return [];
            const embed = {
                title: clip(name || moduleTitle(), 256),
                description: `<b>${escapeHTML(date)}</b>${small ? `<br>${escapeHTML(small)}` : ""}`,
                color: colorOf(root),
                footer: { text: moduleTitle() }
            };
            if (kicker) embed.author = { name: clip(kicker, 256) };
            return [embed];
        }
    }
];

export const htmlTransforms = [];
