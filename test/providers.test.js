import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSystemInstruction,
  buildTaskPrompt,
  callGeminiText,
  callGeminiImage,
  callGeminiYouTube,
  callGroqText,
  normalizeProviderSettings,
  normalizeYouTubeUrl,
  runAssistantTask,
  runActionProposal,
  validateActionProposal
} from "../src/background/providers.js";

function jsonResponse(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

test("YouTube URLs are reduced to one canonical supported video URL", () => {
  assert.equal(normalizeYouTubeUrl("https://youtu.be/abcdefghijk?t=20"), "https://www.youtube.com/watch?v=abcdefghijk");
  assert.equal(normalizeYouTubeUrl("https://www.youtube.com/shorts/abcdefghijk?feature=share"), "https://www.youtube.com/watch?v=abcdefghijk");
  assert.equal(normalizeYouTubeUrl("https://youtube.com/watch?v=abcdefghijk&list=playlist"), "https://www.youtube.com/watch?v=abcdefghijk");
  assert.equal(normalizeYouTubeUrl("https://youtube.com.evil.test/watch?v=abcdefghijk"), null);
  assert.equal(normalizeYouTubeUrl("https://youtube.com/watch?v=short"), null);
});

test("provider settings accept only known providers and safe model IDs", () => {
  assert.equal(normalizeProviderSettings({ provider: "groq" }).provider, "groq");
  assert.throws(() => normalizeProviderSettings({ provider: "custom" }), /Choose Gemini or Groq/);
  assert.throws(() => normalizeProviderSettings({ geminiModel: "https://attacker.test" }), /valid Gemini model/);
});

test("system and task prompts specify language and page-only grounding", () => {
  assert.match(buildSystemInstruction("hinglish"), /Hinglish/);
  const prompt = buildTaskPrompt({ task: "ask", userText: "What is the date?", pageContext: { title: "Page", url: "https://example.com", text: "The date is April 2." } });
  assert.match(prompt, /Current page text/);
  assert.match(prompt, /The date is April 2/);
  assert.throws(() => buildTaskPrompt({ task: "arbitrary" }), /not supported/);
});

test("Gemini text request uses the API key header and extracts generated text", async () => {
  let captured;
  const answer = await callGeminiText({ apiKey: "secret-test-key", model: "gemini-3.5-flash-lite", systemInstruction: "system", userPrompt: "question" }, async (url, options) => {
    captured = { url, options };
    return jsonResponse({ candidates: [{ content: { parts: [{ text: "Grounded answer" }] } }] });
  });
  assert.equal(answer, "Grounded answer");
  assert.match(captured.url, /gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(captured.options.headers["x-goog-api-key"], "secret-test-key");
  assert.equal(captured.url.includes("secret-test-key"), false);
});

test("Groq request uses chat completions and bearer authentication", async () => {
  let captured;
  const answer = await callGroqText({ apiKey: "groq-secret", model: "llama/test", systemInstruction: "system", userPrompt: "question" }, async (url, options) => {
    captured = { url, options };
    return jsonResponse({ choices: [{ message: { content: "Fallback answer" } }] });
  });
  assert.match(captured.url, /api\.groq\.com\/openai\/v1\/chat\/completions$/);
  assert.equal(captured.options.headers.Authorization, "Bearer groq-secret");
  assert.equal(answer, "Fallback answer");
});

test("Gemini rate limit returns a user-readable error", async () => {
  await assert.rejects(
    callGeminiText({ apiKey: "key", model: "gemini-model", systemInstruction: "system", userPrompt: "question" }, async () => jsonResponse({}, 429)),
    /rate limit or quota/
  );
});

test("Groq fallback runs only when explicitly enabled", async () => {
  const settings = { provider: "gemini", geminiApiKey: "gemini-key", groqApiKey: "groq-key", fallbackToGroq: true };
  const urls = [];
  const response = await runAssistantTask(settings, { task: "ask", userText: "Question", pageContext: { title: "T", url: "https://example.com", text: "Context" }, language: "en" }, async (url) => {
    urls.push(url);
    return urls.length === 1 ? jsonResponse({}, 503) : jsonResponse({ choices: [{ message: { content: "Fallback result" } }] });
  });
  assert.deepEqual(response, { answer: "Fallback result", provider: "groq", fallbackUsed: true });
  assert.equal(urls.length, 2);
});

test("public YouTube summaries use Gemini video input", async () => {
  let captured;
  const answer = await callGeminiYouTube({ apiKey: "key", url: "https://youtu.be/abcdefghijk", language: "en" }, async (url, options) => {
    captured = { url, body: JSON.parse(options.body) };
    return jsonResponse({ output_text: "Video summary" });
  });
  assert.equal(answer, "Video summary");
  assert.match(captured.url, /\/interactions$/);
  assert.equal(captured.body.input[1].uri, "https://www.youtube.com/watch?v=abcdefghijk");
});

test("screenshot questions send a bounded image payload to Gemini vision", async () => {
  let captured;
  const answer = await callGeminiImage({
    apiKey: "key", model: "gemini-3.8-flash", question: "What does the chart show?",
    imageDataUrl: "data:image/jpeg;base64,QUJD", language: "en"
  }, async (url, options) => {
    captured = { url, body: JSON.parse(options.body) };
    return jsonResponse({ candidates: [{ content: { parts: [{ text: "The chart shows a rising trend." }] } }] });
  });
  assert.equal(answer, "The chart shows a rising trend.");
  assert.match(captured.url, /gemini-3\.8-flash:generateContent$/);
  assert.match(captured.body.contents[0].parts[0].text, /What does the chart show/);
  assert.equal(captured.body.contents[0].parts[1].inlineData.mimeType, "image/jpeg");
  assert.equal(captured.body.contents[0].parts[1].inlineData.data, "QUJD");
});

test("action proposal validation permits only one mapped, allowed operation", () => {
  const actionMap = { elements: [
    { id: "e1", label: "Name", allowedActions: ["fill"] },
    { id: "e2", label: "Country", allowedActions: ["select"], options: ["India", "Nepal"] },
    { id: "e3", label: "Terms", allowedActions: [] },
    { id: "e4", label: "Newsletter", allowedActions: ["uncheck"] }
  ] };
  assert.deepEqual(validateActionProposal('{"type":"fill","targetId":"e1","value":"Asha","reason":"Enter requested name"}', actionMap), {
    type: "fill", targetId: "e1", value: "Asha", reason: "Enter requested name"
  });
  assert.throws(() => validateActionProposal('{"type":"click","targetId":"e3","reason":"Click"}', actionMap), /not available/);
  assert.throws(() => validateActionProposal('{"type":"select","targetId":"e2","value":"Other","reason":"Choose"}', actionMap), /not in the dropdown/);
  assert.deepEqual(validateActionProposal('{"type":"uncheck","targetId":"e4","reason":"Turn off optional newsletter"}', actionMap), {
    type: "uncheck", targetId: "e4", reason: "Turn off optional newsletter"
  });
  assert.throws(() => validateActionProposal('{"type":"fill","targetId":"e1","value":"x","reason":"Fill","script":"alert(1)"}', actionMap), /unexpected action data/);
  assert.deepEqual(validateActionProposal('{"type":"done","reason":"No safe step"}', actionMap), { type: "done", reason: "No safe step" });
});

test("saved skill proposals cannot exceed allowed actions or invent mapped values", () => {
  const actionMap = { elements: [{ id: "e1", label: "Email address", role: "input", allowedActions: ["fill"] }] };
  const skill = { allowedActionTypes: ["fill"], mappedValues: [{ targetLabel: "Email", value: "a@example.test", profileField: "email" }] };
  assert.deepEqual(validateActionProposal('{"type":"fill","targetId":"e1","value":"a@example.test","reason":"Use mapped email"}', actionMap, skill), {
    type: "fill", targetId: "e1", value: "a@example.test", reason: "Use mapped email"
  });
  assert.throws(() => validateActionProposal('{"type":"fill","targetId":"e1","value":"other@example.test","reason":"Use email"}', actionMap, skill), /mapped profile value/);
  assert.throws(() => validateActionProposal('{"type":"click","targetId":"e1","reason":"Click"}', actionMap, skill), /not allowed by the selected saved skill/);
});

test("action planner returns a proposal only after matching a safe map entry", async () => {
  let body;
  const result = await runActionProposal({ provider: "gemini", geminiApiKey: "key" }, {
    taskText: "Enter my name", language: "en", pageContext: { title: "Practice", url: "https://example.com", text: "A sample form" },
    actionMap: { snapshotId: "snapshot-1", url: "https://example.com", elements: [{ id: "e1", label: "Name", role: "input", allowedActions: ["fill"] }] }
  }, async (_url, options) => {
    body = JSON.parse(options.body);
    return jsonResponse({ candidates: [{ content: { parts: [{ text: '{"type":"fill","targetId":"e1","value":"Asha","reason":"Enter the requested name"}' }] } }] });
  });
  assert.equal(result.proposal.type, "fill");
  assert.match(body.systemInstruction.parts[0].text, /Return exactly one JSON object/);
  assert.match(body.contents[0].parts[0].text, /Interactive map/);
});

test("consequential actions require explicit task intent before a second confirmation", async () => {
  const map = { snapshotId: "snapshot-confirm", url: "http://127.0.0.1:4173/safety.html", elements: [
    { id: "e1", label: "Submit", role: "button", allowedActions: ["click"], requiresConfirmation: true, confirmationKind: "submit" }
  ] };
  const fetchImpl = async () => jsonResponse({ candidates: [{ content: { parts: [{ text: '{"type":"click","targetId":"e1","reason":"Submit the form"}' }] } }] });
  await assert.rejects(runActionProposal({ provider: "gemini", geminiApiKey: "key" }, {
    taskText: "Fill out this form", language: "en", pageContext: { title: "Practice", url: map.url, text: "Practice form" }, actionMap: map
  }, fetchImpl), /does not explicitly request this submit action/i);
  await assert.rejects(runActionProposal({ provider: "gemini", geminiApiKey: "key" }, {
    taskText: "Do not submit this form", language: "en", pageContext: { title: "Practice", url: map.url, text: "Practice form" }, actionMap: map
  }, fetchImpl), /does not explicitly request this submit action/i);
  const result = await runActionProposal({ provider: "gemini", geminiApiKey: "key" }, {
    taskText: "Submit this practice form", language: "en", pageContext: { title: "Practice", url: map.url, text: "Practice form" }, actionMap: map
  }, fetchImpl);
  assert.equal(result.proposal.type, "click");
});
