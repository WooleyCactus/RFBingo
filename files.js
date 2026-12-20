/* Turns an uploaded file into plain text (one idea per line) or CSV text, all on the
   phone: .txt .md .csv .tsv .rtf .docx .odt .xlsx .pdf. Loaded on demand by ideas.js. */
(function(root){
'use strict';
const ext=n=>((String(n||'').match(/\.([a-z0-9]+)$/i)||[])[1]||'').toLowerCase();
const ent=s=>s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(m,c)=>c[0]==='#'?String.fromCodePoint(c[1]==='x'||c[1]==='X'?parseInt(c.slice(2),16):+c.slice(1)):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[c.toLowerCase()]);
const strip=s=>ent(s.replace(/<[^>]+>/g,''));

/* ---------- zip (docx, xlsx, odt) ---------- */
async function inflate(bytes){
  if(typeof DecompressionStream==='undefined')throw new Error("This phone's browser is too old to open that file. Try saving it as a .txt or PDF.");
  const ds=new DecompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}
async function unzip(buf,want){
  const b=new Uint8Array(buf),v=new DataView(buf);let eocd=-1;
  for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(v.getUint32(i,true)===0x06054b50){eocd=i;break}
  if(eocd<0)throw new Error("That file looks damaged or isn't really a "+'Word/Excel file.');
  let p=v.getUint32(eocd+16,true);const n=v.getUint16(eocd+10,true);const out={};const dec=new TextDecoder();
  for(let k=0;k<n&&v.getUint32(p,true)===0x02014b50;k++){
    const method=v.getUint16(p+10,true),size=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),xl=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),off=v.getUint32(p+42,true);
    const name=dec.decode(b.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;
    if(!want(name))continue;
    const start=off+30+v.getUint16(off+26,true)+v.getUint16(off+28,true);const data=b.subarray(start,start+size);
    out[name]=dec.decode(method===0?data:await inflate(data));
  }
  return out;
}
async function docx(buf){
  const f=await unzip(buf,n=>n==='word/document.xml');const x=f['word/document.xml'];if(x==null)throw new Error("Couldn't find any text in that Word file.");
  return x.split(/<\/w:p>/).filter(p=>!/<w:pStyle w:val="(Heading|Title|Subtitle)/i.test(p)).map(p=>ent((p.match(/<w:t[^>]*>[^<]*<\/w:t>|<w:tab\/>|<w:br[^>]*\/>/g)||[]).map(t=>t.startsWith('<w:br')?'\n':t.startsWith('<w:tab')?' ':t.replace(/<[^>]+>/g,'')).join(''))).join('\n');
}
async function odt(buf){
  const f=await unzip(buf,n=>n==='content.xml');const x=f['content.xml']||'';
  return (x.match(/<text:(p|h)\b[^>]*>[\s\S]*?<\/text:\1>/g)||[]).map(p=>strip(p.replace(/<text:(tab|s)\b[^>]*\/>/g,' ').replace(/<text:line-break\/>/g,'\n'))).join('\n');
}
async function xlsx(buf){
  const f=await unzip(buf,n=>n==='xl/sharedStrings.xml'||/^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared=(f['xl/sharedStrings.xml']||'').match(/<si>[\s\S]*?<\/si>/g)||[];const ss=shared.map(s=>ent((s.match(/<t[^>]*>[^<]*<\/t>/g)||[]).map(t=>t.replace(/<[^>]+>/g,'')).join('')));
  const sheet=Object.keys(f).filter(n=>n.startsWith('xl/worksheets/')).sort((a,b)=>parseInt(a.match(/\d+/))-parseInt(b.match(/\d+/)))[0];
  if(!sheet)throw new Error("Couldn't find a sheet in that Excel file.");
  const col=r=>{let c=0;for(const ch of r.replace(/\d+/g,''))c=c*26+ch.charCodeAt(0)-64;return c-1};
  const rows=(f[sheet].match(/<row\b[\s\S]*?<\/row>/g)||[]).map(r=>{const out=[];
    for(const m of r.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){const a=m[1],body=m[2]||'';const ref=(a.match(/\br="([A-Z]+)\d+"/)||[])[1];const t=(a.match(/\bt="(\w+)"/)||[])[1];
      const val=(body.match(/<v>([^<]*)<\/v>/)||[])[1];let s=t==='s'?ss[+val]:t==='inlineStr'?ent((body.match(/<t[^>]*>[^<]*<\/t>/g)||[]).map(x=>x.replace(/<[^>]+>/g,'')).join('')):val!=null?ent(val):'';
      out[ref?col(ref):out.length]=s||''}
    return Array.from(out,c=>c||'')});
  return rows.map(r=>r.map(c=>/[",\n;\t]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c).join(',')).join('\n');
}

/* ---------- rtf ---------- */
function rtf(s){
  const SKIP=/^(fonttbl|colortbl|stylesheet|info|pict|header|footer|headerl|headerr|footerl|footerr|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|themedata|colorschememapping|latentstyles|datastore|fldinst|object)$/;
  let out='',i=0,skipDepth=0,depth=0,uc=1;
  while(i<s.length){const c=s[i];
    if(c==='{'){depth++;const m=/^\{\\(\*|[a-z]+)/i.exec(s.slice(i,i+40));if(!skipDepth&&m&&(m[1]==='*'||SKIP.test(m[1])))skipDepth=depth;i++;continue}
    if(c==='}'){if(skipDepth===depth)skipDepth=0;depth--;i++;continue}
    if(c==='\\'){const m=/^\\([a-z]+)(-?\d+)? ?|^\\'([0-9a-f]{2})|^\\(.)/i.exec(s.slice(i,i+40));i+=m?m[0].length:1;if(skipDepth||!m)continue;
      if(m[3])out+=String.fromCharCode(parseInt(m[3],16));
      else if(m[4])out+=m[4]==='~'?' ':m[4]==='\n'||m[4]==='\r'?'\n':/[\\{}]/.test(m[4])?m[4]:'';
      else{const w=m[1];if(w==='par'||w==='line'||w==='row')out+='\n';else if(w==='tab'||w==='cell')out+=' ';else if(w==='uc')uc=+m[2];else if(w==='u'){out+=String.fromCharCode(((+m[2])+65536)%65536);i+=uc}
        else if(w==='emdash')out+='—';else if(w==='endash')out+='–';else if(w==='lquote'||w==='rquote')out+="'";else if(w==='ldblquote'||w==='rdblquote')out+='"';else if(w==='bullet')out+='•'}
      continue}
    if(!skipDepth&&c!=='\r'&&c!=='\n')out+=c;i++}
  return out;
}

/* ---------- pdf (pdf.js, fetched only when someone picks a PDF) ---------- */
const PDFJS='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
async function pdf(buf){
  let lib;try{lib=await import(PDFJS+'pdf.min.mjs')}catch(e){throw new Error("Couldn't load the PDF reader. Check your connection and try again.")}
  lib.GlobalWorkerOptions.workerSrc=PDFJS+'pdf.worker.min.mjs';
  const doc=await lib.getDocument({data:new Uint8Array(buf)}).promise;let out='';
  for(let n=1;n<=Math.min(doc.numPages,50);n++){const tc=await(await doc.getPage(n)).getTextContent();for(const it of tc.items){out+=it.str||'';if(it.hasEOL)out+='\n'}out+='\n'}
  return out;
}

/* Returns {name,text}: name ends in .csv when text is CSV, so ideas.js picks the right column. */
async function extract(file){
  const e=ext(file.name),buf=()=>file.arrayBuffer(),base=String(file.name||'file').replace(/\.[^.]+$/,'');
  if(e==='doc'||e==='pages'||e==='key'||e==='numbers'||e==='xls'||e==='ppt'||e==='pptx')throw new Error('That file type can\'t be read here. Save or export it as Word (.docx), PDF, Excel (.xlsx) or a text file, then upload that.');
  if(e==='docx'||file.type.includes('wordprocessingml'))return{name:base+'.txt',text:await docx(await buf())};
  if(e==='odt')return{name:base+'.txt',text:await odt(await buf())};
  if(e==='xlsx'||file.type.includes('spreadsheetml'))return{name:base+'.csv',text:await xlsx(await buf())};
  if(e==='pdf'||file.type==='application/pdf')return{name:base+'.txt',text:await pdf(await buf())};
  const text=await file.text();
  if(e==='rtf'||/^\{\\rtf/.test(text))return{name:base+'.txt',text:rtf(text)};
  if(e==='tsv')return{name:base+'.csv',text};
  if(e==='md'||e==='markdown')return{name:base+'.txt',text:text.replace(/^\s{0,3}#{1,6}\s.*$/gm,'').replace(/(\*\*|__|`)/g,'')};
  if(e==='html'||e==='htm')return{name:base+'.txt',text:strip(text.replace(/<(script|style)[\s\S]*?<\/\1>/gi,'').replace(/<\/(p|div|li|h\d|tr)>|<br\s*\/?>/gi,'\n'))};
  if(/[\x00-\x08\x0E-\x1F]/.test(text.slice(0,2000)))throw new Error('That file type can\'t be read here. Save or export it as Word (.docx), PDF, Excel (.xlsx) or a text file, then upload that.');
  return{name:file.name,text};
}
root.RXBFiles={extract,_:{docx,odt,xlsx,rtf}};
if(typeof module!=='undefined')module.exports=root.RXBFiles;
})(typeof window!=='undefined'?window:globalThis);
