import { newId } from "../platform/crypto";
import { Problem } from "../platform/fields";
import type { Services, Space } from "../platform/space";
import type { Run, RunStatus, Step, StepKind } from "./types";

const HOUR = 60 * 60_000;
const SILENT_AFTER = 6 * HOUR;
const MAX_STEPS = 2000;

export const MAX_TEXT = 40_000;

export const shorten = (value: string, max = MAX_TEXT) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

export const showRun = (run: Run) => ({
  id: run.id,
  agent: run.agent,
  name: run.name,
  input: run.input,
  output: run.output,
  status: run.status,
  problem: run.problem,
  steps: run.steps,
  tokens: run.tokens,
  startedAt: run.started_at,
  finishedAt: run.finished_at,
});

export const showStep = ({ id, kind, name, input, output, problem, tokens, started_at, duration }: Step) => ({ id, kind, name, input, output, problem, tokens, startedAt: started_at, duration });

export async function getRun({ store, workspace }: Space, id: string): Promise<Run> {
  const run = await store.first<Run>("SELECT * FROM runs WHERE id = ? AND workspace = ?", id, workspace);
  if (!run) throw new Problem(404, "This run doesn’t exist.");
  return run;
}

export const listSteps = ({ store }: Services, runId: string) => store.all<Step>("SELECT * FROM steps WHERE run_id = ? ORDER BY started_at, id", runId);

interface Filter {
  status?: RunStatus;
  agent?: string;
  before?: number;
  limit?: number;
}

export const listRuns = ({ store, workspace }: Space, { status, agent, before, limit = 50 }: Filter = {}) =>
  store.all<Run>(
    "SELECT * FROM runs WHERE workspace = ? AND (? IS NULL OR status = ?) AND (? IS NULL OR agent = ?) AND started_at < ? ORDER BY started_at DESC LIMIT ?",
    workspace, status ?? null, status ?? null, agent ?? null, agent ?? null, before ?? Number.MAX_SAFE_INTEGER, limit,
  );

export const listAgents = ({ store, workspace }: Space) =>
  store.all<{ agent: string; total: number; failed: number }>(
    "SELECT agent, count(*) AS total, sum(status = 'failed') AS failed FROM runs WHERE workspace = ? AND started_at > ? GROUP BY agent ORDER BY total DESC LIMIT 20",
    workspace, Date.now() - 30 * 24 * HOUR,
  );

export async function startRun(space: Space, input: { agent: string; name: string; input?: string; startedAt?: number; outsideId?: string }): Promise<Run> {
  const id = newId("run");
  await space.spend(space.workspace, "steps", 1);
  await space.store.run(
    "INSERT INTO runs (id, workspace, outside_id, agent, name, input, started_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (workspace, outside_id) DO NOTHING",
    id, space.workspace, input.outsideId ?? null, input.agent, input.name, input.input ? shorten(input.input) : null, input.startedAt ?? Date.now(),
  );
  if (!input.outsideId) return getRun(space, id);
  return (await space.store.first<Run>("SELECT * FROM runs WHERE workspace = ? AND outside_id = ?", space.workspace, input.outsideId))!;
}

export interface NewStep {
  kind: StepKind;
  name: string;
  input?: string;
  output?: string;
  problem?: string;
  tokens?: number;
  duration?: number;
  startedAt?: number;
  outsideId?: string;
}

export async function addSteps(space: Space, run: Run, steps: NewStep[]) {
  if (run.steps + steps.length > MAX_STEPS) throw new Problem(409, `A run can have up to ${MAX_STEPS.toLocaleString("en-US")} steps.`);
  await space.spend(space.workspace, "steps", steps.length);
  const now = Date.now();
  await space.store.batch([
    ...steps.map((step) =>
      space.store.query(
        "INSERT INTO steps (run_id, outside_id, kind, name, input, output, problem, tokens, started_at, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (run_id, outside_id) DO NOTHING",
        run.id, step.outsideId ?? null, step.kind, step.name, step.input ? shorten(step.input) : null, step.output ? shorten(step.output) : null,
        step.problem ? shorten(step.problem, 4000) : null, step.tokens ?? 0, step.startedAt ?? now - (step.duration ?? 0), step.duration ?? 0,
      ),
    ),
    space.store.query("UPDATE runs SET steps = (SELECT count(*) FROM steps WHERE run_id = runs.id), tokens = (SELECT coalesce(sum(tokens), 0) FROM steps WHERE run_id = runs.id) WHERE id = ?", run.id),
  ]);
}

export async function finishRun(space: Space, id: string, { output, problem, finishedAt = Date.now() }: { output?: string; problem?: string; finishedAt?: number }): Promise<Run> {
  const before = await getRun(space, id);
  const status = problem ? "failed" : "done";
  const finished = await space.store.run(
    "UPDATE runs SET status = ?, output = coalesce(?, output), problem = ?, finished_at = ? WHERE id = ? AND status = 'running'",
    status, output ? shorten(output) : null, problem ? shorten(problem, 4000) : null, finishedAt, id,
  );
  if (!finished) throw new Problem(409, `This run is already ${before.status}.`);
  await space.tell(space.workspace, {
    type: `run.${status}`,
    title: problem ? `${before.agent} failed: ${before.name}` : `${before.agent} finished: ${before.name}`,
    detail: problem,
    path: `/runs/${id}`,
    needsPerson: Boolean(problem),
    subject: id,
  });
  return getRun(space, id);
}

export async function removeRun(space: Space, id: string) {
  await getRun(space, id);
  await space.store.run("DELETE FROM runs WHERE id = ?", id);
}

export async function work({ store }: Services) {
  await store.run(
    "UPDATE runs SET status = 'failed', problem = 'Nothing was recorded for six hours.', finished_at = ? WHERE status = 'running' AND started_at < ? AND NOT EXISTS (SELECT 1 FROM steps WHERE run_id = runs.id AND started_at > ?)",
    Date.now(), Date.now() - SILENT_AFTER, Date.now() - SILENT_AFTER,
  );
}
