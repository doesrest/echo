import { Hono } from "hono";
import { Problem } from "../platform/fields";
import type { App, Space } from "../platform/space";
import { addSteps, finishRun, startRun, type NewStep } from "./runs";

interface Attribute {
  key: string;
  value?: { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean };
}

interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes?: Attribute[];
  status?: { code?: number | string; message?: string };
}

interface Batch {
  resourceSpans?: { resource?: { attributes?: Attribute[] }; scopeSpans?: { spans?: Span[] }[] }[];
}

const MAX_SPANS = 500;

const toMilliseconds = (nanoseconds: string) => Math.round(Number(nanoseconds) / 1e6);

function readAttributes(attributes: Attribute[] = []): Map<string, string> {
  return new Map(attributes.map(({ key, value = {} }) => [key, String(value.stringValue ?? value.intValue ?? value.doubleValue ?? value.boolValue ?? "")]));
}

const firstOf = (attributes: Map<string, string>, ...keys: string[]) => keys.map((key) => attributes.get(key)).find(Boolean);

const hasFailed = ({ status }: Span) => status?.code === 2 || status?.code === "STATUS_CODE_ERROR";

function toStep(span: Span): NewStep {
  const attributes = readAttributes(span.attributes);
  const operation = attributes.get("gen_ai.operation.name");
  const isTool = operation === "execute_tool" || attributes.has("gen_ai.tool.name");
  const isModel = !isTool && (attributes.has("gen_ai.request.model") || attributes.has("gen_ai.usage.input_tokens"));
  const startedAt = toMilliseconds(span.startTimeUnixNano);
  return {
    outsideId: span.spanId,
    kind: isTool ? "tool" : isModel ? "model" : "note",
    name: firstOf(attributes, "gen_ai.tool.name", "gen_ai.request.model") ?? span.name,
    input: firstOf(attributes, "gen_ai.tool.call.arguments", "gen_ai.input.messages", "input.value"),
    output: firstOf(attributes, "gen_ai.tool.call.result", "gen_ai.output.messages", "output.value"),
    problem: hasFailed(span) ? span.status?.message || "This step failed." : undefined,
    tokens: Number(attributes.get("gen_ai.usage.input_tokens") ?? 0) + Number(attributes.get("gen_ai.usage.output_tokens") ?? 0),
    startedAt,
    duration: Math.max(0, toMilliseconds(span.endTimeUnixNano) - startedAt),
  };
}

export async function receiveTraces(space: Space, batch: Batch): Promise<number> {
  const spans = (batch.resourceSpans ?? []).flatMap(({ resource, scopeSpans }) => {
    const service = readAttributes(resource?.attributes).get("service.name");
    return (scopeSpans ?? []).flatMap((scope) => (scope.spans ?? []).map((span) => ({ span, service })));
  });
  if (spans.length > MAX_SPANS) throw new Problem(413, `Send ${MAX_SPANS} spans at most in one request.`);

  for (const [traceId, group] of Map.groupBy(spans, ({ span }) => span.traceId)) {
    const root = group.find(({ span }) => !span.parentSpanId);
    const attributes = readAttributes(root?.span.attributes);
    const run = await startRun(space, {
      outsideId: traceId,
      agent: firstOf(attributes, "gen_ai.agent.name") ?? group[0]!.service ?? "Agent",
      name: root?.span.name ?? "Run",
      input: firstOf(attributes, "gen_ai.input.messages", "input.value"),
      startedAt: Math.min(...group.map(({ span }) => toMilliseconds(span.startTimeUnixNano))),
    });
    const steps = group.filter(({ span }) => span !== root?.span).map(({ span }) => toStep(span));
    if (steps.length) await addSteps(space, run, steps);
    if (!root || run.status !== "running") continue;
    await space.store.run("UPDATE runs SET name = ? WHERE id = ?", root.span.name, run.id);
    await finishRun(space, run.id, {
      output: firstOf(attributes, "gen_ai.output.messages", "output.value"),
      problem: hasFailed(root.span) ? root.span.status?.message || "The run failed." : undefined,
      finishedAt: toMilliseconds(root.span.endTimeUnixNano),
    });
  }
  return spans.length;
}

export const traces = new Hono<App>().post("/traces", async (c) => {
  if (!c.req.header("content-type")?.includes("json")) throw new Problem(400, "Send traces as JSON. Set OTEL_EXPORTER_OTLP_PROTOCOL to http/json.");
  const batch = await c.req.json<Batch>().catch(() => null);
  if (!batch) throw new Problem(400, "Send traces as JSON.");
  await receiveTraces(c.get("space"), batch);
  return c.json({ partialSuccess: {} });
});
