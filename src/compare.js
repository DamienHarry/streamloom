'use strict';
// Compare multisets. Never infer tool-call identity from provider-generated
// IDs, event timing or an arbitrary pairing of duplicate values.
const LoomCompare = ((capture,exact)=>{
  const columnLimit=4096, pathLimit=1500000, workLimit=2400000;
  const inc = (map,k,v)=>map.set(k,(map.get(k)||0)+v);
  const bucket = (m,k,make)=>{if (!m.has(k)) m.set(k,make());return m.get(k);};
  const empty = ()=>({a:[],b:[]});
  const esc = s=>s.replaceAll('~','~0').replaceAll('/','~1');
  function point(node) {
    if (!node) return 'missing';
    if (node.kids) return node.type;
    return node.type+'='+node.value;
  }
  function sample(doc,pointer) {
    let n=doc.root;
    if (pointer) for(const part of pointer.slice(1).split('/')) {
      n=n.kids?.get(part.replaceAll('~1','/').replaceAll('~0','~'));
      if (!n) break;
    }
    if (!n) return {missing:true,sign:'missing',text:''};
    const text=n.kids?(n.type==='array'?'[ ]':'{ }'):doc.text.slice(n.at,n.end);
    return {at:n.at,end:n.end,text,sign:point(n),type:n.type};
  }
  function sources(call,span) {
    if (!span || span.missing) return [];
    return call.origins.filter(s=>s.start<span.end && s.end>span.at)
      .map(s=>({...s,start:Math.max(s.start,span.at),end:Math.min(s.end,span.end)}));
  }
  function groupBy(rows,pointers) {
    const bins=new Map();
    for (const side of ['a','b']) for (const row of rows[side]) {
      const values=pointers.map(p=>sample(row.doc,p));
      const k=JSON.stringify(values.map(v=>v.sign));
      const bin=bucket(bins,k,()=>({...empty(),values}));
      bin[side].push(row);
    }
    return [...bins.values()];
  }

  // Values of an individual field can balance while their combinations
  // differ. Search subsets by cardinality, with a separate work budget.
  // Equal full calls cancel for every projection, so longest examples don't
  // force a large comparison if only a few calls changed.
  function proof(groups,budget) {
    const a=[],b=[];
    for (const g of groups) {
      const shared=Math.min(g.a.length,g.b.length);
      a.push(...g.a.slice(shared));b.push(...g.b.slice(shared));
    }
    if (a.length!==b.length) return {status:'count',paths:[],checked:0};
    if (!a.length) return {status:'equal',paths:[],checked:0};
    const residual=[...a,...b],columns=new Map();
    let length=0,checked=0,lower=1,stopped=false;
    const stop = ()=>({status:'bounded',paths:[],checked,lower});
    function add(node,path,i) {
      if (stopped) return;
      if (path) {
        length+=path.length;
        if (length>pathLimit || --budget.left<0) { stopped=true;return; }
        const values=bucket(columns,path,()=>new Map());
        if (columns.size>columnLimit) {stopped=true;return;}
        values.set(i,point(node));
      }
      if (node.kids) for (const k of node.keys) {
        add(node.kids.get(k),path+'/'+esc(k),i);
        if (stopped) break;
      }
    }
    for (const [i,row] of residual.entries()) {
      add(row.doc.root,'',i);
      if (stopped) return stop();
    }

    // Columns defining the same partition of the remaining rows add no
    // information when used together. Keep the first actual pointer.
    const distinct=[],partitions=new Set(),n=residual.length;
    for (const [path,values] of columns) {
      if ((budget.left-=n)<0) return stop();
      const labels=new Map(),codes=[];
      for (let i=0;i<n;i++) codes.push(bucket(labels,values.get(i),()=>labels.size));
      if (labels.size<2) continue;
      const token=codes.join(',');
      if (partitions.has(token)) continue;
      partitions.add(token);distinct.push({path,codes});
    }
    const chosen=[];
    function seek(start,need) {
      if (need) {
        for(let i=start;i<=distinct.length-need;i++) {
          chosen.push(distinct[i]);
          const result=seek(i+1,need-1);
          chosen.pop();
          if (stopped || result) return result;
        }
        return null;
      }
      if ((budget.left-=n*chosen.length)<0) {stopped=true;return null;}
      checked++;
      const counts=new Map();
      for(let i=0;i<n;i++) {
        let code='';
        for(const col of chosen) code+=String.fromCharCode(col.codes[i]);
        inc(counts,code,i<a.length?1:-1);
      }
      for(const v of counts.values()) if(v!==0) return chosen.map(v=>v.path);
      return null;
    }
    for (let size=1;size<=Math.min(8,distinct.length);size++) {
      const paths=seek(0,size);
      if(stopped) return stop();
      if(paths) return {status:'minimum',paths,checked,columns:distinct.length};
      lower=size+1;
    }
    return stop();
  }
  function compare(before,after) {
    const a=capture.analyze(before),b=capture.analyze(after);
    const groups=[],tools=[],pair={a,b,groups,tools};
    if (a.issues.length || b.issues.length) {
      return {...pair,verdict:'review',matched:null,onlyA:null,onlyB:null,numberMatched:null};
    }
    const names=new Map(),rounded=new Map(),lookup=new Map();
    for (const side of ['a','b']) for (const [i,row] of pair[side].calls.entries()) {
      const name=row.call.name, prefix=JSON.stringify(name)+':';
      const signature=prefix+exact.key(row.doc);
      inc(rounded,prefix+exact.key(row.doc,true),side==='a'?1:-1);
      const t=bucket(names,name,()=>{
        const rec={...empty(),name,groups:[],matched:0};
        tools.push(rec);
        return rec;
      });
      const g=bucket(lookup,signature,()=>{
        const data={...empty(),name,index:groups.length};
        groups.push(data);t.groups.push(data);
        return data;
      });
      row.index=i;
      row.group=g.index;
      g[side].push(row);t[side].push(row);
    }
    let matched=0,numberMatched=a.calls.length;
    const budget={left:workLimit};
    for (const t of tools) {
      for(const g of t.groups) t.matched+=Math.min(g.a.length,g.b.length);
      t.proof=proof(t.groups,budget);
      matched+=t.matched;
    }
    for(const value of rounded.values()) if (value>0) numberMatched-=value;
    const onlyA=a.calls.length-matched,onlyB=b.calls.length-matched;
    const verdict=onlyA || onlyB?'different':
      a.calls.every((row,i)=>row.group===b.calls[i].group)?'same':'reordered';
    return {...pair,verdict,matched,onlyA,onlyB,numberMatched};
  }
  function summary(pair) {
    const side=s=>({events:s.stats.events,calls:s.stats.reportedCalls,
      complete:s.stats.byStatus.complete,incomplete:s.stats.byStatus.incomplete,
      invalid:s.stats.byStatus.invalid,diagnostics:s.stats.diagnostics,reviewReasons:s.issues.length});
    const comparable=pair.verdict!=='review';
    const proofs={count:0,single:0,joint:0,bounded:0,widestMinimum:0};
    for(const t of pair.tools) {
      const p=t.proof;
      if(p.status==='minimum') {
        proofs[p.paths.length===1?'single':'joint']++;
        proofs.widestMinimum=Math.max(proofs.widestMinimum,p.paths.length);
      } else if(p.status!=='equal') proofs[p.status]++;
    }
    return {format:'streamloom-comparison/1',verdict:pair.verdict,before:side(pair.a),after:side(pair.b),
      matched:pair.matched,onlyBefore:pair.onlyA,onlyAfter:pair.onlyB,
      additionalMatchesUsingNumber:comparable?pair.numberMatched-pair.matched:null,proofs:comparable?proofs:null};
  }
  function check(pair,ignoreOrder=false) {
    return pair.verdict==='same'||(ignoreOrder && pair.verdict==='reordered');
  }
  return {compare,summary,check,groupBy,sources,sample,changes:exact.changes,proof,
    limits:{columnLimit,pathLimit,workLimit}};
})(...(typeof module!=='undefined' && module.exports ? [require('./capture.js'),require('./exact.js')] : [LoomCapture,LoomExact]));
if(typeof module!=='undefined' && module.exports) module.exports=LoomCompare;
