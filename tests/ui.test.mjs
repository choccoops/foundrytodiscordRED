/** Buttons, menus and forms on Foundry V13. Plain Node: node tests/ui.test.mjs. Nothing is sent anywhere. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { document, DOMParser } from "./dom-shim.mjs";

const MAIN = "https://discord.example/api/webhooks/1/main";
const NOTES = "https://discord.example/api/webhooks/3/notes";
const hooks = {};
const settings = {
    webHookURL: MAIN, rollWebHookURL: "", notesWebHookURL: NOTES, inviteURL: "https://foundry.example/", allowPlayerSend: false,
    threadedChatMap: {}, autoPingMap: {}, messageList: {}, clientMessageList: {}, showAuthor: true
};
const sent = [];
class ApplicationV2 { constructor(options = {}) { this.options = options; } render() { this.renders = (this.renders ?? 0) + 1; return this; } }
class DiceTerm {}
class Journal { constructor(pages) { this.pages = new Map(pages.map(p => [p._id, p])); } }
Object.assign(globalThis, {
    document, DOMParser,
    Hooks: { on: (name, fn) => { (hooks[name] ??= []).push(fn); }, once: () => undefined },
    CONST: { KEYBINDING_PRECEDENCE: {}, TOKEN_DISPLAY_MODES: {} },
    CONFIG: { Dice: { rolls: [], terms: {} } },
    ui: { notifications: { info() {}, warn() {}, error() {} } },
    fetch: async (url, init) => {
        sent.push({ url, method: init.method, body: JSON.parse(init.body.get("payload_json")) });
        return { ok: true, status: 200, headers: new Map(), url, json: async () => ({ id: "discord1" }) };
    },
    foundry: {
        applications: { api: { ApplicationV2, HandlebarsApplicationMixin: (Base) => class extends Base {} }, ux: { TextEditor: { implementation: { enrichHTML: async (html) => html } } } },
        dice: { terms: { DiceTerm, Die: DiceTerm, FunctionTerm: DiceTerm, PoolTerm: DiceTerm, OperatorTerm: DiceTerm, NumericTerm: DiceTerm } }
    },
    game: {
        user: { id: "gm", name: "Gamemaster", isGM: true, viewedScene: "", avatar: "gm.png" },
        users: [], scenes: Object.assign(new Map(), { filter: () => [] }), actors: new Map(), messages: new Map(),
        modules: new Map(), system: { id: "cyberpunk-red-core" },
        i18n: { localize: (k) => k, format: (k) => k },
        settings: {
            // Foundry hands out the stored value; writes only count through set().
            get: (_, key) => structuredClone(settings[key]),
            set: async (_, key, value) => { settings[key] = structuredClone(value); }
        }
    }
});

await import("../scripts/helpers/modulesettings.mjs");
const { initOtherHooks, shownPage } = await import("../scripts/hooks.mjs");
await import("../main.js");
await initOtherHooks();
const { ThreadedChatConfig } = await import("../src/forms/threadedchatconfig.mjs");
const { AutoPingConfig } = await import("../src/forms/autopingconfig.mjs");
const controlsOf = (name, app) => { const list = []; hooks[name].forEach(fn => fn(app, list)); return list; };

test("only V13 hooks are registered", () => {
    for (const name of ["getHeaderControlsImagePopout", "getHeaderControlsJournalEntrySheet", "getChatMessageContextOptions"]) assert.ok(hooks[name], name);
    for (const name of ["getImagePopoutHeaderButtons", "getChatLogEntryContext", "getJournalSheetHeaderButtons"]) assert.equal(hooks[name], undefined, name);
});

test("image window: the notes entry shows only with a notes webhook, and sends there", async () => {
    const app = { options: { src: "worlds/x/map.webp" } };
    const [toMain, toNotes] = controlsOf("getHeaderControlsImagePopout", app);
    assert.notEqual(toMain.action, toNotes.action);
    assert.equal(toNotes.visible, true);
    settings.notesWebHookURL = "";
    assert.equal(controlsOf("getHeaderControlsImagePopout", app)[1].visible, false);
    settings.notesWebHookURL = NOTES;
    sent.length = 0;
    await toNotes.onClick();
    assert.ok(sent[0].url.startsWith(NOTES));
    assert.equal(sent[0].body.content, "https://foundry.example/worlds/x/map.webp");
});

test("chat menu: players need permission, only a GM deletes", () => {
    const options = controlsOf("getChatMessageContextOptions", {});
    assert.deepEqual(options.map(o => o.condition()), [true, true, true]);
    game.user.isGM = false;
    assert.deepEqual(options.map(o => o.condition()), [false, false, false]);
    settings.allowPlayerSend = true;
    assert.deepEqual(options.map(o => o.condition()), [true, true, false]);
    settings.allowPlayerSend = false;
    game.user.isGM = true;
});

test("chat menu: deleting in Foundry only forgets that message's link and no other", async () => {
    settings.messageList = { a: { 0: {} }, b: { 0: {} } };
    let deleted = false;
    game.messages.set("a", { id: "a", delete: async () => { deleted = true; } });
    const li = document.createElement("li");
    li.dataset.messageId = "a";
    await controlsOf("getChatMessageContextOptions", {})[2].callback(li);
    assert.ok(deleted);
    assert.deepEqual(Object.keys(settings.messageList), ["b"]);
});

const page = (id, name, text) => ({ _id: id, name, type: "text", text: { content: text } });

test("journal sheet: finds the page on screen",  () => {
    const entry = new Journal([page("p1", "First", "<p>one</p>"), page("p2", "Second", "<p>two</p>")]);
    // V13 keeps the pages by id, in display order.
    const pages = { p2: { _id: "p2" }, p1: { _id: "p1" } };
    assert.equal(shownPage({ document: entry, _pages: pages, pageIndex: 0 }).name, "Second");
    assert.equal(shownPage({ document: entry, _pages: [{ _id: "p1" }], pageIndex: 0 }).name, "First");
    assert.equal(shownPage({ document: entry, pageId: "p1" }).name, "First");
    assert.equal(shownPage({ document: entry, _pages: {}, pageIndex: 0 }), undefined);
});

test("Threaded Scenes window adds and removes a mapping", async () => {
    settings.threadedChatMap = { old: { chatThreadId: "1", rollThreadId: "" } };
    const app = new ThreadedChatConfig();
    app.element = document.createElement("div");
    app.element.innerHTML = `<input name="sceneId" value="s1"><input name="chatThreadId" value=" 11 "><input name="rollThreadId" value="">
        <button class="add-entry">Add</button><button class="delete-entry" data-scene-id-placeholder="old">x</button>`;
    app._onRender();
    await app.element.querySelector(".add-entry").click();
    assert.deepEqual(settings.threadedChatMap.s1, { chatThreadId: "11", rollThreadId: "" });
    await app.element.querySelector(".delete-entry").click();
    assert.deepEqual(Object.keys(settings.threadedChatMap), ["s1"]);
    assert.equal(app.renders, 2);
});

test("Auto-Ping window adds and removes a mapping", async () => {
    settings.autoPingMap = { old: { type: "Role", ID: "1" } };
    const app = new AutoPingConfig();
    app.element = document.createElement("div");
    app.element.innerHTML = `<input name="type" value="User"><input name="keyword" value="rogue"><input name="ID" value="42">
        <button class="add-entry">Add</button><button class="delete-entry" data-keyword-placeholder="old">x</button>`;
    app._onRender();
    await app.element.querySelector(".add-entry").click();
    await app.element.querySelector(".delete-entry").click();
    assert.deepEqual(settings.autoPingMap, { rogue: { type: "User", ID: "42" } });
});

test("a missing invite URL is reported once, not for every message", async () => {
    const { postParse } = await import("../scripts/helpers/parser/messages.mjs");
    const warn = console.warn;
    const warnings = [];
    console.warn = (text) => warnings.push(text);
    try {
        for (const content of ["one", "two", "three"]) await postParse({ content }, { hook: MAIN, params: { content, embeds: [], avatar_url: "" } });
    }
    finally { console.warn = warn; }
    assert.deepEqual(warnings, ["foundrytodiscord.warning.inviteURLNotSet"]);
});

test("login monitor: one client reports a connection, not every client", async () => {
    const { initLoginMonitor } = await import("../scripts/helpers/monitor/loginmonitor.mjs");
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    initLoginMonitor();
    const [connected] = hooks.userConnected;
    Object.assign(settings, { userMonitor: true, serverStatusMessage: false });
    game.world = { title: "Night City", id: "nc" };
    const [gm, ana, bob] = [game.user, { id: "ana", name: "Ana", active: true }, { id: "bob", name: "Bob", active: true }];
    gm.active = true;
    const posts = async (users, activeGM) => {
        sent.length = 0;
        game.users = Object.assign([gm, ana, bob], { activeGM });
        for (const user of users) { game.user = user; await connected(bob, true); }
        game.user = gm;
        return sent.length;
    };
    assert.equal(await posts([gm, ana], gm), 1);
    assert.equal(await posts([ana], null), 1, "the first player stands in when no GM is on");
    assert.equal(await posts([ana], gm), 0);
});
