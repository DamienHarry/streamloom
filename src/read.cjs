'use strict';
const {createReadStream} = require('node:fs');
const {LIMIT} = require('./core.js');

async function read(file) {
  const source=file==='-'?process.stdin:createReadStream(file);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let data='';
  for await (const chunk of source) {
    data+=decoder.decode(chunk,{stream:true});
    if(data.length>LIMIT) throw Error();
  }
  data+=decoder.decode();
  if(data.length>LIMIT||data.includes('\0')) throw Error();
  return data;
}
module.exports=read;
