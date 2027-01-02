/**
 * Card handlers for the chat cards produced by the Cyberpunk RED system itself (cyberpunk-red-core 0.93.x).
 *
 * RED 0.93 evaluates its rolls natively and attaches them to the message, so each value is read from the most
 * reliable place that has it:
 *  - `message.rolls[0]`: the kind of roll (its class name), the dice, and the flags RED's die modifiers leave on
 *    them (cpr-die-extended.js): `red` marks its extra die cprBonus + cprSuccess | cprFailure (with a negative
 *    `count` on a failure), `dmg` sets options.cprDamage / cprDamageIsCrit / cprDamageCrit, `abN` cprAblation and
 *    `cdN` cprCritBonus.
 *  - the card's HTML (templates/chat/*.hbs): title, final total, breakdown and damage data. RED drops all of that
 *    from the roll it saves (CPRRoll#toJSON), and `roll.total` is the dice alone, without STAT, Skill and mods.
 *
 * Cards from RED 0.92 still in the chat log have die images (icons/dice/...svg) and no rolls; they still parse.
 *
 * Handler contract: see ./registry.mjs.
 */
import { anonEnabled, getThisModuleSetting } from "../../helpers/modulesettings.mjs";
import { getDieEmoji, swapOrNot, dieIcon } from "../../helpers/emojis/global.mjs";
import { findToken, hiddenTarget } from "../../helpers/anonymity.mjs";
import { isGmOnly, SUPPRESS } from "./util.mjs";
import { arsenalRollNotes } from "./neon-combat-manager.mjs";

const ID = "cyberpunk-red-core";

export const COLORS = {
    default: 0xB90202,      // Cyberpunk RED red
    critSuccess: 0x00E0C6,  // neon cyan
    critFailure: 0x3B3B3B,  // dead grey
    damage: 0xB90202,
    critInjury: 0xFF6A00,   // orange
    success: 0x2ECC71,
    failure: 0x111111,
    net: 0x7A2CF0,          // netrunning purple
    humanity: 0xC2185B,
    info: 0x8C1C13
};

/* ------------------------------------------------------------------ */
/* Localisation                                                        */
/* ------------------------------------------------------------------ */

const FALLBACK = {
    result: "Result",
    roll: "Roll",
    total: "Total",
    damage: "Damage",
    dice: "Dice",
    breakdown: "Breakdown",
    modifiers: "Modifiers",
    critSuccess: "Critical Success!",
    critFailure: "Critical Failure!",
    critSuccessDetail: "(exploding {face}: +{value})",
    critFailureDetail: "(imploding 1: -{value})",
    critInjury: "Critical Injury!",
    critInjuryDetail: "Two or more 6s: +{bonus} bonus damage",
    critInjuryDetailCustom: "{count} or more dice showing {threshold}+: +{bonus} bonus damage",
    critInjuryBonus: "+{bonus} bonus damage",
    ablation: "Armor Ablation",
    nonLethal: "Non-lethal",
    nonLethalValue: "Cannot reduce a target below 1 HP",
    ignoreArmor: "Ignores Armor",
    ignoreArmorPercent: "{percent}% of SP",
    ignoreBelowSP: "below SP {sp}",
    targets: "Targets",
    location: "Location",
    netDamage: "NET damage (ignores armor, no critical injuries)",
    humanityLost: "Humanity Lost",
    criticalInjury: "Critical Injury",
    hpReduced: "HP Reduced",
    rezReduced: "REZ Reduced",
    armorChanges: "Armor",
    shieldDamage: "Shield Damage",
    itemCard: "Item",
    ridingTheEdge: "Riding the Edge",
    purchases: "Purchases"
};

function t(key, data = undefined) {
    const full = `foundrytodiscord.cpr.${key}`;
    let str;
    try {
        str = data ? game.i18n.format(full, data) : game.i18n.localize(full);
    }
    catch (e) {
        str = undefined;
    }
    if (!str || str === full) {
        str = FALLBACK[key] ?? key;
        if (data) {
            for (const [k, v] of Object.entries(data)) {
                str = str.replaceAll(`{${k}}`, String(v));
            }
        }
    }
    return str;
}

/** Localises a Cyberpunk RED system key, with an English fallback when the key is unknown. */
function sysT(key, fallback) {
    try {
        const str = game.i18n.localize(key);
        return str && str !== key ? str : fallback;
    }
    catch (e) {
        return fallback;
    }
}

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const textOf = (el) => (el ? clean(el.textContent) : "");
const has = (doc, selector) => {
    try {
        return !!doc?.querySelector?.(selector);
    }
    catch (e) {
        return false;
    }
};
function toNumber(value) {
    const match = /-?\d+(?:\.\d+)?/.exec(String(value ?? ""));
    return match ? Number(match[0]) : null;
}

const DIE_SRC = /icons\/dice\/(black|red)\/(d\d+)_(\d+)(?:_(preem|fail))?\.svg/i;

function readHeader(doc) {
    const block = doc.querySelector(".chat-rollTitle-stat");
    const titleEl = block?.querySelector(":scope > .text-semi") ?? block?.querySelector(".text-semi");
    const subtitleEl = block?.querySelector(".rollcard-subtitle-center") ?? block?.querySelector(":scope > .text-small");
    const subtitle2El = block?.querySelector(".rollcard-subtitle-2-center");
    return {
        title: textOf(titleEl),
        subtitle: textOf(subtitleEl),
        subtitle2: textOf(subtitle2El)
    };
}

/** The dice terms of a Foundry roll that were actually rolled. */
function diceTerms(roll) {
    const terms = roll?.dice ?? roll?.terms;
    return Array.isArray(terms) ? terms.filter(term => Number(term?.faces) > 0 && Array.isArray(term.results) && term.results.length > 0) : [];
}

/** The roll attached to the card (RED 0.93+ attaches exactly one), or null when it has no dice. */
function cardRoll(message) {
    const roll = Array.isArray(message?.rolls) ? message.rolls[0] : null;
    return diceTerms(roll).length > 0 ? roll : null;
}

/** The die term flagged as damage by RED's `dmg` modifier. */
const damageTerm = (roll) => diceTerms(roll).find(term => term.options?.cprDamage === true) ?? null;

/**
 * @typedef {object} CardDie
 * @property {string} die        "d10", "d6", ... or "generic"
 * @property {number} value      the face rolled
 * @property {number} count      what it adds to the total (negative for the extra die of a critical failure)
 * @property {boolean} dropped   discarded or rerolled
 * @property {"success"|"failure"|null} extra  the extra die of a critical success / failure
 * @property {string|null} mark  RED 0.92 only: the "preem" / "fail" die image
 */

/** @returns {CardDie[]} */
function diceOfRoll(roll) {
    return diceTerms(roll).flatMap(term => term.results.map(r => ({
        die: `d${term.faces}`,
        value: r.result,
        count: r.count ?? r.result,
        dropped: r.active === false,
        extra: r.cprFailure ? "failure" : r.cprSuccess ? "success" : null,
        mark: null
    })));
}

/** Dice from Foundry's own roll markup, for cards without an attached roll (critical injury tables). */
function diceOfMarkup(div) {
    const out = [];
    for (const li of div.querySelectorAll(".dice-rolls li.roll")) {
        const faces = /(?:^|\s)d(\d+)(?:\s|$)/.exec(li.className)?.[1];
        const count = toNumber(li.textContent);
        if (!faces || count === null) {
            continue;
        }
        out.push({
            die: `d${faces}`,
            value: Math.abs(count),
            count,
            dropped: li.classList.contains("discarded") || li.classList.contains("rerolled"),
            extra: has(li, ".cpr-crit-failure") ? "failure" : has(li, ".cpr-crit-success") ? "success" : null,
            mark: null
        });
    }
    return out;
}

/** Dice from the die images of RED 0.92 cards (and of the 0.93 Luck Roll card). */
function diceOfImages(div) {
    const out = [];
    for (const el of div.querySelectorAll("img, span.text-large")) {
        const m = el.tagName === "IMG" ? DIE_SRC.exec(el.getAttribute("src") ?? "") : null;
        const value = m ? Number(m[3]) : el.tagName === "IMG" ? null : toNumber(el.textContent);
        if (value !== null) {
            out.push({ die: m ? m[2].toLowerCase() : "generic", value, count: value, dropped: false, extra: null, mark: m?.[4]?.toLowerCase() ?? null });
        }
    }
    // A d10 card shows the critical on the first image and the extra die on the second.
    const failure = out[0]?.mark === "fail" || (out[0] && has(div, "i.fa-minus"));
    const success = out[0]?.die === "d10" && !failure && (out[0].mark === "preem" || has(div, "i.fa-plus"));
    if (out[1] && (success || failure)) {
        out[1].extra = failure ? "failure" : "success";
        out[1].count = failure ? -out[1].value : out[1].value;
    }
    return out;
}

/** @returns {CardDie[]} the card's dice: attached roll first, then Foundry's roll markup, then die images. */
function readDice(message, doc) {
    const roll = cardRoll(message);
    if (roll) {
        return diceOfRoll(roll);
    }
    const div = doc.querySelector('[class$="-dice-div"]');
    if (!div) {
        return [];
    }
    return has(div, ".dice-roll") ? diceOfMarkup(div) : diceOfImages(div);
}

function readTotal(doc) {
    return textOf(doc.querySelector('[class$="-number-div"] span'));
}

function parseTooltip(raw) {
    if (!raw) {
        return [];
    }
    const tmp = document.createElement("div");
    return String(raw)
        .split(/<br\s*\/?>/i)
        .map(part => {
            tmp.innerHTML = part;
            // "Wound State\n : -2" -> "Wound State: -2"; "+2\n ,\n -1" -> "+2, -1"
            return clean(tmp.textContent).replace(/\s+([:,])/g, "$1");
        })
        .filter(line => line !== "");
}

/** Reads the (click-to-expand) breakdown of a roll card. */
function readDetails(doc) {
    const details = doc.querySelector('[class*="-data-details"]');
    const result = { lines: [], modsTotal: "", modLines: [], firstClasses: null };
    if (!details) {
        return result;
    }
    for (const child of details.children) {
        if (child.hasAttribute("data-tooltip")) {
            result.modsTotal = textOf(child);
            result.modLines = parseTooltip(child.getAttribute("data-tooltip"));
            continue;
        }
        if (result.firstClasses === null) {
            result.firstClasses = child.classList;
        }
        const line = textOf(child);
        if (line) {
            result.lines.push(line);
        }
    }
    return result;
}

/** Lines that are always visible in the data area (outside the collapsible details). */
function readDataDivExtras(doc) {
    const dataDiv = doc.querySelector('[class$="-data-div"]');
    if (!dataDiv) {
        return [];
    }
    const lines = [];
    for (const child of dataDiv.children) {
        if ([...child.classList].some(c => c.endsWith("-data-details"))) {
            continue;
        }
        const line = textOf(child);
        if (line) {
            lines.push(line);
        }
    }
    return lines;
}

/** Critical success / failure of a check, and what the extra dice added or took away. */
function critInfo(dice) {
    const of = (kind) => dice.filter(d => d.extra === kind);
    const sum = (list) => (list.length > 0 ? Math.abs(list.reduce((t, d) => t + d.count, 0)) : null);
    const base = dice.filter(d => !d.extra);
    return {
        success: of("success").length > 0 || (base[0]?.die === "d10" && base[0].mark === "preem"),
        failure: of("failure").length > 0 || base[0]?.mark === "fail",
        successExtra: sum(of("success")),
        failureExtra: sum(of("failure")),
        // The face that exploded: the die itself for a normal check, the highest face for a pool.
        face: base.length === 1 ? base[0].value : Math.max(0, ...base.map(d => d.value))
    };
}

/* ------------------------------------------------------------------ */
/* Visibility helpers (mirror MessageParser._createRollEmbed)          */
/* ------------------------------------------------------------------ */

function speakerActorOf(message) {
    try {
        return message?.speaker?.actor ? game.actors?.get(message.speaker.actor) : undefined;
    }
    catch (e) {
        return undefined;
    }
}

/**
 * Same rule upstream uses for roll formulas/breakdowns: shown when "Show formula" is on and the roll
 * belongs to a player-owned actor (or a non-GM user without an actor), or when "Force show rolls" is on.
 */
export function canShowDetail(message) {
    const speakerActor = speakerActorOf(message);
    const user = message?.author;
    return !!(getThisModuleSetting('showFormula') && (getThisModuleSetting('forceShowRolls') || (speakerActor?.hasPlayerOwner || (!speakerActor && !user?.isGM))));
}

function findActor(actorId, tokenId) {
    try {
        if (tokenId && game.actors?.tokens?.[tokenId]) {
            return game.actors.tokens[tokenId];
        }
        return actorId ? game.actors?.get(actorId) : undefined;
    }
    catch (e) {
        return undefined;
    }
}

/** A name on the card, or what stands in for it when players can't see it. */
function visibleName(actor, name, tokenId, message) {
    try {
        const token = findToken(tokenId, message);
        return hiddenTarget(token, token?.actor ?? actor) ?? name;
    }
    catch (e) {
        return name;
    }
}


/* ------------------------------------------------------------------ */
/* Formatting helpers                                                  */
/* ------------------------------------------------------------------ */

function fmtDie(faces, value) {
    return swapOrNot(`\`${value}\``, getDieEmoji(faces, String(value)));
}

function joinTitle(...parts) {
    const seen = [];
    for (const part of parts) {
        const p = clean(part);
        if (p && !seen.includes(p)) {
            seen.push(p);
        }
    }
    return seen.join(" · ");
}

function modifiersField(details) {
    if (!details.modsTotal && details.modLines.length === 0) {
        return null;
    }
    const value = [details.modsTotal ? `**${details.modsTotal}**` : "", ...details.modLines].filter(Boolean).join("\n");
    return { name: t("modifiers"), value, inline: true };
}

/** "`10` + `6`", "`6` `6` `3`", with dropped dice marked and the formula's flat numbers last. */
function diceText(dice, roll = null) {
    const parts = dice.map(d => {
        const face = d.die === "generic" ? `\`${d.value}\`` : fmtDie(Number(d.die.slice(1)), d.value);
        const sign = d.extra === "failure" ? "− " : d.extra === "success" ? "+ " : "";
        return `${sign}${face}${d.dropped ? "ˣ" : ""}`;
    });
    const total = Number(roll?.total);
    if (roll && dice.length > 0 && Number.isFinite(total)) {
        const flat = total - dice.reduce((t, d) => t + (d.dropped ? 0 : d.count), 0);
        if (Number.isInteger(flat) && flat !== 0) {
            parts.push(`${flat < 0 ? "−" : "+"} ${Math.abs(flat)}`);
        }
    }
    return parts.join(" ");
}

/** "3d6", "2d6 + 1d10": the dice rolled, without the extra dice of a critical. */
function diceLabel(dice) {
    const counts = new Map();
    for (const d of dice) {
        if (!d.extra && d.die !== "generic") {
            counts.set(d.die, (counts.get(d.die) ?? 0) + 1);
        }
    }
    return [...counts].map(([die, n]) => `${n}${die}`).join(" + ");
}

function diceField(dice, roll = null) {
    const label = diceLabel(dice);
    return { name: label ? `${t("dice")} (${label})` : t("dice"), value: diceText(dice, roll), inline: true };
}

/** The "Critical Success!" / "Critical Failure!" lines of a check. */
function critLines(crit, showDetail) {
    const lines = [];
    if (crit.success) {
        lines.push(`💥 **${t("critSuccess")}**${showDetail && crit.successExtra !== null ? ` ${t("critSuccessDetail", { face: crit.face, value: crit.successExtra })}` : ""}`);
    }
    if (crit.failure) {
        lines.push(`💀 **${t("critFailure")}**${showDetail && crit.failureExtra !== null ? ` ${t("critFailureDetail", { value: crit.failureExtra })}` : ""}`);
    }
    return lines;
}

/** Why a damage roll is critical. Weapons can set their own rule and bonus since RED 0.93. */
function critInjuryText(bonus, term) {
    if (!bonus) {
        return "";
    }
    const rule = term?.options?.cprDamageCrit;
    if (!term) {
        return ` ${t("critInjuryDetail", { bonus })}`;
    }
    if (term.options.cprDamageIsCrit !== true || (rule?.op ?? ">=") !== ">=") {
        return ` ${t("critInjuryBonus", { bonus })}`; // ruled critical by something other than the dice
    }
    return rule && (rule.count !== 2 || rule.threshold !== 6 || term.faces !== 6)
        ? ` ${t("critInjuryDetailCustom", { count: rule.count, threshold: rule.threshold, bonus })}`
        : ` ${t("critInjuryDetail", { bonus })}`;
}

/* ------------------------------------------------------------------ */
/* Card builders                                                       */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Neon Combat Manager decorations of the system roll card             */
/* ------------------------------------------------------------------ */

const NCM_ID = "cpr-neon-combat-manager";

/** Neon Arsenal hit/miss lines (drawn by the module at render time only). Never throws. */
function safeArsenalNotes(message) {
    try {
        const notes = arsenalRollNotes(message);
        return Array.isArray(notes) ? notes.filter(n => typeof n === "string" && n.trim() !== "") : [];
    }
    catch (e) {
        return [];
    }
}

/**
 * Riding the Edge (flags.cpr-neon-combat-manager.edge, set on the roll card when its owner spends LUCK).
 * The module only marks it at render time; the new result is posted as its own card, so the original
 * card's total is stale — say so. (A crit "twist" also posts its own Plot Die card: nothing to add.)
 */
function edgeNote(message) {
    try {
        const edge = message?.flags?.[NCM_ID]?.edge;
        if (!edge || !message?.flags?.[NCM_ID]?.roll) {
            return "";
        }
        const key = `NEONCOMBAT.Roller.Used.${edge}`;
        let label = "";
        try {
            label = game.i18n.localize(key);
        }
        catch (e) {
            label = "";
        }
        if (!label || label === key) {
            label = { secondChance: "Second Chance used", closeCall: "Close Call used" }[edge] ?? String(edge);
        }
        return `🎲 **${t("ridingTheEdge")}:** ${label}`;
    }
    catch (e) {
        return "";
    }
}

/**
 * Generic builder for all d10 roll cards (stat, skill, role, attack variants, initiative, facedown, NET).
 */
function buildD10Card(message, doc, options = {}) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const total = readTotal(doc);
    const roll = cardRoll(message);
    const dice = readDice(message, doc);
    const crit = critInfo(dice);
    const details = readDetails(doc);
    const showDetail = canShowDetail(message);

    const title = options.title ?? joinTitle(header.title, options.subtitle ?? header.subtitle);
    const desc = [];
    if (header.subtitle2) {
        desc.push(`*${header.subtitle2}*`);
    }
    for (const line of options.extraLines ?? readDataDivExtras(doc)) {
        desc.push(`🎯 **${line}**`);
    }
    desc.push(`${dieIcon()} **${t("result")}: __${total}__**`);
    desc.push(...critLines(crit, showDetail));

    for (const line of options.arsenal ? safeArsenalNotes(message) : []) {
        desc.push(`🎯 ${line}`);
    }
    const edge = edgeNote(message);
    if (edge) {
        desc.push(edge);
    }

    const fields = [];
    if (showDetail) {
        if (dice.length > 0) {
            fields.push({ name: `${t("roll")} (${dice[0].die})`, value: diceText(dice, roll), inline: true });
        }
        if (details.lines.length > 0) {
            fields.push({ name: t("breakdown"), value: details.lines.join("\n"), inline: true });
        }
        const mods = modifiersField(details);
        if (mods) {
            fields.push(mods);
        }
    }

    let color = options.color ?? COLORS.default;
    if (crit.success) {
        color = COLORS.critSuccess;
    }
    else if (crit.failure) {
        color = COLORS.critFailure;
    }
    const embed = { title, description: desc.join("\n"), color };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

/** RED makes the total of a critical roll bold. */
const isTotalMarked = (doc) => !!doc.querySelector('[class$="-number-div"] span')?.classList.contains("text-semi");

function buildBaseRoll(message, doc) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const total = readTotal(doc);
    const roll = cardRoll(message);
    const dice = readDice(message, doc);
    const details = readDetails(doc);
    const showDetail = canShowDetail(message);
    const crit = critInfo(dice);
    if (!roll && !has(doc, ".dice-roll") && dice[0]?.die === "d10" && isTotalMarked(doc)) {
        // RED 0.92 showed no extra die on this card, only a bold total.
        crit.success = dice[0].value === 10;
        crit.failure = dice[0].value === 1;
    }

    const desc = [];
    if (header.subtitle) {
        desc.push(`*${header.subtitle}*`);
    }
    desc.push(`${dieIcon()} **${t("result")}: __${total}__**`);
    desc.push(...critLines(crit, showDetail));
    const fields = [];
    if (showDetail) {
        if (dice.length > 0) {
            fields.push(diceField(dice, roll));
        }
        const mods = modifiersField(details);
        if (mods) {
            fields.push(mods);
        }
    }
    const embed = {
        title: header.title,
        description: desc.join("\n"),
        color: crit.success ? COLORS.critSuccess : crit.failure ? COLORS.critFailure : COLORS.default
    };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

function readDamageTargets(doc, message) {
    const targets = [];
    doc.querySelectorAll('a[data-action="applyDamage"][data-scope="local"]').forEach(anchor => {
        const row = anchor.parentElement;
        if (!row) {
            return;
        }
        const copy = row.cloneNode(true);
        copy.querySelectorAll("a").forEach(a => a.remove());
        let name = textOf(copy).replace(/^\d+\.\s*/, "");
        const actor = findActor(anchor.getAttribute("data-actor-id"), anchor.getAttribute("data-token-id"));
        name = visibleName(actor, name, anchor.getAttribute("data-token-id"), message);
        if (name) {
            targets.push(name);
        }
    });
    return targets;
}

function buildDamageRoll(message, doc, options = {}) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const net = !!options.net;
    const header = readHeader(doc);
    const apply = doc.querySelector('a[data-action="applyDamage"][data-scope="global"]');
    const dataset = (name) => apply?.getAttribute(name) ?? "";
    const total = readTotal(doc) || dataset("data-total-damage");
    const roll = cardRoll(message);
    const term = damageTerm(roll);
    const dice = readDice(message, doc);
    // The card has the last word: its bonus is what "apply damage" uses, and a module may rule on a critical.
    // Counting sixes is only right for RED 0.92, where every weapon followed that rule.
    const legacy = !roll && !has(doc, ".dice-roll");
    const sixes = dice.filter(d => d.die === "d6" && d.value === 6).length;
    const cardBonus = Number(dataset("data-bonus-damage")) || 0;
    const critical = !net && (cardBonus > 0 || (legacy ? dice.some(d => d.mark === "preem") || sixes >= 2 : isTotalMarked(doc)));
    const bonus = cardBonus || (legacy ? 5 : 0);
    const details = readDetails(doc);
    const showDetail = canShowDetail(message);

    const critLabel = sysT("CPR.rolls.criticalDamage", "Critical Damage");
    const extras = readDataDivExtras(doc).filter(line => !line.startsWith(critLabel));

    const desc = [];
    if (header.subtitle2) {
        desc.push(`*${header.subtitle2}*`);
    }
    desc.push(`${dieIcon()} **${t("damage")}: __${total}__**`);
    if (critical) {
        desc.push(`💥 **${t("critInjury")}**${critInjuryText(bonus, term)}`);
    }
    for (const line of extras) {
        desc.push(`🎯 **${line}**`);
    }
    if (net) {
        desc.push(`*${t("netDamage")}*`);
    }

    const fields = [];
    if (showDetail) {
        if (dice.length > 0) {
            fields.push(diceField(dice, roll));
        }
        const mods = modifiersField(details);
        if (mods) {
            fields.push(mods);
        }
        if (!net) {
            const ablation = toNumber(dataset("data-ablation")) ?? term?.options?.cprAblation ?? null;
            if (ablation !== null) {
                fields.push({ name: t("ablation"), value: String(ablation), inline: true });
            }
            const ignorePercent = toNumber(dataset("data-ignore-armor-percent"));
            const ignoreBelow = toNumber(dataset("data-ignore-below-sp"));
            const ignore = [];
            if (ignorePercent) {
                ignore.push(t("ignoreArmorPercent", { percent: ignorePercent }));
            }
            if (ignoreBelow) {
                ignore.push(t("ignoreBelowSP", { sp: ignoreBelow }));
            }
            if (ignore.length > 0) {
                fields.push({ name: t("ignoreArmor"), value: ignore.join(", "), inline: true });
            }
            if (dataset("data-damage-lethal") === "false") {
                fields.push({ name: t("nonLethal"), value: t("nonLethalValue"), inline: true });
            }
        }
    }
    const targets = readDamageTargets(doc, message);
    if (targets.length > 0) {
        fields.push({ name: t("targets"), value: targets.map((name, i) => `${i + 1}. ${name}`).join("\n"), inline: false });
    }

    const embed = {
        title: joinTitle(header.title, header.subtitle),
        description: desc.join("\n"),
        color: critical ? COLORS.critInjury : (net ? COLORS.net : COLORS.damage)
    };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

function buildDamageApplication(message, doc) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const reverse = doc.querySelector('a[data-action="reverseDamage"]');
    const actor = findActor(reverse?.getAttribute("data-actor-id"), reverse?.getAttribute("data-token-id"));
    const name = visibleName(actor, header.subtitle, reverse?.getAttribute("data-token-id"), message);
    const hp = textOf(doc.querySelector(".d6-number-div span")) || reverse?.getAttribute("data-hp-reduction") || "0";
    const details = doc.querySelector('[class*="-data-details"]');

    const rezLabel = sysT("CPR.chat.damageApplication.rezReducedBy", "REZ reduced by:");
    const isRez = !!details && textOf(details).toLowerCase().includes(clean(rezLabel).toLowerCase());

    const desc = [`🩸 **${isRez ? t("rezReduced") : t("hpReduced")}: __${hp}__**`];
    // Location line (only rendered when location isn't "body").
    const block = doc.querySelector(".rollcard-bottom .cpr-block");
    if (block) {
        for (const child of block.children) {
            if (child.matches(".text-normal") && child.querySelector(".text-right")) {
                desc.push(`🎯 **${textOf(child)}**`);
            }
        }
    }
    const fields = [];
    if (details) {
        for (const child of details.children) {
            if (child.tagName === "HR") {
                continue;
            }
            if (child.classList.contains("text-center")) {
                desc.push(`*${textOf(child)}*`);
                continue;
            }
            const valueEl = child.querySelector(".text-semi");
            const value = textOf(valueEl);
            let label = textOf(child);
            if (value && label.endsWith(value)) {
                label = label.slice(0, label.length - value.length);
            }
            label = clean(label).replace(/:$/, "");
            if (label || value) {
                fields.push({ name: label || "​", value: value || "​", inline: true });
            }
        }
    }
    const embed = {
        title: joinTitle(header.title, name),
        description: desc.join("\n"),
        color: COLORS.damage
    };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

function buildCriticalInjury(message, doc) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const total = readTotal(doc);
    const dice = readDice(message, doc);
    const injury = textOf(doc.querySelector(".rollcard-critinjury-data a")) || header.title;
    const desc = [];
    if (header.subtitle) {
        desc.push(`*${header.subtitle}*`);
    }
    desc.push(`${dieIcon()} **${t("roll")}: __${total}__**`);
    const fields = [];
    if (canShowDetail(message) && dice.length > 0) {
        fields.push(diceField(dice, cardRoll(message)));
    }
    const embed = {
        title: `🩹 ${t("criticalInjury")}: ${injury}`,
        description: desc.join("\n"),
        color: COLORS.critInjury
    };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

function buildHumanityLoss(message, doc) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const total = readTotal(doc);
    const staticText = textOf(doc.querySelector(".humanity-static-div"));
    const dice = staticText ? [] : readDice(message, doc);
    const desc = [`🧠 **${t("humanityLost")}: __${total}__**`];
    if (staticText) {
        desc.push(`*${staticText}*`);
    }
    const fields = [];
    if (canShowDetail(message) && dice.length > 0) {
        fields.push(diceField(dice, cardRoll(message)));
    }
    const embed = { title: joinTitle(header.title, header.subtitle), description: desc.join("\n"), color: COLORS.humanity };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

/** Roll-under checks with a Success / Failure banner: Death Save and the homebrew Luck Roll. */
function buildSave(message, doc) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const resultEl = doc.querySelector(".roll-success, .roll-failure");
    const success = !!resultEl?.classList.contains("roll-success");
    const resultText = textOf(resultEl) || (success ? "Success" : "Failure");
    const total = readTotal(doc);
    const roll = cardRoll(message);
    const dice = readDice(message, doc);
    const details = readDetails(doc);
    const desc = [
        `${success ? "✅" : "☠️"} **__${resultText}__**`,
        `${dieIcon()} **${t("roll")}: __${total}__**`
    ];
    const fields = [];
    if (canShowDetail(message)) {
        if (dice.length > 0) {
            fields.push({ name: `${t("roll")} (${dice[0].die})`, value: diceText(dice, roll), inline: true });
        }
        if (details.lines.length > 0) {
            fields.push({ name: t("breakdown"), value: details.lines.join("\n"), inline: true });
        }
        const mods = modifiersField(details);
        if (mods) {
            fields.push(mods);
        }
    }
    const embed = { title: header.title, description: desc.join("\n"), color: success ? COLORS.success : COLORS.failure };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

async function buildItemCard(message, doc, parser) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const name = textOf(doc.querySelector(".item-card-name"));
    const type = textOf(doc.querySelector(".item-card-type"));
    let descVisible = getThisModuleSetting('showDescription') !== false;
    const speakerActor = speakerActorOf(message);
    if (speakerActor && anonEnabled() && !speakerActor.hasPlayerOwner) {
        descVisible = false;
    }
    let description = type ? `*${type}*` : "";
    const descEl = doc.querySelector(".item-card-description");
    if (descVisible && descEl) {
        description += `\n<hr>\n${descEl.innerHTML.trim()}`;
    }
    return [{ title: name || t("itemCard"), description: description || " ", color: COLORS.info }];
}

const purchaseLog = (message) => {
    const items = message?.flags?.[ID]?.purchaseLog?.items;
    return Array.isArray(items) && items.length > 0 ? items : null;
};

/** Purchases made in RED 0.93's own item browser. RED edits the same message for later purchases. */
function buildPurchaseLog(message) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const escape = (text) => clean(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    let total = 0;
    const lines = purchaseLog(message).map(item => {
        const quantity = Number(item?.quantity) || 1;
        const cost = (Number(item?.price) || 0) * quantity;
        total += cost;
        return `- ${escape(item?.name)}${quantity > 1 ? ` ×${quantity}` : ""}: ${cost}eb`;
    });
    // The total comes first, so that a long list can't push it out of the embed.
    return [{ title: `🛒 ${t("purchases")}`, description: `**${t("total")}: __${total}eb__**<br>${lines.join("<br>")}`, color: COLORS.info }];
}

/** Does a roll use one of RED's own die modifiers (`/r 1d10red+8`, `/r 3d6dmgab2`)? */
const isRedRoll = (roll) => diceTerms(roll).some(term => term.options?.cprDamage === true
    || term.results.some(r => r.cprBonus) || (Array.isArray(term.modifiers) && term.modifiers.some(m => /red/i.test(m))));

/**
 * Plain chat rolls with RED's modifiers. They have no card: RED adds the critical and the apply-damage bolt when
 * it draws the message (hooks/chat/add-damage-application.js), so its defaults are repeated here.
 */
function buildNativeRoll(message) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const showDetail = canShowDetail(message);
    const desc = [];
    const fields = [];
    let color = COLORS.default;
    for (const roll of message.rolls) {
        const dice = diceOfRoll(roll);
        const term = damageTerm(roll);
        desc.push(`${dieIcon()} **${t(term ? "damage" : "result")}: __${roll.total}__**`);
        if (term?.options.cprDamageIsCrit === true) {
            desc.push(`💥 **${t("critInjury")}**${critInjuryText(term.options.cprCritBonus ?? 5, term)}`);
            color = COLORS.critInjury;
        }
        const crit = critInfo(dice);
        desc.push(...critLines(crit, showDetail));
        if (crit.success || crit.failure) {
            color = crit.success ? COLORS.critSuccess : COLORS.critFailure;
        }
        if (showDetail && dice.length > 0) {
            fields.push({ name: `${t("roll")} (${roll.formula})`, value: diceText(dice, roll), inline: true });
            if (term) {
                fields.push({ name: t("ablation"), value: String(term.options.cprAblation ?? 1), inline: true });
            }
        }
    }
    const embed = { title: clean(message.flavor) || t(message.rolls.some(damageTerm) ? "damage" : "roll"), description: desc.join("\n"), color };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

/* ------------------------------------------------------------------ */
/* Card recognition                                                    */
/* ------------------------------------------------------------------ */

const isD10Card = (doc) => has(doc, ".d10-rollcard-data");
const isD6Card = (doc) => has(doc, ".d6-rollcard-data");
const hasRollDamage = (doc) => has(doc, 'a[data-action="rollDamage"]');
const hasSubtitle2 = (doc) => has(doc, ".chat-rollTitle-stat .rollcard-subtitle-2-center");
const hasSmallSubtitle = (doc) => has(doc, ".chat-rollTitle-stat > .text-small");
const hasSubtitleBar = (doc) => has(doc, ".chat-rollTitle-stat .rollcard-subtitle-center");
const hasNoSubtitle = (doc) => !hasSmallSubtitle(doc) && !hasSubtitleBar(doc);

function firstDetailIsPlain(doc) {
    // "Label: value" lines (role/cyberdeck/facedown cards) are text-nowrap without text-semi.
    const details = doc.querySelector('[class*="-data-details"]');
    if (!details) {
        return false;
    }
    const first = [...details.children].find(child => !child.hasAttribute("data-tooltip"));
    return !!first && first.classList.contains("text-nowrap") && !first.classList.contains("text-semi");
}

function isBaseRollCard(doc) {
    if (has(doc, '[class^="generic-"][class$="-rollcard-data"]')) {
        return true;
    }
    if (!has(doc, '[class$="-rollcard-data"]') || hasRollDamage(doc) || has(doc, 'a[data-action="applyDamage"]')) {
        return false;
    }
    const title = readHeader(doc).title;
    return /\(.*\d*d\d+.*\)$/i.test(title); // "Roll (1d10red+3)"
}

function subtitleMatches(doc, keys) {
    const subtitle = readHeader(doc).subtitle.toLowerCase();
    if (!subtitle) {
        return false;
    }
    return keys.some(([key, fallback]) => clean(sysT(key, fallback)).toLowerCase() === subtitle);
}

/**
 * RED's roll classes, by the card they draw. Where one class draws several cards (program damage, NET stat rolls)
 * the entry looks at the card; a class that isn't listed (CPRInterfaceRoll, or a future one) is recognised from
 * the card's markup alone.
 */
const CARD_OF_CLASS = {
    CPRRoll: () => "base-roll",
    CPRInitiative: () => "initiative",
    CPRStatRoll: (doc) => (hasSubtitle2(doc) ? "program-stat" : "stat-roll"),
    CPRProgramStatRoll: () => "program-stat",
    CPRSkillRoll: () => "skill-roll",
    CPRFacedownRoll: () => "facedown",
    CPRHumanityLossRoll: () => "humanity-loss",
    CPRAttackRoll: () => "attack",
    CPRAimedAttackRoll: () => "aimed-attack",
    CPRAutofireRoll: () => "autofire",
    CPRSuppressiveFireRoll: () => "suppressive-fire",
    CPRRoleRoll: () => "role-roll",
    CPRDeathSaveRoll: () => "death-save",
    CPRLuckRoll: () => "luck-roll",
    CPRDamageRoll: (doc) => (has(doc, 'a[data-action="applyDamage"][data-damage-location="brain"]') ? "program-damage" : "damage-roll")
};

function cardOfClass(message, doc) {
    const name = message?.rolls?.[0]?.constructor?.name;
    return Object.hasOwn(CARD_OF_CLASS, name ?? "") && has(doc, ".rollcard") ? CARD_OF_CLASS[name](doc) : null;
}

/** The attached roll's class decides which card this is; without one, the card's markup does. */
function byClassFirst(handler) {
    const card = handler.id.slice(ID.length + 1);
    return {
        ...handler,
        test: (message, doc) => {
            const known = cardOfClass(message, doc);
            return known ? known === card : handler.test(message, doc);
        }
    };
}

const rollCardHandlers = [
    {
        id: `${ID}.critical-injury`,
        roll: true,
        test: (message, doc) => has(doc, ".rollcard .rollcard-critinjury-data") || (isD6Card(doc) && has(doc, 'a[data-action="displayInjury"]')),
        build: async (message, doc) => buildCriticalInjury(message, doc)
    },
    {
        id: `${ID}.program-damage`,
        roll: true,
        test: (message, doc) => isD6Card(doc) && has(doc, 'a[data-action="applyDamage"][data-scope="global"][data-damage-location="brain"]'),
        build: async (message, doc) => buildDamageRoll(message, doc, { net: true })
    },
    {
        id: `${ID}.damage-roll`,
        roll: true,
        test: (message, doc) => isD6Card(doc) && has(doc, 'a[data-action="applyDamage"][data-scope="global"]'),
        build: async (message, doc) => buildDamageRoll(message, doc)
    },
    {
        id: `${ID}.humanity-loss`,
        roll: true,
        test: (message, doc) => isD6Card(doc) && !has(doc, 'a[data-action="applyDamage"]')
            && (has(doc, ".humanity-static-div") || has(doc, ".d6-number-div > span:not([data-action])")),
        build: async (message, doc) => buildHumanityLoss(message, doc)
    },
    {
        id: `${ID}.death-save`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && has(doc, ".rollcard .roll-success, .rollcard .roll-failure"),
        build: async (message, doc) => buildSave(message, doc)
    },
    {
        id: `${ID}.luck-roll`,
        roll: true,
        test: () => false, // same markup as a Death Save: only the roll's class tells them apart
        build: async (message, doc) => buildSave(message, doc)
    },
    {
        id: `${ID}.aimed-attack`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && has(doc, 'a[data-action="rollDamage"][data-attack-type="aimed"]:not([data-program-id])'),
        build: async (message, doc) => buildD10Card(message, doc, { arsenal: true })
    },
    {
        id: `${ID}.autofire`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && has(doc, 'a[data-action="rollDamage"][data-attack-type="autofire"]:not([data-program-id])'),
        build: async (message, doc) => buildD10Card(message, doc, { arsenal: true })
    },
    {
        id: `${ID}.suppressive-fire`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && has(doc, 'a[data-action="rollDamage"][data-attack-type="suppressive"]:not([data-program-id])'),
        build: async (message, doc) => buildD10Card(message, doc, { arsenal: true })
    },
    {
        id: `${ID}.attack`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && has(doc, 'a[data-action="rollDamage"]:not([data-program-id])'),
        build: async (message, doc) => buildD10Card(message, doc, { arsenal: true })
    },
    {
        id: `${ID}.base-roll`,
        roll: true,
        test: (message, doc) => isBaseRollCard(doc),
        build: async (message, doc) => buildBaseRoll(message, doc)
    },
    {
        id: `${ID}.program-attack`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && (
            has(doc, 'a[data-action="rollDamage"][data-program-id]:not([data-program-id="zap"])')
            || (hasSubtitle2(doc) && !hasRollDamage(doc) && subtitleMatches(doc, [["CPR.rolls.attack", "Attack"], ["CPR.global.generic.defense", "Defense"]]))
        ),
        build: async (message, doc) => buildD10Card(message, doc, { color: COLORS.net, arsenal: true })
    },
    {
        id: `${ID}.cyberdeck`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && (
            has(doc, 'a[data-action="rollDamage"][data-program-id="zap"]')
            || (hasSubtitleBar(doc) && !hasSubtitle2(doc) && !hasRollDamage(doc) && !hasSmallSubtitle(doc) && firstDetailIsPlain(doc))
        ),
        build: async (message, doc) => buildD10Card(message, doc, { color: COLORS.net })
    },
    {
        id: `${ID}.program-stat`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && hasSubtitle2(doc) && !hasRollDamage(doc),
        build: async (message, doc) => buildD10Card(message, doc, { color: COLORS.net })
    },
    {
        id: `${ID}.role-roll`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && hasSmallSubtitle(doc) && firstDetailIsPlain(doc),
        build: async (message, doc) => buildD10Card(message, doc)
    },
    {
        id: `${ID}.skill-roll`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && hasSmallSubtitle(doc),
        build: async (message, doc) => buildD10Card(message, doc)
    },
    {
        id: `${ID}.facedown`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && hasNoSubtitle(doc) && firstDetailIsPlain(doc),
        build: async (message, doc) => buildD10Card(message, doc)
    },
    {
        id: `${ID}.initiative`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && hasNoSubtitle(doc) && (
            readHeader(doc).title.toLowerCase() === clean(sysT("CPR.chat.initiative", "Initiative")).toLowerCase()
            || (has(doc, ".d10-dice-div") && !has(doc, ".d10-dice-div img, .d10-dice-div .dice-roll"))
        ),
        build: async (message, doc) => buildD10Card(message, doc)
    },
    {
        id: `${ID}.stat-roll`,
        roll: true,
        test: (message, doc) => isD10Card(doc) && hasNoSubtitle(doc),
        build: async (message, doc) => buildD10Card(message, doc)
    }
];

export const handlers = [
    {
        id: `${ID}.damage-application`,
        test: (message, doc) => has(doc, 'a[data-action="reverseDamage"]'),
        build: async (message, doc) => buildDamageApplication(message, doc)
    },
    {
        id: `${ID}.item-card`,
        test: (message, doc) => has(doc, ".item-card-grid-container .item-card-name"),
        build: async (message, doc, parser) => buildItemCard(message, doc, parser)
    },
    {
        id: `${ID}.purchase-log`,
        test: (message) => purchaseLog(message) !== null,
        build: async (message) => buildPurchaseLog(message)
    },
    ...rollCardHandlers.map(byClassFirst),
    {
        id: `${ID}.native-roll`,
        roll: true,
        // Only bare rolls: Foundry fills their content with the total. Anything with markup is somebody's card.
        test: (message, doc) => doc.children.length === 0 && Array.isArray(message?.rolls) && message.rolls.some(isRedRoll),
        build: async (message) => buildNativeRoll(message)
    }
];

export const htmlTransforms = [];
