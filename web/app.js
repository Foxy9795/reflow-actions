import {reorder,suggestColumns,documentBlocks,htmlExport} from "./core.js";
import {readProject,writeProject,MAX_PROJECT_BYTES} from "./checkpoint.js";
const el=id=>document.getElementById(id);
const status=message=>{el("status").textContent=message;};
let pages=[],current=0,selected=null,undo=[];
const page=()=>pages[current];
const locate=()=>page()?.regions.findIndex(r=>r.id===selected)??-1;
const controls=["scan","demo","pdf","ocr-language","reopen"];
function snapshot() {
  undo.push({current,selected,regions:page().regions.map(r=>({...r}))});
  if(undo.length>60)undo.shift();
}
function render({focus=false,selectionOnly=false}={}){
  if(!page())return;
  const p=page(), idx=locate();
  const row=p.regions[idx];
  el("workbench").hidden=false;
  el("undo").disabled=undo.length===0;
  el("suggest").disabled=p.regions.length<2;
  el("page").value=String(current);
  el("page-image").src=p.image;
  el("page-image").alt=`Scan of page ${p.number}. The editable text is listed in the sequence panel.`;
  el("lines").replaceChildren();
  el("overlay").replaceChildren();
  for(const [i,r] of p.regions.entries()){
    const li=document.createElement("li");
    const button=document.createElement("button");
    button.type="button";
    button.className="row";
    button.id="select-"+r.id;
    button.setAttribute("aria-pressed",String(r.id===selected));
    const marker=document.createElement("span");
    marker.className="marker";
    marker.textContent=i+1;
    const content=document.createElement("span");
    content.textContent=r.text||"(empty)";
    const meta=document.createElement("small");
    meta.textContent=r.role==="omit"?"Omitted":r.confidence<80?`Review · ${r.confidence}%`:r.role==="p"?"":r.role;
    button.append(marker,content,meta);
    button.addEventListener("click",()=>{selected=r.id;render({focus:true,selectionOnly:true});});
    button.addEventListener("keydown",e=>{
      if(e.altKey&&["ArrowUp","ArrowDown"].includes(e.key)){
        e.preventDefault();selected=r.id;move(e.key==="ArrowUp"?-1:1,true);
      }
    });
    li.append(button);
    el("lines").append(li);
    const rect=document.createElement("div");
    rect.className="rect"+(r.id===selected?" chosen":"");
    const [x,y,w,h]=r.bbox;
    Object.assign(rect.style,{left:x/p.width*100+"%",top:y/p.height*100+"%",width:w/p.width*100+"%",height:h/p.height*100+"%"});
    const pin=document.createElement("span");
    pin.textContent=i+1;
    rect.append(pin);
    rect.addEventListener("click",()=>{selected=r.id;render({focus:true,selectionOnly:true});});
    el("overlay").append(rect);
  }
  el("selection").textContent=row?`Page ${p.number}, line ${idx+1} · OCR confidence ${row.confidence}%`:"No lines detected on this page.";
  el("line-text").value=row?.text??"";
  el("role").value=row?.role??"p";
  el("line-text").disabled=el("role").disabled=el("save").disabled=!row;
  el("up").disabled=idx<=0;
  el("down").disabled=idx<0||idx===p.regions.length-1;
  if (!selectionOnly&&!el("output-panel").hidden)updatePreview();
  if(focus&&row)el("select-"+row.id)?.focus();
}
function move(direction,focus=false) {
  const idx=locate();
  const result=reorder(page().regions,idx,direction);
  if(result===page().regions)return;
  snapshot();
  page().regions=result;
  render({focus});
  status(`Moved the line to position ${idx+direction+1} on page ${page().number}.`);
}
function updatePreview(){
  const h=document.createElement("h1");
  h.textContent=el("doc-title").value.trim()||"Reviewed scan";
  el("output").replaceChildren(h);
  for(const r of documentBlocks(pages)){
    const b=document.createElement(r.tag);
    if(r.tag==="table"){
      const body=b.createTBody();
      for(const row of r.rows){
        const tr=body.insertRow();
        for(const value of row.cells){
          const cell=document.createElement(row.heading?"th":"td");
          if(row.heading)cell.scope="col";
          cell.textContent=value;tr.append(cell);
        }
      }
    } else b.textContent=r.text;
    el("output").append(b);
  }
}
function openProject(doc){
  pages=doc.pages;undo=[];current=0;selected=page().regions[0]?.id;
  el("doc-title").value=doc.title;
  el("doc-lang").value=doc.language;
  const sel=el("page");sel.replaceChildren();
  pages.forEach((p,i)=>{
    const option=document.createElement("option");
    option.value=String(i);option.textContent="Page "+p.number;sel.append(option);
  });
  el("output-panel").hidden=true;
  render();el("work-title").focus();
}
el("reopen").addEventListener("change", async e=>{
  const file=e.currentTarget.files[0];
  e.currentTarget.value="";
  if(!file)return;
  if(file.size>MAX_PROJECT_BYTES){status("Review checkpoint exceeds the 64 MiB limit.");return;}
  for(const id of controls)el(id).disabled=true;
  try{
    const doc=readProject(await file.text());
    openProject(doc);
    status("Review checkpoint reopened. Edited text and reading order restored.");
  }catch(error){status(error.message||"Could not reopen that checkpoint.");}
  finally{for(const id of controls)el(id).disabled=false;}
});
async function load(demo=false){
  const file=el("pdf").files[0];
  if(!demo&&!file){status("Choose a PDF first, or try the field guide.");el("pdf").focus();return;}
  for(const id of controls)el(id).disabled=true;
  status("Reading the scan on your computer. This can take a moment.");
  try{
    let source=file;
    if(demo){
      const demoResponse=await fetch("/demo.pdf");
      if(!demoResponse.ok)throw new Error("The practice PDF is unavailable.");
      source=await demoResponse.blob();
    }
    const response=await fetch("/api/ocr",{method:"POST",headers:{"Content-Type":"application/pdf","X-OCR-Language":demo?"eng":el("ocr-language").value.trim()},body:source});
    const body=await response.json();
    if(!response.ok)throw new Error(body.error||"Unable to read this scan.");
    openProject({
      pages:body.pages.map(p=>({...p,regions:p.regions.map((r,i)=>({...r,id:p.number+"-"+i,role:"p"}))})),
      title:demo?"River Field Notes":file.name.replace(/\.pdf$/i,"").slice(0,200),
      language:"en",
    });
    const n=pages.reduce((count,p)=>count+p.regions.length,0);
    status(n?`Found ${n} lines across ${pages.length} page(s). Review the order before exporting.`:"No readable lines detected. Try a clearer scan or another OCR language.");
  } catch(error){status(error.message||"OCR failed.");}
  finally{for(const id of controls)el(id).disabled=false;}
}
el("importer").addEventListener("submit",e=>{e.preventDefault();load();});
el("demo").addEventListener("click",()=>load(true));
el("page").addEventListener("change",()=>{current=+el("page").value;selected=page().regions[0]?.id;render();});
el("up").addEventListener("click",()=>move(-1,true));
el("down").addEventListener("click",()=>move(1,true));
el("save").addEventListener("click",()=>{
  const r=page().regions[locate()];if(!r)return;
  snapshot();r.text=el("line-text").value;r.role=el("role").value;render();status("Line updated. Review the HTML preview before exporting.");
});
el("suggest").addEventListener("click",()=>{
  snapshot();page().regions=suggestColumns(page().regions,page().width);render();status("Suggested reading order applied to this page. Check the result; Undo restores the prior order.");
});
el("undo").addEventListener("click",()=>{
  const change=undo.pop();if(!change)return;
  ({current,selected}=change);page().regions=change.regions;render();status("Last change undone.");
});
el("audit").addEventListener("click",()=>{
  updatePreview();el("output-panel").hidden=false;el("output-title").focus();
});
el("doc-title").addEventListener("input",()=>{if(!el("output-panel").hidden)updatePreview();});
function download(data, mime, name){
  const url=URL.createObjectURL(new Blob([data],{type:mime}));
  const a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
el("export").addEventListener("click",()=>{
  try {
    download(htmlExport(pages,el("doc-title").value,el("doc-lang").value.trim()),"text/html;charset=utf-8","reviewed-scan.html");
    status("Reviewed HTML download started.");
  }catch(e){status(e.message);el("doc-lang").focus();}
});
el("checkpoint").addEventListener("click",()=>{
  try{
    download(writeProject(pages,el("doc-title").value,el("doc-lang").value.trim()),"application/json;charset=utf-8","reading-path-review.json");
    status("Checkpoint download started. It contains the preview pages and edits from this document.");
  }catch(e){status(e.message);}
});
