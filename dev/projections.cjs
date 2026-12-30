'use strict';
// Independent small-instance oracle. Recompute every smaller projection with
// full, uncancelled multisets and no column pruning.
const assert=require('node:assert/strict');
const {chat,messages,responses}=require('./examples.cjs');
const {compare,groupBy}=require('../src/compare');
const rounds=Number(process.argv[2]||128);
if (!Number.isInteger(rounds)||rounds<1||rounds>100000) throw Error('Use 1–100000 trials');
let seed=497041;
const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(n*seed/4294967296);};
const mix=a=>{for(let i=a.length-1;i>0;i--){const j=random(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
const all=['a','a/b','til~de','__proto__','','字段','x','y','z'];
const value=[0,1,true,false,null,'0','1','🪑',''];
let combinations=0,loaded=0;
const widths={};
for(let run=0;run<rounds;run++) {
  const cols=mix(all.slice()).slice(0,1+random(7));
  const make=()=>cols.map(()=>random(value.length));
  let a=Array.from({length:1+random(10)},make),b=mix(a.map(row=>row.slice()));
  switch(run%6) {
    case 0: b[random(b.length)]=make();break;
    case 1: {
      const j=random(cols.length),k=random(b.length);
      for(let i=0;i<b.length;i++) b[i][j]=a[(i+k)%a.length][j];
      break;
    }
    case 2: b.push(make());break;
    case 3: {
      a=[];b=[];
      for(let i=0;i<2**cols.length;i++) {
        const r=cols.map((_,j)=>(i>>j)&1);
        (r.reduce((s,n)=>s^n,0)?a:b).push(r);
      }
      const same=Array.from({length:random(4)},make);
      a.push(...same);b.push(...same);mix(a);mix(b);
      break;
    }
    case 4: if (a.length>1) {a[1]=a[0];b[1]=b[0];}break;
  }
  const encode=r=>['slot',JSON.stringify(Object.fromEntries(mix(cols.map((k,j)=>[k,value[r[j]]]))))];
  const protocol=[chat,messages,responses];
  const pair=compare(protocol[random(3)](a.map(encode)),protocol[random(3)](b.map(encode)));
  loaded+=a.length+b.length;
  assert.notEqual(pair.verdict,'review');
  const t=pair.tools[0];
  const sorted=rows=>rows.map(r=>r.join(',')).sort().join('|');
  assert.equal(pair.verdict,JSON.stringify(a)===JSON.stringify(b)?'same':sorted(a)===sorted(b)?'reordered':'different');
  const bags=rows=>{const out=new Map();for(const r of rows)out.set(r.join(','),(out.get(r.join(','))||0)+1);return out;};
  const target=bags(b);
  let common=0;
  for(const [k,n]of bags(a))common+=Math.min(n,target.get(k)||0);
  assert.equal(pair.matched,common);
  if(t.proof.status==='equal') continue;
  const size=t.proof.paths.length;
  widths[size]=(widths[size]||0)+1;
  assert.notEqual(t.proof.status,'bounded');
  assert.ok(groupBy(t,t.proof.paths).some(g=>g.a.length!==g.b.length));
  for(let mask=0;mask<2**cols.length;mask++) {
    const active=cols.map((_,j)=>j).filter(k=>mask&(1<<k));
    if(active.length>=size)continue;
    const counts=rows=>rows.map(r=>JSON.stringify(active.map(i=>r[i]))).sort();
    assert.deepEqual(counts(a),counts(b));
    combinations++;
  }
}
console.log(JSON.stringify({rounds,loaded,combinations,widths}));
