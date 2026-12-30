import { webAddress } from "../platform/address";
import { newId } from "../platform/crypto";
import { Problem } from "../platform/fields";
import type { Space } from "../platform/space";
import { MAX_TEXT, shorten } from "./runs";
import type { AgentTest, Check } from "./types";

const TIMEOUT = 60_000;
const MAX_TESTS = 200;

export const checksOf = (test: AgentTest) => JSON.parse(test.checks) as Check[];

export const missedBy = (test: AgentTest) => JSON.parse(test.missed) as Check[];

export const showTest = (test: AgentTest) => ({
  id: test.id,
  name: test.name,
  run: test.run_id,
  url: test.url,
  input: test.input,
  checks: checksOf(test),
  status: test.status,
  missed: missedBy(test),
  output: test.output,
  ranAt: test.ran_at,
});

export const listTests = ({ store, workspace }: Space) => store.all<AgentTest>("SELECT * FROM tests WHERE workspace = ? ORDER BY status = 'failed' DESC, created_at DESC", workspace);

export async function countFailing({ store, workspace }: Space): Promise<number> {
  return (await store.first<{ total: number }>("SELECT count(*) AS total FROM tests WHERE workspace = ? AND status = 'failed'", workspace))!.total;
}

export async function getTest({ store, workspace }: Space, id: string): Promise<AgentTest> {
  const test = await store.first<AgentTest>("SELECT * FROM tests WHERE id = ? AND workspace = ?", id, workspace);
  if (!test) throw new Problem(404, "This test doesn’t exist.");
  return test;
}

export async function addTest(space: Space, { name, url, input, checks, run }: { name: string; url: string; input: string; checks: Check[]; run?: string }): Promise<AgentTest> {
  if (!checks.length) throw new Problem(400, "Say what the answer has to contain, or must not contain.", "contains");
  const address = webAddress(url, space).href;
  const { total } = (await space.store.first<{ total: number }>("SELECT count(*) AS total FROM tests WHERE workspace = ?", space.workspace))!;
  if (total >= MAX_TESTS) throw new Problem(409, `You can have up to ${MAX_TESTS} tests.`);
  const id = newId("test");
  await space.store.run(
    "INSERT INTO tests (id, workspace, name, run_id, url, input, checks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id, space.workspace, name, run ?? null, address, input, JSON.stringify(checks), Date.now(),
  );
  return getTest(space, id);
}

export async function removeTest(space: Space, id: string) {
  await getTest(space, id);
  await space.store.run("DELETE FROM tests WHERE id = ?", id);
}

const holds = ({ kind, value }: Check, output: string) => output.toLowerCase().includes(value.toLowerCase()) === (kind === "contains");

async function askAgent(url: string, input: string): Promise<{ output: string; failed: boolean }> {
  const response = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input }),
    signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => null);
  if (!response) return { output: "The agent didn’t answer within a minute.", failed: true };
  const output = shorten(await response.text(), MAX_TEXT);
  return response.ok ? { output, failed: false } : { output: `The agent answered with status ${response.status}.\n${output}`, failed: true };
}

export async function runTest(space: Space, id: string): Promise<AgentTest> {
  const test = await getTest(space, id);
  await space.spend(space.workspace, "tests", 1);
  const { output, failed } = await askAgent(test.url, test.input);
  const checks = checksOf(test);
  const missed = failed ? checks : checks.filter((check) => !holds(check, output));
  const status = missed.length ? "failed" : "passed";
  await space.store.run("UPDATE tests SET status = ?, output = ?, missed = ?, ran_at = ? WHERE id = ?", status, output, JSON.stringify(missed), Date.now(), id);
  if (status === "failed" && test.status !== "failed") {
    await space.tell(space.workspace, { type: "test.failed", title: `Test failed: ${test.name}`, path: "/tests", needsPerson: true, subject: id });
  }
  return getTest(space, id);
}
