# StreamLoom

**Reassemble tool-call arguments from raw server-sent events without sending a capture anywhere.**

Open [`index.html`](index.html) in a modern browser. There is no installation, account, connection, or API key. Choose a synthetic sample and select **Load sample**, or paste raw SSE lines and select **Inspect capture**.

## What it detects

| Source | How fragments are grouped | Completion evidence |
| --- | --- | --- |
| OpenAI Chat Completions | Choice and tool indexes | The choice finishes with `tool_calls` |
| OpenAI Responses | Output index | An arguments-done event or a completed function-call item |
| Anthropic Messages | Content-block index | Matching content-block-stop event |

StreamLoom distinguishes **complete** calls from **incomplete** captures with missing closing evidence and **invalid** calls with malformed arguments or conflicting data. It shows captured arguments even if parsing fails, and warns about broken SSE records. A complete result verifies that the reconstructed arguments are a JSON object and the capture contained closing evidence. It is not a tool-schema check and does not execute or infer arguments.

Try the Anthropic sample for a valid call followed by an intentionally truncated one. The other samples include an argument split between chunks. All samples are synthetic.

## Share a diagnostic without sharing the capture

After inspecting a capture, expand **Shareable summary (counts only)** and copy the JSON. It reports events, the number of diagnostics, tool-call counts by protocol and completion state, and whether the 200-call cap was reached. It excludes tool names, call IDs, argument text, provider messages, and warning details. This is an aggregate summary, not a redacted capture or a replay fixture. Review the counts before sharing if even workload metadata is sensitive.

## Scope and privacy

Paste one original, ordered SSE capture at a time, including the blank lines between events. This version handles client function/tool calls only. It does not reconstruct server-hosted tools, custom text tool calls, proprietary multiplexed transports, or SDK event dumps. It does not fetch URLs, replay calls, write capture contents to storage, or claim the capture is genuine. Input is limited to 500,000 characters and the report to the first 200 calls. For sensitive material, prefer a redacted or synthetic capture; browser extensions and synchronized clipboards are outside the app's control.

## Tests

Run `node --test test.cjs` (Node 18+, no install). The tests load the exact parser embedded in the standalone HTML file.

## Protocol references

- [OpenAI function calling and streaming](https://developers.openai.com/api/docs/guides/function-calling)
- [Anthropic streaming messages](https://platform.claude.com/docs/en/build-with-claude/streaming)
- [WHATWG server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation)

MIT, see [LICENSE](LICENSE). Independent project, not affiliated with either provider.
