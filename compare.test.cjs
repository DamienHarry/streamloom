'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const {compare,summary,check,groupBy,sources,changes,sample,proof}=require('./src/compare');
const {analyze}=require('./src/capture');
const {tree,key,decimal}=require('./src/exact');
const {chat,messages,responses,files}=require('./dev/examples.cjs');
const raw=files['parcel-chat'], other=files['parcel-messages'];
const reordered=files['parcel-responses'], cut=files['parcel-cut'];
const packet=p=>'data: '+JSON.stringify(p)+'\n\n';
const head=(n,name='test',raw='{}')=>packet({type:'content_block_start',index:n,
  content_block:{id:'c'+n,type:'tool_use',name,input:{}}}).replace('"input":{}','"input":'+raw);
const delta=(n,s)=>packet({type:'content_block_delta',index:n,delta:{type:'input_json_delta',partial_json:s}});
const end=n=>packet({type:'content_block_stop',index:n});
const row=(arg,name='demo')=>[name,typeof arg==='string'?arg:JSON.stringify(arg)];
const complete=s=>chat([row(s)]);
const reason=(s,code)=>assert.ok(analyze(s).issues.some(i=>i.code===code),
  'expected '+code+' in '+JSON.stringify(analyze(s).issues));
const balanced=bins=>bins.every(g=>g.a.length===g.b.length);
const counts=name=>JSON.parse(fs.readFileSync(path.join(__dirname,'examples',name+'.counts.json'),'utf8'));

test('three closed calls per provider still hide swapped lockers',()=>{
  const p=compare(raw,other);
  assert.deepEqual(summary(p),counts('parcel-messages'));
  assert.equal(p.verdict,'different');
  assert.equal(p.matched,1);
  assert.equal(p.numberMatched,3);
  assert.equal(check(p,true),false);
  const t=p.tools[0];
  assert.deepEqual(t.proof.paths,['/locker','/order/id']);
  for (const path of t.proof.paths) assert.ok(balanced(groupBy(t,[path])));
  assert.deepEqual(groupBy(t,t.proof.paths).map(g=>g.a.length-g.b.length),[1,1,-1,-1]);
  const x=changes(t.a[0].doc,t.b[1].doc);
  assert.equal(x.total,1);
  assert.equal(x.collisions,1);
  assert.equal(x.examples[0].number,'9007199254740992');
  assert.equal(x.examples[0].right.text,'9007199254740993');
});

test('the studio fixture preserves all one- and two-field totals',()=>{
  const p=compare(files['studio-chat'],files['studio-messages']);
  const t=p.tools[0];
  assert.deepEqual(summary(p),counts('studio'));
  assert.equal(p.matched,0);
  assert.equal(t.proof.status,'minimum');
  const paths=t.proof.paths;
  assert.deepEqual(paths,['/light','/studio','/time']);
  for (const field of paths) {
    assert.ok(balanced(groupBy(t,[field])));
    assert.ok(balanced(groupBy(t,paths.filter(x=>x!==field))));
  }
  assert.equal(groupBy(t,paths).length,8);
  assert.equal(balanced(groupBy(t,paths)),false);
});

test('order follows provider positions, independently of arrival times and call IDs',()=>{
  const p=compare(raw,reordered);
  assert.deepEqual(summary(p),counts('parcel-responses'));
  assert.equal(p.verdict,'reordered');
  assert.equal(check(p),false);
  assert.equal(check(p,true),true);
  const a=[row({a:1}),row({a:2})];
  const swap=chat(a).split('\n\n');
  const first=JSON.parse(swap[0].slice(6));
  first.choices[0].delta.tool_calls.reverse();
  const changed=packet(first)+swap.slice(1).join('\n\n');
  assert.equal(compare(changed,messages(a)).verdict,'same');
});

test('a missing blank line cannot prove closure even with valid JSON',()=>{
  const p=compare(raw,cut);
  assert.deepEqual(summary(p),counts('parcel-cut'));
  assert.equal(check(p,true),false);
  assert.equal(p.matched,null);
  assert.equal(p.b.stats.byStatus.incomplete,1);
  assert.equal(compare(raw,cut+'\n').verdict,'reordered');
});

test('cancel duplicate occurrences, not just the distinct JSON objects',()=>{
  const a=row({v:1}),b=row({v:2});
  const p=compare(chat([a,a,b]),responses([b,a,b]));
  assert.equal(p.verdict,'different');
  assert.equal(p.matched,2);
  assert.equal(p.onlyA,1);assert.equal(p.onlyB,1);
  assert.deepEqual(p.tools[0].proof.paths,['/v']);
  assert.equal(p.groups[0].a.length,2);assert.equal(p.groups[0].b.length,1);
  assert.equal(check(p,true),false);
  assert.equal(p.tools[0].proof.status,'minimum');
  assert.equal(compare(chat([a,a]),messages([a])).tools[0].proof.status,'count');
});

test('a tool rename is not an argument edit',()=>{
  const p=compare(chat([row({},'left')]),messages([row({},'right')]));
  assert.equal(p.matched,0);
  assert.deepEqual(p.tools.map(t=>t.proof.status),['count','count']);
  assert.equal(summary(p).proofs.count,2);
});

test('all three protocols preserve values, array order, punctuation, escaped keys and types',()=>{
  const json='{"d":null,"nested":{"a/b~":-0,"q":true,"":1.00},"list":["\\u4eca",1,2,{}]}';
  const second='{"list":["今",1.0,2e0,{}],"nested":{"":1e+00, "q":true,"a\\/b~":0},"\\u0064":null}';
  for(const encode of [chat,messages,responses]) {
    const same=compare(encode([row(json)]),messages([row(second)]));
    assert.equal(same.verdict,'same');
    assert.equal(check(same),true);
    for(const change of [json.replace('-0','"-0"'),json.replace('1,2','2,1'),json.replace('"q":true,',''),
                         json.replace('true','false'),json.replace('null','{}'),json.replace('{}','[]')]){
      const p=compare(encode([row(json)]),chat([row(change)]));
      assert.equal(p.verdict,'different');
      assert.equal(p.tools[0].proof.paths.length,1);
    }
  }
  assert.deepEqual(compare(complete(json),complete(json.replace('-0','1'))).tools[0].proof.paths,['/nested/a~1b~0']);
});

test('JSON Pointers distinguish absent, null, empty containers, empty names and prototype-like keys',()=>{
  const a=tree('{"__proto__":null,"":{"~1":false},"a/b":[{}],"x":{"0":"one"}}');
  const b=tree('{"constructor":null,"":{"~1":0},"a/b":[[]],"x":["one"]}');
  assert.deepEqual(changes(a,b).examples.map(i=>i.pointer),['//~01','/__proto__','/a~1b/0','/x','/constructor']);
  assert.equal(sample(a,'//~01').text,'false');
  assert.equal(sample(b,'/__proto__').missing,true);
  assert.equal(sample(a,'/__proto__').text,'null');
  assert.equal(sample(a,'/x').type,'object');
  assert.equal(sample(b,'/x').type,'array');
  assert.notEqual(key(a),key(b));
});

test('a split field links to both actual events, in spite of interleaved chunks',()=>{
  const p=compare(raw,other);
  const traces=[...p.tools[0].a,...p.tools[0].b].map(row=>sources(row.call,sample(row.doc,'/order/id')));
  assert.deepEqual(traces.map(list=>list.map(i=>i.line)),[[1,7],[1,5],[20,23],[32,35]]);
  assert.deepEqual(traces.map(list=>list.map(t=>t.end-t.start)),Array(4).fill([14,2]));
});

test('the source links can exceed the visible single-call trace limit',()=>{
  const s='{"keep":'+ ' '.repeat(60)+'12345678901234567890}';
  const a=head(5)+s.split('').map(x=>delta(5,x)).join('')+end(5);
  const data=analyze(a);
  const [record]=data.calls;
  assert.equal(data.issues.length,0);
  assert.equal(record.call.trace.length,40);
  const refs=sources(record.call,sample(record.doc,'/keep'));
  assert.equal(refs.length,20);
  assert.equal(refs.map(ref=>s.slice(ref.start,ref.end)).join(''),'12345678901234567890');
  for(const span of refs) assert.ok(a.split('\n')[span.line-1].includes('input_json_delta'));
});

test('one-event snapshots and multiline data events have usable provenance too',()=>{
  const body='{"n":9007199254740993}';
  const s=head(3,'id',body).replace('"input":','"input":\r\ndata: ')+end(3);
  const r=analyze(s).calls[0];
  const first=sources(r.call,sample(r.doc,'/n'))[0];
  assert.deepEqual([first.line,first.lastLine,first.event],[1,2,1]);
  assert.equal(r.call.raw,body);
  const p=packet({type:'response.output_item.done',output_index:2,item:{type:'function_call',name:'id',arguments:body}});
  const snap=analyze(p);
  assert.equal(snap.issues.length,0);assert.equal(snap.calls[0].call.origins[0].start,0);
  assert.equal(snap.calls[0].call.origins[0].end,body.length);
});

test('decimal normalization is exact, including overflows, underflows and signed zero',()=>{
  for(const group of [
    ['-0','0','-0.0001e0'.replace('1','0'),'0e1000'],
    ['42','42.00','0.42E+02','4200e-2','42e-0000'],
    ['-368e-251','-36.800E-250','-0.0368e-247'],
    ['1e1000000','100e999998','0.001e1000003']
  ])assert.equal(new Set(group.map(decimal)).size,1);
  for(const [a,b] of [['1e400','1e401'],['1e-900','-1e-1001'],['1.0000000000000000001','1.0'],['-9007199254740992','-9007199254740993']]) {
    assert.notEqual(decimal(a),decimal(b));
    const p=compare(complete('{"n":'+a+'}'),complete('{"n":'+b+'}'));
    assert.equal(p.verdict,'different');
    assert.equal(p.numberMatched,1);
  }
});

test('invalid inputs and unfinished evidence suppress all match counts',()=>{
  for(const s of ['',': heartbeat\n\n','data: bad\n\n',complete('{"n":}'),complete('[]'),complete('true'),
                   raw+'data: oops\n\n',cut,head(1),complete('{"a":1,"\\u0061":2}'),raw+raw,
                   packet({type:'response.failed'})+reordered]) {
    const p=compare(s,s);
    assert.equal(p.verdict,'review');
    for(const k of ['matched','onlyBefore','onlyAfter','additionalMatchesUsingNumber','proofs'])
      assert.equal(summary(p)[k],null);
    assert.equal(check(p,true),false);
  }
});

test('malformed or unsupported control data cannot turn into a passing comparison',()=>{
  reason('skip: header\n'+raw,'field');
  reason(packet(null)+raw,'field');
  reason(packet({type:'proxy_tool.start'})+other,'unsupported');
  reason(head(0,' ', '{}')+end(0),'name');
  reason(head(0,'f','{"x":1}')+delta(0,'{}')+end(0),'initial');
  reason(delta(0,'{}')+end(0),'start');
  reason(head(0)+end(0)+end(0),'closed');
  reason(head(0)+head(0)+end(0),'identity');
  reason(head(1)+end(1)+head(2).replace('"c2"','"c1"')+end(2),'identity');
  reason(other.replace('"stop_reason":"tool_use"','"stop_reason":"max_tokens"'),'stop');
  reason(other.replace('event: content_block_stop','event: content_block_start'),'packet');
  reason(raw+other,'mixed');
  reason(raw+raw,'multiple');
  reason(raw.replace('"index":1,"id"','"index":8,"id"'),'sequence');
  reason(raw.replace('"type":"function"','"type":"custom"'),'unsupported');
  reason(raw.replace('"finish_reason":"tool_calls"','"finish_reason":"length"'),'stop');
  reason(fs.readFileSync(path.join(__dirname,'examples/interleaved.sse'),'utf8'),'choices');
  reason(chat(Array(201).fill(row({}))),'cap');
});

test('a final Responses snapshot is a consistency check, not a replacement for missing evidence',()=>{
  reason(reordered.replace('"sequence_number":3','"sequence_number":30'),'sequence');
  const cutAt=reordered.lastIndexOf('event: response.completed');
  const prefix=reordered.slice(0,cutAt),last=reordered.slice(cutAt);
  reason(prefix+last.replace('B07','A14'),'snapshot');
  reason(prefix+last.replace('slot_0','slot_1'),'identity');
  reason(prefix+last.replace('"status":"completed"','"status":"incomplete"'),'stop');
  reason(prefix+last.replace('"name":"opening_hours"','"name":"other"'),'snapshot');
  reason(last,'snapshot');
  assert.equal(compare(prefix,reordered).verdict,'same');
});

test('large inputs hit explicit limits without a fabricated minimum or a false match',()=>{
  reason(complete('{"x":1e'+'9'.repeat(1025)+'}'),'limit');
  reason(complete('{"x":'+'['.repeat(120)+'0'+']'.repeat(120)+'}'),'limit');
  const many=Object.fromEntries(Array.from({length:4098},(_,i)=>['n'+i,i]));
  const p=compare(complete(many),complete({...many,n0:99}));
  assert.equal(p.verdict,'different');
  assert.equal(p.tools[0].proof.status,'bounded');
  assert.equal(p.tools[0].proof.lower,1);
  assert.equal(check(p,true),false);
  const t=compare(raw,other).tools[0];
  assert.equal(proof(t.groups,{left:0}).status,'bounded');
});

test('CLI and page summary agree. Optional order relaxation never ignores missing evidence',()=>{
  const run=(args,input='')=>spawnSync(process.execPath,['compare.cjs',...args],{cwd:__dirname,input,encoding:'utf8'});
  const before='examples/parcel-chat.sse',rev='examples/parcel-responses.sse';
  for(const [file,status,flags] of [['messages',1,[]],['messages',1,['--ignore-order']],['responses',0,['--ignore-order']],
                    ['responses',1,[]],['cut',1,['--ignore-order']],['chat',0,[]]]) {
    const result=run(['--check','-', 'examples/parcel-'+file+'.sse',...flags],raw);
    assert.equal(result.status,status);
    assert.equal(result.stderr,'');
    assert.deepEqual(JSON.parse(result.stdout),summary(compare(raw,files['parcel-'+file])));
    assert.doesNotMatch(result.stdout,/find_parcel|order.id|B07|locker|900719|Dock/);
  }
  const plain=run([before,rev]);
  assert.equal(plain.status,0);
  assert.equal(JSON.parse(plain.stdout).verdict,'reordered');
  const secret='PRIVATE_456_TEST';
  const privateRun=run(['--check',before,'-'],chat([row({[secret]:secret},secret)]));
  assert.equal(privateRun.status,1);
  assert.ok(!(privateRun.stdout+privateRun.stderr).includes(secret));
  for(const [args,content] of [[[before,'-'],Buffer.from([0xff,0xee])],[[before,'-'],'x\0'],
      [[before,secret],''],[['-'+secret,before,rev],''],[['--ignore-order',before,rev],''],[['-','-'],'']]) {
    const r=run(args,content);
    assert.equal(r.status,2);
    assert.equal(r.stdout,'');
    assert.ok(!r.stderr.includes(secret));
  }
});
