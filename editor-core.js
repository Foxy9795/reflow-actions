'use strict';
(function(root){
  const Core=typeof module==='object'&&module.exports?require('./caption-core.js'):root.CaptionCore;
  function indexOfCue(parsed,line) {
    const index=parsed.cues.findIndex(c=>c.line===line);
    if(index<0) throw new Error('Select a valid cue first.');
    return index;
  }
  function editCue(parsed,line,startRaw,endRaw,text) {
    if(parsed.errors.length) throw new Error('Fix source syntax before editing individual cues.');
    const c=parsed.cues[indexOfCue(parsed,line)];
    const [indent,,arrow,,suffix]=c.parts;
    if(typeof text!=='string' || text.length>Core.MAX_CHARS) throw new Error('Caption text is too large.');
    const payload=text.replace(/\r\n?/g,'\n');
    if(payload && payload.split('\n').some(s=>!s.trim() || s.includes('-->'))) throw new Error('Cue text cannot contain blank lines or the timing arrow.');
    const stamp=/^(?:(?:\d{2,}):)?[0-5]\d:[0-5]\d[,.]\d{3}$/;
    const start=startRaw.trim(), end=endRaw.trim();
    if(!stamp.test(start)||!stamp.test(end)) throw new Error('Use the same timestamp format as the existing cue.');
    const lines=parsed.lines.slice();
    const replaced=indent+start+arrow+end+(suffix||'');
    const moved=start!==c.parts[1]||end!==c.parts[3];
    if(moved&&parsed.format==="vtt"&&parsed.lines.some(l=>/^\s*X-TIMESTAMP-MAP\s*=/i.test(l))) throw new Error("Changing cue timing on this WebVTT stream timestamp map is not supported.");
    if(moved&&parsed.format==='vtt'&&/<(?:(?:\d{2,}):)?[0-5]\d:[0-5]\d\.\d{3}>/.test(c.text)) throw new Error('Timing changes on cues with inline WebVTT timestamps are not supported.');
    const tsLength=c.text?c.text.split('\n').length:0;
    lines.splice(c.timingIndex,tsLength+1,replaced,...(payload?payload.split('\n'):[]));
    const out=lines.join('\n');
    const checked=Core.parse(out);
    if(checked.errors.length||checked.cues.length!==parsed.cues.length) throw new Error('Edit would make the caption file invalid.');
    return out;
  }
  function activeAt(cues,seconds) {
    if(!Number.isFinite(seconds)||seconds<0) return [];
    const ms=seconds*1000;
    return cues.filter(c=>c.start<=ms && c.end>ms);
  }
  function report(parsed,issues) {
    return {schema:1,format:parsed.format,cues:parsed.cues.length,syntaxErrors:parsed.errors.length,findings:issues.map(({code,line,message})=>({code,line,message}))};
  }
  const api={editCue,activeAt,report};
  if(typeof module==='object'&&module.exports) module.exports=api; else root.CaptionEditor=api;
})(globalThis);
