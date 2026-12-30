'use strict';
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, 'src', file), 'utf8').replace(/\r\n/g, '\n');
const files = {CORE:'core.js', CSS:'app.css', INSPECT:'inspect.js',EXACT:'exact.js',CAPTURE:'capture.js',
  COMPARE:'compare.js',HANDOFF:'handoff.js',EXAMPLES:null,SDK:'sdk-view.js',DESK:'desk.js'};
const seen = new Set();
const html = read('index.html').replace(/\{\{([A-Z_]+)\}\}/g, (_,name)=>{
  if (!Object.hasOwn(files,name) || seen.has(name)) throw Error('Bad template slot '+name);
  seen.add(name);
  if (name==='EXAMPLES') {
    const saved = {};
    for (const id of ['parcel-chat','parcel-responses','parcel-messages','parcel-cut','studio-chat','studio-messages','sdk-numbers','sdk-strings','sdk-defaults']) {
      saved[id] = fs.readFileSync(path.join(__dirname,'examples',id+'.sse'),'utf8');
    }
    return JSON.stringify(saved).replace(/</g,'\\u003c');
  }
  const source = read(files[name]).trimEnd();
  if (/<\/(?:script|style)\b/i.test(source)) throw Error('Embedded closing tag');
  return source;
});
if (Object.keys(files).length !== seen.size) throw Error('Template missing one or more slots');
const output = path.join(__dirname, 'index.html');
if (process.argv.length === 2) fs.writeFileSync(output,html);
else if (process.argv.length === 3 && process.argv[2] === '--check') {
  if (fs.readFileSync(output,'utf8').replace(/\r\n/g,'\n')!==html) throw Error('Regenerate index.html with node build.cjs');
} else throw Error('Use node build.cjs [--check]');
