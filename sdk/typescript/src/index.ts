export type RunStatus = "running" | "done" | "failed";
export type StepKind = "model" | "tool" | "note";

export interface Step {
  id: number;
  kind: StepKind;
  name: string;
  input: string | null;
  output: string | null;
  problem: string | null;
  tokens: number;
  startedAt: number;
  duration: number;
}

export interface Run {
  id: string;
  agent: string;
  name: string;
  input: string | null;
  output: string | null;
  status: RunStatus;
  problem: string | null;
  steps: number;
  tokens: number;
  startedAt: number;
  finishedAt: number | null;
}

export interface RunWithSteps extends Run {
  timeline: Step[];
}

export interface AgentTest {
  id: string;
  name: string;
  run: string | null;
  url: string;
  input: string;
  checks: { kind: "contains" | "lacks"; value: string }[];
  status: "new" | "passed" | "failed";
  missed: { kind: "contains" | "lacks"; value: string }[];
  output: string | null;
  ranAt: number | null;
}

export interface Recorder {
  id: string;
  step: <T>(kind: StepKind, name: string, input: unknown, work: () => Promise<T>) => Promise<T>;
}

const asText = (value: unknown) => (value === undefined || value === null ? undefined : (typeof value === "string" ? value : JSON.stringify(value)).slice(0, 50_000) || undefined);
const problemOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 4000) || "Unknown problem";

export class EchoError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "EchoError";
  }
}

export interface Options {
  key: string;
  url?: string;
  fetch?: typeof fetch;
}

function toQuery(filter: Record<string, string | number | boolean | undefined>): string {
  const chosen = Object.entries(filter).flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)]]));
  return chosen.length ? `?${new URLSearchParams(chosen)}` : "";
}

export class Echo {
  private readonly key: string;
  private readonly url: string;
  private readonly fetch: typeof fetch;

  constructor({ key, url = "https://echo.does.rest", fetch: customFetch = fetch }: Options) {
    this.key = key;
    this.url = url.replace(/\/+$/, "");
    this.fetch = customFetch;
  }

  private async request<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await this.fetch.call(globalThis, `${this.url}/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer = (await response.json().catch(() => null)) as any;
    if (!response.ok) throw new EchoError(response.status, answer?.error?.message ?? `The server answered with status ${response.status}.`, answer?.error?.field);
    return answer as T;
  }

  readonly runs = {
    start: (input: { agent: string; name: string; input?: string }) => this.request<Run>("POST", "/runs", input),
    addStep: async (run: string, input: { kind: "model" | "tool" | "note"; name: string; input?: string; output?: string; problem?: string; tokens?: number; duration?: number }) => (await this.request<{ added: boolean }>("POST", `/runs/${encodeURIComponent(run)}/steps`, input)).added,
    finish: (run: string, input: { output?: string; problem?: string } = {}) => this.request<Run>("POST", `/runs/${encodeURIComponent(run)}/finish`, input),
    get: (run: string) => this.request<RunWithSteps>("GET", `/runs/${encodeURIComponent(run)}`),
    list: async (filter: { status?: "running" | "done" | "failed"; agent?: string; before?: number; limit?: number } = {}) => (await this.request<{ runs: Run[] }>("GET", `/runs${toQuery(filter)}`)).runs,
    delete: async (run: string) => (await this.request<{ deleted: boolean }>("DELETE", `/runs/${encodeURIComponent(run)}`)).deleted,
    record: async <T>(about: { agent: string; name: string; input?: string }, work: (recorder: Recorder) => Promise<T>): Promise<T> => {
      const { id } = await this.runs.start(about);
      const step: Recorder["step"] = async (kind, name, input, call) => {
        const startedAt = Date.now();
        const save = (result: { output?: string; problem?: string }) => this.runs.addStep(id, { kind, name, input: asText(input), duration: Date.now() - startedAt, ...result });
        try {
          const output = await call();
          await save({ output: asText(output) });
          return output;
        } catch (error) {
          await save({ problem: problemOf(error) });
          throw error;
        }
      };
      try {
        const output = await work({ id, step });
        await this.runs.finish(id, { output: asText(output) });
        return output;
      } catch (error) {
        await this.runs.finish(id, { problem: problemOf(error) });
        throw error;
      }
    },
  };

  readonly tests = {
    add: (input: { name: string; url: string; input: string; contains?: string[]; lacks?: string[]; run?: string }) => this.request<AgentTest>("POST", "/tests", input),
    run: (test: string) => this.request<AgentTest>("POST", `/tests/${encodeURIComponent(test)}/run`),
    list: async () => (await this.request<{ tests: AgentTest[] }>("GET", "/tests")).tests,
    remove: async (test: string) => (await this.request<{ removed: boolean }>("DELETE", `/tests/${encodeURIComponent(test)}`)).removed,
  };
}
