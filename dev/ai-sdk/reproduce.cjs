'use strict';
// Only the reproduction uses these packages. No model account or API key.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {streamText,tool,jsonSchema} = require('ai');
const {MockLanguageModelV3,convertArrayToReadableStream} = require('ai/test');
const {z} = require('zod');

async function emit(inputs,mode) {
  const chunks=[{type:'stream-start',warnings:[]}];
  for (const [i,input] of inputs.entries()) {
    const id='box'+i, toolName='find_parcel';
    // Split the last digits across packets. Preserve the spelling in both
    // the streamed chunks and the model's final tool call.
    const at=input.indexOf('099')>=0 ? input.indexOf('099')+1 : Math.ceil(input.length/2);
    chunks.push({type:'tool-input-start',id,toolName},
      {type:'tool-input-delta',id,delta:input.slice(0,at)},
      {type:'tool-input-delta',id,delta:input.slice(at)},
      {type:'tool-input-end',id},
      {type:'tool-call',toolCallId:id,toolName,input});
  }
  chunks.push({type:'finish',finishReason:{unified:'tool-calls',raw:'tool_calls'},
    usage:{inputTokens:{total:0},outputTokens:{total:0}}});
  const model=new MockLanguageModelV3({doStream:{stream:convertArrayToReadableStream(chunks)}});
  const inputSchema=mode==='defaults'
    ? z.object({locker:z.string().trim(),id:z.number(),notify:z.boolean().default(false)})
    : jsonSchema({type:'object',properties:{
        id:{type:mode==='strings'?'string':'number'},locker:{type:'string'}
      },required:['id','locker']});
  const errors=[];
  const data=streamText({model,prompt:'Synthetic local test',maxRetries:0,
    tools:{find_parcel:tool({inputSchema})},onError:({error})=>errors.push(error)});
  const text=await data.toUIMessageStreamResponse().text();
  if (errors.length) throw errors[0];
  return text;
}

async function main() {
  const args=process.argv.slice(2);
  if (args.length && !(args.length===1 && args[0]==='--check')) throw Error('Use node reproduce.cjs [--check]');
  const numbers=['{"locker":"A14", "id":9007199254740992}','{"locker":"B07", "id":9007199254740993}'];
  const strings=numbers.map(s=>s.replace(/\d{16}/,'"$&"'));
  const defaults=['{"locker":" A14 ", "id":425}','{"locker":"B07", "id":426,"notify":true}'];
  for (const [mode,inputs] of Object.entries({numbers,strings,defaults})) {
    const text=await emit(inputs,mode);
    assert(text.endsWith('data: [DONE]\n\n'));
    assert.equal((text.match(/"tool-input-available"/g)||[]).length,inputs.length);
    const file=path.join(__dirname,'..','..','examples','sdk-'+mode+'.sse');
    if (args.length) assert.equal(fs.readFileSync(file,'utf8'),text,mode+' stream differs');
    else fs.writeFileSync(file,text);
    console.log(mode,Buffer.byteLength(text),'bytes',args.length?'matched':'written');
  }
}
module.exports={emit};
if (require.main===module) main().catch(error=>{console.error(error);process.exitCode=1;});
