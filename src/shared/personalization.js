export const PROFILE_FIELDS = Object.freeze({
  name: { label: "Name", sensitivity: "personal", maxLength: 120 },
  email: { label: "Email", sensitivity: "contact", maxLength: 254 },
  phone: { label: "Phone", sensitivity: "contact", maxLength: 40 }
});

const ALLOWED_ACTIONS = new Set(["click", "fill", "select", "check", "uncheck"]);
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function normalizeProfile(input = {}) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const fields = {};
  for (const [id, definition] of Object.entries(PROFILE_FIELDS)) {
    const field = source.fields?.[id] || {};
    fields[id] = {
      value: typeof field.value === "string" ? field.value.trim().slice(0, definition.maxLength) : "",
      enabled: field.enabled === true,
      sensitivity: definition.sensitivity
    };
  }
  return { version: 1, fields };
}

export function normalizeSkills(input) {
  if (!Array.isArray(input)) throw new Error("Saved skills must be a list.");
  if (input.length > 20) throw new Error("You can save up to 20 skills.");
  const ids = new Set();
  return input.map((raw) => {
    if (!raw || typeof raw !== "object" || !ID_PATTERN.test(raw.id || "")) throw new Error("A saved skill has an invalid ID.");
    if (ids.has(raw.id)) throw new Error("Saved skill IDs must be unique.");
    ids.add(raw.id);
    const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
    const taskTemplate = typeof raw.taskTemplate === "string" ? raw.taskTemplate.trim().slice(0, 1_000) : "";
    if (!name || !taskTemplate) throw new Error("Each skill needs a name and task template.");
    if (!Array.isArray(raw.allowedActionTypes) || raw.allowedActionTypes.length === 0 ||
        raw.allowedActionTypes.some((type) => !ALLOWED_ACTIONS.has(type))) {
      throw new Error("Choose supported actions for every saved skill.");
    }
    const fieldMappings = Array.isArray(raw.fieldMappings) ? raw.fieldMappings.slice(0, 5).map((mapping) => {
      if (!mapping || typeof mapping.targetLabel !== "string" || !mapping.targetLabel.trim() ||
          !Object.hasOwn(PROFILE_FIELDS, mapping.profileField)) throw new Error("A skill field mapping is invalid.");
      return { targetLabel: mapping.targetLabel.trim().slice(0, 120), profileField: mapping.profileField };
    }) : [];
    return { id: raw.id, name, taskTemplate, allowedActionTypes: [...new Set(raw.allowedActionTypes)], fieldMappings, enabled: raw.enabled !== false };
  });
}

export function resolveSkill(skill, profile) {
  const normalized = normalizeSkills([skill])[0];
  const normalizedProfile = normalizeProfile(profile);
  const mappedValues = normalized.fieldMappings.flatMap((mapping) => {
    const field = normalizedProfile.fields[mapping.profileField];
    if (!field.enabled || !field.value) return [];
    return [{ targetLabel: mapping.targetLabel, value: field.value, profileField: mapping.profileField }];
  });
  return { ...normalized, mappedValues };
}
