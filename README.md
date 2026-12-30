<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-white.svg">
    <img src="docs/wordmark.svg" alt="Echo" height="44">
  </picture>
</p>

See what your agents did.

Echo records the work of AI agents step by step. Play a run back, see where it went wrong and turn it into a test so it doesn’t happen again.

![A failed run with its timeline](docs/screen.png)

## What you get

- **Replay.** Step through a run like a video: what went in, what came out, how long it took.
- **OpenTelemetry.** If your agent already sends traces, change one address.
- **Tests from failures.** Send the same input again and check what the answer says or leaves out.
- **Small.** One process and one SQLite file. No other database to run.
- **Nothing gets lost.** An agent’s key can record but never delete.

## Run it with Docker

```sh
git clone https://github.com/doesrest/echo.git
cd echo
docker compose up -d
docker compose logs
```

The log shows your access key. Open http://localhost:3000 and sign in with it.

Everything lives in one volume. To put it on a domain, set `APP_URL` to the address people use and place a proxy with HTTPS in front.

## Run it without Docker

You need Node 22.19 or newer.

```sh
npm ci
npm run build
npm start
```

## Run it on Cloudflare

It also runs on Workers, with D1 for data and a queue for work.

```sh
npm ci
npx wrangler d1 create echo
npx wrangler queues create echo-work
```

Put the database id and your address into `wrangler.jsonc`, then set two secrets of at least 24 characters and deploy:

```sh
npx wrangler secret put APP_SECRET
npx wrangler secret put ACCESS_KEY
npm run worker:deploy
```

You sign in with `ACCESS_KEY`.

## Settings

| Name | What it does | Without it |
|---|---|---|
| `APP_URL` | The address people use | `http://localhost:3000` |
| `ACCESS_KEY` | Signs you in | Created on the first start |
| `APP_SECRET` | Protects sessions | Created on the first start |
| `DATA_DIR` | Where the database lives | `./data` |
| `NOTIFY_URL` | A web address that hears about failed runs and tests, such as a Slack or Discord webhook | No notifications |
| `PORT` | The port to listen on | `3000` |

Keep `APP_SECRET` safe. If it changes, everyone has to sign in again.

## Use it from code

Create a key under Settings, then:

```ts
import { Echo } from "@doesrest/echo";

const echo = new Echo({ key: process.env.ECHO_KEY!, url: "http://localhost:3000" });

await echo.runs.record({ agent: "Reporter", name: "Weekly report" }, async ({ step }) => {
  const rows = await step("tool", "open_sheet", { sheet: "Sales" }, () => openSheet("Sales"));
  return step("model", "summary", rows, () => summarize(rows));
});
```

There is an SDK for [TypeScript](sdk/typescript) and for [Python](sdk/python), an API described at `/openapi.json`, and an MCP server at `/mcp`. [How it works](docs/how-it-works.md) explains the parts.

## Send OpenTelemetry traces

Point your exporter at Echo. It reads OTLP over HTTP in JSON and understands the GenAI conventions:

```sh
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:3000/v1/traces
OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/json
OTEL_EXPORTER_OTLP_TRACES_HEADERS="Authorization=Bearer your-key"
```

## Hosted version

[Echo](https://echo.does.rest) runs this for you and adds what teams need. It’s part of [DoesRest](https://does.rest).

## License

The server is licensed under the [GNU Affero General Public License 3.0](LICENSE). You can use it for anything, including your business. If you change it and let others use it over a network, share your changes under the same license. If that doesn’t work for you, write to developers@mossmont.com about a commercial license.

The SDKs are under the MIT license, so you can use them in any project.
