export type RunStatus = "running" | "done" | "failed";
export type StepKind = "model" | "tool" | "note";

export interface Run {
  id: string;
  workspace: string;
  outside_id: string | null;
  agent: string;
  name: string;
  input: string | null;
  output: string | null;
  status: RunStatus;
  problem: string | null;
  steps: number;
  tokens: number;
  started_at: number;
  finished_at: number | null;
}

export interface Step {
  id: number;
  run_id: string;
  kind: StepKind;
  name: string;
  input: string | null;
  output: string | null;
  problem: string | null;
  tokens: number;
  started_at: number;
  duration: number;
}

export interface Check {
  kind: "contains" | "lacks";
  value: string;
}

export interface AgentTest {
  id: string;
  workspace: string;
  name: string;
  run_id: string | null;
  url: string;
  input: string;
  checks: string;
  status: "new" | "passed" | "failed";
  output: string | null;
  missed: string;
  created_at: number;
  ran_at: number | null;
}
