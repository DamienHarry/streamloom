(() => {
  const t=(en,zh)=>document.documentElement?.lang==='zh-CN'?zh:en;
  function translate(text) {
    if(t(false,true)===false) return text;
    const labels={
      'Arguments form a JSON object and the call was closed.':'调用已结束，参数是完整的 JSON 对象。',
      'This call index contains conflicting metadata. Inspect one response at a time.':'同一序号的调用标识或名称不一致，请逐份查看响应。',
      'An argument fragment arrived after the tool call closed.':'调用结束后仍有参数片段。',
      'Conflicting final argument snapshots were recorded.':'不同结束事件中的最终参数不一致。',
      'The final argument snapshot differs from the concatenated fragments.':'最终参数和逐段拼接的内容不同。',
      'Provider reported that this output item did not complete.':'服务端报告该项未完成。',
      'No terminating event for this call was found.':'没有找到该调用的结束事件。',
      'Arguments must be a JSON object.':'参数必须是 JSON 对象。',
      'Arguments contain duplicate JSON object keys.':'参数对象中有重名的字段。',
      'Arguments are not valid JSON.':'参数无法解析为 JSON。',
      'Capture must be text and no longer than 500,000 characters.':'日志必须是文本，长度不可超过 500,000 个 UTF-16 单元。',
      'Only the first 200 calls are shown.':'仅显示前 200 次调用。',
      'final event had no blank-line terminator; only its fragments are used.':'末尾缺少用于发送事件的空行，只提取其中的参数片段。',
      'SSE data is not valid JSON; event skipped.':'数据不是有效 JSON，已跳过。',
      'duplicate field in SSE JSON. Event skipped.':'SSE 数据中有重复字段，已跳过。',
      'provider reported an error or incomplete response.':'服务端报告错误或响应不完整。',
      'fragment':'参数片段','start':'开始','closed':'已结束','tool metadata':'工具信息',
      'arguments done':'参数结束','choice stopped':'回答结束','provider stopped':'服务端终止',
      'complete':'完整','invalid':'无效','incomplete':'未完成'
    };
    const line=/^Line (\d+): (.*)$/.exec(text);
    if(line) return '第 '+line[1]+' 行，'+translate(line[2]);
    const stop=/^Choice ended with reason (.*), not tool_calls\.$/s.exec(text);
    if(stop) return '候选回答的结束原因是 '+stop[1]+'，不满足 tool_calls 条件。';
    if(Object.hasOwn(labels,text))return labels[text];
    return text.replace(/^(\d+) more diagnostics suppressed\./,'另有 $1 条提示未显示。')
      .replace(/^Choice (\d+) · Call (\d+)$/,'候选 $1 · 调用 $2').replace(/^Output (\d+)$/,'输出 $1').replace(/^Block (\d+)$/,'内容块 $1');
  }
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
    if (tag === 'pre') el.tabIndex = 0;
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
    box.append(make("summary", t("Event trace · " + c.steps + (c.steps === 1 ? " step" : " steps"),"事件记录 · "+c.steps+" 步")));
    box.append(make("p", t("Select a step to highlight its first data line. Sizes count decoded UTF-16 units.","点选一步以定位到起始数据行。长度以解码后的 UTF-16 单元计。"), "small muted"));
    const entries = make("div", undefined, "trace");
    for (const [i, step] of c.trace.entries()) {
      if (i === 39 && c.steps > 40) entries.append(make("span", (c.steps - 40) + t(" intermediate steps hidden"," 个中间步骤已隐藏"), "small muted"));
      const button = make("button", "#" + step.event + " · L" + step.line + " · " + translate(step.kind) +
        (step.units ? " · " + step.units + t(" units"," 单元") : ""));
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
  let generation = 0,shown=false;
  if(typeof window!=="undefined")window.refreshInspector=()=>{if(shown)render();};
  function invalidate(message) {
    generation++;shown=false;
    output.replaceChildren();
    status.textContent = message;
  }
  function render() {
    generation++;
    output.replaceChildren();
    shown=!!input.value.trim();
    if (!shown) { status.textContent = t("Paste a capture or load a sample.","请粘贴日志或载入示例。"); return; }
    const report = StreamLoom.inspect(input.value);
    if(!report.calls.length && typeof window!=='undefined' && window.inspectUIMessage &&
      input.value.length<=StreamLoom.LIMIT && !input.value.includes('\0')) {
      let sdk=false;
      StreamLoom.parseSSE(input.value,({data})=>{
        if(sdk||data==='[DONE]')return;
        try {sdk=['tool-input-start','tool-input-delta','tool-input-available'].includes(JSON.parse(data)?.type);}
        catch { /* The reader already reports malformed input. */ }
      });
      if(sdk) {
        status.textContent=t('This looks like a Vercel AI SDK UI message.','这份日志可能是 Vercel AI SDK 界面消息。');
        const button=document.createElement('button');
        button.id='moveSDK';button.className='primary';
        button.textContent=t('Move capture to AI SDK →','移至 AI SDK 检查 →');
        button.onclick=()=>window.inspectUIMessage(input.value);
        output.append(button);
        return;
      }
    }
    const starts = [0];
    if (report.calls.length) {
      const text = input.value;
      for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
    }
    const counts = Object.fromEntries(["complete","incomplete","invalid"].map(state => [state, report.calls.filter(c => c.status === state).length]));
    status.textContent = report.calls.length ? `${report.events} events · ${counts.complete} complete · ${counts.incomplete} incomplete · ${counts.invalid} invalid`
      : `${report.events} events · No supported tool calls found.`;
    if(t(false,true))status.textContent=report.events+' 个事件 · '+(report.calls.length?
      '完整 '+counts.complete+' · 未完成 '+counts.incomplete+' · 无效 '+counts.invalid:'没有找到受支持的调用。');
    if (report.warnings.length) {
      const details = make("details");
      const list = make("ul");
      for (const warning of report.warnings) list.append(make("li", translate(warning)));
      details.append(make("summary",t("Capture diagnostics","日志提示")+" ("+report.warningCount+")"), list);
      details.open = true;
      output.append(details);
    }
    for (const c of report.calls) {
      const card = make("article", undefined, "call");
      card.append(make("h3", c.name), make("span", translate(c.status), `tag ${c.status}`));
      card.append(make("p", c.source+" · "+translate(c.label)+" · "+c.fragments+t(" argument fragments"," 个参数片段"), "small muted"));
      if (c.id) card.append(make("p", `ID: ${c.id}`, "small muted"));
      card.append(make("p", translate(c.explanation), "small"));
      card.append(make("pre", c.raw || t("(no argument text)","（无参数文本）")));
      if (c.pretty !== null && c.status === "complete" && c.pretty !== c.raw) {
        card.append(block(t("Formatted preview · original number tokens","格式化预览 · 数字写法保持不变"), c.pretty));
      }
      if (c.alternate) card.append(block(t("Concatenated fragments (conflicting)","拼接片段（有冲突）"), c.alternate));
      if (c.steps) card.append(trace(c, starts));
      output.append(card);
    }
    const share = make("details");
    share.append(
      make("summary", t("Shareable summary (counts only)","分享统计（只含计数）")),
      make("p", t("This summary leaves out names, IDs, arguments, and diagnostic text. Review the counts before sharing.","省略名称、标识、参数和诊断原文。分享前请复核统计。"), "small muted"),
      make("pre", JSON.stringify(StreamLoom.shareSummary(report), null, 2))
    );
    const save = make("button", t("Download counts JSON","下载统计 JSON"));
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
  input.addEventListener("input", () => invalidate(t("Capture changed. Inspect again to update the results.","日志已修改，请重新检查。")));
  byId("file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    invalidate(t("Opening capture…","正在打开日志…"));
    const ticket = generation;
    try {
      if (file.size > StreamLoom.LIMIT * 3 + 3) throw new Error();
      const text = new TextDecoder("utf-8", {fatal: true}).decode(await file.arrayBuffer());
      if (ticket !== generation) return;
      if (text.length > StreamLoom.LIMIT || text.includes("\0")) throw new Error();
      input.value = text;
      render();
    } catch {
      if (ticket === generation) status.textContent = t("Could not open this capture. Choose a UTF-8 text file up to 500,000 characters. The editor is unchanged.","无法打开日志。请检查 UTF-8 编码和 500,000 个 UTF-16 单元的长度上限。原有输入未改动。");
    }
  });
  byId("load").addEventListener("click", () => { input.value = samples[byId("sample").value]; render(); });
  byId("run").addEventListener("click", render);
  byId("clear").addEventListener("click", () => { input.value = ""; render(); input.focus(); });
})();
