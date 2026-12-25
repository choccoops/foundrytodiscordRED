/**
 * Browser test harness for the Cyberpunk RED parser of Foundry to Discord RED.
 *
 * Serve the repository root (e.g. `python3 -m http.server 8000`) and open
 * http://localhost:8000/tests/harness.html
 *
 * Installs minimal stubs for the Foundry globals the parser path touches, imports
 * scripts/systemparsers/cyberpunk-red-core.mjs, runs every fixture listed in tests/fixtures/index.json
 * through parser._getSystemSpecificCards() (+ parser.formatText() on embed titles/descriptions, the
 * same post-processing generic.mjs applies) and checks the fixture expectations.
 *
 * Results: table on the page, JSON summary in <pre id="summary"> and window.__results.
 *
 * Fixture format (tests/fixtures/<file>.json):
 *   [{ "name": "...",
 *      "message": { content, flavor, flags, speaker, rolls, whisper, blind, author? ("gm" | "player1") },
 *      "settings": { "<foundrytodiscord setting>": value },               // optional overrides
 *      "anonymous": { "hidden": ["npc1"], "name": "Unknown NPC" },        // optional Anonymous module stub
 *      "users": [{ "id": "gm1", "isGM": true }, { "id": "p1", "isGM": false }], // optional game.users stub
 *      "expect": { handler, embeds, suppressed, roll, titleIncludes, textIncludes, textExcludes,
 *                  formattedContentIncludes, formattedContentExcludes } }]
 */

/* ------------------------------------------------------------------ */
/* Foundry stubs                                                       */
/* ------------------------------------------------------------------ */

const SETTING_DEFAULTS = {
    inviteURL: "http://",
    webHookURL: "",
    rollWebHookURL: "",
    notesWebHookURL: "",
    threadedChatMap: {},
    autoPingMap: {},
    messageList: {},
    clientMessageList: {},
    serverStatusMessage: false,
    messageID: "",
    showInvite: true,
    userMonitor: false,
    prettierEmojis: false,
    ignoreWhispers: true,
    allowNoGM: true,
    allowPlayerSend: false,
    showDescription: true,
    sendEmbeds: true,
    showFormula: true,
    enablePolyglot: false,
    includeOnly: "",
    includeLanguage: false,
    polyglotShowMode: "showOriginal",
    enableAnon: false,
    forceShowNames: false,
    forceShowRolls: false,
    autoUuidEmbed: false,
    cprRollsToRollWebhook: true,
    showAuthor: true,
    disableDeletions: false,
    disableMessages: false
};
let settingOverrides = {};
let toHTML = async (content) => String(content ?? "");

// A few Cyberpunk RED system strings the card recognisers compare against.
const CPR_I18N = {
    "CPR.chat.initiative": "Initiative",
    "CPR.rolls.attack": "Attack",
    "CPR.rolls.defense": "Defense",
    "CPR.global.generic.defense": "Defense",
    "CPR.rolls.criticalDamage": "Critical Damage",
    "CPR.rolls.success": "Success",
    "CPR.global.itemTypes.skill": "Skill",
    "CPR.rolls.roleAbility": "Role Ability",
    "CPR.chat.damageApplication.rezReducedBy": "REZ reduced by:"
};
const i18nMap = { ...CPR_I18N };

class StubCollection extends Map {
    constructor(entries = []) {
        super(entries.map(e => [e.id, e]));
    }
    filter(fn) { return [...this.values()].filter(fn); }
    find(fn) { return [...this.values()].find(fn); }
    map(fn) { return [...this.values()].map(fn); }
    some(fn) { return [...this.values()].some(fn); }
    get contents() { return [...this.values()]; }
    [Symbol.iterator]() { return this.values(); }
}

function makeUser(id, name, isGM) {
    return { id, _id: id, name, isGM, active: true, isSelf: id === "gm", color: { css: isGM ? "#b90202" : "#00e0c6" }, avatar: "", viewedScene: "", character: null };
}

function makeActor(id, name, hasPlayerOwner, type = "character") {
    return { id, _id: id, name, type, hasPlayerOwner, img: "", items: new StubCollection([]), system: {}, prototypeToken: { texture: { src: "" } }, flags: {} };
}

function installStubs() {
    const users = new StubCollection([makeUser("gm", "Gamemaster", true), makeUser("player1", "Player One", false)]);
    users.activeGM = users.get("gm");
    const actors = new StubCollection([
        makeActor("pc1", "V", true),
        makeActor("pc2", "Rogue", true),
        makeActor("npc1", "Tyger Claws Ganger", false, "mook"),
        makeActor("npc2", "Maelstrom Ganger", false, "mook")
    ]);
    actors.tokens = {};
    const modules = new Map([["foundrytodiscord", { id: "foundrytodiscord", active: true, version: "4.1.0-red.1", api: {} }]]);
    globalThis.__harnessModules = modules;

    class DiceTerm { constructor(data = {}) { Object.assign(this, data); this.results = this.results ?? []; } get total() { return (this.results ?? []).filter(r => r.active !== false).reduce((s, r) => s + r.result, 0); } }
    class Die extends DiceTerm {}
    class FunctionTerm { constructor(data = {}) { Object.assign(this, data); } }
    class PoolTerm { constructor(data = {}) { Object.assign(this, data); } }
    class OperatorTerm { constructor(data = {}) { Object.assign(this, data); } }
    class NumericTerm { constructor(data = {}) { Object.assign(this, data); } get total() { return this.number; } }
    class ApplicationV2 { constructor(options = {}) { this.options = options; } render() { return this; } close() {} }

    globalThis.game = {
        system: { id: "cyberpunk-red-core", version: "0.93.2" },
        release: { generation: 13, build: 351 },
        version: "13.351",
        world: { id: "harness", title: "Harness" },
        users,
        user: users.get("gm"),
        actors,
        // A populated speaker (RED 0.93) points at a scene and token; tokens with a hidden name would post as "Unknown".
        scenes: new StubCollection([{
            id: "s1", name: "Kabuki",
            tokens: new Map([["t1", "pc1"], ["t2", "npc1"]].map(([id, actor]) => [id, { id, name: actors.get(actor).name, actor: actors.get(actor), displayName: 50, hasPlayerOwner: actors.get(actor).hasPlayerOwner }]))
        }]),
        messages: new StubCollection([]),
        items: new StubCollection([]),
        combat: null,
        modules: { get: (id) => modules.get(id) ?? { id, active: false } },
        settings: {
            get(namespace, key) {
                if (namespace === "foundrytodiscord") {
                    if (Object.prototype.hasOwnProperty.call(settingOverrides, key)) {
                        return settingOverrides[key];
                    }
                    if (Object.prototype.hasOwnProperty.call(SETTING_DEFAULTS, key)) {
                        const value = SETTING_DEFAULTS[key];
                        return (value && typeof value === "object") ? structuredClone(value) : value;
                    }
                    throw new Error(`Setting foundrytodiscord.${key} is not registered`);
                }
                return undefined;
            },
            set: async () => undefined,
            register: () => undefined,
            registerMenu: () => undefined
        },
        keybindings: { register: () => undefined },
        i18n: {
            lang: "en",
            localize: (key) => i18nMap[key] ?? key,
            format: (key, data = {}) => {
                let str = i18nMap[key] ?? key;
                for (const [k, v] of Object.entries(data ?? {})) {
                    str = str.replaceAll(`{${k}}`, String(v));
                }
                return str;
            },
            has: (key) => key in i18nMap
        },
        polyglot: undefined
    };
    globalThis.Hooks = { on: () => 0, once: () => 0, off: () => undefined, call: () => true, callAll: () => true };
    globalThis.foundry = {
        dice: { terms: { DiceTerm, Die, FunctionTerm, PoolTerm, OperatorTerm, NumericTerm } },
        applications: { ux: { TextEditor: { implementation: { enrichHTML: async (content) => String(content ?? "") } } }, api: { ApplicationV2, HandlebarsApplicationMixin: (Base) => class extends Base {} } },
        utils: {
            duplicate: (o) => structuredClone(o),
            deepClone: (o) => structuredClone(o),
            mergeObject: (a, b) => Object.assign(a, b),
            getProperty: (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj),
            randomID: () => Math.random().toString(36).slice(2, 18)
        }
    };
    globalThis.CONST = {
        TOKEN_DISPLAY_MODES: { NONE: 0, CONTROL: 10, OWNER_HOVER: 20, HOVER: 30, OWNER: 40, ALWAYS: 50 },
        KEYBINDING_PRECEDENCE: { PRIORITY: 0, NORMAL: 1, DEFERRED: 2 }
    };
    // pf2e.mjs reads CONFIG.Dice.rolls at import time.
    globalThis.CONFIG = { sounds: {}, Dice: { rolls: [], terms: {} } };
    globalThis.ui = { notifications: { info: () => undefined, warn: (m) => console.warn("[ui.warn]", m), error: (m) => console.error("[ui.error]", m) } };
    globalThis.canvas = { ready: false, tokens: { get: () => undefined, placeables: [] }, scene: null };
    globalThis.fromUuid = async () => null;
    globalThis.fromUuidSync = () => null;
    for (const name of ["Actor", "Item", "Scene", "Macro", "JournalEntry", "JournalEntryPage", "RollTable", "Folder", "User", "Combat"]) {
        globalThis[name] = globalThis[name] ?? class {};
    }
    globalThis.ChatMessage = globalThis.ChatMessage ?? class { static getSpeaker() { return {}; } static create() { return null; } };
}

function flatten(obj, prefix = "", out = {}) {
    for (const [key, value] of Object.entries(obj ?? {})) {
        const full = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === "object") {
            flatten(value, full, out);
        }
        else {
            out[full] = value;
        }
    }
    return out;
}

async function loadI18n() {
    try {
        const res = await fetch("../lang/en.json", { cache: "no-store" });
        Object.assign(i18nMap, flatten(await res.json()));
    }
    catch (e) {
        console.warn("Could not load lang/en.json; localisation keys will show raw.", e);
    }
}

/* ------------------------------------------------------------------ */
/* Fixture runner                                                      */
/* ------------------------------------------------------------------ */

/**
 * What Roll.fromData gives other clients: an instance of the class named in the saved roll, with its terms and
 * their results and options. Like RED's CPRRoll#toJSON, the saved data has none of the card's own values.
 */
function reviveRoll(data) {
    if (!data?.class) return data;
    const { Die, NumericTerm, OperatorTerm } = foundry.dice.terms;
    const TERMS = { NumericTerm, OperatorTerm };
    // Named like the original: the parser goes by the class name.
    const RollClass = { [data.class]: class {
        get dice() { return this.terms.filter(term => term instanceof Die); }
    } }[data.class];
    const { dice, ...fields } = structuredClone(data);
    return Object.assign(new RollClass(), fields, {
        terms: data.terms.map(term => new (TERMS[term.class] ?? Die)(structuredClone(term)))
    });
}

function buildMessage(raw, index) {
    const speaker = { scene: null, actor: null, token: null, alias: undefined, ...(raw.speaker ?? {}) };
    const authorRaw = raw.author ?? raw.user;
    let author;
    if (typeof authorRaw === "string") {
        author = game.users.get(authorRaw) ?? makeUser(authorRaw, authorRaw, false);
    }
    else if (authorRaw && typeof authorRaw === "object") {
        author = { ...makeUser("custom", "Custom", false), ...authorRaw };
    }
    else {
        author = game.users.get("player1");
    }
    return {
        id: raw.id ?? `fixture${String(index).padStart(4, "0")}`,
        content: raw.content ?? "",
        flavor: raw.flavor ?? "",
        flags: structuredClone(raw.flags ?? {}),
        speaker,
        rolls: (raw.rolls ?? []).map(reviveRoll),
        whisper: raw.whisper ?? [],
        blind: !!raw.blind,
        alias: raw.alias ?? speaker.alias ?? author?.name ?? "",
        author,
        user: author,
        isRoll: raw.isRoll ?? (raw.rolls ?? []).length > 0, // V13: a getter for rolls.length > 0
        timestamp: raw.timestamp ?? 1765200000000,
        actor: speaker.actor ? game.actors.get(speaker.actor) : undefined
    };
}

const asArray = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

async function runFixture(parser, fixture, index) {
    const errors = [];
    const expect = fixture.expect ?? {};
    settingOverrides = { ...(fixture.settings ?? {}) };
    // Optional: "users": [{ "id": "gm1", "isGM": true }, { "id": "p1", "isGM": false }] replaces the game.users stub.
    const savedUsers = game.users;
    if (Array.isArray(fixture.users)) {
        const users = new StubCollection(fixture.users.map(u => ({ ...makeUser(String(u.id), u.name ?? String(u.id), !!u.isGM), ...u })));
        users.activeGM = users.find(u => u.isGM) ?? null;
        game.users = users;
    }
    // Optional: "anonymous": { "hidden": ["npc1"], "name": "Unknown NPC" } simulates the Anonymous module.
    if (fixture.anonymous) {
        const hidden = asArray(fixture.anonymous.hidden);
        const anonName = fixture.anonymous.name ?? "Unknown";
        globalThis.__harnessModules.set("anonymous", {
            id: "anonymous", active: true,
            api: { playersSeeName: (actor) => !hidden.includes(actor?.id), getName: () => anonName }
        });
        settingOverrides.enableAnon = true;
    }
    let embeds = [];
    let handlerId = null;
    let suppressed = false;
    let isRoll = false;
    let formattedContent = "";
    try {
        const message = buildMessage(fixture.message ?? {}, index);
        // Same as MessageParser.parseMessage: handlers see the enriched content (newlines dropped outside <pre>).
        message.content = await toHTML(message.content);
        const raw = await parser._getSystemSpecificCards(message);
        handlerId = parser.lastResolvedHandler ?? null;
        suppressed = !!parser.lastSuppressed;
        isRoll = !!parser.lastIsRoll;
        if (expect.suppressed === true) {
            // The whole pipeline must produce no request at all for a suppressed message.
            const requests = await parser.parseMessage(buildMessage(fixture.message ?? {}, index), false);
            if (!Array.isArray(requests) || requests.length !== 0) {
                errors.push(`parseMessage of a suppressed message returned ${JSON.stringify(requests)?.slice(0, 200)} instead of []`);
            }
        }
        if (!Array.isArray(raw)) {
            errors.push(`_getSystemSpecificCards returned ${typeof raw}, expected an array`);
        }
        if (fixture.sentIncludes || fixture.sentExcludes) {
            const sent = JSON.stringify(await parser.parseMessage(buildMessage(fixture.message ?? {}, index), false));
            for (const needle of asArray(fixture.sentIncludes)) if (!sent.includes(needle)) errors.push(`the request does not include ${JSON.stringify(needle)}`);
            for (const needle of asArray(fixture.sentExcludes)) if (sent.includes(needle)) errors.push(`the request must not include ${JSON.stringify(needle)}`);
        }
        if (fixture.pipeline && !suppressed) {
            // End to end, as main.js does it: exactly one request, holding the same card.
            const requests = await parser.parseMessage(buildMessage(fixture.message ?? {}, index), false);
            const sent = requests?.flatMap(request => request.params.embeds) ?? [];
            if (requests?.length !== 1 || sent.length !== raw.length || sent[0]?.title !== await parser.formatText(raw[0]?.title ?? "")) {
                errors.push(`parseMessage sent ${JSON.stringify(requests)?.slice(0, 300)}`);
            }
        }
        embeds = structuredClone(Array.isArray(raw) ? raw : []);
        // Same post-processing generic.mjs applies to system cards.
        for (const embed of embeds) {
            if (embed.title) {
                embed.title = await parser.formatText(embed.title);
            }
            if (embed.description) {
                embed.description = await parser.formatText(embed.description);
            }
        }
        formattedContent = await parser.formatText(message.content);
    }
    catch (e) {
        errors.push(`threw: ${e?.stack ?? e}`);
    }
    finally {
        game.users = savedUsers;
        settingOverrides = {};
        globalThis.__harnessModules.delete("anonymous");
    }

    const text = JSON.stringify(embeds);
    if ("handler" in expect && expect.handler !== handlerId) {
        errors.push(`handler: expected ${JSON.stringify(expect.handler)}, got ${JSON.stringify(handlerId)}`);
    }
    if ("roll" in expect && !!expect.roll !== isRoll) {
        errors.push(`roll: expected ${!!expect.roll}, got ${isRoll}`);
    }
    if ("suppressed" in expect && !!expect.suppressed !== suppressed) {
        errors.push(`suppressed: expected ${!!expect.suppressed}, got ${suppressed}`);
    }
    if (typeof expect.embeds === "number" && embeds.length !== expect.embeds) {
        errors.push(`embeds: expected ${expect.embeds}, got ${embeds.length}`);
    }
    for (const needle of asArray(expect.titleIncludes)) {
        if (!embeds.some(e => String(e.title ?? "").includes(needle))) {
            errors.push(`no embed title includes ${JSON.stringify(needle)} (titles: ${JSON.stringify(embeds.map(e => e.title))})`);
        }
    }
    for (const needle of asArray(expect.textIncludes)) {
        if (!text.includes(needle)) {
            errors.push(`embeds do not include ${JSON.stringify(needle)}`);
        }
    }
    for (const needle of asArray(expect.textExcludes)) {
        if (text.includes(needle)) {
            errors.push(`embeds must not include ${JSON.stringify(needle)}`);
        }
    }
    for (const needle of asArray(expect.formattedContentIncludes)) {
        if (!formattedContent.includes(needle)) {
            errors.push(`formatted content does not include ${JSON.stringify(needle)}`);
        }
    }
    for (const needle of asArray(expect.formattedContentExcludes)) {
        if (formattedContent.includes(needle)) {
            errors.push(`formatted content must not include ${JSON.stringify(needle)}`);
        }
    }
    // Discord limits sanity check on every produced embed.
    for (const embed of embeds) {
        if ((embed.title ?? "").length > 256) errors.push("title longer than 256 characters");
        if ((embed.description ?? "").length > 4096) errors.push("description longer than 4096 characters");
        if ((embed.fields ?? []).length > 25) errors.push("more than 25 fields");
        for (const field of embed.fields ?? []) {
            if (!field.name || !field.value) errors.push(`empty field name/value: ${JSON.stringify(field)}`);
            if (String(field.name).length > 256 || String(field.value).length > 1024) errors.push(`field over Discord limits: ${field.name}`);
            if (/<\/?[a-z][^>]*>/i.test(`${field.name}${field.value}`)) errors.push(`field contains HTML: ${field.name}`);
        }
    }
    return { handlerId, suppressed, isRoll, embeds, formattedContent, errors };
}

/* ------------------------------------------------------------------ */
/* Routing matrix                                                      */
/* ------------------------------------------------------------------ */

const MAIN = "https://discord.example/api/webhooks/1/main";
const ROLL = "https://discord.example/api/webhooks/2/roll";
const ROLL_CARD = '<div class="rollcard"><div class="rollcard-top"><div class="cpr-block chat-rollTitle-stat"><div class="text-center text-padding-top text-normal text-semi">BODY</div></div></div><div class="rollcard-bottom"><div class="cpr-block"><div class="d10-rollcard-data"><div class="d10-dice-div"><img class="d10" src="systems/cyberpunk-red-core/icons/dice/black/d10_4.svg"/></div><div class="d10-number-div"><a><span class="clickable">11</span></a></div><div class="d10-data-div"><div class="d10-data-details hide"><div class="text-normal text-semi">BODY + 7</div></div></div></div></div></div></div>';
const ITEM_CARD = '<div class="item-card-grid-container"><div class="item-card-header"><div class="item-card-name">Heavy Pistol</div><div class="item-card-type">Weapon</div></div><div class="item-card-description"><p>Reliable.</p></div></div>';

async function runRoutingMatrix(parser) {
    const cases = [];
    const rollMsg = () => buildMessage({ content: ROLL_CARD, speaker: { alias: "V", actor: "pc1" } }, 9001);
    const itemMsg = () => buildMessage({ content: ITEM_CARD, speaker: { alias: "V", actor: "pc1" } }, 9002);
    // A claimed card that also carries Foundry rolls (msg.isRoll), like a Neon Market service check.
    const rolledMsg = () => Object.assign(buildMessage({ content: ROLL_CARD, speaker: { alias: "V", actor: "pc1" } }, 9003), { isRoll: true, rolls: [{ formula: "1d10", total: 4, terms: [] }] });
    const chatMsg = () => buildMessage({ content: "<p>Hello choom</p>" }, 9004);
    const matrix = [
        // [name, message factory, settings, expected hook]
        ["roll card, main set + roll blank -> main", rollMsg, { webHookURL: MAIN, rollWebHookURL: "" }, MAIN],
        ["roll card, main set + roll set -> roll", rollMsg, { webHookURL: MAIN, rollWebHookURL: ROLL }, ROLL],
        ["roll card, main blank + roll set -> roll", rollMsg, { webHookURL: "", rollWebHookURL: ROLL }, ROLL],
        ["roll card, both blank -> nothing", rollMsg, { webHookURL: "", rollWebHookURL: "" }, ""],
        ["roll card, roll URL is only spaces -> main", rollMsg, { webHookURL: MAIN, rollWebHookURL: "   " }, MAIN],
        ["roll card, setting off -> main", rollMsg, { webHookURL: MAIN, rollWebHookURL: ROLL, cprRollsToRollWebhook: false }, MAIN],
        ["roll card, threaded scene -> roll thread", rollMsg, { webHookURL: MAIN, rollWebHookURL: ROLL, threadedChatMap: { scene1: { chatThreadId: "c1", rollThreadId: "r1" } } }, `${ROLL}?thread_id=r1`],
        ["roll card, threaded scene, roll blank -> chat thread", rollMsg, { webHookURL: MAIN, rollWebHookURL: "", threadedChatMap: { scene1: { chatThreadId: "c1", rollThreadId: "r1" } } }, `${MAIN}?thread_id=c1`],
        ["item card (not a roll), roll set -> main", itemMsg, { webHookURL: MAIN, rollWebHookURL: ROLL }, MAIN],
        ["claimed card with Foundry rolls, roll blank -> main (not dropped)", rolledMsg, { webHookURL: MAIN, rollWebHookURL: "" }, MAIN],
        ["claimed card with Foundry rolls, setting off -> main", rolledMsg, { webHookURL: MAIN, rollWebHookURL: ROLL, cprRollsToRollWebhook: false }, MAIN],
        ["unclaimed chat text, roll set -> main (upstream)", chatMsg, { webHookURL: MAIN, rollWebHookURL: ROLL }, MAIN]
    ];
    for (const [name, make, settings, expected] of matrix) {
        const errors = [];
        settingOverrides = { ...settings };
        let hook;
        let claims;
        try {
            const message = make();
            message.author = { ...message.author, viewedScene: settings.threadedChatMap ? "scene1" : "" };
            claims = parser.claimsMessage(message);
            const requests = await parser.parseMessage(message, false);
            hook = requests?.[0]?.hook;
            if (hook !== expected) errors.push(`hook: expected ${JSON.stringify(expected)}, got ${JSON.stringify(hook)}`);
            const shouldClaim = make !== chatMsg;
            if (claims !== shouldClaim) errors.push(`claimsMessage: expected ${shouldClaim}, got ${claims}`);
        }
        catch (e) {
            errors.push(`threw: ${e?.stack ?? e}`);
        }
        finally {
            settingOverrides = {};
        }
        cases.push({ name, handlerId: null, embeds: [], formattedContent: `hook=${hook} claims=${claims}`, errors });
    }
    return cases;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
}

function addRow(rowNumber, file, result) {
    const tbody = document.querySelector("#results tbody");
    const tr = document.createElement("tr");
    tr.className = result.passed ? "pass" : "fail";
    const detail = {
        errors: result.errors,
        handler: result.handlerId,
        suppressed: result.suppressed,
        roll: result.isRoll,
        embeds: result.embeds,
        formattedContent: result.formattedContent
    };
    tr.innerHTML = `<td>${rowNumber}</td><td>${escapeHtml(file)}</td><td>${escapeHtml(result.name)}</td>`
        + `<td class="status">${result.passed ? "PASS" : "FAIL"}</td><td>${escapeHtml(result.handlerId ?? "—")}</td>`
        + `<td>${result.errors.length ? `<div>${result.errors.map(escapeHtml).join("<br>")}</div>` : ""}`
        + `<details><summary>output</summary><pre>${escapeHtml(JSON.stringify(detail, null, 2))}</pre></details></td>`;
    tbody.appendChild(tr);
}

async function main() {
    installStubs();
    await loadI18n();

    const summary = { passed: 0, failed: 0, failures: [], files: {} };
    window.__results = summary;

    let parser = null;
    let parserError = null;
    try {
        // modulesettings first, mirroring Foundry's load order (api.js/main.js import it before any parser).
        await import("../scripts/helpers/modulesettings.mjs");
        const { MessageParserCPR } = await import("../scripts/systemparsers/cyberpunk-red-core.mjs");
        ({ toHTML } = await import("../scripts/helpers/parser/enrich.mjs"));
        parser = new MessageParserCPR();
    }
    catch (e) {
        parserError = e;
        console.error("Parser import failed", e);
    }

    let files = [];
    try {
        const res = await fetch("fixtures/index.json", { cache: "no-store" });
        files = await res.json();
    }
    catch (e) {
        summary.failed++;
        summary.failures.push({ file: "fixtures/index.json", name: "load index", errors: [String(e)] });
    }

    let rowNumber = 0;
    for (const file of files) {
        let fixtures;
        try {
            const res = await fetch(`fixtures/${file}`, { cache: "no-store" });
            if (!res.ok) {
                summary.files[file] = `missing (HTTP ${res.status})`;
                continue; // tolerate fixture files that don't exist (yet)
            }
            fixtures = await res.json();
            if (!Array.isArray(fixtures)) {
                throw new Error("fixture file is not a JSON array");
            }
        }
        catch (e) {
            rowNumber++;
            const result = { name: "(load fixture file)", passed: false, errors: [`could not load: ${e}`], embeds: [], handlerId: null };
            summary.failed++;
            summary.failures.push({ file, name: result.name, errors: result.errors });
            addRow(rowNumber, file, result);
            continue;
        }
        summary.files[file] = fixtures.length;

        // The handler module this fixture file belongs to (e.g. neon-hub.json -> cpr/neon-hub.mjs).
        let moduleError = parserError;
        if (!moduleError) {
            try {
                await import(`../scripts/systemparsers/cpr/${file.replace(/(?:@[\d.]+)?\.json$/, ".mjs")}`);
            }
            catch (e) {
                moduleError = e;
            }
        }

        for (let i = 0; i < fixtures.length; i++) {
            rowNumber++;
            const fixture = fixtures[i] ?? {};
            let result;
            if (moduleError || !parser) {
                result = { handlerId: null, embeds: [], formattedContent: "", errors: [`handler module / parser failed to import: ${moduleError?.message ?? moduleError ?? "parser missing"}`] };
            }
            else {
                result = await runFixture(parser, fixture, rowNumber);
            }
            result.name = fixture.name ?? `(fixture ${i})`;
            result.passed = result.errors.length === 0;
            if (result.passed) {
                summary.passed++;
            }
            else {
                summary.failed++;
                summary.failures.push({ file, name: result.name, handler: result.handlerId, errors: result.errors });
            }
            addRow(rowNumber, file, result);
        }
    }

    // Webhook routing matrix for claimed cards (MessageParserCPR._selectHook).
    if (parser) {
        for (const result of await runRoutingMatrix(parser)) {
            rowNumber++;
            result.passed = result.errors.length === 0;
            if (result.passed) summary.passed++;
            else {
                summary.failed++;
                summary.failures.push({ file: "(routing matrix)", name: result.name, errors: result.errors });
            }
            summary.files["(routing matrix)"] = (summary.files["(routing matrix)"] ?? 0) + 1;
            addRow(rowNumber, "(routing matrix)", result);
        }
    }

    const short = { passed: summary.passed, failed: summary.failed, failures: summary.failures, files: summary.files };
    document.getElementById("summary").textContent = JSON.stringify(short, null, 2);
    document.getElementById("status").textContent = `${summary.passed} passed, ${summary.failed} failed`
        + (parserError ? ` — parser import failed: ${parserError.message}` : "");
    document.title = `${summary.failed ? "FAIL" : "PASS"} (${summary.passed}/${summary.passed + summary.failed}) — FtD RED harness`;
}

if (typeof document === "undefined") {
    await (await import("./node-env.mjs")).install(); // plain Node: node tests/harness.mjs
}

await main().catch(e => {
    console.error(e);
    const summary = { passed: 0, failed: 1, failures: [{ file: "(harness)", name: "harness crashed", errors: [String(e?.stack ?? e)] }] };
    window.__results = summary;
    document.getElementById("summary").textContent = JSON.stringify(summary, null, 2);
    document.getElementById("status").textContent = "Harness crashed — see summary.";
});
