'use strict';
const byId = id => document.getElementById(id);
const source = byId('source');
const report = byId('report');
const status = byId('shift-status');
const preview = byId('preview');
const download = byId('download');
const result = byId('issues');
const table = byId('shift-table');
const offsetInput = byId('offset');
let parsed = null, ready = null, loadTicket = 0;
const practice = '1\n00:00:01,000 --> 00:00:01,700\nWelcome to the first evening showing of our community documentary.\n\n2\n00:00:01,600 --> 00:00:04,000\n<i>[Applause]</i>\n\n3\n00:00:13,000 --> 00:00:15,500\nThe film begins.\n';
function invalidateShift(message) {
  ready = null;
  table.textContent = '';
  table.hidden = true;
  download.disabled = true;
  status.textContent = message || '';
}
function invalidateSource(message) {
  parsed = null;
  preview.disabled = true;
  invalidateShift();
  result.replaceChildren();
  report.textContent = message || 'Caption text changed. Analyze again to update the report.';
  refreshStudio();
}
source.addEventListener('input', () => { loadTicket++; clearEditorHistory(); invalidateSource(); });
offsetInput.addEventListener('input', () => invalidateShift('Preview the new offset before downloading.'));
byId('sample').addEventListener('click', () => {
  loadTicket++;
  clearEditorHistory();
  source.value = practice;
  byId('file').value = '';
  invalidateSource();
  analyze();
});
byId('file').addEventListener('change', async e => {
  const file = e.target.files[0];
  const ticket = ++loadTicket;
  if (!file) return;
  clearEditorHistory();
  if (file.size > CaptionCore.MAX_CHARS) { invalidateSource('The file exceeds the 2 MiB limit.'); return; }
  invalidateSource('Reading caption file locally...');
  try {
    const content = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer());
    if (ticket !== loadTicket) return;
    source.value = content;
    analyze();
  } catch {
    if (ticket === loadTicket) invalidateSource('Could not load this file as UTF-8. Convert it to UTF-8 or paste the text instead.');
  }
});
function analyze() {
  const retainedSelection=selectedLine;
  invalidateSource();
  try {
    parsed = CaptionCore.parse(source.value);
    const problems = CaptionCore.audit(parsed);
    const format = parsed.format === 'srt' ? 'SRT' : 'WebVTT';
    report.textContent = format + ': ' + parsed.cues.length + ' timed cues, ' + parsed.errors.length + ' syntax errors, and ' + (problems.length - parsed.errors.length) + ' review flags.' + (problems.length > 120 ? ' Showing the first 120 findings.' : '');
    preview.disabled = !!parsed.errors.length;
    selectedLine=retainedSelection; refreshStudio();
  } catch (e) { report.textContent = e.message; }
}
byId('audit').addEventListener('click', analyze);
preview.addEventListener('click', () => {
  invalidateShift();
  if (!parsed) return;
  const raw = offsetInput.value.trim();
  if (!/^[+-]?\d+$/.test(raw)) { status.textContent = 'Enter a whole number of milliseconds.'; return; }
  const offset = Number(raw);
  try {
    ready = CaptionCore.shift(parsed, offset);
    const after = ready.split('\n');
    table.textContent = parsed.cues.slice(0,5).map(c => 'Line ' + c.line + '\nBefore: ' + parsed.lines[c.timingIndex] + '\nAfter:  ' + after[c.timingIndex]).join('\n\n');
    table.hidden = false;
    status.textContent = 'Previewing the first ' + Math.min(5, parsed.cues.length) + ' cues. Download will include all ' + parsed.cues.length + ' cues with an offset of ' + offset + ' ms.';
    download.disabled = false;
  } catch (e) { status.textContent = e.message; }
});
download.addEventListener('click', () => {
  if (ready === null || !parsed) return;
  const blob = new Blob([ready], {type: parsed.format === 'vtt' ? 'text/vtt;charset=utf-8' : 'application/x-subrip'});
  const link = document.createElement('a');
  link.download = 'reviewed-captions.' + parsed.format;
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
  status.textContent = 'Download requested. Your original file was not changed.';
});


const ui=(name)=>document.getElementById(name);
const undo = [];
const editorStart = ui('cue-start'), editorEnd = ui('cue-end'), editorText = ui('cue-text'), cueLine = ui('cue-line');
const media = ui('media'), monitor = ui('monitor'), reviewNote = ui('review-note');
const issueGroups = {
  syntax:new Set(['HEADER_DELIMITER','BAD_TIMING','BAD_RANGE','MISSING_SEPARATOR']),
  timing:new Set(['OUT_OF_ORDER','SHORT','OVERLAP','GAP']),
  reading:new Set(['FAST','LONG_LINE','MANY_LINES','EMPTY'])
};
let findings=[], mediaURL=null, selectedLine=null;
function refreshMonitor(){
  const visible=parsed?CaptionEditor.activeAt(parsed.cues,media.currentTime):[];
  monitor.textContent=visible.map(c=>c.text.replace(/<[^>\r\n]*>/g,'')).join('\n')||'No caption at this position.';
}
for(const event of ['timeupdate','seeked','loadedmetadata','emptied']) media.addEventListener(event,refreshMonitor);
ui('media-file').addEventListener('change',e=>{
  const file=e.target.files[0]; if(!file)return;
  media.pause();
  if(mediaURL)URL.revokeObjectURL(mediaURL);
  mediaURL=URL.createObjectURL(file);
  media.src=mediaURL;
  reviewNote.textContent='Media loaded locally. Select a cue and choose Seek to cue.';
});
media.addEventListener('error',()=>{ reviewNote.textContent='This browser could not play the selected format. Try a supported local audio or video file.'; });
window.addEventListener('pagehide',()=>{if(mediaURL)URL.revokeObjectURL(mediaURL);});
function selectCue(line){
  const c=parsed?.cues.find(x=>x.line===line);
  selectedLine=c?line:null;
  const editable=!!c&&!parsed.errors.length;
  for(const node of [editorStart,editorEnd,editorText,ui('apply-edit')]) node.disabled=!editable;
  ui('seek-cue').disabled=!c;
  ui('selected-caption').textContent=c?'Editing cue at line '+c.line:'No cue selected.';
  editorStart.value=c?.parts[1]||''; editorEnd.value=c?.parts[3]||''; editorText.value=c?.text||'';
  if(c) cueLine.value=String(line);
}
function renderFindings(){
  if(!parsed)return;
  const filter=ui('issue-filter').value;
  const visible=filter==='all'?findings:findings.filter(f=>issueGroups[filter]?.has(f.code));
  result.replaceChildren();
  ui('finding-count').textContent=visible.length+' findings match this filter.'+(visible.length>120?' Showing the first 120.':'');
  for(const finding of visible.slice(0,120)){
    const li=document.createElement('li'), tag=document.createElement('strong');
    tag.textContent='Line '+finding.line+': ';
    li.append(tag,finding.message);
    if(parsed.cues.some(c=>c.line===finding.line)){
      const button=document.createElement('button');
      button.type='button';button.className='inline secondary';button.textContent='Review cue';
      button.setAttribute('aria-label','Review cue at line '+finding.line);
      button.addEventListener('click',()=>{
        selectCue(finding.line); ui('cue-line').focus();
      });
      li.append(' ',button);
    }
    result.append(li);
  }
  if(!visible.length){
    const li=document.createElement('li');li.textContent='No findings in this view. Check captions against the original media.';result.append(li);
  }
}
function refreshStudio(){
  findings=parsed?CaptionCore.audit(parsed):[];
  cueLine.replaceChildren(new Option('Choose a cue',''));
  for(const c of parsed?.cues||[]) cueLine.append(new Option('Line '+c.line+' | '+c.parts[1]+' | '+c.text.split('\n')[0].slice(0,60),c.line));
  cueLine.disabled=!parsed?.cues.length;
  ui('report-export').disabled=!parsed;
  ui('issue-filter').disabled=!parsed;
  if(parsed) renderFindings(); else ui('finding-count').textContent='';
  selectCue(selectedLine);
  ui('undo-edit').disabled=!undo.length;
  refreshMonitor();
}
cueLine.addEventListener('change',()=>selectCue(Number(cueLine.value)));
ui('issue-filter').addEventListener('change',renderFindings);
ui('seek-cue').addEventListener('click',()=>{
  if(!mediaURL||media.readyState===0){reviewNote.textContent='Open playable local media first.';return;}
  const c=parsed?.cues.find(x=>x.line===selectedLine); if(!c)return;
  if(Number.isFinite(media.duration)&&c.start/1000>=media.duration){reviewNote.textContent='Cue starts after this media ends.';return;}
  media.currentTime=c.start/1000;
  reviewNote.textContent='Seeked to '+c.parts[1]+'.';
});
function setEdited(next){
  if(source.value===next){reviewNote.textContent='No change applied.';return;}
  undo.push({source:source.value,line:selectedLine});
  if(undo.length>10)undo.shift();
  while(undo.length>1&&undo.reduce((n,x)=>n+x.source.length,0)>4*CaptionCore.MAX_CHARS)undo.shift();
  source.value=next;analyze();
  reviewNote.textContent='Cue updated in this tab. Preview and download to save your work.';
}
ui('apply-edit').addEventListener('click',()=>{
  try{setEdited(CaptionEditor.editCue(parsed,selectedLine,editorStart.value,editorEnd.value,editorText.value));}
  catch(e){reviewNote.textContent=e.message;}
});
ui('undo-edit').addEventListener('click',()=>{
  const prev=undo.pop();if(!prev)return;
  source.value=prev.source;selectedLine=prev.line;analyze();
  reviewNote.textContent='Restored captions before the last cue edit.';
});
function clearEditorHistory() { undo.length=0; selectedLine=null; reviewNote.textContent=''; }
ui('report-export').addEventListener('click',()=>{
  if(!parsed)return;
  const data=JSON.stringify(CaptionEditor.report(parsed,findings),null,2)+'\n';
  const ref=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const a=document.createElement('a');a.href=ref;a.download='caption-audit.json';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(ref),3000);
});
refreshStudio();
