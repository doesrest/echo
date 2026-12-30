import { Hono } from "hono";
import { choice, number, optional, parseFields, text } from "../platform/fields";
import type { IconName } from "../platform/icons";
import { goTo, show } from "../platform/page";
import type { App } from "../platform/space";
import { Badge, Card, Copy, Dot, Empty, Head, Icon, IconButton, Snippet, Time, type Tone } from "../platform/ui";
import { getRun, listAgents, listRuns, listSteps, removeRun } from "../runs/runs";
import type { Run, RunStatus, Step, StepKind } from "../runs/types";

export const runs = new Hono<App>();

const PAGE = 50;
const STATUSES = ["running", "done", "failed"] as const;

const STATUS: Record<RunStatus, { tone: Tone; label: string; icon: IconName }> = {
  running: { tone: "active", label: "Running", icon: "loader-circle" },
  done: { tone: "good", label: "Done", icon: "check" },
  failed: { tone: "bad", label: "Failed", icon: "triangle-alert" },
};

const KIND: Record<StepKind, { label: string; icon: IconName }> = {
  model: { label: "Model", icon: "brain" },
  tool: { label: "Tool", icon: "wrench" },
  note: { label: "Note", icon: "message-square" },
};

const formatDuration = (milliseconds: number) => {
  if (milliseconds < 1000) return `${milliseconds} ms`;
  if (milliseconds < 60_000) return `${(milliseconds / 1000).toFixed(1)} s`;
  return `${Math.floor(milliseconds / 60_000)} min ${Math.round((milliseconds % 60_000) / 1000)} s`;
};

const Numbers = ({ run }: { run: Run }) => (
  <p class="facts-line muted">
    <span class="fact" title="Steps"><Icon name="route" size={14} />{run.steps}</span>
    <span class="fact" title="Duration"><Icon name="timer" size={14} />{run.finished_at ? formatDuration(run.finished_at - run.started_at) : "Running"}</span>
    {run.tokens > 0 && <span class="fact" title="Tokens"><Icon name="gauge" size={14} />{run.tokens.toLocaleString("en-US")}</span>}
    <span class="fact" title="Started"><Icon name="clock" size={14} /><Time at={run.started_at} /></span>
  </p>
);

runs.get("/runs", async (c) => {
  const space = c.get("space");
  const { status, agent, before } = parseFields(
    { status: optional(choice("Status", STATUSES)), agent: optional(text("Agent", { max: 60 })), before: optional(number("Before", { max: Number.MAX_SAFE_INTEGER })) },
    c.req.query(),
  );
  const [found, agents] = await Promise.all([listRuns(space, { status, agent, before, limit: PAGE }), listAgents(space)]);
  const query = (changes: Record<string, string | undefined>) => `/runs?${new URLSearchParams(Object.entries({ status, agent, ...changes }).filter((entry): entry is [string, string] => Boolean(entry[1])))}`;
  const last = found.at(-1);
  return show(
    c,
    "Runs",
    <>
      <Head title="Runs" />
      {agents.length > 0 && (
        <nav class="chips links" aria-label="Filter">
          <a href={query({ status: undefined, agent: undefined })} aria-current={status || agent ? undefined : "page"}>All</a>
          {STATUSES.map((value) => <a href={query({ status: value === status ? undefined : value })} aria-current={value === status ? "page" : undefined}><Icon name={STATUS[value].icon} size={14} />{STATUS[value].label}</a>)}
          {agents.length > 1 && agents.map(({ agent: name }) => <a href={query({ agent: name === agent ? undefined : name })} aria-current={name === agent ? "page" : undefined}><Icon name="bot" size={14} />{name}</a>)}
        </nav>
      )}
      <div data-live>
        {found.length ? (
          <ul class="rows entries runs">
            {found.map((run) => (
              <li>
                <a href={`/runs/${run.id}`}>
                  <Dot {...STATUS[run.status]} />
                  <span class="row-title">{run.name}</span>
                  <span class="muted">{run.agent}</span>
                  <span class="muted">{run.finished_at ? formatDuration(run.finished_at - run.started_at) : ""}</span>
                  <span class="muted small"><Time at={run.started_at} /></span>
                </a>
              </li>
            ))}
          </ul>
        ) : status || agent ? (
          <Empty title="Nothing here" />
        ) : (
          <div class="narrow">
            <Empty title="No runs yet"><a class="button" href="/settings">Connect an agent</a></Empty>
            <Snippet title="Already using OpenTelemetry? Point it here" value={`OTEL_EXPORTER_OTLP_PROTOCOL=http/json\nOTEL_EXPORTER_OTLP_TRACES_ENDPOINT=${space.url}/v1/traces\nOTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer YOUR_KEY"`} />
          </div>
        )}
      </div>
      {found.length === PAGE && last && <a class="button quiet more" href={query({ before: String(last.started_at) })}>Older</a>}
    </>,
  );
});

const Track = ({ steps, run }: { steps: Step[]; run: Run }) => {
  const end = Math.max(run.finished_at ?? 0, ...steps.map((step) => step.started_at + step.duration), run.started_at + 1);
  const scale = 1000 / (end - run.started_at);
  const height = 10;
  return (
    <svg class="track" viewBox={`0 0 1000 ${steps.length * height}`} preserveAspectRatio="none" aria-hidden="true">
      {steps.map((step, index) => (
        <rect class={step.problem ? "bad" : step.kind} data-bar={index} x={(step.started_at - run.started_at) * scale} y={index * height + 1.5} width={Math.max(step.duration * scale, 4)} height={height - 3} rx="2" />
      ))}
    </svg>
  );
};

const Part = ({ label, value }: { label: string; value: string | null }) =>
  value ? (
    <div class="part">
      <p class="between muted small">{label}<Copy value={value} /></p>
      <pre>{value}</pre>
    </div>
  ) : null;

const StepPanel = ({ step, index, total }: { step: Step; index: number; total: number }) => (
  <section class="card" data-step={index} hidden={index > 0}>
    <header>
      <Dot tone={step.problem ? "bad" : step.kind === "note" ? "calm" : "active"} icon={KIND[step.kind].icon} label={KIND[step.kind].label} />
      <div>
        <h2>{step.name}</h2>
        <p class="facts-line muted">
          <span>{index + 1} of {total}</span>
          <span class="fact"><Icon name="timer" size={14} />{formatDuration(step.duration)}</span>
          {step.tokens > 0 && <span class="fact"><Icon name="gauge" size={14} />{step.tokens.toLocaleString("en-US")}</span>}
        </p>
      </div>
    </header>
    {step.problem && <p class="notice bad">{step.problem}</p>}
    <Part label="In" value={step.input} />
    <Part label="Out" value={step.output} />
  </section>
);

runs.get("/runs/:id", async (c) => {
  const space = c.get("space");
  const run = await getRun(space, c.req.param("id"));
  const steps = await listSteps(space, run.id);
  return show(
    c,
    run.name,
    <div class="flow" data-live={run.status === "running" ? "fast" : undefined}>
      <Head title={run.name} back={{ label: "Runs", href: "/runs" }} lead={<><Badge tone={STATUS[run.status].tone} icon={STATUS[run.status].icon}>{STATUS[run.status].label}</Badge><span class="fact"><Icon name="bot" size={16} />{run.agent}</span></>}>
        <a class="button quiet" href={`/tests/new?run=${run.id}`}><Icon name="flask-conical" size={16} />Make a test</a>
        <IconButton action={`/runs/${run.id}/delete`} label="Delete" icon="trash-2" tone="bad" confirm="Delete this run with every step? This can’t be undone." />
      </Head>
      <Numbers run={run} />
      {run.problem && <p class="notice bad">{run.problem}</p>}
      {steps.length > 0 && (
        <div class="replay" data-replay data-start={String(Math.max(0, steps.findIndex(({ problem }) => problem)))}>
          <div class="card player">
            <Track steps={steps} run={run} />
            <div class="controls">
              <button type="button" class="icon-button" data-back aria-label="Previous step" title="Previous step"><Icon name="skip-back" /></button>
              <button type="button" class="send" data-play aria-label="Play" title="Play"><Icon name="play" size={18} /><Icon name="pause" size={18} /></button>
              <button type="button" class="icon-button" data-next aria-label="Next step" title="Next step"><Icon name="skip-forward" /></button>
              <input type="range" min="0" max={String(steps.length - 1)} value="0" aria-label="Step" />
            </div>
          </div>
          <div class="moments">
            <ol class="card" aria-label="Steps">
              {steps.map((step, index) => (
                <li>
                  <button type="button" data-moment={index}>
                    <Dot tone={step.problem ? "bad" : step.kind === "note" ? "calm" : "active"} icon={KIND[step.kind].icon} label={KIND[step.kind].label} size={28} />
                    <span class="row-title">{step.name}</span>
                    <small>{formatDuration(step.duration)}</small>
                  </button>
                </li>
              ))}
            </ol>
            <div>{steps.map((step, index) => <StepPanel step={step} index={index} total={steps.length} />)}</div>
          </div>
        </div>
      )}
      {(run.input || run.output) && (
        <Card title="The whole run" icon="file-text">
          <Part label="In" value={run.input} />
          <Part label="Out" value={run.output} />
        </Card>
      )}
    </div>,
  );
});

runs.post("/runs/:id/delete", async (c) => {
  await removeRun(c.get("space"), c.req.param("id"));
  return goTo(c, "/runs", "Run deleted");
});
