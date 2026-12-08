import { MessageParser } from "./generic.mjs";
import { anonEnabled, getThisModuleSetting } from "../helpers/modulesettings.mjs";
import { localizeWithPrefix } from "../helpers/localization.mjs";
import { resolveCard, runHtmlTransforms, handlers as cardHandlers } from "./cpr/registry.mjs";

/**
 * Message parser for the Cyberpunk RED system (system id "cyberpunk-red-core").
 *
 * Cyberpunk RED never attaches Roll objects to its chat messages (all dice results are baked into the
 * rendered roll card HTML), so every card is recognised from its DOM by the handlers collected in
 * ./cpr/registry.mjs (Cyberpunk RED system cards plus the cards of companion modules).
 */
export class MessageParserCPR extends MessageParser {

    constructor() {
        super();
        // CPR has no language list on the actor: languages are skills named "Language (X)".
        // _polyglotize is overridden below, so this path is never used to read languages.
        this._polyglotPath = "system.languages";
        this._genericRolls = false;
        /** Id of the handler that claimed the last message passed to _getSystemSpecificCards (null if none). */
        this.lastResolvedHandler = null;
        /** Whether the last message passed to _getSystemSpecificCards was suppressed (for the test harness). */
        this.lastSuppressed = false;
        /** Messages (the objects passed to parseMessage) a card handler suppressed. Per-object, so concurrent parses can't mix up. */
        this._suppressedMessages = new WeakSet();
        /** Messages whose card a handler built (they pick their webhook in _selectHook). */
        this._claimedMessages = new WeakSet();
        /** Claimed messages whose card is a dice result (Roll Webhook candidates). */
        this._rollMessages = new WeakSet();
        /** Whether the last resolved card was a roll (for the test harness). */
        this.lastIsRoll = false;
    }

    /**
     * Sync and cheap: does a card handler recognise this message? main.js uses it to skip upstream's
     * "no webhook for this kind of message" early returns, since claimed cards choose their webhook in
     * _selectHook (with the Roll Webhook -> main Webhook fallback).
     */
    claimsMessage(message) {
        try {
            const doc = document.createElement('div');
            doc.innerHTML = message?.content ?? "";
            return cardHandlers.some(handler => {
                try {
                    return Boolean(handler.test(message, doc));
                }
                catch (e) {
                    return false;
                }
            });
        }
        catch (e) {
            return false;
        }
    }

    /**
     * Claimed cards: a roll goes to the Roll Webhook when "Send Cyberpunk RED rolls to the Roll Webhook" is on
     * and a Roll Webhook URL is set; every other claimed card (and every roll when it's off or the Roll Webhook
     * is blank) goes to the main Webhook. Threaded Scenes apply exactly as upstream. Unclaimed messages keep
     * upstream's choice.
     */
    _selectHook(message) {
        if (message && typeof message === "object" && this._claimedMessages.has(message)) {
            const rollURL = getThisModuleSetting("rollWebHookURL");
            const toRoll = this._rollMessages.has(message)
                && getThisModuleSetting("cprRollsToRollWebhook") !== false
                && typeof rollURL === "string" && rollURL.trim() !== "";
            return toRoll ? this._rollHook(message.author) : this._mainHook(message.author);
        }
        return super._selectHook(message);
    }

    /**
     * Same as upstream, except that a message suppressed by a card handler yields an empty request list:
     * tryPOST then posts nothing, and an edit leaves any Discord message posted earlier untouched.
     */
    async parseMessage(message, edit = false) {
        let requests;
        try {
            requests = await super.parseMessage(message, edit);
        }
        finally {
            if (message && typeof message === "object") {
                this._claimedMessages.delete(message);
                this._rollMessages.delete(message);
            }
        }
        if (message && typeof message === "object" && this._suppressedMessages.has(message)) {
            this._suppressedMessages.delete(message);
            return [];
        }
        return requests;
    }

    async _getRequestParams(message, msgText, embeds, editMode = false) {
        if (message && typeof message === "object" && this._suppressedMessages.has(message)) {
            return []; // skip building requests (and the edit-length warning) for suppressed messages
        }
        return super._getRequestParams(message, msgText, embeds, editMode);
    }

    async _getSystemSpecificCards(message) {
        this.lastResolvedHandler = null;
        this.lastSuppressed = false;
        this.lastIsRoll = false;
        let resolution;
        try {
            const doc = document.createElement('div');
            doc.innerHTML = message?.content ?? "";
            resolution = await resolveCard(message, doc, this);
        }
        catch (e) {
            console.warn(localizeWithPrefix("foundrytodiscord.logs.cprRegistryFailed", { error: e?.message ?? e }), e);
            return [];
        }
        this.lastResolvedHandler = resolution?.handlerId ?? null;
        if (resolution?.suppressed) {
            this.lastSuppressed = true;
            if (message && typeof message === "object") {
                this._suppressedMessages.add(message);
            }
            return [];
        }
        const embeds = resolution?.embeds ?? [];
        if (embeds.length > 0) {
            this._anonymizeEmbedExtras(embeds, message);
            this.lastIsRoll = !!resolution.isRoll;
            if (message && typeof message === "object") {
                this._claimedMessages.add(message);
                if (resolution.isRoll) {
                    this._rollMessages.add(message);
                }
            }
        }
        return embeds;
    }

    /**
     * generic.mjs anonymises embed titles and descriptions only; do the same for fields, footer and author
     * so a hidden speaker's name can't leak through them.
     */
    _anonymizeEmbedExtras(embeds, message) {
        try {
            if (!anonEnabled()) {
                return;
            }
            const anon = (text) => (typeof text === "string" && text !== "" ? this._anonymizeText(text, message) : text);
            for (const embed of embeds) {
                if (Array.isArray(embed.fields)) {
                    for (const field of embed.fields) {
                        field.name = anon(field.name);
                        field.value = anon(field.value);
                    }
                }
                if (embed.footer && typeof embed.footer === "object") {
                    embed.footer.text = anon(embed.footer.text);
                }
                if (embed.author && typeof embed.author === "object") {
                    embed.author.name = anon(embed.author.name);
                }
            }
        }
        catch (e) {
            console.warn(localizeWithPrefix("foundrytodiscord.logs.cprHtmlCleanupFailed", { error: e?.message ?? e }), e);
        }
    }

    _systemHTMLParser(htmlString) {
        const root = document.createElement('div');
        root.innerHTML = htmlString;
        if (!root.hasChildNodes()) {
            return htmlString;
        }
        runHtmlTransforms(root, this);
        this._cprHTMLCleanup(root);
        return root.innerHTML;
    }

    /**
     * Cleanups for Cyberpunk RED markup that reaches formatText without being claimed by a card handler
     * (e.g. a roll card from a future system version, or HTML inside an item description).
     */
    _cprHTMLCleanup(root) {
        try {
            // Icon-only action glyphs (roll damage, apply damage, reverse damage) have no meaning on Discord.
            this._removeElementsBySelector('a[data-action="rollDamage"], a[data-action="applyDamage"], a[data-action="reverseDamage"], .rollcard-subtitle-right:empty', root);
            // Roll card totals: make the number stand out.
            root.querySelectorAll('.d10-number-div span, .d6-number-div span, .generic-number-div span').forEach(span => {
                const text = span.textContent.trim();
                if (text !== "") {
                    span.replaceWith(`**${text}**`);
                }
            });
            // Roll card titles.
            root.querySelectorAll('.chat-rollTitle-stat > .text-semi').forEach(el => {
                const text = el.textContent.trim().replace(/\s+/g, ' ');
                if (text !== "") {
                    const strong = document.createElement('strong');
                    strong.textContent = text;
                    el.replaceChildren(strong);
                }
            });
        }
        catch (e) {
            console.warn(localizeWithPrefix("foundrytodiscord.logs.cprHtmlCleanupFailed", { error: e?.message ?? e }), e);
        }
    }

    /**
     * Polyglot support for Cyberpunk RED. Language knowledge comes from Polyglot's own language provider
     * when it can answer, otherwise from the actor's "Language (X)" skills with a level above 0.
     * Mirrors MessageParser._polyglotize, but can never throw.
     */
    async _polyglotize(message) {
        try {
            let listLanguages = [];
            const includeOnly = getThisModuleSetting("includeOnly");
            if (typeof includeOnly === "string" && includeOnly.trim() !== "") {
                listLanguages.push(...includeOnly.split(",").map(item => item.trim().toLowerCase()));
            }
            const messageLanguage = message.flags?.polyglot?.language;
            const polyglot = game.polyglot;
            if (!messageLanguage || !polyglot) {
                return message.content;
            }
            const languages = new Set();
            if (listLanguages.length === 0) {
                const playerActors = game.actors.filter(a => a.hasPlayerOwner);
                for (const actor of playerActors) {
                    for (const lang of this._getCPRActorLanguages(actor)) {
                        languages.add(lang);
                    }
                }
                if (languages.size === 0) {
                    console.log(localizeWithPrefix("foundrytodiscord.logs.polyglotFailedLanguagePath", { path: "Language skills" }));
                }
            }
            let constructedMessage = "";
            if (getThisModuleSetting("includeLanguage")) {
                const label = polyglot.languages?.[messageLanguage]?.label ?? messageLanguage;
                constructedMessage = `\`Language:\`||\`(${label})\`||\n`;
            }
            const defaultLanguage = polyglot.languageProvider?.defaultLanguage;
            const allUnderstand = (defaultLanguage === messageLanguage && listLanguages.length === 0) || listLanguages.includes(defaultLanguage);
            if (allUnderstand) {
                return message.content;
            }
            const lowerMessageLanguage = String(messageLanguage).toLowerCase();
            const oneUnderstands = (listLanguages.length === 0 && (languages.has(messageLanguage) || languages.has(lowerMessageLanguage))) || listLanguages.includes(lowerMessageLanguage);
            switch (getThisModuleSetting("polyglotShowMode")) {
                case "showOriginal":
                    constructedMessage += oneUnderstands ? message.content : await this._polyglotScrambleMessage(message);
                    break;
                case "showIfOne":
                    constructedMessage += `${await this._polyglotScrambleMessage(message)}\n`;
                    if (oneUnderstands) {
                        constructedMessage += `<hr/>\n||${message.content.trim()}||`;
                    }
                    break;
                case "showAll":
                    constructedMessage += `${await this._polyglotScrambleMessage(message)}\n<hr/>\n||${message.content.trim()}||`;
                    break;
                default:
                    break;
            }
            return constructedMessage;
        }
        catch (e) {
            console.log(localizeWithPrefix("foundrytodiscord.logs.polyglotIntegrationFailed", { error: e }));
            return message.content;
        }
    }

    /**
     * @returns {string[]} language keys known by a CPR actor (never throws).
     */
    _getCPRActorLanguages(actor) {
        const result = new Set();
        try {
            const provider = game.polyglot?.languageProvider;
            if (provider && typeof provider.getUserLanguages === "function") {
                const known = provider.getUserLanguages(actor)?.[0];
                if (known && typeof known[Symbol.iterator] === "function") {
                    for (const lang of known) {
                        result.add(String(lang));
                    }
                }
            }
        }
        catch (e) {
            // Polyglot's provider could not read this actor; fall back to skills.
        }
        try {
            const items = actor?.items ? Array.from(actor.items) : [];
            for (const item of items) {
                if (item?.type !== "skill" || !(Number(item.system?.level) > 0)) {
                    continue;
                }
                const match = /^\s*language\s*\((.+)\)\s*$/i.exec(item.name ?? "");
                if (match) {
                    const name = match[1].trim().toLowerCase();
                    result.add(name);
                    result.add(name.replace(/\s+/g, ""));
                    result.add(name.replace(/\s+/g, "-"));
                }
            }
        }
        catch (e) {
            // Ignore malformed actors.
        }
        return result;
    }
}
