# Interpreting the report

[Home](../README.md) · [中文说明](../README.zh-CN.md) · [Fixtures](../examples/)

## Capture boundaries

Read one ordered server-sent event stream per input. LF, CRLF and CR are accepted. A blank line dispatches an event. Multiple `data` lines contribute a newline between their values. Source positions refer to the first and last data lines of each event. Fragments are slices of **decoded** argument text, so a source line can show an escaped spelling of the highlighted value. All offsets in the implementation are UTF-16 code units.

**Inspect** keeps unclosed calls visible, including arguments seen at an incomplete end of file. A closing marker in an unterminated event does not close a call. The trace shows up to 40 entries per call, keeping the first 39 and last when necessary. The comparison view keeps complete source ranges separately.

**Compare** uses only complete named JSON client functions from one supported answer per side. Each call needs its protocol-specific closing evidence. A full transport transcript is not required. A recording can start late or omit whole calls without leaving a detectable gap. Multiple choices, unsupported events, duplicate keys, conflicting IDs, reported failures, open calls and other detectable ambiguities require review. Generated call IDs help check consistency *inside* a capture. They never join the two captures.

**AI SDK** has stricter boundaries. It expects one UI message with `start`, one or more `start-step` … `finish-step` pairs, `finish` and a dispatched `[DONE]`. An explicit finish reason must be `stop` or `tool-calls`. Each client function needs a `tool-input-start`, at least one `tool-input-delta`, and a `tool-input-available` in that step. Only object inputs are compared. Ancillary text, sources, metadata and outputs are outside the input check. Errors, resets, unknown events, provider-executed tools, text-encoded inputs and ambiguous pairings require review. A partial report can still show usable calls. Its overall verdict remains `review`.

## Exact JSON values

The reader checks JSON syntax, rejects duplicate member names after decoding escapes, then reads the validated tokens again. It keeps the original decimal spelling even for an embedded object such as `input`. Reserializing a parsed object would silently round some numbers.

- Object member order and insignificant whitespace do not count. Strings compare by their decoded contents, without Unicode normalization. String `"1"` and number `1` remain distinct.
- Numbers use a signed sequence of significant digits and an adjusted base-10 exponent. `1`, `1.00` and `10e-1` agree. `-0` and `0` agree. Large exponents are never expanded to a string of zeros.
- Array positions are significant. A missing field differs from `null`. Names are compared literally. Paths escape `~` as `~0` and `/` as `~1`.
- A changed scalar, a type change, or an added or removed subtree counts as one edit at that location. The UI previews up to 100 edits per selected comparison. If a first numeric alias appears later, it replaces the last preview.

## Why two matched field lists can hide a swap

For each distinct function name and entire argument object, let `a` and `b` be its counts. The number of matches is the sum of `min(a, b)`. Repeating the same call twice on one side and once on the other leaves one unmatched occurrence. No heuristic pairs the unmatched calls. Selecting two rows changes only the illustration. The complete comparison keeps duplicates and all fields.

If the full counts agree, compare the sequence ordered by provider index. A mismatch gives `reordered`. Arrival order can differ from provider index. Treat order as significant unless the downstream actions are independent.

A field projection replaces each call's arguments with the selected values. Each pointer can stand for a scalar value, an array marker, an object marker or a missing value. Children have separate pointers. The root is excluded. A field set distinguishes two recordings when any projected combination occurs a different number of times.

1. Cancel identical whole calls on both sides. Each contributes one occurrence of the same tuple to every projection, so this cannot change a count difference.
2. Remove constant fields. Fields that induce the same partition of the remaining calls are interchangeable for equality of tuple counts. Keep one representative.
3. Try subsets by increasing number of fields, counting occurrences on each side. The first difference proves a minimum cardinality among these path features. There may be other sets of that size. If the call counts differ, no fields are needed.
4. Show the selected projection on **all** calls, including those canceled during the search. This lets the viewer check how the fields behave in the original data.

The search checks up to eight fields together, 4,096 distinct paths, 1,500,000 accumulated path units per function and a shared budget of 2,400,000 work units. If exhausted, `bounded` makes no minimum claim. The exact comparison is independent of that search. Run `node dev/projections.cjs 9000` to compare generated small cases with uncanceled enumeration.

## Reading numeric warnings

`additionalMatchesUsingNumber` recomputes the match count after projecting all numeric tokens through JavaScript `Number`. It counts additional **whole calls** that would appear to match. This is a diagnostic model, not a claim about any specific downstream implementation.

In the single-stream SDK report, `numberAliases` counts individual numeric edits with the same JavaScript numeric representation. `formatOnly` counts equal inputs whose original JSON spelling differs. `coalesced` counts groups within one step and function where distinct scalar inputs at the same typed path become a common final value. An intentional trim can do that too. Missing values, added defaults, containers and unpaired calls are excluded from that grouping. The interface previews 16 groups with up to eight distinct original values per group.

## Resource limits and use

Inputs are limited to 500,000 UTF-16 units each and reports to 200 calls. Exact comparison allows 96 nested levels below the root and 1,024 exponent digits. Exceeding these limits can require review. The inspection preview omits formatting for large or deep values while retaining the raw arguments. The UI may shorten long labels or values. Open the original event to read the full text.

Use known synthetic logs for checks. A summary cannot reproduce a failure without the original fixture. Aggregate counts can reveal workload and error patterns. Review them before sharing.
