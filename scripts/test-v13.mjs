import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adaptRuntime, adaptAutomations } from "./v13-runtime.mjs";

const data = process.env.FOUNDRY_DATA ?? ".";
const runtime = readFileSync(data + "/Data/systems/pf2e/pf2e.mjs", "utf8");
const bundle = runtime.includes("flags.xdy-pf2e-workbench.condition.frightened.min") ? runtime : adaptRuntime(runtime);

test("v13 supplies an effect to the aura default", () => {
    const initial = bundle.match(/includesSelf: new fields\$64\.BooleanField\(\{[^}]*initial: __name\((.+), "initial"\)/)[1];
    const defaultSelf = Function("return " + initial)();
    assert.equal(defaultSelf({ affects: "allies" }), true);
    assert.equal(defaultSelf({ affects: "all" }), true);
    assert.equal(defaultSelf({ affects: "enemies" }), false);
});

test("area overrides preserve unspecified dimensions", () => {
    const handler = bundle.split("area: new ItemAlterationHandler({")[1].split('"area-size":')[0];
    const body = handler.split("handle(data) {")[1].split("\n        }")[0];
    const apply = Function("data", body).bind({ isValid: () => true });
    const item = { system: { area: { type: "burst", value: 30 } } };
    apply({ item, alteration: { value: { type: "cone" } } });
    assert.deepEqual(item.system.area, { type: "cone", value: 30 });
    apply({ item, alteration: { value: { size: 12 } } });
    assert.deepEqual(item.system.area, { type: "cone", value: 10 });
});

test("Trick Magic Item uses the better of spellcasting and skill-derived proficiency", () => {
    const expression = bundle.match(/trickRank = (Math\.max\(.*?\)), levelProficiencyBonus/)[1];
    const rank = Function("actor", "skillRank", "return " + expression);
    const caster = { spellcasting: { base: { rank: 3 } } };
    assert.equal(rank(caster, 2), 3);
    const novice = { spellcasting: { base: { rank: 0 } } };
    assert.deepEqual([1, 2, 3, 4].map(skill => rank(novice, skill)), [0, 0, 1, 2]);
});

test("only active Aura of Despair sets a Workbench minimum without inflicting fear", () => {
    const body = bundle.split("this.system.expired = this.remainingDuration.expired;")[1].split("\n\t}")[0];
    const prepare = Function(body);
    const effect = { slug: "effect-aura-of-despair", system: { rules: [] }, isExpired: false };
    prepare.call({ ...effect, isExpired: true });
    prepare.call({ ...effect, slug: "effect-other" });
    assert.deepEqual(effect.system.rules, []);
    prepare.call(effect);
    prepare.call(effect);
    assert.deepEqual(effect.system.rules, [{
        key: "ActiveEffectLike", mode: "upgrade", path: "flags.xdy-pf2e-workbench.condition.frightened.min", value: 1
    }]);
});

test("Automations respects both the aura floor and stronger minimums", () => {
    const formula = adaptAutomations("g=Math.max(o-f,c);").slice(2);
    const next = Function("o", "f", "c", "i", "return " + formula);
    const affected = ["self:effect:aura-of-despair"];
    assert.equal(next(2, 1, 0, affected), 1);
    assert.equal(next(1, 1, 0, affected), 1);
    assert.equal(next(2, 2, 0, affected), 1);
    assert.equal(next(3, 2, 2, affected), 2);
    assert.equal(next(1, 1, 0, []), 0);
});
