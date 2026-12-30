import { Hono } from "hono";
import { runs } from "./pages/runs";
import { tests } from "./pages/tests";
import { createServer } from "./platform/app";
import type { Access } from "./platform/session";
import type { App } from "./platform/space";
import { agentTools, apiActions } from "./runs/actions";
import { countFailing } from "./runs/tests";
import { traces } from "./runs/traces";

export { work } from "./runs/runs";

const start = new Hono<App>().get("/", (c) => c.redirect("/runs"));

export const createApp = (access: Access, more: Hono<App>[] = []) => createServer({ access, api: apiActions, tools: agentTools, machine: traces, pages: [start, runs, tests, ...more], waiting: countFailing });
