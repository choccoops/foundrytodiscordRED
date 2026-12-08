/*
 * Neon Market (module id "cpr-neon-market") card handlers for MessageParserCPR.
 *
 * Chat messages the module creates (verified against the module's source, v1.5.0). None carry
 * flags, so the handlers key on the module's own root class "neon-market-receipt":
 *  - scripts/transactions.js #receipt → templates/chat-receipt.hbs: a buy or sell receipt
 *    (header icon fa-receipt = bought, fa-hand-holding-dollar = sold). Whispered when the
 *    "receiptMode" setting is "private"; not posted at all when it is "none".
 *  - scripts/services/service-runner.js card → templates/chat-service.hbs: a clinic or tech-shop
 *    service (".nm-service-card" with ".nm-service-verdict"), with the check's dice in `rolls`.
 *  - scripts/tech/tech-ops.js restock: a Tech Upgrade stock card (".nm-service-card", header icon
 *    fa-microchip, no verdict), whispered to the GMs, with the stock rolls in `rolls`.
 */

import { isGmOnly, SUPPRESS } from "./util.mjs";

const MODULE_ID = "cpr-neon-market";
const SOURCE = "Neon Market";
const GREEN = 0x38ff9c;
const RED = 0xff4b4b;
const DEFAULT = 0xff2a6d;

/* ---------------------------------------- */
/*  Small local helpers                     */
/* ---------------------------------------- */

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const clip = (s, n) => {
    const t = String(s ?? "");
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const escapeHTML = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function field(name, value, inline = true) {
    const n = clip(clean(name), 256);
    const v = clip(String(value ?? "").trim(), 1024);
    if (!n || !v) return null;
    return { name: n, value: v, inline };
}

function rootOf(doc) {
    try {
        return doc?.querySelector?.(".neon-market-receipt") ?? null;
    } catch (e) {
        return null;
    }
}

/** The shop's accent (style="--nm-accent:#ff2a6d") as a Discord colour, or null. */
function accentOf(root) {
    const m = /--nm-accent\s*:\s*#([0-9a-f]{3}|[0-9a-f]{6})\b/i.exec(root?.getAttribute?.("style") ?? "");
    if (!m) return null;
    const hex = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
    return parseInt(hex, 16);
}

const headerName = (root) => clean(root.querySelector("header strong")?.textContent);
const headerLine = (root) => clean(root.querySelector("header span")?.textContent);
const hasIcon = (root, cls) => !!root.querySelector(`header i.${cls}`);

/** The receipt's lines: "name ×qty" and price, as HTML list items for formatText. */
function listHTML(root, { max = 40 } = {}) {
    const items = [...root.querySelectorAll(":scope > ul > li")];
    const rows = items.slice(0, max).map((li) => {
        const spans = li.querySelectorAll(":scope > span");
        if (spans.length >= 2) return `<li>${escapeHTML(clean(spans[0].textContent))} — <b>${escapeHTML(clean(spans[1].textContent))}</b></li>`;
        return `<li>${escapeHTML(clean(li.textContent))}</li>`;
    });
    if (items.length > max) rows.push(`<li>… +${items.length - max}</li>`);
    return rows.length ? `<ul>${rows.join("")}</ul>` : "";
}

/** "Paid 1,200eb" from the card's footer. */
function footerField(root) {
    const footer = root.querySelector(":scope > footer");
    if (!footer) return null;
    return field(clean(footer.querySelector("span")?.textContent) || "Total", `**${clean(footer.querySelector("strong")?.textContent)}**`);
}

const isService = (root) => !!root?.classList?.contains("nm-service-card") && !!root.querySelector(".nm-service-verdict");
const isStock = (root) => !!root?.classList?.contains("nm-service-card") && !root.querySelector(".nm-service-verdict");
const isReceipt = (root) => !!root && !root.classList.contains("nm-service-card");

function receipt(root, bought) {
    const fields = [footerField(root)];
    const balance = clean(root.querySelector(".nm-receipt-balance")?.textContent);
    if (balance) fields.push(field("Balance", balance, false));
    return [{
        title: clip(headerName(root) || SOURCE, 256),
        description: `${escapeHTML(headerLine(root))}${listHTML(root)}`,
        color: accentOf(root) ?? DEFAULT,
        fields: fields.filter(Boolean),
        footer: { text: `${SOURCE} · ${bought ? "Purchase" : "Sale"}` }
    }];
}

/* ---------------------------------------- */
/*  Handlers                                */
/* ---------------------------------------- */

export const handlers = [
    {
        // Suppressed: a card the players never see (the GM's Tech Upgrade restock, a private receipt
        // whispered to GMs only, or a blind message).
        id: `${MODULE_ID}.gm-only`,
        test(message, doc) {
            return !!rootOf(doc) && isGmOnly(message);
        },
        async build() {
            return SUPPRESS;
        }
    },
    {
        // Receipt of a purchase (transactions.js #receipt, kind "buy").
        id: `${MODULE_ID}.purchase`,
        test(message, doc) {
            const root = rootOf(doc);
            return isReceipt(root) && hasIcon(root, "fa-receipt");
        },
        async build(message, doc) {
            return receipt(rootOf(doc), true);
        }
    },
    {
        // Receipt of a sale to the shop (transactions.js #receipt, kind "sell").
        id: `${MODULE_ID}.sale`,
        test(message, doc) {
            const root = rootOf(doc);
            return isReceipt(root) && !hasIcon(root, "fa-receipt");
        },
        async build(message, doc) {
            return receipt(rootOf(doc), false);
        }
    },
    {
        // A clinic or tech-shop service: the check, success or failure, what was done, the fee.
        id: `${MODULE_ID}.service`,
        roll: true,
        test(message, doc) {
            return isService(rootOf(doc));
        },
        async build(message, doc) {
            const root = rootOf(doc);
            const success = root.classList.contains("is-success");
            const fields = [];
            const verdict = clean(root.querySelector(".nm-service-verdict")?.textContent);
            if (verdict) fields.push(field("Result", `${success ? "✅" : "❌"} **${verdict}**`));
            const roll = root.querySelector(".nm-service-roll");
            if (roll) {
                const line = clean(roll.querySelector("span")?.textContent);
                const total = clean(roll.querySelector("strong")?.textContent);
                const dv = clean(roll.querySelector("em")?.textContent);
                fields.push(field("Check", `${line ? `\`${line}\` = ` : ""}**${total}**${dv ? ` ${dv}` : ""}`));
            }
            fields.push(footerField(root));
            const time = clean(root.querySelector(".nm-service-time")?.textContent);
            if (time) fields.push(field("Time", time));
            const balance = clean(root.querySelector(".nm-receipt-balance")?.textContent);
            if (balance) fields.push(field("Balance", balance, false));
            const who = clean(root.querySelector(".nm-service-who")?.textContent);
            const job = headerLine(root);
            const venue = hasIcon(root, "fa-user-doctor") ? "Clinic" : hasIcon(root, "fa-screwdriver-wrench") ? "Tech shop" : "Service";
            return [{
                title: clip([headerName(root), job].filter(Boolean).join(" · ") || SOURCE, 256),
                description: `${escapeHTML(who)}${listHTML(root)}`,
                color: success ? GREEN : RED,
                fields: fields.filter(Boolean),
                footer: { text: `${SOURCE} · ${venue}` }
            }];
        }
    },
    {
        // Tech Upgrade stock rolled onto a tech shop (GM whisper).
        id: `${MODULE_ID}.tup-stock`,
        test(message, doc) {
            return isStock(rootOf(doc));
        },
        async build(message, doc) {
            const root = rootOf(doc);
            const nothing = clean(root.querySelector(":scope > p")?.textContent);
            return [{
                title: clip(headerName(root) || SOURCE, 256),
                description: `${escapeHTML(headerLine(root))}${listHTML(root) || (nothing ? `<br>${escapeHTML(nothing)}` : "")}`,
                color: accentOf(root) ?? DEFAULT,
                footer: { text: `${SOURCE} · Tech Upgrades` }
            }];
        }
    }
];

export const htmlTransforms = [];
