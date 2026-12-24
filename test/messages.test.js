import test from "node:test";
import assert from "node:assert/strict";
import { isMessage, makeMessage, MessageType, MESSAGE_VERSION } from "../src/shared/messages.js";

test("makeMessage creates a versioned message with an object payload", () => {
  assert.deepEqual(makeMessage(MessageType.PAGE_EXTRACT), {
    version: MESSAGE_VERSION,
    type: MessageType.PAGE_EXTRACT,
    payload: {}
  });
  assert.deepEqual(makeMessage(MessageType.SAVE_PREFERENCE, { language: "en" }).payload, { language: "en" });
});

test("isMessage matches only the expected version and type", () => {
  const message = makeMessage(MessageType.PAGE_EXTRACT);
  assert.equal(isMessage(message, MessageType.PAGE_EXTRACT), true);
  assert.equal(isMessage(message, MessageType.SAVE_PREFERENCE), false);
  assert.equal(isMessage({ ...message, version: 2 }, MessageType.PAGE_EXTRACT), false);
  assert.equal(isMessage({ ...message, payload: [] }, MessageType.PAGE_EXTRACT), false);
  assert.equal(isMessage({ ...message, payload: null }, MessageType.PAGE_EXTRACT), false);
  assert.equal(isMessage(null, MessageType.PAGE_EXTRACT), false);
});

test("makeMessage rejects malformed message data", () => {
  assert.throws(() => makeMessage(null), TypeError);
  assert.throws(() => makeMessage("REQUEST", []), TypeError);
});
