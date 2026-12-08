export const ALLOWED = new Set(["p","join","h2","h3","omit","table-head","table-row"]);
export const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function reorder(items, index, direction) {
  const target=index+direction;
  if (!Number.isInteger(index) || index<0 || index>=items.length || ![-1,1].includes(direction) || target<0 || target>=items.length) return items;
  const result=items.slice();
  [result[index],result[target]]=[result[target],result[index]];
  return result;
}
export function suggestColumns(rows,width) {
  // Find a gutter with enough whole lines on both sides, not simply the page midpoint.
  const trials=[.50,.45,.55,.40,.60].map(f=>f*width);
  const pad=width*.018;
  let best=null;
  for (const x of trials) {
    const left=[],right=[],across=[];
    for(const r of rows) {
      if(r.bbox[0]+r.bbox[2]<=x-pad) left.push(r);
      else if(r.bbox[0]>=x+pad) right.push(r);
      else across.push(r);
    }
    const score=Math.min(left.length,right.length)*2-across.length;
    if(left.length>=2&&right.length>=2&&(!best||score>best.score)) best={left,right,across,score};
  }
  const byY=(a,b)=>a.bbox[1]-b.bbox[1]||a.bbox[0]-b.bbox[0];
  if(!best||best.score<=0)return rows.slice().sort(byY);
  const {left,right,across}=best;
  const out=[];
  for(const r of across.sort(byY)){
    for(const col of [left,right]) {
      const earlier=col.filter(item=>item.bbox[1]<r.bbox[1]).sort(byY);
      out.push(...earlier);
      const consumed=new Set(earlier);
      for(let j=col.length-1;j>=0;j--)if(consumed.has(col[j]))col.splice(j,1);
    }
    out.push(r);
  }
  return out.concat(left.sort(byY),right.sort(byY));
}
export function documentBlocks(pages) {
  const blocks=[];
  for(const page of pages){
    if(pages.length>1)blocks.push({tag:"h2",text:"Page "+page.number,page:true});
    for(const r of page.regions) {
      let role=ALLOWED.has(r.role)?r.role:"p";
      const text=r.text.trim();
      if(role==="omit"||!text)continue;
      const last=blocks.at(-1);
      if(role==="table-row"||role==="table-head"){
        const cells=text.split("|").map(cell=>cell.trim());
        if (cells.length<2 || cells.some(cell=>!cell)) {
          blocks.push({tag:"p",text});
          continue;
        }
        const row={heading:role==="table-head",cells};
        if(last?.tag==="table"&&last.rows[0].cells.length===cells.length&&!row.heading)last.rows.push(row);
        else blocks.push({tag:"table",rows:[row]});
        continue;
      }
      if (role==="join"&&last?.tag==="p"&&!last.page)last.text+=" "+text;
      else blocks.push({tag:role==="join"?"p":role,text});
    }
  }
  return blocks;
}
export function htmlExport(pages,title,language) {
  if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(language))throw new Error("Enter a language tag such as en, hi, or en-IN.");
  const name=escape(title.trim()||"Reviewed scan");
  const lines=documentBlocks(pages).map(({tag,text,rows})=>tag==="table"?
    `<table><tbody>${rows.map(({heading,cells})=>`<tr>${cells.map(cell=>heading?`<th scope="col">${escape(cell)}</th>`:`<td>${escape(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
    :`<${tag}>${escape(text)}</${tag}>`).join("\n");
  return `<!doctype html>
<html lang="${escape(language)}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title></head>
<body>
<main>
<h1>${name}</h1>
${lines}
</main>
</body>
</html>
`;
}
