import assert from "node:assert/strict";

function replace(source, anchor, text) {
    assert.equal(source.split(anchor).length, 2, "Expected one occurrence of " + anchor);
    return source.replace(anchor, () => text);
}

export function adaptRuntime(source) {
    // v13 passes the individual aura effect to the default, not the parent rule.
    source = replace(
        source,
        'Array.isArray(modelSource.effects) ? modelSource.effects.every((e2) => e2.affects !== "enemies") : !1',
        'modelSource.affects !== "enemies"',
    );
    // Include effects already on actors, without persisting derived flags to the world.
    const expiry = "super.prepareBaseData(), this.system.expired = this.remainingDuration.expired;";
    source = replace(source, expiry, expiry + `
        if (this.slug === "effect-aura-of-despair" && !this.isExpired) {
            const path = "flags.xdy-pf2e-workbench.condition.frightened.min";
            if (!this.system.rules.some(rule => rule.key === "ActiveEffectLike" && rule.path === path)) {
                this.system.rules.push({ key: "ActiveEffectLike", mode: "upgrade", path, value: 1 });
            }
        }`);
    const weakness = "APPLY_ONCE_WEAKNESSES = new Set([";
    source = replace(source, weakness, weakness + '\n    "critical-hits",');
    const iwr =
        "this.type = this.resolveInjectedProperties(this.type), this.definition = this.resolveInjectedProperties(this.definition);";
    source = replace(source, iwr, iwr + " this.exceptions = this.resolveInjectedProperties(this.exceptions);");
    source = replace(
        source,
        "current.includes(newValue) || current.push(newValue)",
        "current.some(entry => t$7(entry, newValue)) || current.push(newValue)",
    );
    source = replace(
        source,
        "trickRank = skillRank === 4 ? 2 : skillRank === 3 ? 1 : 0",
        "trickRank = Math.max(actor.spellcasting.base.rank ?? 0, skillRank === 4 ? 2 : skillRank === 3 ? 1 : 0)",
    );
    const ancestry = "}, ancestryTraits = {";
    source = replace(
        source,
        ancestry,
        ancestry +
            `
    faun: "PF2E.TraitFaun",
    gremlin: "PF2E.TraitGremlin",
    nymph: "PF2E.TraitNymph",
    fadrim: "PF2E.TraitFadrim",`,
    );
    const equipment = "}, equipmentTraits = {";
    source = replace(source, equipment, equipment + '\n    "true-name": "PF2E.TraitTrueName",');
    const handlers = "}, ITEM_ALTERATION_HANDLERS = {";
    return replace(
        source,
        handlers,
        handlers +
            `
    area: new ItemAlterationHandler({
        fields: {
            itemType: new fields$66.StringField({required: true, choices: ["spell"]}),
            mode: new fields$66.StringField({required: true, choices: ["override"]}),
            value: new fields$66.SchemaField({
                type: new fields$66.StringField({required: false, nullable: true, choices: EFFECT_AREA_SHAPES, initial: undefined}),
                size: new fields$66.NumberField({required: false, nullable: true, initial: undefined})
            }, {required: true, nullable: true, initial: null})
        },
        validateForItem(item, {value}) {
            if (value?.type == null && value?.size == null)
                return new validation.DataModelValidationFailure({message: "Expected an area type or size"});
        },
        handle(data) {
            if (!this.isValid(data)) return;
            const {item, alteration: {value}} = data;
            const type = value.type ?? item.system.area?.type ?? "burst";
            const size = value.size ?? item.system.area?.value ?? 5;
            item.system.area = {type, value: Math.max(5, Math.floor(size / 5) * 5)};
        }
    }),`,
    );
}

export function adaptTranslation(file, source) {
    if (file === "babele.js") {
        source = replace(
            source,
            "    Item: {",
            `    Item: {
        items: { path: "system.items", converter: "carefulMerge" },`,
        );
        source = replace(
            source,
            "const actorNameConverter = (d, t) =>",
            `function translatedName(data, translation, source) {
    const entry = feybound[source?._id];
    if (!entry || entry.original !== data) return translation;
    return translation === data || translation === data.replace(/^Effect: /, "Эффект: ") ? entry.name : translation;
}

const actorNameConverter = (d, t, source) =>`,
        );
        for (const setting of ["actorOriginalName", "itemOriginalName"]) {
            const tail = 'game.settings.get(MODULE_ID, "babeleSettings").has("' + setting + '")';
            source = replace(
                source,
                "        t,\n        " + tail,
                "        translatedName(d, t, source),\n        " + tail,
            );
        }
        source = replace(
            source,
            "export function descriptionConverter(data, translation) {",
            `export function descriptionConverter(data, translation, source) {
    const local = feybound[source?._id]?.description;
    if (local && translation === local.source) translation = local.text;`,
        );
        return 'import feybound from "./feybound.js";\n' + source;
    }
    if (file === "journal.js") {
        source = replace(source, "            showEdited,\n", "");
        source = replace(
            source,
            '    const showEdited = game.settings\n        .get(MODULE_ID, "babeleSettings")\n        .has("editorMark");\n',
            "",
        );
        return replace(source, "let result = { ...e };", "let result = { ...e, text: { ...e.text } };");
    }
    source = replace(source, "inPlace: false", "inplace: false");
    source = replace(
        source,
        "tc.translations[index.id] ??\n        tc.translations[item.name];",
        "tc.translations[index.id];",
    );
    source = replace(
        source,
        "    const spellLink =",
        "    if (!itemTranslation?.entry) return data;\n    const spellLink =",
    );
    source = replace(
        source,
        "    if (spell) {\n        res.system.spell",
        "    if (spell && spellTranslation?.entry) {\n        res.system.spell",
    );
    source = replace(
        source,
        "    const translations = tc.translation;\n    const babeleEntry",
        "    if (!tc) return undefined;\n    const translations = tc.translation;\n    const babeleEntry",
    );
    return source
        .replaceAll("UUIDObject?.collection.", "UUIDObject?.collection?.")
        .replace("UUIDObject?.collection?.index.get", "UUIDObject?.collection?.index?.get");
}


// Optional adapter for PF2e Automations 1.3.11, which bypasses decreaseCondition.
export function adaptAutomations(source) {
    return replace(source, "g=Math.max(o-f,c);",
        'g=Math.max(o-f,c,i.includes("self:effect:aura-of-despair")?1:0);');
}
