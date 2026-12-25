/**
 * Card handlers for "Neon At Home" (module id `cpr-neon-at-home`).
 *
 * Neon At Home writes every chat card through a handful of builders, all rooted in
 * `<div class="neon-home-chat …">` (see the module's scripts/home/*.js):
 *   - HomeOps._card(icon, html)          → `.neon-home-chat` with `<header><i icon></i> Neon At Home</header><p>html</p>`
 *                                          (often preceded by Cyberpunk RED's own `.rollcard` HTML)
 *   - MaintOps._post / DowntimeOps._post → `.neon-home-chat.nah-maint-verdict.is-ok|is-fail` with the check's
 *                                          title in the header and `<p class="nah-maint-dv">14 vs DV13</p>`
 *   - DiveOps._check                     → `<span class="nah-check is-ok|is-fail">` inside a basic card
 *   - malfunction / salvage peril cards  → `.neon-home-chat.nah-malfunction` (flags.cpr-neon-at-home.malfunction)
 *   - SocialOps._card (Patchwork)        → `.neon-home-chat.nah-social-card` (flags.cpr-neon-at-home.socialPush)
 * Everything is in the stored content (the module's render hooks only bind buttons and hide the parts
 * of the Patchwork traction card that aren't for the viewer), so the handlers read `content` and strip
 * what the module hides at render time.
 */
import { dieIcon, swapOrNot, checkFails } from '../../helpers/emojis/global.mjs';
import { isGmOnly, whisperIds, SUPPRESS } from './util.mjs';

const MODULE_ID = "cpr-neon-at-home";
const BRAND = "Neon At Home";
const ROOT = ".neon-home-chat";

const COLOR = {
    info: 0x05d9e8,  // the module's cyan
    ok: 0x39ff88,    // its success green
    fail: 0xff2a6d,  // its pink, used for failures
    warn: 0xffb000,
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

function flagsOf(message) {
    const flags = message?.flags?.[MODULE_ID];
    return flags && typeof flags === "object" ? flags : null;
}

/** Blind, or whispered to GMs only (see util.mjs): such cards are not posted at all. */
const gmOnly = isGmOnly;

function okMark() {
    return swapOrNot(":white_check_mark:", checkFails["check"]);
}

function failMark() {
    return swapOrNot(":x:", checkFails["xmark"]);
}

/** Font Awesome icon of the card's header (fa-screwdriver-wrench, …). */
function iconOf(root) {
    const i = root?.querySelector?.(":scope > header i") ?? root?.querySelector?.("header i");
    const skip = new Set(["fa-solid", "fa-regular", "fa-light", "fa-brands", "fas", "far", "fa-fw"]);
    return [...(i?.classList ?? [])].find(c => c.startsWith("fa-") && !skip.has(c)) ?? "";
}

/** Which part of Neon At Home a card comes from, by its header icon. Approximate where icons are shared. */
const ICON_FEATURE = {
    // Maintenance (Breaking Your Stuff)
    "fa-screwdriver-wrench": "Maintenance", "fa-magnifying-glass": "Maintenance", "fa-toolbox": "Maintenance",
    "fa-bolt-lightning": "Maintenance", "fa-calendar-check": "Maintenance", "fa-calendar-xmark": "Maintenance",
    "fa-ban": "Maintenance", "fa-triangle-exclamation": "Maintenance", "fa-hand": "Maintenance",
    // Loadout & cyberware
    "fa-weight-hanging": "Loadout", "fa-bolt": "Cyberware",
    // Downtime
    "fa-mug-hot": "Downtime", "fa-sack-dollar": "Downtime", "fa-bed": "Downtime", "fa-shield-virus": "Downtime",
    "fa-newspaper": "Downtime", "fa-store": "Downtime", "fa-dumbbell": "Downtime", "fa-truck-medical": "Downtime",
    "fa-graduation-cap": "Downtime", "fa-building-columns": "Downtime", "fa-syringe": "Downtime",
    "fa-kit-medical": "Downtime", "fa-industry": "Downtime", "fa-lightbulb": "Downtime", "fa-shop": "Downtime",
    "fa-scroll": "Downtime", "fa-gears": "Downtime", "fa-palette": "Downtime", "fa-user-pen": "Downtime",
    "fa-sd-card": "Downtime", "fa-dumpster": "Salvage", "fa-dumpster-fire": "Salvage", "fa-people-group": "Salvage",
    // Cyberdeck
    "fa-microchip": "Cyberdeck", "fa-wand-magic-sparkles": "Cyberdeck",
    // Biomonitor
    "fa-couch": "Biomonitor", "fa-star": "Biomonitor", "fa-shield-heart": "Biomonitor", "fa-brain": "Biomonitor",
    "fa-memory": "Relic 2.0",
    // Perk Tree & Spend IP
    "fa-diagram-project": "Perk Tree", "fa-coins": "Perk Tree",
    "fa-angles-up": "Spend IP", "fa-rotate-left": "Spend IP", "fa-award": "Spend IP", "fa-arrow-trend-down": "Spend IP",
    "fa-user-plus": "Spend IP",
    // Deep Dive (NET architectures, Bulletin Boards)
    "fa-network-wired": "Deep Dive", "fa-plug": "Deep Dive", "fa-map-location-dot": "Deep Dive", "fa-skull": "Deep Dive",
    "fa-skull-crossbones": "Deep Dive", "fa-burst": "Deep Dive", "fa-layer-group": "Deep Dive", "fa-dungeon": "Deep Dive",
    "fa-crosshairs": "Deep Dive", "fa-water": "Deep Dive", "fa-temperature-high": "Deep Dive", "fa-gamepad": "Deep Dive",
    "fa-download": "Deep Dive", "fa-ghost": "Deep Dive", "fa-stopwatch": "Deep Dive", "fa-plug-circle-xmark": "Deep Dive",
    "fa-box-open": "Deep Dive", "fa-hand-holding": "Deep Dive", "fa-heart-crack": "Deep Dive", "fa-user-secret": "Deep Dive",
    "fa-hourglass-end": "Deep Dive", "fa-hourglass-half": "Deep Dive",
    // Trace & Heat
    "fa-fire": "Trace & Heat",
    // Patchwork
    "fa-user-group": "Patchwork", "fa-tower-broadcast": "Patchwork"
};

function featureOf(message, root, fallback = "") {
    if (root?.classList?.contains("nah-social-card")) return "Patchwork";
    if (root?.classList?.contains("nah-malfunction")) {
        const icon = iconOf(root);
        return icon === "fa-triangle-exclamation" ? "Breaking Your Stuff" : (ICON_FEATURE[icon] ?? "Breaking Your Stuff");
    }
    // A card posted under the feature's name (Maintenance, Trace & Heat) rather than a character.
    const speaker = message?.speaker ?? {};
    const named = !speaker.actor && !speaker.token ? featureAlias(clean(speaker.alias)) : "";
    return named || ICON_FEATURE[iconOf(root)] || fallback;
}

/** The speaker aliases Neon At Home posts under (English, plus the active language when the module is loaded). */
function featureAlias(alias) {
    if (!alias) return "";
    const names = new Set(["Maintenance", "Trace & Heat"]);
    for (const key of ["NEONHOME.Maint.Title", "NEONHOME.Heat.Title"]) {
        try {
            const value = globalThis.game?.i18n?.localize?.(key);
            if (value && value !== key) names.add(value);
        }
        catch (e) {
            // no i18n: English only
        }
    }
    return names.has(alias) ? alias : "";
}

const footerOf = (feature, extra = "") => ({ text: [`${BRAND}${feature ? ` · ${feature}` : ""}`, extra].filter(Boolean).join(" · ") });

/** GM-only cards and the runner's secrets are suppressed: even a stub would tell players something happened. */
function withheld(feature) {
    return SUPPRESS;
}

/** Hide a passkey (the module keeps it off public cards): any bold right after "passkey" / "Passkey:". */
function redactPasskeys(root) {
    for (const b of root.querySelectorAll("b, strong")) {
        const prev = b.previousSibling;
        if (prev && prev.nodeType === 3 && /passkey:?\s*$/i.test(prev.textContent)) {
            b.textContent = "[redacted]";
        }
    }
}

/** What the module hides from players or never shows outside Foundry: buttons, GM/owner-only parts, hidden bits. */
function scrub(root) {
    root.querySelectorAll([
        "button", ".nah-card-actions", ".nah-malf-actions",
        "[data-nah-social-gm]", "[data-nah-social-you]", "[hidden]",
        "[style*='display:none']", "[style*='display: none']"
    ].join(", ")).forEach(el => el.remove());
    redactPasskeys(root);
}

/** Cyberpunk RED's own roll cards (templates/chat/cpr-*-rollcard.hbs) embedded before the module's card. */
function readRollcards(root) {
    return [...root.querySelectorAll(".rollcard")].map(rc => {
        const block = rc.querySelector(".chat-rollTitle-stat");
        const divs = block ? [...block.children].filter(el => el.tagName === "DIV") : [];
        const title = clean(divs[0]?.textContent);
        const sub = clean(rc.querySelector(".rollcard-subtitle-center")?.textContent)
            || clean(divs.find((d, i) => i > 0 && d.classList.contains("text-small"))?.textContent);
        const total = clean(rc.querySelector("[class*='-number-div'] span")?.textContent);
        const srcs = [...rc.querySelectorAll("[class*='-dice-div'] img")].map(img => img.getAttribute("src") ?? "");
        // RED 0.93 draws Foundry's dice with the extra die marked; 0.92 used die images.
        const crit = rc.querySelector(".cpr-crit-success") || srcs.some(s => /_preem\.svg/.test(s)) ? "success"
            : rc.querySelector(".cpr-crit-failure") || srcs.some(s => /_fail\.svg/.test(s)) ? "fail" : null;
        const details = [...rc.querySelectorAll("[class*='-data-details'] > div")].map(d => clean(d.textContent)).filter(Boolean);
        return { title, sub, total, crit, details };
    }).filter(r => r.title || r.total);
}

function rollcardFields(rolls) {
    return rolls.map(r => {
        let value = `${dieIcon(10)} **${r.total || "?"}**`;
        if (r.crit === "success") value += " · Critical success";
        if (r.crit === "fail") value += " · Critical failure";
        if (r.details.length) value += `\n*${r.details.join(" · ")}*`;
        const name = r.sub && r.sub !== r.title ? `${r.title} (${r.sub})` : (r.title || "Roll");
        return { name, value, inline: true };
    });
}

/** Remove (and return) Cyberpunk RED roll cards from the working copy. */
function takeRollcards(work) {
    const rolls = readRollcards(work);
    work.querySelectorAll(".rollcard").forEach(el => el.remove());
    return rolls;
}

/** "14 vs DV13" → { total: "14", dv: "13" }. */
function parseVsDv(text) {
    const m = /(-?\d+)\s*\S*\s*DV\s*(\d+)/i.exec(String(text ?? ""));
    return m ? { total: m[1], dv: m[2] } : null;
}

/** The HTML of what is left in the card once header (and anything already used) is gone. */
function bodyHtml(root) {
    root.querySelector(":scope > header")?.remove();
    return root.innerHTML.trim();
}

/** Loose `.nah-check` notes outside the card (Hydra, Ronin, plain damage): italic lines above the verdict. */
function takeNotes(work, root) {
    const notes = [];
    for (const el of [...work.querySelectorAll(".nah-check")]) {
        if (root.contains(el)) continue;
        const html = el.innerHTML.trim();
        if (html) notes.push(`<em>${html}</em>`);
        el.remove();
    }
    return notes;
}

async function md(parser, html) {
    return (await parser.formatText(String(html ?? ""))).trim();
}

function prepare(doc) {
    const work = doc.cloneNode(true);
    const root = work.querySelector(ROOT);
    return { work, root };
}

/* ------------------------------------------ */
/*  Builders                                  */
/* ------------------------------------------ */

/** A skill check against a DV with Neon At Home's verdict: maintenance, repairs, downtime checks, salvage, projects. */
async function buildVerdict(message, doc, parser) {
    const { work, root } = prepare(doc);
    if (!root) return [];
    const feature = featureOf(message, root, "Downtime");
    if (gmOnly(message)) return withheld(feature);
    const rolls = takeRollcards(work);
    scrub(work);
    const ok = root.classList.contains("is-ok");
    const title = clean(root.querySelector(":scope > header")?.textContent) || feature;
    const dvEl = root.querySelector(".nah-maint-dv");
    const vs = parseVsDv(dvEl?.textContent);
    dvEl?.remove();
    const notes = takeNotes(work, root);
    const verdict = bodyHtml(root);

    const fields = rollcardFields(rolls);
    if (!rolls.length && vs) fields.push({ name: "Roll", value: `${dieIcon(10)} **${vs.total}**`, inline: true });
    if (vs) fields.push({ name: "DV", value: `**${vs.dv}**`, inline: true });
    const crit = rolls.find(r => r.crit)?.crit;
    let result = ok ? `${okMark()} **Success**` : `${failMark()} **Failure**`;
    if (crit === "fail" && !ok) result = `${failMark()} **Critical failure**`;
    if (crit === "success" && ok) result = `${okMark()} **Critical success**`;
    fields.push({ name: "Result", value: result, inline: true });

    return [{
        title,
        description: [...notes, verdict].filter(Boolean).join("<br>"),
        color: ok ? COLOR.ok : COLOR.fail,
        fields,
        footer: footerOf(feature)
    }];
}

/** A NET check said in the card itself (Deep Dive, Bulletin Boards): the roll, what it had to beat, how it went. */
async function buildNetCheck(message, doc, parser) {
    const { work, root } = prepare(doc);
    if (!root) return [];
    // A check said in the card is always a NET roll (a Bulletin Board fight shares EMP's bolt icon).
    let feature = featureOf(message, root, "Deep Dive");
    if (feature === "Cyberware") feature = "Deep Dive";
    if (gmOnly(message)) return withheld(feature);
    const rolls = takeRollcards(work);
    scrub(work);
    const check = root.querySelector(".nah-check");
    const okState = check?.classList.contains("is-ok") ? true : check?.classList.contains("is-fail") ? false : null;
    check?.querySelector(".nah-check-verdict")?.remove();
    const what = clean(check?.textContent).split(":")[0];
    const checkMd = check ? await md(parser, check.innerHTML) : "";
    check?.remove();
    const notes = takeNotes(work, root);
    const verdict = bodyHtml(root);

    const fields = rollcardFields(rolls);
    if (checkMd) fields.push({ name: "Check", value: checkMd, inline: false });
    if (okState !== null) fields.push({ name: "Result", value: okState ? `${okMark()} **Success**` : `${failMark()} **Failure**`, inline: true });

    return [{
        title: what && what.length < 80 ? `${feature}: ${what}` : feature,
        description: [...notes, verdict].filter(Boolean).join("<br>"),
        color: okState === null ? COLOR.info : okState ? COLOR.ok : COLOR.fail,
        fields,
        footer: footerOf(feature)
    }];
}

/** Malfunctions (Breaking Your Stuff), Perils of Salvaging and Who Turns Up: a d6 on a table. */
async function buildMalfunction(message, doc, parser) {
    const { work, root } = prepare(doc);
    if (!root) return [];
    const feature = featureOf(message, root, "Breaking Your Stuff");
    if (gmOnly(message)) return withheld(feature);
    takeRollcards(work);
    scrub(work);
    const title = clean(root.querySelector(":scope > header")?.textContent) || feature;
    const fields = [];
    const table = root.querySelector(".nah-malf-table");
    if (table) {
        fields.push({ name: "Table · roll", value: `${dieIcon(6)} ${clean(table.textContent)}`, inline: false });
        table.remove();
    }
    const dur = root.querySelector(".nah-malf-dur");
    let source = "";
    if (dur) {
        const src = dur.querySelector(".nah-malf-src");
        source = clean(src?.textContent);
        src?.remove();
        const left = clean(dur.textContent).replace(/^[·\s]+|[·\s]+$/g, "");
        if (left) fields.push({ name: "Duration", value: left, inline: true });
        dur.remove();
    }
    const flag = flagsOf(message)?.malfunction;
    let description = bodyHtml(root);
    if (flag?.done) description += "<p><em>The GM has dealt with it.</em></p>";
    const saved = !!root.querySelector(".is-ok");
    return [{
        title,
        description,
        color: saved ? COLOR.ok : COLOR.warn,
        fields,
        footer: footerOf(feature, source)
    }];
}

/** Patchwork (the city's social feed): traction, friends, feeds, breaking news. */
async function buildSocial(message, doc, parser) {
    const { work, root } = prepare(doc);
    if (!root) return [];
    const feature = "Patchwork";
    if (gmOnly(message)) return withheld(feature);
    takeRollcards(work);
    scrub(work);
    const title = clean(root.querySelector(":scope > header")?.textContent) || feature;
    const fields = [];
    // A feed found with a Library Search: "14 vs DV13" leads the card.
    const first = root.querySelector(":scope > p");
    const vs = /^\s*-?\d+\s*\S*\s*DV\s*\d+/i.test(first?.textContent ?? "") ? parseVsDv(first.textContent) : null;
    let color = COLOR.info;
    if (vs) {
        fields.push({ name: "Roll", value: `${dieIcon(10)} **${vs.total}**`, inline: true }, { name: "DV", value: `**${vs.dv}**`, inline: true });
        const ok = Number(vs.total) >= Number(vs.dv);
        fields.push({ name: "Result", value: ok ? `${okMark()} **Found**` : `${failMark()} **Not found**`, inline: true });
        color = ok ? COLOR.ok : COLOR.fail;
        // drop the leading "14 vs DVx" text and the <br> after it
        const node = first.firstChild;
        if (node && node.nodeType === 3) {
            node.textContent = node.textContent.replace(/^\s*-?\d+\s*\S*\s*DV\s*\d+\s*/i, "");
            if (!node.textContent.trim()) node.remove();
        }
        if (first.firstChild?.nodeName === "BR") first.firstChild.remove();
    }
    const push = flagsOf(message)?.socialPush;
    if (push) {
        if (["trending", "viral", "breaks"].includes(push.tier)) color = COLOR.ok;
        else if (!push.tier) color = COLOR.fail;
    }
    if (root.querySelector(".nah-social-breaking")) color = COLOR.warn;
    return [{
        title,
        description: bodyHtml(root),
        color,
        fields,
        footer: footerOf(feature)
    }];
}

/** Every other card: HomeOps._card (and the downtime call, Relic, inspiration, IP, perks…). */
async function buildBasic(message, doc, parser) {
    const { work, root } = prepare(doc);
    if (!root) return [];
    const feature = featureOf(message, root, "");
    if (gmOnly(message)) return withheld(feature);
    // Bulletin Board secrets (an address, a passkey, a file, a rumor) are the runner's alone.
    if (iconOf(root) === "fa-user-secret" && whisperIds(message).length) return withheld(feature);
    const rolls = takeRollcards(work);
    scrub(work);
    const notes = takeNotes(work, root);
    const header = clean(root.querySelector(":scope > header")?.textContent);
    // HomeOps._card's header is just the module's name: the feature makes a better title.
    const title = root.classList.length === 1 ? (feature || header || BRAND) : (header || feature || BRAND);
    const description = [...notes, bodyHtml(root)].filter(Boolean).join("<br>");
    const embed = {
        title,
        description,
        color: COLOR.info,
        footer: footerOf(feature)
    };
    const fields = rollcardFields(rolls);
    if (fields.length) embed.fields = fields;
    return [embed];
}

/* ------------------------------------------ */
/*  Exports                                   */
/* ------------------------------------------ */

const isOurs = (doc) => has(doc, ROOT);

export const handlers = [
    {
        id: "cpr-neon-at-home.malfunction",
        roll: true,
        test(message, doc) {
            return !!flagsOf(message)?.malfunction || has(doc, `${ROOT}.nah-malfunction`);
        },
        build: buildMalfunction
    },
    {
        id: "cpr-neon-at-home.social",
        roll: (message, doc) => has(doc, ".rollcard"),
        test(message, doc) {
            return has(doc, `${ROOT}.nah-social-card`) || (!!flagsOf(message)?.socialPush && isOurs(doc));
        },
        build: buildSocial
    },
    {
        id: "cpr-neon-at-home.check",
        roll: true,
        test(message, doc) {
            return has(doc, `${ROOT}.nah-maint-verdict`);
        },
        build: buildVerdict
    },
    {
        id: "cpr-neon-at-home.net-check",
        roll: true,
        test(message, doc) {
            return has(doc, `${ROOT} .nah-check`);
        },
        build: buildNetCheck
    },
    {
        id: "cpr-neon-at-home.card",
        roll: (message, doc) => has(doc, ".rollcard"),
        test(message, doc) {
            return isOurs(doc);
        },
        build: buildBasic
    }
];

/**
 * For Neon At Home markup that reaches formatText unclaimed (quoted in another card, or as plain text):
 * drop its buttons and the parts it hides at render time, and keep passkeys off Discord.
 */
export const htmlTransforms = [
    (root) => {
        if (!root?.querySelector?.(`${ROOT}, [data-nah-social-gm], [data-nah-social-you], .nah-card-actions, .nah-malf-actions`)) return;
        root.querySelectorAll(".nah-card-actions, .nah-malf-actions, [data-nah-social-gm], [data-nah-social-you], [data-nah-home], [data-nah-relic], [data-nah-board], [data-nah-malf], [data-nah-social]")
            .forEach(el => el.remove());
        root.querySelectorAll(ROOT).forEach(card => redactPasskeys(card));
    }
];
