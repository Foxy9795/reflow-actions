'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parse, audit, shift, MAX_CHARS} = require('./caption-core.js');
const srt = '1\n00:00:01,500 --> 00:00:02,999\nFirst cue\n\n2\n00:00:10,000 --> 00:00:12,000\nSecond cue\n';
test('SRT BOM and CRLF, exact shift across a minute', () => {
  const p = parse('\uFEFF' + srt.replace(/\n/g,'\r\n'));
  assert.equal(p.format,'srt');
  assert.equal(p.cues[0].start,1500);
  assert.equal(p.cues[1].line,6);
  assert.equal(shift(p,59001), '1\n00:01:00,501 --> 00:01:02,000\nFirst cue\n\n2\n00:01:09,001 --> 00:01:11,001\nSecond cue\n');
});
test('VTT preserves heading, cue ID, settings, markup and metadata', () => {
  const vtt = 'WEBVTT Sample\n\nNOTE publish note\nmetadata\n\ncue-a\n00:01.100 --> 00:02.200 align:start line:90%\n<v Example>Some text</v>\n';
  const p = parse(vtt);
  assert.equal(p.format,'vtt');
  assert.equal(p.cues.length,1);
  assert.equal(shift(p,50),vtt.replace('00:01.100 --> 00:02.200','00:00:01.150 --> 00:00:02.250'));
});
test('zero shift preserves original timestamp notation', () => {
  const vtt = 'WEBVTT\n\n00:01.100 --> 00:02.200\nKeep me\n';
  assert.equal(shift(parse(vtt),0),vtt);
});
test('blocks unsafe negative, huge or fractional offsets', () => {
  assert.throws(() => shift(parse(srt),-1501),/outside/);
  assert.throws(() => shift(parse(srt),36000000000),/outside/);
  assert.throws(() => shift(parse(srt),0.5),/whole number/);
  assert.match(shift(parse(srt),-1500),/00:00:00,000/);
});
test('blocks mapped and inline VTT timestamps on nonzero shift', () => {
  assert.throws(() => shift(parse('WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:0\n\n00:01.000 --> 00:02.000\nHello\n'),100),/timestamp map/);
  assert.throws(() => shift(parse('WEBVTT\n\n00:01.000 --> 00:02.000\nHi <00:01.500>there\n'),100),/inline timestamps/);
});
test('parse errors block all export including mixed valid-invalid text', () => {
  const p = parse(srt+'\n3\n00:60:00,000 --> 00:61:00,000\nCannot export\n');
  assert.equal(p.errors[0].code,'BAD_RANGE');
  assert.equal(p.cues.length,2);
  assert.throws(()=>shift(p,0),/syntax/);
});
test('bad VTT header separation is a syntax error', () => {
  const p = parse('WEBVTT\n00:01.010 --> 00:02.010\nText\n');
  assert.equal(p.errors[0].code,'HEADER_DELIMITER');
});
test('detects timing-like text swallowing adjacent cue', () => {
  const p = parse('1\n00:00:00,000 --> 00:00:01,000\nOne\n2\n00:00:01,000 --> 00:00:02,000\nTwo\n');
  assert.equal(p.errors[0].code,'MISSING_SEPARATOR');
});
test('nested overlaps do not create a false long gap', () => {
  const p = parse('WEBVTT\n\n00:00.000 --> 00:20.000\nLong\n\n00:01.000 --> 00:02.000\nNested\n\n00:17.000 --> 00:21.000\nTrailing\n');
  const f = audit(p);
  assert.equal(f.filter(x=>x.code==='OVERLAP').length,2);
  assert.equal(f.filter(x=>x.code==='GAP').length,0);
});
test('reports gaps, out of file order, speed, width and emptiness', () => {
  const p = parse('WEBVTT\n\n00:10.000 --> 00:11.000\n<i></i>\n\n00:00.000 --> 00:00.400\nA deliberately fast and long caption that readers have almost no time to finish.');
  const codes = audit(p).map(x=>x.code);
  for (const name of ['EMPTY','GAP','OUT_OF_ORDER','FAST','LONG_LINE','SHORT']) assert.ok(codes.includes(name),name);
});
test('input bounds and empty media files', () => {
  assert.throws(()=>parse(' '.repeat(MAX_CHARS+1)),/2 MiB/);
  assert.throws(()=>parse(' \n'),/Enter/);
  assert.throws(()=>parse('WEBVTT\n\nNOTE notes\n'),/No timed/);
});
