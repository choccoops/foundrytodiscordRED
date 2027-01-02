/** One Foundry table, several browsers: who posts, edits and deletes on Discord. Plain Node. Nothing is sent anywhere. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { document, DOMParser } from "./dom-shim.mjs";

const MAIN = "https://discord.example/api/webhooks/1/main";
const hooks = {};
const WORLD_DEFAULTS = {
    webHookURL: MAIN, rollWebHookURL: MAIN, notesWebHookURL: "", inviteURL: "https://foundry.example/", allowPlayerSend: false,
    threadedChatMap: {}, autoPingMap: {}, messageList: {}, showAuthor: true, ignoreWhispers: true, allowNoGM: true,
    disableMessages: false, disableDeletions: false, serverStatusMessage: true, messageID: "status1", sendEmbeds: true, showDescription: true
};
let world, client, sent, refused, created, warnings, enrichOptions;
class DiceTerm {}
const user = (id, name, isGM = false) => ({ id, name, isGM, active: true, viewedScene: "", avatar: "a.png", get isSelf() { return game.user === this; } });
const [gm, gm2, ana, bob] = [user("z-gm", "Gamemaster", true), user("y-gm", "Assistant", true), user("b-ana", "Ána"), user("a-bob", "Bob")];

Object.assign(globalThis, {
    document, DOMParser,
    window: { addEventListener() {}, removeEventListener() {} },
    Hooks: { on: (name, fn) => { (hooks[name] ??= []).push(fn); }, once: (name, fn) => { (hooks[name] ??= []).push(fn); } },
    CONST: { KEYBINDING_PRECEDENCE: {}, TOKEN_DISPLAY_MODES: { NONE: 0, CONTROL: 10, OWNER_HOVER: 20, HOVER: 30, OWNER: 40, ALWAYS: 50 } },
    CONFIG: { Dice: { rolls: [], terms: {} } },
    Item: class {}, JournalEntry: class {}, JournalEntryPage: class {},
    ui: { notifications: { info() {}, warn: text => warnings.push(text), error() {} } },
    ChatMessage: { create: async data => { created.push({ by: game.user.id, ...data }); } },
    fetch: async (url, init = {}) => {
        const body = init.body?.get?.("payload_json");
        sent.push({ by: game.user.id, url: String(url), method: init.method ?? "GET", body: body ? JSON.parse(body) : undefined });
        return { ok: true, status: 200, headers: new Map(), url: String(url), json: async () => ({ id: `discord${sent.length}`, embeds: [{}] }) };
    },
    foundry: {
        applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: Base => class extends Base {} }, ux: { TextEditor: { implementation: { enrichHTML: async (html, options) => { enrichOptions = options; return html; } } } } },
        dice: { terms: { DiceTerm, Die: DiceTerm, FunctionTerm: DiceTerm, PoolTerm: DiceTerm, OperatorTerm: DiceTerm, NumericTerm: DiceTerm } }
    },
    game: {
        user: gm, users: [], scenes: Object.assign(new Map(), { filter: () => [] }), actors: new Map(), messages: new Map(),
        modules: new Map([["foundrytodiscord", { id: "foundrytodiscord", version: "0" }]]), system: { id: "cyberpunk-red-core" }, world: { title: "Night City", id: "nc" },
        keybindings: { register() {} },
        i18n: { localize: k => k, format: k => k },
        settings: {
            register() {}, registerMenu() {},
            get: (_, key) => structuredClone(key === "clientMessageList" ? client[game.user.id] ?? {} : world[key]),
            // As Foundry: a player can't write world settings.
            set: async (_, key, value) => {
                if (key === "clientMessageList") client[game.user.id] = structuredClone(value);
                else if (!game.user.isGM) { refused.push(key); throw new Error(`${game.user.name} lacks permission to update Setting`); }
                else world[key] = structuredClone(value);
            }
        }
    }
});

const { initOtherHooks } = await import("../scripts/hooks.mjs");
const main = await import("../main.js");
const api = await import("../api.js");
await initOtherHooks();
(await import("../scripts/helpers/modulesettings.mjs")).initModuleSettings(); // picks the Cyberpunk RED parser
// Every browser has a queue of its own and here they share one, so note who asked instead of waiting for it.
const asked = (method, url, formData) => fetch(url, { method, body: formData });
main.requestQueue.sendMessage = (url, formData) => asked("POST", url, formData);
main.requestQueue.editMessage = (url, formData) => asked("PATCH", url, formData);
main.requestQueue._deleteLinkedMessage = url => asked("DELETE", url);

/** Seat these people; the active GM is the one Foundry would pick here. */
const seat = (...users) => { game.users = Object.assign([...users], { activeGM: users.find(u => u.isGM) ?? null, get: id => [gm, gm2, ana, bob].find(u => u.id === id) }); };
/** Let every browser hear a hook, one after the other. */
const everyone = async (name, ...args) => { for (const u of [...game.users]) await as(u, () => Promise.all(hooks[name].map(fn => fn(...args)))); };
const as = async (u, fn) => { const was = game.user; game.user = u; try { return await fn(); } finally { game.user = was; } };
/** A chat message with Foundry 13's rules for who reads it. */
const message = (id, author, data = {}) => {
    const msg = {
        id, author, content: `<p>${id}</p>`, alias: author.name, flavor: "", flags: {}, speaker: {}, rolls: [], isRoll: false, whisper: [], blind: false, ...data,
        get isContentVisible() {
            if (this.isRoll) return !this.whisper.length || (this.author === game.user && !this.blind) || this.whisper.includes(game.user.id);
            return !this.whisper.length || this.author === game.user || this.whisper.includes(game.user.id);
        },
        async delete(options = {}) {
            if (!game.user.isGM && author !== game.user) { refused.push(`delete ${id}`); throw new Error("lacks permission to delete ChatMessage"); }
            game.messages.delete(id);
            await everyone("deleteChatMessage", msg, options);
        }
    };
    game.messages.set(id, msg);
    return msg;
};
const li = id => { const el = document.createElement("li"); el.dataset.messageId = id; return el; };
const by = method => sent.filter(s => s.method === method).map(s => s.by);
const menu = () => { const list = []; hooks.getChatMessageContextOptions.forEach(fn => fn({}, list)); return list; };

seat(gm);
world = structuredClone(WORLD_DEFAULTS); client = {}; sent = []; refused = []; created = []; warnings = [];
await Promise.all(hooks.ready.map(fn => fn()));

beforeEach(() => {
    world = structuredClone(WORLD_DEFAULTS); client = {}; sent = []; refused = []; created = []; warnings = [];
    game.user = gm; game.messages.clear();
});

test("one browser posts a message: with one GM, two, or none", async () => {
    for (const [seats, poster] of [[[ana, gm, bob], gm], [[ana, gm, gm2], gm], [[ana, bob], bob]]) {
        sent = [];
        seat(...seats);
        await everyone("createChatMessage", message("hello", ana));
        assert.deepEqual(by("POST"), [poster.id]);
    }
    world.allowNoGM = false;
    sent = [];
    await everyone("createChatMessage", message("hello", ana));
    assert.deepEqual(sent, []);
});

test("Conceal with one GM takes the message off Discord, Reveal puts it back", async () => {
    seat(ana, gm);
    const msg = message("oops", gm);
    await everyone("createChatMessage", msg);
    sent = [];
    msg.whisper = [gm.id];
    await everyone("updateChatMessage", msg, { whisper: [gm.id] });
    assert.deepEqual(by("DELETE"), [gm.id]);
    assert.deepEqual(by("PATCH"), []);
    assert.deepEqual(world.messageList, {});
    sent = [];
    msg.whisper = [];
    await everyone("updateChatMessage", msg, { whisper: [], blind: false });
    assert.deepEqual(by("POST"), [gm.id]);
});

test("Reveal leaves alone what a module asked to ignore", async () => {
    seat(ana, gm);
    await everyone("updateChatMessage", message("quiet", gm, { flags: { foundrytodiscord: { ignore: true } } }), { whisper: [] });
    assert.deepEqual(sent, []);
});

test("without a GM, a player's browser never posts what that player can't read", async () => {
    world.ignoreWhispers = false;
    seat(ana, bob); // Bob's browser posts
    await everyone("createChatMessage", message("to the GM", ana, { whisper: [gm.id] }));
    await everyone("createChatMessage", message("blind", ana, { whisper: [gm.id], blind: true, isRoll: true, rolls: [{}] }));
    await everyone("updateChatMessage", message("to the GM", ana, { whisper: [gm.id] }), { content: "more" });
    assert.deepEqual(sent, []);
});

test("a player can't send on a private roll they can't read", async () => {
    world.allowPlayerSend = true;
    seat(ana, gm);
    message("private", gm, { whisper: [gm.id], isRoll: true, rolls: [{}] });
    message("public", gm);
    await as(ana, async () => {
        assert.equal(menu()[0].condition(li("private")), false);
        assert.equal(menu()[0].condition(li("public")), true);
        assert.equal(await api.sendMessageFromID("private"), undefined);
    });
    assert.deepEqual(sent, []);
    await as(gm, () => assert.equal(menu()[0].condition(li("private")), true));
});

test("Send Image and Send Page are the GM's unless everyone may send", async () => {
    const shown = name => { const list = []; hooks[name].forEach(fn => fn({ options: {} }, list)); return list[0].visible; };
    for (const name of ["getHeaderControlsImagePopout", "getHeaderControlsJournalEntrySheet"]) {
        world.allowPlayerSend = false;
        await as(ana, () => assert.equal(shown(name), false, name));
        await as(gm, () => assert.equal(shown(name), true, name));
        world.allowPlayerSend = true;
        await as(ana, () => assert.equal(shown(name), true, name));
    }
});

test("ftd serveroff is done once, where it was typed", async () => {
    seat(ana, gm, bob, gm2);
    await everyone("createChatMessage", message("off", gm2, { content: "ftd serveroff" }));
    assert.deepEqual([...new Set(sent.map(s => s.by))], [gm2.id]);
    assert.deepEqual(created.map(c => c.by), [gm2.id]);
    assert.deepEqual(refused, []);
});

test("what a player's browser posted is followed after the GM is back, once", async () => {
    seat(ana, bob);
    const msg = message("night shift", ana);
    await everyone("createChatMessage", msg);
    assert.deepEqual(Object.keys(client), [bob.id]);
    seat(ana, bob, gm);
    sent = [];
    msg.whisper = [gm.id];
    msg.content = "<p>changed</p>";
    await everyone("updateChatMessage", msg, { whisper: [gm.id] });
    assert.deepEqual(by("DELETE"), [bob.id]);
    assert.deepEqual(client[bob.id], {});
    assert.deepEqual(refused, []);
});

test("what the GM posted is followed by a player while the GM is away", async () => {
    seat(ana, bob, gm);
    const msg = message("day shift", ana);
    await everyone("createChatMessage", msg);
    seat(ana, bob);
    sent = [];
    await everyone("updateChatMessage", msg, { content: "<p>edited</p>" });
    assert.deepEqual(by("PATCH"), [bob.id]);
    await as(ana, () => msg.delete());
    assert.deepEqual(by("DELETE"), [bob.id]);
    assert.deepEqual(refused, [], "a player's browser doesn't try to write the world's list");
});

test("another person's entries in a shared browser aren't followed twice", async () => {
    seat(ana, bob);
    const msg = message("shared", ana);
    await everyone("createChatMessage", msg);
    client[ana.id] = structuredClone(client[bob.id]);
    sent = [];
    await as(ana, () => msg.delete());
    assert.deepEqual(by("DELETE"), [bob.id]);
});

test("Delete (Foundry Chat Only) leaves Discord alone, whoever posted it", async () => {
    seat(ana, bob);
    await everyone("createChatMessage", message("keep", ana));
    seat(ana, bob, gm);
    sent = [];
    await as(gm, () => menu()[2].callback(li("keep")));
    assert.equal(game.messages.has("keep"), false);
    assert.deepEqual(sent, []);
});

test("a player's @Embed isn't filled in by the GM's browser", async () => {
    seat(ana, gm);
    await everyone("createChatMessage", message("peek", ana, { content: "@Embed[JournalEntry.secret]" }));
    assert.equal(enrichOptions.embeds, false);
    await everyone("createChatMessage", message("show", gm, { content: "@Embed[JournalEntry.secret]" }));
    assert.notEqual(enrichOptions.embeds, false);
});

test("auto-embedded links follow what the author may read", async () => {
    const item = Object.assign(new Item(), { name: "Hidden", system: { description: { value: "secret text" } }, testUserPermission: u => u.isGM });
    globalThis.fromUuid = async () => item;
    const content = `<a data-uuid="Item.hidden">Hidden</a>`;
    assert.deepEqual(await main.messageParser._generateAutoUUIDEmbeds({ content, author: ana }), []);
    assert.equal((await main.messageParser._generateAutoUUIDEmbeds({ content, author: gm })).length, 1);
});

/* Avatars, hidden names and rolls: what one GM's browser sends. */

const SITE = "https://foundry.example.com/";
const NCM = "cpr-neon-combat-manager";
const actor = (id, name, img, hasPlayerOwner = false) => ({ id, name, img, hasPlayerOwner, prototypeToken: { texture: { src: `${id}-token.png` } } });
const token = (id, name, who, displayName) => ({ id, name, actor: who, displayName, hasPlayerOwner: who.hasPlayerOwner, texture: { src: `${id}.png` } });
const v = actor("v", "V", "v.png", true);
const boss = actor("boss", "Tyger Claw Boss", "boss.png");
const ganger = actor("ganger", "Maelstrom", "ganger.png");
const speak = (tokenId, who, alias) => ({ speaker: { scene: "s1", token: tokenId, actor: who.id, alias }, alias });
const asBoss = speak("HdDjBoss", boss, "Tyger Claw Tyger");
const asV = speak("vtoken", v, "V");
const send = async (data, { author = gm, settings = {} } = {}) => {
    Object.assign(world, { inviteURL: SITE, rollWebHookURL: "", avatarSource: "portrait", showFormula: true }, settings);
    sent = [];
    seat(gm, ana);
    await everyone("createChatMessage", message("m", author, data));
    return sent[0]?.body;
};
const scene = { id: "s1", tokens: new Map([token("HdDjBoss", "Tyger Claw Tyger", boss, 0), token("XyZwGang", "Maelstrom Ganger", ganger, 40), token("vtoken", "V", v, 0)].map(t => [t.id, t])) };
const card = (title, body, flags = { card: true }) => ({
    content: `<div class="neon-combat-chat ncm-chat tone-pink"><header><div><span class="ncm-kicker">// Combat</span><h3>${title}</h3></div></header><div class="ncm-chat-body"><p>${body}</p></div></div>`, flags: { [NCM]: flags }, style: 0
});
beforeEach(() => {
    game.actors = new Map([v, boss, ganger].map(a => [a.id, a]));
    game.scenes = Object.assign(new Map([["s1", scene]]), { filter: () => [], active: scene });
    ana.character = v;
    gm.avatar = "gm.png";
});

test("avatars: character, out of character, narrator, notices", async () => {
    assert.equal((await send({ ...asV, style: 2 })).avatar_url, `${SITE}v.png`);
    assert.equal((await send({ style: 1 }, { author: ana })).avatar_url, `${SITE}v.png`, "the assigned character");
    assert.equal((await send({ style: 1 })).avatar_url, `${SITE}gm.png`);
    const narration = { alias: "Narrator", speaker: { alias: "Narrator" }, flags: { [NCM]: { narration: true } } };
    assert.equal((await send(narration)).avatar_url, `${SITE}modules/foundrytodiscord/src/images/narrator.png`);
    assert.equal((await send(narration, { settings: { narratorImage: "me.png" } })).avatar_url, `${SITE}me.png`);
    assert.match((await send({ alias: "Neon Combat Manager" })).avatar_url, /defaultavatar\.png$/);
});

test("avatars: the setting, and no address", async () => {
    assert.equal((await send(asV, { settings: { avatarSource: "token" } })).avatar_url, `${SITE}vtoken.png`);
    assert.equal((await send(asV, { settings: { avatarSource: "user" } })).avatar_url, `${SITE}gm.png`);
    assert.equal("avatar_url" in await send(asV, { settings: { avatarSource: "none" } }), false);
    assert.equal("avatar_url" in await send(asV, { settings: { inviteURL: "http://" } }), false);
});

test("the embed's author line has the user's picture, if there is one", async () => {
    const roll = { ...asV, isRoll: true, rolls: [{ total: 7, formula: "1d10", terms: [] }], content: "7", flavor: "Luck" };
    assert.deepEqual((await send(roll)).embeds[0].author, { name: "Gamemaster", icon_url: `${SITE}gm.png` });
    gm.avatar = "icons/svg/mystery-man.svg";
    assert.deepEqual((await send(roll)).embeds[0].author, { name: "Gamemaster" });
});

test("a hidden speaker: name, face and emote", async () => {
    const emote = { ...asBoss, style: 3, content: "Tyger Claw Tyger cracks his knuckles" };
    const body = await send(emote);
    assert.equal(body.username, "Unknown (HdDj****)");
    assert.equal(body.content, "Unknown cracks his knuckles");
    assert.match(body.avatar_url, /defaultavatar\.png$/);
    assert.equal((await send({ ...emote, content: "<p>Tyger Claw Tyger <strong>laughs</strong></p>" })).content, "Unknown **laughs**");
    assert.equal((await send({ ...asBoss, style: 2, content: "I am Tyger Claw Tyger!" })).content, "I am Tyger Claw Tyger!", "said on purpose");
    const shown = await send(emote, { settings: { forceShowNames: true } });
    assert.deepEqual([shown.username, shown.content, shown.avatar_url], ["Tyger Claw Tyger", emote.content, `${SITE}boss.png`]);
});

test("hidden names on cards: the speaker's, and everybody else's", async () => {
    const own = await send({ ...asBoss, ...card("Tyger Claw Tyger gains Prone", "Tyger Claw Boss fell. V laughs.") });
    assert.equal(own.embeds[0].title, "Unknown gains Prone");
    assert.match(own.embeds[0].description, /^Unknown fell\. V laughs/);
    const other = await send({ ...asV, ...card("V attacks", "Maelstrom Ganger and Tyger Claw Tyger are inside") });
    assert.equal(other.embeds[0].title, "V attacks");
    assert.equal(other.embeds[0].description, "Unknown (XyZw) and Unknown (HdDj) are inside");
    const typed = await send({ ...asV, style: 2, content: "Maelstrom Ganger, run!" });
    assert.equal(typed.content, "Maelstrom Ganger, run!");
    const told = await send({ alias: "Narrator", content: "<p>Maelstrom Ganger falls</p>", flags: { [NCM]: { narration: true } } });
    assert.match(JSON.stringify(told), /Maelstrom Ganger falls/);
});

test("Anonymous: its names, for speakers and others", async () => {
    game.modules.set("anonymous", { active: true, api: { playersSeeName: a => a.hasPlayerOwner, getName: () => "Shadow" } });
    try {
        const body = await send({ ...asV, ...card("V attacks", "Maelstrom Ganger") }, { settings: { enableAnon: true } });
        assert.equal(body.embeds[0].description, "Shadow");
        const line = await send({ ...asBoss, style: 2, content: "I am Tyger Claw Tyger!" }, { settings: { enableAnon: true } });
        assert.deepEqual([line.username, line.content], ["Shadow (HdDj****)", "I am Shadow!"]);
    }
    finally { game.modules.delete("anonymous"); }
});

test("a masked card doesn't show whose it is", async () => {
    const body = await send({ alias: "Van, seat 2", speaker: { alias: "Van, seat 2" }, ...card("Evasion", "12", { maskedRoll: "alias", card: true }) }, { author: ana });
    assert.doesNotMatch(JSON.stringify(body), /v\.png|a\.png|Ána/);
});

test("rolls go to the main webhook without a Roll Webhook, unless they're off", async () => {
    const roll = { ...asV, isRoll: true, rolls: [{ total: 7, formula: "1d10", terms: [] }], content: "7" };
    const red = { ...asV, ...card("Chain", "boom", { card: true, roller: { type: "chain" } }) };
    const ROLL = "https://discord.example/api/webhooks/2/roll";
    for (const data of [roll, red]) {
        await send(data);
        assert.ok(sent[0].url.startsWith(MAIN));
        await send(data, { settings: { rollWebHookURL: ROLL } });
        assert.ok(sent[0].url.startsWith(ROLL));
        assert.equal(await send(data, { settings: { sendRolls: false } }), undefined);
        world.sendRolls = true;
    }
    assert.ok(await send({ ...asV, ...card("Fell", "ouch") }, { settings: { sendRolls: false } }), "other cards still go");
    world.sendRolls = true;
    assert.equal(await send({ ...roll, whisper: [gm.id] }, { settings: { ignoreWhispers: false } }), undefined, "a GM's private roll stays out of the main channel");
    await api.sendMessage(api.generateSendFormData("x"), true);
    assert.ok(sent.at(-1).url.startsWith(MAIN));
    world.webHookURL = "";
    assert.equal(await api.sendMessage(api.generateSendFormData("x")), undefined);
});

test("RED damage targets and Neon Arsenal hits go by token", async () => {
    const { arsenalRollNotes } = await import("../scripts/systemparsers/cpr/neon-combat-manager.mjs");
    const arsenal = { kind: "attack", mode: "single", total: 10, targets: ["HdDjBoss", "vtoken"], hits: [{ name: "Tyger Claw Tyger", dv: 13 }, { name: "V", dv: 8 }] };
    const notes = arsenalRollNotes({ author: gm, speaker: { scene: "s1" }, flags: { [NCM]: { arsenal } } });
    assert.match(notes[0], /^\*\*Unknown \(HdDj\)\*\*: missed/);
    assert.match(notes[1], /^\*\*V\*\*: beats/);
    const { handlers } = await import("../scripts/systemparsers/cpr/system-cards.mjs");
    const doc = document.createElement("div");
    doc.innerHTML = '<div class="rollcard"><div class="d6-rollcard-data"><div class="d6-number-div"><span>12</span></div><a data-action="applyDamage" data-scope="global"></a></div><div>1. Tyger Claw Tyger<a data-action="applyDamage" data-scope="local" data-actor-id="boss" data-token-id="HdDjBoss"></a></div></div>';
    const [embed] = await handlers.find(h => h.id.endsWith(".damage-roll")).build({ author: gm, speaker: { scene: "s1" }, rolls: [] }, doc);
    assert.equal(embed.fields.at(-1).value, "1. Unknown (HdDj)");
});
