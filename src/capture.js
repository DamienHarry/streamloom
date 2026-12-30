'use strict';
// A comparison is deliberately narrower than the single-capture reader.
// Compare one observed set of client functions per side. Avoid silently
// treating several answers, unfinished calls or skipped events as matches.
const LoomCapture = ((reader,exact)=>{
  const object = x=>x!==null && typeof x==='object' && !Array.isArray(x);
  const string = x=>typeof x==='string';
  const valid = x=>Number.isSafeInteger(x) && x>=0;
  const own=(x,k)=>object(x)&&Object.hasOwn(x,k);
  const content = new Set(['text','thinking','redacted_thinking']);
  const simple = new Set(['text_delta','citations_delta','thinking_delta','signature_delta']);
  const channels = ['chat','responses','messages'];

  function analyze(text) {
    const issues=new Map(), calls=[], seen=new Set(), choices=new Set();
    const chunks=new Map(), items=new Map(), ends=new Set(), done=new Set(), argDone=new Set();
    const ids=new Map(), callIds=new Map(), snapshots=new Map(), started=new Set();
    let protocol=null, boundary=false, lastSequence=null, responseId=null, completedAt=0;
    let packets=0, pastEnd=false;
    function report(code,line=0) {
      if (!issues.has(code)) issues.set(code,line);
    }
    function family(source,line) {
      if (protocol && protocol!==source) report('mixed',line);
      protocol ||= source;
    }
    function stamp(id,line) {
      if (id==null) return;
      if (!string(id) || !id.trim()) report('packet',line);
      else if (responseId && responseId!==id) report('multiple',line);
      else responseId=id;
    }
    function link(map,index,id,line) {
      if (id===undefined || id===null || id==='') return;
      if (!string(id)) {report('packet',line);return;}
      if (map.has(index) && map.get(index)!==id) report('identity',line);
      else map.set(index,id);
    }
    function unique(map) {
      const refs=new Set();
      for (const id of map.values()) {
        if (refs.has(id)) report('identity');
        refs.add(id);
      }
    }
    function start(line) {
      if (started.size || seen.size) report('multiple',line);
      started.add(line);
    }
    function chat(p,line) {
      family('chat',line);
      stamp(p.id,line);
      for (const c of p.choices) {
        if (!object(c) || !valid(c.index)) {report('packet',line);continue;}
        if (ends.has(c.index)) report('closed',line);
        choices.add(c.index);
        if (choices.size>1) report('choices',line);
        if (c.message || (c.delta!=null && !object(c.delta)) || c.delta?.function_call) report('unsupported',line);
        const tools=c.delta?.tool_calls;
        if (tools!=null && !Array.isArray(tools)) report('packet',line);
        for (const t of Array.isArray(tools)?tools:[]) {
          if (!object(t) || !valid(t.index) || !object(t.function)) { report('packet',line);continue; }
          if (t.type!=null && t.type!=='function') report('unsupported',line);
          if (own(t.function,'arguments') && !string(t.function.arguments)) report('packet',line);
          if (own(t.function,'name') && t.function.name!=null && !string(t.function.name)) report('packet',line);
          if (t.id && seen.has(t.index) && t.function.name && t.id===ids.get(t.index)) report('identity',line);
          link(ids,t.index,t.id,line);
          seen.add(t.index);
        }
        if (c.finish_reason!=null) {
          if (c.finish_reason!=='tool_calls') report('stop',line);
          ends.add(c.index);
        }
      }
    }
    function anthropic(p,type,line) {
      if (type==='ping') return;
      family('messages',line);
      if (type==='message_start') {
        start(line);stamp(p.message?.id,line);
        if (p.message?.content?.length) report('unsupported',line);
        return;
      }
      if (type==='message_stop') { pastEnd=true; return; }
      if (type==='message_delta') {
        if (p.delta?.stop_reason!=null && p.delta.stop_reason!=='tool_use') report('stop',line);
        return;
      }
      const n=p.index;
      if (!valid(n)) {report('packet',line);return;}
      if (done.has(n)) report('closed',line);
      if (type==='content_block_start') {
        const b=p.content_block;
        if (!object(b)) {report('packet',line);return;}
        if (chunks.has(n)) report('identity',line);
        chunks.set(n,{type:b.type,supplied:object(b.input)&&Object.keys(b.input).length>0});
        if (b.type==='tool_use') {
          if (own(b,'input') && !object(b.input)) report('packet',line);
          if (!string(b.name) || !b.name.trim()) report('name',line);
          seen.add(n);
          link(ids,n,b.id,line);
        } else if (!content.has(b.type)) report('unsupported',line);
      } else if (type==='content_block_stop') {
        if (!chunks.has(n)) report('start',line);
        done.add(n);
      } else if (type==='content_block_delta') {
        const c=chunks.get(n);
        if (!c) report('start',line);
        if (p.delta?.type==='input_json_delta') {
          if (c && c.type!=='tool_use') report('packet',line);
          if (!string(p.delta.partial_json)) report('packet',line);
          if (c?.supplied && p.delta.partial_json) report('initial',line);
        } else if (!simple.has(p.delta?.type) || c?.type==='tool_use') report('packet',line);
      } else report('unsupported',line);
    }
    function responses(p,type,line) {
      family('responses',line);
      stamp(p.response?.id ?? p.response_id,line);
      if (own(p,'sequence_number')) {
        if (!valid(p.sequence_number) || (lastSequence!==null && p.sequence_number!==lastSequence+1)) report('sequence',line);
        lastSequence=p.sequence_number;
      }
      if (type==='response.created') { start(line);return; }
      if (type==='response.completed') {
        completedAt=line;pastEnd=true;
        const response=p.response;
        if (response?.status && response.status!=='completed') report('stop',line);
        if (!Array.isArray(response?.output)) {report('snapshot',line);return;}
        for (const [position,item] of response.output.entries()) {
          if (item?.type==='function_call') {
            if (item.status && item.status!=='completed') report('stop',line);
            snapshots.set(position,item);
            link(ids,position,item.id,line);
            link(callIds,position,item.call_id,line);
          } else if (!['message','reasoning'].includes(item?.type)) report('unsupported',line);
        }
        return;
      }
      if (['response.failed','response.incomplete','response.cancelled','response.canceled'].includes(type)) {
        report('stop',line); return;
      }
      if (/^response\.(?:in_progress|queued|content_part\.(?:added|done)|(?:output_text|reasoning_text|reasoning_summary_text|refusal)\.(?:delta|done)|output_text\.annotation\.added|reasoning_summary_part\.(?:added|done))$/.test(type)) return;
      const n=p.output_index;
      if (!valid(n)) {report('packet',line);return;}
      if (done.has(n)) report('closed',line);
      if (type==='response.output_item.added' || type==='response.output_item.done') {
        const t=p.item;
        if (!object(t)) {report('packet',line);return;}
        if (items.has(n) && items.get(n)!==t.type) report('identity',line);
        if (type.endsWith('.added') && (items.has(n)||seen.has(n))) report('identity',line);
        items.set(n,t.type);
        if (type.endsWith('.done')) done.add(n);
        if (t.type!=='function_call') {
          if (!['message','reasoning'].includes(t.type) || seen.has(n)) report('unsupported',line);
          return;
        }
        if (t.status && type.endsWith('.done') && t.status!=='completed') report('stop',line);
        if ((own(t,'arguments') || type.endsWith('.done')) && !string(t.arguments)) report('packet',line);
        if (t.name!=null && !string(t.name)) report('packet',line);
        link(ids,n,t.id,line);link(callIds,n,t.call_id,line);
        seen.add(n);
      } else if (type==='response.function_call_arguments.delta' || type==='response.function_call_arguments.done') {
        if (items.has(n) && items.get(n)!=='function_call') report('identity',line);
        if (argDone.has(n)) report('closed',line);
        link(ids,n,p.item_id,line);
        if (type.endsWith('.done')) argDone.add(n);
        if (!string(type.endsWith('.done')?p.arguments:p.delta)) report('packet',line);
        seen.add(n);
      } else report('unsupported',line);
    }
    function onPacket(p,type,line,data,event) {
      packets++;
      if (boundary) report('multiple',line);
      if (p===null) {boundary=true;return;}
      if (pastEnd) report('closed',line);
      if (p.error || type==='error') {report('stop',line);return;}
      if (event && event!=='message' && p.type && p.type!==event) report('packet',line);
      if (!string(type)) {report('packet',line);return;}
      if (Array.isArray(p.choices)) {
        if (type && type!=='message' && type!=='chat.completion.chunk') report('packet',line);
        chat(p,line);
      } else if (type.startsWith('response.')) responses(p,type,line);
      else if (/^(?:message_|content_block_|ping$)/.test(type)) anthropic(p,type,line);
      else report('unsupported',line);
    }
    const raw=reader.inspect(text,{onPacket,onUnknown:line=>report('field',line),provenance:true});
    if (raw.cappedCalls) report('cap');
    if (raw.warningCount) report('diagnostic');
    if (!raw.calls.length || !packets) report('empty');
    unique(ids);unique(callIds);
    if (completedAt && snapshots.size!==raw.calls.length) report('snapshot',completedAt);
    if (protocol==='messages') for (const i of chunks.keys()) if (!done.has(i)) report('open');
    if (protocol==='chat' && choices.size===1 && seen.size && Math.max(...seen)!==seen.size-1) report('sequence');
    for (const c of raw.calls) {
      const line=c.trace[0]?.line || 0;
      if (!c.named) report('name',line);
      if (c.status!=='complete') report(c.status==='invalid'?'invalid':'open',line);
      if (completedAt) {
        const snap=snapshots.get(c.position);
        if (!snap || snap.name!==c.name || snap.arguments!==c.raw) report('snapshot',completedAt);
      }
      let doc=null;
      if (c.status==='complete') {
        try {doc=exact.tree(c.raw);}
        catch (err) {if (!(err instanceof RangeError)) throw err;report('limit',line);}
      }
      calls.push({call:c,doc});
    }
    calls.sort((a,b)=>a.call.position-b.call.position);
    return {protocol:channels.includes(protocol)?protocol:null,calls,
      issues:Array.from(issues,([code,line])=>({code,line})),stats:reader.shareSummary(raw)};
  }
  return {analyze};
})(...(typeof module!=='undefined' && module.exports ? [require('./core.js'),require('./exact.js')] : [StreamLoom,LoomExact]));
if (typeof module !== 'undefined' && module.exports) module.exports=LoomCapture;
