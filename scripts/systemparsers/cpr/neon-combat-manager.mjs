/*
 * Neon Combat Manager (module id "cpr-neon-combat-manager") card handlers for MessageParserCPR.
 *
 * What the module puts in chat (verified against the module's source, v1.85.0):
 *  - Almost every card goes through Cards.post (scripts/combat/cards.js) and its template
 *    templates/chat-card.hbs:
 *      <div class="neon-combat-chat ncm-chat tone-{tone}">
 *        <header><img?><div><span class="ncm-kicker">// {kicker}</span><h3>{title}</h3></div></header>
 *        <div class="ncm-chat-body">{body}</div>
 *        <footer><button data-ncm-action=…>…</button>…</footer>
 *      </div>
 *    flags["cpr-neon-combat-manager"] = { card: true, ...feature flags (stakes, roller, hack, ride,
 *    chase, arsenal, defense, defended, humanity, gear) }. Buttons marked data-gm / data-owner are
 *    only hidden at render time, so all buttons are stripped here.
 *  - Plain rolls (scripts/cpr.js showPlain / rollDice): <div class="neon-combat ncm-plain-roll">,
 *    flags { plainRoll: true }.
 *  - Neon Chat (scripts/chat/chat.js + format.js): typed messages get flags { chat, raw } and their
 *    content is rewritten in preCreateChatMessage to HTML (strong/em/u/s/code, span.ncm-spoiler,
 *    blockquote.ncm-quote, h3-h5.ncm-h, small.ncm-sub, pre.ncm-code, ul/ol, masked links). Editing
 *    updates content + raw + edited; merging, portraits and the "edited" mark are render-time only.
 *    Typed messages are NOT claimed by a handler: they go through the generic text path, and the
 *    htmlTransforms below turn the Neon Chat markup back into Discord markdown.
 *  - Narration (/narrate, narrator mode): flags { narration: true }, speaker alias "Narrator".
 */
import { dieIcon } from '../../helpers/emojis/global.mjs';
import { findToken, hiddenTarget } from '../../helpers/anonymity.mjs';
import { isGmOnly, SUPPRESS } from './util.mjs';

const MODULE_ID = "cpr-neon-combat-manager";
const LANG = "NEONCOMBAT";
const SOURCE = "Neon Combat Manager";

/** The card tones (styles/neon-theme.css). */
const TONES = { pink: 0xff2a6d, cyan: 0x05d9e8, yellow: 0xf3e600, red: 0xff4b4b };

/* ---------------------------------------- */
/*  Small local helpers                     */
/* ---------------------------------------- */

const flagsOf = (message) => message?.flags?.[MODULE_ID] ?? {};

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const clip = (s, n) => {
    const t = String(s ?? "");
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const escapeHTML = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** The module's own string when it is loaded, else the English fallback (with {placeholders} filled). */
function loc(key, fallback, data = null) {
    try {
        const full = `${LANG}.${key}`;
        if (game?.i18n?.has?.(full)) return data ? game.i18n.format(full, data) : game.i18n.localize(full);
    } catch (e) { /* not loaded: fall back */ }
    let out = fallback;
    if (data) for (const [k, v] of Object.entries(data)) out = out.replaceAll(`{${k}}`, String(v));
    return out;
}

function die() {
    try {
        return dieIcon(6);
    } catch (e) {
        return ":game_die:";
    }
}

/** The card root of a Cards.post card, or null. */
function cardRoot(doc) {
    try {
        return doc?.querySelector?.(".neon-combat-chat.ncm-chat") ?? null;
    } catch (e) {
        return null;
    }
}

/** Interactive and picture-only chrome that never goes to Discord. */
function scrub(root) {
    root.querySelectorAll("button, [data-ncm-action], img, i.fa-solid, i.fa-regular, i.fas, i.far, .ncm-edge, .ncm-arsenal, .ncm-chat-portrait, .ncm-edited, script, style, input, select, textarea").forEach((e) => e.remove());
    root.querySelectorAll('[style*="display:none"], [style*="display: none"], [hidden]').forEach((e) => e.remove());
}

/** A card body, ready for formatText: references in italics, dice as code. */
function bodyHTML(body) {
    if (!body) return "";
    const b = body.cloneNode(true);
    scrub(b);
    for (const ref of b.querySelectorAll(".ncm-ref")) {
        if (!ref.textContent.trim()) {
            ref.remove();
            continue;
        }
        const em = document.createElement("em");
        em.append(...ref.childNodes);
        ref.replaceChildren(em);
    }
    for (const d of b.querySelectorAll(".ncm-die")) d.replaceWith(`\`${d.textContent.trim()}\``);
    let html = b.innerHTML.trim();
    // Discord's description limit is 4096 after formatting: a body this long goes as plain text.
    if (b.textContent.length > 3800) html = escapeHTML(clip(clean(b.textContent), 3800));
    return html;
}

/** Colour from the card's tone class. */
function toneColor(root) {
    const m = /\btone-([a-z]+)/.exec(root?.className ?? "");
    return TONES[m?.[1]] ?? TONES.pink;
}

function field(name, value, inline = true) {
    const n = clip(clean(name), 256);
    const v = clip(String(value ?? "").trim(), 1024);
    if (!n || !v) return null;
    return { name: n, value: v, inline };
}

/**
 * The embed of a Cards.post card.
 * @param {object} o - feature: footer feature name; fields: extra fields; prepare(card): mutate the clone first
 */
function buildCard(message, doc, { feature = "", fields = [], prepare = null } = {}) {
    const root = cardRoot(doc);
    if (!root) return [];
    const card = root.cloneNode(true);
    if (prepare) prepare(card);
    const kicker = clean(card.querySelector(".ncm-kicker")?.textContent).replace(/^\/\/\s*/, "");
    const title = clip(clean(card.querySelector("header h3")?.textContent), 256);
    const description = bodyHTML(card.querySelector(".ncm-chat-body"));
    const embed = {
        title,
        description,
        color: toneColor(root)
    };
    if (kicker) embed.author = { name: clip(kicker, 256) };
    const f = fields.filter(Boolean).slice(0, 25);
    if (f.length) embed.fields = f;
    embed.footer = { text: feature ? `${SOURCE} · ${feature}` : SOURCE };
    if (!embed.title && !embed.description && !f.length) return [];
    return [embed];
}

/* ---------------------------------------- */
/*  Feature tests                           */
/* ---------------------------------------- */

const isStakes = (m) => !!flagsOf(m).stakes;
const isChain = (m) => flagsOf(m).roller?.type === "chain";
const isTarot = (m) => ["tarot", "tarotOffer"].includes(flagsOf(m).roller?.type);
const isHack = (m) => !!flagsOf(m).hack;
const isChase = (m) => !!flagsOf(m).ride || !!flagsOf(m).chase;
const isArea = (m) => !!flagsOf(m).arsenal?.blast;
const isDefense = (m) => !!flagsOf(m).defense || !!flagsOf(m).defended;
const isHumanity = (m) => !!flagsOf(m).humanity;
const isGear = (m) => !!flagsOf(m).gear;
const SPECIFIC = [isStakes, isChain, isTarot, isHack, isChase, isArea, isDefense, isHumanity, isGear];

/* ---------------------------------------- */
/*  Handlers                                */
/* ---------------------------------------- */

const STAKES_KIND = { opportunity: "Opportunity", complication: "Complication", nothing: "Nothing changes" };
const STAKES_FEATURE = { raised: "Raising the Stakes", ask: "Raising the Stakes", result: "Plot Die", flash: "Flash of Luck" };

export const handlers = [
    {
        // Suppressed, first: the real card of a masked occupant roll (scripts/cpr.js say(), posted by
        // scripts/chase/occupants.js:65-67). It names someone the players at large may not know; its twin
        // (maskedRoll: "alias") carries the same dice under the vehicle and seat and is handled normally.
        id: `${MODULE_ID}.masked-roll`,
        test(message) {
            return flagsOf(message).maskedRoll === "real";
        },
        async build() {
            return SUPPRESS;
        }
    },
    {
        // Suppressed: any of the module's messages the players never see — whispered to GMs only (weather
        // hazards, tarot offers, alerts, defense prompts for NPC targets, GM ride cards...) or blind.
        id: `${MODULE_ID}.gm-only`,
        test(message) {
            const f = message?.flags?.[MODULE_ID];
            return !!f && typeof f === "object" && Object.keys(f).length > 0 && isGmOnly(message);
        },
        async build() {
            return SUPPRESS;
        }
    },
    {
        // Raise the Stakes / a player's ask / a Plot Die result / a Flash of Luck (scripts/stakes/stakes.js).
        id: `${MODULE_ID}.stakes`,
        roll: (message) => flagsOf(message).stakes?.type === "result",
        test(message, doc) {
            return isStakes(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            const s = flagsOf(message).stakes ?? {};
            const fields = [];
            return buildCard(message, doc, {
                feature: STAKES_FEATURE[s.type] ?? "Raising the Stakes",
                fields,
                prepare(card) {
                    const face = card.querySelector(".ncm-plot-face");
                    if (face) {
                        fields.push(field(loc("Stakes.PlotDie", "Plot Die"), `${die()} **${clean(face.textContent)}**`));
                        face.remove();
                    }
                    if (s.type === "result" && STAKES_KIND[s.kind]) fields.push(field("Result", `**${STAKES_KIND[s.kind]}**${Number(s.count) > 1 ? ` ×${Number(s.count)}` : ""}`));
                }
            });
        }
    },
    {
        // Chain Reactions after an exploding / imploding d10 (scripts/roller/roller.js chainCard).
        id: `${MODULE_ID}.chain-reaction`,
        roll: true,
        test(message, doc) {
            return isChain(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            return buildCard(message, doc, { feature: "Chain Reaction" });
        }
    },
    {
        // Tarot Criticals: the GM's offer and the drawn card (scripts/roller/tarot.js).
        id: `${MODULE_ID}.tarot`,
        test(message, doc) {
            return isTarot(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            return buildCard(message, doc, {
                feature: "Tarot Critical",
                prepare(card) {
                    // The big numeral and name repeat the title.
                    card.querySelectorAll(".ncm-tarot-card").forEach((e) => e.remove());
                }
            });
        }
    },
    {
        // Quickhacking steps (scripts/hack/hack.js card()).
        id: `${MODULE_ID}.hack`,
        test(message, doc) {
            return isHack(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            return buildCard(message, doc, { feature: "Quickhacking" });
        }
    },
    {
        // Rides and chases (scripts/chase/rides.js, scripts/chase/chase.js).
        id: `${MODULE_ID}.chase`,
        test(message, doc) {
            return isChase(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            return buildCard(message, doc, { feature: flagsOf(message).ride ? "At the wheel" : "Chase" });
        }
    },
    {
        // Neon Arsenal area attacks: the template placed, who is inside, hit or scatter (scripts/arsenal/blast.js).
        id: `${MODULE_ID}.arsenal-area`,
        test(message, doc) {
            return isArea(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            return buildCard(message, doc, { feature: "Neon Arsenal · Area attack" });
        }
    },
    {
        // Neon Arsenal defense: Evade or Tank prompt and its result (scripts/arsenal/defense.js).
        id: `${MODULE_ID}.arsenal-defense`,
        roll: (message) => !!flagsOf(message).defended,
        test(message, doc) {
            return isDefense(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            const d = flagsOf(message).defended;
            const fields = [];
            if (d && Number.isFinite(Number(d.by))) fields.push(field("Attack vs Evasion", `${Number(d.by) > 0 ? "+" : ""}${Number(d.by)}`));
            return buildCard(message, doc, { feature: "Neon Arsenal · Defense", fields });
        }
    },
    {
        // Humanity Loss called by the GM (scripts/humanity/humanity.js).
        id: `${MODULE_ID}.humanity`,
        roll: true,
        test(message, doc) {
            return isHumanity(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            const h = flagsOf(message).humanity ?? {};
            const fields = [];
            if (h.formula) fields.push(field(loc("Humanity.Kicker", "Humanity Loss"), `${die()} \`${String(h.formula)}\``));
            return buildCard(message, doc, { feature: "Humanity", fields });
        }
    },
    {
        // Neon FX gear cards (scripts/neonfx/gear.js: breaching cover...).
        id: `${MODULE_ID}.gear`,
        test(message, doc) {
            return isGear(message) && !!cardRoot(doc);
        },
        async build(message, doc) {
            return buildCard(message, doc, { feature: "Gear" });
        }
    },
    {
        // Every other Cards.post card: conditions gained/lost, Death Saves, hazard damage, reminders,
        // drugs wearing off, weather hazards, Combat over (world time) and Stealth/Combat mode cards,
        // security devices, climbing and falls, cover, gigs, chrome, ruler, alerts, Riding the Edge...
        id: `${MODULE_ID}.card`,
        test(message, doc) {
            return !!cardRoot(doc) && !SPECIFIC.some((t) => t(message));
        },
        async build(message, doc) {
            return buildCard(message, doc);
        }
    },
    {
        // A roll with no Cyberpunk RED roll behind it (scripts/cpr.js showPlain / rollDice).
        id: `${MODULE_ID}.plain-roll`,
        roll: true,
        test(message, doc) {
            try {
                return !!doc?.querySelector?.(".neon-combat.ncm-plain-roll");
            } catch (e) {
                return false;
            }
        },
        async build(message, doc) {
            const root = doc.querySelector(".neon-combat.ncm-plain-roll")?.cloneNode(true);
            if (!root) return [];
            scrub(root);
            const titleEl = root.querySelector(":scope > b, :scope > strong");
            const title = clip(clean(titleEl?.textContent), 256);
            titleEl?.remove();
            const lines = [...root.querySelectorAll("p")];
            const roll = lines.shift();
            let total = "";
            if (roll) {
                const bolds = roll.querySelectorAll("b, strong");
                total = clean(bolds[bolds.length - 1]?.textContent);
                for (const d of roll.querySelectorAll(".ncm-die")) d.replaceWith(`\`${d.textContent.trim()}\``);
            }
            const formula = roll ? clean(roll.textContent) : "";
            const description = [formula ? `${die()} ${escapeHTML(formula)}` : "", ...lines.map((p) => p.innerHTML.trim())].filter(Boolean).join("<br>");
            const embed = { title: title || message?.alias || "", description, color: TONES.cyan, footer: { text: SOURCE } };
            const f = field("Total", total ? `**${total}**` : "");
            if (f) embed.fields = [f];
            return [embed];
        }
    },
    {
        // Neon Chat narration (/narrate, narrator mode on the stage).
        id: `${MODULE_ID}.narration`,
        test(message) {
            return !!flagsOf(message).narration;
        },
        async build(message) {
            const content = String(message?.content ?? "").trim();
            if (!content) return [];
            return [{ description: content, color: TONES.pink, footer: { text: `${SOURCE} · Neon Chat · ${loc("Stage.Narrator", "Narrator")}` } }];
        }
    }
];

/* ---------------------------------------- */
/*  HTML transforms                         */
/* ---------------------------------------- */

/** Replace an element by a <div> made of a prefix and the element's own children (Discord block syntax). */
function toBlock(el, prefix, suffix = "") {
    const div = document.createElement("div");
    div.append(prefix, ...el.childNodes);
    if (suffix) div.append(suffix);
    el.replaceWith(div);
    return div;
}

export const htmlTransforms = [
    // Neon Chat: what format.js made of Discord markdown, back to Discord markdown.
    (root) => {
        // Spoilers: ||text||.
        for (const s of root.querySelectorAll("span.ncm-spoiler")) s.replaceWith("||", ...s.childNodes, "||");
        // Code blocks: ```lang\n…\n``` (inline <code> is left to the generic `code` rule).
        for (const pre of root.querySelectorAll("pre.ncm-code")) {
            const code = pre.querySelector("code");
            const lang = code?.dataset?.lang ?? "";
            const div = document.createElement("div");
            div.textContent = `\`\`\`${lang}\n${(code ?? pre).textContent}\n\`\`\``;
            pre.replaceWith(div);
        }
        // Headings: # / ## / ### (format.js writes them as h3 / h4 / h5).
        for (const h of root.querySelectorAll("h3.ncm-h, h4.ncm-h, h5.ncm-h")) {
            const level = Math.min(3, Math.max(1, Number(h.tagName.slice(1)) - 2));
            toBlock(h, `${"#".repeat(level)} `);
        }
        // Small text: -# text.
        for (const s of root.querySelectorAll("small.ncm-sub")) toBlock(s, "-# ");
        // Quotes: "> " on every line.
        for (const q of root.querySelectorAll("blockquote.ncm-quote")) {
            const div = document.createElement("div");
            div.append("> ");
            for (const n of [...q.childNodes]) {
                div.append(n);
                if (n.nodeName === "BR") div.append("> ");
            }
            q.replaceWith(div);
        }
        // Masked links (format.js only makes them of web addresses): [label](url).
        for (const a of root.querySelectorAll('a[href^="http"][target="_blank"][rel~="nofollow"]')) {
            const label = a.textContent.trim();
            const href = a.getAttribute("href");
            a.replaceWith(label && label !== href ? `[${label}](${href})` : href);
        }
        // Numbered lists keep their numbers (the generic rule makes every <li> a "- " bullet).
        for (const ol of root.querySelectorAll("ol")) {
            const start = Number(ol.getAttribute("start")) || 1;
            const div = document.createElement("div");
            [...ol.children].filter((li) => li.tagName === "LI").forEach((li, i) => {
                const row = document.createElement("div");
                row.append(`${start + i}. `, ...li.childNodes);
                div.append(row);
            });
            ol.replaceWith(div);
        }
    },
    // This module's interactive chrome, wherever it turns up.
    (root) => {
        root.querySelectorAll(".neon-combat-chat button, .neon-combat-chat > footer, button[data-ncm-action], .ncm-edge, .ncm-arsenal, .ncm-chat-portrait, .ncm-edited").forEach((e) => e.remove());
    }
];

/* ---------------------------------------- */
/*  Optional extra for the CPR roll card    */
/* ---------------------------------------- */

/**
 * Neon Arsenal decorates Cyberpunk RED's own roll card at render time only (hit or miss against
 * each target's DV, from flags["cpr-neon-combat-manager"].arsenal). The roll card itself belongs
 * to the system parser; it may append these lines (plain text / Discord markdown) to its embed.
 * Not part of the handler contract.
 * @returns {string[]}
 */
export function arsenalRollNotes(message) {
    const a = flagsOf(message).arsenal;
    if (!a || a.kind !== "attack" || a.mode === "suppressive" || !Array.isArray(a.hits)) return [];
    try {
        if (game?.settings?.settings?.has?.(`${MODULE_ID}.arsenalHitCheck`) && !game.settings.get(MODULE_ID, "arsenalHitCheck")) return [];
    } catch (e) { /* setting gone: show them */ }
    const out = [];
    for (const [i, t] of a.hits.entries()) {
        if (t?.dv === null || t?.dv === undefined || !Number.isFinite(Number(t.dv))) continue;
        if (t.floor) continue;
        const by = Number(a.total) - Number(t.dv);
        const hit = by > 0;
        // `targets` has the token ids, in the order of `hits`.
        const token = findToken(a.targets?.[i], message);
        const name = (token ? hiddenTarget(token) : null) ?? clean(t.name);
        let line = hit
            ? `**${name}**: beats DV${Number(t.dv)} by ${by}, a hit.`
            : `**${name}**: missed DV${Number(t.dv)} by ${1 - by}.`;
        if (hit && a.mode === "autofire") line += ` Autofire: damage ×${Math.min(by, Number(a.cap) || by)}.`;
        out.push(line);
    }
    return out;
}
