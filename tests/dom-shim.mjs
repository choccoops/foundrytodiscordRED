/**
 * A small DOM for running the harness in plain Node: just what the parsers use, no dependencies.
 * It parses the HTML Foundry stores in messages (lenient about unclosed tags, not a full HTML5 parser).
 * The browser harness (tests/harness.html) remains the reference; both must give the same results.
 */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style"]);
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "ul"]);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0", ndash: "–", mdash: "—", hellip: "…", middot: "·", times: "×", minus: "−", rarr: "→", larr: "←", bull: "•", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™", euro: "€", shy: "\u00ad" };

function decode(text) {
    return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+\d*));/gi, (all, hex, dec, name) => {
        if (hex) return String.fromCodePoint(parseInt(hex, 16));
        if (dec) return String.fromCodePoint(Number(dec));
        return ENTITIES[name] ?? all;
    });
}
const escapeText = (s) => s.replaceAll("&", "&amp;").replaceAll("\u00a0", "&nbsp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttr = (s) => s.replaceAll("&", "&amp;").replaceAll("\u00a0", "&nbsp;").replaceAll("\"", "&quot;");

class Node {
    childNodes = [];
    parentNode = null;
    get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null; }
    get firstChild() { return this.childNodes[0] ?? null; }
    get lastChild() { return this.childNodes.at(-1) ?? null; }
    get nextSibling() { return this.#sibling(1); }
    get previousSibling() { return this.#sibling(-1); }
    #sibling(step) {
        const list = this.parentNode?.childNodes;
        return list?.[list.indexOf(this) + step] ?? null;
    }
    get textContent() { return this.childNodes.filter(n => !(n instanceof Comment)).map(n => n.textContent).join(""); }
    set textContent(value) { this.replaceChildren(...(value === "" || value === null ? [] : [new Text(String(value))])); }
    hasChildNodes() { return this.childNodes.length > 0; }
    remove() {
        if (!this.parentNode) return;
        this.parentNode.childNodes = this.parentNode.childNodes.filter(n => n !== this);
        this.parentNode = null;
    }
    contains(node) {
        for (let n = node; n; n = n.parentNode) if (n === this) return true;
        return false;
    }
    #insert(index, nodes) {
        const list = nodes.flatMap(n => (n instanceof Fragment ? [...n.childNodes] : [n instanceof Node ? n : new Text(String(n))]));
        const anchor = this.childNodes[index] ?? null;
        for (const n of list) n.remove();
        const at = anchor ? this.childNodes.indexOf(anchor) : this.childNodes.length;
        this.childNodes.splice(at, 0, ...list);
        for (const n of list) n.parentNode = this;
    }
    append(...nodes) { this.#insert(this.childNodes.length, nodes); }
    prepend(...nodes) { this.#insert(0, nodes); }
    appendChild(node) { this.append(node); return node; }
    insertBefore(node, ref) { this.#insert(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, [node]); return node; }
    removeChild(node) { node.remove(); return node; }
    replaceChild(node, old) { old.replaceWith(node); return old; }
    replaceChildren(...nodes) {
        for (const n of [...this.childNodes]) n.remove();
        this.append(...nodes);
    }
    before(...nodes) { this.parentNode?.#insert(this.parentNode.childNodes.indexOf(this), nodes); }
    after(...nodes) { this.parentNode?.#insert(this.parentNode.childNodes.indexOf(this) + 1, nodes); }
    replaceWith(...nodes) {
        if (!this.parentNode) return;
        this.before(...nodes);
        this.remove();
    }
    get children() { return this.childNodes.filter(n => n instanceof Element); }
    get firstElementChild() { return this.children[0] ?? null; }
    get lastElementChild() { return this.children.at(-1) ?? null; }
    *descendants() {
        for (const n of this.childNodes) {
            yield n;
            yield* n.descendants();
        }
    }
    querySelectorAll(selector) {
        const groups = parseSelector(selector);
        return nodeList([...this.descendants()].filter(n => n instanceof Element && groups.some(g => matchesComplex(n, g, this))));
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

/** An array that, like a NodeList, has item(); arrays already iterate and have forEach. */
const nodeList = (list) => Object.assign(list, { item: (i) => list[i] ?? null });

class CharacterData extends Node {
    constructor(data) { super(); this.data = data; }
    get textContent() { return this.data; }
    set textContent(value) { this.data = String(value); }
    get nodeValue() { return this.data; }
    set nodeValue(value) { this.data = String(value); }
    cloneNode() { return new this.constructor(this.data); }
}
class Text extends CharacterData { nodeType = 3; nodeName = "#text"; get html() { return RAW.has(this.parentNode?.localName) ? this.data : escapeText(this.data); } }
class Comment extends CharacterData { nodeType = 8; nodeName = "#comment"; get html() { return `<!--${this.data}-->`; } }

class Fragment extends Node {
    nodeType = 11;
    nodeName = "#document-fragment";
    cloneNode(deep) { const f = new Fragment(); if (deep) f.append(...this.childNodes.map(n => n.cloneNode(true))); return f; }
}

class Element extends Node {
    nodeType = 1;
    #attrs = new Map();
    constructor(name) { super(); this.localName = name.toLowerCase(); }
    get tagName() { return this.localName.toUpperCase(); }
    get nodeName() { return this.tagName; }
    getAttribute(name) { return this.#attrs.get(name.toLowerCase()) ?? null; }
    setAttribute(name, value) { this.#attrs.set(name.toLowerCase(), String(value)); }
    hasAttribute(name) { return this.#attrs.has(name.toLowerCase()); }
    removeAttribute(name) { this.#attrs.delete(name.toLowerCase()); }
    getAttributeNames() { return [...this.#attrs.keys()]; }
    get attributes() { return [...this.#attrs].map(([name, value]) => ({ name, value })); }
    get id() { return this.getAttribute("id") ?? ""; }
    set id(value) { this.setAttribute("id", value); }
    get className() { return this.getAttribute("class") ?? ""; }
    set className(value) { this.setAttribute("class", value); }
    get classList() {
        const list = this.className.split(/\s+/).filter(Boolean);
        const save = (next) => { this.className = [...new Set(next)].join(" "); };
        return Object.assign(list, {
            contains: (c) => list.includes(c),
            add: (...c) => save([...list, ...c]),
            remove: (...c) => save(list.filter(x => !c.includes(x)))
        });
    }
    get dataset() {
        const attr = (key) => `data-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`;
        return new Proxy({}, {
            get: (_, key) => (typeof key === "string" ? this.getAttribute(attr(key)) ?? undefined : undefined),
            has: (_, key) => this.hasAttribute(attr(String(key))),
            set: (_, key, value) => { this.setAttribute(attr(key), value); return true; }
        });
    }
    /** Form fields only: enough for the "decode entities through a textarea" idiom. */
    get value() { return this.localName === "textarea" ? this.textContent : this.getAttribute("value") ?? ""; }
    set value(v) { if (this.localName === "textarea") this.textContent = v; else this.setAttribute("value", v); }
    get innerHTML() { return this.childNodes.map(n => n.html).join(""); }
    set innerHTML(html) {
        if (this.localName === "textarea") this.textContent = decode(String(html ?? ""));
        else this.replaceChildren(...parseHTML(String(html ?? "")));
    }
    get html() {
        const attrs = this.attributes.map(({ name, value }) => ` ${name}="${escapeAttr(value)}"`).join("");
        return `<${this.localName}${attrs}>${VOID.has(this.localName) ? "" : `${this.innerHTML}</${this.localName}>`}`;
    }
    get outerHTML() { return this.html; }
    set outerHTML(html) { this.replaceWith(...parseHTML(String(html))); }
    matches(selector) { return parseSelector(selector).some(g => matchesComplex(this, g, this)); }
    closest(selector) {
        for (let n = this; n instanceof Element; n = n.parentNode) if (n.matches(selector)) return n;
        return null;
    }
    /** Listeners on the element itself; no bubbling. */
    #listeners = [];
    addEventListener(type, fn) { this.#listeners.push({ type, fn }); }
    async click() {
        for (const { type, fn } of this.#listeners) if (type === "click") await fn({ type, currentTarget: this, preventDefault() {} });
    }
    cloneNode(deep = false) {
        const copy = new Element(this.localName);
        for (const { name, value } of this.attributes) copy.setAttribute(name, value);
        if (deep) copy.append(...this.childNodes.map(n => n.cloneNode(true)));
        return copy;
    }
}

function parseHTML(html) {
    const root = new Fragment();
    let open = root;
    const token = /<!--([\s\S]*?)-->|<!doctype[^>]*>|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:\s+[^\s=>/"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?|\s+|\/(?!>))*)\s*(\/?)>/gi;
    let last = 0;
    const text = (s) => { if (s) open.append(new Text(decode(s))); };
    for (let m = token.exec(html); m; m = token.exec(html)) {
        text(html.slice(last, m.index));
        last = token.lastIndex;
        if (m[1] !== undefined) open.append(new Comment(m[1]));
        else if (m[2]) {
            const name = m[2].toLowerCase();
            let n = open;
            while (n instanceof Element && n.localName !== name) n = n.parentNode;
            if (n instanceof Element) open = n.parentNode;
        }
        else if (m[3]) {
            const el = new Element(m[3]);
            for (const [, name, dq, sq, bare] of m[4].matchAll(/([^\s=>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
                if (!el.hasAttribute(name)) el.setAttribute(name, decode(dq ?? sq ?? bare ?? ""));
            }
            if (open.localName === "p" && CLOSES_P.has(el.localName)) open = open.parentNode;
            if (open.localName === "li" && el.localName === "li") open = open.parentNode;
            open.append(el);
            if (RAW.has(el.localName)) {
                const end = html.toLowerCase().indexOf(`</${el.localName}`, last);
                const stop = end < 0 ? html.length : end;
                if (stop > last) el.append(new Text(html.slice(last, stop)));
                last = stop;
                token.lastIndex = stop;
                open = el;
            }
            else if (!VOID.has(el.localName)) open = el;
        }
    }
    text(html.slice(last));
    return [...root.childNodes];
}

/* Selectors: tag, .class, #id, [attr], :scope, :empty, :not(), and the combinators " ", ">", "+", "~". */

function split(selector, separator) {
    const parts = [""];
    let depth = 0;
    let quote = null;
    for (const c of selector) {
        if (quote) quote = c === quote ? null : quote;
        else if (c === "\"" || c === "'") quote = c;
        else if (c === "[" || c === "(") depth++;
        else if (c === "]" || c === ")") depth--;
        if (c === separator && depth === 0 && !quote) parts.push("");
        else parts[parts.length - 1] += c;
    }
    return parts;
}

const cache = new Map();
function parseSelector(selector) {
    if (!cache.has(selector)) cache.set(selector, split(selector, ",").map(s => parseComplex(s.trim(), selector)));
    return cache.get(selector);
}

function parseComplex(source, whole) {
    const steps = [];
    let combinator = null;
    let rest = source;
    const simple = /^(?:(\*|[a-z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[\s*([\w-]+)\s*(?:([*^$~|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*)?\]|:not\(((?:[^()]|\([^()]*\))*)\)|:(scope|empty))/i;
    while (rest) {
        const gap = /^\s*([>+~])\s*|^\s+/.exec(rest);
        if (gap) {
            combinator = gap[1] ?? " ";
            rest = rest.slice(gap[0].length);
        }
        const tests = [];
        for (let m = simple.exec(rest); m; m = simple.exec(rest)) {
            tests.push(simpleTest(m));
            rest = rest.slice(m[0].length);
        }
        if (tests.length === 0) throw new SyntaxError(`dom-shim: unsupported selector "${whole}"`);
        steps.push({ combinator, tests });
        combinator = " ";
    }
    return steps;
}

function simpleTest([, tag, cls, id, attr, op, dq, sq, bare, not, pseudo]) {
    if (tag) return (el) => tag === "*" || el.localName === tag.toLowerCase();
    if (cls) return (el) => el.classList.contains(cls);
    if (id) return (el) => el.id === id;
    if (pseudo === "scope") return (el, scope) => el === scope;
    if (pseudo === "empty") return (el) => el.childNodes.every(n => n instanceof Comment);
    if (not !== undefined) {
        const groups = parseSelector(not);
        return (el, scope) => !groups.some(g => matchesComplex(el, g, scope));
    }
    const wanted = dq ?? sq ?? bare;
    return (el) => {
        const value = el.getAttribute(attr);
        if (value === null) return false;
        switch (op) {
            case undefined: return true;
            case "=": return value === wanted;
            case "*=": return wanted !== "" && value.includes(wanted);
            case "^=": return wanted !== "" && value.startsWith(wanted);
            case "$=": return wanted !== "" && value.endsWith(wanted);
            case "~=": return value.split(/\s+/).includes(wanted);
            default: return value === wanted || value.startsWith(`${wanted}-`);
        }
    };
}

function matchesComplex(el, steps, scope, i = steps.length - 1) {
    if (!steps[i].tests.every(test => test(el, scope))) return false;
    if (i === 0) return true;
    const next = (n) => n instanceof Element && matchesComplex(n, steps, scope, i - 1);
    const siblings = el.parentNode?.children ?? [];
    const at = siblings.indexOf(el);
    switch (steps[i].combinator) {
        case ">": return next(el.parentNode);
        case "+": return next(siblings[at - 1]);
        case "~": return siblings.slice(0, at).some(next);
        default:
            for (let n = el.parentNode; n; n = n.parentNode) if (next(n)) return true;
            return false;
    }
}

/** Same ranges as the browser's, for deleting everything between two points. */
class Range {
    setStartBefore(node) { this.start = { node, after: false }; }
    setStartAfter(node) { this.start = { node, after: true }; }
    setEndBefore(node) { this.end = { node, after: false }; }
    setEndAfter(node) { this.end = { node, after: true }; }
    deleteContents() {
        let root = this.start.node;
        while (root.parentNode) root = root.parentNode;
        const order = [...root.descendants()];
        const last = (n) => [...n.descendants()].at(-1) ?? n;
        const from = this.start.after ? order.indexOf(last(this.start.node)) + 1 : order.indexOf(this.start.node);
        const to = this.end.after ? order.indexOf(last(this.end.node)) : order.indexOf(this.end.node) - 1;
        const inside = new Set(order.slice(from, to + 1));
        // Only nodes that are wholly inside go; an element that is cut by an end keeps its shell.
        for (const n of inside) if ([...n.descendants()].every(d => inside.has(d)) && n.parentNode) n.remove();
    }
}

export const document = {
    createElement: (name) => new Element(name),
    createTextNode: (data) => new Text(String(data)),
    createComment: (data) => new Comment(String(data)),
    createDocumentFragment: () => new Fragment(),
    createRange: () => new Range(),
    createTreeWalker(root, whatToShow = 0xFFFFFFFF) {
        const nodes = [...root.descendants()].filter(n => whatToShow & (1 << (n.nodeType - 1)));
        let i = -1;
        return {
            root,
            get currentNode() { return i < 0 ? root : nodes[i]; },
            nextNode() { return i + 1 < nodes.length ? nodes[++i] : null; }
        };
    }
};

export class DOMParser {
    parseFromString(html) {
        const body = new Element("body");
        body.innerHTML = html;
        return Object.assign(new Fragment(), { body, querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s) });
    }
}

export { Element, Node, Text };
