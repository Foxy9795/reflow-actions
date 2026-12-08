import { ALLOWED } from "./core.js";
export const MAX_PROJECT_BYTES = 64*1024*1024;
const MAX_PREVIEWS = 32*1024*1024;
const PREFIX = "data:image/png;base64,";
function fail(reason){throw new Error("Invalid review checkpoint: "+reason+".");}
function pngDimensions(image) {
  if (typeof image!=="string" || !image.startsWith(PREFIX) || image.length<PREFIX.length+32) fail("expected inline PNG");
  const payload=image.slice(PREFIX.length);
  if(payload.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(payload))fail("invalid PNG coding");
  let b;
  try {b=Uint8Array.from(atob(payload.slice(0,32)),c=>c.charCodeAt(0));}
  catch {fail("invalid PNG encoding");}
  if (b.slice(0,16).join(",")!=="137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82")fail("invalid PNG header");
  const view=new DataView(b.buffer);
  return [view.getUint32(16),view.getUint32(20),payload.length*3/4];
}
export function readProject(raw) {
  if(typeof raw!=="string"||raw.length>MAX_PROJECT_BYTES)fail("file exceeds 64 MiB");
  let doc;
  try{doc=JSON.parse(raw);}catch{fail("cannot read JSON");}
  if(!doc||doc.format!=="reading-path-studio"||doc.version!==1)fail("unsupported format or version");
  if(typeof doc.title!=="string"||doc.title.length>200||typeof doc.language!=="string"||doc.language.length>40)fail("bad document properties");
  if(!Array.isArray(doc.pages)||doc.pages.length<1||doc.pages.length>8)fail("expected 1–8 pages");
  let previewBytes=0;
  const pages=doc.pages.map((p,i)=>{
    if(!p||p.number!==i+1||!Number.isInteger(p.width)||!Number.isInteger(p.height)||Math.min(p.width,p.height)<1||Math.max(p.width,p.height)>2200)fail("bad page dimensions or order");
    const [w,h,bytes]=pngDimensions(p.image);
    previewBytes+=bytes;
    if(w!==p.width||h!==p.height||previewBytes>MAX_PREVIEWS+24)fail("preview size or dimensions differ");
    if(!Array.isArray(p.regions)||p.regions.length>1500)fail("bad region list");
    const regions=p.regions.map((r,j)=>{
      if(!r||typeof r.text!=="string"||r.text.length>3000||!ALLOWED.has(r.role)||!Number.isInteger(r.confidence)||r.confidence<0||r.confidence>100)fail("bad region properties");
      if(!Array.isArray(r.bbox)||r.bbox.length!==4||!r.bbox.every(Number.isInteger))fail("invalid coordinates");
      const [x,y,width,height]=r.bbox;
      if (x<0||y<0||width<1||height<1||x+width>w||y+height>h)fail("coordinates outside page");
      return {id:p.number+"-"+j,bbox:[x,y,width,height],confidence:r.confidence,text:r.text,role:r.role};
    });
    return {number:i+1,width:w,height:h,image:p.image,regions};
  });
  return {title:doc.title,language:doc.language,pages};
}
export function writeProject(pages,title,language) {
  const json=JSON.stringify({format:"reading-path-studio",version:1,title,language,pages});
  readProject(json);
  if(new Blob([json]).size>MAX_PROJECT_BYTES)fail("file exceeds 64 MiB");
  return json;
}
