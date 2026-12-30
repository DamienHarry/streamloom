#!/usr/bin/env node
'use strict';
const read=require('./src/read.cjs');
const {audit,summary}=require('./src/handoff.js');
const usage='Usage: node handoff.cjs [--check] <ui-message.sse|->\n'+
  'Audit a single Vercel AI SDK UI message. Use - for stdin.\n'+
  'With --check, changed inputs or incomplete evidence exit 1.\n';
async function main(args) {
  if(args.length===1 && ['--help','-h'].includes(args[0])) {
    process.stdout.write(usage);return 0;
  }
  const flags=args.filter(s=>s.startsWith('-') && s!=='-');
  const files=args.filter(s=>!flags.includes(s));
  if(files.length!==1 || flags.length>1 || flags.some(s=>s!=='--check')) {
    process.stderr.write(usage);return 2;
  }
  const report=audit(await read(files[0]));
  process.stdout.write(JSON.stringify(summary(report),null,2)+'\n');
  return flags.length && report.verdict!=='equal'?1:0;
}
main(process.argv.slice(2)).then(status=>{process.exitCode=status;},()=>{
  process.stderr.write('Unable to read the capture. Use UTF-8 text up to 500,000 code units.\n');
  process.exitCode=2;
});
