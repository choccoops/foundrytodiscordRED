/**
 * Card handlers for "Neon Hub" (module id `cpr-neon-hub`) and its add-on "Neon Hub: Full Borg"
 * (module id `cpr-neon-full-borg`, shipped in the same package).
 *
 * Neon Hub sets no message flags: its cards are recognised by their root classes, all of them its own.
 *   - `.neon-hub-chat`  (header + paragraphs + `ul.nh-ls-totals`): Headquarters month (templates/hq/month-card.hbs),
 *     HQ purchases, lifestyle bill / art / Humanity / incident cards (templates/lifestyle/*.hbs), a new
 *     lifestyle month, a household's rent pool.
 *   - `.nh-cal-card`    (kicker + name): group date, rent day, weather forecast, downtime (templates/calendar/*.hbs),
 *     Street Cred and Role Perks cards, gigs, screamsheets, the street feed, skin-armor repairs.
 *   - `.neon-hub-card`  (h3 + paragraphs): modular weapons.
 *   - `.fbc-chat`       (h3 + paragraphs): Full Borg's Go Metal report.
 * Plain `Roll#toMessage` rolls (reputation, facedown, backup, hires, disguise, health-plan response) carry
 * only a flavor and fall through to the generic roll embed.
 */

import { isGmOnly, SUPPRESS } from "./util.mjs";
import { iconEmoji } from "../../helpers/emojis/icons.mjs";

const HUB = "Neon Hub";

const COLOR = {
    pink: 0xff2a6d,  // Neon Hub's accent
    cyan: 0x05d9e8,
    ok: 0x39ff88,
    due: 0xb06a00,   // .nh-due
    gm: 0x36364f
};

/* ------------------------------------------ */
/*  Small helpers (kept local on purpose)     */
/* ------------------------------------------ */

const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const esc = (text) => String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function has(doc, selector) {
    try {
        return !!doc?.querySelector?.(selector);
    }
    catch (e) {
        return false;
    }
}

/** An element's text, after the emoji of the icon it starts with. */
const withIcon = (el) => [iconEmoji(el?.querySelector(":scope > i")), clean(el?.textContent)].filter(Boolean).join(" ");

/** Blind, or whispered to GMs only (see util.mjs): such cards are not posted at all. */
const gmOnly = isGmOnly;

const footerOf = (feature, brand = HUB) => ({ text: `${brand}${feature ? ` · ${feature}` : ""}` });

/** GM-only cards are suppressed: even a stub would tell players the GM did something secretly. */
function withheld(feature, brand = HUB) {
    return SUPPRESS;
}

async function md(parser, html) {
    return (await parser.formatText(String(html ?? ""))).trim();
}

/** "#ff2a6d" (from style="--cal: …") → 0xff2a6d. */
function cssColor(el, variable) {
    const style = el?.getAttribute?.("style") ?? "";
    const m = new RegExp(`${variable}\\s*:\\s*#([0-9a-f]{6}|[0-9a-f]{3})\\b`, "i").exec(style);
    if (!m) return null;
    const hex = m[1].length === 3 ? m[1].split("").map(c => c + c).join("") : m[1];
    return parseInt(hex, 16);
}

/** Buttons and journal links are Foundry chrome; take them out of the working copy. */
function scrub(root) {
    root.querySelectorAll("button, .nh-jr-card-open, [hidden], [style*='display:none'], [style*='display: none']").forEach(el => el.remove());
}

/** `<li><span>a</span><span>b</span></li>` reads "ab" once flattened: put a separator between the cells. */
function separateCells(root) {
    for (const li of root.querySelectorAll("li")) {
        const cells = [...li.children].filter(el => ["SPAN", "B"].includes(el.tagName));
        for (let i = 1; i < cells.length; i++) cells[i].before(" — ");
    }
}

/** A list's items as markdown lines. */
async function listLines(parser, ul, mark = (li) => "") {
    const lines = [];
    for (const li of ul?.querySelectorAll?.(":scope > li") ?? []) {
        const text = await md(parser, li.innerHTML);
        if (text) lines.push(`${mark(li)}${text}`);
    }
    return lines;
}

/* ------------------------------------------ */
/*  .neon-hub-chat (Headquarters, Lifestyle)  */
/* ------------------------------------------ */

function hubChatFeature(root) {
    const icon = root.querySelector("header i, :scope > i");
    const cls = (c) => root.classList.contains(c);
    if (cls("nh-month") || icon?.classList.contains("fa-house-signal")) return "Headquarters";
    if (cls("nh-ls-acard")) return "Lifestyle · Art";
    if (cls("nh-ls-hcard")) return "Lifestyle · Humanity";
    if (icon?.classList.contains("fa-people-roof")) return "Household";
    return "Lifestyle";
}

async function buildHubChat(message, doc, parser) {
    const work = doc.cloneNode(true);
    const root = work.querySelector(".neon-hub-chat");
    if (!root) return [];
    const feature = hubChatFeature(root);
    if (gmOnly(message)) return withheld(feature);
    scrub(work);
    separateCells(root);

    const header = root.querySelector(":scope > header");
    let title = clean(header?.textContent);
    header?.remove();
    const fields = [];

    // Bill groups / Humanity losses & gains: one field each, "label — total" over the lines.
    for (const details of [...root.querySelectorAll("details")]) {
        const summary = details.querySelector("summary");
        const name = clean(summary?.querySelector("span")?.textContent) || clean(summary?.textContent);
        const total = clean(summary?.querySelector("b")?.textContent);
        const lines = await listLines(parser, details.querySelector("ul"), () => "- ");
        fields.push({ name: total ? `${name} — ${total}` : name, value: lines.join("\n") || total || "—", inline: false });
        details.remove();
    }
    // Totals (Paid / Balance, Net / Now, Roll / Materials, Pool): inline fields.
    let due = !!root.querySelector(".nh-due");
    for (const ul of [...root.querySelectorAll("ul.nh-ls-totals")]) {
        for (const li of ul.querySelectorAll(":scope > li")) {
            const label = li.querySelector("span");
            const value = li.querySelector("b");
            if (!label || !value) continue;
            // the cell separator is text; read the label without it
            fields.push({ name: clean(label.textContent).replace(/\s*—\s*$/, ""), value: `**${clean(value.textContent)}**`, inline: true });
        }
        ul.remove();
    }

    // No header (an HQ purchase): the first line is the news.
    if (!title) {
        const small = root.querySelector("small");
        const ip = clean(small?.textContent);
        small?.remove();
        root.querySelector("br")?.remove();
        title = feature;
        if (ip) fields.push({ name: "HQ IP", value: ip, inline: true });
    }

    let color = COLOR.pink;
    if (root.classList.contains("nh-ls-acard")) color = root.querySelector(".fa-circle-check") ? COLOR.ok : COLOR.due;
    else if (due) color = COLOR.due;

    return [{
        title,
        description: root.innerHTML.trim(),
        color,
        fields,
        footer: footerOf(feature)
    }];
}

/* ------------------------------------------ */
/*  .nh-cal-card (calendar, journal, cred…)   */
/* ------------------------------------------ */

function calFeature(root) {
    const cls = (c) => root.classList.contains(c);
    if (cls("nh-wx-card")) return "Weather";
    if (cls("nh-dt-card")) return "Downtime";
    if (cls("nh-cal-rentcard")) return "Rent Day";
    if (cls("nh-role-card")) return "Role Perks";
    if (cls("nh-cred-card")) return "Street Cred";
    if (cls("nh-jr-card")) return "Neon Journal · Gig";
    if (cls("nh-scream-card")) return "Neon Journal · Screamsheet";
    if (cls("nh-fashion-card")) return "Fashion";
    if (root.querySelector(".nh-cal-card-date")) return "Calendar";
    return "Calendar";
}

async function buildCalCard(message, doc, parser) {
    const work = doc.cloneNode(true);
    const root = work.querySelector(".nh-cal-card");
    if (!root) return [];
    const feature = calFeature(root);
    if (gmOnly(message)) return withheld(feature);
    scrub(work);

    const kickerEl = root.querySelector(".nh-cal-card-kicker");
    const kicker = clean(kickerEl?.textContent).replace(/^\/\/\s*/, "");
    kickerEl?.remove();
    const nameEl = root.querySelector(".nh-cal-card-name");
    const title = clean(nameEl?.textContent) || kicker || feature;
    nameEl?.remove();

    const fields = [];
    const lines = [];
    let color = cssColor(root, "--cal") ?? COLOR.cyan;

    // Group date: big day, month and year, weekday and code, days to rent.
    const date = root.querySelector(".nh-cal-card-date");
    if (date) {
        const day = clean(date.querySelector(".nh-cal-card-day")?.textContent);
        const rest = date.querySelector(".nh-cal-card-rest");
        const small = clean(rest?.querySelector("small")?.textContent);
        rest?.querySelector("small")?.remove();
        lines.push(`**${esc(day)} ${esc(clean(rest?.textContent))}**`);
        if (small) lines.push(esc(small));
        date.remove();
    }
    const rent = root.querySelector(".nh-cal-card-rent");
    if (rent) {
        fields.push({ name: "Rent day", value: clean(rent.textContent), inline: true });
        rent.remove();
    }

    // Downtime: the time each has, who, and what each spent.
    const total = root.querySelector(".nh-dt-card-total");
    if (total) {
        fields.push({ name: "Time", value: `**${clean(total.textContent)}**`, inline: true });
        total.remove();
    }
    const names = root.querySelector(".nh-dt-card-names");
    if (names) {
        fields.push({ name: "Who", value: clean(names.textContent), inline: true });
        names.remove();
    }
    const dtRows = root.querySelector(".nh-dt-card-rows");
    if (dtRows) {
        for (const li of dtRows.querySelectorAll(":scope > li")) {
            const who = clean(li.querySelector("span")?.textContent);
            const spent = clean(li.querySelector("b")?.textContent);
            const left = clean(li.querySelector("small")?.textContent);
            if (who) fields.push({ name: who, value: `**${spent || "—"}**${left ? `\n${left}` : ""}`, inline: true });
        }
        dtRows.remove();
    }

    // Weather: one line a day, behind its emoji.
    const issued = root.querySelector(".nh-wx-card-issued");
    if (issued) {
        lines.push(`*${esc(clean(issued.textContent))}*`);
        issued.remove();
    }
    const today = root.querySelector(".nh-wx-card-today");
    if (today) {
        const sky = clean(today.querySelector("b")?.textContent);
        const temp = clean(today.querySelector("small")?.textContent);
        lines.push([iconEmoji(today.querySelector(":scope > i")), [sky && `**${esc(sky)}**`, esc(temp)].filter(Boolean).join(" · ")].filter(Boolean).join(" "));
        today.remove();
        for (const hazard of root.querySelectorAll(":scope > .nh-wx-card-hazard")) {
            lines.push(esc(withIcon(hazard)));
            hazard.remove();
        }
    }
    const days = root.querySelector(".nh-wx-card-days");
    if (days) {
        for (const li of days.querySelectorAll(":scope > li")) {
            const part = (sel) => clean(li.querySelector(sel)?.textContent);
            const risks = [...li.querySelectorAll(".nh-wx-card-risks > span")].map(withIcon).filter(Boolean);
            const hazards = [...li.querySelectorAll(":scope > .nh-wx-card-hazard")].map(withIcon).filter(Boolean);
            const bits = [part(".nh-wx-card-cond"), part(".nh-wx-card-temp"), part(".nh-wx-card-rain") ? `rain ${part(".nh-wx-card-rain")}` : "", risks.length ? `risk ${risks.join(", ")}` : "", ...hazards].filter(Boolean);
            const sky = iconEmoji(li.querySelector(":scope > i"));
            lines.push(`${sky ? `${sky} ` : ""}**${esc(part(".nh-wx-card-date"))}** · ${esc(bits.join(" · "))}`);
        }
        days.remove();
    }

    // Gigs, screamsheets: the list as bullets (objectives get their state).
    for (const ul of [...root.querySelectorAll("ul.nh-jr-card-list")]) {
        const items = await listLines(parser, ul, (li) => {
            if (li.classList.contains("is-done") || li.classList.contains("is-completed") || li.classList.contains("is-complete")) return `${":white_check_mark:"} `;
            if (li.classList.contains("is-failed")) return `${":x:"} `;
            return "- ";
        });
        const marker = document.createElement("p");
        marker.innerHTML = items.map(esc).join("<br>");
        ul.replaceWith(marker);
    }
    // Street Cred: why it happened, as the GM wrote it.
    const why = root.querySelector(".nh-cred-card-why");
    if (why) {
        fields.push({ name: "Reason", value: clean(why.textContent), inline: false });
        why.remove();
    }
    // The screamsheet's lead story stands out.
    const lead = root.querySelector(".nh-scream-card-lead");
    if (lead) lead.innerHTML = `<b>${lead.innerHTML}</b>`;
    // The street feed: the bad takes in italics.
    for (const bad of root.querySelectorAll("p.is-bad")) bad.innerHTML = `<em>${bad.innerHTML}</em>`;

    if (root.querySelector(".nh-cal-card-warn")) color = COLOR.due;

    const body = root.innerHTML.trim();
    const description = [lines.join("<br>"), body].filter(Boolean).join("<br>");
    const embed = {
        title,
        description,
        color,
        footer: footerOf(feature)
    };
    if (kicker && kicker.toLowerCase() !== title.toLowerCase()) embed.author = { name: kicker };
    if (fields.length) embed.fields = fields;
    return [embed];
}

/* ------------------------------------------ */
/*  .neon-hub-card / .fbc-chat (h3 cards)     */
/* ------------------------------------------ */

async function buildHeadedCard(message, doc, parser, selector, feature, brand = HUB) {
    const work = doc.cloneNode(true);
    const root = work.querySelector(selector);
    if (!root) return [];
    if (gmOnly(message)) return withheld(feature, brand);
    scrub(work);
    const h3 = root.querySelector("h3");
    const title = clean(h3?.textContent) || feature;
    h3?.remove();
    return [{
        title,
        description: root.innerHTML.trim(),
        color: COLOR.pink,
        footer: footerOf(feature, brand)
    }];
}

/* ------------------------------------------ */
/*  Exports                                   */
/* ------------------------------------------ */

const cal = (variant) => (message, doc) => has(doc, `.nh-cal-card${variant}`);

export const handlers = [
    { id: "cpr-neon-hub.forecast", test: cal(".nh-wx-card"), build: buildCalCard },
    { id: "cpr-neon-hub.downtime", test: cal(".nh-dt-card"), build: buildCalCard },
    { id: "cpr-neon-hub.rent-day", test: cal(".nh-cal-rentcard"), build: buildCalCard },
    { id: "cpr-neon-hub.street-cred", test: cal(".nh-cred-card"), build: buildCalCard },
    { id: "cpr-neon-hub.gig", test: cal(".nh-jr-card"), build: buildCalCard },
    { id: "cpr-neon-hub.screamsheet", test: cal(".nh-scream-card"), build: buildCalCard },
    { id: "cpr-neon-hub.fashion", test: cal(".nh-fashion-card"), build: buildCalCard },
    { id: "cpr-neon-hub.calendar", test: cal(""), build: buildCalCard },
    { id: "cpr-neon-hub.hq-month", test: (message, doc) => has(doc, ".neon-hub-chat.nh-month"), build: buildHubChat },
    { id: "cpr-neon-hub.art", test: (message, doc) => has(doc, ".neon-hub-chat.nh-ls-acard"), roll: true, build: buildHubChat },
    { id: "cpr-neon-hub.humanity", test: (message, doc) => has(doc, ".neon-hub-chat.nh-ls-hcard"), roll: true, build: buildHubChat },
    { id: "cpr-neon-hub.lifestyle", test: (message, doc) => has(doc, ".neon-hub-chat.nh-ls-chat"), build: buildHubChat },
    { id: "cpr-neon-hub.chat", test: (message, doc) => has(doc, ".neon-hub-chat"), build: buildHubChat },
    {
        id: "cpr-neon-hub.modular",
        test: (message, doc) => has(doc, ".neon-hub-card"),
        build: (message, doc, parser) => buildHeadedCard(message, doc, parser, ".neon-hub-card", "Modular weapons")
    },
    {
        id: "cpr-neon-full-borg.report",
        test: (message, doc) => has(doc, ".fbc-chat"),
        build: (message, doc, parser) => buildHeadedCard(message, doc, parser, ".fbc-chat", "Go Metal", "Neon Hub: Full Borg")
    }
];

/** Neon Hub markup reaching formatText unclaimed: drop the "open in the journal" links and buttons. */
export const htmlTransforms = [
    (root) => {
        if (!root?.querySelector?.(".nh-jr-card-open, .nh-cal-card, .neon-hub-chat, .neon-hub-card, .fbc-chat")) return;
        root.querySelectorAll(".nh-jr-card-open, .nh-cal-card button, .neon-hub-chat button, .neon-hub-card button, .fbc-chat button").forEach(el => el.remove());
    }
];
