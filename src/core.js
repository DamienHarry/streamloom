const StreamLoom = (() => {
  const LIMIT = 500000, MAX_CALLS = 200;
  const obj = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const validIndex = value => Number.isSafeInteger(value) && value >= 0;
  const isText = value => typeof value === "string";
  const rawName = (value, fallback) => isText(value) && value.length ? value : fallback;

  // The callback receives each data event, including an EOF tail that did not dispatch.
  function parseSSE(content, visit, onUnknown) {
    let event = "", data = [], lineNumber = 0, firstLine = 0, lastLine = 0;
    function dispatch(terminated) {
      if (data.length) visit({ event, data: data.join("\n"), line: firstLine, lastLine, terminated });
      event = ""; data = []; firstLine = 0;
    }
    const lines = content.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
    // split() produces a final empty element for a single trailing newline. It
    // terminates the preceding line, not the SSE event, so discard that element.
    if (lines[lines.length - 1] === "") lines.pop();
    for (const line of lines) {
      lineNumber++;
      if (line === "") { dispatch(true); continue; }
      if (line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const name = colon < 0 ? line : line.slice(0, colon);
      let value = colon < 0 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (onUnknown && name !== "event" && name !== "data" && name !== "retry" && name !== "id") onUnknown(lineNumber);
      if (name === "event") event = value;
      if (name === "data") {
        if (!data.length) firstLine = lineNumber;
        lastLine = lineNumber;
        data.push(value);
      }
    }
    dispatch(false);
  }

  // The caller has already checked the complete text with JSON.parse.
  // Read tokens again instead of serializing a possibly rounded Number.
  function* tokens(text) {
    for (const hit of text.matchAll(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:]/g)) {
      yield {word:hit[0], at:hit.index, end:hit.index + hit[0].length};
    }
  }

  // Locate a direct member in a validated object, including escaped keys.
  // Iterating keeps even deeply nested data off the JavaScript call stack.
  function memberText(text, key) {
    let level = 0, lastKey = null, next = false, at = -1;
    for (const t of tokens(text)) {
      const w = t.word;
      if (next) { at = t.at; next = false; }
      if (w === '{' || w === '[') level++;
      else if (w === '}' || w === ']') level--;
      else if (level === 1 && w[0] === '"') lastKey = w;
      else if (level === 1 && w === ':' && lastKey !== null && JSON.parse(lastKey) === key) next = true;
      if (level === 1 && at !== -1) return text.slice(at, t.end);
    }
    return null;
  }

  // Format whitespace only. Keep property order, escapes, -0, very large
  // integers, tiny fractions and exponents exactly as they appeared.
  function indent(text) {
    const parts = [];
    let level = 0, prev = '';
    const line = () => parts.push('\n', '  '.repeat(level));
    for (const {word:w} of tokens(text)) {
      const close = w === ']' || w === '}';
      const open = prev === '[' || prev === '{';
      if (close) level--;
      if ((close && !open) || (open && !close) || prev === ',') line();
      parts.push(w);
      if (w === ':') parts.push(' ');
      if (w === '[' || w === '{') level++;
      prev = w;
    }
    return parts.join('');
  }

  // Check after parsing, before consuming any values. Decode escaped key
  // names so duplicate spellings cannot silently override the first value.
  function duplicateKeys(text) {
    const stack=[];
    for (const {word,end} of tokens(text)) {
      if (word==="{" || word==="[") {
        stack.push(word==="{" ? new Set() : null);
      } else if (word==="}" || word==="]") stack.pop();
      else if (word[0] === '"') {
        let i=end;
        while (i<text.length && /\s/.test(text[i])) i++;
        if (text[i]!==":") continue;
        const key=JSON.parse(word), seen=stack[stack.length-1];
        if (seen.has(key)) return true;
        seen.add(key);
      }
    }
    return false;
  }

  // Avoid quadratic indentation cost and deeply recursive JSON.stringify.
  function shallowEnough(value, limit) {
    const stack = [[value, 0]];
    while (stack.length) {
      const [item, depth] = stack.pop();
      if (!item || typeof item !== "object") continue;
      if (depth >= limit) return false;
      for (const child of Object.values(item)) {
        if (child && typeof child === "object") stack.push([child, depth + 1]);
      }
    }
    return true;
  }
  function inspect(content, {onPacket, onUnknown, provenance = false} = {}) {
    if (typeof content !== "string" || content.length > LIMIT) {
      return { calls: [], events: 0, warningCount: 1, cappedCalls: false, warnings: ["Capture must be text and no longer than 500,000 characters."] };
    }
    const calls = new Map(), warnings = [];
    let events = 0, warningCount = 0, cappedCalls = false;
    function warn(message) { warningCount++; if (warnings.length < 20) warnings.push(message); }
    let currentLine = 0, lastLine = 0;
    // The visible trace is capped. Source ranges for a comparison must still
    // cover the entire argument, even when it arrived in many tiny pieces.
    const range = (start, end) => ({start,end,line:currentLine,lastLine,event:events});
    function record(c, kind, units = 0) {
      // A single choice end may close many calls. Keep the first 39 steps
      // plus the latest one to bound the UI even for repeated end markers.
      const entry = {line: currentLine, event: events, kind, units};
      c.steps++;
      if (c.trace.length === 40) c.trace[39] = entry;
      else c.trace.push(entry);
    }
    function call(key, source, label) {
      if (!calls.has(key)) {
        if (calls.size >= MAX_CALLS) {
          if (!cappedCalls) { cappedCalls = true; warn("Only the first 200 calls are shown."); }
          return null;
        }
        calls.set(key, { source, label, position: Number(key.slice(key.lastIndexOf(":")+1)), spans: [], name: "", id: "", raw: "", snapshot: null, fallback: null, fragments: 0, complete: false, issue: "", ending: "", trace: [], steps: 0 });
      }
      return calls.get(key);
    }
    function metadata(c, name, id) {
      for (const [key, value] of [["name", name], ["id", id]]) {
        if (!isText(value) || !value) continue;
        if (c[key] && c[key] !== value) c.issue ||= "This call index contains conflicting metadata. Inspect one response at a time.";
        c[key] ||= value;
      }
    }
    function delta(c, value) {
      if (!isText(value) || !value) return;
      if (c.complete) c.issue ||= "An argument fragment arrived after the tool call closed.";
      if (provenance) c.spans.push(range(c.raw.length, c.raw.length + value.length));
      c.raw += value; c.fragments++;
      record(c, "fragment", value.length);
    }
    function done(c, authoritative, kind = "closed") {
      record(c, kind, isText(authoritative) ? authoritative.length : 0);
      if (isText(authoritative)) {
        if (c.snapshot !== null && c.snapshot !== authoritative) c.issue ||= "Conflicting final argument snapshots were recorded.";
        if (c.raw && c.raw !== authoritative) c.issue ||= "The final argument snapshot differs from the concatenated fragments.";
        c.snapshot = authoritative;
        if (provenance) c.finalRange = range(0,authoritative.length);
      }
      c.complete = true;
    }
    const anthropicKey = (generation, index) => `anthropic:${generation}:${index}`;
    const responseKey = (generation, index) => `response:${generation}:${index}`;
    let anthropicGeneration = 0, responseGeneration = 0, chatGeneration = 0;

    parseSSE(content, ({event, data, line, lastLine:end, terminated}) => {
      events++; currentLine = line; lastLine = end;
      if (!terminated) warn(`Line ${line}: final event had no blank-line terminator; only its fragments are used.`);
      if (data.trim() === "[DONE]") {
        onPacket?.(null, "[DONE]", line, data, event);
        if (terminated) chatGeneration++;
        return;
      }
      let packet;
      try { packet = JSON.parse(data); }
      catch { warn(`Line ${line}: SSE data is not valid JSON; event skipped.`); return; }
      if (!obj(packet)) { onUnknown?.(line); return; }
      if (duplicateKeys(data)) {
        warn("Line " + line + ": duplicate field in SSE JSON. Event skipped.");
        return;
      }
      const type = packet.type || event;
      onPacket?.(packet, type, line, data, event);
      if (packet.error || type === "error" || type === "response.failed" || type === "response.incomplete") {
        warn(`Line ${line}: provider reported an error or incomplete response.`);
      }

      if (type === "message_start") anthropicGeneration++;
      if (type === "response.created") responseGeneration++;

      if (type === "content_block_start" && validIndex(packet.index) && packet.content_block?.type === "tool_use") {
        const c = call(anthropicKey(anthropicGeneration, packet.index), "Anthropic Messages", `Block ${packet.index}`);
        if (!c) return;
        metadata(c, packet.content_block.name, packet.content_block.id);
        record(c, "start");
        if (obj(packet.content_block.input)) {
          c.fallback = memberText(memberText(data, "content_block"), "input");
          if (provenance) c.inputRange = range(0,c.fallback.length);
        }
      } else if (type === "content_block_delta" && validIndex(packet.index) && packet.delta?.type === "input_json_delta") {
        const c = call(anthropicKey(anthropicGeneration, packet.index), "Anthropic Messages", `Block ${packet.index}`);
        if (c) delta(c, packet.delta.partial_json);
      } else if (type === "content_block_stop" && validIndex(packet.index) && terminated) {
        const c = calls.get(anthropicKey(anthropicGeneration, packet.index));
        if (c) done(c);
      }

      if (validIndex(packet.output_index)) {
        let c;
        const key = responseKey(responseGeneration, packet.output_index);
        const label = `Output ${packet.output_index}`;
        if ((type === "response.output_item.added" || type === "response.output_item.done") && packet.item?.type === "function_call") {
          c = call(key, "OpenAI Responses", label);
          if (c) {
            metadata(c, packet.item.name, packet.item.id);
            if (type === "response.output_item.added") {
              record(c, "start");
              delta(c, packet.item.arguments);
            }
            if (type === "response.output_item.done" && terminated) {
              if (!packet.item.status || packet.item.status === "completed") done(c, packet.item.arguments);
              else {
                done(c, packet.item.arguments, "provider stopped");
                c.complete = false;
                c.ending = "Provider reported that this output item did not complete.";
              }
            }
          }
        } else if (type === "response.function_call_arguments.delta" || type === "response.function_call_arguments.done") {
          c = call(key, "OpenAI Responses", label);
          if (c) {
            metadata(c, packet.name, packet.item_id);
            if (type.endsWith(".delta")) delta(c, packet.delta);
            else if (terminated) done(c, packet.arguments, "arguments done");
          }
        }
      }

      if (Array.isArray(packet.choices)) for (const choice of packet.choices) {
        if (!obj(choice) || !validIndex(choice.index)) continue;
        const prefix = `chat:${chatGeneration}:${choice.index}:`;
        if (Array.isArray(choice.delta?.tool_calls)) for (const t of choice.delta.tool_calls) {
          if (!obj(t) || !validIndex(t.index) || (t.type && t.type !== "function")) continue;
          const c = call(prefix + t.index, "OpenAI Chat Completions", `Choice ${choice.index} · Call ${t.index}`);
          if (c) {
            if (!c.steps || (!c.name && t.function?.name)) record(c, "tool metadata");
            metadata(c, t.function?.name, t.id);
            delta(c, t.function?.arguments);
          }
        }
        if (terminated && choice.finish_reason) for (const [key, c] of calls) {
          if (!key.startsWith(prefix)) continue;
          if (choice.finish_reason === "tool_calls") done(c);
          else if (!c.complete) {
            record(c, "choice stopped");
            const reason = typeof choice.finish_reason === "string" ? choice.finish_reason : "unknown";
            c.ending = "Choice ended with reason " + reason + ", not tool_calls.";
          }
        }
      }
    }, onUnknown);

    return { events, warningCount, cappedCalls, warnings: warningCount > warnings.length ? [...warnings, `${warningCount - warnings.length} more diagnostics suppressed.`] : warnings,
      calls: Array.from(calls.values(), c => {
        const raw = c.snapshot ?? (c.raw || c.fallback || "");
        let pretty = null, invalid = c.issue;
        try {
          const parsed = JSON.parse(raw);
          if (!obj(parsed)) invalid ||= "Arguments must be a JSON object.";
          else if (duplicateKeys(raw)) invalid ||= "Arguments contain duplicate JSON object keys.";
          else if (raw.length <= 32000 && shallowEnough(parsed, 40)) pretty = indent(raw);
        } catch { invalid ||= "Arguments are not valid JSON."; }
        const status = c.issue || (c.complete && invalid) ? "invalid" : c.complete ? "complete" : "incomplete";
        const explanation = status === "invalid" ? invalid : status === "incomplete" ? c.ending || "No terminating event for this call was found." : "Arguments form a JSON object and the call was closed.";
        const spans = c.spans.length && c.raw === raw ? c.spans :
          c.snapshot !== null ? [c.finalRange] : c.fallback ? [c.inputRange] : [];
        const extra = provenance ? {position:c.position, named:!!c.name.trim(), origins:spans.filter(Boolean)} : {};
        return { ...extra, source: c.source, label: c.label, trace: c.trace, steps: c.steps, name: rawName(c.name, "Unnamed call"), id: c.id, raw, pretty, status, explanation, fragments: c.fragments, alternate: c.snapshot !== null && c.raw && c.raw !== c.snapshot ? c.raw : null };
      }) };
  }
  // Build from a numeric allowlist, never from the visible diagnostic text.
  function shareSummary(report) {
    const byStatus = { complete: 0, incomplete: 0, invalid: 0 };
    const byProvider = { openaiChat: 0, openaiResponses: 0, anthropicMessages: 0 };
    let argumentFragments = 0;
    for (const call of report.calls) {
      if (Object.hasOwn(byStatus, call.status)) byStatus[call.status]++;
      if (call.source === "OpenAI Chat Completions") byProvider.openaiChat++;
      if (call.source === "OpenAI Responses") byProvider.openaiResponses++;
      if (call.source === "Anthropic Messages") byProvider.anthropicMessages++;
      argumentFragments += call.fragments;
    }
    return {
      schema: "streamloom.capture-summary.v1", events: report.events,
      reportedCalls: report.calls.length, callLimitHit: report.cappedCalls,
      diagnostics: report.warningCount, argumentFragments, byStatus, byProvider
    };
  }
  return { LIMIT, MAX_CALLS, parseSSE, inspect, shareSummary, tokens, memberText, duplicateKeys };
})();
if (typeof module !== "undefined" && module.exports) module.exports = StreamLoom;
