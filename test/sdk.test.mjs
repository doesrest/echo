import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { importSource, startApp } from "./helpers.mjs";

const { Echo, EchoError } = await importSource("sdk/typescript/src/index.ts");

let app;

before(async () => {
  app = await startApp();
});

after(() => app.close());

const python = async (script) => (await promisify(execFile)("python3", ["-c", script], { env: { ...process.env, PYTHONPATH: "sdk/python", PYTHONDONTWRITEBYTECODE: "1" } })).stdout;

test("the TypeScript SDK records a run and its failure", async () => {
  const echo = new Echo({ key: app.key, url: app.url });
  const answer = await echo.runs.record({ agent: "Reporter", name: "Report" }, ({ step }) => step("tool", "open_sheet", { sheet: "Sales" }, async () => ({ rows: 3 })));
  assert.deepEqual(answer, { rows: 3 });
  const work = echo.runs.record({ agent: "Reporter", name: "Broken" }, ({ step }) =>
    step("tool", "send", "Hi", async () => {
      throw new Error("No list");
    }),
  );
  await assert.rejects(work, /No list/);
  const [broken, done] = await echo.runs.list({ agent: "Reporter" });
  assert.deepEqual([broken.status, broken.problem, done.status, done.output], ["failed", "No list", "done", '{"rows":3}']);
  const { timeline } = await echo.runs.get(done.id);
  assert.deepEqual([timeline[0].input, timeline[0].output], ['{"sheet":"Sales"}', '{"rows":3}']);
  await assert.rejects(echo.runs.get("missing"), (error) => error instanceof EchoError && error.status === 404);
});

test("the Python SDK does the same", async () => {
  const stdout = await python(`
from doesrest_echo import Echo
echo = Echo("${app.key}", url="${app.url}")
with echo.runs.record("Pam", name="Report") as run:
    with run.step("tool", "open_sheet", input="Sales") as step:
        step["output"] = "3 rows"
    run.output = "Done"
print(echo.runs.get(run.id)["timeline"][0]["output"])
try:
    with echo.runs.record("Pam", name="Broken") as run:
        with run.step("tool", "send"):
            raise ValueError("No list")
except ValueError:
    pass
for run in echo.runs.list(agent="Pam"):
    print(run["status"], run["output"], run["problem"])
`);
  assert.equal(stdout, "3 rows\nfailed None No list\ndone Done None\n");
});
