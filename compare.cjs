#!/usr/bin/env node
'use strict';
// This command deliberately has no "print input" flag. Compare on the local
// machine. A report includes counts and fixed names, never values or paths.
const {createReadStream} = require('node:fs');
const {LIMIT} = require('./src/core.js');
const {compare,check,summary} = require('./src/compare.js');
const help = 'Usage: node compare.cjs [--check] [--ignore-order] <before.sse|-> <after.sse|->\n'+
  'Use - once to read stdin. With --check, a mismatch or an uncertain capture exits 1.\n'+
  'Use --ignore-order only with --check and only when tool order does not matter.\n';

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
async function main(args) {
  if (args.length===1 && ['--help','-h'].includes(args[0])) {process.stdout.write(help);return 0;}
  const flags=args.filter(v=>v.startsWith('-')&&v!=='-');
  const files=args.filter(v=>!flags.includes(v));
  const gate=flags.includes('--check'),ignore=flags.includes('--ignore-order');
  if (files.length!==2 || files.every(v=>v==='-') || new Set(flags).size!==flags.length ||
      flags.some(v=>!['--check','--ignore-order'].includes(v)) || ignore&&!gate) {
    process.stderr.write(help);return 2;
  }
  const pair=compare(await read(files[0]),await read(files[1]));
  process.stdout.write(JSON.stringify(summary(pair),null,2)+'\n');
  return gate && !check(pair,ignore)?1:0;
}
main(process.argv.slice(2)).then(status=>{process.exitCode=status;},()=>{
  process.stderr.write('Unable to compare the captures. Use two UTF-8 texts up to 500,000 code units each.\n');
  process.exitCode=2;
});
