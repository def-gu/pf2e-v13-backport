import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import { adaptRuntime, adaptTranslation } from "./v13-runtime.mjs";

const { ClassicLevel } = createRequire(path.resolve(process.env.FOUNDRY_APP ?? ".", "package.json"))("classic-level");
const data = process.env.FOUNDRY_DATA ?? ".";
const base = process.env.PF2E_BASE ?? path.join(data, "Data/systems/pf2e");
const withTranslation = !process.env.PF2E_BASE;
const [release, output] = process.argv.slice(2);
const read = (file) => fs.readFile(file, "utf8");
const json = async (file) => JSON.parse(await read(file));
const write = async (file, value) => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n");
};
const installed = await json(path.join(base, "system.json"));
const upstream = await json(path.join(release, "system.json"));
assert.equal(installed.version, "7.13.4");
assert.equal(upstream.version, "8.7.2");
assert.equal(upstream.id, "pf2e");
assert.equal(upstream.packs.length, 100);
await fs.mkdir(output);
const system = path.join(output, "systems/pf2e");
const old = new Map(installed.packs.map((p) => [p.name, p]));
for (const p of old.values())
    assert(upstream.packs.some((n) => n.name === p.name && n.path === p.path && n.type === p.type));
installed.packs = upstream.packs.map((p) => old.get(p.name) ?? p);
installed.packFolders = upstream.packFolders;
if (!withTranslation) {
    installed.version = "7.14.0";
    const tag = "https://github.com/def-gu/pf2e-v13-backport/releases";
    installed.download = tag + "/download/" + installed.version + "/system.zip";
    installed.changelog = tag + "/tag/" + installed.version;
    await fs.mkdir(system, { recursive: true });
    for (const file of await fs.readdir(base)) {
        if (file !== "packs") await fs.cp(path.join(base, file), path.join(system, file), { recursive: true });
    }
}
installed.flags.pf2eV13Backport.contentVersion = upstream.version;
installed.flags.pf2eV13Backport.localFixes.push(
    "feybound-traits",
    "spell-area-alteration",
    "v13-aura-includes-self",
    "aura-of-despair-frightened-floor",
    "critical-weakness-once",
    "iwr-exceptions",
    "ae-like-array",
    "trick-magic-proficiency",
);
await write(path.join(system, "system.json"), installed);

function merge(local, incoming) {
    for (const [k, v] of Object.entries(incoming)) {
        if (!Object.hasOwn(local, k)) local[k] = v;
        else if (v && typeof v === "object" && !Array.isArray(v) && local[k] && typeof local[k] === "object")
            merge(local[k], v);
    }
    return local;
}
for (const file of await fs.readdir(path.join(release, "lang"))) {
    const current = await json(path.join(base, "lang", file));
    await write(path.join(system, "lang", file), merge(current, await json(path.join(release, "lang", file))));
}
for (const dir of ["icons", "assets"]) {
    for (const entry of await fs.readdir(path.join(release, dir), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const source = path.join(entry.parentPath, entry.name);
        const file = path.relative(release, source);
        if (!(await fs.stat(path.join(base, file)).catch(() => null))) {
            await fs.mkdir(path.dirname(path.join(system, file)), { recursive: true });
            await fs.copyFile(source, path.join(system, file));
        }
    }
}
const runtime = adaptRuntime(await read(path.join(base, "pf2e.mjs")));
await write(path.join(system, "pf2e.mjs"), runtime);
const rules = new Set(
    [
        ...runtime
            .split("RuleElements = class {")[1]
            .split("};")[0]
            .matchAll(/^\s+(\w+):/gm),
    ].map((m) => m[1]),
);
const ru = "modules/pf2e-ru/scripts/babele";
if (withTranslation) for (const file of ["babele.js", "embedded-item.js", "journal.js"]) {
    await write(
        path.join(output, ru, file),
        adaptTranslation(file, await read(path.join(data, "Data", ru, file))),
    );
}
const names = await json(new URL("../translations/feybound.json", import.meta.url));
const descriptions = await json(new URL("../translations/character-options.json", import.meta.url));
const fallback = {};
const dictionary = path.join(data, "Data/modules/pf2e-ru/data/community/pf2e/packs");

function translate(entry, paragraphs) {
    const source = entry.description;
    const blocks = [...source.matchAll(/<p>(.*?)<\/p>/gs)].map((m) => m[1]);
    const links = source.match(/@UUID\[[^\]]+\]/g) ?? [];
    assert.equal(blocks.length, paragraphs.length);
    const text = paragraphs
        .map((p, i) => "<p>" + (p ?? blocks[i]) + "</p>")
        .join("")
        .replace(/\{(\d+)\}/g, (_, i) => links[i]);
    assert.deepEqual(text.match(/@UUID\[[^\]]+\]/g) ?? [], links);
    return { source, text };
}

const children = { actors: "items", journal: "pages", tables: "results" };
let documents = 0,
    carried = 0,
    embedded = 0,
    folders = 0;
const fey = [];
async function load(dir) {
    const db = new ClassicLevel(dir, { valueEncoding: "json", createIfMissing: false });
    await db.open();
    try {
        return new Map(await db.iterator().all());
    } finally {
        await db.close();
    }
}
for (const pack of installed.packs) {
    assert.match(pack.path, /^packs\/[\w-]+$/);
    const entries = await load(path.join(release, pack.path));
    // Open only a disposable copy. LevelDB changes the manifest even for a read.
    if (old.has(pack.name)) {
        const scratch = path.join(output, ".old");
        await fs.cp(path.join(base, pack.path), scratch, { recursive: true });
        const previous = await load(scratch);
        await fs.rm(scratch, { recursive: true });
        for (const [key, doc] of previous) {
            const [, kind, id] = key.split("!");
            if (kind.includes(".") || entries.has(key)) continue;
            entries.set(key, doc);
            if (kind !== "folders") carried++;
            for (const child of doc[children[kind]] ?? []) {
                const childKey = "!" + kind + "." + children[kind] + "!" + id + "." + child;
                assert(previous.has(childKey), childKey);
                entries.set(childKey, previous.get(childKey));
            }
        }
    }
    const batch = [];
    let translations;
    for (const [key, doc] of entries) {
        const [, kind, id] = key.split("!");
        assert.equal(id.split(".").at(-1), doc._id, key);
        if (kind === "folders") folders++;
        else if (kind.includes(".")) {
            embedded++;
            const [parent, field] = kind.split(".");
            assert(entries.get("!" + parent + "!" + id.split(".")[0])?.[field].includes(doc._id), key);
        } else {
            documents++;
            const field = children[kind];
            for (const child of doc[field] ?? [])
                assert(entries.has("!" + kind + "." + field + "!" + id + "." + child), key);
            if (
                pack.name === "feybound-bestiary" ||
                (doc.system?.publication ?? doc.system?.details?.publication)?.title?.includes("Feybound")
            ) {
                fey.push([pack.name, doc._id, doc.name]);
                if (withTranslation && Object.hasOwn(names, doc.name)) {
                    const value = (fallback[doc._id] = { original: doc.name, name: names[doc.name] });
                    if (Object.hasOwn(descriptions, doc.name)) {
                        translations ??= (await json(path.join(dictionary, "pf2e." + pack.name + ".json")))
                            .entries;
                        value.description = translate(translations[doc.name], descriptions[doc.name]);
                    }
                }
            }
        }
        if (doc._stats)
            Object.assign(doc._stats, {
                coreVersion: "13.351",
                systemId: "pf2e",
                systemVersion: installed.version,
            });
        if (doc.system?._migration) doc.system._migration.version = 0.956;
        if (kind === "items") assert(doc.system.slug, doc.name);
        for (const rule of doc.system?.rules ?? []) {
            assert(rules.has(rule.key), rule.key);
            if (rule.key === "ItemAlteration")
                assert(
                    runtime.includes(rule.property + '": new ItemAlterationHandler') ||
                        runtime.includes(rule.property + ": new ItemAlterationHandler"),
                    rule.property,
                );
        }
        batch.push({ type: "put", key, value: doc });
    }
    const dest = path.join(system, pack.path);
    const db = new ClassicLevel(dest, { valueEncoding: "json" });
    await db.open();
    try {
        await db.batch(batch);
    } finally {
        await db.close();
    }
}
if (withTranslation) {
    assert.deepEqual(new Set(Object.values(fallback).map((v) => v.original)), new Set(Object.keys(names)));
    assert.equal(Object.values(fallback).filter((e) => e.description).length, Object.keys(descriptions).length);
    await write(path.join(output, ru, "feybound.js"), "export default " + JSON.stringify(fallback, null, 2) + ";\n");
}
assert.equal(fey.length, 381);
assert.equal(fey.filter(([p]) => p === "feybound-bestiary").length, 87);
console.log({ documents, carried, embedded, folders, feybound: fey.length });
await write(output + ".feybound.json", fey);
