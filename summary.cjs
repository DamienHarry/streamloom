#!/usr/bin/env node
'use strict';
// All output is allowlisted counts or fixed text. Never print input or filenames.
const {readFileSync, createReadStream} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');

const usage = 'Usage: node summary.cjs [--check] [capture.sse|-]\n';
async function main(args) {
  if (args.length === 1 && ['--help','-h'].includes(args[0])) {
    process.stdout.write(usage);
    return 0;
  }
  const check = args[0] === '--check';
  if (check) args.shift();
  if (args.length > 1 || (args[0]?.startsWith('-') && args[0] !== '-')) {
    process.stderr.write(usage);
    return 2;
  }
  // Only run the shipped parser, never data from the file or stdin.
  const source = readFileSync(join(__dirname, 'index.html'), 'utf8');
  const core = source.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
  const {LIMIT, inspect, shareSummary} = runInNewContext(core + '\nStreamLoom');
  const stream = !args.length || args[0] === '-' ? process.stdin : createReadStream(args[0]);
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let content = '';
  for await (const chunk of stream) {
    content += decoder.decode(chunk, {stream: true});
    if (content.length > LIMIT) throw Error();
  }
  content += decoder.decode();
  if (content.length > LIMIT || content.includes('\0')) throw Error();
  const result = shareSummary(inspect(content));
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  return check && (!result.reportedCalls || result.diagnostics || result.callLimitHit ||
    result.byStatus.incomplete || result.byStatus.invalid) ? 1 : 0;
}

main(process.argv.slice(2)).then(status => {process.exitCode = status;}, () => {
  process.stderr.write('Unable to read the capture. Use UTF-8 text up to 500,000 characters.\n');
  process.exitCode = 2;
});
