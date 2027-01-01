/**
 * Rebuilds tests/fixtures/system-cards@0.93.json from the source of Cyberpunk RED: its roll classes make the
 * rolls (with the dice fixed), its die class applies `red` / `dmg` / `ab` / `cd`, and its templates draw the cards.
 * Only Foundry's own Roll and Die are stand-ins. Run it for a new RED version, then `npm test`:
 *
 *   node tests/build-red-fixtures.mjs <RED repository> <folder of the handlebars package>
 *
 * Expectations live here too, next to the card they describe.
 */
import { registerHooks, createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const [red, handlebarsDir] = process.argv.slice(2).map(p => resolve(p));
if (!red || !handlebarsDir) {
    console.error("usage: node tests/build-red-fixtures.mjs <RED repository> <handlebars package>");
    process.exit(1);
}
const Handlebars = createRequire(import.meta.url)(handlebarsDir);
const lang = JSON.parse(await readFile(join(red, "src/lang/en.json"), "utf8"));
const localize = (key) => lang[key] ?? String(key);

/* ---------------- stand-ins for Foundry ---------------- */

let queue = []; // the faces the next dice show

class Die {
    static MODIFIERS = { kh: "keep", kl: "keep" };
    constructor({ number = 1, faces = 6, modifiers = [], results = [], options = {} } = {}) {
        Object.assign(this, { number, faces, modifiers, results, options });
    }
    get total() { return this.results.reduce((t, r) => (r.active ? t + (r.count ?? r.result) : t), 0); }
    async roll() {
        if (queue.length === 0) throw new Error("not enough dice given");
        const result = { result: queue.shift(), active: true };
        this.results.push(result);
        return result;
    }
    async evaluate() {
        for (let i = 0; i < this.number; i++) await this.roll();
        await this._evaluateModifiers();
    }
    async _evaluateModifiers() {
        for (const m of this.modifiers) {
            const command = Object.keys(this.constructor.MODIFIERS).sort((a, b) => b.length - a.length).find(k => m.startsWith(k));
            await this[this.constructor.MODIFIERS[command]](m);
        }
    }
    keep(modifier) {
        const high = modifier.startsWith("kh");
        const active = this.results.filter(r => r.active).sort((a, b) => (high ? b.result - a.result : a.result - b.result));
        for (const r of active.slice(Number(modifier.slice(2)) || 1)) Object.assign(r, { active: false, discarded: true });
    }
    getResultLabel(r) { return String(r.result); }
    getResultCSS(r) {
        return ["roll", "die", `d${this.faces}`, r.discarded && "discarded", r.exploded && "exploded", r.result === 1 && "min", r.result === this.faces && "max"].filter(Boolean).join(" ");
    }
    static compareResult(a, op, b) { return { ">=": a >= b, ">": a > b, "<": a < b, "<=": a <= b, "=": a === b }[op]; }
    get expression() { return `${this.number}d${this.faces}${this.modifiers.join("")}`; }
    toJSON() {
        const { options, number, faces, modifiers, results } = this;
        return { class: this.constructor.name, options, evaluated: true, number, faces, modifiers, results };
    }
}
class OperatorTerm { constructor(operator) { this.operator = operator; } get expression() { return ` ${this.operator} `; } toJSON() { return { class: "OperatorTerm", options: {}, evaluated: true, operator: this.operator }; } }
class NumericTerm { constructor(number) { this.number = number; } get expression() { return String(this.number); } toJSON() { return { class: "NumericTerm", options: {}, evaluated: true, number: this.number }; } }

class Roll {
    constructor(formula, data = {}, options = {}) {
        Object.assign(this, { data, options, _evaluated: false });
        this.terms = this.constructor.parse(formula, data);
        this._formula = this.formula; // a plain property in Foundry: RED's autofire damage sets it
    }
    static parse(formula) {
        return [...String(formula).matchAll(/(\d*)d(\d+)([^\s+\-]*)|(\d+)|([+-])/g)].map(([, n, faces, mods, number, op]) => {
            if (op) return new OperatorTerm(op);
            if (number) return new NumericTerm(Number(number));
            return new CONFIG.Dice.terms.d({ number: Number(n || 1), faces: Number(faces), modifiers: [...mods.matchAll(/([A-z]+)([^A-z\s()+\-*/]+)?/g)].map(m => m[0]) });
        });
    }
    static replaceFormulaData(formula) { return formula; }
    get dice() { return this.terms.filter(t => t instanceof Die); }
    get formula() { return this.terms.map(t => t.expression).join(""); }
    get total() {
        let sign = 1;
        return this.terms.reduce((sum, t) => {
            if (t instanceof OperatorTerm) { sign = t.operator === "-" ? -1 : 1; return sum; }
            return sum + sign * (t.total ?? t.number);
        }, 0);
    }
    get result() { return String(this.total); }
    async evaluate() {
        for (const die of this.dice) await die.evaluate();
        if (queue.length > 0) throw new Error("too many dice given");
        this._evaluated = true;
        return this;
    }
    /** Foundry V13's templates/dice/roll.hbs and tooltip.hbs. */
    async render() {
        const parts = this.dice.map(d => `<section class="tooltip-part"><div class="dice"><header class="part-header flexrow"><span class="part-formula">${d.expression}</span><span class="part-total">${d.total}</span></header><ol class="dice-rolls">${d.results.map(r => `<li class="${d.getResultCSS(r)}">${d.getResultLabel(r)}</li>`).join("")}</ol></div></section>`).join("");
        return `<div class="dice-roll" data-action="expandRoll"><div class="dice-result"><div class="dice-formula">${this._formula}</div><div class="dice-tooltip"><div class="wrapper">${parts}</div></div><h4 class="dice-total">${this.total}</h4></div></div>`;
    }
    toJSON() {
        return { class: this.constructor.name, options: this.options, dice: [], formula: this._formula, terms: this.terms.map(t => t.toJSON()), total: this.total, evaluated: true };
    }
}

Number.isNumeric = (n) => n !== undefined && n !== null && n !== "" && !Number.isNaN(Number(n));
const settings = { criticalInitiative: true };
globalThis.CONFIG = { Dice: { terms: {}, rolls: [] } };
globalThis.foundry = { dice: { Roll, terms: { Die, DiceTerm: Die, OperatorTerm, NumericTerm } }, utils: {} };
globalThis.game = { system: { id: "cyberpunk-red-core" }, settings: { get: (_, key) => settings[key] }, i18n: { localize, format: localize } };
globalThis.ftdFixtures = { localize };

/* RED's modules, with the ones that need a running Foundry replaced. */
const STUBS = {
    "cpr-logger.js": "export default { log() {}, warn() {}, error() {}, debug() {}, trace() {} };",
    "cpr-roll-dialog.js": "export const CPRRollDialog = null; export const CPRRoleRollDialog = null;",
    "devMode.js": "export default { migrations: {} };",
    "cpr-systemUtils.js": `export default {
        Localize: (key) => globalThis.ftdFixtures.localize(key),
        slugify: (name) => { const s = name.replace(/[^A-Za-z0-9]/g, ""); return s.charAt(0).toLowerCase() + s.slice(1); },
        getUserTargetedOrSelected: () => [], DisplayMessage() {} };`
};
registerHooks({
    resolve(specifier, context, next) {
        const stub = STUBS[specifier.split("/").at(-1)];
        return stub ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true } : next(specifier, context);
    }
});
const load = (path) => import(pathToFileURL(join(red, "src/modules", path)).href);
CONFIG.Dice.terms.d = (await load("rolls/cpr-die-extended.js")).default;
const R = await load("rolls/cpr-rolls.js");
const CPR = (await load("system/config.js")).default;
const { default: utils } = await import(`data:text/javascript,${encodeURIComponent(STUBS["cpr-systemUtils.js"])}`);

/* RED's template helpers that the chat cards use (system/register-helpers.js). */
Handlebars.registerHelper({
    localize: (key, options) => Object.entries(options.hash).reduce((s, [k, v]) => s.replace(`{${k}}`, v), localize(key)),
    cprCompare: (a, op, b) => ({ "===": a === b, "==": a == b, "!==": a !== b, "<=": a <= b, ">": a > b, "&&": a && b, "||": a || b })[op],
    cprFindConfigValue: (obj, key) => CPR[obj][key],
    cprGetLocalizedlNameKey: (name, type) => { const key = `CPR.global.itemType.${type}.${utils.slugify(name)}`; return key in lang ? key : name; },
    cprGetChangeNameByKey: (actor, category, key) => key,
    cprProgramHasDamageRoll: (program) => !!(program.system.damage?.standard || program.system.damage?.blackIce),
    cprMath: (fn, a, b) => (fn === "sum" ? Number(a) + Number(b) : Number(a) - Number(b)),
    numberFormat: (n, { hash }) => (hash.sign && n >= 0 ? `+${n}` : String(n))
});
const template = async (path) => Handlebars.compile(await readFile(join(red, "src/templates", path), "utf8"));
Handlebars.registerPartial("systems/cyberpunk-red-core/templates/chat/cpr-rollcard-modifiers.hbs", await readFile(join(red, "src/templates/chat/cpr-rollcard-modifiers.hbs"), "utf8"));

/* ---------------- fixtures ---------------- */

const fixtures = [];
const PC = { speaker: { alias: "V", actor: "pc1", scene: "s1", token: "t1" }, author: "player1" };
const NPC = { speaker: { alias: "Tyger Claws Ganger", actor: "npc1", scene: "s1", token: "t2" }, author: "gm" };
const add = (name, message, handler, expect, extra = {}) => fixtures.push({
    name, pipeline: true, ...extra,
    message,
    expect: { handler: handler && `cyberpunk-red-core.${handler}`, embeds: handler ? 1 : 0, ...expect, textExcludes: ["<div", "<span", "<img", "undefined", "NaN", ...(expect.textExcludes ?? [])] }
});

/** What CPRChat.RenderRollCard puts in the message. */
async function card(roll, dice, { who = PC, setup, entity = {}, ...message } = {}) {
    queue = [...dice];
    setup?.(roll);
    if (!(roll instanceof R.CPRTableRoll)) await roll.roll();
    if (roll instanceof R.CPRDeathSaveRoll) roll.saveResult = localize(roll.resultTotal < roll.bodyStat && roll.initialRoll !== 10 ? "CPR.rolls.success" : "CPR.rolls.failed");
    if (roll instanceof R.CPRLuckRoll) roll.saveResult = roll.computeSaveResult();
    roll.criticalCard = roll.wasCritical();
    if (roll instanceof R.CPRInitiative && !roll.calculateCritical) roll.criticalCard = false;
    roll.entityData = { actor: who.speaker.actor, token: who.speaker.token, item: "item1", ...entity };
    roll.diceHTML = await (roll._tableRoll ?? roll).render();
    const draw = await template(roll.rollCard.replace("systems/cyberpunk-red-core/templates/", ""));
    const content = draw(roll, { allowProtoPropertiesByDefault: true, allowProtoMethodsByDefault: true });
    return { content, ...structuredClone(who), rolls: roll._evaluated ? [JSON.parse(JSON.stringify(roll))] : [], ...message };
}
const shot = (Type) => Type.create("Militech Assault Rifle", "REF", 8, "Shoulder Arms", 6, "assaultRifle");
const ammo = (type) => (roll) => { roll.rollCardExtraArgs.ammoType = type; };
const damage = (formula, crit) => R.CPRDamageRoll.create("Heavy Pistol", formula, "heavyPistol", crit);
const weapon = (extra = {}, more = {}) => (roll) => {
    Object.assign(roll.rollCardExtraArgs, { ablationValue: 1, ignoreArmorPercent: 0, ignoreBelowSP: 0, ...extra });
    Object.assign(roll, more);
};

add("skill roll with modifiers", await card(R.CPRSkillRoll.create("REF", 8, "Handgun", 6), [5], { setup: r => r.addMod([{ value: -2, source: "Wound State" }]) }),
    "skill-roll", { titleIncludes: "Handgun", textIncludes: ["__17__", "REF + 8", "Handgun + 6", "Wound State: -2", "`5`", "Roll (d10)"], textExcludes: ["Critical", "rolled"], roll: true });
add("skill roll, critical success", await card(R.CPRSkillRoll.create("REF", 8, "Handgun", 6), [10, 6]),
    "skill-roll", { textIncludes: ["__30__", "Critical Success!", "(exploding 10: +6)", "`10` + `6`"], textExcludes: ["Critical Failure"], roll: true });
add("skill roll, critical success where the extra die is a 1", await card(R.CPRSkillRoll.create("REF", 8, "Handgun", 6), [10, 1]),
    "skill-roll", { textIncludes: ["__25__", "Critical Success!", "+1)"], textExcludes: ["Critical Failure"], roll: true });
add("skill roll, critical failure", await card(R.CPRSkillRoll.create("REF", 8, "Handgun", 6), [1, 10]),
    "skill-roll", { textIncludes: ["__5__", "Critical Failure!", "(imploding 1: -10)", "`1` − `10`"], textExcludes: ["Critical Success"], roll: true });
add("GM's NPC skill roll hides the dice and breakdown", await card(R.CPRSkillRoll.create("REF", 7, "Handgun", 6), [10, 5], { who: NPC }),
    "skill-roll", { textIncludes: ["__28__", "Critical Success!"], textExcludes: ["REF + 7", "exploding", "`10`"], roll: true });
add("blind roll is suppressed", await card(R.CPRSkillRoll.create("REF", 8, "Handgun", 6), [5], { blind: true, whisper: ["gm"] }),
    "skill-roll", { embeds: 0, suppressed: true, roll: false });
add("stat roll, critical failure", await card(R.CPRStatRoll.create("BODY", 7), [1, 6]),
    "stat-roll", { titleIncludes: "BODY", textIncludes: ["__2__", "Critical Failure!", "BODY + 7"], roll: true });
add("role ability roll", await card(R.CPRRoleRoll.create("Maker Field Expertise", 4, "Basic Tech", 5, "tech", 7, []), [6]),
    "role-roll", { titleIncludes: "Maker Field Expertise", textIncludes: ["__22__"], roll: true });
add("facedown", await card(R.CPRFacedownRoll.create("COOL", 6, 2), [4]),
    "facedown", { titleIncludes: "Facedown", textIncludes: ["__12__", "COOL: 6", "Reputation: 2"], roll: true });
add("attack with AP ammo and LUCK", await card(shot(R.CPRAttackRoll), [5], { setup: r => { ammo("armorPiercing")(r); r.luck = 3; } }),
    "attack", { titleIncludes: "Militech Assault Rifle", textIncludes: ["__22__", "Attack", "Armor-Piercing", "Shoulder Arms + 6", "LUCK: 3"], roll: true });
add("attack, critical failure", await card(shot(R.CPRAttackRoll), [1, 4]), "attack", { textIncludes: ["__11__", "Critical Failure!"], roll: true });
add("aimed shot", await card(shot(R.CPRAimedAttackRoll), [9]), "aimed-attack", { textIncludes: ["__15__", "Location: Head", "Aimed Shot Penalty: -8"], roll: true });
add("autofire", await card(shot(R.CPRAutofireRoll), [9]), "autofire", { titleIncludes: "Autofire", textIncludes: ["__23__"], roll: true });
add("suppressive fire", await card(shot(R.CPRSuppressiveFireRoll), [2]), "suppressive-fire", { titleIncludes: "Suppressive Fire", textIncludes: ["__16__"], roll: true });

const tokens = [{ id: "tk1", name: "Tyger Claws Ganger", actor: { id: "npc1" } }, { id: "tk2", name: "Maelstrom Ganger", actor: { id: "npc2" } }];
add("damage, critical injury, targets, ablation 2", await card(damage("3d6"), [6, 6, 3], { setup: weapon({ ammoType: "armorPiercing", ablationValue: 2 }), entity: { tokens } }),
    "damage-roll", { titleIncludes: "Heavy Pistol", textIncludes: ["__15__", "Critical Injury!", "Two or more 6s: +5 bonus damage", "Dice (3d6)", "`6` `6` `3`", "\"name\":\"Armor Ablation\",\"value\":\"2\"", "1. Tyger Claws Ganger", "2. Maelstrom Ganger", "Armor-Piercing"], textExcludes: ["Critical Damage:"], roll: true });
add("damage, no critical injury", await card(damage("3d6"), [6, 5, 3], { setup: weapon() }), "damage-roll", { textIncludes: ["__14__"], textExcludes: ["Critical Injury"], roll: true });
add("damage that never crits, two 6s", await card(damage("2d6", { count: 0 }), [6, 6], { setup: weapon() }), "damage-roll", { textIncludes: ["__12__", "`6` `6`"], textExcludes: ["Critical Injury"], roll: true });
add("damage with a weapon's own critical rule", await card(damage("4d6", { count: 3, threshold: 5, bonus: 10 }), [6, 5, 5, 1], { setup: weapon() }),
    "damage-roll", { textIncludes: ["__17__", "Critical Injury!", "3 or more dice showing 5+: +10 bonus damage"], roll: true });
add("damage, critical injury without bonus damage", await card(damage("2d6", { bonus: 0 }), [6, 6], { setup: weapon() }), "damage-roll", { textIncludes: ["Critical Injury!"], textExcludes: ["bonus damage"], roll: true });
add("damage formula with other dice and a flat number", await card(damage("2d10+1d6+2"), [10, 4, 3], { setup: weapon() }), "damage-roll", { textIncludes: ["__19__", "Dice (2d10 + 1d6)", "`10` `4` `3` + 2"], textExcludes: ["Critical Injury"], roll: true });
add("damage formula that keeps the highest dice", await card(damage("3d6kh2"), [2, 6, 4], { setup: weapon() }), "damage-roll", { textIncludes: ["__10__", "`2`ˣ `6` `4`"], roll: true });
add("autofire damage x3", await card(damage("2d6"), [4, 2], { setup: r => { weapon()(r); r.setAutofire(); r.configureAutofire(3, 4); } }), "damage-roll", { textIncludes: ["__18__", "Autofire! (x3)", "Dice (2d6)", "`4` `2`\""], roll: true });
add("aimed damage with rubber ammo", await card(damage("2d6"), [4, 3], { setup: weapon({ ammoType: "rubber" }, { isAimed: true, location: "head" }) }), "damage-roll", { textIncludes: ["__7__", "Location: Head", "Non-lethal", "Rubber"], roll: true });
add("damage that ignores half the armor", await card(damage("2d6"), [4, 3], { setup: weapon({ ignoreArmorPercent: 50, ignoreBelowSP: 7 }) }), "damage-roll", { textIncludes: ["50% of SP, below SP 7"], roll: true });
const program = { system: { class: "antipersonnel", damage: { standard: "3d6", blackIce: "" } } };
add("program damage never causes a critical injury", await card(R.CPRDamageRoll.create("Hellbolt", "3d6", "program"), [6, 6, 1], { setup: r => { r.setNetCombat("Hellbolt"); r.rollCardExtraArgs.program = program; } }),
    "program-damage", { titleIncludes: "Hellbolt", textIncludes: ["__13__", "NET damage"], textExcludes: ["Critical Injury!", "Ablation"], roll: true });
const net = (type) => R.CPRInterfaceRoll.create(type, "Netrunner", 6);
add("interface ability", await card(net("pathfinder"), [5], { setup: r => { r.rollTitle = "Pathfinder"; } }), "cyberdeck", { titleIncludes: "Pathfinder", textIncludes: ["__11__", "Netrunner: 6"], roll: true });
add("Zap attack, critical success", await card(net("attack"), [10, 2], { setup: r => { r.rollTitle = "Zap"; r.rollCardExtraArgs.cyberdeck = { id: "deck" }; } }), "cyberdeck", { titleIncludes: "Zap", textIncludes: ["__18__", "Critical Success!"], roll: true });
add("program attack", await card(net("atk"), [5], { setup: r => { r.rollTitle = "Sword"; r.setProgramRollCard(); r.rollCardExtraArgs.program = { id: "prog", system: { class: "antiprogramattacker", damage: { standard: "3d6", blackIce: "2d6" } } }; r.rollCardExtraArgs.cyberdeck = { id: "deck" }; } }), "program-attack", { titleIncludes: "Sword", textIncludes: ["__11__"], roll: true });
add("Black ICE stat roll", await card(R.CPRProgramStatRoll.create("ATK", 6), [4], { who: NPC, setup: r => { r.setNetCombat("Hellhound"); r.rollCardExtraArgs.program = { system: { class: "blackice", blackIceType: "antipersonnel" } }; } }), "program-stat", { titleIncludes: "Hellhound", textIncludes: ["__10__", "Black ICE"], textExcludes: ["ATK + 6"], roll: true });

add("death save, success", await card(R.CPRDeathSaveRoll.create(1, 0, 6), [3]), "death-save", { titleIncludes: "Death Save", textIncludes: ["Success", "__4__", "BODY: 6", "Death Penalty: 1", "`3`"], roll: true });
add("death save, a 10 always fails", await card(R.CPRDeathSaveRoll.create(0, 0, 12), [10]), "death-save", { textIncludes: ["Failure", "__10__"], textExcludes: ["Success", "Critical"], roll: true });
add("Luck Roll (homebrew)", await card(R.CPRLuckRoll.create(7, "max"), [1]), "luck-roll", { titleIncludes: "Luck Roll", textIncludes: ["Success", "__1__", "LUCK: 7"], textExcludes: ["Critical"], roll: true });
add("humanity loss", await card(R.CPRHumanityLossRoll.create("Cyberarm", "2d6"), [4, 3]), "humanity-loss", { titleIncludes: "Cyberarm", textIncludes: ["__7__", "Dice (2d6)", "`4` `3`"], roll: true });
add("humanity loss, static", await card(R.CPRHumanityLossRoll.create("Cyberarm", "7"), [], { entity: { static: true } }), "humanity-loss", { textIncludes: ["__7__"], textExcludes: ["Dice"], roll: true });
const initiative = async (critical, ...args) => { settings.criticalInitiative = critical; return card(R.CPRInitiative.create("V", "1d10", "REF", 8), ...args); };
add("initiative with criticals", await initiative(true, [10, 3], { flags: { core: { initiativeRoll: true } } }), "initiative", { titleIncludes: "Initiative", textIncludes: ["__21__", "REF + 8", "Critical Success!"], roll: true });
add("initiative without criticals", await initiative(false, [10]), "initiative", { textIncludes: ["__18__"], textExcludes: ["Critical"], roll: true });
add("base roll", await card(R.CPRRoll.create("Number of Floors", "3d6"), [4, 6, 6]), "base-roll", { titleIncludes: "Number of Floors (3d6)", textIncludes: ["__16__", "`4` `6` `6`"], textExcludes: ["Critical"], roll: true });
add("base roll with RED's modifier and a flat number", await card(R.CPRRoll.create("Roll", "1d10red+3"), [10, 7]), "base-roll", { titleIncludes: "Roll (1d10red + 3)", textIncludes: ["__20__", "Critical Success!", "`10` + `7` + 3"], roll: true });

queue = [2, 6];
const drawn = await new Roll("2d6").evaluate();
const table = R.CPRTableRoll.create("Broken Arm", drawn, "systems/cyberpunk-red-core/templates/chat/cpr-critical-injury-rollcard.hbs");
Object.assign(table.rollCardExtraArgs, { tableName: "Critical Injuries (Body)", itemName: "Broken Arm", itemImg: "icons/arm.svg" });
add("critical injury table (no roll attached)", await card(table, []), "critical-injury", { titleIncludes: "Broken Arm", textIncludes: ["__8__", "Critical Injuries (Body)", "Dice (2d6)", "`2` `6`"], roll: true });

/** A card from another module that a future RED class drew: recognised from the markup alone. */
const unknown = await card(R.CPRSkillRoll.create("REF", 8, "Handgun", 6), [10, 6]);
unknown.rolls[0].class = "SomeFutureRoll";
add("unknown roll class falls back to the markup", unknown, "skill-roll", { textIncludes: ["__30__", "`10` + `6`"], roll: true });
add("card without its roll reads Foundry's dice markup", { ...await card(R.CPRSkillRoll.create("REF", 8, "Handgun", 6), [1, 4]), rolls: [] }, "skill-roll", { textIncludes: ["__11__", "Critical Failure!", "`1` − `4`", "(imploding 1: -4)"], roll: true });

const application = await template("chat/cpr-damage-application-card.hbs");
const applied = (data) => ({ content: application({ name: "Tyger Claws Ganger", actor: { id: "npc1", parent: { id: "tk1" } }, damage: 20, damageLethal: true, ...data }), ...structuredClone(NPC), rolls: [] });
add("damage application, headshot through armor", applied({ hpReduction: 23, location: "head", armorData: { equipped: true, value: 11 }, ablation: 1, rawDamageDealt: 18, bonusDamage: 5, totalDamageDealt: 23, ignoreArmorPercent: 0 }),
    "damage-application", { titleIncludes: "Tyger Claws Ganger", textIncludes: ["HP Reduced", "__23__", "Location: Head", "-11", "+5"], roll: false });
add("damage application, armor stopped it", applied({ hpReduction: 0, location: "body", armorData: { equipped: true, value: 25 }, ablation: 0, totalDamageDealt: 0 }), "damage-application", { textIncludes: ["__0__", "did not penetrate"], roll: false });
const itemCard = await template("item/cpr-item-roll-card.hbs");
add("item card", { content: itemCard({ img: "x.svg", trimName: "Heavy Pistol", type: "weapon", trimDesc: "<p>A <strong>reliable</strong> sidearm.</p>" }), ...PC, rolls: [] }, "item-card", { titleIncludes: "Heavy Pistol", textIncludes: ["*Weapon*", "**reliable**"], roll: false });

/** `/r <formula>`: Foundry stores the total as the content. */
async function plain(formula, dice, message = {}) {
    queue = [...dice];
    const roll = await new Roll(formula).evaluate();
    return { content: String(roll.total), ...structuredClone(PC), rolls: [JSON.parse(JSON.stringify(roll))], ...message };
}
add("/r 3d6dmgab2, critical injury", await plain("3d6dmgab2", [6, 6, 1], { flavor: "Grenade" }), "native-roll", { titleIncludes: "Grenade", textIncludes: ["Damage: __13__", "Critical Injury!", "+5 bonus damage", "\"value\":\"2\""], roll: true });
add("/r 2d6dmg5cd10, own critical rule", await plain("2d6dmg5cd10", [5, 6]), "native-roll", { titleIncludes: "Damage", textIncludes: ["2 or more dice showing 5+: +10 bonus damage"], roll: true });
add("/r 2d6dmg, no critical injury", await plain("2d6dmg", [5, 6]), "native-roll", { textIncludes: ["Damage: __11__", "\"name\":\"Armor Ablation\",\"value\":\"1\""], textExcludes: ["Critical"], roll: true });
add("/r 1d10red+8, critical failure", await plain("1d10red+8", [1, 7]), "native-roll", { textIncludes: ["__2__", "Critical Failure!", "`1` − `7` + 8"], roll: true });
add("GM's NPC /r 2d6dmg hides the dice", await plain("2d6dmg", [5, 4], NPC), "native-roll", { textIncludes: ["__9__"], textExcludes: ["`5`", "Ablation", "2d6"], roll: true });
add("/r 2d6 is an ordinary Foundry roll", await plain("2d6", [6, 6]), null, { roll: false }, { pipeline: false });

const bought = [{ uuid: "Actor.pc1.Item.a", name: "Heavy Pistol", img: "a.svg", price: 100, quantity: 1 }, { uuid: "Actor.pc1.Item.b", name: "Medium <Ammo>", img: "b.svg", price: 10, quantity: 3 }];
add("purchases in RED's item browser", { content: `<div class="cpr-purchase-log"><p class="cpr-purchase-log-header">Purchased:</p><ul class="cpr-purchase-log-list">${bought.map(i => `<li class="cpr-purchase-log-line"><img class="cpr-purchase-log-icon" src="${i.img}" alt="" /> <a class="content-link" data-uuid="${i.uuid}">item</a></li>`).join("")}</ul></div>`, ...PC, rolls: [], flags: { "cyberpunk-red-core": { purchaseLog: { actorId: "pc1", userId: "player1", updated: 1, items: bought } } } },
    "purchase-log", { titleIncludes: "Purchases", textIncludes: ["__130eb__", "- Heavy Pistol: 100eb", "- Medium <Ammo> ×3: 30eb"], roll: false });

const anonymous = { hidden: ["npc1"], name: "Unknown NPC" };
add("Anonymous: a speaker with a scene but no token stays hidden", { ...await plain("2d6dmg", [5, 4], structuredClone(NPC)), flavor: "Tyger Claws Ganger attacks", speaker: { ...NPC.speaker, token: null } }, "native-roll", { roll: true }, { pipeline: false, anonymous, sentIncludes: ["Unknown NPC"], sentExcludes: ["Tyger Claws Ganger"] });

const out = new URL("fixtures/system-cards@0.93.json", import.meta.url);
await writeFile(out, `${JSON.stringify(fixtures, null, 2)}\n`);
console.log(`${fixtures.length} fixtures`);
