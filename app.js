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
}
source.addEventListener('input', () => { loadTicket++; invalidateSource(); });
offsetInput.addEventListener('input', () => invalidateShift('Preview the new offset before downloading.'));
byId('sample').addEventListener('click', () => {
  loadTicket++;
  source.value = practice;
  byId('file').value = '';
  invalidateSource();
  analyze();
});
byId('file').addEventListener('change', async e => {
  const file = e.target.files[0];
  const ticket = ++loadTicket;
  if (!file) return;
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
  invalidateSource();
  try {
    parsed = CaptionCore.parse(source.value);
    const problems = CaptionCore.audit(parsed);
    const format = parsed.format === 'srt' ? 'SRT' : 'WebVTT';
    report.textContent = format + ': ' + parsed.cues.length + ' timed cues, ' + parsed.errors.length + ' syntax errors, and ' + (problems.length - parsed.errors.length) + ' review flags.' + (problems.length > 120 ? ' Showing the first 120 findings.' : '');
    for (const issue of problems.slice(0,120)) {
      const li = document.createElement('li');
      const label = document.createElement('strong');
      label.textContent = 'Line ' + issue.line + ': ';
      li.append(label, issue.message);
      result.append(li);
    }
    if (!problems.length) {
      const li = document.createElement('li');
      li.textContent = 'No flags from these checks. Review against the original media.';
      result.append(li);
    }
    preview.disabled = !!parsed.errors.length;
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
