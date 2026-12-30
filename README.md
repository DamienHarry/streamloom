# StreamLoom

**Trace a changed tool argument back to its original events.** Reassemble one response, compare calls across providers, or check what a Vercel AI SDK message delivered to the UI. Runs locally in one HTML file or in Node.js.

[Try the missing digit](https://damienharry.github.io/DamienHarry/demos/streamloom/#sdk) · [Compare two providers](https://damienharry.github.io/DamienHarry/demos/streamloom/#compare) · [中文说明](README.zh-CN.md) · [Sample captures](examples/)

Two parcels arrive with IDs ending in `992` and `993`. The UI sees `992` twice. A check that parses both sides as JavaScript numbers can miss the change.

[![The second ID ends in 993 in the original fragments and 992 in the final input. Both source lines are selectable.](docs/sdk.png)](https://damienharry.github.io/DamienHarry/demos/streamloom/#sdk)

## Follow one digit

Open [`index.html`](index.html) from a downloaded copy. Select **AI SDK**. The synthetic examples are embedded, with no install, key or connection required.

1. On call 2, follow **Line 15 … 17** and select **Event 9**. The last three digits of `/id` are `993`.
2. Open **Line 19**. The final input contains `9007199254740992`. Both values become the same JavaScript `Number`.
3. Choose **String IDs**. Both identifiers survive. For IDs, agree on a string schema **before** the first numeric conversion.
4. Choose **Schema defaults**. Trimming a locker label and adding `notify: false` also change the input. Here both edits are intentional.

The files come from a simulated language model passed through Vercel AI SDK 7.1.23. [Reproduce the fixtures](dev/ai-sdk/README.md) without a model service. A real log alone cannot identify which component caused a change.

## Compare calls across providers

[Try the swapped lockers](https://damienharry.github.io/DamienHarry/demos/streamloom/#compare). One response comes from a synthetic Chat Completions stream, the other from an Anthropic Messages stream.

| Parcel | A | B |
| --- | --- | --- |
| `9007199254740992` | A14 | B07 |
| `9007199254740993` | B07 | A14 |

Drop either `/locker` or `/order/id`. Both field lists agree on their own. Together they reveal the swap. The full comparison always checks every field, so only the opening-hours call matches. [Correct lockers](https://damienharry.github.io/DamienHarry/demos/streamloom/#fixed) restores both deliveries and highlights a change in call order.

[![The two locker and parcel fields distinguish the calls. Only one full call matches.](docs/compare.png)](https://damienharry.github.io/DamienHarry/demos/streamloom/#compare)

A harder case is [four studio bookings](https://damienharry.github.io/DamienHarry/demos/streamloom/#studio). Every single field and every pair agrees. Only `studio`, `light` and `time` together expose all four changes. [How the search works](docs/semantics.md) explains the minimum-size claim, limits and duplicate handling.

## Which input do I have?

| Input | Workspace | Evidence |
| --- | --- | --- |
| OpenAI Chat Completions | Inspect or Compare | Choice + tool index, closed by `tool_calls`. |
| OpenAI Responses | Inspect or Compare | Output index, arguments-done or completed function-call item. |
| Anthropic Messages | Inspect or Compare | Content-block index and its stop event. |
| Vercel AI SDK UI message SSE | AI SDK | Within each step, join `tool-input-delta` fragments by `toolCallId` and compare with `tool-input-available.input`. |

Use the raw ordered SSE response body, including its blank lines. For [two interleaved calls](examples/interleaved.sse), select **Inspect**, open the file, expand **Event trace** under `lookup_city` and click event 2. The editor selects the first data line. The two calls close in reverse order. For assistant text or extracting a stream from a HAR, see [LLM Stream Inspector](https://github.com/DamienHarry/llm-stream-inspector).

## Run on a fixture in CI

The three commands use built-in Node.js modules. Node 22 or 24 is recommended. Each accepts `-` for one input on stdin. The commands below all exit 0.

```sh
node summary.cjs --check examples/interleaved.sse
node handoff.cjs --check examples/sdk-strings.sse
node compare.cjs --check --ignore-order examples/parcel-chat.sse examples/parcel-responses.sse
```

| Try a failing check | What it catches |
| --- | --- |
| `node handoff.cjs --check examples/sdk-numbers.sse` | 2 calls, 1 changed, 1 numeric difference hidden by `Number` |
| `node compare.cjs --check examples/parcel-chat.sse examples/parcel-messages.sse` | 1 match, 2 unmatched on each side |
| `node compare.cjs --check examples/parcel-chat.sse examples/parcel-cut.sse` | Missing blank line at EOF, requires review |

With `--check`, exit 1 flags differences or missing evidence. Inspection also fails on diagnostics, invalid or truncated calls, and no supported calls. Call order counts unless `--ignore-order` is explicitly used with `compare.cjs --check`. Without `--check`, a readable capture produces a report and exits 0. Exit 2 means a usage or input error, such as invalid UTF-8 or a NUL byte.

## Privacy and boundaries

- The page reads files in memory. It never runs tools, fetches a model or saves a capture to browser storage. Prefer synthetic or redacted data. Extensions, clipboards and the files you download are outside the page's control.
- Exports contain counts and fixed labels. Tool names, IDs, argument values, paths and raw lines stay out. Even totals can reveal activity. Review them before sharing.
- Up to 500,000 UTF-16 code units per input and 200 calls. Compare expects one answer with client JSON functions on each side. AI SDK expects one complete UI message with step boundaries and streamed JSON inputs. Unsupported or ambiguous evidence needs review.
- The checks cannot authenticate logs, validate a tool schema, recover absent events or confirm that any action ran. See [interpretation and limits](docs/semantics.md).

## Develop

```sh
node --test compare.test.cjs handoff.test.cjs precision.test.cjs test.cjs
node dev/examples.cjs --check
node dev/projections.cjs 128
node build.cjs --check
```

Edit [`src/`](src/) and rebuild with `node build.cjs`. Optional browser tests use Python Playwright. After installing Playwright and its Chromium browser, run `python browser_test.py`. Set `TEST_ENGINE` to `firefox` or `webkit` to use those engines.

[OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling) · [Anthropic streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) · [Vercel AI SDK stream protocols](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol) · [SSE standard](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation)

[MIT](LICENSE) · Independent project.
