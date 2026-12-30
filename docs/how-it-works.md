# How it works

## Runs and steps

A run is one piece of work. Its steps are model calls, tool calls and notes. Each keeps what went in, what came out, the tokens, the time and what went wrong.

## Traces

Echo turns each OpenTelemetry trace into a run. The span without a parent names the run, and spans that describe model or tool calls become steps. Spans can arrive in any order, in pieces and more than once.

Prompts and answers are only there if your agent’s instrumentation records them. Many leave them out until you turn them on.

## Tests

A test sends one input to your agent’s web address as `{"input": "…"}` and reads the answer. It passes if the answer has every phrase it should have and none it shouldn’t. Upper and lower case don’t matter.

Models don’t always say the same thing, so check for the few words that matter, not for whole sentences.

## What’s stored

Echo stores what you send. Leave out passwords and personal data you don’t need. Deleting a run deletes its steps too.

## Where things are stored

One SQLite database holds everything. On your own server it’s `data.db` in `DATA_DIR`. To back it up, copy it while the server is stopped, or run `sqlite3 data.db ".backup copy.db"` at any time. On Workers it’s a D1 database.
