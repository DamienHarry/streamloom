'use strict';
function sdkView({get,api,examples,el,btn,fit,t,set,press,source,diffText,download,edit}) {
  let name='',text='',report=null,index=0,part=0,group=0;
  const allButtons=document.querySelectorAll('[data-sdk]');
  function stage(next,contents) {
    const audited=LoomHandoff.audit(contents);
    name=next;text=contents;report=audited;
    index=Math.max(0,report.calls.findIndex(row=>row.diff?.total));
    part=group=0;
    render();
  }
  function load(next) {
    stage(next,next==='tail'?examples['sdk-strings'].slice(0,-1):examples['sdk-'+next]);
  }
  for(const button of allButtons)button.onclick=()=>load(button.dataset.sdk);
  get('sdkWipe').onclick=()=>{load('numbers');get('numbers').focus();};
  get('sdkSource').onclick=()=>source(0,null,null,[],text,'AI SDK');
  get('sdkImport').onclick=()=>edit(true,name==='own'?[text]:[],values=>stage('own',values[0]));
  get('sdkExport').onclick=()=>download('streamloom-handoff.json',JSON.stringify(LoomHandoff.summary(report),null,2)+'\n');

  function render() {
    if(!report) {load('numbers');return;}
    const labels={
      sdkImport:['Open one log','载入一份日志'],sdkExport:['Export counts','导出统计'],
      sdkExamples:['Examples','试用示例'],numbers:['Numeric IDs','数字编号'],strings:['String IDs','字符串编号'],
      defaults:['Schema defaults','校验与默认值'],tail:['Cut stream','日志截断'],sdkWipe:['Clear log','清除日志'],
      sdkSource:['Read stream ↗','查看原文 ↗'],sdkListTitle:['Calls in this stream','这份日志里的调用'],
      sdkContext:['Pick a call to compare its fragments with its final input.','选择一次调用，核对拼接片段与最终输入。']
    };
    for (const [id,phrase] of Object.entries(labels))set(id,t(...phrase));
    for(const button of allButtons)press(button,button.dataset.sdk===name);
    const [title,cnTitle,intro,cnIntro]={
      numbers:['Where did the last digit go?','包裹编号的末位去哪了？',
        'Two parcel IDs end in 992 and 993. The final inputs both end in 992.',
        '两个包裹的编号分别以 992 和 993 结尾。到了最终输入里，两个都变成了 992。'],
      strings:['Keep both parcel IDs intact','两个编号都保留了',
        'Send the IDs as strings. Formatting changes, but every value survives.',
        '把编号按字符串传递。空格有变化，各个值都完整保留。'],
      defaults:['Which fields did the schema change?','校验规则改了哪些字段？',
        'The first locker label was trimmed and a notification preference was filled in.',
        '第一条调用去掉了柜号两端的空格，还补上了是否通知的默认值。'],
      tail:['Did the message finish?','这条消息发完了吗？',
        'The last packet has no blank line. The two calls can be read, but completion is uncertain.',
        '最后一条事件缺了结尾空行。虽然能读出两次调用，仍然无法确认消息已结束。'],
      own:['Did the streamed inputs change?','流式参数发生了变化吗？',
        'Check tool-input-delta against tool-input-available in one Vercel AI SDK UI message stream.',
        '用一份 Vercel AI SDK 界面消息流，核对工具调用片段和最终参数。']
    }[name];
    set('sdkTitle',t(title,cnTitle));set('sdkIntro',t(intro,cnIntro));
    get('sdkWipe').hidden=name!=='own';
    const scope=t('Within each step, the tool call ID links the fragments to the final input. No tools run here. Changes may be intentional.',
      '在每个步骤内按调用标识关联片段和最终输入。这里不会执行工具，部分变化可能由规则有意引入。');
    set('sdkScope',(name==='own'?'':t('Simulated model · Vercel AI SDK 7.1.23. ','模拟模型 · Vercel AI SDK 7.1.23。'))+scope);
    const c=report.counts,review=report.verdict==='review',box=get('sdkOverview');
    box.replaceChildren();
    const cards=[
      ['Δ',t('Streamed fragments','流式片段'),t(c.fragments+' fragments · '+report.steps+' steps',
        c.fragments+' 段 · '+report.steps+' 个步骤')],
      ['{}',t('Final inputs','最终输入'),t(c.checked+' comparable · '+c.edits+' edits',
        c.checked+' 次可比 · '+c.edits+' 处差异')]];
    for(const [i,[symbol,label,info]] of cards.entries()) {
      const card=el('div',undefined,'captureBox '+(i?'b':'a')),copy=el('span',undefined,'captureText');
      copy.append(el('b',label),el('small',info));
      card.append(el('span',symbol,'chip'),copy);box.append(card);
    }
    const score=el('div',undefined,'score '+(review?'review':c.changed?'different':'equal'));
    score.setAttribute('role','status');
    const result=review?t('Review needed','需要复核'):c.changed?t('Calls changed','发生变化'):t('Values preserved','参数值一致');
    score.append(el('b',result));
    if(review) score.append(el('small',t('Partial results','结果仅供排查')));
    else {
      const n=el('span',undefined,'fraction');
      n.append(el('strong',String(c.changed||c.checked)),el('small',' / '+c.calls));
      score.append(n);
    }
    box.append(score);
    paintReview();
    get('sdkGrid').hidden=!report.calls.length;
    get('sdkRows').replaceChildren();
    get('sdkPeers').replaceChildren();
    get('sdkValues').replaceChildren();
    set('sdkName','');
    if(!report.calls.length)return;
    for(const row of report.calls) {
      const b=btn('',()=>choose(row.index),'sdkRow');
      b.id='sdkRow'+row.index;
      const identity=el('span',undefined,'sdkIdentity');
      const label=el('bdi',fit(row.name,50),'mono');
      identity.append(label,el('small',t('Step ','步骤 ')+row.step+' · '+fit(row.id,36),'muted'));
      const a=row.diff;
      const state=!a?t('Review','待核对'):a.total?t(a.total+(a.total===1?' edit':' edits'),a.total+' 处变化'):
        row.before.call.raw!==row.after.call.raw?t('Format only','仅格式变化'):t('Identical','完全一致');
      b.append(el('span',String(row.index+1).padStart(2,'0'),'mono muted'),identity,el('span',state,'sdkState'+(!a||a.total?' warning':'')));
      get('sdkRows').append(b);
    }
    paintGroup();
    choose(index,part);
  }

  function paintReview() {
    const box=get('sdkReview');
    box.hidden=!report.issues.size;box.replaceChildren();
    if(box.hidden)return;
    const messages={
      identity:['Missing, reused or inconsistent tool call ID or name.','调用标识或名称缺失、重复或不一致。'],
      boundary:['Check start, step boundaries, finish and [DONE]. Use one UI message.','确认起始、步骤边界、结束和 [DONE] 齐全，只放一条界面消息。'],
      tail:['The last SSE event needs a blank line to dispatch.','最后的事件缺少用于发送的空行。'],
      empty:['No supported tool inputs.','未找到支持的工具输入。'],
      duplicate:['Duplicate JSON key in event or input.','事件或参数中包含重名键。'],
      unsupported:['An event, tool or encoding is outside this check. Use JSON client tools.','存在未支持的事件、工具或编码。请使用传入 JSON 的客户端工具。'],
      missingDeltas:['Missing streamed fragments for a final input.','有最终输入却没有对应的流式片段。'],
      missingFinal:['No matching final input before the step closed.','步骤关闭前没有找到对应的最终输入。'],
      stop:['Stream reported interruption, reset or failure.','消息中断、重置或发生错误。'],
      limit:['Limit reached. Check 200 calls, 96 levels and 1,024 exponent digits.','超出上限。最多 200 次调用、96 层嵌套、指数 1,024 位。'],
      packet:['An SSE field or JSON event is malformed.','SSE 字段或 JSON 事件有误。'],
      object:['Both inputs must be valid JSON objects.','两侧输入都必须是合法的 JSON 对象。']
    };
    box.append(el('h2',t('Check this stream first','先检查这份日志')));
    const list=el('ul');
    for (const [key,line] of report.issues) {
      list.append(el('li',(line?'L'+line+' · ':'')+t(...messages[key])));
    }
    box.append(list,btn(t('Read stream','查看日志'),()=>get('sdkSource').click()));
  }

  function paintGroup() {
    const box=get('sdkPeers'),{examples,total}=report.groups;
    box.replaceChildren();
    if(!total){
      if(name==='strings')box.append(el('div',t('Both IDs keep their last digit. Compare the first call and the second.',
        '两个编号都保留了自己的末位。可以依次点开两次调用。'),'explain'));
      return;
    }
    const example=examples[group],panel=el('div',undefined,'explain alert');
    const title=el('div',undefined,'panelHead');
    title.append(el('b',t(example.distinct+' values became one',example.distinct+' 个不同的值合并成一个')));
    if(examples.length>1) {
      const advance=btn(t('Next group ','下一组 ')+(group+1)+' / '+examples.length+' →',()=>{
        group=(group+1)%examples.length;paintGroup();get('sdkAdvance')?.focus();
      },'textBtn');
      advance.id='sdkAdvance';title.append(advance);
    }
    const tag=el('code',fit(example.pointer,120));tag.title=example.pointer;
    panel.append(title,tag);
    const show=example.indexes.slice(0,8);
    for(const n of show) {
      const item=report.calls[n];
      const x=api.sample(item.before.doc,example.pointer).text;
      const y=api.sample(item.after.doc,example.pointer).text;
      const line=el('div',undefined,'peer');
      const button=btn(t('Call ','调用 ')+(n+1),()=>{
        choose(n,Math.max(0,item.diff.examples.findIndex(v=>v.pointer===example.pointer)));
        get('sdkEdit').focus();
      },'textBtn');
      line.append(button,diffText(x,y),el('span','→'),diffText(y,x));
      panel.append(line);
    }
    panel.append(el('small',t('One example per distinct value for this function and step.','同一步骤、同一函数中，每种原值展示一例。')));
    if(show.length<example.distinct||examples.length<total) panel.append(el('p',
      t('Preview limited to 8 values per group and 16 groups. Total groups '+total+'.',
        '每组最多预览 8 个值，最多显示 16 组。共 '+total+' 组。')));
    box.append(panel);
  }

  function choose(next,field=0) {
    index=next;part=field;
    const row=report.calls[index],diff=row.diff,item=diff?.examples[part];
    for(const r of report.calls)press(get('sdkRow'+r.index),r===row);
    set('sdkEdit',!diff?t('Missing evidence','证据不完整'):item?.collision?t('Two numbers, one JS value','两个数字，一个 JS 值'):
      diff.total?t('Inspect a change','查看变化'):t('Same input values','参数值一致'));
    set('sdkName',t('Call ','调用 ')+(index+1)+' · '+fit(row.name,72)+' · '+fit(row.id,64));
    const more=get('sdkNext');
    more.hidden=!diff||diff.examples.length<2;
    if(!more.hidden) {
      more.textContent=t('Next edit ','下一处 ')+(part+1)+' / '+diff.examples.length+' →';
      more.onclick=()=>choose(index,(part+1)%diff.examples.length);
    }
    const box=get('sdkValues');
    box.replaceChildren();
    if(!diff) {
      box.append(el('p',t('This call cannot be compared reliably. Check the stream above.',
        '无法可靠地对比这次调用。请查看上方的日志提示。'),'explain alert'));
      return;
    }
    if(item){
      const path=el('div',undefined,'path'),code=el('code',fit(item.pointer,110));code.title=item.pointer;
      const type={value:t('Changed value','值改变'),added:t('Added','新增'),removed:t('Removed','移除'),type:t('Changed type','类型改变')};
      path.append(code,el('small',type[item.kind]));box.append(path);
    }
    for(const [i,value] of [row.before,row.after].entries()) {
      const span=item?(i?item.right:item.left):api.sample(value.doc,'');
      const other=item?(i?item.left:item.right):null;
      const shown=item?span?.text:value.call.raw;
      const line=el('div',undefined,'valueLine '+(i?'b':'a'));
      const side=i?t('Final input','最终输入'):t('Joined fragments','拼接片段');
      const refs=api.sources(value.call,span);
      line.append(el('span',side,'sdkSide'),diffText(shown,other?.text));
      if (refs.length) {
        const a=refs[0].line,b=refs.at(-1).lastLine;
        const jump=btn(t('Line ','行 ')+a+(b===a?'':' … '+b)+' ↗',
          ()=>source(i,value,span,refs,text,side),'jump');
        jump.id=i?'sdkFinal':'sdkDelta';
        line.append(jump);
      }
      box.append(line);
    }
    if(diff.total>diff.examples.length)box.append(el('p',t('Showing '+diff.examples.length+' of '+diff.total+' edits.',
      '共 '+diff.total+' 处差异，预览 '+diff.examples.length+' 处。'),'small muted'));
    const tip=el('div',undefined,'explain'+(item?.collision?' alert':''));
    if(item?.collision) {
      tip.append(el('b',t('Both convert to the same JavaScript Number','转为 JavaScript Number 后，两者相同')),
        el('code',item.number),
        el('p',t('Possible loss of precision. For identifiers, use a string from the start. The log alone cannot tell which code changed it.',
          '可能丢失精度。对于标识符，建议从一开始就传字符串。仅凭日志无法断定是哪段代码改了值。')));
      if(name==='numbers')tip.append(btn(t('Try string IDs →','改用字符串编号 →'),()=>{load('strings');get('strings').focus();},'textBtn'));
    }else if(item){
      tip.append(el('p',name==='defaults'?t('In this fixture, the schema trims locker and defaults notify to false. Both changes are intentional.',
        '示例中的校验规则会去掉 locker 两端空格，给 notify 填入默认值 false。这两项都是预期变化。'):
        t('Check schema defaults and transformations before deciding whether this change was intended.',
          '判断变化是否符合预期前，请先查看校验规则中的默认值和转换。')));
    }else{
      tip.append(el('p',t('Key order, string escapes and equivalent decimal notation can change without affecting these values.',
        '键顺序、字符串转义、等值数字写法都可以变化，不影响此处的判断。')));
    }
    box.append(tip);
  }
  return {load,render,open:text=>stage('own',text)};
}
