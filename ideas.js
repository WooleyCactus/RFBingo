/* Idea uploads for Ryan Xmas bingo: read a .txt/.csv of ideas, shorten each so it
   fits a bingo square, and flag exact and near-duplicates before anything is added.
   Shared by the family page (/) and the cousins page (/cousins/). */
(function(root){
'use strict';
const MAX=80;            // longest text a tile can show (tiles shrink their text to fit)
const MAX_FILE=10*1024*1024; // bytes
const MAX_IDEAS=300;

/* ---------- reading files ---------- */
function parseCSV(text){
  const rows=[];let row=[],cell='',q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c;continue}
    if(c==='"'&&cell.trim()==='')cell='',q=true;
    else if(c===','||c===';'||c==='\t'){row.push(cell);cell=''}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}
    else cell+=c;
  }
  row.push(cell);rows.push(row);
  return rows.map(r=>r.map(c=>c.trim())).filter(r=>r.some(Boolean));
}
const HEADER=/^(ideas?|moments?|text|squares?|tiles?|events?|bingo|description|what)$/i;
function ideasFromCSV(text){
  const rows=parseCSV(text);if(!rows.length)return[];
  let col=0,start=0;
  const h=rows[0].findIndex(c=>HEADER.test(c));
  if(h>=0){col=h;start=1}
  else if(rows[0].length>1){ // no header: use the column with the longest text on average
    const width=Math.max(...rows.map(r=>r.length));let best=-1;
    for(let c=0;c<width;c++){const avg=rows.reduce((s,r)=>s+(r[c]||'').length,0)/rows.length;if(avg>best){best=avg;col=c}}
  }
  return rows.slice(start).map(r=>r[col]||'');
}
function ideasFromText(text){return text.split(/\r\n|\r|\n/)}
function readIdeas(name,text){
  text=String(text).replace(/^\uFEFF/,'');
  const raw=/\.csv$/i.test(name||'')?ideasFromCSV(text):ideasFromText(text);
  return raw.map(tidy).filter(t=>t&&/[a-z0-9]/i.test(t));
}

/* ---------- shortening ---------- */
function tidy(s){
  s=String(s||'').replace(/[\u2018\u2019]/g,"'").replace(/[\u201C\u201D]/g,'"').replace(/\s+/g,' ').trim();
  s=s.replace(/^(?:[-*•·▪◦‣–—>]+|\(?\d{1,3}[.):\]]|\[[ xX]?\])\s*/,'');   // bullets, numbering, checkboxes
  s=s.replace(/[.;,:\s]+$/,'');
  return s?s[0].toUpperCase()+s.slice(1):'';
}
const STEPS=[
  [/\s*\([^)]*\)\s*$/,''],                                                        // trailing aside
  [/\b(actually|really|very|just|definitely|probably|totally|literally|basically|super|kind of|sort of|completely|absolutely|obviously|finally)\s+/gi,''],
  [/\b(somebody|a person|a family member|one of us|anybody|anyone)\b/gi,'someone'],
  [/\b(is|are) going to\b/gi,'will'],[/\b(is|are) gonna\b/gi,'will'],
  [/\b(at some point|at any point|sometime|some time|during the (day|night|evening|party|meal)|on christmas( day| eve)?|this year|today|tonight)\b\s*/gi,''],
  [/^(when|if|whenever|the moment)\s+/i,''],[/^there (is|are|will be)\s+/i,''],
  [/\band then\b/gi,'then'],[/\bin order to\b/gi,'to'],[/\bbecause\b/gi,'as'],
  [/\bsomething\b/gi,'sth'],
  [/\b(the|a|an|his|her|their)\s+/gi,''],
  [s=>{const m=s.match(/^(.{15,}?)(?:,|;| - | – | — |\s+(?:and then|then|and|but|because|as|so|while|which)\s)/i);return m?m[1]:s}],  // keep the first clause
  [/\s+and\s+/gi,' & '],[/\bwith\b/gi,'w/'],[/\bwithout\b/gi,'w/o'],
  [/\bChristmas\b/g,'Xmas'],
];
function shorten(s){
  s=tidy(s);
  for(const[re,to]of STEPS){
    if(s.length<=MAX)break;
    const n=tidy((typeof re==='function'?re(s):s.replace(re,to)).replace(/\s{2,}/g,' '));
    if(n)s=n;
  }
  if(s.length>MAX){const cut=s.slice(0,MAX-1);const sp=cut.lastIndexOf(' ');s=(sp>MAX*0.6?cut.slice(0,sp):cut).replace(/[\s,;:&-]+$/,'')+'…'}
  return s;
}

/* ---------- duplicate detection ---------- */
const STOP=new Set('a an the to of and or in on at for from with w will is are was be been being get gets got getting someone somebody someones their his her they them it its this that these those when if then sth up out about just really very my your our'.split(' '));
const stem=w=>w.length>4?w.replace(/(ing|ed|es|s)$/,''):w.length>3?w.replace(/s$/,''):w;
function tokens(s){
  return String(s).toLowerCase().replace(/&/g,' and ').replace(/'s\b/g,'').replace(/([a-z])[-'.]([a-z])/g,'$1$2').replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(w=>w&&!STOP.has(w)).map(stem);
}
function bigrams(s){const t=String(s).toLowerCase().replace(/[^a-z0-9]/g,'');const m=new Map();for(let i=0;i<t.length-1;i++){const g=t.slice(i,i+2);m.set(g,(m.get(g)||0)+1)}return{m,n:Math.max(t.length-1,0)}}
function dice(a,b){if(!a.n||!b.n)return 0;let o=0;for(const[g,c]of a.m)o+=Math.min(c,b.m.get(g)||0);return 2*o/(a.n+b.n)}
/* An idea is "who" + "what happens". Two ideas only match when they're about the
   same person (or no one in particular) and the words that describe what happens
   mostly line up. Stock openings like "makes a comment about" or "mentions" don't count. */
const NOT_NAMES=new Set('the a an someone somebody anyone anybody everyone everybody nobody no one when if whenever there it this that what who how why at during on in after before every any all some'.split(' '));
const GENERIC=new Set('make makes made making comment comments commented commenting mention mentions mentioned say says said tell tells told ask asks asked talk talks talking talked bring brings brought complain complains complained whine whines is has have had does do did go goes going try tries tried how what why who whole any anyone everyone everybody one again over while during christmas xmas eve holiday holidays day time something thing things lot way gets get got'.split(' ').map(stem));
function subject(text){
  const words=String(text).replace(/[\u2018\u2019]/g,"'").replace(/^[\s"“'(]+/,'').split(/\s+/);const out=[];
  for(let i=0;i<words.length;i++){
    const w=words[i].replace(/[^A-Za-z']/g,'').replace(/'s$/i,'');if(!w)break;
    if(/^[A-Z]/.test(w)&&!NOT_NAMES.has(w.toLowerCase()))out.push(w.toLowerCase());
    else if(out.length&&/^(or|and|&)$/i.test(w)&&/^[A-Z]/.test(words[i+1]||''))continue;
    else break;
  }
  return out.sort().join(' ');
}
function sig(raw){
  const text=tidy(raw);const subj=subject(text);const subjSet=new Set(subj.split(' ').filter(Boolean).map(stem));
  const content=tokens(text).filter(w=>!GENERIC.has(w)&&!subjSet.has(w));
  const norm=tokens(text).join(' ');
  return{text:raw,subj,norm,set:new Set(content),bg:bigrams(content.join(''))};
}
function similar(a,b){
  if(a.norm&&a.norm===b.norm)return true;                      // same words, different punctuation/case
  if(a.subj&&b.subj&&a.subj!==b.subj)return false;             // about different people
  const A=a.set,B=b.set;if(!A.size||!B.size)return false;
  if(dice(a.bg,b.bg)>=0.9)return true;                          // same idea with a typo
  let inter=0;for(const w of A)if(B.has(w))inter++;
  const small=Math.min(A.size,B.size),large=Math.max(A.size,B.size);
  if(small===1)return inter===1&&large===1;
  return inter>=2&&inter/small>=0.75&&inter/large>=0.5;
}

/* Build the review list: every idea shortened, with duplicates (of existing ones
   or of an earlier line in the same file) flagged and unticked. */
function review(lines,existingTexts){
  const existing=existingTexts.map(sig);const seen=[];const out=[];
  for(const line of lines.slice(0,MAX_IDEAS)){
    const short=shorten(line);const s1=sig(line),s2=sig(short);
    const close=e=>Math.max(related(e,s1),related(e,s2))>=1;   // same concept: ask before adding
    const hit=existing.find(close);
    const twin=!hit&&seen.find(close);
    out.push({orig:line,text:short,shortened:short!==tidy(line),dupOf:hit?hit.text:twin?twin.text:'',inFile:!!twin,on:!hit&&!twin});
    if(!hit&&!twin)seen.push(s2);
  }
  return{items:out,truncated:lines.length>MAX_IDEAS};
}
function findDuplicate(text,existingTexts){const s=sig(text);const hit=existingTexts.find(t=>similar(sig(t),s));return hit||''}
/* Looser than similar(): ideas worth showing someone before they add theirs, best first.
   Same person (or no one named) and sharing what happens. They decide, nothing is blocked. */
function related(a,b){
  if(a.norm&&a.norm===b.norm)return 3;
  if(a.subj&&b.subj&&a.subj!==b.subj)return 0;
  if(similar(a,b))return 2;
  const A=a.set,B=b.set;if(!A.size||!B.size)return 0;
  let inter=0;for(const w of A)if(B.has(w))inter++;
  const small=Math.min(A.size,B.size),large=Math.max(A.size,B.size);
  if(inter>=2&&inter/small>=0.5)return 1+inter/large;
  if(inter===1&&large<=3&&a.subj&&a.subj===b.subj)return 0.5+inter/large;
  return dice(a.bg,b.bg)>=0.75?1:0;
}
function findSimilar(text,existingTexts,limit=3){
  const s=sig(text);
  return existingTexts.map(t=>({t,r:related(sig(t),s)})).filter(x=>x.r>0).sort((x,y)=>y.r-x.r).slice(0,limit).map(x=>x.t);
}

/* ---------- Add-tab card ---------- */
// Word, PDF, Excel and RTF readers live in files.js, fetched the first time someone picks a file.
const SRC=typeof document!=='undefined'&&document.currentScript?document.currentScript.src:'';
const ACCEPT='.txt,.csv,.tsv,.md,.markdown,.rtf,.docx,.doc,.odt,.xlsx,.pdf,.htm,.html,text/plain,text/csv,text/markdown,text/rtf,application/rtf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.text,application/msword';
let filesP=null;
function loadFiles(){
  if(root.RXBFiles)return Promise.resolve(root.RXBFiles);
  return filesP=filesP||new Promise((ok,no)=>{const sc=document.createElement('script');sc.src=new URL('files.js',SRC||location.href).href;
    sc.onload=()=>root.RXBFiles?ok(root.RXBFiles):no(new Error('load'));sc.onerror=()=>{filesP=null;no(new Error("Couldn't load the file reader. Check your connection and try again."))};document.head.append(sc)});
}
let state=null; // {items,truncated,name} | {error}
function uploadCard(ctx){
  const{$,eventTexts,addMany,rerender}=ctx;
  const pick=$('input',{type:'file',accept:ACCEPT,style:'position:absolute;width:1px;height:1px;opacity:0;overflow:hidden',
    onchange:e=>{const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;
      if(f.size>MAX_FILE){state={error:'That file is too big. Try one under 10 MB.'};rerender();return}
      state={busy:'Reading '+f.name+'…'};rerender();
      loadFiles().then(F=>F.extract(f)).then(({name,text})=>{const lines=readIdeas(name,text);
        state=lines.length?{...review(lines,eventTexts()),name:f.name}:{error:'No ideas found in that file. Put one idea per line.'};rerender()})
      .catch(err=>{state={error:(err&&err.message&&!/^load$/.test(err.message)?err.message:"Couldn't read that file.")};rerender()})}});
  const chooser=$('label',{class:'btn',style:'display:inline-flex;align-items:center;justify-content:center;position:relative'},pick,state&&state.items?'Choose a different file':'Choose a file');
  const head=[$('p',{class:'sub',style:'margin-bottom:8px'},'Got a list on your phone? Upload a file with one idea per line: Word, PDF, Excel, CSV or plain text all work. To use a Google Doc, download it as Word or PDF first. Long ideas get shortened to fit a tile, and anything already on the list is skipped.'),chooser];
  if(!state)return $('div',{class:'card'},head);
  if(state.busy)return $('div',{class:'card'},head,$('p',{class:'sub',style:'margin:8px 0 0'},state.busy));
  if(state.error)return $('div',{class:'card'},head,$('p',{class:'sub',style:'margin:8px 0 0'},state.error));
  const items=state.items,on=items.filter(i=>i.on&&i.text.trim());
  const dups=items.filter(i=>i.dupOf).length,short=items.filter(i=>i.shortened).length;
  const summary=`${items.length} idea${items.length===1?'':'s'} in ${state.name}`+(dups?` · ${dups} look${dups===1?'s':''} like ${dups===1?'a duplicate':'duplicates'}`:'')+(short?` · ${short} shortened`:'')+(state.truncated?` · only the first ${MAX_IDEAS} were read`:'');
  const rows=items.map(it=>{
    const box=$('input',{type:'checkbox',checked:it.on,'aria-label':'Add this idea',style:'width:22px;height:22px;flex:none;accent-color:var(--green)',onchange:e=>{it.on=e.target.checked;rerender()}});
    const txt=$('textarea',{rows:2,maxlength:MAX,'aria-label':'Idea text',style:'display:block;width:100%;font:inherit;font-size:16px;line-height:1.3;padding:6px 10px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);resize:none',oninput:e=>{it.text=e.target.value}},it.text);
    const note=it.dupOf?(it.inFile?`Repeats “${it.dupOf}” earlier in the file`:`Looks like “${it.dupOf}”, already on the list`):it.shortened?`Was: ${it.orig}`:'';
    return $('li',{style:'align-items:flex-start'},box,$('div',{class:'n'},txt,note?$('div',{style:'font-size:12px;color:var(--mute);margin-top:2px'},note):null));
  });
  return $('div',{class:'card'},head,
    $('p',{class:'sub',style:'margin:12px 0 4px'},summary+'. Untick anything you don\'t want, or tap to edit.'),
    $('ul',{class:'list'},rows),
    $('div',{style:'display:flex;gap:8px;margin-top:10px;flex-wrap:wrap'},
      $('button',{class:'btn',disabled:!on.length,onclick:()=>{
        const texts=[];const have=eventTexts();
        for(const it of on){const t=tidy(it.text).slice(0,MAX);if(t&&!have.concat(texts).some(x=>x.toLowerCase()===t.toLowerCase()))texts.push(t)}
        state=null;addMany(texts,`Added ${texts.length} idea${texts.length===1?'':'s'} from the file.`)}},`Add ${on.length} idea${on.length===1?'':'s'}`),
      $('button',{class:'btn alt',onclick:()=>{state=null;rerender()}},'Cancel')));
}

root.RXBIdeas={MAX,readIdeas,parseCSV,tidy,shorten,tokens,similar:(a,b)=>similar(sig(a),sig(b)),review,findDuplicate,findSimilar,uploadCard};
if(typeof module!=='undefined')module.exports=root.RXBIdeas;
})(typeof window!=='undefined'?window:globalThis);
