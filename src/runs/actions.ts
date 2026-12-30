import { action } from "../platform/actions";
import { choice, list, number, optional, text } from "../platform/fields";
import { addSteps, finishRun, getRun, listRuns, listSteps, MAX_TEXT, removeRun, showRun, showStep, startRun } from "./runs";
import { addTest, listTests, removeTest, runTest, showTest } from "./tests";

const runId = text("The run’s id");
const testId = text("The test’s id");
const MAX_TIME = Number.MAX_SAFE_INTEGER;

export const agentTools = [
  action({
    name: "start_run",
    title: "Start a run",
    description: "Begin recording a piece of work. Keep the id for the steps.",
    method: "post",
    path: "/runs",
    fields: { agent: text("Your name", { max: 60 }), name: text("What you’re doing, in a few words", { max: 160 }), input: optional(text("What you were asked", { max: MAX_TEXT })) },
    run: async (space, input) => showRun(await startRun(space, input)),
  }),
  action({
    name: "add_step",
    title: "Add a step",
    description: "Record one model call, tool call or note.",
    method: "post",
    path: "/runs/:run/steps",
    fields: {
      run: runId,
      kind: choice("What it was", ["model", "tool", "note"]),
      name: text("The model, the tool or a short title", { max: 160 }),
      input: optional(text("What went in", { max: MAX_TEXT })),
      output: optional(text("What came out", { max: MAX_TEXT })),
      problem: optional(text("What went wrong, if it failed", { max: 4000 })),
      tokens: optional(number("Tokens used")),
      duration: optional(number("How long it took, in milliseconds")),
    },
    run: async (space, { run, ...step }) => {
      await addSteps(space, await getRun(space, run), [step]);
      return { added: true };
    },
  }),
  action({
    name: "finish_run",
    title: "Finish a run",
    description: "End a run with its result, or with the problem if it failed.",
    method: "post",
    path: "/runs/:run/finish",
    fields: { run: runId, output: optional(text("The result", { max: MAX_TEXT })), problem: optional(text("What went wrong", { max: 4000 })) },
    run: async (space, { run, ...result }) => showRun(await finishRun(space, run, result)),
  }),
  action({
    name: "list_runs",
    title: "List runs",
    description: "The newest runs first.",
    method: "get",
    path: "/runs",
    fields: {
      status: optional(choice("Only this status", ["running", "done", "failed"])),
      agent: optional(text("Only this agent", { max: 60 })),
      before: optional(number("Only runs from before this time, in milliseconds", { max: MAX_TIME })),
      limit: optional(number("How many", { min: 1, max: 200 })),
    },
    run: async (space, input) => ({ runs: (await listRuns(space, input)).map(showRun) }),
  }),
  action({
    name: "get_run",
    title: "Get a run",
    description: "A run with every step.",
    method: "get",
    path: "/runs/:run",
    fields: { run: runId },
    run: async (space, { run: id }) => {
      const run = await getRun(space, id);
      return { ...showRun(run), timeline: (await listSteps(space, run.id)).map(showStep) };
    },
  }),
  action({
    name: "list_tests",
    title: "List tests",
    description: "Every test with its last result.",
    method: "get",
    path: "/tests",
    fields: {},
    run: async (space) => ({ tests: (await listTests(space)).map(showTest) }),
  }),
  action({
    name: "run_test",
    title: "Run a test",
    description: "Send the test’s input to the agent and check the answer.",
    method: "post",
    path: "/tests/:test/run",
    fields: { test: testId },
    run: async (space, { test }) => showTest(await runTest(space, test)),
  }),
];

const phrases = (description: string) => optional(list(description, text("A phrase", { max: 500 }), 20));

const personActions = [
  action({
    name: "add_test",
    title: "Add a test",
    description: "Send the same input to an agent again and check what it answers. The agent gets a POST request with JSON such as {\"input\": \"…\"}.",
    method: "post",
    path: "/tests",
    fields: {
      name: text("A short name", { max: 160 }),
      url: text("The agent’s web address"),
      input: text("What to send", { max: MAX_TEXT }),
      contains: phrases("What the answer has to contain"),
      lacks: phrases("What the answer must not contain"),
      run: optional(runId),
    },
    run: async (space, { contains = [], lacks = [], ...input }) => {
      const checks = [...contains.map((value) => ({ kind: "contains" as const, value })), ...lacks.map((value) => ({ kind: "lacks" as const, value }))];
      return showTest(await addTest(space, { ...input, checks }));
    },
  }),
  action({
    name: "remove_test",
    title: "Remove a test",
    description: "Remove a test.",
    method: "delete",
    path: "/tests/:test",
    fields: { test: testId },
    destructive: true,
    run: async (space, { test }) => {
      await removeTest(space, test);
      return { removed: true };
    },
  }),
  action({
    name: "delete_run",
    title: "Delete a run",
    description: "Delete a run with every step. This can’t be undone.",
    method: "delete",
    path: "/runs/:run",
    fields: { run: runId },
    destructive: true,
    run: async (space, { run }) => {
      await removeRun(space, run);
      return { deleted: true };
    },
  }),
];

export const apiActions = [...agentTools, ...personActions];
