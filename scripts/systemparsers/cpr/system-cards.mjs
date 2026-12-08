/**
 * Card handlers for the chat cards produced by the Cyberpunk RED system itself (cyberpunk-red-core 0.92.x).
 *
 * Cyberpunk RED renders every roll into the message HTML (templates/chat/*.hbs) and never attaches Roll
 * objects or flags to its ChatMessages, so all data is read back from the rendered DOM:
 *  - dice faces from the die images (icons/dice/<black|red>/d10_<n>[_preem|_fail].svg, d6_<n>[_preem].svg),
 *  - totals from .d10-number-div / .d6-number-div,
 *  - breakdowns from .d10-data-details / .d6-data-details (the modifier list lives in a data-tooltip),
 *  - damage data from the data-* attributes of the applyDamage / reverseDamage glyphs.
 *
 * Handler contract: see ./registry.mjs.
 */
import { anonEnabled, getThisModuleSetting } from "../../helpers/modulesettings.mjs";
import { getDieEmoji, swapOrNot, dieIcon } from "../../helpers/emojis/global.mjs";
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
    critSuccessDetail: "(exploding 10: +{value})",
    critFailureDetail: "(imploding 1: -{value})",
    critInjury: "Critical Injury!",
    critInjuryDetail: "Two or more 6s: +{bonus} bonus damage",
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
    ridingTheEdge: "Riding the Edge"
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

/** @returns {{die: string, value: number, color: string|null, mark: string|null}[]} */
function readDice(doc) {
    const out = [];
    const div = doc.querySelector('[class$="-dice-div"]');
    if (!div) {
        return out;
    }
    for (const el of div.querySelectorAll("img, span.text-large")) {
        if (el.tagName === "IMG") {
            const m = DIE_SRC.exec(el.getAttribute("src") ?? "");
            if (m) {
                out.push({ die: m[2].toLowerCase(), value: Number(m[3]), color: m[1].toLowerCase(), mark: m[4]?.toLowerCase() ?? null });
            }
        }
        else {
            const n = toNumber(el.textContent);
            if (n !== null) {
                out.push({ die: "generic", value: n, color: null, mark: null });
            }
        }
    }
    return out;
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

function critInfo(doc, dice) {
    const first = dice[0];
    const diceDiv = doc.querySelector('[class$="-dice-div"]');
    const success = first?.mark === "preem" || (!first && has(diceDiv, "i.fa-plus"));
    const failure = first?.mark === "fail" || (!first && has(diceDiv, "i.fa-minus"));
    const extra = (success || failure) && dice[1] ? dice[1].value : null;
    return { success, failure, extra };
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

/** Replaces an actor's name with its Anonymous replacement when players can't see it. */
function visibleName(actor, name) {
    try {
        if (actor && anonEnabled()) {
            const anon = game.modules.get("anonymous")?.api;
            if (anon && !anon.playersSeeName(actor)) {
                return anon.getName(actor);
            }
        }
    }
    catch (e) {
        // fall through
    }
    return name;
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

function d10RollText(dice, crit) {
    const faces = dice.filter(d => d.die === "d10");
    if (faces.length === 0) {
        return "";
    }
    if (crit.success && crit.extra !== null) {
        return `${fmtDie(10, faces[0].value)} + ${fmtDie(10, crit.extra)}`;
    }
    if (crit.failure && crit.extra !== null) {
        return `${fmtDie(10, faces[0].value)} − ${fmtDie(10, crit.extra)}`;
    }
    return fmtDie(10, faces[0].value);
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
    const dice = readDice(doc);
    const crit = critInfo(doc, dice);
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
    if (crit.success) {
        desc.push(`💥 **${t("critSuccess")}**${showDetail && crit.extra !== null ? ` ${t("critSuccessDetail", { value: crit.extra })}` : ""}`);
    }
    else if (crit.failure) {
        desc.push(`💀 **${t("critFailure")}**${showDetail && crit.extra !== null ? ` ${t("critFailureDetail", { value: crit.extra })}` : ""}`);
    }

    for (const line of options.arsenal ? safeArsenalNotes(message) : []) {
        desc.push(`🎯 ${line}`);
    }
    const edge = edgeNote(message);
    if (edge) {
        desc.push(edge);
    }

    const fields = [];
    if (showDetail) {
        const rollText = d10RollText(dice, crit);
        if (rollText) {
            fields.push({ name: `${t("roll")} (d10)`, value: rollText, inline: true });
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

function buildBaseRoll(message, doc) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const total = readTotal(doc);
    const dice = readDice(doc);
    const details = readDetails(doc);
    const showDetail = canShowDetail(message);
    const totalSpan = doc.querySelector('[class$="-number-div"] span');
    const critical = !!totalSpan?.classList.contains("text-semi");
    const d10 = dice.length > 0 && dice[0].die === "d10";
    const critSuccess = critical && d10 && dice[0].value === 10;
    const critFailure = critical && d10 && dice[0].value === 1;

    const desc = [];
    if (header.subtitle) {
        desc.push(`*${header.subtitle}*`);
    }
    desc.push(`${dieIcon()} **${t("result")}: __${total}__**`);
    if (critSuccess) {
        desc.push(`💥 **${t("critSuccess")}**`);
    }
    else if (critFailure) {
        desc.push(`💀 **${t("critFailure")}**`);
    }
    const fields = [];
    if (showDetail) {
        if (dice.length > 0) {
            const faces = dice.map(d => (d.die === "generic" ? `\`${d.value}\`` : fmtDie(Number(d.die.slice(1)), d.value))).join(" ");
            fields.push({ name: t("dice"), value: faces, inline: true });
        }
        const mods = modifiersField(details);
        if (mods) {
            fields.push(mods);
        }
    }
    const embed = {
        title: header.title,
        description: desc.join("\n"),
        color: critSuccess ? COLORS.critSuccess : critFailure ? COLORS.critFailure : COLORS.default
    };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

function readDamageTargets(doc) {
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
        name = visibleName(actor, name);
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
    const dice = readDice(doc).filter(d => d.die === "d6");
    const bonus = Number(dataset("data-bonus-damage")) || 0;
    const sixes = dice.filter(d => d.value === 6).length;
    const critical = !net && (bonus > 0 || dice.some(d => d.mark === "preem") || sixes >= 2);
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
        desc.push(`💥 **${t("critInjury")}** ${t("critInjuryDetail", { bonus: bonus || 5 })}`);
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
            fields.push({ name: `${t("dice")} (${dice.length}d6)`, value: dice.map(d => fmtDie(6, d.value)).join(" "), inline: true });
        }
        const mods = modifiersField(details);
        if (mods) {
            fields.push(mods);
        }
        if (!net) {
            const ablation = toNumber(dataset("data-ablation"));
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
    const targets = readDamageTargets(doc);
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
    const name = visibleName(actor, header.subtitle);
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
    const dice = readDice(doc).filter(d => d.die === "d6");
    const injury = textOf(doc.querySelector(".rollcard-critinjury-data a")) || header.title;
    const desc = [];
    if (header.subtitle) {
        desc.push(`*${header.subtitle}*`);
    }
    desc.push(`${dieIcon()} **${t("roll")}: __${total}__**`);
    const fields = [];
    if (canShowDetail(message) && dice.length > 0) {
        fields.push({ name: `${t("dice")} (${dice.length}d6)`, value: dice.map(d => fmtDie(6, d.value)).join(" "), inline: true });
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
    const dice = readDice(doc).filter(d => d.die === "d6");
    const staticText = textOf(doc.querySelector(".humanity-static-div"));
    const desc = [`🧠 **${t("humanityLost")}: __${total}__**`];
    if (staticText) {
        desc.push(`*${staticText}*`);
    }
    const fields = [];
    if (canShowDetail(message) && dice.length > 0) {
        fields.push({ name: `${t("dice")} (${dice.length}d6)`, value: dice.map(d => fmtDie(6, d.value)).join(" "), inline: true });
    }
    const embed = { title: joinTitle(header.title, header.subtitle), description: desc.join("\n"), color: COLORS.humanity };
    if (fields.length > 0) {
        embed.fields = fields;
    }
    return [embed];
}

function buildDeathSave(message, doc) {
    if (isGmOnly(message)) {
        return SUPPRESS;
    }
    const header = readHeader(doc);
    const resultEl = doc.querySelector(".roll-success, .roll-failure");
    const success = !!resultEl?.classList.contains("roll-success");
    const resultText = textOf(resultEl) || (success ? "Success" : "Failure");
    const total = readTotal(doc);
    const dice = readDice(doc).filter(d => d.die === "d10");
    const details = readDetails(doc);
    const desc = [
        `${success ? "✅" : "☠️"} **__${resultText}__**`,
        `${dieIcon()} **${t("roll")}: __${total}__**`
    ];
    const fields = [];
    if (canShowDetail(message)) {
        if (dice.length > 0) {
            fields.push({ name: `${t("roll")} (d10)`, value: fmtDie(10, dice[0].value), inline: true });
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
    return /\(\s*\d*d\d+\s*\)$/i.test(title);
}

function subtitleMatches(doc, keys) {
    const subtitle = readHeader(doc).subtitle.toLowerCase();
    if (!subtitle) {
        return false;
    }
    return keys.some(([key, fallback]) => clean(sysT(key, fallback)).toLowerCase() === subtitle);
}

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
        build: async (message, doc) => buildDeathSave(message, doc)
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
            || (has(doc, ".d10-dice-div") && !has(doc, ".d10-dice-div img"))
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

export const htmlTransforms = [];
