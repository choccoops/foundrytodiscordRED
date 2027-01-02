/** Picture addresses for Discord: pure functions. Plain Node: node tests/avatar.test.mjs */
import assert from "node:assert/strict";
import { test } from "node:test";
import { document } from "./dom-shim.mjs";
import { avatarSources, avatarURL, cardPictures, firstAvatar, isAvatarImage, isPublicHost, publicBase } from "../scripts/helpers/avatar.mjs";

test("public and private hosts", () => {
    for (const host of ["foundry.example.com", "game.forge-vtt.com", "8.8.8.8", "172.32.0.1", "[2606:4700::1]"]) assert.equal(isPublicHost(host), true, host);
    for (const host of ["localhost", "foo.localhost", "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.9.9", "192.168.1.4", "169.254.1.1", "100.100.1.1", "0.0.0.0", "[::1]", "[fd00::1]", "[fe80::1]", "nas", "pc.local", "", undefined]) assert.equal(isPublicHost(host), false, String(host));
});

test("the public base: Invite URL, else this browser's address, else none", () => {
    const origin = "https://origin.example.com";
    const cases = [
        [{ inviteURL: "https://play.example.com/", origin }, "https://play.example.com/"],
        [{ inviteURL: "https://play.example.com:30000/join", origin }, "https://play.example.com:30000/"],
        [{ inviteURL: "http://", origin }, `${origin}/`],
        [{ inviteURL: "http://", origin: "http://localhost:30000" }, ""],
        [{ inviteURL: "http://192.168.1.5:30000/", origin: "http://127.0.0.1:30000" }, ""],
        [{ inviteURL: "http://localhost:30000/", origin }, `${origin}/`],
        [{ inviteURL: "https://forge-vtt.com/invite/abc", origin: "https://red.forge-vtt.com" }, "https://red.forge-vtt.com/"],
        [{ inviteURL: "http://", origin, routePrefix: "vtt" }, `${origin}/vtt/`],
        [{ inviteURL: "https://play.example.com/", routePrefix: "/vtt/" }, "https://play.example.com/vtt/"],
        [{ inviteURL: "https://play.example.com/vtt/join", routePrefix: "vtt" }, "https://play.example.com/vtt/"],
        [{ inviteURL: undefined, origin: undefined }, ""]
    ];
    for (const [input, expected] of cases) assert.equal(publicBase(input), expected, JSON.stringify(input));
});

test("what Discord can show", () => {
    for (const src of ["a.png", "a.JPG", "a.webp", "a.gif?123", "https://x.example.com/a.jpeg#x"]) assert.equal(isAvatarImage(src), true, src);
    for (const src of ["icons/svg/mystery-man.svg", "a.webm", "a.mp4", "a.avif", "tokens/ganger*.png", "https://x.example.com/png", "", null, undefined]) assert.equal(isAvatarImage(src), false, String(src));
});

test("addresses: absolute as they are, relative from the base, never this machine's", () => {
    const base = "https://play.example.com/vtt/";
    const forge = "https://assets.forge-vtt.com/abc123/V%20(1).webp";
    assert.equal(avatarURL(forge, base), forge);
    assert.equal(avatarURL(forge, ""), forge, "needs no base");
    assert.equal(avatarURL("worlds/red/Tyger Claw #2.png", base), `${base}worlds/red/Tyger%20Claw%20%232.png`);
    assert.equal(avatarURL("/worlds/red/a%20b.png", base), `${base}worlds/red/a%20b.png`);
    for (const src of ["http://localhost:30000/a.png", "http://192.168.0.2/a.png", "data:image/png;base64,AAAA.png", "icons/svg/skull.png", "systems/cyberpunk-red-core/icons/compendium/default/Default_Mook.png"]) assert.equal(avatarURL(src, base), "", src);
    assert.equal(avatarURL("a.png", ""), "");
});

test("the order of pictures", () => {
    const token = { texture: { src: "token.webm" }, actor: { img: "icons/svg/mystery-man.svg", prototypeToken: { texture: { src: "proto.png" } } } };
    const actor = { img: "actor.png", prototypeToken: { texture: { src: "actor-token.png" } } };
    const author = { avatar: "user.png" };
    const pick = (o) => firstAvatar(avatarSources({ source: "portrait", author, ...o }), "https://x.example.com/").split("/").pop();
    assert.equal(pick({ token: { ...token, actor: { ...actor, img: "portrait.png" } }, actor }), "portrait.png");
    assert.equal(pick({ token, actor }), "proto.png", "stock icon and video are passed over");
    assert.equal(pick({ token: { texture: { src: "art.png" }, actor: token.actor }, actor }), "art.png");
    assert.equal(pick({ actor }), "actor.png");
    assert.equal(pick({ character: actor }), "actor.png");
    assert.equal(pick({}), "user.png");
    assert.equal(pick({ source: "token", actor }), "actor-token.png");
    assert.equal(pick({ source: "user", actor }), "user.png");
    assert.equal(pick({ author: { avatar: "icons/svg/mystery-man.svg" } }), "");
});

test("the pictures a card names for its poster", () => {
    globalThis.document = document;
    assert.deepEqual(cardPictures('<div data-discord-avatar="a.png"><img src="b.png"><p>x</p></div>'), ["a.png", "b.png"]);
    for (const html of ['<div><p>x</p><img src="item.png"></div>', '<div><p><img src="item.png"></p></div>', '<img src="post.png">', "<p>a</p><p>b</p>", "text", "", undefined]) assert.deepEqual(cardPictures(html), [], html);
});
