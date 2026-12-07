'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const edge = process.argv[2];
if (!edge) { console.error('Usage: node browser-smoke.cjs <path to Edge or Chrome>'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'caption-smoke-'));
const browserTest = function() {
  const id = name => document.getElementById(name);
  const ok = (test, label) => { if (!test) throw new Error(label); };
  const check = async () => {
    try {
      id('sample').click();
      ok(id('report').textContent.includes('3 timed cues'),'example loads');
      ok(id('issues').textContent.includes('Overlaps'), 'overlap rendered');
      ok(id('issues').textContent.includes('without captions'), 'gap rendered');
      id('offset').value = '-2000';
      id('preview').click();
      ok(id('download').disabled && id('shift-status').textContent.includes('outside'), 'negative shift refusal');
      id('offset').value = '750';
      id('preview').click();
      ok(!id('download').disabled && id('shift-table').textContent.includes('00:00:01,750'), 'preview');
      const original = URL.createObjectURL;
      let output;
      URL.createObjectURL = blob => { output = blob; return original.call(URL,blob); };
      const activated = [];
      HTMLAnchorElement.prototype.click = function(){ activated.push(this.download); };
      id('download').click();
      ok(activated[0] === 'reviewed-captions.srt', 'correct downloaded name');
      ok((await output.text()).includes('00:00:01,750 --> 00:00:02,450'), 'correct exported data');
      const transfer = new DataTransfer();
      transfer.items.add(new File(['WEBVTT\n\n00:00.000 --> 00:02.000\nA <script>demo</script>\n'],'sample.vtt'));
      id('file').files = transfer.files;
      id('file').dispatchEvent(new Event('change'));
      for (let i=0; i<30 && !id('report').textContent.includes('WebVTT'); i++) await new Promise(r=>setTimeout(r,10));
      ok(id('report').textContent.includes('WebVTT: 1 timed cues'), 'local file upload');
      ok(id('download').disabled, 'file upload invalidates prior output');
      id('source').value = 'WEBVTT\n\nbad --> wrong\nBroken';
      id('source').dispatchEvent(new Event('input'));
      id('audit').click();
      ok(id('preview').disabled && id('report').textContent.includes('1 syntax errors'), 'invalid parsing blocks export');
      ok(document.documentElement.scrollWidth <= window.innerWidth, 'narrow layout fits viewport');
      document.body.setAttribute('data-smoke','pass');
    } catch (error) { document.body.setAttribute('data-smoke',error.message); }
  };
  window.addEventListener('load',check);
};
try {
  for (const file of ['app.js','caption-core.js','style.css']) fs.copyFileSync(path.join(__dirname,file),path.join(tmp,file));
  fs.writeFileSync(path.join(tmp,'harness.js'),'('+browserTest.toString()+')()');
  const source = fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
  fs.writeFileSync(path.join(tmp,'index.html'),source.replace('</head>','<script src="harness.js" defer></script></head>'));
  const result = spawnSync(edge,['--headless=new','--disable-gpu','--disable-extensions','--no-first-run','--disable-background-networking','--user-data-dir='+path.join(tmp,'profile'),'--window-size=480,760','--virtual-time-budget=1800','--dump-dom',pathToFileURL(path.join(tmp,'index.html')).href],{windowsHide:true,encoding:'utf8',timeout:35000});
  const marker = /data-smoke="([^"]+)"/.exec(result.stdout || '');
  if (result.status !== 0 || marker?.[1] !== 'pass') throw new Error('Browser test failed: ' + (marker?.[1] || result.error || (result.stderr || '').slice(0,500)));
  console.log('Browser smoke passed on a local file: sample, findings, unsafe shift, preview, export bytes, upload, syntax gate, narrow layout.');
} finally {
  try { fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3,retryDelay:100}); } catch {}
}
