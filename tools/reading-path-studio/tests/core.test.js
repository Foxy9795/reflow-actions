import test from "node:test";
import assert from "node:assert/strict";
import {reorder,suggestColumns,documentBlocks,htmlExport} from "../web/core.js";
const r=(text,bbox=[12,5,20,4],role="p")=>({text,bbox,role});
test("moves precisely one region without mutating the original",()=>{
  const lines=[r("a"),r("b"),r("c")];
  assert.deepEqual(reorder(lines,1,-1).map(r=>r.text),["b","a","c"]);
  assert.deepEqual(lines.map(r=>r.text),["a","b","c"]);
});
test("bounds cannot wrap around",()=>{
  const lines=[r("a")];
  assert.equal(reorder(lines,0,-1),lines);
  assert.equal(reorder(lines,-1,1),lines);
  assert.equal(reorder(lines,0,2),lines);
});
test("reads columns rather than alternating across the gutter",()=>{
  const lines=[r("title",[10,4,80,5]),r("L1",[10,20,30,5]),r("R1",[55,20,20,5]),r("L2",[10,30,29,5]),r("R2",[55,30,16,5])];
  assert.deepEqual(suggestColumns(lines,100).map(x=>x.text),["title","L1","L2","R1","R2"]);
});
test("single column remains top to bottom",()=>{
  assert.deepEqual(suggestColumns([r("bottom",[10,80,80,8]),r("top",[10,20,80,8])],100).map(x=>x.text),["top","bottom"]);
});
test("omits marked lines and joins wrapped paragraphs, never across pages",()=>{
 const d=documentBlocks([{number:1,regions:[r("heading",[],"h2"),r("First"),r("part",[],"join"),r("omit",[],"omit")]},{number:2,regions:[r("new page",[],"join")]}]);
 assert.deepEqual(d.map(x=>x.text),["Page 1","heading","First part","Page 2","new page"]);
});
test("exports headings, scoped table headers and text without interpreting HTML",()=>{
 const result=htmlExport([{number:1,regions:[r("<script>alert(1)</script>",[],"h2"),r("Label | Result",[],"table-head"),r("A & B | 3",[],"table-row")]}],"Scan & guide","en-IN");
 assert.match(result,/<html lang="en-IN">/);
 assert.match(result,/<h2>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/h2>/);
 assert.match(result,/<th scope="col">Label<\/th><th scope="col">Result<\/th>/);
 assert.match(result,/<td>A &amp; B<\/td><td>3<\/td>/);
 assert.doesNotMatch(result,/<script>/);
});
test("rejects unsafe language tag",()=>{
 assert.throws(()=>htmlExport([],"a",'en" onclick="go()'),/language tag/);
});
import {readProject,writeProject} from "../web/checkpoint.js";
const png1="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAA1JREFUGFdjYGBg+A8AAQQBAHAgZQsAAAAASUVORK5CYII=";
const simplePage=()=>({number:1,width:1,height:1,image:png1,regions:[{bbox:[0,0,1,1],confidence:98,text:"edited <literal>",role:"h2"}]});
test("checkpoint keeps edits and explicit order without accepting derived IDs",()=>{
  const p=simplePage();
  p.regions.unshift({...p.regions[0],text:"first",role:"p",id:"<unsafe>"});
  const parsed=readProject(writeProject([p],"Browser review","en-GB"));
  assert.equal(parsed.language,"en-GB");
  assert.deepEqual(parsed.pages[0].regions.map(x=>[x.id,x.text,x.role]),[["1-0","first","p"],["1-1","edited <literal>","h2"]]);
});
test("checkpoint rejects foreign preview URLs, bad bounds, versions and roles",()=>{
 const base={format:"reading-path-studio",version:1,title:"Fixture",language:"en",pages:[simplePage()]};
 const mutate=(f)=>{
   const data=structuredClone(base);f(data);
   assert.throws(()=>readProject(JSON.stringify(data)),/Invalid review checkpoint/);
 };
 mutate(d=>d.pages[0].image="https://unexpected.example/image.png");
 mutate(d=>d.pages[0].image="data:image/svg+xml;base64,AAAA");
 mutate(d=>d.pages[0].regions[0].bbox[2]=2);
 mutate(d=>d.version=2);
 mutate(d=>d.pages[0].regions[0].role="script");
});
