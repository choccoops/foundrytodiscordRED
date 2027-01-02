/** Discord's size limits: pure functions. Plain Node: node tests/limits.test.mjs */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMITS, clampEmbed, embedSize, splitEmbed, splitText } from "../scripts/helpers/parser/limits.mjs";

test("text is cut at line breaks, else spaces, else anywhere", () => {
    assert.deepEqual(splitText("", 10), [""]);
    assert.deepEqual(splitText("0123456789", 10), ["0123456789"]);
    assert.deepEqual(splitText("first line\nsecond", 12), ["first line", "second"]);
    assert.deepEqual(splitText("one two three", 8), ["one two", "three"]);
    assert.deepEqual(splitText("abcdefgh", 3), ["abc", "def", "gh"]);
    assert.deepEqual(splitText("ab🌙cd", 3), ["ab", "🌙c", "d"], "emoji stay whole");
    assert.deepEqual(splitText(`${"a".repeat(8)}\n${"b".repeat(25)}`, 10).join("").length, 33, "a line longer than the limit after a break");
});

test("a long description goes on in the next embed", () => {
    const line = "🌧️ **Mon 06.03** · Heavy Rain · 50°F · 10°C";
    const description = Array.from({ length: 200 }, (_, i) => `${line} ${i}`).join("\n");
    const fields = Array.from({ length: 5 }, (_, i) => ({ name: `f${i}`, value: "v".repeat(1000) }));
    const parts = splitEmbed({ title: "T", color: 5, description, fields, footer: { text: "F" } });
    assert.ok(parts.length > 2);
    for (const part of parts) {
        assert.ok(embedSize(part) <= LIMITS.total && (part.description?.length ?? 0) <= LIMITS.description);
        assert.equal(part.color, 5);
    }
    assert.equal(parts.map(p => p.description).filter(Boolean).join("\n"), description, "nothing is lost");
    assert.deepEqual(parts.map(p => p.title).filter(Boolean), ["T"]);
    assert.equal(parts.filter(p => p.fields).length, 1);
    assert.equal(parts.at(-1).fields.length, 5);
    assert.equal(parts.at(-1).footer.text, "F");
});

test("what can't be split is shortened", () => {
    assert.equal(clampEmbed({ title: "t".repeat(300) }).title.length, 256);
    const cut = clampEmbed({ title: `${"t".repeat(254)}🌙🌙` }).title;
    assert.equal(cut, `${"t".repeat(254)}…`);
});
