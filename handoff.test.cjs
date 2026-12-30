'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {spawnSync}=require('node:child_process');
const {audit,summary}=require('./src/handoff.js');
const {sources}=require('./src/compare.js');
const sample=name=>readFileSync(join(__dirname,'examples','sdk-'+name+'.sse'),'utf8');
const pack=(...chunks)=>chunks.map(p=>'data: '+(typeof p==='string'?p:JSON.stringify(p))+'\n\n').join('');
const stream=(...items)=>pack({type:'start'},{type:'start-step'},...items,{type:'finish-step'},
  {type:'finish',finishReason:'stop'},'[DONE]');
const start=(toolCallId,toolName='lookup')=>({type:'tool-input-start',toolName,toolCallId});
const delta=(toolCallId,inputTextDelta)=>({type:'tool-input-delta',toolCallId,inputTextDelta});
const end=(toolCallId,input,toolName='lookup')=>({type:'tool-input-available',toolCallId,toolName,input});
const call=(id,first,last,name)=>[start(id,name),delta(id,JSON.stringify(first)),end(id,last,name)];
const one=call('k',{a:1},{a:1});
function review(text,code) {
  const r=audit(text);
  assert.equal(r.verdict,'review');
  assert(r.issues.has(code),JSON.stringify([...r.issues])+' missing '+code);
  return r;
}
test('SDK 7.1.23 fixture identifies a change invisible to comparing JS Numbers',()=>{
  const r=audit(sample('numbers'));
  assert.deepEqual(summary(r),{schema:'streamloom.handoff.v1',verdict:'changed',events:13,steps:1,
    diagnosticKinds:0,calls:2,checked:2,changed:1,formatOnly:1,edits:1,numberAliases:1,coalesced:1,fragments:4});
  const row=r.calls[1], edit=row.diff.examples[0];
  assert.deepEqual([edit.pointer,edit.left.text,edit.right.text],['/id','9007199254740993','9007199254740992']);
  assert.deepEqual(r.groups.examples,[{pointer:'/id',distinct:2,indexes:[0,1],occurrences:2}]);
  const refs=sources(row.before.call,edit.left);
  assert.deepEqual(refs.map(x=>[x.event,x.line,row.before.call.raw.slice(x.start,x.end)]),
    [[8,15,'9007199254740'],[9,17,'993']]);
  assert.equal(sources(row.after.call,edit.right)[0].line,19);
});
test('string identifiers are unchanged, even when spacing is normalized',()=>{
  const r=audit(sample('strings'));
  assert.equal(r.verdict,'equal');
  assert.equal(r.counts.formatOnly,2);
  assert.equal(r.counts.coalesced,0);
});
test('Zod trim and a default are changes with no number alias',()=>{
  const r=audit(sample('defaults'));
  assert.equal(r.verdict,'changed');
  assert.deepEqual(r.calls[0].diff.examples.map(x=>[x.pointer,x.kind,x.left?.text,x.right.text]),[
    ['/locker','value','" A14 "','"A14"'],['/notify','added',undefined,'false']]);
  assert.equal(r.counts.numberAliases,0);
});
test('preserves exact spelling on either side, escaped input keys, BOM, CR and multiline SSE',()=>{
  const s=stream(start('a'),delta('a','{"v":9.007199254740993e15,"n":-0}'),
    '{"type":"tool-input-available","toolName":"lookup","toolCallId":"a","metadata":{"input":1},'+
    '\ndata: "\\u0069nput":{"n":0.0,"v":9007199254740993}}');
  for(const nl of ['\n','\r','\r\n']){
    const r=audit('\ufeff'+s.replaceAll('\n',nl));
    assert.equal(r.verdict,'equal');
    assert.equal(r.calls[0].after.call.raw,'{"n":0.0,"v":9007199254740993}');
    assert.equal(r.calls[0].after.call.origins[0].lastLine,10);
  }
  assert.equal(audit(s.replace('0993}}','0992}}')).counts.numberAliases,1);
});
test('interleaved calls close in reverse order, with ancillary text and output',()=>{
  const r=audit(stream(start('a'),start('b'),delta('a','{"x":'),delta('b','{"x":2}'),
    {type:'text-delta',id:'t',delta:'hi'},end('b',{x:2}),delta('a','1}'),end('a',{x:1}),
    {type:'tool-output-available',toolCallId:'b',output:{x:0}},{type:'data-metrics',data:12}));
  assert.equal(r.verdict,'equal');
  assert.deepEqual(r.calls.map(x=>x.before.call.raw),['{"x":1}','{"x":2}']);
  assert.equal(r.counts.fragments,3);
});
test('two steps may reuse an ID. Different steps and tools are separate populations',()=>{
  const r=audit(stream(...call('a',{p:1},{p:0}),...call('b',{p:2},{p:0},'other'),
    {type:'finish-step'},{type:'start-step'},...call('a',{p:3},{p:0})));
  assert.equal(r.verdict,'changed');
  assert.equal(r.steps,2);
  assert.equal(r.counts.checked,3);
  assert.equal(r.counts.coalesced,0);
});
test('convergence counts distinct scalar inputs by typed parent and decoded pointer',()=>{
  const x=v=>({'~/':[v],n:null});
  const r=audit(stream(...call('1',x('1'),x(null)),...call('2',x(1),x(null)),
    ...call('3',x('1'),x(null)),...call('4',{'~/':{0:'x'}},{'~/':{0:null}}),
    ...call('5',{},{'~/':[null]}),...call('6',x('y'),{})));
  assert.deepEqual(r.groups.examples,[{pointer:'/~0~1/0',distinct:2,indexes:[0,1],occurrences:3}]);
  assert.equal(r.counts.coalesced,1);
});
test('every changed field counts past the preview cap',()=>{
  const r=audit(stream(...call('1',{v:Array(241).fill(1)},{v:Array(241).fill(2)}),
    ...call('2',{v:Array(241).fill(2)},{v:Array(241).fill(2)})));
  assert.equal(r.counts.coalesced,241);
  assert.equal(r.groups.examples.length,16);
  assert.equal(r.calls[0].diff.examples.length,100);
  assert.equal(r.counts.edits,241);
});
test('truncation, multiple responses, missing or invalid boundaries cannot pass',()=>{
  const t=sample('strings');
  const r=review(t.slice(0,-1),'tail');
  assert.equal(r.counts.checked,2);
  for (const s of [t+t,t.slice(t.indexOf('data: {"type":"start-step"')),t.replace('finish-step','text-end'),
    t.slice(0,t.indexOf('data: [DONE]')),t.replace('finish","finishReason','text-end","finishReason'),
    stream({type:'start-step'},...one),t+pack({type:'start'})]) review(s,'boundary');
  review('','empty');
  review('unexpected: foo\n\n'+t,'packet');
  review('event: tool\n'+t,'unsupported');
});
test('start, nonempty deltas, name, ID and final input all need evidence',()=>{
  const [a,b,c]=one;
  for(const chunks of [[a,a,b,c],[a,b,c,c],[a,b,c,b],[b,c],[a,b,{...c,toolName:'oops'}],
    [{...a,toolName:' '},b,c],[a,{...b,toolCallId:1},c],[a,b,{...c,toolCallId:'x'}],
    [a,b,{type:'finish-step'},{type:'start-step'},c]]) review(stream(...chunks),'identity');
  review(stream(a,c),'missingDeltas');
  review(stream(a,b),'missingFinal');
  review(stream(a,{...b,inputTextDelta:[]},c),'packet');
  review(stream(a,delta('k',''),c),'object');
  review(stream(a,delta('k','['),c),'object');
  review(stream(a,b,end('k',[])),'object');
  review(stream(a,delta('k','null'),c),'object');
});
test('ambiguous inputs, provider tools, resets and errors never give equality',()=>{
  for(const attr of [{providerExecuted:true},{inputEncoding:'text'}]){
    review(stream({...one[0],...attr},one[1],one[2]),'unsupported');
    review(stream(one[0],one[1],{...one[2],...attr}),'unsupported');
  }
  for(const type of ['abort','reset-step','error','tool-output-error','tool-input-error'])
    review(stream(...one,{type}),'stop');
  review(stream(...one).replace('"stop"','"length"'),'stop');
  review(stream(...one,{type:'mystery'}),'unsupported');
  review(stream(...one,'{'),'packet');
  review(stream(...one).replace('"input":','"input":{},"\\u0069nput":'),'duplicate');
  review(stream(start('q'),delta('q','{"v":{"a":1,"\\u0061":2}}'),end('q',{v:{a:2}})),'duplicate');
});
test('caps apply to calls, capture size, depth and exponent',()=>{
  const array=Array.from({length:201},(_,i)=>call(String(i),{},{})).flat();
  const r=review(stream(...array),'limit');
  assert.equal(r.calls.length,200);
  assert.throws(()=>audit('a'.repeat(500001)),RangeError);
  assert.throws(()=>audit('\0'),RangeError);
  for(const s of ['1e'+'2'.repeat(1025),'['.repeat(97)+'0'+']'.repeat(97)])
    review(stream(start('q'),delta('q','{"v":'+s+'}'),end('q',{v:0})),'limit');
});
const cli=(args,input='')=>spawnSync(process.execPath,['handoff.cjs',...args],{
  cwd:__dirname,input,encoding:'utf8',timeout:10000
});
test('CLI check on file or stdin, only fixed words and counts leave the process',()=>{
  const secret=stream(...call('SECRET_ID',{SECRET_PATH:1},{SECRET_PATH:2},'SECRET_NAME'));
  const clean=cli(['--check','examples/sdk-strings.sse']);
  assert.equal(clean.status,0);
  for (const [text,status] of [[secret,1],[sample('numbers'),1],[sample('strings'),0],['',1]]){
    const p=cli(['-','--check'],text);
    assert.equal(p.status,status);
    assert.equal(p.stderr,'');
    assert.deepEqual(JSON.parse(p.stdout),summary(audit(text)));
    assert.doesNotMatch(p.stdout,/SECRET|find_parcel|9007199254/);
  }
  assert.equal(cli(['-'],secret).status,0);
  assert.equal(cli(['--help']).status,0);
});
test('CLI rejects invalid options, encoding, size, NUL and unreadable input without echo',()=>{
  for(const [args,data] of [[['-','-']], [[], ''], [['--bad','SECRET']], [['SECRET-NO-FILE']],
    [['--check','--check','-']],[['-'],Buffer.from([0xc3])],[['-'],'a'.repeat(500001)],[['-'],'SECRET\0']]) {
    const p=cli(args,data);
    assert.equal(p.status,2);
    assert.equal(p.stdout,'');
    assert.doesNotMatch(p.stderr,/SECRET/);
  }
});
