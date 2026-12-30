import type { NavItem } from "./platform/ui";

export const product = {
  name: "Echo",
  slug: "echo",
  tagline: "See what your agents did.",
  scripts: ["/replay.js"],
  waitingAt: "/tests",
  navigation: [
    { label: "Runs", href: "/runs", icon: "list-video" },
    { label: "Tests", href: "/tests", icon: "flask-conical" },
    { label: "Settings", href: "/settings", icon: "settings" },
  ] satisfies NavItem[] as NavItem[],
  example: { path: "/runs", body: { agent: "Reporter", name: "Weekly report", input: "Last week" } },
  agentLimit: "An agent’s key can record and read runs, but it can’t delete them.",
  agentGuide:
    "Echo records what agents do. Call start_run when you begin a piece of work and keep the id. After each model call or tool, call add_step with what went in, what came out and how long it took. Call finish_run at the end, with the problem if it failed. Leave out passwords, keys and personal data you don’t need.",
};
