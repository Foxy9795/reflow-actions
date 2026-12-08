'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Core=require('./caption-core.js');
const Editor=require('./editor-core.js');
const input='WEBVTT\n\nNOTE metadata\n\none\n00:01.000 --> 00:02.000 align:start\n<v A>First</v>\nSecond text line\n\n00:02.000 --> 00:03.000\nAnother\n';
test('edit one cue, preserve neighboring cues, settings, ID and metadata',()=>{
  const p=Core.parse(input);
  const updated=Editor.editCue(p,6,'00:00.500','00:01.500','New text');
  assert.equal(updated,input.replace('00:01.000 --> 00:02.000','00:00.500 --> 00:01.500').replace('<v A>First</v>\nSecond text line','New text'));
  assert.equal(p.cues[0].start,1000);
});
test('empty cues can be edited without swallowing neighboring blocks',()=>{
  const p=Core.parse('WEBVTT\n\n00:01.000 --> 00:02.000\n\n00:02.000 --> 00:03.000\nLater');
  const value=Editor.editCue(p,3,'00:01.000','00:02.000','Restored');
  assert.equal(Core.parse(value).cues[0].text,'Restored');
  assert.equal(Core.parse(value).cues[1].text,'Later');
});
test('bad edits error rather than changing the source',()=>{
  const p=Core.parse(input);
  for(const [start,end,text] of [['0','00:02.000','Valid'],['00:02.500','00:02.000','Valid'],['00:01.000','00:02.000','a\n\nb'],['00:01.000','00:02.000','a --> b'],['00:01,000','00:02,000','Valid']])
    assert.throws(()=>Editor.editCue(p,6,start,end,text));
  assert.throws(()=>Editor.editCue(p,80,'00:01.000','00:02.000','Valid'),/valid cue/);
  assert.equal(p.lines.join('\n'),input);
});
test('media-time cue matching uses a half-open range and handles multiple cues',()=>{
  const p=Core.parse(input);
  assert.equal(Editor.activeAt(p.cues,-1).length,0);
  assert.equal(Editor.activeAt(p.cues,1).length,1);
  assert.equal(Editor.activeAt(p.cues,2)[0].text,'Another');
  assert.equal(Editor.activeAt(p.cues,3).length,0);
  const changed=Core.parse(Editor.editCue(p,6,'00:01.000','00:02.500','Overlap'));
  assert.equal(Editor.activeAt(changed.cues,2.1).length,2);
});
test('report omits source caption text and exposes line/code',()=>{
  const p=Core.parse(input.replace('Another','Sensitive review data which goes much too fast.'));
  const report=Editor.report(p,Core.audit(p));
  assert.equal(report.schema,1);
  assert.ok(report.findings.some(x=>x.code==='FAST'&&x.line===10));
  assert.ok(!JSON.stringify(report).includes('Sensitive'));
});
test('mapped VTT and inline cue clocks cannot be moved individually',()=>{
  for(const value of ['WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:10\n\n00:01.000 --> 00:02.000\nWord','WEBVTT\n\n00:01.000 --> 00:02.000\n<00:01.500>Word']){
    const p=Core.parse(value);
    assert.throws(()=>Editor.editCue(p,p.cues[0].line,'00:01.100','00:02.100','Word'),/timestamp/);
  }
});
