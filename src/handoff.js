'use strict';
// A single UI message can expose two representations of the same input.
// Only pair an explicit start, deltas and final input in the same step.
// Never infer a final input, look at an output for a substitute, or run a tool.
const LoomHandoff = ((reader,exact)=>{
  const record=v=>v!==null && typeof v==='object' && !Array.isArray(v);
  const label=v=>typeof v==='string' && v.trim()!=='';
  const ancillary=new Set(['text-start','text-delta','text-end','reasoning-start',
    'reasoning-delta','reasoning-end','file','reasoning-file','source-url',
    'source-document','message-metadata','custom']);
  const inputs=new Set(['tool-input-start','tool-input-delta','tool-input-available']);
  const stop=new Set(['abort','error','tool-input-error','tool-output-error','reset-step']);
  const bucket=(m,k)=>{if(!m.has(k)) m.set(k,[]);return m.get(k);};
  const sign=n=>n.type+'='+n.value;

  // At each path, did distinct scalar values converge on a single value?
  // Compare peers only within a step + function. Keep array positions apart
  // from object keys and skip missing values, containers and invalid calls.
  function convergence(calls) {
    const groups=new Map(), trail=[], examples=[];
    let total=0;
    for (const row of calls) if(row.diff)
      bucket(groups,JSON.stringify([row.step,row.name])).push({
        row,a:row.before.doc.root,b:row.after.doc.root
      });
    function visit(items) {
      if(items.length<2) return;
      const leaves=new Map(),objects=new Map(),arrays=new Map();
      for(const entry of items) {
        const {row,a,b}=entry;
        if(!a.kids && !b.kids) bucket(leaves,sign(b)).push(entry);
        if(!a.kids || a.type!==b.type) continue;
        const fields=a.type==='array'?arrays:objects;
        for(const k of a.keys) if(b.kids.has(k))
          bucket(fields,k).push({row,a:a.kids.get(k),b:b.kids.get(k)});
      }
      for (const peers of leaves.values()) {
        if(peers.length<2) continue;
        const distinct=new Map();
        for (const {row,a} of peers) if(!distinct.has(sign(a))) distinct.set(sign(a),row.index);
        if(distinct.size<2) continue;
        total++;
        if(examples.length<16) examples.push({
          pointer:trail.map(k=>'/'+k.replaceAll('~','~0').replaceAll('/','~1')).join(''),
          distinct:distinct.size, indexes:Array.from(distinct.values()), occurrences:peers.length
        });
      }
      for(const fields of [objects,arrays]) for(const [k,child] of fields) if(child.length>=2){
        trail.push(k);visit(child);trail.pop();
      }
    }
    for(const entries of groups.values()) visit(entries);
    return {total,examples};
  }

  function audit(content) {
    if(typeof content!=='string' || content.length>reader.LIMIT || content.includes('\0'))
      throw RangeError('Expected a text capture up to 500,000 UTF-16 units.');
    const calls=[], open=new Map(), issues=new Map();
    let events=0,steps=0,started=false,active=false,finished=false,done=false;
    function issue(code,line=0) {
      if(!issues.has(code)) issues.set(code,line);
    }
    function closeStep(line) {
      for(const row of open.values()) if(!row.after) issue('missingFinal',row.line||line);
      open.clear();active=false;
    }
    function input(p,packet) {
      const {line,lastLine,data}=packet;
      const id=p.toolCallId;
      const first=p.type==='tool-input-start',chunk=p.type==='tool-input-delta';
      if(!active || !label(id) || (!chunk&&!label(p.toolName))) {issue('identity',line);return;}
      if((Object.hasOwn(p,'inputEncoding')&&p.inputEncoding!=='json') ||
          (Object.hasOwn(p,'providerExecuted')&&p.providerExecuted!==false)) {
        issue('unsupported',line);return;
      }
      if(first) {
        if(open.has(id)) {issue('identity',line);return;}
        if(calls.length>=reader.MAX_CALLS) {issue('limit',line);return;}
        const row={index:calls.length,name:p.toolName,id,step:steps,line,
          before:{call:{name:p.toolName,raw:'',origins:[]}},after:null,diff:null};
        open.set(id,row);calls.push(row);return;
      }
      const row=open.get(id);
      if(!row || row.after || (Object.hasOwn(p,'toolName') && row.name!==p.toolName)) {
        issue('identity',line);return;
      }
      if(chunk) {
        if(typeof p.inputTextDelta!=='string') {issue('packet',line);return;}
        const call=row.before.call,start=call.raw.length;
        call.raw+=p.inputTextDelta;
        call.origins.push({event:events,line,lastLine,start,end:call.raw.length});
        return;
      }
      if(!record(p.input)) {issue('object',line);return;}
      const raw=reader.memberText(data,'input');
      row.after={call:{name:row.name,raw,origins:[{event:events,line,lastLine,start:0,end:raw.length}]}};
      if(!row.before.call.origins.length) {issue('missingDeltas',line);return;}
      const delta=row.before.call.raw;
      try {
        if(!record(JSON.parse(delta))) {issue('object',row.line);return;}
        if(reader.duplicateKeys(delta)) {issue('duplicate',row.line);return;}
      } catch {issue('object',row.line);return;}
      try {
        row.before.doc=exact.tree(delta);
        row.after.doc=exact.tree(raw);
        row.diff=exact.changes(row.before.doc,row.after.doc);
      } catch {issue('limit',row.line);}
    }
    reader.parseSSE(content,packet=>{
      events++;
      const {line,data,event,terminated}=packet;
      if(!terminated) {issue('tail',line);return;}
      if(done) {issue('boundary',line);return;}
      if(event && event!=='message') {issue('unsupported',line);return;}
      if(data==='[DONE]') {
        if(!finished) issue('boundary',line);
        done=true;return;
      }
      if(finished) {issue('boundary',line);return;}
      let p;
      try {p=JSON.parse(data);} catch {issue('packet',line);return;}
      if(!record(p)||!label(p.type)) {issue('packet',line);return;}
      if(reader.duplicateKeys(data)) {issue('duplicate',line);return;}
      if(p.type==='start') {
        if(started || events!==1) issue('boundary',line);
        started=true;return;
      }
      if(!started) issue('boundary',line);
      if(p.type==='start-step') {
        if(active) {issue('boundary',line);closeStep(line);}
        steps++;active=true;return;
      }
      if(p.type==='finish-step') {
        if(!active) issue('boundary',line);
        closeStep(line);return;
      }
      if(p.type==='finish') {
        if(active || !steps) issue('boundary',line);
        if(Object.hasOwn(p,'finishReason')&&!['stop','tool-calls'].includes(p.finishReason)) issue('stop',line);
        finished=true;return;
      }
      if(stop.has(p.type)) {issue('stop',line);return;}
      if(inputs.has(p.type)) return input(p,packet);
      if(ancillary.has(p.type)||p.type.startsWith('data-')) return;
      if(['tool-output-available','tool-approval-request','tool-output-denied'].includes(p.type)){
        if(!open.get(p.toolCallId)?.after || p.providerExecuted) issue('identity',line);
        return;
      }
      issue('unsupported',line);
    },line=>issue('packet',line));
    if(active) closeStep(0);
    if(!done || !finished || !started) issue('boundary');
    if(!calls.length) issue('empty');

    const counts={calls:calls.length,checked:0,changed:0,formatOnly:0,edits:0,
      numberAliases:0,coalesced:0,fragments:0};
    for(const row of calls) {
      counts.fragments+=row.before.call.origins.length;
      if(!row.diff) continue;
      counts.checked++;
      counts.edits+=row.diff.total;
      counts.numberAliases+=row.diff.collisions;
      if(row.diff.total) counts.changed++;
      else if(row.before.call.raw!==row.after.call.raw) counts.formatOnly++;
    }
    const groups=convergence(calls);
    counts.coalesced=groups.total;
    const verdict=issues.size?'review':counts.changed?'changed':'equal';
    return {verdict,events,steps,calls,issues,counts,groups};
  }
  function summary(report) {
    const {calls,checked,changed,formatOnly,edits,numberAliases,coalesced,fragments}=report.counts;
    return {schema:'streamloom.handoff.v1',verdict:report.verdict,events:report.events,
      steps:report.steps,diagnosticKinds:report.issues.size,calls,checked,changed,
      formatOnly,edits,numberAliases,coalesced,fragments};
  }
  return {audit,summary};
})(...(typeof module!=='undefined' && module.exports
  ? [require('./core.js'),require('./exact.js')] : [StreamLoom,LoomExact]));
if (typeof module!=='undefined' && module.exports) module.exports=LoomHandoff;
