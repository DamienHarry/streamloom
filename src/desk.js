'use strict';
(()=>{
  const get=id=>document.getElementById(id), api=LoomCompare;
  const examples=JSON.parse(get('assets').textContent);
  const demos={parcel:['parcel-chat','parcel-messages'],fixed:['parcel-chat','parcel-responses'],
    cut:['parcel-chat','parcel-cut'],studio:['studio-chat','studio-messages']};
  const fit=(s,n=72)=>s.length>n?s.slice(0,n-1)+'…':s;
  const el=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(tag==='pre')node.tabIndex=0;
    if(text!==undefined) node.textContent=text;
    if(cls) node.className=cls;
    return node;
  };
  const btn=(name,fn,cls)=>{
    const b=el('button',name,cls);
    b.type='button';b.onclick=fn;
    return b;
  };
  const set=(id,s)=>{get(id).textContent=s;};
  const press=(b,yes)=>b.setAttribute('aria-pressed',String(yes));
  let zh=/-zh$|^#zh$/.test(location.hash)||(!location.hash && /^zh/i.test(navigator.language));
  const t=(en,cn)=>zh?cn:en;
  let mode='',scene='parcel',files=[],pair=null,tool=null,selected=[];
  let leftChoice=0,rightChoice=0,part=0;
  const modal=get('modal'),body=get('body');
  let dialogSequence=0;
  function openBox(title,content) {
    set('modalTitle',title);
    body.replaceChildren(content);
    modal.showModal();modal.scrollTop=0;
  }
  // A queued close event can arrive after the next dialog is open.
  // It must never discard the new editor or its in-progress file reads.
  modal.addEventListener('close',()=>{
    if(modal.open) return;
    dialogSequence++;
    body.replaceChildren();
  });
  get('close').onclick=()=>modal.close();
  function download(name,text) {
    const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
    const link=el('a'); link.href=url;link.download=name;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function toggle(active) {
    mode=active;
    const comparing=mode==='compare', sdkMode=mode==='sdk';
    get('compare').hidden=!comparing;get('single').hidden=mode!=='inspect';get('sdk').hidden=!sdkMode;
    press(get('goCompare'),comparing);press(get('goInspect'),mode==='inspect');press(get('goSDK'),sdkMode);
    if(sdkMode) sdk.render();
    if(comparing) {
      if(!pair) loadExample(scene);
      else render();
    }
  }
  const switchTo=next=>{
    toggle(next);
    get(next==='compare'?'goCompare':next==='sdk'?'goSDK':'goInspect').focus();
  };
  get('goCompare').onclick=get('tryDiff').onclick=()=>switchTo('compare');
  get('goInspect').onclick=()=>switchTo('inspect');
  const sdk=sdkView({get,api,examples,el,btn,fit,t,set,press,source,diffText,download,edit});
  get('goSDK').onclick=()=>switchTo('sdk');
  window.inspectUIMessage=text=>{
    sdk.open(text);get('clear').click();switchTo('sdk');
  };
  get('lang').onclick=()=>{zh=!zh;translate();toggle(mode);};
  get('exportBtn').onclick=()=>download('streamloom-comparison.json',JSON.stringify(api.summary(pair),null,2)+'\n');
  get('wipe').onclick=()=>{loadExample('parcel');get('parcel').focus();};
  get('which').onchange=()=>{choose(+get('which').value);paintTool();};
  get('restore').onclick=()=>{selected=tool.proof.paths.slice();paintColumns();paintTable();get('field-0')?.focus();};
  function loadExample(name) {
    const [a,b]=demos[name];
    stage(name,[examples[a],examples[b]]);
  }
  for(const b of document.querySelectorAll('[data-case]'))b.onclick=()=>loadExample(b.dataset.case);
  function stage(name,inputs) {
    const data=api.compare(...inputs);
    files=inputs;scene=name;pair=data;
    tool=null;
    if (pair.tools.length) choose(Math.max(0,pair.tools.findIndex(x=>x.proof.status!=='equal')));
    render();
  }

  function selectOptions(select,items,selected,display) {
    select.replaceChildren(...items.map((item,i)=>{
      const o=el('option',display(item,i));o.value=i;return o;
    }));
    if (items.length) select.value=selected;
    select.disabled=items.length<2;
  }
  // Pick an illustrative contrast while holding other displayed fields
  // constant. The comparison itself uses counts, never this pairing.
  function choose(i) {
    tool=pair.tools[i];selected=tool.proof.paths.slice();
    const deficit=tool.groups.find(g=>g.a.length>g.b.length);
    const excess=tool.groups.filter(g=>g.b.length>g.a.length);
    leftChoice=deficit?tool.a.indexOf(deficit.a[0]):0;
    rightChoice=excess.length?tool.b.indexOf(excess[0].b[0]):0;
    if(deficit && excess.length && selected.length>=2) {
      const paths=selected.slice(0,-1);
      const left=paths.map(p=>api.sample(tool.a[leftChoice].doc,p).sign);
      const same=excess.find(g=>paths.every((p,k)=>api.sample(g.b[0].doc,p).sign===left[k]));
      if(same)rightChoice=tool.b.indexOf(same.b[0]);
    }
    part=0;
  }
  function render() {
    const V=pair.verdict,review=V==='review';
    const title={
      parcel:t('Right parcels, wrong lockers?','包裹送对柜子了吗？'),
      fixed:t('Same calls, different order','调用一致，顺序变了'),
      studio:t('Do the four bookings match?','四次预约真的一样吗？'),
      cut:t('Did the last call finish?','最后一次调用结束了吗？'),
      own:t('Compare tool calls','对照工具调用')
    }[scene];
    const leads={
      parcel:t('Each list has the same parcels and lockers. Check how they are paired.','两边的包裹编号、柜号都相同。把它们放在一起核对。'),
      fixed:t('The two parcels go to the right lockers. The hours lookup moved from last to first.','两件包裹都找对了柜子。营业时间查询从最后一项换到了第一项。'),
      studio:t('Try removing any one field. The two schedules will appear identical.','试着去掉任意一个字段，两份排期就会看起来完全相同。'),
      cut:t('The last argument is valid JSON, but its closing event never dispatched.','最后一条参数是完整的 JSON，关闭事件却没有发出。'),
      own:t('Compare the observed client functions in one response per side.','每边放一份回答，核对流里出现的客户端函数和参数。')
    };
    set('headline',title);set('lede',leads[scene]);
    for(const button of document.querySelectorAll('[data-case]'))press(button,button.dataset.case===scene);
    get('wipe').hidden=scene!=='own';
    const top=get('overview');
    top.replaceChildren();
    for(const [i,side] of [pair.a,pair.b].entries()){
      const pill=i?'B':'A',stats=side.stats;
      const names={chat:'Chat Completions',messages:'Anthropic Messages',responses:'OpenAI Responses'};
      const item=btn('',()=>source(i), 'captureBox '+(i?'b':'a'));
      item.id='inspect'+pill;
      const text=el('span',undefined,'captureText');
      text.append(el('b',names[side.protocol]||t('Unknown format','格式未知')),el('small',t(
        stats.events+' events · '+stats.byStatus.complete+' of '+stats.reportedCalls+' closed',
        stats.events+' 个事件 · 完整调用 '+stats.byStatus.complete+' / '+stats.reportedCalls)));
      const icon=el('span','↗','tail');
      icon.setAttribute('aria-hidden','true');
      item.append(el('span',t('Read capture','查看日志'),'sr'),el('span',pill,'chip'),text,icon);
      top.append(item);
    }
    const score=el('div',undefined,'score '+V);
    score.id='outcome';score.setAttribute('role','status');
    const name={different:t('Different calls','调用有差异'),same:t('Same calls and order','调用、顺序一致'),
      reordered:t('Reordered','仅顺序变化'),review:t('Review needed','需要复核')}[V];
    score.append(el('b',name));
    if(!review){
      const value=el('span',undefined,'fraction');
      value.append(el('strong',pair.matched),el('small',' / '+Math.max(pair.a.calls.length,pair.b.calls.length)));
      score.append(value,el('small',t('exact matches','完全匹配')));
    }else score.append(el('span',t('Match count withheld','暂停计算匹配数')));
    top.append(score);
    get('analysis').hidden=review;
    get('review').hidden=!review;
    get('toolpick').hidden=review;
    set('meaning',t('Only observed client function calls are compared. Names and JSON values count. Generated IDs, timing and assistant text are excluded. No tool runs here.',
      '仅对照日志中可见的客户端函数名及 JSON 参数。忽略自动生成的调用 ID、耗时和助手正文。不会执行任何工具。'));
    if(review) {
      for(const id of ['delta','matrix','fields','which','pickA','pickB','toolCount','matchStatus','pairHint']) get(id).replaceChildren();
      selected=[];showReview();return;
    }
    get('review').replaceChildren();
    selectOptions(get('which'),pair.tools,pair.tools.indexOf(tool),item=>fit(item.name,80));
    paintTool();
  }
  function paintTool() {
    const p=tool.proof;
    set('toolCount',t('Exact matches','完全匹配')+' '+tool.matched+' / '+Math.max(tool.a.length,tool.b.length)+'  ·  A × '+tool.a.length+'   B × '+tool.b.length);
    const k=p.paths.length;
    set('proofTitle',p.status==='minimum'?t(k===1?'One field reveals the change':'It takes '+k+' fields','至少看 '+k+' 个字段才能发现差异'):
      p.status==='equal'?t('Same names and values','函数名与参数一致'):
      p.status==='count'?t('The number of calls changed','调用数量不同'):t('Arguments differ','参数有变化'));
    set('proofTip',p.status==='minimum'?(k>1?t('Switch off any field to check the remaining totals.','点掉任意字段，看看剩下的统计能否发现差异。'):t('Compare the counts for this JSON Pointer.','根据这条 JSON Pointer 核对参数出现的次数。')):
      p.status==='equal'?t('Rows group identical arguments, including repeated calls.','按参数值分组，同时保留重复次数。'):
      p.status==='count'?t('The count alone proves a difference, even without inspecting the arguments.','只看出现次数已经能发现差异。'):
      t('The exact counts differ. The field search reached its limit before proving a minimum.','精确计数有差异。字段搜索达到上限，尚不能确认最少要看几个字段。'));
    get('restore').hidden=k===0;
    paintColumns();paintTable();
    for(const s of ['A','B']){
      const entries=tool[s.toLowerCase()];
      const sel=get('pick'+s);
      selectOptions(sel,entries,s==='A'?leftChoice:rightChoice,r=>t('Call ','调用 ')+(r.index+1));
      sel.onchange=()=>{if(s==='A')leftChoice=+sel.value;else rightChoice=+sel.value;part=0;paintDetail();};
    }
    paintDetail();
  }
  function paintColumns(){
    const box=get('fields');box.replaceChildren();
    box.hidden=tool.proof.paths.length===0;
    for(const [i,path] of tool.proof.paths.entries()){
      const label=path==='/'?t('/ (empty key)','/（空键）'):path;
      const action=btn('',()=>{
        selected=tool.proof.paths.filter(k=>selected.includes(k)!==(k===path));
        paintColumns();paintTable();get('field-'+i).focus();
      },'field');
      action.id='field-'+i;action.title=path;
      const active=selected.includes(path);
      press(action,active);
      const icon=el('span',active?'✓':'+');icon.setAttribute('aria-hidden','true');
      action.append(icon,el('bdi',fit(label)));
      box.append(action);
    }
    get('restore').hidden=tool.proof.paths.length===0;
    get('restore').disabled=selected.length===tool.proof.paths.length;
  }
  function preview(value) {
    if (value.missing) return t('absent','字段缺失');
    if (value.type==='object')return t('object','对象');
    if (value.type==='array') return t('array','数组');
    return fit(value.type==='string'?JSON.stringify(JSON.parse(value.text)):value.text,52);
  }
  function paintTable() {
    const proof=tool.proof.status;
    const scanning=proof==='minimum'||proof==='count';
    const rows=scanning?api.groupBy(tool,selected):tool.groups.map(g=>({...g,values:[]}));
    const matched=rows.reduce((sum,g)=>sum+Math.min(g.a.length,g.b.length),0);
    const total=Math.max(tool.a.length,tool.b.length);
    const balanced=matched===total;
    get('matchStatus').className=balanced?'balanced':'unbalanced';
    const visible=t('Matched with this selection','按当前字段匹配');
    set('matchStatus',(scanning?visible:t('Exact matches','完全匹配'))+'   '+matched+' / '+total+(balanced && matched!==tool.matched?t(' · difference hidden',' · 差异被隐藏'):''));
    const container=get('matrix');
    const table=el('table');
    const head=table.createTHead().insertRow();
    const one=!selected.length;
    const labels=one?[scanning?t('All calls','全部调用'):t('Argument group','参数分组')]:selected;
    for(const key of labels.concat(['A','B'])) {
      const th=el('th',fit(key,40));th.scope='col';th.title=key;head.append(th);
    }
    const body=table.createTBody();
    for(const [i,g] of rows.entries()){
      const tr=body.insertRow();
      if(one)tr.insertCell().textContent=scanning?t('No filter','不分字段'):t('Group ','组 ')+(i+1);
      else for(const value of g.values) {
        const td=tr.insertCell(),shown=preview(value);
        td.append(el('bdi',shown));
        td.className=value.missing?'absent':'';
      }
      for(const s of ['a','b']){
        const td=tr.insertCell();
        if(!g[s].length) td.append(el('span','0','zero'));
        else{
          const pick=btn(g[s].length,()=>{
            const next=tool[s].indexOf(g[s][0]);
            if(s==='a')leftChoice=next;else rightChoice=next;
            const counterpart=s==='a'?'b':'a';
            if(g[counterpart].length){
              const k=tool[counterpart].indexOf(g[counterpart][0]);
              if(s==='a') rightChoice=k;else leftChoice=k;
            }
            get('pickA').value=leftChoice;get('pickB').value=rightChoice;
            part=0;paintDetail();
            get('detailTitle').focus();
          },'cell '+s);
          pick.setAttribute('aria-label',t('Inspect the first of '+g[s].length+' calls in row ','查看本格 '+g[s].length+' 次调用中的第一次，第 ')+(i+1)+t(', side ',' 行，')+s.toUpperCase());
          td.append(pick);
        }
      }
    }
    table.setAttribute('aria-labelledby','proofTitle');
    container.replaceChildren(table);
    container.classList.toggle('wide',selected.length>2);
    container.tabIndex=0;
    container.setAttribute('role','region');
    container.setAttribute('aria-label',t('Occurrences by field','字段组合出现次数'));
    set('matrixNote',t('A and B show occurrence counts. Select a count to inspect its first example.','A、B 表示出现次数。点数字查看对应的第一条记录。'));
  }
  function diffText(a,b) {
    const view=el('code',undefined,'token');
    if(a==null) {view.textContent=t('Absent','缺失');return view;}
    if(b==null || a===b || a.length>3000 || b.length>3000){view.textContent=fit(a,160);return view;}
    let l=0,r=0;
    while(l<a.length && a[l]===b[l])l++;
    while(r<a.length-l && r<b.length-l && a.at(-1-r)===b.at(-1-r))r++;
    if(l>0 && /[\uD800-\uDBFF]/.test(a[l-1]))l--;
    if(r>0 && /[\uDC00-\uDFFF]/.test(a[a.length-r]))r--;
    const middle=a.slice(l,a.length-r);
    view.append((l>46?'…':'')+a.slice(Math.max(0,l-46),l),el('mark',fit(middle,70)),fit(a.slice(a.length-r),46));
    return view;
  }
  function paintDetail() {
    const a=tool.a[leftChoice],b=tool.b[rightChoice],box=get('delta');
    box.replaceChildren();
    const diff=a&&b?api.changes(a.doc,b.doc):null;
    const item=diff?.examples[part];
    const button=get('swapField');
    button.hidden=!(diff && diff.examples.length>1);
    if(!button.hidden){
      button.textContent=t('Next edit ','下一处 ')+(part+1)+' / '+diff.examples.length+' →';
      button.onclick=()=>{part=(part+1)%diff.examples.length;paintDetail();};
    }
    set('detailTitle',item?.collision?t('One digit disappears','消失的那一位'):
      item?t('Inspect a field','查看字段变化'):diff?t('Same arguments','两条参数一致'):t('Only one side','只在单侧出现'));
    get('detailTitle').tabIndex=-1;
    const only=t('Inspect a captured call on one side.','只在一侧记录到了该函数。');
    const tip=t('Select any two calls to inspect. They are not linked by ID.','可任选两条调用比较。两者没有按 ID 关联。');
    set('pairHint',diff?tip:only);
    if(item){
      const label=el('div',undefined,'path');
      const code=el('code',fit(item.pointer,88));code.title=item.pointer;label.append(code);
      const info=el('small',diff.total+t(' edits',' 处差异'));
      if(diff.total>diff.examples.length) info.append(t(' · showing ',' · 展示 ')+diff.examples.length);
      label.append(info);box.append(label);
    }
    for (const [i,row] of [a,b].entries()) {
      if(!row)continue;
      const span=item?(i?item.right:item.left):api.sample(row.doc,'');
      const other=item?(i?item.left:item.right):null;
      const refs=api.sources(row.call,span);
      const block=el('div',undefined,'valueLine '+(i?'b':'a'));
      const letter=i?'B':'A';
      const value=diffText(item?span?.text:row.call.raw,item?other?.text:null);
      block.append(el('span',letter,'badge'),value);
      if(refs.length) {
        const first=refs[0].line,last=refs.at(-1).lastLine;
        const jump=btn(t('Line ','行 ')+first+(last!==first?' … '+last:'')+' ↗',()=>source(i,row,span,refs),'jump');
        jump.id=i?'jumpB':'jumpA';block.append(jump);
      }
      box.append(block);
    }
    const tipbox=el('div',undefined,item?.collision?'explain alert':'explain');
    if (item?.collision){
      tipbox.append(el('b',t('Both become the same JS Number','转成 JS Number 后，两者相同')),el('code',item.number));
      if(pair.numberMatched>pair.matched)tipbox.append(el('p',t('Using Number would add '+(pair.numberMatched-pair.matched)+' false matches across the captures.','用普通数字比较会多算 '+(pair.numberMatched-pair.matched)+' 次匹配。')));
    }else if(pair.verdict==='reordered') {
      tipbox.append(el('b',t('Order matters by default','默认检查顺序')));
      const rank=pair.a.calls.findIndex((r,j)=>r.group!==pair.b.calls[j].group);
      tipbox.append(el('p',t('Different from position '+(rank+1)+'. Compare as unordered only for independent calls.','从第 '+(rank+1)+' 个位置起顺序不同。只有当调用互不依赖时，才适合忽略顺序。')));
    }else{
      tipbox.append(el('p',t('Open a line to see the stream fragments behind the value. The full comparison always includes every field.','点行号查看组成参数的片段。上方总分始终按全部字段核算。')));
    }
    box.append(tipbox);
  }
  function source(i,row=null,span=null,refs=[],capture=files[i],side=i?'B':'A') {
    dialogSequence++;
    const s=capture.replace(/\r\n?/g,'\n'),lines=s.split('\n'),section=el('div');
    const label=side+' · '+t('Source events','原始事件');
    const menu=el('div',undefined,'originMenu');
    const idx=el('p',undefined,'muted small');
    const raw=el('pre',undefined,'events');raw.tabIndex=0;
    const fragment=el('pre',undefined,'snippet');fragment.hidden=!row||!span;
    if(row)section.append(el('p',fit(row.call.name,100),'mono'));
    const pageSize=12;
    function focus(n) {
      const v=refs[n];
      menu.replaceChildren();
      if(!v){idx.textContent=t('The capture is shown only in this tab.','只在当前标签页显示原始日志。');raw.textContent=s;return;}
      const first=Math.floor(n/pageSize)*pageSize;
      if(first)menu.append(btn('←',()=>focus(first-1)));
      refs.slice(first,first+pageSize).forEach((ref,k)=>{
        const button=btn(t('Event ','事件 ')+ref.event+' · L'+ref.line,()=>focus(first+k),'originEvent');
        press(button,first+k===n);menu.append(button);
      });
      if(refs.length>first+pageSize) menu.append(btn('→',()=>focus(first+pageSize)));
      raw.replaceChildren();
      for(let j=Math.max(1,v.line-1);j<=Math.min(lines.length,v.lastLine+1);j++){
        const line=el('div',undefined,j>=v.line&&j<=v.lastLine?'picked':'');
        line.append(el('span',String(j)),lines[j-1]);raw.append(line);
      }
      const text=row.call.raw;
      fragment.replaceChildren(text.slice(span.at,v.start),el('mark',text.slice(v.start,v.end)),text.slice(v.end,span.end));
      idx.textContent=t('Fragment '+(n+1)+' of '+refs.length+' · highlighted in the decoded argument. Each line below shows the original SSE data.',
        '第 '+(n+1)+' / '+refs.length+' 段。上方高亮显示已解码参数中对应的片段，下方是日志原文。');
      if(modal.open){menu.querySelector('[aria-pressed="true"]')?.focus();raw.scrollTop=0;}
    }
    focus(0);
    section.append(menu,fragment,idx,raw);
    if(refs.length) {
      const details=el('details');
      details.append(el('summary',t('Full capture','完整日志')));
      details.ontoggle=()=>{if(details.open && details.children.length===1) details.append(el('pre',s));};
      section.append(details);
    }
    openBox(label,section);
  }
  const explanations={
    choices:['Multiple completion choices. Compare one answer per side.','检测到多个候选回答，每侧请只保留一个。'],
    mixed:['Mixed providers in one capture.','一份日志中包含多种协议。'],
    multiple:['Several response identities or boundaries.','检测到多份响应或多个结束边界。'],
    closed:['Events followed an already closed call or answer.','调用或回答结束后仍出现数据。'],
    field:['An unrecognized SSE field or payload was skipped.','跳过了无法识别的 SSE 字段或内容。'],
    unsupported:['Only client function calls are supported. An unsupported event could affect the result.','只支持客户端函数调用。存在未支持的事件，可能影响结果。'],
    cap:['Only the first 200 calls can be read.','超出 200 次调用上限。'],
    start:['A content block has no corresponding start event.','缺少对应的内容块起始事件。'],
    snapshot:['The completed response does not confirm the captured calls.','最终回答中的调用与日志不符。'],
    initial:['Both initial input and streamed text supplied arguments.','初始输入和后续片段都提供了参数。'],
    diagnostic:['A diagnostic was recorded. Inspect this stream on its own.','存在解析提示，可在单份检查中查看。'],
    empty:['No supported tool calls.','没有找到支持的工具调用。'],
    invalid:['Invalid JSON arguments or conflicting data.','JSON 参数无效或存在冲突。'],
    name:['Missing function name.','缺少函数名。'],
    packet:['A required event field is missing or ill-formed.','事件字段缺失或格式不正确。'],
    open:['A call or content block lacks closing evidence.','缺少调用或内容块的结束事件。'],
    identity:['A call identifier or its position is inconsistent.','日志中的调用标识或位置不一致。'],
    sequence:['A gap or duplicate appears in the recorded sequence.','序号存在缺失或重复。'],
    stop:['The provider reported a stop or a failed response.','接口报告了中断或失败。'],
    limit:['More than 96 levels or 1,024 exponent digits.','超过 96 层嵌套或指数超过 1,024 位。']
  };
  function showReview(){
    const r=get('review');
    r.replaceChildren(el('h2',t('Check the evidence first','先确认调用是否完整')));
    if(scene==='cut') r.append(el('p',t('B ends in a single newline. SSE needs a blank line to dispatch the final stop. Choose “Correct lockers” to see the complete call set.',
      'B 只以一个换行符结尾。SSE 需要空行才能发出最后一条结束事件。点「修好柜号」查看完整调用组。')));
    for (const [i,side] of [pair.a,pair.b].entries()){
      if(!side.issues.length) continue;
      const list=el('ul');
      for(const v of side.issues){
        list.append(el('li',(i?'B':'A')+(v.line?' · L'+v.line:'')+'  '+t(...explanations[v.code])));
      }
      r.append(list,btn(t('Read stream ','查看日志 ')+(i?'B':'A'),()=>source(i)));
    }
  }
  get('importBtn').onclick=()=>edit(false,scene==='own'?files:[],values=>stage('own',values));
  function edit(single,stored,accept){
    const gen=++dialogSequence,root=el('div');
    const note=el('p',single?t('Use one Vercel AI SDK UI message stream in UTF-8. Keep the blank lines. Limit of 500,000 UTF-16 code units.',
      '载入一份 UTF-8 编码的 Vercel AI SDK 界面消息流。请保留空行，最多 500,000 个 UTF-16 单元。'):t('One UTF-8 SSE response per side. Keep the blank lines between events. Each side accepts up to 500,000 UTF-16 code units.',
      '每侧放一份 UTF-8 编码的 SSE 响应，保留事件间空行。每份最多 500,000 个 UTF-16 单元。'));
    const columns=el('div',undefined,single?'inputs one':'inputs');
    const run=btn(single?t('Check inputs','核对输入'):t('Compare calls','开始比较'),()=>{
      try {
        const values=sides.map(x=>x.value);
        if (values.some(s=>s.includes('\0')||!s.trim()||s.length>StreamLoom.LIMIT)) throw Error();
        accept(values);
        modal.close();
        get(single?'sdkImport':'importBtn').focus();
      } catch {
        message.textContent=single?t('Choose one non-empty SSE text within the size limit.','请提供一份长度合规、非空的 SSE 日志。'):t('Choose two non-empty SSE texts within the size limit.','请提供两份长度合规、非空的 SSE 日志。');
      }
    },'primary');
    run.id='apply';
    const message=el('p',undefined,'error');
    message.setAttribute('role','status');
    const loading=[false,false];
    const sides=(single?['SDK']:['A','B']).map((tag,i)=>{
      const box=el('div');
      const title=el('label',tag+' · '+t('Response','响应日志'));
      const file=el('input'),entry=el('textarea');
      file.type='file';file.id='file'+tag;file.accept='.txt,.sse,.log,text/plain,text/event-stream';
      file.setAttribute('aria-label',t('Choose file ','选择文件 ')+tag);
      entry.id='input'+tag;title.htmlFor=entry.id;entry.spellcheck=false;
      entry.autocapitalize='off';entry.autocomplete='off';entry.setAttribute('autocorrect','off');
      entry.placeholder=t('Paste data: … lines here','在这里粘贴 data: …');
      entry.value=stored[i]||'';
      let ticket=0;
      function pending(v){
        loading[i]=v;run.disabled=loading.some(Boolean);
      }
      entry.oninput=()=>{ticket++;pending(false);message.textContent='';};
      file.onchange=async()=>{
        const f=file.files[0];file.value='';
        if(!f)return;
        const id=++ticket;pending(true);
        entry.value='';
        try {
          if (f.size>StreamLoom.LIMIT*3+3) throw Error();
          const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
          if (gen!==dialogSequence || id!==ticket) return;
          if (text.includes('\0') || text.length>StreamLoom.LIMIT) throw Error();
          entry.value=text;message.textContent='';
        }catch {
          if(gen===dialogSequence && id===ticket)message.textContent=tag+' · '+t('Check the file size and UTF-8 encoding.','请检查文件大小与 UTF-8 编码。');
        }finally{if(ticket===id) pending(false);}
      };
      box.append(title,file,entry);
      columns.append(box);
      return entry;
    });
    root.append(note,columns,message,run);
    openBox(single?t('Open one UI message stream','载入一份界面消息流'):t('Compare two local captures','比较两份本地日志'),root);
    sides[0].focus();
  }
  get('helpBtn').onclick=()=>{
    dialogSequence++;
    const copy=el('div');
    const sections=[
      ['What counts as a match?','什么算匹配？',
       'A function name and the entire argument object must agree. Repeated calls count separately. JSON property order and numeric spelling may change. Array order, string contents and value types must agree.',
       '函数名和整个参数对象都相同才算匹配，重复调用逐次计数。对象键顺序和数字写法可以不同。数组顺序、字符串内容、值类型都要一致。'],
      ['What about call order?','调用顺序怎么判定？',
       'Order follows tool index, output index or content block index. It is reported separately from value matching. Delivery order and generated reference IDs can differ.',
       '顺序由工具序号、输出序号或内容块序号确定。顺序变化和参数变化单独报告。事件到达顺序和自动分配的标识可以不同。'],
      ['Why combine fields?','为什么要组合字段？',
       'Pick a function and turn off a field. The table counts the remaining combinations, including missing fields. The smallest distinguishing set is proven by trying smaller sets first. If search stops early, exact counts still stand and no minimum is claimed.',
       '选一个函数，尝试关掉某个字段。表中列出剩余组合在两侧出现的次数，缺失也算一种状态。从少到多查找能显示差异的最小字段组，搜索提前停止时仍保留精确总数。'],
      ['What does AI SDK check?','AI SDK 检查什么？',
       'Open a Vercel AI SDK UI message stream. For each call, compare its joined tool-input-delta text with the final tool-input-available input. Defaults and validation can change values. Two different numbers may map to one JavaScript Number.',
       '载入 Vercel AI SDK 界面消息流，逐次对比 tool-input-delta 拼接出的文本和 tool-input-available 的最终参数。校验与默认值可能改变参数，两个不同数字也可能变成同一个 JavaScript Number。'],
      ['What stays private?','哪些内容会保留？',
       'The page never executes tools or sends logs. A counts export leaves out names, argument values, event lines and file paths. Totals can still reveal activity. Use local synthetic or redacted logs.',
       '页面不会执行工具或上传日志。导出的统计不含名称、参数值、原始行或文件路径，仍可能透露工作量。优先使用本地合成或已脱敏的日志。']
    ];
    for(const [head,hzh,text,cn] of sections) copy.append(el('h3',t(head,hzh)),el('p',t(text,cn)));
    openBox(t('Using StreamLoom','使用指南'),copy);
  };
  function translate() {
    document.documentElement.lang=zh?'zh-CN':'en';
    const labels={
      goInspect:['Inspect','单份检查'],goCompare:['Compare','对照两份'],private:['Local only','仅在本机处理'],helpBtn:['Guide','使用指南'],
      lang:['中文','English'],close:['Close','关闭'],importBtn:['Open two logs','载入两份日志'],exportBtn:['Export counts','导出统计'],
      parcel:['Swapped lockers','柜号互换'],fixed:['Correct lockers','修好柜号'],cut:['Missing newline','少一个换行'],
      studio:['Studio bookings','摄影棚预约'],wipe:['Clear captures','清除日志'],examplesLabel:['Examples','试用示例'],
      whichLabel:['Function','函数'],restore:['Reset fields','重选全部'],singleTitle:['Inspect a tool call','检查工具调用'],
      tryDiff:['Compare two captures →','对照两份日志 →'],load:['Load sample','载入示例'],run:['Inspect capture','开始检查'],clear:['Clear','清空'],
      'input-title':['1. Load an SSE capture','1. 载入一份 SSE 日志'],'output-title':['2. Read the reconstructed calls','2. 查看还原的调用'],
      limits:['Up to 500,000 UTF-16 units. In an event trace, select a fragment to highlight its starting data line.',
        '最多 500,000 个 UTF-16 单元。展开事件记录，点一个片段就能定位到数据起始行。'],
      notice:['No uploads or tool execution. Prefer synthetic or redacted logs.','不会上传或执行内容。建议使用合成或已脱敏的日志。']
    };
    for(const [id,v] of Object.entries(labels))set(id,t(...v));
    get('lang').lang=zh?'en':'zh-CN';
    get('nav').setAttribute('aria-label',t('Workspace','工作区'));
    document.querySelector('.intro').textContent=t('Reconstruct arguments from a stream and trace fragments to their original events.','还原流式参数，追踪每个片段对应的原始事件。');
    document.querySelector('[for="capture"]').textContent=t('Raw SSE text','SSE 日志原文');
    get('capture').placeholder=t('Paste data: and event: lines, including the blank lines between events.','粘贴 data: 和 event: 行，保留事件之间的空行。');
    if(!get('capture').value)set('status',t('Choose a sample or paste a capture to start.','先选择示例或粘贴一份日志。'));
    document.querySelector('[for="sample"]').textContent=t('Synthetic sample','合成示例');
    document.querySelector('[for="file"]').textContent=t('Open a UTF-8 capture','打开 UTF-8 编码的日志');
    if(window.refreshInspector) window.refreshInspector();
  }
  function route() {
    const name=location.hash.slice(1).replace(/-zh$/,'');
    if(/-zh$/.test(location.hash))zh=true;
    translate();
    const demo=name==='compare'?'parcel':Object.hasOwn(demos,name)?name:null;
    if(demo) {scene=demo;pair=null;}
    const which={sdk:'numbers',strings:'strings',defaults:'defaults',tail:'tail'};
    if(Object.hasOwn(which,name)){sdk.load(which[name]);toggle('sdk');}
    else toggle(demo?'compare':'inspect');
  }
  window.addEventListener('hashchange',route);
  route();
})();
