'use strict';
// A second pass over already validated, duplicate-free JSON from StreamLoom.
// All node offsets refer to the decoded argument text, never its SSE wrapper.
const LoomExact = (({tokens}) => {
  const MAX_DEPTH = 96, MAX_EXPONENT = 1024;
  const limited = () => {throw new RangeError('Comparison limit');};

  // No floating-point conversion or expansion here. The scale adjustment is
  // at most the input length and BigInt only sees the bounded exponent.
  function decimal(raw) {
    const m = /^(-?)(\d+)(?:\.(\d+))?(?:[Ee]([+-]?\d+))?$/.exec(raw);
    const frac = m[3] || '', exponent = m[4] || '0';
    if (exponent.replace(/^[+-]/,'').length > MAX_EXPONENT) limited();
    const digits = (m[2]+frac).replace(/^0+/,'');
    if (!digits) return '0';
    let length = digits.length;
    while (digits[length-1] === '0') length--;
    const power = BigInt(exponent) + BigInt(digits.length-length-frac.length);
    return m[1]+digits.slice(0,length)+'e'+power;
  }
  function tree(text) {
    const source = tokens(text);
    let rounded = 0;
    function read(head,depth) {
      if (depth > MAX_DEPTH) limited();
      const {word,at,end} = head;
      if (word === '{' || word === '[') {
        const obj = word === '{', stop = obj ? '}' : ']';
        const kids = new Map();
        let next = source.next().value;
        while (next.word !== stop) {
          let key;
          if (obj) {
            key = JSON.parse(next.word);
            source.next(); // colon
            next = source.next().value;
          } else key = String(kids.size);
          kids.set(key, read(next,depth+1));
          next = source.next().value;
          if (next.word === ',') next = source.next().value;
        }
        const keys = Array.from(kids.keys());
        if (obj) keys.sort();
        return {type:obj?'object':'array',at,end:next.end,kids,keys};
      }
      if (word[0] === '"') return {type:'string',at,end,value:JSON.stringify(JSON.parse(word))};
      if (word === 'null' || word === 'true' || word === 'false') return {type:word==='null'?'null':'boolean',at,end,value:word};
      const value = decimal(word), numeric = String(Number(word));
      if (!Number.isFinite(Number(word)) || decimal(numeric) !== value) rounded++;
      return {type:'number',at,end,value,numeric};
    }
    const root = read(source.next().value, 0);
    return {text,root,rounded};
  }

  // Sorted object keys and decoded strings, with type-preserving delimiters.
  // Integers and decimals have one form. Arrays keep their original order.
  function key(doc,useNumber=false) {
    const out = [];
    function encode(node) {
      if (!node.kids) { out.push(useNumber && node.type==='number'?node.numeric:node.value); return; }
      const object = node.type==='object';
      out.push(object?'{':'[');
      for (const k of node.keys) {
        if (object) out.push(JSON.stringify(k),':');
        encode(node.kids.get(k));
        out.push(',');
      }
      out.push(object?'}':']');
    }
    encode(doc.root);
    return out.join('');
  }
  function changes(before,after,limit=100) {
    let total=0, collisions=0;
    const examples=[], trail=[];
    const pointer = () => trail.map(s=>'/'+s.replaceAll('~','~0').replaceAll('/','~1')).join('');
    const span = (doc,item) => !item ? null : {
      at:item.at,end:item.end,type:item.type,text:doc.text.slice(item.at,item.end)
    };
    function walk(a,b) {
      if (a && b && a.type===b.type) {
        if (a.kids) {
          for (const k of a.keys) {
            trail.push(k); walk(a.kids.get(k),b.kids.get(k)); trail.pop();
          }
          for (const k of b.keys) if (!a.kids.has(k)) {
            trail.push(k); walk(null,b.kids.get(k)); trail.pop();
          }
          return;
        }
        if (a.value===b.value) return;
      }
      total++;
      const collision=a?.type==='number' && b?.type==='number' && a.numeric===b.numeric;
      if (collision) collisions++;
      if (examples.length < limit || (limit && collision && collisions===1)) {
        const item={pointer:pointer(),kind:!a?'added':!b?'removed':a.type!==b.type?'type':'value',
          left:span(before,a),right:span(after,b),collision,
          number:collision?a.numeric:null};
        if (examples.length < limit) examples.push(item);
        else examples[limit-1]=item;
      }
    }
    walk(before.root,after.root);
    return {total,collisions,examples};
  }
  return {tree,decimal,key,changes,MAX_DEPTH,MAX_EXPONENT};
})(typeof module !== 'undefined' && module.exports ? require('./core.js') : StreamLoom);
if (typeof module !== 'undefined' && module.exports) module.exports=LoomExact;
