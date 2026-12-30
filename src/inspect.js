(() => {
  const byId = id => document.getElementById(id);
  const input = byId("capture"), output = byId("results"), status = byId("status");
  const sse = (...records) => records.map(p => p === "[DONE]" ? "data: [DONE]\n\n" : `data: ${JSON.stringify(p)}\n\n`).join("");
  const chatChunk = (tools, reason = null) => ({ choices:[{index:0, delta: {tool_calls: tools}, finish_reason: reason}] });
  const samples = {
    chat: sse(
      chatChunk([{index:0,id:"call_demo",type:"function",function:{name:"lookup_city",arguments:'{"cit'}}]),
      chatChunk([{index:0,function:{arguments:'y":"Oslo"}'}}]),
      chatChunk([], "tool_calls"), "[DONE]"),
    response: sse(
      {type:"response.output_item.added",output_index:0,item:{id:"fc_demo",type:"function_call",name:"unit_convert",arguments:""}},
      {type:"response.function_call_arguments.delta",output_index:0,item_id:"fc_demo",delta:'{"from":"cm",'},
      {type:"response.function_call_arguments.delta",output_index:0,item_id:"fc_demo",delta:'"value":18}'},
      {type:"response.function_call_arguments.done",output_index:0,item_id:"fc_demo",arguments:'{"from":"cm","value":18}'}),
    anthropic: sse(
      {type:"content_block_start",index:1,content_block:{type:"tool_use",id:"toolu_demo",name:"search_notes",input:{}}},
      {type:"content_block_delta",index:1,delta:{type:"input_json_delta",partial_json:'{"query":"waves"}'}},
      {type:"content_block_stop",index:1},
      {type:"content_block_start",index:3,content_block:{type:"tool_use",id:"toolu_partial",name:"open_note",input:{}}},
      {type:"content_block_delta",index:3,delta:{type:"input_json_delta",partial_json:'{"slug":"harmonic'}})
  };
  function make(tag, content, cls) {
    const el = document.createElement(tag);
    if (content !== undefined) el.textContent = content;
    if (cls) el.className = cls;
    return el;
  }
  function block(heading, value) {
    const details = make("details");
    details.append(make("summary", heading), make("pre", value));
    return details;
  }
  function trace(c, starts) {
    const box = make("details");
    box.append(make("summary", "Event trace · " + c.steps + (c.steps === 1 ? " step" : " steps")));
    box.append(make("p", "Select a step to highlight its first data line. Sizes count decoded UTF-16 units.", "small muted"));
    const entries = make("div", undefined, "trace");
    for (const [i, step] of c.trace.entries()) {
      if (i === 39 && c.steps > 40) entries.append(make("span", (c.steps - 40) + " intermediate steps hidden", "small muted"));
      const button = make("button", "#" + step.event + " · L" + step.line + " · " + step.kind +
        (step.units ? " · " + step.units + " units" : ""));
      button.type = "button";
      button.addEventListener("click", () => {
        const offset = starts[step.line - 1], end = starts[step.line];
        input.focus();
        input.setSelectionRange(offset, end === undefined ? input.value.length : end - 1);
      });
      entries.append(button);
    }
    box.append(entries);
    return box;
  }
  let generation = 0;
  function invalidate(message) {
    generation++;
    output.replaceChildren();
    status.textContent = message;
  }
  function render() {
    generation++;
    output.replaceChildren();
    if (!input.value.trim()) { status.textContent = "Paste a capture or load a sample."; return; }
    const report = StreamLoom.inspect(input.value);
    const starts = [0];
    if (report.calls.length) {
      const text = input.value;
      for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
    }
    const counts = Object.fromEntries(["complete","incomplete","invalid"].map(state => [state, report.calls.filter(c => c.status === state).length]));
    status.textContent = report.calls.length ? `${report.events} events · ${counts.complete} complete · ${counts.incomplete} incomplete · ${counts.invalid} invalid`
      : `${report.events} events · No supported tool calls found.`;
    if (report.warnings.length) {
      const details = make("details");
      const list = make("ul");
      for (const warning of report.warnings) list.append(make("li", warning));
      details.append(make("summary", `Capture diagnostics (${report.warningCount})`), list);
      details.open = true;
      output.append(details);
    }
    for (const c of report.calls) {
      const card = make("article", undefined, "call");
      card.append(make("h3", c.name), make("span", c.status, `tag ${c.status}`));
      card.append(make("p", `${c.source} · ${c.label} · ${c.fragments} argument fragments`, "small muted"));
      if (c.id) card.append(make("p", `ID: ${c.id}`, "small muted"));
      card.append(make("p", c.explanation, "small"));
      card.append(make("pre", c.raw || "(no argument text)"));
      if (c.pretty !== null && c.status === "complete" && c.pretty !== c.raw) {
        card.append(block("Formatted preview · original number tokens", c.pretty));
      }
      if (c.alternate) card.append(block("Concatenated fragments (conflicting)", c.alternate));
      if (c.steps) card.append(trace(c, starts));
      output.append(card);
    }
    const share = make("details");
    share.append(
      make("summary", "Shareable summary (counts only)"),
      make("p", "This summary leaves out names, IDs, arguments, and diagnostic text. Review the counts before sharing.", "small muted"),
      make("pre", JSON.stringify(StreamLoom.shareSummary(report), null, 2))
    );
    const save = make("button", "Download counts JSON");
    save.type = "button";
    save.addEventListener("click", () => {
      const json = JSON.stringify(StreamLoom.shareSummary(report), null, 2) + "\n";
      const url = URL.createObjectURL(new Blob([json], {type:"application/json"}));
      const link = make("a");
      link.href = url; link.download = "streamloom-summary.json";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    share.append(save);
    output.append(share);
  }
  input.addEventListener("input", () => invalidate("Capture changed. Inspect again to update the results."));
  byId("file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    invalidate("Opening capture…");
    const ticket = generation;
    try {
      if (file.size > StreamLoom.LIMIT * 3 + 3) throw new Error();
      const text = new TextDecoder("utf-8", {fatal: true}).decode(await file.arrayBuffer());
      if (ticket !== generation) return;
      if (text.length > StreamLoom.LIMIT || text.includes("\0")) throw new Error();
      input.value = text;
      render();
    } catch {
      if (ticket === generation) status.textContent = "Could not open this capture. Choose a UTF-8 text file up to 500,000 characters. The editor is unchanged.";
    }
  });
  byId("load").addEventListener("click", () => { input.value = samples[byId("sample").value]; render(); });
  byId("run").addEventListener("click", render);
  byId("clear").addEventListener("click", () => { input.value = ""; render(); input.focus(); });
})();
