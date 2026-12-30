'use strict';
// Deterministic synthetic captures. No provider connection or credentials.
const fs=require('node:fs'),path=require('node:path');
const sse=(p,event=false)=>(event?'event: '+p.type+'\n':'')+'data: '+JSON.stringify(p)+'\n\n';
const split=raw=>{
  const offset=raw.includes('9007199')?raw.indexOf('9007199')+14:Math.ceil(raw.length/2);
  return [raw.slice(0,offset),raw.slice(offset)];
};
const ids=['9007199254740992','9007199254740993'];
const locker=(n,k,reverse=false)=>['find_parcel',reverse?
  '{"locker":"'+k+'", "order":{"id":'+ids[n]+'}}':
  '{"order":{"id":'+ids[n]+'},"locker":"'+k+'"}'];
const clock=['opening_hours','{"days":[1,2],"store":"Dock 7"}'];
const later=['opening_hours','{"store":"Dock\\u00207","days":[1.0,20e-1]}'];
const parcel=[locker(0,'A14'),locker(1,'B07'),clock];
const moved=[later,locker(0,'B07',true),locker(1,'A14',true)];
const fixed=[later,locker(1,'B07',true),locker(0,'A14',true)];
const studio=odd=>Array.from({length:4},(_,i)=>{
  const a=i>>1,b=i&1,c=a^b^odd;
  return ['find_slot',JSON.stringify({studio:['Pine','Lake'][a],light:['soft','hard'][b],time:['10:00','14:00'][c]})];
});

function chat(calls) {
  const packet=(tools,finish_reason=null)=>sse({id:'demo_chat',object:'chat.completion.chunk',created:0,model:'demo',
    choices:[{index:0,delta:tools?{tool_calls:tools}:{},finish_reason}]});
  let out=packet(calls.map(([name,raw],index)=>({index,id:'demo_'+index,type:'function',
    function:{name,arguments:split(raw)[0]}})));
  for (let i=calls.length-1;i>=0;i--) out+=packet([{index:i,function:{arguments:split(calls[i][1])[1]}}]);
  return out+packet(null,'tool_calls')+'data: [DONE]\n\n';
}

function messages(calls,cut=false) {
  const event=p=>sse(p,true);
  let out=event({type:'message_start',message:{type:'message',id:'msg_demo',role:'assistant',model:'demo',
    content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:0,output_tokens:0}}});
  for(const [index,[name,raw]] of calls.entries()){
    out+=event({type:'content_block_start',index,content_block:{type:'tool_use',id:'example_'+index,name,input:{}}});
    for(const partial_json of split(raw)) {
      out+=event({type:'content_block_delta',index,delta:{type:'input_json_delta',partial_json}});
    }
    out+=event({type:'content_block_stop',index});
  }
  if(cut) return out.slice(0,-1);
  return out+event({type:'message_delta',delta:{stop_reason:'tool_use',stop_sequence:null},usage:{output_tokens:0}})+event({type:'message_stop'});
}

function responses(calls) {
  let sequence_number=0;
  const output=[];
  const event=p=>sse({...p,sequence_number:sequence_number++},true);
  const response=status=>({id:'resp_example',object:'response',created_at:0,status,output});
  let out=event({type:'response.created',response:response('in_progress')});
  for (const [output_index,[name,raw]] of calls.entries()) {
    const item={type:'function_call',id:'fc_'+output_index,call_id:'slot_'+output_index,name,status:'in_progress',arguments:''};
    out+=event({type:'response.output_item.added',output_index,item});
    for (const delta of split(raw)) out+=event({type:'response.function_call_arguments.delta',output_index,item_id:item.id,delta});
    out+=event({type:'response.function_call_arguments.done',output_index,item_id:item.id,arguments:raw,name});
    item.status='completed';
    item.arguments=raw;
    out+=event({type:'response.output_item.done',output_index,item});
    output.push(item);
  }
  return out+event({type:'response.completed',response:response('completed')});
}

const files={'parcel-chat':chat(parcel),'parcel-messages':messages(moved),'parcel-responses':responses(fixed),
  'parcel-cut':messages(fixed,true),'studio-chat':chat(studio(0)),'studio-messages':messages(studio(1))};
// End complete fixtures with a comment after their dispatching blank
// line. This also makes the delimiter visible in editors and Git diffs.
for (const key of Object.keys(files)) if (key!=='parcel-cut') files[key]+=': end of synthetic stream\n';
if(require.main===module) {
  if (process.argv.length>3 || (process.argv.length===3 && process.argv[2]!=='--check')) throw Error('Use --check or no options');
  for (const [name,text] of Object.entries(files)) {
    const file=path.join(__dirname,'..','examples',name+'.sse');
    if (!process.argv[2]) fs.writeFileSync(file,text);
    else if (fs.readFileSync(file,'utf8')!==text) throw Error('Stale example '+name);
  }
}
module.exports={files,messages,chat,responses};
