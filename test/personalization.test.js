import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProfile, normalizeSkills, resolveSkill } from "../src/shared/personalization.js";

test("profile normalization keeps only supported fields and sensitivity labels", () => {
  const profile = normalizeProfile({ fields: {
    name: { value: "  Asha  ", enabled: true },
    email: { value: "a@example.test", enabled: false },
    password: { value: "secret", enabled: true }
  } });
  assert.equal(profile.fields.name.value, "Asha");
  assert.equal(profile.fields.name.sensitivity, "personal");
  assert.equal(profile.fields.email.enabled, false);
  assert.equal(Object.hasOwn(profile.fields, "password"), false);
});

test("saved skills validate their action types and field mappings", () => {
  const [skill] = normalizeSkills([{ id: "s1", name: "Practice form", taskTemplate: "Fill my name", allowedActionTypes: ["fill"], fieldMappings: [{ targetLabel: "Full name", profileField: "name" }] }]);
  assert.equal(skill.enabled, true);
  assert.throws(() => normalizeSkills([{ ...skill, allowedActionTypes: ["submit"] }]), /supported actions/);
  assert.throws(() => normalizeSkills([{ ...skill, fieldMappings: [{ targetLabel: "Password", profileField: "password" }] }]), /mapping is invalid/);
});

test("skill resolution includes only enabled, non-empty mapped profile values", () => {
  const skill = { id: "s1", name: "Practice form", taskTemplate: "Fill my name", allowedActionTypes: ["fill"], fieldMappings: [{ targetLabel: "Full name", profileField: "name" }, { targetLabel: "Email", profileField: "email" }] };
  const resolved = resolveSkill(skill, { fields: { name: { value: "Asha", enabled: true }, email: { value: "a@example.test", enabled: false } } });
  assert.deepEqual(resolved.mappedValues, [{ targetLabel: "Full name", value: "Asha", profileField: "name" }]);
});
