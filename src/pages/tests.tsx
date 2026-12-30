import { Hono } from "hono";
import { optional, text } from "../platform/fields";
import type { IconName } from "../platform/icons";
import { goTo, readForm, show } from "../platform/page";
import type { App } from "../platform/space";
import { Badge, Button, Dot, Empty, Head, Icon, IconButton, Time, type Tone } from "../platform/ui";
import { getRun, MAX_TEXT } from "../runs/runs";
import { addTest, checksOf, listTests, missedBy, removeTest, runTest } from "../runs/tests";
import type { AgentTest, Check } from "../runs/types";

export const tests = new Hono<App>();

const STATUS: Record<AgentTest["status"], { tone: Tone; label: string; icon: IconName }> = {
  new: { tone: "calm", label: "Not run yet", icon: "circle-dashed" },
  passed: { tone: "good", label: "Passed", icon: "check" },
  failed: { tone: "bad", label: "Failed", icon: "x" },
};

const isSame = (a: Check, b: Check) => a.kind === b.kind && a.value === b.value;

const TestCard = ({ test }: { test: AgentTest }) => {
  const missed = missedBy(test);
  return (
    <section class="card">
      <header>
        <Dot {...STATUS[test.status]} />
        <div>
          <h2>{test.name}</h2>
          <p class="facts-line muted">
            {test.ran_at ? <span class="fact"><Icon name="history" size={14} /><Time at={test.ran_at} /></span> : "Not run yet"}
            {test.run_id && <a class="fact" href={`/runs/${test.run_id}`}><Icon name="list-video" size={14} />From a run</a>}
          </p>
        </div>
        <Button action={`/tests/${test.id}/run`} label="Run" icon="play" kind="quiet small" />
        <IconButton action={`/tests/${test.id}/remove`} label="Remove" icon="trash-2" tone="bad" confirm={`Remove “${test.name}”?`} />
      </header>
      <ul class="stack tight">
        {checksOf(test).map((check) => {
          const failed = missed.some((other) => isSame(check, other));
          const tone = test.status === "new" ? "calm" : failed ? "bad" : "good";
          return <li class="rule"><Badge tone={tone} icon={check.kind === "contains" ? "text-search" : "ban"}>{check.kind === "contains" ? "Has" : "Hasn’t"}</Badge>{check.value}</li>;
        })}
      </ul>
      {test.status === "failed" && test.output && <details class="steps"><summary>What it answered</summary><pre>{test.output}</pre></details>}
    </section>
  );
};

tests.get("/tests", async (c) => {
  const all = await listTests(c.get("space"));
  return show(
    c,
    "Tests",
    <div class="narrow">
      <Head title="Tests">
        {all.length > 1 && <Button action="/tests/run" label="Run all" icon="play" kind="quiet" />}
        <a class="button" href="/tests/new"><Icon name="plus" size={16} />Add</a>
      </Head>
      {all.length ? all.map((test) => <TestCard test={test} />) : <Empty title="Turn a failure into a test"><a class="button quiet" href="/runs?status=failed">See failed runs</a></Empty>}
    </div>,
  );
});

tests.get("/tests/new", async (c) => {
  const id = c.req.query("run");
  const run = id ? await getRun(c.get("space"), id) : null;
  return show(
    c,
    "Add a test",
    <div class="narrow">
      <Head title="Add a test" lead="Echo sends the input to your agent and checks what comes back." back={run ? { label: run.name, href: `/runs/${run.id}` } : { label: "Tests", href: "/tests" }} />
      <form method="post" action="/tests" class="card stack">
        {run && <input type="hidden" name="run" value={run.id} />}
        <label>Name<input name="name" required maxlength={160} value={run?.name} placeholder="Refunds need an order number" /></label>
        <label>Agent’s address<input name="url" type="url" required placeholder="https://example.com/agent" /><small>It gets a POST request with JSON: {'{"input": "…"}'}</small></label>
        <label>Input<textarea name="input" rows={5} required maxlength={MAX_TEXT}>{run?.input}</textarea></label>
        <div class="fields">
          <label>Answer has<textarea name="contains" rows={3} maxlength={4000} placeholder="One phrase per line" /></label>
          <label>Answer hasn’t<textarea name="lacks" rows={3} maxlength={4000} placeholder="One phrase per line" /></label>
        </div>
        <button class="button">Add test</button>
      </form>
    </div>,
  );
});

const toChecks = (kind: Check["kind"], value = ""): Check[] =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((line) => ({ kind, value: line }));

tests.post("/tests", async (c) => {
  const space = c.get("space");
  const { contains, lacks, ...input } = await readForm(c, {
    name: text("Name", { max: 160 }),
    url: text("Address"),
    input: text("Input", { max: MAX_TEXT }),
    contains: optional(text("Answer has", { max: 4000 })),
    lacks: optional(text("Answer hasn’t", { max: 4000 })),
    run: optional(text("Run")),
  });
  const test = await addTest(space, { ...input, checks: [...toChecks("contains", contains), ...toChecks("lacks", lacks)] });
  const { status } = await runTest(space, test.id);
  return goTo(c, "/tests", status === "passed" ? "Added, and it passes" : "Added. It fails right now.");
});

tests.post("/tests/run", async (c) => {
  const space = c.get("space");
  const all = await listTests(space);
  const results = [];
  for (const { id } of all.slice(0, 25)) results.push(await runTest(space, id));
  const failed = results.filter(({ status }) => status === "failed").length;
  return goTo(c, "/tests", failed ? `${failed} of ${results.length} failed` : "All passed");
});

tests.post("/tests/:id/run", async (c) => {
  const { status } = await runTest(c.get("space"), c.req.param("id"));
  return goTo(c, "/tests", status === "passed" ? "Passed" : "Failed");
});

tests.post("/tests/:id/remove", async (c) => {
  await removeTest(c.get("space"), c.req.param("id"));
  return goTo(c, "/tests", "Test removed");
});
