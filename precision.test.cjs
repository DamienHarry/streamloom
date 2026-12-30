'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {inspect, tokens} = require('./src/core.js');

const wrapper = arg => 'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","name":"track","input":'+arg+'}}\n\n'+
  'data: {"type":"content_block_stop","index":0}\n\n';
const from = input => {
  const r = inspect(input);
  assert.equal(r.warningCount,0);
  assert.equal(r.calls.length,1);
  assert.equal(r.calls[0].status,'complete');
  return r.calls[0];
};
const words = text => [...tokens(text)].map(t=>t.word);

test('initial input preserves integers outside the safe range, exponents, escapes, property order and white space',()=>{
  const raw = '{"n": 9007199254740993, "too_far":1e360,"eps":1e-450,"i":-0,"x":"\\u0042", "00":" ", "5":12.0}';
  const c = from(wrapper(raw));
  assert.equal(c.raw,raw);
  assert.deepEqual(words(c.pretty),words(raw));
  assert.equal(JSON.parse(c.raw).n,9007199254740992);
  assert.notEqual(c.raw,JSON.stringify(JSON.parse(raw)));
});

test('locate the exact initial input, even after nested decoys, arbitrary spacing and escaped names',()=>{
  const raw = '{"input":{"input":["{", ",", "\\\\", "hi\\\"\\n}", {"z":1.01E+007}]}, "b":[],"a":{}}';
  const decoy = '"input":{"fake":true},"nested":[{"content_block":{"input":{"x":1}}}],';
  const event = wrapper(raw).replace('"content_block":{',decoy+'"content_blo\\u0063k" : {')
    .replace('"input":'+raw,'"i\\u006eput" :\r\ndata: '+raw);
  assert.equal(from(event).raw,raw);
  assert.deepEqual(words(from(event).pretty),words(raw));
});

test('a 4,000-level initial value remains readable as raw text without a recursive serializer',()=>{
  const raw='{"deep":'+'['.repeat(4000)+'1.001e99'+']'.repeat(4000)+'}';
  const c=from(wrapper(raw));
  assert.equal(c.pretty,null);
  assert.equal(c.raw,raw);
});

test('snapshot arguments and their previews keep all decimal lexemes',()=>{
  for (const token of ['-0','1E+03','-0.123456789012345678901','0.001e-003','9007199254740993','1e9001','1e-10000']) {
    const raw='{"entry":['+ token+',true,{"tag":"x"},{},[],"a,b:c","[hi]"],"2":null}';
    const item={type:'response.output_item.done',output_index:0,item:{type:'function_call',name:'quote',arguments:raw}};
    const c=from('data: '+JSON.stringify(item)+'\n\n');
    assert.equal(c.raw,raw);
    assert.deepEqual(words(c.pretty),words(raw));
    assert.doesNotThrow(()=>JSON.parse(c.pretty));
  }
});
