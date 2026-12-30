# StreamLoom

**Reassemble tool-call arguments from raw server-sent events without sending a capture anywhere.**

Open [`index.html`](index.html) in a modern browser. There is no installation, account, connection, or API key. Choose a synthetic sample and select **Load sample**, or paste raw SSE lines and select **Inspect capture**.
[Try the synthetic captures](https://damienharry.github.io/DamienHarry/demos/streamloom/)

## Find a fragment in the original capture

Open [the interleaved sample](examples/interleaved.sse) with the file picker. Two simultaneous calls finish in reverse order. Expand **Event trace** under `lookup_city` and click the fragment for event 2. The editor highlights the exact first data line for that packet, while `count_pages` closes in event 3. An event may both add a fragment and close a call.

Trace sizes count decoded UTF-16 units. A trace keeps the first 39 steps and the latest step if there are more than 40. Editing the capture clears stale output. For assistant **text** instead, try [LLM Stream Inspector](https://github.com/DamienHarry/llm-stream-inspector).

## What it detects

| Source | Grouping and completion |
| --- | --- |
| OpenAI Chat Completions | Group by choice and tool indexes. The choice finishes with `tool_calls`. |
| OpenAI Responses | Group by output index. Look for an arguments-done event or a completed function-call item. |
| Anthropic Messages | Group by content-block index. Look for the matching content-block-stop event. |

StreamLoom distinguishes **complete** calls from **incomplete** captures with missing closing evidence and **invalid** calls with malformed arguments or conflicting data. It shows captured arguments even if parsing fails, and warns about broken SSE records. A complete result verifies that the reconstructed arguments are a JSON object and the capture contained closing evidence. It is not a tool-schema check and does not execute or infer arguments.

Try the Anthropic sample for a valid call followed by an intentionally truncated one. The other samples include an argument split between chunks. All samples are synthetic.

## Share a diagnostic without sharing the capture

After inspecting a capture, expand **Shareable summary (counts only)** and download the JSON or copy it from the page. It reports events, the number of diagnostics, tool-call counts by protocol and completion state, and whether the 200-call cap was reached. It excludes tool names, call IDs, argument text, provider messages, and warning details. This is an aggregate summary, not a redacted capture or a replay fixture. Review the counts before sharing if even workload metadata is sensitive.

## Check a fixture in CI

Node.js 18+ runs the same parser as the HTML page. The CLI only emits the counts summary. Read a file or pass `-` for stdin.

```sh
node summary.cjs --check examples/interleaved.sse
node summary.cjs - < examples/interleaved.sse
```

The example reports 4 events, 4 argument fragments and 2 complete calls. With `--check`, exit 1 means no supported calls, an incomplete or invalid call, a diagnostic, or a truncated call list. A readable capture otherwise exits 0. Bad arguments, unreadable files, malformed UTF-8, NUL bytes and oversized input exit 2. Use the command on saved synthetic fixtures in CI. Keep real logs out of version control.

## Scope and privacy

Paste one original, ordered SSE capture at a time, including the blank lines between events. This version handles client function/tool calls only. It does not reconstruct server-hosted tools, custom text tool calls, proprietary multiplexed transports, or SDK event dumps. It does not fetch URLs, replay calls, write capture contents to storage, or claim the capture is genuine. Duplicate JSON fields in the event envelope cause a diagnostic and the event is skipped. A closed call with duplicate argument keys is invalid. The original argument text is primary. Very large or deeply nested values omit the formatted preview. When an Anthropic start input provides all the arguments, the inspector takes its JSON directly from the event. The formatted preview only changes whitespace. Both preserve large integers, tiny fractions and the original exponents. Input is limited to 500,000 UTF-16 units and the report to the first 200 calls. For sensitive material, prefer a redacted or synthetic capture; browser extensions and synchronized clipboards are outside the app's control.

## Tests

Run `node build.cjs --check` and `node --test test.cjs precision.test.cjs` (Node 18+, no install). The CLI and the single-file page use the parser from `src/core.js`. Rebuild with `node build.cjs` after editing `src/`.

## Protocol references

- [OpenAI function calling and streaming](https://developers.openai.com/api/docs/guides/function-calling)
- [Anthropic streaming messages](https://platform.claude.com/docs/en/build-with-claude/streaming)
- [WHATWG server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation)

MIT, see [LICENSE](LICENSE). Independent project, not affiliated with either provider.
