/**
 * Night City Messenger (module id `night-city-messenger`, target v2.5.2) card handlers
 * for the Cyberpunk RED parser.
 *
 * NCM 2.5.x posts one card family, the "Esper readout": a root `div.ncm-cc` (optional tone class
 * ncm-cc--ok / --fail / --gm / --ice / --mal) with a record line whose `.ncm-cc__kind` names the card.
 * Because the root class is shared, handlers key on module flags where NCM sets them and otherwise
 * on the root `ncm-cc` + the kind label (or a card-specific element).
 *
 *   Shared message     templates/chat/message-card.hbs        flags.type === 'shared-message'   (public)
 *   Skill check        templates/chat/hack-result.hbs         flags.type === 'skill-check'      (roll mode)
 *   Black ICE          templates/chat/ice-retaliation.hbs     .ncm-cc--ice / .ncm-cc__ice        (public)
 *   Malware analysis   templates/chat/malware-analysis.hbs    kind "Malware analysis"           (GM whisper)
 *   Network notice     templates/chat/network-broadcast.hbs   kind "Network notice"             (whisper to recipients + GMs)
 *   NET action         NetResolve.postNetActionCard           kind "NET action"                 (GM whisper)
 *   Unread mail nudge  MessagesTab._nudge                     kind "Unread mail"                (whisper to the player)
 *   Emergency / backup EmergencyService                       kind "Emergency call" etc.        (roll mode)
 *   Notices            helpers.whisperCardHtml                .ncm-cc with .ncm-cc__line rows   (GM / owner whispers)
 *   Access point       AccessPoints.postAccessCard            .ncm-ap-card / flags.access       (public or whisper)
 *   Data leak          TerminalViewerApp._doExfilLeak         .ncm-leak-card                    (public)
 *   Runner delivery    TerminalService._deliverToRunner       <b>NCM backdoor:</b>/<b>NCM keylog:</b> (whisper) CREDENTIALS REDACTED
 *   GM alerts          <b>NCM resident:|payload:|trace:</b>   plain whispers                    (GM whisper) credentials scrubbed
 *
 * Privacy:
 *  - ICE-encrypted text blocks (`.ncm-encrypted-text-block`) are never forwarded (lock marker instead),
 *    including in plain chat text (htmlTransforms).
 *  - Shared-message people rows are read from their visible text only (name + address); the
 *    data-ncm-* attributes are never read, so a masked anonymous sender stays the alias.
 *  - Backdoor / keylog usernames and passwords are never forwarded.
 */
import { isGmOnly, SUPPRESS } from "./util.mjs";

const MOD = "night-city-messenger";
const BRAND = "Night City Messenger";

const COLORS = {
    cyan: 0x19f3f7,
    ok: 0x34d399,
    fail: 0xff3b5c,
    gm: 0xf0c55b,
    mal: 0xa78bfa,
    leak: 0xff5252,
};

const LIMITS = { title: 256, fieldName: 256, fieldValue: 1024, fields: 25, footer: 2048, author: 256 };
const REDACTED = "[redacted]";

// ─── Helpers (local on purpose: other cpr/ files are written concurrently) ───

function ncmFlags(message) {
    const f = message?.flags?.[MOD];
    return f && typeof f === "object" ? f : null;
}

/** Top-level element of `doc` carrying `cls`. */
function cardRoot(doc, cls) {
    if (!doc?.children) return null;
    for (const el of doc.children) {
        if (el.classList?.contains(cls)) return el;
    }
    return null;
}

function text(el) {
    return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Text of `el` without the given child selector(s). */
function textWithout(el, selector) {
    if (!el) return "";
    const c = el.cloneNode(true);
    c.querySelectorAll(selector).forEach(x => x.remove());
    return text(c);
}

function escapeHTML(str) {
    return String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Decode one layer of HTML entities (for double-escaped template input). */
function decodeEntities(str) {
    const s = String(str ?? "");
    if (!/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(s)) return s;
    const t = document.createElement("textarea");
    t.innerHTML = s;
    return t.value;
}

function clip(str, max) {
    const s = String(str ?? "");
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function field(name, value, inline = true) {
    const v = String(value ?? "").trim();
    const n = String(name ?? "").trim();
    if (!v || !n) return null;
    return { name: clip(n, LIMITS.fieldName), value: clip(v, LIMITS.fieldValue), inline };
}

function footerText(feature, ...extra) {
    return clip([`${BRAND} · ${feature}`, ...extra.filter(Boolean)].join(" · "), LIMITS.footer);
}

function whisperIds(message) {
    return (Array.isArray(message?.whisper) ? message.whisper : []).map(id => id?.id ?? id).filter(Boolean);
}

/** "Whispered to GM" / "Whispered" / "" from the message's whisper list. */
function whisperNote(message) {
    const ids = whisperIds(message);
    if (!ids.length) return "";
    try {
        const users = ids.map(id => game.users?.get?.(id)).filter(Boolean);
        if (users.length === ids.length && users.every(u => u.isGM)) return "Whispered to GM";
    } catch (e) { /* no game.users */ }
    return "Whispered";
}

/** Names of the non-GM whisper recipients (players), or []. */
function playerRecipients(message) {
    const out = [];
    try {
        for (const id of whisperIds(message)) {
            const u = game.users?.get?.(id);
            if (u && !u.isGM && u.name) out.push(u.name);
        }
    } catch (e) { /* no game.users */ }
    return out;
}

function toneColor(card) {
    const cl = card?.classList;
    if (!cl) return COLORS.cyan;
    if (cl.contains("ncm-cc--ok")) return COLORS.ok;
    if (cl.contains("ncm-cc--fail") || cl.contains("ncm-cc--ice")) return COLORS.fail;
    if (cl.contains("ncm-cc--gm")) return COLORS.gm;
    if (cl.contains("ncm-cc--mal")) return COLORS.mal;
    return COLORS.cyan;
}

function buildEmbed({ title, description, color, fields, footer, author }) {
    const embed = {};
    if (title) embed.title = clip(title, LIMITS.title);
    if (description) embed.description = description;
    if (color !== undefined) embed.color = color;
    const f = (fields ?? []).filter(Boolean).slice(0, LIMITS.fields);
    if (f.length) embed.fields = f;
    if (footer) embed.footer = { text: footer };
    if (author) embed.author = { name: clip(author, LIMITS.author) };
    return embed;
}

function lockMarker(label) {
    const p = document.createElement("p");
    p.innerHTML = `🔒 <b>[${escapeHTML(label || "ICE-ENCRYPTED")}]</b> <i>encrypted content</i>`;
    return p;
}

/**
 * Replace every ICE-encrypted block with a lock marker and strip interactive chrome.
 * Mutates `root` in place; only module-specific selectors are touched.
 */
function redactEncrypted(root) {
    if (!root?.querySelectorAll) return root;
    root.querySelectorAll(".ncm-encrypted-text-block").forEach(el => {
        el.replaceWith(lockMarker((el.getAttribute("data-label") || "").trim() || "ICE-ENCRYPTED"));
    });
    root.querySelectorAll(".ncm-encrypted-block--locked").forEach(el => {
        el.replaceWith(lockMarker(text(el.querySelector(".ncm-encrypted-block__label")) || "ICE-ENCRYPTED BLOCK"));
    });
    root.querySelectorAll(".ncm-encrypted-block__overlay, .ncm-encrypted-block__decrypt-btn, .ncm-cc__slot, .ncm-cc__act, .ncm-ap-card__open, [data-action^='ncm-'], [data-action='decrypt-block']")
        .forEach(el => el.remove());
    return root;
}

// ─── Credentials ────────────────────────────────────────────────────────────

const RUNNER_PREFIX = /^NCM (backdoor|keylog|resident|payload|trace):$/i;

/** The leading `<b>NCM xxx:</b>` of a plain NCM whisper, or null. */
function ncmPrefix(root) {
    if (!root?.childNodes) return null;
    for (const n of root.childNodes) {
        if (n.nodeType === 3 && !n.textContent.trim()) continue;
        if (n.nodeType === 1 && (n.tagName === "B" || n.tagName === "STRONG")) {
            const m = text(n).match(RUNNER_PREFIX);
            return m ? { kind: m[1].toLowerCase(), el: n } : null;
        }
        return null;
    }
    return null;
}

/** Text after the prefix element (the rest of the message, as plain text). */
function textAfter(root, el) {
    let out = "";
    let seen = false;
    for (const n of root.childNodes) {
        if (n === el) { seen = true; continue; }
        if (seen) out += n.textContent;
    }
    return out.replace(/\s+/g, " ").trim();
}

/** Facts of a backdoor delivery without the credentials. */
function parseBackdoor(root, el) {
    // account <b>USER</b> / <b>PASS</b> on TERM (expires…). Reach it via …
    // Read only the text after the password element, so nothing of USER/PASS can be captured.
    const bold = [...root.childNodes].filter(n => n.nodeType === 1 && (n.tagName === "B" || n.tagName === "STRONG"));
    const pass = bold.length >= 3 ? bold[2] : null;
    let t = "";
    if (pass) {
        let seen = false;
        for (const n of root.childNodes) {
            if (n === pass) { seen = true; continue; }
            if (seen) t += n.textContent;
        }
        t = t.replace(/\s+/g, " ").trim();
    }
    const m = t.match(/^on (.*) \(([^()]*)\)\.\s*Reach it/i);
    return { terminal: m?.[1]?.trim() || "", expiry: m?.[2]?.trim() || "" };
}

/** Facts of a keylog capture without the account name. */
function parseKeylog(root, el) {
    const t = textAfter(root, el);   // KEYLOG // TERM: WHO logged into "USER". Type USER at …
    const m = t.match(/KEYLOG \/\/ (.+?): (.+?) logged into\b/i);
    return { terminal: m?.[1]?.trim() || "", who: m?.[2]?.trim() || "" };
}

/** Credential phrases NCM writes into its alert/report text (resident, payload, program-run whispers). */
const CREDENTIAL_PATTERNS = [
    /(forged backdoor(?: account)?\s+)"[^"]*"/gi,     // forged backdoor "user" / forged backdoor account "user"
    /(captured login\s+)"[^"]*"/gi,                    // keylog resident report
    /(backdoor account\s+)"[^"]*"/gi,                  // expired-backdoor notice (not the label `"backdoor account"`)
];

function scrubString(s) {
    let out = String(s ?? "");
    for (const re of CREDENTIAL_PATTERNS) out = out.replace(re, `$1"${REDACTED}"`);
    return out;
}

/** Scrub credential phrases in every text node of `root`. */
function scrubTextNodes(root) {
    if (!root || typeof document === "undefined") return;
    const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
        const s = scrubString(n.textContent);
        if (s !== n.textContent) n.textContent = s;
    }
}

/** Rewrite a backdoor/keylog delivery in place so no credential survives (used by htmlTransforms). */
function redactRunnerDelivery(root) {
    const pre = ncmPrefix(root);
    if (!pre) return false;
    if (pre.kind === "backdoor") {
        const f = parseBackdoor(root, pre.el);
        root.innerHTML = `<b>NCM backdoor:</b> backdoor account delivered${f.terminal ? ` on ${escapeHTML(f.terminal)}` : ""}${f.expiry ? ` (${escapeHTML(f.expiry)})` : ""}. <i>Credentials withheld.</i>`;
        return true;
    }
    if (pre.kind === "keylog") {
        const f = parseKeylog(root, pre.el);
        root.innerHTML = `<b>NCM keylog:</b> login captured${f.terminal ? ` on ${escapeHTML(f.terminal)}` : ""}${f.who ? ` (${escapeHTML(f.who)})` : ""}. <i>Account name withheld.</i>`;
        return true;
    }
    return false;
}

// ─── Readout parsing ────────────────────────────────────────────────────────

/** `.ncm-cc` root whose kind label matches. */
function readoutRoot(doc) {
    return cardRoot(doc, "ncm-cc");
}

function kindOf(card) {
    return text(card?.querySelector(":scope > .ncm-cc__rec .ncm-cc__kind"));
}

function kindIs(doc, ...names) {
    const card = readoutRoot(doc);
    if (!card) return null;
    const k = kindOf(card).toLowerCase();
    return names.some(n => (n instanceof RegExp ? n.test(k) : k === n)) ? card : null;
}

/** Everything a readout card shows, as plain values. */
function readReadout(card) {
    const rec = card.querySelector(":scope > .ncm-cc__rec");
    const hero = card.querySelector(":scope > .ncm-cc__hero");
    const numEl = hero?.querySelector(".ncm-cc__num");
    const verdictEl = hero?.querySelector(".ncm-cc__verdict");
    const subjEl = hero?.querySelector(".ncm-cc__subject");
    return {
        kind: text(rec?.querySelector(".ncm-cc__kind")),
        time: text(rec?.querySelector(".ncm-cc__time")),
        subs: [...(rec?.querySelectorAll(".ncm-cc__sub > span") ?? [])].map(text).filter(Boolean),
        num: textWithout(numEl, "small"),
        of: text(numEl?.querySelector("small")).replace(/^\/\s*/, ""),
        verdict: textWithout(verdictEl, "span"),
        verdictSub: text(verdictEl?.querySelector("span")),
        subject: textWithout(subjEl, "small"),
        subjectSub: text(subjEl?.querySelector("small")),
        heroText: text(hero?.querySelector(".ncm-cc__text")),
        ro: [...card.querySelectorAll(":scope > .ncm-cc__ro > div")].map(d => [text(d.querySelector(".ncm-cc__k")), text(d.querySelector(".ncm-cc__v"))]),
        lines: [...card.querySelectorAll(":scope > .ncm-cc__line")].map(l => {
            const c = l.cloneNode(true);
            redactEncrypted(c);
            scrubTextNodes(c);
            return c.innerHTML.trim();
        }).filter(Boolean),
        flags: [...card.querySelectorAll(":scope > .ncm-cc__flag")].map(text).filter(Boolean),
    };
}

function roFields(r) {
    return r.ro.map(([k, v]) => field(k, v));
}

// ─── Shared message ─────────────────────────────────────────────────────────

const TEXT_OPEN = '<div class="ncm-cc__text">';

/**
 * Head + tail of the shared-message body as HTML strings, cut from the stored content string so the
 * folded tail is reassembled with the head before parsing (the fold can split a block in two).
 */
function rawBodyParts(content) {
    const s = String(content ?? "");
    const h0 = s.indexOf(TEXT_OPEN);
    if (h0 < 0) return null;
    const fold = s.indexOf('<details class="ncm-cc__fold"', h0);
    if (fold >= 0) {
        const headEnd = s.lastIndexOf("</div>", fold);
        const sumEnd = s.indexOf("</summary>", fold);
        const t0 = sumEnd >= 0 ? s.indexOf(TEXT_OPEN, sumEnd) : -1;
        const detEnd = s.lastIndexOf("</details>");
        const tailEnd = detEnd >= 0 ? s.lastIndexOf("</div>", detEnd) : -1;
        if (headEnd < h0 || t0 < 0 || tailEnd < t0) return null;
        return { head: s.slice(h0 + TEXT_OPEN.length, headEnd), tail: s.slice(t0 + TEXT_OPEN.length, tailEnd) };
    }
    const flag = s.indexOf('<div class="ncm-cc__flag">', h0);
    const end = flag >= 0 ? s.lastIndexOf("</div>", flag) : s.lastIndexOf("</div>", s.lastIndexOf("</div>") - 1);
    if (end < h0) return null;
    return { head: s.slice(h0 + TEXT_OPEN.length, end), tail: "" };
}

/** Whether a body fragment ends while still inside an encrypted block (the fold cut through it). */
function endsInsideEncrypted(headHtml) {
    const d = document.createElement("div");
    d.innerHTML = headHtml;
    let last = d.lastChild;
    while (last && last.nodeType === 3 && !last.textContent.trim()) last = last.previousSibling;
    return !!(last?.nodeType === 1 && last.classList?.contains("ncm-encrypted-text-block"));
}

/** The whole shared body (head + folded tail), redacted, as HTML for the embed description. */
function sharedBodyHTML(message, card) {
    let head, tail;
    const parts = rawBodyParts(message?.content);
    if (parts) ({ head, tail } = parts);
    else {
        head = card.querySelector(":scope > .ncm-cc__text")?.innerHTML ?? "";
        tail = card.querySelector(":scope > details.ncm-cc__fold .ncm-cc__text")?.innerHTML ?? "";
    }
    const SEAM = "ncm-f2d-seam";
    const box = document.createElement("div");
    box.innerHTML = `${head}${tail ? `<!--${SEAM}-->${tail}` : ""}`;
    if (tail && endsInsideEncrypted(head)) {
        // The fold cut inside an encrypted block. Only if the reassembled DOM keeps the seam inside the
        // block is the tail's start known to be encrypted; otherwise (content re-serialised) withhold the tail.
        const seam = [...box.childNodes].find(n => n.nodeType === 8 && n.data === SEAM)
            ?? (() => { const w = document.createTreeWalker(box, 128); while (w.nextNode()) if (w.currentNode.data === SEAM) return w.currentNode; return null; })();
        if (seam && !seam.parentElement?.closest(".ncm-encrypted-text-block")) {
            const range = document.createRange();
            range.setStartAfter(seam);
            range.setEndAfter(box.lastChild);
            range.deleteContents();
            seam.after(lockMarker("ICE-ENCRYPTED"));
        } else if (!seam) {
            box.innerHTML = head;
            box.append(lockMarker("ICE-ENCRYPTED"));
        }
    }
    box.querySelectorAll("summary, button, script, style, iframe, input, select, textarea").forEach(el => el.remove());
    redactEncrypted(box);
    // drop the seam comment
    const w = document.createTreeWalker(box, 128);
    const comments = [];
    while (w.nextNode()) comments.push(w.currentNode);
    comments.forEach(c => c.remove());
    return box.innerHTML.trim();
}

/** Visible name + address of a people row. Never reads data-* attributes. */
function personOf(row) {
    if (!row) return { name: "", addr: "" };
    return { name: text(row.querySelector(".ncm-cc__n")), addr: text(row.querySelector(".ncm-cc__a")) };
}

function personLine(p) {
    if (!p.name && !p.addr) return "Unknown";
    return p.addr ? `${p.name || p.addr}\n\`${p.addr}\`` : p.name;
}

async function buildSharedMessage(message, doc) {
    const card = readoutRoot(doc);
    if (!card || !card.querySelector(":scope > .ncm-cc__who, :scope > .ncm-cc__text")) return [];
    const rec = card.querySelector(":scope > .ncm-cc__rec");
    const subs = [...(rec?.querySelectorAll(".ncm-cc__sub > span") ?? [])].map(text).filter(Boolean);
    const viaSpan = subs.find(s => /^via\s/i.test(s));
    const via = viaSpan ? viaSpan.replace(/^via\s+/i, "") : "";
    const network = subs.filter(s => s !== viaSpan).join(" · ");
    const time = text(rec?.querySelector(".ncm-cc__time"));
    const rows = [...card.querySelectorAll(":scope > .ncm-cc__who > .ncm-cc__p")];
    const rowByKey = (k) => rows.find(r => text(r.querySelector(".ncm-cc__k")).toLowerCase() === k);
    const from = personOf(rowByKey("from") ?? rows[0]);
    const to = personOf(rowByKey("to") ?? rows[1]);
    const subject = text(card.querySelector(":scope > .ncm-cc__hero .ncm-cc__subject")) || "(no subject)";
    const priority = text(card.querySelector(":scope > .ncm-cc__flag"));
    const viaGM = card.classList.contains("ncm-cc--gm");

    return [buildEmbed({
        author: `${from.name || from.addr || "Unknown"} → ${to.name || to.addr || "Unknown"}`,
        title: `✉️ ${escapeHTML(subject)}`,
        description: sharedBodyHTML(message, card),
        color: viaGM ? COLORS.gm : COLORS.cyan,
        fields: [
            field("From", personLine(from)),
            field("To", personLine(to)),
            priority ? field("Priority", `⚠️ ${priority.toUpperCase()}`) : null,
            field("Shared by", viaGM && !via ? "GM" : via),
        ],
        footer: footerText("Shared Message", network, time),
    })];
}

// ─── Other readout cards ────────────────────────────────────────────────────

async function buildSkillCheck(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    const flags = ncmFlags(message);
    const ok = card.classList.contains("ncm-cc--ok") || (!card.classList.contains("ncm-cc--fail") && !!flags?.result?.success);
    const [actorName, network] = r.subs;
    const verdict = r.verdict || (ok ? "Passed" : "Failed");
    const [skill, ...ctx] = r.verdictSub.split(", ");
    const lines = [];
    if (actorName) lines.push(`<b>${escapeHTML(actorName)}</b> rolls ${escapeHTML(skill || flags?.skillName || "a skill")}`);
    if (ctx.length) lines.push(`<i>${escapeHTML(ctx.join(", "))}</i>`);
    r.flags.forEach(f => lines.push(`<b>${escapeHTML(f.toUpperCase())}</b>`));
    const total = r.num || (flags?.result?.total ?? "");
    const dv = r.of || (flags?.result?.dc ?? "");
    return [buildEmbed({
        title: `${ok ? "✅" : "❌"} ${escapeHTML(skill || flags?.skillName || "Skill check")}: ${escapeHTML(verdict)}`,
        description: lines.join("<br>"),
        color: ok ? COLORS.ok : COLORS.fail,
        fields: [
            String(total) !== "" ? field("Total vs DV", `**${total}** vs DV **${dv || "?"}**`, false) : null,
            ...r.ro.map(([k, v]) => field(k === "1d10" ? "🎲 1d10" : k, k === "1d10" ? `\`${v}\`` : v)),
        ],
        footer: footerText("Skill Check", network, r.time, whisperNote(message)),
    })];
}

async function buildIce(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    const iceName = text(card.querySelector(":scope > .ncm-cc__ice .ncm-cc__n")) || message?.alias || "Black ICE";
    const iceClass = text(card.querySelector(":scope > .ncm-cc__ice .ncm-cc__cls"));
    const target = r.verdict.replace(/^damage to\s*/i, "");
    return [buildEmbed({
        title: `☠️ Black ICE: ${escapeHTML(iceName)}`,
        description: `<b>${escapeHTML(target || "Someone")}</b> takes <b>${escapeHTML(r.num || "?")}</b> damage!`,
        color: COLORS.fail,
        fields: [
            field("Roll", r.verdictSub ? `\`${r.verdictSub}\`` : ""),
            ...roFields(r),
            field("ICE", iceClass),
        ],
        footer: footerText("Black ICE", ...r.subs, r.time, whisperNote(message)),
    })];
}

async function buildMalware(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    return [buildEmbed({
        title: `🦠 Malware analysis: ${escapeHTML(r.subject || "Nothing found")}`,
        description: escapeHTML(r.subjectSub),
        color: COLORS.mal,
        fields: roFields(r),
        footer: footerText("Malware Analysis", ...r.subs.slice(1), r.time, whisperNote(message)),
    })];
}

async function buildBroadcast(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    const label = r.subs[0] || "ALL NETWORKS";
    // NetworksTab escapes the text twice (encodeHTML + {{ }}): undo one layer.
    const body = decodeEntities(r.heroText);
    return [buildEmbed({
        title: `📢 Network notice: ${escapeHTML(label)}`,
        description: body ? escapeHTML(body) : "",
        color: COLORS.cyan,
        footer: footerText("Network Notice", label, r.time),
    })];
}

async function buildNetAction(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    const ok = card.classList.contains("ncm-cc--ok");
    const roll = r.num ? `**${r.num}** vs DV **${r.of || "?"}**` : (r.of ? `vs ${r.of}` : "");
    return [buildEmbed({
        title: `${ok ? "✅" : "❌"} NET action: ${escapeHTML(r.verdict || (ok ? "Passed" : "Failed"))}`,
        description: [r.verdictSub ? `<b>${escapeHTML(r.verdictSub)}</b>` : "", escapeHTML(r.subs.join(" · "))].filter(Boolean).join("<br>"),
        color: ok ? COLORS.ok : COLORS.fail,
        fields: [field("Roll", roll)],
        footer: footerText("NET Action", r.time, whisperNote(message)),
    })];
}

async function buildUnreadMail(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    return [buildEmbed({
        title: "✉️ Unread mail",
        description: r.lines.join("<br>"),
        color: COLORS.gm,
        footer: footerText("Mail", r.time, whisperNote(message)),
    })];
}

async function buildEmergency(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    const trauma = /trauma|emergency/i.test(r.kind);
    let title, description;
    if (r.subject) {
        title = `${trauma ? "🚑" : "🛡️"} ${escapeHTML(r.subject)}`;
        description = escapeHTML(r.subjectSub);
    } else {
        title = `${trauma ? "🚑" : "🛡️"} ${escapeHTML(r.kind)}: ${escapeHTML(r.verdict)}`;
        description = [r.subs[0] ? `<b>${escapeHTML(r.subs[0])}</b>` : "", escapeHTML(r.verdictSub)].filter(Boolean).join(": ");
    }
    return [buildEmbed({
        title,
        description,
        color: toneColor(card),
        fields: [
            r.num ? field("Result", `**${r.num}**${r.of ? ` / ${r.of}` : ""}`) : null,
            ...roFields(r),
        ],
        footer: footerText(trauma ? "Trauma Team" : "Backup", ...r.subs.slice(1), r.time, whisperNote(message)),
    })];
}

function noticeFeature(title, alias) {
    const t = title.toLowerCase();
    if (/^(phone|special number|trace result)$/.test(t)) return "Phone";
    if (/^scheduled message/.test(t)) return "Scheduling";
    if (/priced$/.test(t)) return "Market";
    if (/^encoding took time/.test(t) || /encoder$/i.test(alias || "")) return "Encoder";
    if (/^network program fired|^quest/.test(t)) return "Network";
    return "Trace & Security";
}

async function buildNotice(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    return [buildEmbed({
        title: escapeHTML(r.kind || "Notice"),
        description: r.lines.join("<br>"),
        color: toneColor(card),
        footer: footerText(noticeFeature(r.kind, message?.alias || message?.speaker?.alias), r.time, whisperNote(message)),
    })];
}

/** Any other `.ncm-cc` card (future kinds): kind, hero, readout cells, lines. */
async function buildGenericReadout(message, doc) {
    const card = readoutRoot(doc);
    if (!card) return [];
    const r = readReadout(card);
    const head = r.subject || r.verdict || "";
    const desc = [r.subjectSub, r.verdictSub, r.heroText].filter(Boolean).map(escapeHTML);
    return [buildEmbed({
        title: `${escapeHTML(r.kind || "Night City Messenger")}${head ? `: ${escapeHTML(head)}` : ""}`,
        description: [...desc, ...r.lines].join("<br>"),
        color: toneColor(card),
        fields: [r.num ? field("Result", `**${r.num}**${r.of ? ` / ${r.of}` : ""}`) : null, ...roFields(r)],
        footer: footerText(r.kind || "Card", ...r.subs, r.time, whisperNote(message)),
    })];
}

// ─── Non-readout cards ──────────────────────────────────────────────────────

const ACCESS_ICONS = { terminal: "💻", shard: "💾", inbox: "📥", message: "✉️", node: "📡", payphone: "☎️" };

async function buildAccessCard(message, doc) {
    const card = cardRoot(doc, "ncm-ap-card");
    if (!card) return [];
    const kindEl = card.querySelector(".ncm-ap-card__k");
    const kicker = text(kindEl?.querySelector("span"));
    const kind = textWithout(kindEl, "span").replace(/^\/\/\s*/, "");
    const flagKind = ncmFlags(message)?.access?.kind;
    const name = text(card.querySelector(".ncm-ap-card__t")) || kind || "Access point";
    const sub = text(card.querySelector(".ncm-ap-card__s"));
    const tags = [...card.querySelectorAll(".ncm-ap-card__tag")].map(text).filter(Boolean);
    let color = COLORS.cyan;
    const m = (card.getAttribute("style") || "").match(/--h-p:\s*#([0-9a-f]{6})/i);
    if (m) color = parseInt(m[1], 16);
    return [buildEmbed({
        title: `${ACCESS_ICONS[flagKind || kind] || "🚪"} ${escapeHTML(name)}`,
        description: escapeHTML(sub),
        color,
        fields: [field("Type", kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : ""), field("Tags", tags.join(" · "))],
        footer: footerText(kicker ? kicker.charAt(0).toUpperCase() + kicker.slice(1) : "Access Point", whisperNote(message)),
    })];
}

async function buildLeak(message, doc) {
    const card = cardRoot(doc, "ncm-leak-card");
    if (!card) return [];
    // First div: "<em>subject</em> — dumped to the open Net from <b>terminal</b>."
    // The second div is a tag-stripped slice of the raw file body: it can carry the text of encrypted
    // blocks or credential entries that can no longer be told apart, so it is not forwarded.
    const line = [...card.children].find(el => el.tagName === "DIV");
    const c = line ? line.cloneNode(true) : null;
    if (c) { redactEncrypted(c); scrubTextNodes(c); }
    return [buildEmbed({
        title: "📡 DATA LEAK",
        description: c ? c.innerHTML.trim() : "",
        color: COLORS.leak,
        footer: footerText("Terminal", "NET // LEAK", whisperNote(message)),
    })];
}

async function buildRunnerDelivery(message, doc) {
    const pre = ncmPrefix(doc);
    if (!pre || (pre.kind !== "backdoor" && pre.kind !== "keylog")) return [];
    const players = playerRecipients(message);
    const to = players.length ? players.join(", ") : "the runner";
    if (pre.kind === "backdoor") {
        const f = parseBackdoor(doc, pre.el);
        return [buildEmbed({
            title: "🔑 Backdoor delivered",
            description: `Backdoor account credentials${f.terminal ? ` for <b>${escapeHTML(f.terminal)}</b>` : ""} were delivered to <b>${escapeHTML(to)}</b>.<br><i>Credentials withheld.</i>`,
            color: COLORS.mal,
            fields: [field("Expires", f.expiry)],
            footer: footerText("Terminal", whisperNote(message)),
        })];
    }
    const f = parseKeylog(doc, pre.el);
    return [buildEmbed({
        title: "🔑 Keylog capture",
        description: `The keylogger${f.terminal ? ` on <b>${escapeHTML(f.terminal)}</b>` : ""} captured a login${f.who ? ` by <b>${escapeHTML(f.who)}</b>` : ""}; the lead was delivered to <b>${escapeHTML(to)}</b>.<br><i>Account name withheld.</i>`,
        color: COLORS.mal,
        footer: footerText("Terminal", whisperNote(message)),
    })];
}

const ALERT_INFO = {
    resident: { title: "🧬 Resident program", feature: "Terminal" },
    payload: { title: "⚡ Payload", feature: "Programs" },
    trace: { title: "🚨 Trace", feature: "Trace & Security" },
};

async function buildGmAlert(message, doc) {
    const pre = ncmPrefix(doc);
    const info = pre && ALERT_INFO[pre.kind];
    if (!info) return [];
    const body = scrubString(textAfter(doc, pre.el));
    return [buildEmbed({
        title: info.title,
        description: escapeHTML(body),
        color: pre.kind === "trace" ? COLORS.fail : COLORS.mal,
        footer: footerText(info.feature, whisperNote(message)),
    })];
}

// ─── Exports ────────────────────────────────────────────────────────────────

const EMERGENCY_KINDS = ["emergency call", "backup call", "trauma team", "backup"];

export const handlers = [
    {
        id: "night-city-messenger.shared-message",
        test(message, doc) {
            return ncmFlags(message)?.type === "shared-message" || !!kindIs(doc, "shared message");
        },
        build: buildSharedMessage,
    },
    {
        id: "night-city-messenger.skill-check",
        roll: true,
        test(message, doc) {
            return (ncmFlags(message)?.type === "skill-check" && !!readoutRoot(doc)) || !!kindIs(doc, "skill check");
        },
        build: buildSkillCheck,
    },
    {
        id: "night-city-messenger.ice-retaliation",
        roll: true, // BLACK ICE damage dice
        test(message, doc) {
            const card = readoutRoot(doc);
            return !!card && (card.classList.contains("ncm-cc--ice") || !!card.querySelector(":scope > .ncm-cc__ice"));
        },
        build: buildIce,
    },
    {
        id: "night-city-messenger.malware-analysis",
        test(message, doc) { return !!kindIs(doc, "malware analysis"); },
        build: buildMalware,
    },
    {
        id: "night-city-messenger.network-broadcast",
        test(message, doc) { return !!kindIs(doc, "network notice"); },
        build: buildBroadcast,
    },
    {
        id: "night-city-messenger.net-action",
        test(message, doc) { return !!kindIs(doc, "net action"); },
        build: buildNetAction,
    },
    {
        id: "night-city-messenger.unread-mail",
        test(message, doc) { return !!kindIs(doc, "unread mail"); },
        build: buildUnreadMail,
    },
    {
        id: "night-city-messenger.emergency",
        roll: true,
        test(message, doc) {
            const card = kindIs(doc, ...EMERGENCY_KINDS);
            return !!card && !card.querySelector(":scope > .ncm-cc__line");
        },
        build: buildEmergency,
    },
    {
        id: "night-city-messenger.notice",
        test(message, doc) {
            const card = readoutRoot(doc);
            return !!card && !!card.querySelector(":scope > .ncm-cc__line");
        },
        build: buildNotice,
    },
    {
        id: "night-city-messenger.readout",
        test(message, doc) {
            const card = readoutRoot(doc);
            return !!card && !!card.querySelector(":scope > .ncm-cc__rec .ncm-cc__kind");
        },
        build: buildGenericReadout,
    },
    {
        id: "night-city-messenger.access-point",
        test(message, doc) { return !!cardRoot(doc, "ncm-ap-card"); },
        build: buildAccessCard,
    },
    {
        id: "night-city-messenger.data-leak",
        test(message, doc) { return !!cardRoot(doc, "ncm-leak-card"); },
        build: buildLeak,
    },
    {
        id: "night-city-messenger.runner-delivery",
        test(message, doc) {
            const k = ncmPrefix(doc)?.kind;
            return k === "backdoor" || k === "keylog";
        },
        build: buildRunnerDelivery,
    },
    {
        id: "night-city-messenger.gm-alert",
        test(message, doc) {
            const k = ncmPrefix(doc)?.kind;
            return k === "resident" || k === "payload" || k === "trace";
        },
        build: buildGmAlert,
    },
];

// Suppressed, first: any Night City Messenger card the players never see (blind, or whispered to GMs only).
handlers.unshift({
    id: "night-city-messenger.gm-only",
    test(message, doc) {
        if (!isGmOnly(message)) return false;
        return handlers.some((h) => h.id !== "night-city-messenger.gm-only" && (() => {
            try { return !!h.test(message, doc); } catch (e) { return false; }
        })());
    },
    async build() {
        return SUPPRESS;
    },
});

export const htmlTransforms = [
    (root) => {
        redactEncrypted(root);
        redactRunnerDelivery(root);
        scrubTextNodes(root);
    },
];
