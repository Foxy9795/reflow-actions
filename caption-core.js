'use strict';
(function (root) {
  const MAX_CHARS = 2 * 1024 * 1024;
  const MAX_CUES = 20000;
  const STRIP_TAGS = /<[^>\r\n]*>/g;
  const ENTITY = /&(amp|lt|gt|nbsp|lrm|rlm);/g;
  const entities = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '', rlm: '' };
  function stamp(value, format) {
    const match = (format === 'srt' ? /^(\d{2,}):([0-5]\d):([0-5]\d),(\d{3})$/ : /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/).exec(value);
    if (!match) return null;
    const ms = (((Number(match[1] || 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 + Number(match[4]));
    return Number.isSafeInteger(ms) && ms <= 35999999999 ? ms : null;
  }
  function formatStamp(ms, format) {
    const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60].map(x => String(x).padStart(2, '0'));
    return parts.join(':') + (format === 'srt' ? ',' : '.') + String(ms % 1000).padStart(3, '0');
  }
  function parse(input) {
    if (typeof input !== 'string' || input.length > MAX_CHARS) throw new Error('Use caption text no larger than 2 MiB of text.');
    const lines = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    const first = lines.findIndex(x => x.trim());
    if (first < 0) throw new Error('Enter SRT or WebVTT captions first.');
    const format = /^WEBVTT(?:[ \t].*)?$/.test(lines[first]) ? 'vtt' : 'srt';
    const cues = [], errors = [];
    let index = first;
    if (format === 'vtt') {
      index++;
      while (index < lines.length && lines[index].trim()) {
        if (lines[index].includes('-->')) errors.push({line: index + 1, code: 'HEADER_DELIMITER', message: 'Add a blank line after the WEBVTT header before cue data.'});
        index++;
      }
    }
    for (; index < lines.length;) {
      if (!lines[index].trim()) { index++; continue; }
      const blockStart = index++;
      while (index < lines.length && lines[index].trim()) index++;
      if (format === 'vtt' && /^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(lines[blockStart]) && !lines[blockStart].includes('-->')) continue;
      const ti = lines[blockStart].includes('-->') ? blockStart : blockStart + 1;
      const lineNumber = ti < index ? ti + 1 : blockStart + 1;
      const match = ti < index && /^([ \t]*)(\S+)([ \t]+-->[ \t]+)(\S+)([ \t].*)?$/.exec(lines[ti]);
      if (!match || (format === 'srt' && match[5] && match[5].trim())) { errors.push({line: lineNumber, code: 'BAD_TIMING', message: 'Use a valid start --> end timestamp. Separate each cue with a blank line.'}); continue; }
      const start = stamp(match[2], format), end = stamp(match[4], format);
      if (start === null || end === null || end <= start) { errors.push({line: lineNumber, code:'BAD_RANGE', message:'Fix the timestamp: the end must be later than the start.'}); continue; }
      const content = lines.slice(ti + 1, index);
      if (content.some(x => x.includes('-->'))) { errors.push({line: lineNumber, code: 'MISSING_SEPARATOR', message: 'Possible cue boundary inside cue text. Add a blank line between cues.'}); continue; }
      if (cues.length >= MAX_CUES) throw new Error('Use a file with no more than 20,000 captions.');
      cues.push({line: lineNumber, start, end, text: content.join('\n'), timingIndex: ti, parts: match.slice(1)});
    }
    if (!cues.length && !errors.length) throw new Error('No timed cues found.');
    return {format, lines, cues, errors};
  }
  function visible(s) { return s.replace(STRIP_TAGS, '').replace(ENTITY, (_, entity) => entities[entity]); }
  function length(s) { return Array.from(s).length; }
  function audit(parsed, options) {
    const thresholds = Object.assign({cps:20, width:42, minimum:1000, gap:7000}, options);
    const result = parsed.errors.slice();
    function add(cue, code, message) { result.push({line:cue.line, code, message}); }
    for (let i = 0; i < parsed.cues.length; i++) {
      const c = parsed.cues[i];
      const lines = visible(c.text).split('\n').map(t => t.trim());
      const size = length(lines.join(' ').replace(/\s+/g, ' ').trim());
      const duration = c.end - c.start;
      const cps = size * 1000 / duration;
      if (cps > thresholds.cps) add(c, 'FAST', cps.toFixed(1) + ' characters/sec; split the cue, shorten wording carefully, or keep it on screen longer.');
      if (lines.some(l => length(l) > thresholds.width)) add(c, 'LONG_LINE', 'Line exceeds ' + thresholds.width + ' characters; review balanced line breaks.');
      if (lines.length > 2) add(c, 'MANY_LINES', 'More than two text lines; consider splitting the cue.');
      if (!size) add(c, 'EMPTY', 'No readable text found; check that the caption is intentional.');
      if (duration < thresholds.minimum) add(c, 'SHORT', 'Shown for ' + duration + ' ms; give readers more time if the audio allows.');
      if (i && c.start < parsed.cues[i - 1].start) add(c, 'OUT_OF_ORDER', 'Starts before the preceding cue. Check cue order.');
    }
    const sorted = parsed.cues.slice().sort((a,b) => a.start - b.start || a.line - b.line);
    let active;
    for (const c of sorted) {
      if (active) {
        if (c.start < active.end) add(c, 'OVERLAP', 'Overlaps cue at line ' + active.line + ' by ' + Math.min(c.end-c.start, active.end-c.start) + ' ms. Check simultaneous speakers and positioning.');
        else if (c.start - active.end >= thresholds.gap) add(c, 'GAP', ((c.start-active.end)/1000).toFixed(1) + ' seconds without captions. Check against the audio; silence may be intentional.');
      }
      if (!active || c.end > active.end) active = c;
    }
    return result.sort((a,b) => a.line-b.line || a.code.localeCompare(b.code));
  }
  function shift(parsed, offset) {
    if (parsed.errors.length || !parsed.cues.length) throw new Error('Fix the caption syntax before exporting.');
    if (!Number.isSafeInteger(offset)) throw new Error('Offset must be a whole number of milliseconds.');
    if (offset && parsed.format === 'vtt' && parsed.lines.some(l => /^\s*X-TIMESTAMP-MAP\s*=/i.test(l))) throw new Error('Shifting a WebVTT stream timestamp map is not supported.');
    if (offset && parsed.format === 'vtt' && parsed.cues.some(c=> /<(?:(?:\d{2,}):)?[0-5]\d:[0-5]\d\.\d{3}>/.test(c.text))) throw new Error('Shifting WebVTT with inline timestamps is not supported.');
    const lines = parsed.lines.slice();
    for (const c of parsed.cues) {
      const a = c.start + offset, b = c.end + offset;
      if (a < 0 || b > 35999999999 || !Number.isSafeInteger(a) || !Number.isSafeInteger(b)) throw new Error('Offset moves at least one cue outside the supported timeline. No changes were made.');
      const [indent, , arrow, , suffix] = c.parts;
      if (offset) lines[c.timingIndex] = indent + formatStamp(a, parsed.format) + arrow + formatStamp(b, parsed.format) + (suffix || '');
    }
    return lines.join('\n');
  }
  const api = {parse, audit, shift, MAX_CHARS};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CaptionCore = api;
})(globalThis);
