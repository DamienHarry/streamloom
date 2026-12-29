const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
const core = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const {inspect, parseSSE, LIMIT, shareSummary} = runInNewContext(core + '\nStreamLoom');
const wrap = (...records) => records.map(r => 'data: ' + (typeof r === 'string' ? r : JSON.stringify(r)) + '\n\n').join('');
const calls = (input) => JSON.parse(JSON.stringify(inspect(input).calls));
const start = (index, input = {}) => ({type:'content_block_start', index, content_block:{type:'tool_use', name:'sample', id:'call_' + index, input}});
const delta = (index, partial_json) => ({type:'content_block_delta', index, delta:{type:'input_json_delta', partial_json}});
const stop = index => ({type:'content_block_stop', index});
const chat = (...choices) => ({choices});
const pick = (index, tool_calls, finish_reason = null) => ({index, delta:{tool_calls}, finish_reason});
const tool = (index, args, name) => ({index, function:{name, arguments:args}});
const rAdd = (index,name) => ({type:'response.output_item.added', output_index:index, item:{type:'function_call', name, id:'fc_test', arguments:''}});
const rDelta = (output_index, delta) => ({type:'response.function_call_arguments.delta', output_index, item_id:'fc_test', delta});
const rDone = (output_index, args) => ({type:'response.function_call_arguments.done', output_index, item_id:'fc_test', arguments:args});

test('parses SSE comments, CRLF, BOM, multiline data and EOF tail', () => {
  const captured = [];
  parseSSE('\ufeff: comment\r\nevent: ping\r\ndata: one\r\ndata:  two\r\n\r\ndata: end\n', ({event,data,terminated}) => captured.push([event,data,terminated]));
  assert.deepEqual(captured, [['ping','one\n two',true],['','end',false]]);
});

test('separates interleaved Chat choices and tool indexes', () => {
  const [a,b,c] = calls(wrap(chat(pick(0,[tool(0,'{"x":','one'), tool(1,'{"y":','two')]),pick(1,[tool(0,'{}','three')])), chat(pick(0,[tool(1,'2}'),tool(0,'1}')],'tool_calls'),pick(1,[],'tool_calls')), '[DONE]'));
  assert.deepEqual([a,b,c].map(x => [x.name,x.raw,x.status]), [['one','{"x":1}','complete'],['two','{"y":2}','complete'],['three','{}','complete']]);
});

test('does not mistake valid JSON or DONE for a completed truncated choice', () => {
  const [result] = calls(wrap(chat(pick(0,[tool(0,'{}','lookup')],'length')), '[DONE]'));
  assert.equal(result.status,'incomplete');
  assert.match(result.explanation,/length/);
});

test('handles repeated Anthropic indexes across distinct messages', () => {
  const message = {type:'message_start'};
  const records = [message,start(1),delta(1,'{"word":'),delta(1,'"星"}'),stop(1),message,start(1,{second:true}),stop(1)];
  assert.deepEqual(calls(wrap(...records)).map(r => [r.raw,r.status]), [['{"word":"星"}','complete'],['{"second":true}','complete']]);
});

test('uses Anthropic placeholder for a closed zero-argument call', () => {
  assert.equal(calls(wrap(start(0),stop(0)))[0].raw,'{}');
});

test('does not trust a final stop without an SSE terminator', () => {
  const report = inspect(wrap(start(0),stop(0)).slice(0,-1));
  assert.equal(report.calls[0].status,'incomplete');
  assert.match(report.warnings[0],/blank-line terminator/);
});

test('compares OpenAI Responses fragments with done snapshots', () => {
  const complete = calls(wrap(rAdd(0,'unit_convert'),rDelta(0,'{"x":'),rDelta(0,'18}'),rDone(0,'{"x":18}')));
  assert.deepEqual(complete.map(c => [c.status,c.raw,c.fragments]), [['complete','{"x":18}',2]]);
  const [conflict] = calls(wrap(rAdd(0,'unit_convert'),rDelta(0,'{"x":42}'),rDone(0,'{"x":18}')));
  assert.equal(conflict.status,'invalid');
  assert.equal(conflict.alternate,'{"x":42}');
});

test('marks malformed or non-object arguments invalid only if closed', () => {
  assert.equal(calls(wrap(start(0),delta(0,'{"x":')))[0].status,'incomplete');
  assert.equal(calls(wrap(start(0),delta(0,'{"x":'),stop(0)))[0].status,'invalid');
  assert.equal(calls(wrap(start(0),delta(0,'[]'),stop(0)))[0].status,'invalid');
});

test('ignores unknown events and caps diagnostic noise/input size', () => {
  assert.equal(inspect(wrap({type:'custom.delta'})).calls.length,0);
  const report = inspect(wrap(...Array(30).fill('not valid JSON')));
  assert.equal(report.warnings.length,21);
  assert.match(report.warnings.at(-1),/10 more/);
  assert.match(inspect('x'.repeat(LIMIT + 1)).warnings[0],/500,000/);
});

test('an explicitly incomplete Responses output item does not show complete', () => {
  const [item] = calls(wrap(rAdd(0,'lookup'),rDelta(0,'{}'),rDone(0,'{}'),{
    type:'response.output_item.done', output_index:0, item:{type:'function_call', id:'fc_test', status:'incomplete', arguments:'{}'}
  }));
  assert.equal(item.status,'incomplete');
  assert.match(item.explanation,/did not complete/);
});

test('a Responses output-item snapshot can complete without an arguments-done event', () => {
  const [item] = calls(wrap(rAdd(0,'lookup'),{type:'response.output_item.done', output_index:0,item:{type:'function_call',id:'fc_test',arguments:'{"a":1}'}}));
  assert.equal(item.status,'complete');
  assert.equal(item.raw,'{"a":1}');
});

test('browser entry-point scripts load examples, render literal text and clear', () => {
  // A small DOM contract test, no browser executable needed.
  let focused;
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.handlers = {}; this.textContent = ''; this.value = ''; }
    set innerHTML(_) { assert.fail('Capture must not be inserted as markup'); }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    focus() { focused = this; }
    click() { this.handlers.click(); }
  }
  const ids = Object.fromEntries(['capture','results','status','load','sample','run','clear','file'].map(id => [id,new Element(id)]));
  const document = {getElementById:id => ids[id], createElement:t => new Element(t)};
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  runInNewContext(core + '\n' + ui,{document});
  for (const name of ['chat','response','anthropic']) {
    ids.sample.value = name;
    ids.load.click();
    assert.match(ids.status.textContent,/1 complete/);
    if (name === 'anthropic') assert.match(ids.status.textContent,/1 incomplete/);
  }
  const escaped = '<script>not markup</script>';
  ids.capture.value = wrap({...start(0),content_block:{...start(0).content_block,name:escaped}},delta(0,'{'),stop(0));
  ids.run.click();
  assert.match(ids.status.textContent,/1 invalid/);
  assert.equal(ids.results.children[0].children[0].textContent, escaped);
  const share = ids.results.children.at(-1);
  assert.equal(share.children[0].textContent, 'Shareable summary (counts only)');
  assert.equal(JSON.parse(share.children[2].textContent).byStatus.invalid, 1);
  assert.ok(!share.children[2].textContent.includes(escaped));
  ids.clear.click();
  assert.equal(ids.capture.value,'');
  assert.equal(ids.results.children.length,0);
  assert.equal(focused,ids.capture);
});

test('share summary omits names, IDs, arguments, labels, finish reasons and diagnostic text', () => {
  const secret = 'request-secret-name';
  const report = inspect(wrap(
    {type:'content_block_start',index:0,content_block:{type:'tool_use',name:secret,id:'private-id',input:{token:'private-token'}}},
    stop(0),
    chat(pick(0,[tool(0,'{"account":"private-account"}','private-function')],'private-finish-reason')),
    'private-malformed-packet'
  ));
  const result = JSON.stringify(shareSummary(report));
  for (const substring of [secret,'private-','Call 0','Line 4']) assert.ok(!result.includes(substring));
  assert.deepEqual(JSON.parse(result), {
    schema:'streamloom.capture-summary.v1',events:4,reportedCalls:2,callLimitHit:false,
    diagnostics:1,argumentFragments:1,byStatus:{complete:1,incomplete:1,invalid:0},
    byProvider:{openaiChat:1,openaiResponses:0,anthropicMessages:1}
  });
});
test('share summary distinguishes counts from suppressed diagnostics and call cap', () => {
  const report = inspect(wrap(...Array(30).fill('bad json'),...Array.from({length:201},(_,i)=>start(i))));
  const summary = shareSummary(report);
  assert.equal(summary.diagnostics,31);
  assert.equal(summary.reportedCalls,200);
  assert.equal(summary.callLimitHit,true);
  assert.equal(summary.byStatus.incomplete,200);
});

test('source traces select data lines and never cross interleaved choices', () => {
  const text = readFileSync(join(__dirname, 'examples/interleaved.sse'), 'utf8').replace(/\r?\n/g, '\r\n');
  const [a,b] = calls(': first\r\nevent: message\r\n'+text);
  assert.deepEqual(a.trace.map(x => x.line), [3,3,7,7]);
  assert.deepEqual(b.trace.map(x => x.line), [3,3,5,5]);
  assert.deepEqual(a.trace.map(x => x.kind), ['tool metadata','fragment','fragment','closed']);
  assert.equal(b.trace.at(-1).event, 2);
  assert.equal(a.trace.filter(x=>x.kind==='fragment').reduce((sum,x)=>sum+x.units,0), a.raw.length);
  const tail = calls(wrap(start(0),delta(0,'{}'),stop(0)).trimEnd())[0];
  assert.equal(tail.trace.at(-1).kind, 'fragment');
  assert.equal(tail.status, 'incomplete');
});

test('long traces retain the final step and skip oversized pretty previews', () => {
  const args = '{"a":'+'['.repeat(4000)+'1'+']'.repeat(4000)+'}';
  const [deep] = calls(wrap(rDone(1,args)));
  assert.equal(deep.status,'complete');
  assert.equal(deep.pretty,null);
  const [many] = calls(wrap(start(2), delta(2,'{'), ...Array(70).fill(delta(2,' ')), delta(2,'}'),stop(2)));
  assert.equal(many.steps, 74);
  assert.equal(many.trace.length, 40);
  assert.equal(many.trace.at(-1).kind,'closed');
  assert.equal(many.trace.at(-1).event,74);
});

test('duplicate escaped fields do not silently replace arguments or envelopes', () => {
  const [bad] = calls(wrap(rDone(0,'{"x":{"key":1,"k\\u0065y":2}}')));
  assert.equal(bad.status,'invalid');
  assert.match(bad.explanation,/duplicate/);
  assert.equal(bad.pretty,null);
  const report = inspect(wrap('{"type":"content_block_stop","index":2,"\\u0069ndex":1}'));
  assert.equal(report.warningCount,1);
  assert.match(report.warnings[0],/duplicate/);
  assert.equal(calls(wrap(rDone(0,'{"x":[{"x":1},{"x":2}]}')))[0].status,'complete');
});

const cli = (args, input) => require('node:child_process').spawnSync(process.execPath,
  [join(__dirname,'summary.cjs'),...args],{input,encoding:'utf8'});
test('CLI always returns the same counts as the browser and gates mixed reports', () => {
  const sample=join(__dirname,'examples/interleaved.sse');
  const data=readFileSync(sample,'utf8');
  const fromFile=cli(['--check',sample]);
  assert.equal(fromFile.status,0);
  assert.deepEqual(JSON.parse(fromFile.stdout), JSON.parse(JSON.stringify(shareSummary(inspect(data)))));
  assert.equal(cli(['--check','-'],data).stdout,fromFile.stdout);
  const secret='PRIVATE_MARKER_785';
  const input=wrap(chat(pick(0,[tool(0,'{"token":"'+secret+'"}',secret)],secret)),secret);
  const result=cli(['--check'],input);
  assert.equal(result.status,1);
  assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE|token|Choice|tool metadata|Line /);
  assert.equal(JSON.parse(result.stdout).diagnostics,1);
  assert.equal(cli([],input).status,0);
  assert.equal(cli(['--check'],'').status,1);
});

test('invalid local files, options and malformed bytes return fixed text only', () => {
  for (const [args,input] of [
    [['no-file-PRIVATE_NAME_546.sse'],''],[['--PRIVATE_NAME_546'],''],
    [[],Buffer.from([0xc0,0xaf])],[[],'PRIVATE_NAME_546\0'],[[],'z'.repeat(LIMIT+1)]
  ]) {
    const result=cli(args,input);
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.doesNotMatch(result.stderr,/PRIVATE|Error:| at /);
  }
});
