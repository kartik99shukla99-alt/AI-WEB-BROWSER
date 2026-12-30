function readProfile() {
  const fields = {};
  for (const [id, [valueKey, enabledKey]] of Object.entries(profileInputMap)) {
    fields[id] = { value: ui[valueKey].value.trim(), enabled: ui[enabledKey].checked };
  }
  return { version: 1, fields };
}

function renderSkills() {
  ui.existingSkill.replaceChildren(new Option("New skill", ""));
  ui.skillList.replaceChildren();
  for (const skill of savedSkills) {
    ui.existingSkill.add(new Option(skill.name, skill.id));
    const row = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = skill.name;
    const status = document.createElement("span");
    status.textContent = skill.enabled ? `Enabled · ${skill.allowedActionTypes.join(", ")}` : "Disabled";
    const edit = document.createElement("button");
    edit.type = "button"; edit.className = "text-button"; edit.textContent = "Edit";
    edit.addEventListener("click", () => { ui.existingSkill.value = skill.id; populateSkillEditor(skill); });
    const toggle = document.createElement("button");
    toggle.type = "button"; toggle.className = "text-button"; toggle.textContent = skill.enabled ? "Disable" : "Enable";
    toggle.addEventListener("click", async () => {
      skill.enabled = !skill.enabled;
      await persistSkills(`${skill.enabled ? "Enabled" : "Disabled"} ${skill.name}.`);
    });
    const run = document.createElement("button");
    run.type = "button"; run.className = "secondary-button"; run.textContent = "Use skill";
    run.disabled = !skill.enabled;
    run.addEventListener("click", () => startActionTask(skill.taskTemplate, skill.id));
    row.append(title, status, edit, toggle, run);
    ui.skillList.append(row);
  }
}

function populateSkillEditor(skill) {
  ui.skillName.value = skill?.name || "";
  ui.skillTemplate.value = skill?.taskTemplate || "";
  const actions = new Set(skill?.allowedActionTypes || ["fill"]);
  document.querySelectorAll(".skill-action-types input").forEach((input) => { input.checked = actions.has(input.value); });
  const mapping = skill?.fieldMappings?.[0];
  ui.skillMapLabel.value = mapping?.targetLabel || "";
  ui.skillMapField.value = mapping?.profileField || "";
}

async function persistSkills(message) {
  try {
    const response = await callWorker("SAVE_SKILLS", { skills: savedSkills });
    if (!response?.ok) throw new Error(response?.error || "Saved skills could not be updated.");
    savedSkills = response.skills;
    renderSkills();
    ui.skillStatus.textContent = message;
    ui.skillStatus.className = "inline-status";
  } catch (error) {
    ui.skillStatus.textContent = error?.message || "Saved skills could not be updated.";
    ui.skillStatus.className = "inline-status error";
  }
}

ui.saveProfile.addEventListener("click", async () => {
  ui.saveProfile.disabled = true;
  try {
    const response = await callWorker("SAVE_PROFILE", { profile: readProfile() });
    if (!response?.ok) throw new Error(response?.error || "Profile could not be saved.");
    ui.profileStatus.className = "inline-status";
    ui.profileStatus.textContent = "Profile saved locally in this Chrome profile.";
    queueCloudSync();
  } catch (error) {
    ui.profileStatus.className = "inline-status error";
    ui.profileStatus.textContent = error?.message || "Profile could not be saved.";
  } finally { ui.saveProfile.disabled = false; }
});
ui.clearProfile.addEventListener("click", async () => {
  const empty = { version: 1, fields: { name: { value: "", enabled: false }, email: { value: "", enabled: false }, phone: { value: "", enabled: false } } };
  const response = await callWorker("SAVE_PROFILE", { profile: empty });
  if (!response?.ok) { ui.profileStatus.textContent = response?.error || "Profile could not be cleared."; return; }
  for (const [valueKey, enabledKey] of Object.values(profileInputMap)) { ui[valueKey].value = ""; ui[enabledKey].checked = false; }
  ui.profileStatus.textContent = "Profile cleared from this Chrome profile.";
  queueCloudSync();
});
ui.existingSkill.addEventListener("change", () => {
  populateSkillEditor(savedSkills.find((skill) => skill.id === ui.existingSkill.value));
});
ui.saveSkill.addEventListener("click", async () => {
  const selected = savedSkills.find((skill) => skill.id === ui.existingSkill.value);
  const name = ui.skillName.value.trim();
  const taskTemplate = ui.skillTemplate.value.trim();
  const allowedActionTypes = [...document.querySelectorAll(".skill-action-types input:checked")].map((input) => input.value);
  const fieldMappings = ui.skillMapField.value && ui.skillMapLabel.value.trim()
    ? [{ targetLabel: ui.skillMapLabel.value.trim(), profileField: ui.skillMapField.value }] : [];
  const skill = { id: selected?.id || crypto.randomUUID(), name, taskTemplate, allowedActionTypes, fieldMappings, enabled: selected?.enabled !== false };
  const index = savedSkills.findIndex((item) => item.id === skill.id);
  if (index < 0) savedSkills.push(skill); else savedSkills[index] = skill;
  await persistSkills("Saved skill updated locally. Each proposed browser action still needs approval.");
  queueCloudSync();
  ui.existingSkill.value = skill.id;
});
ui.clearSkills.addEventListener("click", async () => {
  savedSkills = [];
  ui.existingSkill.value = "";
  populateSkillEditor(null);
  await persistSkills("All saved skills cleared from this Chrome profile.");
  queueCloudSync();
});

