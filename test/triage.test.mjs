import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
import { classify } from "../mock-ai.mjs";

let server;
let baseUrl;

before(async () => {
  server = createApp({ classify, html: "<!doctype html>" });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function post(body, raw = false) {
  const response = await fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const MANUAL = { status: "manual_review", topic: null, draft: null };

test("valid request returns topic and draft", async () => {
  assert.deepEqual(await post({ text: "Когда будет доставка?" }), {
    status: 200,
    body: { status: "ready", topic: "delivery", draft: "Спасибо за обращение. Уточним детали заявки." },
  });
  assert.equal((await post({ text: "Какая цена?" })).body.topic, "pricing");
  assert.equal((await post({ text: "Привет" })).body.topic, "other");
});

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`model failure ${marker} -> manual_review`, async () => {
    assert.deepEqual(await post({ text: `Доставка ${marker}` }), { status: 200, body: MANUAL });
  });
}

test("model timeout -> manual_review within the 300 ms limit", async () => {
  const started = performance.now();
  const result = await post({ text: "Доставка [timeout]" });
  const elapsed = performance.now() - started;
  assert.deepEqual(result, { status: 200, body: MANUAL });
  assert.ok(elapsed < 700, `took ${Math.round(elapsed)} ms`);
});

test("model that ignores the abort signal is still cut off", async () => {
  const hanging = createApp({ classify: () => new Promise(() => {}), html: "" });
  await new Promise((resolve) => hanging.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${hanging.address().port}/api/triage`, {
      method: "POST",
      body: JSON.stringify({ text: "Привет" }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), MANUAL);
  } finally {
    hanging.closeAllConnections();
    await new Promise((resolve) => hanging.close(resolve));
  }
});

const invalidCases = [
  ["empty string", { text: "" }],
  ["whitespace only", { text: "   \n" }],
  ["missing text", {}],
  ["number", { text: 42 }],
  ["null text", { text: null }],
  ["array body", ["text"]],
  ["null body", null],
];
for (const [name, body] of invalidCases) {
  test(`invalid input: ${name} -> 400`, async () => {
    assert.deepEqual(await post(body), { status: 400, body: { status: "invalid_input" } });
  });
}

test("malformed JSON -> 400", async () => {
  assert.deepEqual(await post("{not json", true), { status: 400, body: { status: "invalid_input" } });
  assert.deepEqual(await post("", true), { status: 400, body: { status: "invalid_input" } });
});
