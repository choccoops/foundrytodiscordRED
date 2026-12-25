/** Lets tests/harness.mjs run in plain Node: a small DOM, file-based fetch, and a console report. */
import { readFile } from "node:fs/promises";
import { document as dom, DOMParser } from "./dom-shim.mjs";

export async function install() {
    console.debug = () => undefined; // one line per suppressed message
    // The harness page's own elements. The results table is not drawn in Node.
    const page = Object.fromEntries(["summary", "status"].map(id => [id, dom.createElement("div")]));
    const tbody = dom.createElement("tbody");
    globalThis.document = Object.assign(Object.create(dom), {
        getElementById: (id) => page[id] ?? null,
        querySelector: (selector) => (selector === "#results tbody" ? tbody : null)
    });
    globalThis.window = globalThis;
    globalThis.DOMParser = DOMParser;
    globalThis.fetch = async (path) => {
        const url = new URL(path, import.meta.url);
        if (url.protocol !== "file:") throw new Error(`the harness must not use the network: ${url.origin}`);
        try {
            const text = await readFile(url, "utf8");
            return { ok: true, status: 200, json: async () => JSON.parse(text) };
        }
        catch (e) {
            return { ok: false, status: 404, json: async () => { throw e; } };
        }
    };
    process.on("exit", () => {
        const results = globalThis.__results ?? { passed: 0, failed: 1, failures: [{ file: "(harness)", name: "did not finish", errors: [] }], files: {} };
        for (const [file, count] of Object.entries(results.files ?? {})) console.log(`${file}: ${count}`);
        for (const f of results.failures) console.log(`\nFAIL ${f.file} > ${f.name} [${f.handler ?? "-"}]\n  ${f.errors.join("\n  ")}`);
        console.log(`\n${results.passed} passed, ${results.failed} failed`);
        if (results.failed || !results.passed) process.exitCode = 1;
    });
}
