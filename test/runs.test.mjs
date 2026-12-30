import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { listen, startApp, until } from "./helpers.mjs";

let app;
let agentKey;

before(async () => {
  app = await startApp();
  agentKey = await app.createKey("agent");
});

after(() => app.close());

const post = (path, body, key = agentKey) => app.api("POST", path, body, key);
const get = async (path) => (await app.api("GET", path)).body;

test("a run is recorded step by step", async () => {
  const { body: run } = await post("/runs", { agent: "Reporter", name: "Weekly report", input: "Last week" });
  await post(`/runs/${run.id}/steps`, { kind: "model", name: "small-1", input: "Plan", output: "Read the sheet", tokens: 120, duration: 800 });
  await post(`/runs/${run.id}/steps`, { kind: "tool", name: "send_email", input: "{}", problem: "Unknown list", duration: 90 });
  const { body: finished } = await post(`/runs/${run.id}/finish`, { problem: "The email went nowhere" });
  assert.deepEqual([finished.status, finished.steps, finished.tokens], ["failed", 2, 120]);
  assert.equal((await post(`/runs/${run.id}/finish`, { output: "ok" })).status, 409);
  const { timeline } = await get(`/runs/${run.id}`);
  assert.deepEqual(timeline.map(({ name, problem }) => [name, problem]), [["small-1", null], ["send_email", "Unknown list"]]);
  assert.equal((await get("/runs?status=failed")).runs[0].id, run.id);
  assert.match(await (await app.get(`/runs/${run.id}`)).text(), /data-start="1"/);
});

const nano = (milliseconds) => `${1_800_000_000_000 + milliseconds}000000`;
const text = (key, value) => ({ key, value: { stringValue: value } });
const count = (key, value) => ({ key, value: { intValue: String(value) } });

const batch = (spans) => ({ resourceSpans: [{ resource: { attributes: [text("service.name", "shop-agent")] }, scopeSpans: [{ spans }] }] });

const sendTraces = (body) =>
  fetch(`${app.url}/v1/traces`, { method: "POST", headers: { Authorization: `Bearer ${agentKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("OpenTelemetry traces become runs, even in pieces and twice", async () => {
  const child = {
    traceId: "t1", spanId: "s2", parentSpanId: "s1", name: "chat small-1", startTimeUnixNano: nano(100), endTimeUnixNano: nano(900),
    attributes: [text("gen_ai.operation.name", "chat"), text("gen_ai.request.model", "small-1"), count("gen_ai.usage.input_tokens", 50), count("gen_ai.usage.output_tokens", 7)],
  };
  const tool = {
    traceId: "t1", spanId: "s3", parentSpanId: "s1", name: "execute_tool refund", startTimeUnixNano: nano(900), endTimeUnixNano: nano(950),
    attributes: [text("gen_ai.operation.name", "execute_tool"), text("gen_ai.tool.name", "refund")], status: { code: 2, message: "No such order" },
  };
  const root = { traceId: "t1", spanId: "s1", name: "Answer a customer", startTimeUnixNano: nano(0), endTimeUnixNano: nano(1000), attributes: [text("gen_ai.agent.name", "Support")] };
  assert.equal((await sendTraces(batch([child, tool]))).status, 200);
  assert.equal((await sendTraces(batch([child, root]))).status, 200);
  const [run] = (await get("/runs?limit=200")).runs.filter(({ name }) => name === "Answer a customer");
  assert.deepEqual([run.status, run.steps, run.tokens, run.finishedAt - run.startedAt], ["done", 2, 57, 900]);
  const { timeline } = await get(`/runs/${run.id}`);
  assert.deepEqual(timeline.map(({ kind, name, problem, duration }) => [kind, name, problem, duration]), [["model", "small-1", null, 800], ["tool", "refund", "No such order", 50]]);
  assert.equal((await fetch(`${app.url}/v1/traces`, { method: "POST", body: "{}" })).status, 401);
});

test("a failure becomes a test that catches it again", async () => {
  let answer = "Your refund is on its way";
  const agent = await listen(({ body }) => ({ body: `${body.input}: ${answer}` }));
  const { body: added } = await app.api("POST", "/tests", { name: "Refunds need an order number", url: agent.url, input: "I want a refund", contains: ["order number"], lacks: ["on its way"] });
  const { body: failed } = await post(`/tests/${added.id}/run`);
  assert.deepEqual([failed.status, failed.missed.length], ["failed", 2]);
  assert.match(await (await app.get("/runs")).text(), /class="count">1</);
  answer = "What’s your ORDER NUMBER?";
  assert.equal((await post(`/tests/${added.id}/run`)).body.status, "passed");
  await agent.close();
  assert.match((await post(`/tests/${added.id}/run`)).body.output, /didn’t answer/);
});

test("a test needs something to check", async () => {
  const response = await app.post("/tests", { name: "Empty", url: "https://example.com", input: "Hi" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.field, "contains");
});

test("an agent can’t delete what it did", async () => {
  const { body: run } = await post("/runs", { agent: "Reporter", name: "Secret work" });
  assert.equal((await app.api("DELETE", `/runs/${run.id}`, null, agentKey)).status, 403);
  assert.equal((await app.api("DELETE", `/runs/${run.id}`)).status, 200);
  assert.equal((await app.api("GET", `/runs/${run.id}`)).status, 404);
});

test("many steps at once are all kept", async () => {
  const { body: run } = await post("/runs", { agent: "Fast", name: "Many" });
  await Promise.all(Array.from({ length: 25 }, (_, index) => post(`/runs/${run.id}/steps`, { kind: "note", name: `Step ${index}`, tokens: 1 })));
  await until(async () => (await get(`/runs/${run.id}`)).steps === 25, { label: "25 steps" });
});

test("every page opens and needs a session", async () => {
  const [{ id }] = (await get("/runs")).runs;
  for (const path of ["/runs", "/runs?status=done", "/runs?agent=Fast", `/runs/${id}`, "/tests", "/tests/new", `/tests/new?run=${id}`, "/settings"]) {
    assert.equal((await app.get(path)).status, 200, path);
    assert.equal((await fetch(app.url + path, { redirect: "manual" })).headers.get("location"), "/login", path);
  }
});
