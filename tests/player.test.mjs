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
    CONST: { KEYBINDING_PRECEDENCE: {}, TOKEN_DISPLAY_MODES: {} },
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
