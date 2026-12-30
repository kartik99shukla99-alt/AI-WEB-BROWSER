async function startActionTask(taskText, skillId = "", targetRefs = null) {
  const text = String(taskText || "").trim();
  if (!text) {
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = "Describe the browser task first.";
    return;
  }
  actionTaskId = crypto.randomUUID();
  currentActionTaskText = text;
  currentSkillId = skillId;
  currentActionTargetRestricted = Array.isArray(targetRefs);
  currentActionTargetRefs = currentActionTargetRestricted ? targetRefs.map((item) => ({ ...item })) : [];
  actionTaskRunning = true;
  pendingProposal = null;
  ui.pendingAction.hidden = true;
  ui.actionStart.disabled = true;
  ui.selectedPlanStart.disabled = true;
  ui.actionStop.disabled = false;
  ui.sessionStop.disabled = false;
  proposeNextAction(text, skillId);
}

function renderActionMap(map) {
  currentScannedMap = map || null;
  ui.actionMapList.replaceChildren();
  const elements = map?.elements || [];
  for (const element of elements) {
    const item = document.createElement("li");
    item.className = "detected-row";
    const focus = document.createElement("button");
    focus.type = "button";
    focus.className = "detected-focus";
    focus.setAttribute("aria-label", `Highlight ${element.role}: ${element.label}`);
    const number = document.createElement("span");
    number.className = "detected-number";
    number.textContent = String(element.number ?? elements.indexOf(element));
    const main = document.createElement("span");
    main.className = "detected-main";
    const label = document.createElement("strong");
    label.textContent = `${String(element.role || element.type || "control").toUpperCase()} — ${element.label || "Unlabeled control"}`;
    const detail = document.createElement("small");
    detail.textContent = `${element.state || "state unknown"} · ${element.safetyNote || (element.safeToInteract ? "Allowed after approval" : "Informational only or blocked")}`;
    main.append(label, detail);
    const affordance = document.createElement("span");
    affordance.className = `safe-pill${element.safeToInteract ? element.requiresConfirmation ? " confirmation" : " safe" : " blocked"}`;
    affordance.textContent = element.protectedField ? "Protected" : element.requiresConfirmation ? "Confirm ×2" : element.safeToInteract ? "Safe" : "View";
    focus.append(number, main, affordance);
    focus.addEventListener("click", async () => {
      if (!currentScannedMap) return;
      focus.disabled = true;
      try {
        const response = await callWorker("ACTION_FOCUS", { tabId: currentTabId, targetId: element.id, snapshotId: currentScannedMap.snapshotId });
        if (!response?.ok) throw new Error(response?.error || "Could not highlight this control.");
        ui.scanFeedback.className = "scan-feedback";
        ui.scanFeedback.textContent = `Highlighted ${element.label}.`;
      } catch (error) {
        ui.scanFeedback.className = "scan-feedback error";
        ui.scanFeedback.textContent = error.message || "Could not highlight this control.";
      } finally { focus.disabled = false; }
    });
    const targetButton = document.createElement("button");
    targetButton.type = "button";
    targetButton.className = "choose-target";
    const targetSelected = selectedActionTargetIds.has(element.id);
    targetButton.textContent = targetSelected ? "Selected" : "Use";
    targetButton.setAttribute("aria-pressed", String(targetSelected));
    targetButton.disabled = !element.safeToInteract;
    targetButton.setAttribute("aria-label", targetSelected ? `Remove ${element.label} from selected controls` : `Add ${element.label} to selected controls`);
    targetButton.title = element.safeToInteract ? "Toggle this control in the selected-controls plan" : "This control is blocked or informational only";
    targetButton.addEventListener("click", () => {
      if (selectedActionTargetIds.has(element.id)) selectedActionTargetIds.delete(element.id);
      else selectedActionTargetIds.add(element.id);
      renderActionMap(currentScannedMap);
    });
    item.append(focus, targetButton);
    ui.actionMapList.append(item);
  }
  ui.detectedControls.hidden = false;
  ui.detectedCount.textContent = String(elements.length);
  ui.scanCount.textContent = `${elements.length} ${elements.length === 1 ? "control" : "controls"}`;
  ui.scanDomain.textContent = map?.url ? new URL(map.url).host : "No page selected";
  ui.scanStatus.textContent = "Page scanned";
  ui.scanStatus.className = "scan-status ready";
  ui.clearBadges.disabled = !elements.length;
  const validSelectedTargets = elements.filter((item) => selectedActionTargetIds.has(item.id) && item.safeToInteract);
  ui.selectedTargetStatus.textContent = validSelectedTargets.length
    ? `${validSelectedTargets.length} control${validSelectedTargets.length === 1 ? "" : "s"} selected for the plan`
    : "Plan target: any safe detected control";
  ui.selectedPlanStart.disabled = actionTaskRunning || validSelectedTargets.length === 0;
  ui.selectedPlanStart.textContent = `Plan selected controls (${validSelectedTargets.length})`;
}

function renderActionPlan() {
  ui.actionPlanList.replaceChildren();
  if (!actionPlanSteps.length) {
    const empty = document.createElement("li");
    empty.className = "plan-empty";
    empty.textContent = "Approved and proposed steps will appear here.";
    ui.actionPlanList.append(empty);
    ui.currentStep.textContent = "No active step";
    return;
  }
  for (const [index, step] of actionPlanSteps.entries()) {
    const item = document.createElement("li");
    item.className = `plan-step ${step.status}`;
    const title = document.createElement("strong");
    const verb = { click: "Click", fill: "Enter text in", select: "Select in", check: "Check", uncheck: "Uncheck" }[step.type] || step.type;
    title.textContent = `${index + 1}. ${verb} ${step.label}`;
    const state = document.createElement("span");
    state.textContent = step.statusLabel || step.status;
    item.append(title, state);
    if (step.value) {
      const value = document.createElement("small");
      value.textContent = `Proposed value: ${step.value}`;
      item.append(value);
    }
    ui.actionPlanList.append(item);
  }
  const active = actionPlanSteps.findLastIndex((step) => ["awaiting", "running"].includes(step.status));
  ui.currentStep.textContent = active < 0 ? `${actionPlanSteps.length} step${actionPlanSteps.length === 1 ? "" : "s"} recorded` : `Step ${active + 1} of plan`;
}

function renderProposal(result) {
  pendingProposal = { id: result.proposalId, proposal: result.proposal, map: result.map };
  renderActionMap(result.map);
  const target = result.map.elements.find((item) => item.id === result.proposal.targetId);
  const verb = { click: "Click", fill: "Fill", select: "Choose", check: "Check", uncheck: "Uncheck" }[result.proposal.type] || result.proposal.type;
  ui.pendingTitle.textContent = `${verb}: ${target?.label || "Unknown control"}`;
  ui.pendingReason.textContent = result.proposal.reason;
  const hasValue = typeof result.proposal.value === "string";
  ui.pendingValue.hidden = !hasValue;
  ui.pendingValue.textContent = hasValue ? `Proposed value: ${result.proposal.value}` : "";
  ui.pendingAction.hidden = false;
  ui.approveAction.hidden = false;
  ui.confirmAction.hidden = true;
  ui.approvalNote.textContent = target?.requiresConfirmation
    ? `Consequential ${target.confirmationKind || "action"}: this step requires a second confirmation after approval.`
    : "Review the exact target and value. This approval expires if the page changes.";
  ui.approveAction.disabled = false;
  ui.skipAction.disabled = false;
  ui.actionStatus.textContent = "Review the proposal. Nothing will happen until you approve it.";
  actionPlanSteps.push({ id: result.proposalId, targetId: target?.id, label: target?.label || "Unknown control", type: result.proposal.type, value: result.proposal.value || "", status: "awaiting", statusLabel: "Awaiting your approval" });
  renderActionPlan();
}

async function scanCurrentPage() {
  ui.scanPage.disabled = true;
  selectedActionTargetIds.clear();
  ui.scanStatus.textContent = "Scanning…";
  ui.scanStatus.className = "scan-status scanning";
  ui.scanFeedback.textContent = "Finding visible interactive controls…";
  ui.scanFeedback.className = "scan-feedback";
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) throw new Error("No active browser tab is available.");
    currentTabId = tab.id;
    try {
      const pageUrl = new URL(tab.url || "");
      currentPageOrigin = ["http:", "https:"].includes(pageUrl.protocol) ? pageUrl.origin : "";
    } catch { currentPageOrigin = ""; }
    const access = await callWorker("CHECK_AGENT_ACCESS", { tabId: tab.id });
    if (!access?.ok) {
      const error = new Error(access?.error || "Browser actions are unavailable on this page.");
      error.code = access?.code;
      throw error;
    }
    const response = await callWorker("ACTION_SCAN", { tabId: tab.id });
    if (!response?.ok) {
      const error = new Error(response?.error || "Could not scan this page.");
      error.code = response?.code;
      throw error;
    }
    renderActionMap(response.map);
    ui.scanFeedback.textContent = response.map.elements.length
      ? "Numbered badges match the list. Click Use on each safe control you want, describe the task, then choose Plan selected controls."
      : "No visible interactive controls were found on this page.";
  } catch (error) {
    if (error?.code === "site_access_required") showSiteAccessPrompt(currentPageOrigin);
    currentScannedMap = null;
    ui.detectedControls.hidden = true;
    ui.scanCount.textContent = "0 controls";
    ui.selectedPlanStart.disabled = true;
    ui.selectedPlanStart.textContent = "Plan selected controls (0)";
    ui.selectedTargetStatus.textContent = "Plan target: any safe detected control";
    ui.scanDomain.textContent = "Current page unavailable";
    ui.scanStatus.textContent = error?.code || "Scan failed";
    ui.scanStatus.className = "scan-status failed";
    ui.scanFeedback.className = "scan-feedback error";
    ui.scanFeedback.textContent = error?.message || "Could not scan this page.";
  } finally { ui.scanPage.disabled = false; }
}

async function clearPageBadges() {
  ui.clearBadges.disabled = true;
  try {
    const response = await callWorker("ACTION_CLEAR_BADGES", { tabId: currentTabId });
    if (!response?.ok) throw new Error(response?.error || "Could not clear page badges.");
    currentScannedMap = null;
    selectedActionTargetIds.clear();
    ui.detectedControls.hidden = true;
    ui.scanCount.textContent = "0 controls";
    ui.detectedCount.textContent = "0";
    ui.selectedPlanStart.disabled = true;
    ui.selectedPlanStart.textContent = "Plan selected controls (0)";
    ui.scanStatus.textContent = "Badges cleared";
    ui.scanStatus.className = "scan-status";
    ui.scanFeedback.textContent = "Sahayak's page badges were removed.";
    ui.selectedTargetStatus.textContent = "Plan target: any safe detected control";
  } catch (error) {
    ui.scanFeedback.className = "scan-feedback error";
    ui.scanFeedback.textContent = error?.message || "Could not clear page badges.";
    ui.clearBadges.disabled = false;
  }
}

async function loadActionLog() {
  try {
    const response = await callWorker("GET_ACTION_LOG");
    const entries = response?.ok ? response.entries : [];
    ui.actionLogList.replaceChildren();
    for (const entry of entries.slice().reverse()) {
      const item = document.createElement("li");
      const time = new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const action = entry.type ? `${entry.type}${entry.target ? `: ${entry.target}` : ""}` : "task";
      item.textContent = `${time} - ${entry.status}${action ? ` (${action})` : ""}`;
      ui.actionLogList.append(item);
    }
  } catch {
    // Action history is optional and never controls action authorization.
  }
}

async function proposeNextAction() {
  if (!actionTaskRunning) return;
  ui.actionStatus.className = "phase-note";
  ui.actionStatus.textContent = "Checking visible controls and asking the model for one safe next step...";
  ui.approveAction.disabled = true;
  ui.skipAction.disabled = true;
  try {
    const response = await callWorker("ACTION_PROPOSE", {
      taskId: actionTaskId, taskText: currentActionTaskText, skillId: currentSkillId,
      ...(currentActionTargetRestricted ? { targetRefs: currentActionTargetRefs } : {})
    });
    if (!actionTaskRunning) return;
    if (!response?.ok) throw new Error(response?.error || "No safe action could be proposed.");
    renderActionMap(response.map);
    if (response.done) {
      pendingProposal = null;
      ui.pendingAction.hidden = true;
      actionTaskRunning = false;
      ui.actionStop.disabled = true;
      ui.sessionStop.disabled = true;
      ui.actionStart.disabled = false;
      renderActionMap(currentScannedMap);
      ui.actionStatus.textContent = response.reason || "Sahayak has no more safe actions to propose.";
      await loadActionLog();
      return;
    }
    renderProposal(response);
  } catch (error) {
    if (!actionTaskRunning) return;
    ui.pendingAction.hidden = true;
    actionTaskRunning = false;
    ui.actionStop.disabled = true;
    ui.sessionStop.disabled = true;
    ui.actionStart.disabled = false;
    renderActionMap(currentScannedMap);
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "No safe action could be proposed.";
    await loadActionLog();
  }
}

async function stopActionTask() {
  if (!actionTaskRunning) return;
  const taskId = actionTaskId;
  actionTaskRunning = false;
  for (const step of actionPlanSteps) if (step.status === "awaiting") { step.status = "stopped"; step.statusLabel = "Stopped"; }
  renderActionPlan();
  pendingProposal = null;
  ui.pendingAction.hidden = true;
  ui.actionStop.disabled = true;
  ui.sessionStop.disabled = true;
  ui.actionStart.disabled = false;
  renderActionMap(currentScannedMap);
  ui.actionStatus.textContent = "Stopping this task...";
  try {
    await callWorker("ACTION_STOP", { taskId });
  } catch {
    // The panel has locally stopped, so a late model result will not be approved.
  } finally {
    ui.actionStatus.textContent = "Task stopped. No next action will be proposed.";
    await loadActionLog();
  }
}

ui.actionStart.addEventListener("click", () => {
  actionPlanSteps = [];
  renderActionPlan();
  startActionTask(ui.actionTask.value);
});
ui.selectedPlanStart.addEventListener("click", () => {
  const taskText = ui.actionTask.value.trim();
  if (!taskText) {
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = "Describe what to do with the selected controls first.";
    ui.actionTask.focus();
    return;
  }
  const targets = currentScannedMap?.elements.filter((item) => selectedActionTargetIds.has(item.id) && item.safeToInteract) || [];
  if (!targets.length) return;
  if (actionTaskRunning) return;
  actionPlanSteps = [];
  renderActionPlan();
  startActionTask(taskText, "", targets.map(({ id, label, role, type }) => ({ id, label, role, type })));
});
ui.scanPage.addEventListener("click", scanCurrentPage);
ui.clearBadges.addEventListener("click", clearPageBadges);
ui.actionStop.addEventListener("click", stopActionTask);
ui.sessionStop.addEventListener("click", stopActionTask);
ui.refreshActionLog.addEventListener("click", loadActionLog);
async function approvePendingAction(confirmed = false) {
  if (!pendingProposal || !actionTaskRunning) return;
  const current = pendingProposal;
  const step = actionPlanSteps.find((item) => item.id === current.id);
  ui.approveAction.disabled = true;
  ui.confirmAction.disabled = true;
  ui.skipAction.disabled = true;
  ui.actionStatus.textContent = confirmed ? "Checking your extra confirmation and performing the action..." : "Checking the proposed action...";
  try {
    const response = await callWorker("ACTION_APPROVE", { proposalId: current.id, confirmed });
    if (!response?.ok) throw new Error(response?.error || "The action was not performed.");
    if (response.requiresConfirmation) {
      ui.approveAction.hidden = true;
      ui.confirmAction.hidden = false;
      ui.confirmAction.disabled = false;
      ui.skipAction.disabled = false;
      ui.approvalNote.textContent = `This action may submit or send information: ${response.target || "the selected control"}. Confirm only if you intend to do that.`;
      ui.actionStatus.textContent = "A second confirmation is required for this consequential action.";
      return;
    }
    pendingProposal = null;
    if (step) { step.status = "running"; step.statusLabel = "Executing approved action"; renderActionPlan(); }
    if (step?.targetId) currentActionTargetRefs = currentActionTargetRefs.filter((item) => item.id !== step.targetId);
    if (step) { step.status = "completed"; step.statusLabel = "Completed"; renderActionPlan(); }
    ui.pendingAction.hidden = true;
    await loadActionLog();
    if (response.pageChanged) {
      actionTaskRunning = false;
      ui.actionStop.disabled = true;
      ui.sessionStop.disabled = true;
      ui.actionStart.disabled = false;
      ui.actionStatus.textContent = "The page changed after the approved action. The task stopped; review the new page before continuing.";
      return;
    }
    ui.actionStatus.textContent = "Approved action performed. Refreshing controls for the next step...";
    await proposeNextAction();
  } catch (error) {
    if (step) { step.status = "failed"; step.statusLabel = "Failed"; renderActionPlan(); }
    actionTaskRunning = false;
    ui.actionStop.disabled = true;
    ui.sessionStop.disabled = true;
    ui.actionStart.disabled = false;
    ui.pendingAction.hidden = true;
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "The action was not performed.";
    await loadActionLog();
  }
}
ui.approveAction.addEventListener("click", () => approvePendingAction(false));
ui.confirmAction.addEventListener("click", () => approvePendingAction(true));
ui.skipAction.addEventListener("click", async () => {
  if (!pendingProposal || !actionTaskRunning) return;
  const current = pendingProposal;
  pendingProposal = null;
  ui.approveAction.hidden = false;
  ui.confirmAction.hidden = true;
  const step = actionPlanSteps.find((item) => item.id === current.id);
  if (step) { step.status = "skipped"; step.statusLabel = "Skipped"; renderActionPlan(); }
  if (step?.targetId) currentActionTargetRefs = currentActionTargetRefs.filter((item) => item.id !== step.targetId);
  ui.pendingAction.hidden = true;
  ui.actionStatus.textContent = "Skipped. Finding a different next step...";
  try {
    const response = await callWorker("ACTION_SKIP", { proposalId: current.id });
    if (!response?.ok) throw new Error(response?.error || "Could not skip the proposal.");
    await loadActionLog();
    await proposeNextAction();
  } catch (error) {
    actionTaskRunning = false;
    ui.actionStop.disabled = true;
    ui.sessionStop.disabled = true;
    ui.actionStart.disabled = false;
    ui.actionStatus.className = "phase-note error";
    ui.actionStatus.textContent = error?.message || "Could not skip the proposal.";
  }
});

