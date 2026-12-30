# Echo for TypeScript

Record what your agent does, step by step. It has no dependencies and runs in Node, browsers and Workers.

```ts
import { Echo } from "@doesrest/echo";

const echo = new Echo({ key: process.env.ECHO_KEY!, url: "http://localhost:3000" });

await echo.runs.record({ agent: "Reporter", name: "Weekly report" }, async ({ step }) => {
  const rows = await step("tool", "open_sheet", { sheet: "Sales" }, () => openSheet("Sales"));
  return step("model", "summary", rows, () => summarize(rows));
});
```

Leave out `url` to use the hosted version at echo.does.rest.

`record` finishes the run for you. If your code throws, the run and the step are marked as failed and the error goes on.

Mistakes throw an `EchoError` with `status`, `message` and, for input errors, `field`.
