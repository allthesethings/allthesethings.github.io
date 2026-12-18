'use strict';
const $=id=>document.getElementById(id);
const assets=listResources;
const entries=[];
let running=false,archiving=false,stopRequested=false,abortCurrent=null,currentWorkerURL,toastTimer,dragDepth=0;
function flash(text){clearTimeout(toastTimer);$('toast').hidden=false;$('toast').textContent=text;toastTimer=setTimeout(()=>$('toast').hidden=true,4200)}
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
function size(n){
 if(n<1000)return n+' Б';
 if(n<1000000)return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(n/1000)+' КБ';
 return fmt.format(n/1e6)+' МБ'
}
function label(n){return n+' '+(n%100>=11&&n%100<=14?'файлов':n%10===1?'файл':[2,3,4].includes(n%10)?'файла':'файлов')}
function safeName(s,def='Документ'){
 let clean=s.replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'_').trim().replace(/[. ]+$/g,'').replace(/(\.pdf)+$/i,'').trim().replace(/[. ]+$/g,'');
 if(/^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)/i.test(clean))clean='_'+clean;
 return [...clean].slice(0,105).join('').trim()||def
}
function proposed(e){return safeName(e.name.value,e.defaultName)}
function names(){
 const seen=new Set(),map=new Map();
 for(const e of entries){
  let base=proposed(e),s=base,count=1;
  while(seen.has(s.toLocaleLowerCase('ru')))s=base+' ('+(++count)+')';
  seen.add(s.toLocaleLowerCase('ru'));map.set(e,s+'.pdf');
 }
 return map
}
function currentSettings(){
 const raw=$('limit').value.trim().replace(',','.');
 const ok=raw===''||(/^(?:[0-9]+(?:\.[0-9]{0,3})?|\.[0-9]{1,3})$/.test(raw)&&+raw>0&&+raw<=9999);
 return {limit:Math.round(Number(raw)*1e6),level:document.querySelector('[name=level]:checked').value,ok}
}
function displayMessage(str='',warn=false){
 $('message').textContent=str;$('message').hidden=!str;$('message').classList.toggle('warning',warn)
}
function configure(){
 const cfg=currentSettings();
 $('limit').setAttribute('aria-invalid',String(!cfg.ok));
 $('limitMessage').hidden=cfg.ok;
 $('limitMessage').textContent='Введи число от 0,001 до 9999 МБ или оставь поле пустым.';
 document.querySelectorAll('#presets button').forEach(b=>b.setAttribute('aria-pressed',String(cfg.ok&&Number(b.dataset.mb)===cfg.limit/1e6)));
 const dirty=entries.some(e=>e.cfg&&(e.cfg.limit!==cfg.limit||e.cfg.level!==cfg.level));
 if(dirty)displayMessage('Выбраны новые настройки. Нажми «Сжать ещё раз», чтобы обновить копии.');
 else displayMessage();
 summarize()
}
function saveBlob(blob,name){
 const link=document.createElement('a'),url=URL.createObjectURL(blob);
 link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),90000)
}
function addText(where,str,cls='',tag='span'){const s=document.createElement(tag);s.textContent=str;s.className=cls;where.append(s);return s}
function badge(where,a,b){
 if(b>=a)return;
 const pc=(1-b/a)*100;
 addText(where,pc<.5?'< 1 %':'−'+Math.min(99,Math.round(pc))+' %','delta')
}
function updateRow(e){
 const {file,output,node}=e,info=node.querySelector('.info'),sub=node.querySelector('.details');
 info.replaceChildren();sub.textContent='';sub.classList.remove('warning');
 node.classList.toggle('ready',!!output);
 node.querySelector('.remove').disabled=running||archiving;
 const down=node.querySelector('.save');
 down.title=output?'Скачать PDF':'Скачать без сжатия';
 down.setAttribute('aria-label',down.title);
 down.disabled=!!e.progress;
 addText(info,size(file.size));
 if(e.progress){addText(info,e.progress,'','b')}
 else if(output){
  if(e.changed){addText(info,'→ '+size(output.size),'','b');badge(info,file.size,output.size)}
  if(e.pages)addText(info,'· '+e.pages+' стр.');
  if(e.over){sub.textContent='Выше лимита '+size(e.cfg.limit)+'. '+(!e.changed?'Доступен оригинал.':'Сохранена самая компактная копия.');sub.classList.add('warning')}
  else if(!e.changed)sub.textContent='Меньше не получилось. Можно скачать оригинал.';
  else if(e.cfg.limit)sub.textContent='В пределах '+size(e.cfg.limit);
 }
 if(e.error){sub.textContent=e.error;sub.classList.add('warning')}
 sub.hidden=!sub.textContent;
}
function summarize(){
 const len=entries.length;
 if($('pdfBadge')){$('pdfBadge').hidden=!len;$('pdfBadge').textContent=len}
 const total=entries.reduce((a,e)=>a+e.file.size,0),now=entries.reduce((a,e)=>a+(e.output||e.file).size,0);
 const done=entries.filter(e=>e.output).length;
 $('drop').hidden=!!len;$('queue').hidden=!len;$('count').textContent=label(len);
 $('start').disabled=!len||!currentSettings().ok||archiving;
 $('start').querySelector('span').textContent=done?'Сжать ещё раз':'Сжать PDF';
 $('start').hidden=running;$('run').hidden=!running;
 $('tuning').disabled=$('add').disabled=$('clear').disabled=$('files').disabled=running||archiving;
 $('totals').replaceChildren();addText($('totals'),size(total)+(now<total?' → '+size(now):''));badge($('totals'),total,now);
 $('batch').textContent=now<total?'Сэкономлено '+size(total-now)+(done<len?' · Обработано '+done+' из '+len:''):done?'Обработано '+done+' из '+len:'Нажми на имя, чтобы его изменить.';
 const action=$('downloadAll');
 action.disabled=running||archiving;
 action.querySelector('span').textContent=archiving?'Собираю…':len===1?done?'Скачать PDF':'Скачать без сжатия':!done?'ZIP без сжатия':done<len?'ZIP с копиями и оригиналами':'Скачать ZIP';
 action.title=done===len?'Скачать результат':'Файлы без сжатия попадут в загрузку в исходном виде';
}
function addRow(file){
 const node=$('row').content.firstElementChild.cloneNode(true),find=s=>node.querySelector(s),name=find('.name');
 const e={file,node,name,defaultName:safeName(file.name),output:null,progress:'',error:''};
 entries.push(e);name.value=e.defaultName;
 name.title='Исходное имя — '+file.name;name.setAttribute('aria-label','Имя копии для '+file.name);
 function commit(){name.value=proposed(e);name.scrollLeft=0}
 name.onblur=commit;
 name.onkeydown=ev=>{if(ev.key==='Enter'){name.blur()}else if(ev.key==='Escape'){name.value=e.defaultName;name.blur()}};
 name.onfocus=()=>name.select();
 find('.edit').onclick=()=>{name.focus();name.select()};
 find('.save').onclick=()=>{saveBlob(e.output||file,names().get(e))};
 find('.mini').onclick=find('.peek').onclick=()=>preview(e);
 find('.remove').onclick=()=>{
  if(running||archiving)return;
  entries.splice(entries.indexOf(e),1);node.remove();displayMessage();summarize()
 };
 $('rows').append(node);updateRow(e)
}
function addFiles(files){
 if(running||archiving){flash('Подожди до окончания обработки.');return}
 let missed=0,added=0;
 for(const f of files){
  if((!/\.pdf$/i.test(f.name)&&f.type!=='application/pdf')||!f.size){missed++;continue}
  addRow(f);added++
 }
 if(missed)flash('Можно добавлять только непустые PDF. Пропущено — '+missed+'.');
 if(added){displayMessage();summarize();if(entries.length>added)$('rows').lastElementChild.scrollIntoView({block:'nearest'})}
}
$('files').onchange=e=>{addFiles(Array.from(e.target.files));e.target.value=''};
$('drop').onclick=$('add').onclick=()=>$('files').click();
$('clear').onclick=()=>{entries.length=0;$('rows').replaceChildren();summarize();displayMessage()};
$('limit').oninput=configure;
document.querySelectorAll('[name=level]').forEach(r=>r.onchange=configure);
$('presets').onclick=e=>{const b=e.target.closest('button');if(b){$('limit').value=b.dataset.mb;configure()}};
function fileDrag(e){return e.dataTransfer?.types.includes('Files')}
let receiveFiles=addFiles;
function dragNotice(){return document.querySelector('main:not([hidden]) .dropNotice')}
document.addEventListener('dragenter',e=>{if(fileDrag(e)){e.preventDefault();dragDepth++;if(!running&&!archiving)dragNotice().hidden=false}});
document.addEventListener('dragover',e=>{if(fileDrag(e))e.preventDefault()});
document.addEventListener('dragleave',e=>{if(fileDrag(e)&&--dragDepth<=0){dragDepth=0;dragNotice().hidden=true}});
document.addEventListener('drop',e=>{
 if(!fileDrag(e))return;e.preventDefault();dragDepth=0;dragNotice().hidden=true;receiveFiles([...e.dataTransfer.files])
});
document.addEventListener('paste',e=>{const a=e.clipboardData?.files;if(a?.length){e.preventDefault();receiveFiles([...a])}});
$('help').onclick=()=>$('helpBox').showModal();
document.querySelectorAll('.exit').forEach(b=>b.onclick=()=>b.closest('dialog').close());
const jsFile=parts=>URL.createObjectURL(new Blob(parts,{type:'text/javascript'}));
async function unpack(code){
 const buf=Uint8Array.from(atob(code),c=>c.charCodeAt(0));
 const s=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
 return new Response(s).arrayBuffer()
}
async function processOne(e,cfg,i){
 if(!currentWorkerURL)currentWorkerURL=jsFile([await unpack(assets.lib),'\n',$('workerCode').textContent]);
 if(stopRequested)return;
 return new Promise((resolve,reject)=>{
  const w=new Worker(currentWorkerURL);
  function close(){abortCurrent=null;w.terminate()}
  abortCurrent=()=>{close();resolve()};
  w.onerror=err=>{err.preventDefault();close();reject(Error('Не запустилось сжатие. Открой файл приложения в Edge или Chrome.'))};
  w.onmessage=event=>{
   const d=event.data;
   if(d.type==='progress'){
    $('progress').value=(i+d.fraction)/entries.length;e.progress=d.description;updateRow(e);return
   }
   close();
   if(d.type==='done'){
    Object.assign(e,{output:d.output,pages:d.pages,changed:d.changed,over:d.over,cfg,error:''});resolve()
   }else reject(Error(d.message))
  };
  w.postMessage({file:e.file,settings:cfg})
 })
}
$('cancel').onclick=()=>{stopRequested=true;abortCurrent?.()};
$('start').onclick=async()=>{
 const cfg=currentSettings();
 if(!cfg.ok||!entries.length||running||archiving)return;
 if(typeof DecompressionStream==='undefined'){displayMessage('Открой приложение в свежей версии Edge или Chrome.',true);return}
 running=true;stopRequested=false;$('progress').value=0;
 displayMessage();summarize();entries.forEach(updateRow);
 let errors=0,above=0;
 try{
  for(const [i,e] of entries.entries()){
   if(stopRequested)break;
   $('progressText').textContent='Файл '+(i+1)+' из '+entries.length;
   e.error='';e.progress='Открываю…';updateRow(e);
   try{await processOne(e,cfg,i);if(!stopRequested&&e.over)above++}
   catch(err){errors++;e.error=err.message+(e.output?' Доступна предыдущая копия.':'')}
   finally{e.progress='';updateRow(e);summarize()}
  }
 }finally{
  running=false;entries.forEach(updateRow);summarize();
  const successes=entries.filter(e=>e.changed).length;
  let note=stopRequested?'Остановлено. Готовые копии доступны для скачивания.':errors?'Не удалось обработать '+errors+' из '+entries.length+'.':successes?'Готово. '+(cfg.limit&&!above?'Все файлы в пределах лимита.':'Копии доступны для скачивания.'):'Более компактная версия не получилась.';
  if(above&&!stopRequested)note+=' Выше лимита — '+above+'.';
  displayMessage(note,errors||above);
  if(matchMedia('(max-width:860px)').matches&&!$('viewer').open)$('recap').scrollIntoView({block:'nearest'})
 }
};
$('downloadAll').onclick=async()=>{
 if(running||archiving||!entries.length)return;
 const resolved=names(),files=entries.map(e=>({name:resolved.get(e),blob:e.output||e.file}));
 if(files.length===1){saveBlob(files[0].blob,files[0].name);return}
 archiving=true;summarize();entries.forEach(updateRow);
 try{saveBlob(await zip(files),'PDF — Лист.zip')}
 catch{flash('Не удалось собрать архив. Скачай файлы по отдельности.')}
 finally{archiving=false;summarize();entries.forEach(updateRow)}
};
function mount(close){
 $('back').hidden=false;$('back').onclick=close;
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&e.target.tagName!=='INPUT'){e.preventDefault();close()}});
}
window.pdfApp={mount,addFiles};
configure();

// Store each PDF once. Files in the archive retain their UTF-8 filenames.
const crcTable=Uint32Array.from({length:256},(_,i)=>{
 for(let bit=0;bit<8;bit++)i=i&1?(i>>>1)^0xedb88320:i>>>1;
 return i>>>0
});
async function zip(files){
 const blocks=[],directory=[],date=new Date(),enc=new TextEncoder();
 const dd=((date.getFullYear()-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate();
 const tt=(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1);
 let offset=0,len=0;
 if(files.length>=65535)throw Error('zip64');
 for(const {blob,name} of files){
  if(offset+blob.size>0xffff0000)throw Error('zip64');
  const bytes=enc.encode(name),reader=blob.stream().getReader();
  let crc=-1;
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   for(let i=0;i<value.length;i++)crc=crcTable[(crc^value[i])&255]^(crc>>>8)
  }
  crc=(crc^-1)>>>0;
  const local=new Uint8Array(30+bytes.length),central=new Uint8Array(46+bytes.length);
  const a=new DataView(local.buffer),b=new DataView(central.buffer);
  a.setUint32(0,0x04034b50,true);a.setUint16(4,20,true);a.setUint16(6,0x800,true);
  a.setUint16(10,tt,true);a.setUint16(12,dd,true);a.setUint32(14,crc,true);
  a.setUint32(18,blob.size,true);a.setUint32(22,blob.size,true);a.setUint16(26,bytes.length,true);local.set(bytes,30);
  b.setUint32(0,0x02014b50,true);b.setUint16(4,20,true);central.set(local.subarray(4,30),6);
  b.setUint32(42,offset,true);central.set(bytes,46);
  directory.push(central);blocks.push(local,blob);offset+=local.length+blob.size;len+=central.length
 }
 if(offset+len+22>0xffffffff)throw Error('zip64');
 const end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);
 end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);
 end.setUint32(12,len,true);end.setUint32(16,offset,true);
 return new Blob([...blocks,...directory,end],{type:'application/zip'})
}
let viewLib,session,paintId=0,resizeTimer;
const box=$('viewer'),vp=$('viewport'),levels=[1,1.25,1.5,2,2.5,3,4];
async function prepareViewer(){
 const [core,worker]=await Promise.all([unpack(assets.view),unpack(assets.worker)]);
 const api=await import(jsFile([core]));
 api.GlobalWorkerOptions.workerSrc=jsFile([worker]);
 return api
}
function preview(entry,startPage=1){
 const ready=!!entry.changed;
 session={entry,after:ready,page:startPage,scale:0,docs:{},render:null};
 $('versions').hidden=!ready;box.showModal();
 paint(false)
}
async function documentFor(s,k){
 if(!viewLib)viewLib=prepareViewer();
 const api=await viewLib;
 if(s!==session)return null;
 if(!s.docs[k]){
  const buf=await (k==='after'?s.entry.output:s.entry.file).arrayBuffer();
  if(session!==s)return null;
  if(!s.docs[k]){
   const loadTask=api.getDocument({data:new Uint8Array(buf),isEvalSupported:false,useWorkerFetch:false,useWasm:false,useSystemFonts:true,enableXfa:false,verbosity:0});
   loadTask.onPassword=()=>{loadTask.destroy().catch(()=>{});if(session===s)$('loading').textContent='Для просмотра нужна копия без пароля.'};
   s.docs[k]=loadTask
  }
 }
 return s.docs[k].promise
}
function controls(){
 const s=session;
 $('before').setAttribute('aria-pressed',String(!s.after));$('after').setAttribute('aria-pressed',String(s.after));
 $('pageNo').textContent=s.page+' / '+(s.pages||'…');$('zoom').textContent=Math.round(100*levels[s.scale])+'%';
 $('prev').disabled=s.page<=1;$('next').disabled=!s.pages||s.page>=s.pages;
 $('less').disabled=!s.scale;$('more').disabled=s.scale>=levels.length-1;
 const f=s.after?s.entry.output:s.entry.file;
 $('viewName').textContent=(s.after?names().get(s.entry):s.entry.file.name)+' · '+size(f.size)
}
async function paint(keepView){
 if(!session)return;
 const s=session,id=++paintId,version=s.after?'after':'before';
 const px=(vp.scrollLeft+vp.clientWidth/2)/Math.max(1,vp.scrollWidth);
 const py=(vp.scrollTop+vp.clientHeight/2)/Math.max(1,vp.scrollHeight);
 s.render?.cancel();s.render=null;controls();
 $('loading').textContent='Открываю…';$('loading').hidden=false;
 try{
  const doc=await documentFor(s,version);
  if(!doc||id!==paintId)return;
  s.pages=doc.numPages;controls();
  const page=await doc.getPage(s.page);
  if(id!==paintId)return;
  const initial=page.getViewport({scale:1});
  const fit=Math.min((vp.clientWidth-24)/initial.width,(vp.clientHeight-24)/initial.height);
  const width=initial.width*fit*levels[s.scale],height=initial.height*fit*levels[s.scale];
  const dpr=Math.min(Math.max(1.25,window.devicePixelRatio),Math.sqrt(10500000/(width*height)),5500/Math.max(width,height));
  const viewport=page.getViewport({scale:fit*levels[s.scale]*dpr});
  const canvas=$('canvas');
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  canvas.style.width=width+'px';canvas.style.height=height+'px';
  canvas.style.marginBlock=Math.max(12,(vp.clientHeight-height)/2)+'px';
  const render=page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport,background:'#fff'});
  s.render=render;await render.promise;
  if(id!==paintId)return;
  page.cleanup();s.render=null;
  vp.scrollLeft=(keepView?px:.5)*vp.scrollWidth-vp.clientWidth/2;
  vp.scrollTop=keepView?py*vp.scrollHeight-vp.clientHeight/2:0;
  $('loading').hidden=true
 }catch(err){
  if(id===paintId)$('loading').textContent='Предпросмотр недоступен. Проверь PDF в приложении для чтения.'
 }
}
box.onclose=()=>{
 paintId++;const s=session;session=null;s?.render?.cancel();
 if(s)for(const task of Object.values(s.docs))task.destroy().catch(()=>{});
 $('canvas').width=$('canvas').height=1
};
function turn(n){if(session?.pages&&session.page+n>=1&&session.page+n<=session.pages){session.page+=n;paint(false)}}
function zoomPage(n){if(session&&session.scale+n>=0&&session.scale+n<levels.length){session.scale+=n;paint(true)}}
$('next').onclick=()=>turn(1);$('prev').onclick=()=>turn(-1);
$('less').onclick=()=>zoomPage(-1);$('more').onclick=()=>zoomPage(1);
$('before').onclick=()=>{session.after=false;paint(true)};$('after').onclick=()=>{session.after=true;paint(true)};
box.onkeydown=e=>{
 if(e.key==='ArrowRight')turn(1);else if(e.key==='ArrowLeft')turn(-1);
 else if(e.key==='+'||e.key==='=')zoomPage(1);else if(e.key==='-')zoomPage(-1);else return;
 e.preventDefault()
};
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);if(session)resizeTimer=setTimeout(()=>paint(false),170)});

const modeList={
 pdf:['modePdf','pdfMode','Сжать PDF'],
 photos:['modePics','photoMode','Фото в PDF'],
 docs:['modeDocs','docMode','Файл в PDF'],
 merge:['modeMerge','mergeMode','Объединить PDF']
};
function openMode(key){
 if(!Object.hasOwn(modeList,key))key='pdf';
 const changed=$(modeList[key][1]).hidden;
 for(const [id,[button,panel]] of Object.entries(modeList)){
  $(button).setAttribute('aria-pressed',String(id===key));
  $(panel).hidden=id!==key
 }
 $('dropNotice').hidden=$('photoNotice').hidden=$('mergeNotice').hidden=$('docsNotice').hidden=true;dragDepth=0;
 if(changed)window.scrollTo(0,0);
 document.title=modeList[key][2]+' — Лист'
}
for(const [k,[id]] of Object.entries(modeList))$(id).onclick=()=>openMode(k);
openMode(location.hash.slice(1));
window.addEventListener('hashchange',()=>openMode(location.hash.slice(1)));
function sendToCompression(file){
 if(running||archiving){flash('Дождись завершения обработки во вкладке «Сжать PDF».');return}
 openMode('pdf');
 let entry=entries.find(e=>e.file===file);
 if(!entry){addFiles([file]);entry=entries.at(-1)}
 if(entry){
  entry.node.scrollIntoView({block:'nearest'});
  if(entries.length>1)flash('В списке '+label(entries.length)+'. Сжатие применится ко всем.')
 }
}

// Prepare each photo only once. Subsequent rotation is a PDF drawing operation.
async function readPicture(file){
 const url=URL.createObjectURL(file),img=new Image(),c=document.createElement('canvas');
 try{
  img.src=url;await img.decode();
  if(!img.naturalWidth||!img.naturalHeight)throw Error('image');
  const ratio=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));
  const w=Math.max(1,Math.round(img.naturalWidth*ratio)),h=Math.max(1,Math.round(img.naturalHeight*ratio));
  c.width=w;c.height=h;
  const ctx=c.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(img,0,0,w,h);
  const jpeg=await new Promise((ok,fail)=>c.toBlob(b=>b?.type==='image/jpeg'?ok(b):fail(Error('JPEG')),'image/jpeg',.91));
  const thumb=document.createElement('canvas'),s=Math.min(1,510/Math.max(w,h));
  thumb.width=Math.max(1,Math.round(w*s));thumb.height=Math.max(1,Math.round(h*s));
  const brush=thumb.getContext('2d',{alpha:false});brush.imageSmoothingQuality='high';
  brush.drawImage(c,0,0,thumb.width,thumb.height);
  return {jpeg,name:file.name||'Снимок',w,h,thumb,turn:0}
 }finally{URL.revokeObjectURL(url);c.width=c.height=1;img.removeAttribute('src')}
}
function drawMiniature(pic,target){
 const {thumb,turn}=pic;
 target.width=turn%2?thumb.height:thumb.width;target.height=turn%2?thumb.width:thumb.height;
 const g=target.getContext('2d',{alpha:false});
 g.translate(target.width/2,target.height/2);g.rotate(turn*Math.PI/2);
 g.drawImage(thumb,-thumb.width/2,-thumb.height/2)
}
function photoPdf(pics,format,pad){
 if(!pics.length)throw Error('empty');
 const chunks=[],offsets=[0],utf=new TextEncoder();let total=0;
 function put(value){
  const block=typeof value==='string'?utf.encode(value):value;
  chunks.push(block);total+=block.size??block.byteLength
 }
 function start(n){offsets[n]=total;put(n+' 0 obj\n')}
 function object(n,dict){start(n);put('<< '+dict+' >>\nendobj\n')}
 function stream(n,dict,bytes){
  start(n);put('<< '+dict+' /Length '+(bytes.size??bytes.byteLength)+' >>\nstream\n');
  put(bytes);put('\nendstream\nendobj\n')
 }
 const decimal=v=>Number(v.toFixed(4));
 put('%PDF-1.4\n%');put(Uint8Array.of(226,227,207,211,10));
 object(1,'/Type /Catalog /Pages 2 0 R');
 object(2,'/Type /Pages /Count '+pics.length+' /Kids ['+pics.map((_,i)=>(3+3*i)+' 0 R').join(' ')+']');
 pics.forEach((p,index)=>{
  const id=3+3*index;
  const w=p.turn%2?p.h:p.w,h=p.turn%2?p.w:p.h;
  let W=w>h?841.89:595.28,H=w>h?595.28:841.89;
  if(format==='image'){
   const k=841.89/Math.max(w,h);W=w*k+2*pad;H=h*k+2*pad
  }
  const scale=Math.min((W-2*pad)/w,(H-2*pad)/h);
  const x=(W-w*scale)/2,y=(H-h*scale)/2,u=p.w*scale,v=p.h*scale;
  const matrix=[[u,0,0,v,x,y],[0,-u,v,0,x,y+u],[-u,0,0,-v,x+u,y+v],[0,u,-v,0,x+v,y]][p.turn];
  const draw=utf.encode('q\n'+matrix.map(decimal).join(' ')+' cm\n/Photo Do\nQ\n');
  object(id,'/Type /Page /Parent 2 0 R /MediaBox [0 0 '+decimal(W)+' '+decimal(H)+'] /Resources << /XObject << /Photo '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R');
  stream(id+1,'/Type /XObject /Subtype /Image /Width '+p.w+' /Height '+p.h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',p.jpeg);
  stream(id+2,'',draw)
 });
 const startXref=total;
 put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
 for(const off of offsets.slice(1))put(String(off).padStart(10,'0')+' 00000 n \n');
 put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+startXref+'\n%%EOF\n');
 return new Blob(chunks,{type:'application/pdf'})
}

;(()=>{
 const pages=[],nameBox=$('pictureName'),grid=$('photoGrid');
 let busy=false,stopped=false,undo=null,cached=null,picked=null;
 const cleanName=()=>safeName(nameBox.value)+'.pdf';
 const choice=k=>document.querySelector('[name="'+k+'"]:checked').value;
 function countText(n){
  return n+' '+(n%100>=11&&n%100<=14?'страниц':n%10===1?'страница':[2,3,4].includes(n%10)?'страницы':'страниц')
 }
 function note(text='',warning=false){
  $('photoMessage').hidden=!text;$('photoMessage').textContent=text;
  $('photoMessage').classList.toggle('warning',warning)
 }
 function getFile(){
  const name=cleanName();
  if(!cached||cached.name!==name){
   const b=photoPdf(pages,choice('sheetFormat'),+choice('margin'));
   cached=new File([b],name,{type:'application/pdf'})
  }
  return cached
 }
 function stats(){
  const n=pages.length;
  $('photoDrop').hidden=!!n;$('photoList').hidden=!n;
  $('pageCount').textContent=countText(n);$('photoBadge').textContent=n;$('photoBadge').hidden=!n;
  $('pictureSize').classList.toggle('empty',!n);
  $('pictureSize').textContent=busy?'Подготовка фото…':n?n+' стр. · '+size(getFile().size):'Добавь фото для сборки';
  for(const id of ['previewPhotos','downloadPhotos','toCompressor','photosToMerge'])$(id).disabled=busy||!n;
  for(const id of ['pictures','pickPics','addPics','clearPics','undoPhoto'])$(id).disabled=busy;
  $('processing').hidden=!busy;$('photoBoard').setAttribute('aria-busy',String(busy));
  grid.inert=busy;
  $('undoBar').hidden=!undo||busy;
 }
 function changed(){cached=null;note();stats()}
 function inspect(index){
  if(!busy&&pages.length)preview({file:getFile()},index+1)
 }
 function move(from,to){
  if(busy||from===to||from<0||to<0||to>=pages.length||from>=pages.length)return;
  const [page]=pages.splice(from,1);pages.splice(to,0,page);
  redraw();
  page.card.scrollIntoView({block:'nearest'})
 }
 function discard(index){
  if(busy||!pages.length)return;
  const all=index===null;
  undo=pages.slice();
  if(all)pages.length=0;else pages.splice(index,1);
  $('removedText').textContent=all?'Все страницы убраны':'Страница '+(index+1)+' убрана';
  redraw()
 }
 function clearDrag(){
  picked=null;
  grid.querySelectorAll('.target,.dragging').forEach(el=>el.classList.remove('target','dragging'))
 }
 function cardFor(pic){
  const card=$('photoTemplate').content.firstElementChild.cloneNode(true),find=s=>card.querySelector(s);
  pic.card=card;
  find('.picName').textContent=pic.name;find('.picName').title=pic.name;
  drawMiniature(pic,find('canvas'));
  find('.picZoom').onclick=()=>inspect(pages.indexOf(pic));
  find('.moveBefore').onclick=()=>move(pages.indexOf(pic),pages.indexOf(pic)-1);
  find('.moveAfter').onclick=()=>move(pages.indexOf(pic),pages.indexOf(pic)+1);
  find('.turnRight').onclick=()=>{
   pic.turn=(pic.turn+1)%4;drawMiniature(pic,find('canvas'));changed()
  };
  find('.deletePic').onclick=()=>discard(pages.indexOf(pic));
  card.ondragstart=e=>{
   if(busy){e.preventDefault();return}
   picked=pic;e.dataTransfer.setData('application/x-list-page',String(pages.indexOf(pic)));
   e.dataTransfer.effectAllowed='move';card.classList.add('dragging')
  };
  card.ondragover=e=>{
   if(!picked||picked===pic||fileDrag(e))return;
   e.preventDefault();e.dataTransfer.dropEffect='move';card.classList.add('target')
  };
  card.ondragleave=e=>{if(!card.contains(e.relatedTarget))card.classList.remove('target')};
  card.ondrop=e=>{
   if(!picked||fileDrag(e))return;
   e.preventDefault();const src=pages.indexOf(picked);clearDrag();move(src,pages.indexOf(pic))
  };
  card.ondragend=clearDrag;return card
 }
 function redraw(){
  grid.replaceChildren(...pages.map((pic,i)=>{
   const card=pic.card||cardFor(pic);
   card.querySelector('.picZoom b').textContent=i+1;
   card.querySelector('.moveBefore').disabled=i===0;
   card.querySelector('.moveAfter').disabled=i===pages.length-1;
   card.querySelectorAll('button').forEach(b=>b.setAttribute('aria-label',b.title+', '+(i+1)));
   return card
  }));
  changed()
 }
 $('clearPics').onclick=()=>discard(null);
 $('undoPhoto').onclick=()=>{
  if(undo&&!busy){
   const current=pages.slice();pages.length=0;
   const byPage=new Set(undo);
   pages.push(...undo,...current.filter(pic=>!byPage.has(pic)));undo=null;redraw()
  }
 };
 $('jumpPhotos').onclick=()=>$('photoSettings').scrollIntoView({block:'start'});
 $('photoDrop').onclick=$('addPics').onclick=()=>{if(!busy)$('pictures').click()};
 $('pictures').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';importPictures(files)};
 $('stopPhotos').onclick=()=>{stopped=true};
 async function importPictures(files){
  if(!files.length)return;
  if(busy){flash('Сначала дождись загрузки предыдущих фото.');return}
  note();busy=true;stopped=false;stats();
  const failed=[];let added=0;
  try{
   for(let i=0;i<files.length&&!stopped;i++){
    $('photoWork').textContent='Подготовка фото '+(i+1)+' из '+files.length+'…';
    try{
     if(!files[i].size||files[i].type==='image/svg+xml')throw Error('format');
     const pic=await readPicture(files[i]);pages.push(pic);added++;
     if(i===0||(i+1)%5===0)redraw()
    }catch{failed.push(files[i].name)}
   }
  }finally{
   busy=false;if(added)undo=null;redraw()
  }
  if(failed.length){
   const msg='Не удалось открыть '+failed.length+' из '+files.length+'. Попробуй JPEG, PNG или WebP.';
   note(msg,true);flash(msg)
  }else if(stopped)note('Остановлено. Добавлено фото — '+added+'.')
 }
 receiveFiles=files=>{
  const docs=files.filter(f=>/\.(docx?|pptx?|txt|md|markdown)$/i.test(f.name));
  if(docs.length){
   docTool.add(docs);files=files.filter(f=>!docs.includes(f));
   if(!files.length)return
  }
  if(!$('mergeMode').hidden){mergeTool.add(files);return}
  const pdfs=[],photos=[];
  for(const file of files){
   if(file.type==='application/pdf'||/\.pdf$/i.test(file.name))pdfs.push(file);
   else photos.push(file)
  }
  if(pdfs.length){if(!photos.length)openMode('pdf');addFiles(pdfs)}
  if(photos.length){
   openMode('photos');importPictures(photos);
   if(pdfs.length&&!running&&!archiving)flash('Файлы PDF добавлены во вкладку «Сжать PDF».')
  }
 };
 nameBox.onfocus=()=>nameBox.select();
 nameBox.oninput=()=>note();
 nameBox.onblur=()=>{nameBox.value=safeName(nameBox.value);nameBox.scrollLeft=0};
 nameBox.onkeydown=e=>{if(e.key==='Enter')nameBox.blur()};
 $('editPictureName').onclick=()=>{nameBox.focus();nameBox.select()};
 document.querySelectorAll('#photoSettings input[type=radio]').forEach(r=>r.onchange=()=>{
  $('orientationHint').textContent=choice('sheetFormat')==='image'?'Пропорции страницы повторяют снимок.':'Ориентация подбирается для каждого фото.';
  changed()
 });
 $('previewPhotos').onclick=()=>inspect(0);
 $('downloadPhotos').onclick=()=>{
  if(busy||!pages.length)return;
  const f=getFile();saveBlob(f,f.name);note('Проверь загрузки. Файл «'+f.name+'» весит '+size(f.size)+'.')
 };
 $('photosToMerge').onclick=()=>{if(!busy&&pages.length)mergeTool.add([getFile()],true)};
 $('toCompressor').onclick=()=>{
  if(busy||!pages.length)return;
  sendToCompression(getFile())
 };
 stats()
})();

const mergeTool=(()=>{
 const grid=$('mergeGrid'),range=$('mergeRange'),name=$('mergeName'),initialHint=$('rangeInfo').textContent;
 const palette=[['#d8f1e4','#116549'],['#e1ebff','#254c92'],['#fff0cc','#90570b'],['#efe5fb','#754b98'],['#ffe2da','#883b2a'],['#d7f0f3','#116573']];
 const history=[];
 let sources=[],pages=[],selected=null,invalid='',seq=0,busy=false,cancelled=false,stop=null,engine,picked=null,cache=null;
 let renderQueue=Promise.resolve();
 const queueButton=document.createElement('button');
 queueButton.className='plain';queueButton.id='queueToMerge';
 queueButton.innerHTML='<svg class="icon"><use href="#i-merge"/></svg>Добавить к объединению';
 $('queue').append(queueButton);
 queueButton.onclick=()=>{
  if(running||archiving){flash('Дождись завершения обработки файлов.');return}
  const keys=names();
  const inputs=entries.map(e=>{
   const content=e.output||e.file,title=keys.get(e);
   if(e.shared?.origin!==content||e.shared?.file.name!==title)
    e.shared={origin:content,file:new File([content],title,{type:'application/pdf'})};
   return e.shared.file
  });
  add(inputs,true)
 };
 function info(text='',warn=false){
  $('mergeResult').textContent=text;$('mergeResult').hidden=!text;
  $('mergeResult').classList.toggle('warning',warn)
 }
 function progress(msg){$('mergeWait').querySelector('span').textContent=msg}
 function engineRun(data){
  return new Promise((ok,fail)=>{
   const w=new Worker(engine);
   function finish(){w.terminate();stop=null}
   stop=()=>{finish();fail(new Error('Отменено.'))};
   w.onerror=e=>{e.preventDefault();finish();fail(new Error('Не удалось запустить обработку. Открой «Лист» в Edge или Chrome.'))};
   w.onmessage=e=>{
    const d=e.data;
    if(d.type==='progress'){progress(d.message);return}
    finish();if(d.type==='done')ok(d.result);else fail(new Error(d.message))
   };
   w.postMessage(data)
  })
 }
 async function run(msg,work){
  if(busy){flash('Сначала дождись завершения текущей операции.');return}
  busy=true;cancelled=false;progress(msg);info();$('mergeWait').hidden=false;
  $('mergeMode').querySelector('.space').inert=true;
  try{
   if(!engine)engine=jsFile([await unpack(assets.lib),'\n;(',mergeEngine.toString(),')();']);
   if(!cancelled)await work()
  }catch(e){
   if(!cancelled){const text=e.message||'Не удалось прочитать PDF.';info(text,true);flash(text)}
  }finally{
   busy=false;stop=null;$('mergeWait').hidden=true;$('mergeMode').querySelector('.space').inert=false;
   if(cancelled)info('Операция отменена.')
  }
 }
 $('cancelMerge').onclick=()=>{cancelled=true;stop?.()};
 function snapshot(){
  history.push({sources:sources.slice(),pages:pages.slice(),rotations:pages.map(p=>p.turn),selected:selected?new Set(selected):null});
  if(history.length>18)history.shift()
 }
 function undo(){
  if(!history.length||busy)return;
  const h=history.pop();sources=h.sources;pages=h.pages;selected=h.selected;
  pages.forEach((p,i)=>p.turn=h.rotations[i]);
  redraw()
 }
 $('undoMerge').onclick=$('mergeRestore').querySelector('button').onclick=undo;
 document.addEventListener('keydown',e=>{
  if($('mergeMode').hidden||document.querySelector('dialog[open]')||e.target.tagName==='INPUT'||busy)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo()}
 });
 function chosen(){return selected?pages.filter(p=>selected.has(p)):pages}
 function normalizeRange(){
  if(!selected)return '';
  const out=[];
  for(let i=0;i<pages.length;i++){
   if(!selected.has(pages[i]))continue;
   const start=i+1;
   while(selected.has(pages[i+1]))i++;
   out.push(start===i+1?String(start):start+'–'+(i+1))
  }
  return out.join(', ')
 }
 function status(keepText=false){
  const n=pages.length;
  if(!keepText){
   invalid='';
   if(selected){selected=new Set(chosen());if(selected.size===n)selected=null}
   range.value=normalizeRange()
  }
  const count=selected?selected.size:n;
  const err=invalid||(n&&!count?'Отметь хотя бы одну страницу.':'');
  range.placeholder=selected&&!count?'Ничего не выбрано':'Все страницы';
  range.setAttribute('aria-invalid',String(!!err));
  range.disabled=!n;
  $('rangeInfo').classList.toggle('warning',!!err);
  $('rangeInfo').textContent=err||initialHint;
  $('mergeBadge').textContent=n;$('mergeBadge').hidden=!n;
  $('mergeDrop').hidden=!!n;$('mergeList').hidden=!n;
  $('mergeCount').textContent=label(sources.length);
  $('totalPages').textContent=n;
  $('mergeTotal').textContent=!n?'Добавь PDF':invalid?'Проверь номера':'Выбрано '+count+' из '+n;
  $('undoMerge').disabled=!history.length;
  $('mergeRestore').hidden=!!n||!history.length;
  $('mergeAll').disabled=!n;
  $('mergeAll').textContent=n&&!invalid&&count===n?'Снять все':'Выбрать все';
  for(const id of ['previewMerge','downloadMerge','splitPages','mergeToCompress'])$(id).disabled=!!err||!count;
  for(const p of pages){
   const on=!selected||selected.has(p);
   p.box.checked=on;p.card.classList.toggle('omitted',!on)
  }
  info()
 }
 function parseField(){
  const s=range.value.trim().replace(/[–—−]/g,'-').replace(/\s*-\s*/g,'-');
  invalid='';
  if(!s){selected=null;status(true);return}
  const set=new Set();
  for(const part of s.split(/\s*[,;]\s*|\s+/)){
   const match=/^(\d+)(?:-(\d+))?$/.exec(part);
   if(!match){invalid='Введи номера или диапазон, например 1, 3–5.';break}
   const a=+match[1],b=+(match[2]||match[1]);
   if(a<1||b>pages.length||b<a){invalid='Укажи номера от 1 до '+pages.length+' в возрастающих диапазонах.';break}
   for(let i=a;i<=b;i++)set.add(pages[i-1])
  }
  if(!invalid)selected=set.size===pages.length?null:set;
  status(true)
 }
 range.oninput=parseField;
 range.onkeydown=e=>{if(e.key==='Enter'&&!invalid){range.blur();status()}};
 $('mergeAll').onclick=()=>{selected=!invalid&&!selected?new Set():null;status()};
 name.onfocus=()=>name.select();
 name.onblur=()=>{name.value=safeName(name.value,'Документ');name.scrollLeft=0};
 name.oninput=()=>info();
 name.onkeydown=e=>{if(e.key==='Enter')name.blur()};
 $('editMergeName').onclick=()=>{name.focus();name.select()};
 function setColor(el,src){
  const [bg,ink]=palette[src.id%palette.length];
  el.style.setProperty('--tintBg',bg);el.style.setProperty('--tintInk',ink)
 }
 function clearDrag(){
  picked=null;
  $('mergeBoard').querySelectorAll('.target,.dragging').forEach(el=>el.classList.remove('target','dragging'))
 }
 function drag(el,kind,item,move){
  el.ondragstart=e=>{
   if(busy){e.preventDefault();return}
   picked={kind,item};e.dataTransfer.effectAllowed='move';
   e.dataTransfer.setData('application/x-list-merge',kind);el.classList.add('dragging')
  };
  el.ondragover=e=>{
   if(picked?.kind!==kind||picked.item===item||fileDrag(e))return;
   e.preventDefault();e.dataTransfer.dropEffect='move';el.classList.add('target')
  };
  el.ondragleave=e=>{if(!el.contains(e.relatedTarget))el.classList.remove('target')};
  el.ondrop=e=>{
   if(picked?.kind!==kind||fileDrag(e))return;
   e.preventDefault();const obj=picked.item;clearDrag();move(obj,item)
  };
  el.ondragend=clearDrag
 }
 function moveFile(src,dest){
  const i=sources.indexOf(src),j=sources.indexOf(dest);if(i===j||i<0||j<0)return;
  snapshot();
  const group=pages.filter(p=>p.src===src);
  pages=pages.filter(p=>p.src!==src);
  const at=i<j?pages.findLastIndex(p=>p.src===dest)+1:pages.findIndex(p=>p.src===dest);
  pages=pages.slice(0,at).concat(group,pages.slice(at));
  sources.splice(i,1);sources.splice(j,0,src);redraw()
 }
 function movePage(p,dest){
  const i=pages.indexOf(p),j=pages.indexOf(dest);if(i===j||i<0||j<0)return;
  snapshot();pages.splice(i,1);pages.splice(j,0,p);redraw();p.card.scrollIntoView({block:'nearest'})
 }
 function remove(condition){
  snapshot();pages=pages.filter(p=>!condition(p));
  const remaining=new Set(pages.map(p=>p.src));sources=sources.filter(src=>remaining.has(src));
  redraw()
 }
 function sourceRow(src,i){
  const row=$('mergeSourceTemplate').content.firstElementChild.cloneNode(true),find=s=>row.querySelector(s);
  setColor(row,src);find('.sourceKey').textContent=i+1;
  find('b').textContent=src.file.name;find('b').title=src.file.name;
  const kept=pages.filter(p=>p.src===src).length;
  find('small').textContent=(kept===src.count?kept:kept+' из '+src.count)+' стр. · '+size(src.file.size);
  find('.fileBefore').disabled=i===0;find('.fileAfter').disabled=i===sources.length-1;
  find('.fileBefore').onclick=()=>moveFile(src,sources[i-1]);
  find('.fileAfter').onclick=()=>moveFile(src,sources[i+1]);
  find('.fileRemove').onclick=()=>remove(p=>p.src===src);
  row.querySelectorAll('button').forEach(b=>b.setAttribute('aria-label',b.title+' '+(i+1)));
  drag(row,'source',src,moveFile);return row
 }
 function pageCard(p){
  const el=$('mergeCardTemplate').content.firstElementChild.cloneNode(true);
  const find=s=>el.querySelector(s);
  p.card=el;p.box=find('input');p.canvas=find('canvas');
  setColor(el,p.src);
  find('.fromPage').textContent='Стр. '+(p.index+1);
  find('.pageOrigin').title=p.src.file.name+', стр. '+(p.index+1);
  p.box.onchange=()=>{
   if(!selected)selected=new Set(pages);
   if(p.box.checked)selected.add(p);else selected.delete(p);
   status()
  };
  find('.pageBefore').onclick=()=>movePage(p,pages[pages.indexOf(p)-1]);
  find('.pageAfter').onclick=()=>movePage(p,pages[pages.indexOf(p)+1]);
  find('.pageTurn').onclick=()=>{snapshot();p.turn=(p.turn+1)%4;redraw()};
  find('.pageDrop').onclick=()=>remove(q=>q===p);
  find('.openPage').onclick=()=>output('inspect',p);
  drag(el,'page',p,movePage);return el
 }
 function redraw(){
  cache=null;
  $('mergeSources').replaceChildren(...sources.map(sourceRow));
  const nums=new Map(sources.map((src,i)=>[src,i+1]));
  grid.replaceChildren(...pages.map((p,i)=>{
   const el=p.card||pageCard(p);
   el.querySelector('.openPage b').textContent=i+1;
   el.querySelector('.sourceKey').textContent=nums.get(p.src);
   el.querySelector('.pageBefore').disabled=i===0;el.querySelector('.pageAfter').disabled=i===pages.length-1;
   el.querySelectorAll('button').forEach(b=>b.setAttribute('aria-label',b.title+', '+(i+1)));
   p.box.setAttribute('aria-label','Включить страницу '+(i+1));
   p.canvas.style.transform='rotate('+p.turn*90+'deg)';
   p.canvas.classList.toggle('sideways',p.turn%2===1);
   return el
  }));
  status()
 }

 async function thumbnails(src,items){
  let task;
  try{
   if(!viewLib)viewLib=prepareViewer();
   const api=await viewLib;
   task=api.getDocument({data:new Uint8Array(await src.file.arrayBuffer()),isEvalSupported:false,useWorkerFetch:false,useWasm:false,useSystemFonts:true,enableXfa:false,verbosity:0});
   task.onPassword=()=>task.destroy().catch(()=>{});
   const doc=await task.promise;
   for(const p of items){
    let page;
    const hint=p.card.querySelector('.openHint');
    try{
     if(!sources.includes(src)&&!history.some(h=>h.sources.includes(src)))break;
     page=await doc.getPage(p.index+1);
     const rect=page.getViewport({scale:1});
     const vp=page.getViewport({scale:335/Math.max(rect.width,rect.height)});
     const c=p.canvas;c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
     await page.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp,background:'#fff'}).promise;
     hint.hidden=true
    }catch{hint.textContent='Стр. '+(p.index+1)}
    finally{page?.cleanup()}
   }
  }catch{items.forEach(p=>p.card.querySelector('.openHint').textContent='Стр. '+(p.index+1))}
  finally{if(task)await task.destroy().catch(()=>{})}
 }
 async function add(files,transfer=false){
  if(!files.length)return;
  if(transfer){
   openMode('merge');files=files.filter(file=>!sources.some(s=>s.file===file));
   if(!files.length){flash('Файлы уже в списке.');return}
  }
  await run('Читаю PDF…',async()=>{
   const checks=await engineRun({inspect:true,files});
   const errors=[],imports=[];
   checks.forEach(({count,error,form},i)=>{
    const file=files[i];
    if(error){errors.push('«'+file.name+'» — '+error+'.');return}
    const src={file,count,id:seq++,form};
    const parts=Array.from({length:count},(_,index)=>({index,src,turn:0}));
    if(!imports.length&&pages.length)snapshot();
    imports.push([src,parts]);sources.push(src);pages=pages.concat(parts)
   });
   if(imports.length){
    redraw();
    for(const [src,items] of imports)renderQueue=renderQueue.then(()=>thumbnails(src,items)).catch(()=>{});
    if(selected)info('Добавленные страницы пока без галочек. Выбери нужные или нажми «Выбрать все».')
   }
   if(sources.some(s=>s.form))errors.push('В документе есть поля формы. Проверь их перед сохранением. Подписи могут не сохраниться.');
   $('mergeErrors').hidden=!errors.length;
   $('mergeErrors').textContent=errors.join(' ');
   if(checks.some(x=>x.error))flash('Не все файлы удалось добавить. Проверь список.')
  })
 }
 function output(type,focus=null){
  if(busy||!pages.length||(!focus&&invalid))return;
  const list=focus?pages:chosen();
  if(!list.length)return;
  const split=type==='split',base=safeName(name.value,'Документ');
  const plan=list.map(p=>[sources.indexOf(p.src),p.index,p.turn]);
  const key=JSON.stringify(plan);
  run(split?'Разделяю страницы…':'Подготавливаю PDF…',async()=>{
   if(!split&&cache?.key===key&&cache.file.name===base+'.pdf'){
    deliver(type,cache.file,list,focus);return
   }
   const result=await engineRun({files:sources.map(s=>s.file),plan,split});
   if(split){
    progress('Упаковываю PDF в ZIP…');
    const pageNumbers=new Map(pages.map((p,i)=>[p,i+1]));
    const digits=Math.max(2,String(pages.length).length);
    const files=result.map((blob,i)=>({blob,name:base+' — '+String(pageNumbers.get(list[i])).padStart(digits,'0')+'.pdf'}));
    const archive=await zip(files);
    if(cancelled)return;
    saveBlob(archive,base+'.zip');info('Готово. В ZIP — '+label(files.length)+', '+size(archive.size)+'.')
   }else{
    const file=new File([result],base+'.pdf',{type:'application/pdf'});
    cache={file,key};deliver(type,file,list,focus)
   }
  })
 }
 function deliver(type,file,list,focus){
  if(type==='view'||type==='inspect')preview({file},focus?list.indexOf(focus)+1:1);
  else if(type==='compress')sendToCompression(file);
  else{
   saveBlob(file,file.name);
   info('Готово. '+list.length+' стр. · '+size(file.size)+'. Проверь загрузки.')
  }
 }
 $('mergeDrop').onclick=$('addMerge').onclick=()=>$('mergeFiles').click();
 $('mergeFiles').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';add(files)};
 $('clearMerge').onclick=()=>{remove(()=>true);$('mergeErrors').hidden=true};
 $('jumpMerge').onclick=()=>$('mergeSettings').scrollIntoView({block:'start'});
 $('previewMerge').onclick=()=>output('view');
 $('downloadMerge').onclick=()=>output('download');
 $('mergeToCompress').onclick=()=>output('compress');
 $('splitPages').onclick=()=>output('split');
 status();
 return {add}
})();

const convertOffice=(()=>{
 const wait=()=>new Promise(ok=>setTimeout(ok,0));
 const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
 const bad=message=>{throw new Error(message)};
 const all=(root,tag)=>Array.from(root?.getElementsByTagNameNS('*',tag)||[]);
 const children=(node,tag)=>[...(node?.children||[])].filter(x=>!tag||x.localName===tag);
 const first=(node,tag)=>node?.getElementsByTagNameNS('*',tag)[0];
 const child=(node,tag)=>children(node,tag)[0];
 function attr(node,name,fallback=''){
  if(!node)return fallback;
  return node.getAttribute(name)??[...node.attributes].find(a=>a.localName===name)?.value??fallback
 }
 const val=(node,name,fallback='')=>attr(child(node,name),'val',fallback);
 const textOf=(node)=>all(node,'t').filter(t=>!t.childElementCount).map(t=>t.textContent).join('');
 const decoder=new TextDecoder();
 const suffix=f=>f.name.split('.').at(-1).toLowerCase();
 const officeLimit=96*1024*1024;
 function decode(bytes){
  if(bytes[0]===0xff&&bytes[1]===0xfe)return new TextDecoder('utf-16le').decode(bytes);
  if(bytes[0]===0xfe&&bytes[1]===0xff)return new TextDecoder('utf-16be').decode(bytes);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch{return new TextDecoder('windows-1251').decode(bytes)}
 }
 function resolve(from,relative){
  const parts=relative.startsWith('/')?[]:from.split('/').slice(0,-1);
  for(const part of relative.replaceAll('\\','/').split('/')){
   if(!part||part==='.')continue;
   if(part==='..'){if(!parts.length)return '';parts.pop()}else parts.push(part)
  }
  return parts.join('/')
 }
 async function zipReader(file){
  const bytes=new Uint8Array(await file.arrayBuffer()),raw=new DataView(bytes.buffer);
  const u32=i=>raw.getUint32(i,true),u16=i=>raw.getUint16(i,true);
  const entries=new Map(),cache=new Map();
  let end=bytes.length-22,remaining=officeLimit;
  while(end>=Math.max(0,bytes.length-65557)&&u32(end)!==0x06054b50)end--;
  if(end<0||u32(end)!==0x06054b50)bad('Не удалось прочитать документ. Проверь формат и защиту паролем.');
  const count=u16(end+10);
  if(count>12000)bad('Слишком много объектов в документе.');
  let at=u32(end+16);
  for(let n=0;n<count;n++){
   if(u32(at)!==0x02014b50)bad('Повреждена структура файла.');
   const len=u16(at+28),path=decoder.decode(bytes.subarray(at+46,at+46+len));
   entries.set(path,{size:u32(at+24),packed:u32(at+20),pos:u32(at+42),method:u16(at+10),enc:u16(at+8)&1});
   at+=46+len+u16(at+30)+u16(at+32)
  }
  async function get(path){
   if(cache.has(path))return cache.get(path);
   const item=entries.get(path);if(!item)return null;
   const {pos,size,method,packed,enc}=item;
   if(enc||![0,8].includes(method))bad('Файл защищён или использует неподдерживаемое сжатие.');
   if(size>remaining||size>32*1024*1024)bad('Документ слишком большой после распаковки.');
   if(u32(pos)!==0x04034b50)bad('Не удалось прочитать документ.');
   const start=pos+30+u16(pos+26)+u16(pos+28);
   const data=bytes.subarray(start,start+packed);
   let result=data;
   if(method===8){
    result=new Uint8Array(size);
    const r=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let i=0;
    try{
     while(true){const {done,value}=await r.read();if(done)break;if(i+value.length>size)bad('Неверный размер данных.');result.set(value,i);i+=value.length}
     if(i!==size)bad('Не все данные прочитаны.')
    }finally{r.cancel().catch(()=>{})}
   }
   if(result.length!==size)bad('Неверный размер данных.');
   remaining-=size;cache.set(path,result);return result
  }
  async function xml(path){
   const b=await get(path);if(!b)return null;
   if(b.length>12000000)bad('Слишком большой раздел документа.');
   const s=decode(b);if(/<!DOCTYPE|<!ENTITY/i.test(s))bad('Недопустимая структура XML.');
   const out=new DOMParser().parseFromString(s,'application/xml');
   if(first(out,'parsererror'))bad('Ошибка в структуре документа.');
   return out.documentElement
  }
  async function rels(path){
   const r=await xml(resolve(path,'_rels/'+path.split('/').pop()+'.rels')),out=new Map();
   for(const rel of children(r,'Relationship')){
    const dest=attr(rel,'Target');
    if(attr(rel,'TargetMode')==='External'||/^[a-z][\w+.-]*:|^\/\//i.test(dest))continue;
    out.set(attr(rel,'Id'),resolve(path,dest))
   }
   return out
  }
  return {xml,rels,get,has:key=>entries.has(key)}
 }
 let library;
 async function moduleOf(data){
  const url=jsFile(['const exports={}; const module={exports};\n',await unpack(data),'\nexport default module.exports;']);
  try{return (await import(url)).default}finally{URL.revokeObjectURL(url)}
 }
 async function init(){
  const [api,kit,regular,bold]=await Promise.all([moduleOf(assets.lib),moduleOf(assets.fontkit),unpack(assets.regular),unpack(assets.bold)]);
  return {api,kit,regular,bold}
 }
 async function context(progress){
  if(!library)library=init();
  const {api,kit,regular,bold}=await library;
  const pdf=await api.PDFDocument.create();pdf.registerFontkit(kit);
  pdf.setProducer('List PDF');pdf.setCreator('List PDF');
  const normal=await pdf.embedFont(regular,{subset:true}),strong=await pdf.embedFont(bold,{subset:true});
  const valid=new Set(normal.getCharacterSet()),notes=new Set(),memo=new Map(),images=new Map();
  let total=0;
  const note=s=>notes.add(s);
  function clean(s){
   return String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u200b]/g,'').replace(/\t/g,'    ').replace(/[^\x20-\x7e\n]/gu,c=>{
    if(valid.has(c.codePointAt(0)))return c;
    note('Некоторые символы заменены на □.');return '□'
   })
  }
  const font=run=>run.bold?strong:normal;
  function width(s,r){
   const k=(r.bold?'b':'n')+s;
   if(!memo.has(k)){
    if(memo.size>40000)memo.clear();
    memo.set(k,font(r).widthOfTextAtSize(s,1))
   }
   return memo.get(k)*r.size
  }
  const color=hex=>{
   const value=parseInt(/^[0-9a-f]{6}$/i.test(hex)?hex:'20272B',16);
   return api.rgb((value>>16)/255,((value>>8)&255)/255,(value&255)/255)
  };
  function wrap(runs,maxWidth){
   const lines=[];
   let line={pieces:[],w:0,sz:0};
   const flush=()=>{lines.push(line);line={pieces:[],w:0,sz:0}};
   function append(txt,r,w){
    const last=line.pieces.at(-1);
    if(last&&last.run===r)last.s+=txt;
    else line.pieces.push({s:txt,x:line.w,run:r});
    line.w+=w;line.sz=Math.max(line.sz,r.size)
   }
   for(const r of runs){
    const s=clean(r.s);
    for(const word of s.match(/[^\s]+|[^\S\n]+|\n/g)||[]){
     if(word==='\n'){line.sz=Math.max(r.size,line.sz);flush();continue}
     const ws=/^\s/.test(word);
     const w=word.length>600?Infinity:width(word,r);
     if(line.w+w>maxWidth&&line.w>0){flush();if(ws)continue}
     if(w<=maxWidth){append(word,r,w);continue}
     for(const letter of word){
      const advance=width(letter,r);
      if(line.w+advance>maxWidth&&line.w>0)flush();
      append(letter,r,advance)
     }
    }
   }
   if(line.pieces.length||!lines.length)flush();return lines
  }
  function drawLine(page,line,x,top,max,align='left'){
   const shift=align==='center'||align==='ctr'?(max-line.w)/2:align==='right'||align==='r'?max-line.w:0;
   for(const t of line.pieces){
    if(!t.s.trim())continue;
    page.drawText(t.s,{x:x+Math.max(0,shift)+t.x,y:page.getHeight()-top-line.sz,font:font(t.run),size:t.run.size,color:color(t.run.color),...(t.run.italic?{ySkew:api.degrees(10)}:{})})
   }
  }
  function page(w,h){
   if(pdf.getPageCount()>=600)bad('Больше 600 страниц. Попробуй разделить документ.');
   return pdf.addPage([w,h])
  }
  async function picture(input,path){
   if(images.has(path))return images.get(path);
   const fail=()=>{note('Некоторые изображения не поддерживаются.');return null};
   if(!path||!/\.(png|jpe?g|bmp|webp|gif)$/i.test(path))return fail();
   const bytes=await input.get(path);if(!bytes)return fail();
   let bitmap;
   try{
    bitmap=await createImageBitmap(new Blob([bytes]));
    const W=bitmap.width,H=bitmap.height;
    if(W*H>32e6)return fail();
    const scale=Math.min(1,2350/Math.max(W,H));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(W*scale));canvas.height=Math.max(1,Math.round(H*scale));
    total+=canvas.width*canvas.height;if(total>100e6)return fail();
    const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const png=/\.png$/i.test(path)&&W*H<3000000;
    const blob=await new Promise(ok=>canvas.toBlob(ok,png?'image/png':'image/jpeg',.91));
    canvas.width=canvas.height=1;
    const im=await (png?pdf.embedPng(await blob.arrayBuffer()):pdf.embedJpg(await blob.arrayBuffer()));
    images.set(path,im);return im
   }catch{return fail()}finally{bitmap?.close()}
  }
  return {api,pdf,page,progress,note,notes,picture,drawLine,wrap,color}
 }

function documentFlow(ctx,format={}){
  const W=format.W||595.28,H=format.H||841.89;
  const left=format.left||49,right=format.right||49,top=format.top||49,bottom=H-(format.bottom||49);
  const max=W-left-right;
  let page=null,y=top;
  function next(){page=ctx.page(W,H);y=top}
  function space(h){if(!page||y+h>bottom)next()}
  function paragraph(runs,align='left',before=0,after=5,indent=0){
   const area=Math.max(50,max-indent);
   const lines=ctx.wrap(runs,area);y+=before;
   for(const line of lines){
    const h=(line.sz||runs[0]?.size||11)*1.32;
    space(h);ctx.drawLine(page,line,left+indent,y,area,align);y+=h
   }
   y+=after
  }
  function picture(image,width,height){
   if(!image)return;
   const w=width||image.width*.64,h=height||w*image.height/image.width;
   const k=Math.min(1,max/w,(bottom-top-8)/h);
   space(h*k+5);
   page.drawImage(image,{x:left+(max-w*k)/2,y:H-y-h*k,width:w*k,height:h*k});y+=h*k+6
  }
  function table(rows){
   if(!rows.length)return;
   const n=Math.max(...rows.map(r=>r.length));
   if(!n)return;
   const col=max/n,sz=clamp(col/9,6.8,10),lh=sz*1.35;
   rows.forEach((row,i)=>{
    const cells=row.map(t=>ctx.wrap([{s:t,size:sz,bold:i===0}],Math.max(1,col-9)));
    const lines=Math.max(1,...cells.map(a=>a.length));let at=0;
    if(lines*lh+9<bottom-top)space(lines*lh+9);
    while(at<lines){
     space(lh+9);
     const take=Math.min(lines-at,Math.max(1,Math.floor((bottom-y-8)/lh)));
     const height=take*lh+8;
     for(let j=0;j<n;j++){
      const x=left+j*col;
      page.drawRectangle({x,y:H-y-height,width:col,height,borderWidth:.55,borderColor:ctx.color('A0ABA8'),color:ctx.color(i?'FFFFFF':'E7F2EE')});
      (cells[j]||[]).slice(at,at+take).forEach((line,k)=>ctx.drawLine(page,line,x+4,y+4+lh*k,col-8))
     }
     at+=take;y+=height
    }
   });
   y+=9
  }
  return {next,paragraph,picture,table,get used(){return !!page}}
 }
 async function plainFile(ctx,file){
  const s=decode(new Uint8Array(await file.arrayBuffer())).replace(/\r\n?/g,'\n');
  if(!s.trim()||s.includes('\0'))bad('Файл пуст или не содержит обычного текста.');
  const flow=documentFlow(ctx),md=['md','markdown'].includes(suffix(file));
  let i=0;
  for(const para of s.split('\n')){
   if(++i%80===0){ctx.progress('Набираю текст…');await wait()}
   const match=md&&/^(#{1,6})\s+(.+)/.exec(para);
   const blocks=(match?match[2]:para).split('\f');
   blocks.forEach((line,j)=>{
    if(j)flow.next();
    flow.paragraph([{s:line,size:match?Math.max(13,22-match[1].length*2):11.5,bold:!!match}], 'left',match?7:0,match?6:1)
   })
  }
 }
 function inlineMath(node){
  if(node.localName==='t')return node.textContent;
  const part=k=>{const el=child(node,k);return el?inlineMath(el):''};
  if(node.localName==='f')return '('+part('num')+')/('+part('den')+')';
  if(node.localName==='sSup')return part('e')+'^('+part('sup')+')';
  if(node.localName==='sSub')return part('e')+'_'+part('sub');
  if(node.localName==='rad')return '√('+part('e')+')';
  return children(node).map(inlineMath).join('')
 }
 async function wordFile(ctx,archive){
  const path='word/document.xml',body=first(await archive.xml(path),'body');
  if(!body)bad('В DOCX не найден основной текст.');
  const links=await archive.rels(path),styles=await archive.xml('word/styles.xml');
  const st=new Map(all(styles,'style').map(s=>[attr(s,'styleId'),s]));
  const sect=first(body,'sectPr'),paper=child(sect,'pgSz'),m=child(sect,'pgMar');
  const W=clamp(+attr(paper,'w')/20||595.28,300,1500),H=clamp(+attr(paper,'h')/20||841.89,300,1800);
  const margin=k=>clamp(+attr(m,k)/20||50,12,Math.min(W,H)/4);
  const flow=documentFlow(ctx,{W,H,left:margin('left'),right:margin('right'),top:margin('top'),bottom:margin('bottom')});
  const defaults=first(first(styles,'rPrDefault'),'rPr');
  let i=0;
  async function diagram(link){
   const data=await archive.xml(link);
   const nodes=new Map(),edges=new Map(),reached=new Set(),visited=new Set();
   for(const node of children(first(data,'ptLst'),'pt')){
    nodes.set(attr(node,'modelId'),textOf(node).trim())
   }
   for(const e of children(first(data,'cxnLst'),'cxn').sort((a,b)=>+attr(a,'srcOrd')-attr(b,'srcOrd'))){
    if(attr(e,'type','parOf')!=='parOf')continue;
    const from=attr(e,'srcId'),to=attr(e,'destId');
    if(!edges.has(from))edges.set(from,[]);
    edges.get(from).push(to);reached.add(to)
   }
   function walkNode(id,level){
    if(visited.has(id)||level>50)return;
    visited.add(id);
    const text=nodes.get(id);
    if(text)flow.paragraph([{s:(level?'•  ':'')+text,size:11,bold:level<2}], 'left',1,3,Math.min(96,level*14));
    for(const to of edges.get(id)||[])walkNode(to,level+(text?1:0))
   }
   for(const key of nodes.keys())if(!reached.has(key))walkNode(key,0);
   for(const key of nodes.keys())walkNode(key,0);
   ctx.note('Схема SmartArt представлена списком.')
  }
  const setOn=(pr,tag)=>!!child(pr,tag)&&!['false','0','off'].includes(val(pr,tag));
  async function para(p){
   const prop=child(p,'pPr'),styleId=val(prop,'pStyle'),style=st.get(styleId);
   const heading=/heading|title|заголовок/i.test(styleId+' '+val(style,'name'));
   const sty=child(style,'rPr'),align=val(prop,'jc')||val(child(style,'pPr'),'jc');
   const spacing=child(prop,'spacing');
   const base=clamp(+val(sty,'sz')/2||(heading?16:+val(defaults,'sz')/2||11.5),7,36);
   const indent=clamp(+attr(child(prop,'ind'),'left')/20,0,W*.35);
   const linkRuns=[],content=[];
   function collect(n){
    for(const a of children(n)){
     if(['r','oMath'].includes(a.localName))content.push(a);
     else if(['hyperlink','ins','smartTag','sdt','sdtContent','fldSimple','oMathPara'].includes(a.localName))collect(a)
    }
   }
   collect(p);
   if(child(prop,'numPr'))linkRuns.push({s:'•  ',size:base});
   function flush(){
    if(!linkRuns.length)return;
    flow.paragraph(linkRuns.splice(0),align,clamp(+attr(spacing,'before')/20,0,24),spacing?.hasAttribute('w:after')?clamp(+attr(spacing,'after')/20,0,30):heading?7:3,indent)
   }
   if(setOn(prop,'pageBreakBefore')&&flow.used)flow.next();
   let hasItem=false;
   for(const r of content){
    if(r.localName==='oMath'){
     linkRuns.push({s:inlineMath(r),size:base});ctx.note('Формулы записаны в одну строку.');continue
    }
    const pr=child(r,'rPr');
    const run={bold:setOn(pr,'b')||setOn(sty,'b')||heading,italic:setOn(pr,'i')||setOn(sty,'i'),size:clamp(+val(pr,'sz')/2||base,6,54),color:val(pr,'color')||val(sty,'color')};
    for(const c of children(r)){
     const kind=c.localName;
     if(kind==='t')linkRuns.push({...run,s:c.textContent});
     if(kind==='tab')linkRuns.push({...run,s:'    '});
     if(kind==='br'||kind==='cr'){
      if(attr(c,'type')==='page'){flush();flow.next();hasItem=true}
      else linkRuns.push({...run,s:'\n'})
     }
     if(['drawing','pict','object','AlternateContent'].includes(kind)){
      flush();hasItem=true;
      const link=attr(first(c,'blip'),'embed')||attr(first(c,'imagedata'),'id'),ext=first(c,'extent');
      const graph=links.get(attr(first(c,'relIds'),'dm'));
      if(graph)await diagram(graph);
      else if(link)flow.picture(await ctx.picture(archive,links.get(link)),+attr(ext,'cx')/12700,+attr(ext,'cy')/12700);
      else if(textOf(c))flow.paragraph([{s:textOf(c),size:base}]);
      else ctx.note('Не все встроенные объекты поддерживаются.')
     }
    }
   }
   if(linkRuns.length)flush();else if(!hasItem)flow.paragraph([{s:'',size:base}],'left',0,0)
  }
  async function walk(container){
   for(const node of children(container)){
    if(++i%25===0){ctx.progress('Собираю Word · '+ctx.pdf.getPageCount()+' стр.');await wait()}
    if(node.localName==='p')await para(node);
    if(node.localName==='sdt')await walk(child(node,'sdtContent'));
    if(node.localName==='tbl'){
     const rows=children(node,'tr').map(row=>children(row,'tc').map(cell=>all(cell,'p').map(textOf).join('\n')));
     if(rows.some(r=>r.length>14))ctx.note('Широкая таблица упрощена.');
     if(first(node,'drawing'))ctx.note('В таблицах сохранён только текст.');
     flow.table(rows.map(r=>r.length>14?[r.join('   |   ')]:r))
    }
   }
  }
  await walk(body)
 }

async function slidesFile(ctx,archive){
  const pres=await archive.xml('ppt/presentation.xml'),refs=await archive.rels('ppt/presentation.xml');
  const dim=child(pres,'sldSz'),sW=+attr(dim,'cx')||12192000,sH=+attr(dim,'cy')||6858000;
  const scale=Math.min(1/12700,1800/Math.max(sW,sH)),W=sW*scale,H=sH*scale;
  if(Math.min(W,H)<100)bad('Некорректный размер слайда.');
  const ids=children(child(pres,'sldIdLst'),'sldId');
  if(!ids.length)bad('Не найдены слайды презентации.');
  const palette={tx1:'202831',tx2:'34445A',bg1:'FFFFFF',bg2:'ECEFF1',dk1:'000000',lt1:'FFFFFF',accent1:'2673B7',accent2:'ED7D31'};
  const theme=await archive.xml('ppt/theme/theme1.xml');
  for(const entry of children(first(theme,'clrScheme'))){
   palette[entry.localName]=attr(first(entry,'srgbClr'),'val')||attr(first(entry,'sysClr'),'lastClr')||palette[entry.localName]
  }
  function fill(n,def){
   if(!n)return def;
   const val=attr(first(n,'srgbClr'),'val')||palette[attr(first(n,'schemeClr'),'val')];
   return val||def
  }
  function readable(c){
   if(!c)return '202733';
   return [.2126,.7152,.0722].reduce((r,f,i)=>r+f*parseInt(c.slice(i*2,i*2+2),16),0)<122?'FFFFFF':'202733'
  }
  for(const [i,id] of ids.entries()){
   ctx.progress('Слайд '+(i+1)+' из '+ids.length);await wait();
   const path=refs.get(attr(id,'r:id'))||'ppt/slides/slide'+(i+1)+'.xml';
   const slide=await archive.xml(path);if(!slide)bad('Не удалось прочитать слайд '+(i+1)+'.');
   const links=await archive.rels(path),layoutPath=[...links.values()].find(s=>s.includes('/slideLayouts/'));
   const layout=layoutPath?await archive.xml(layoutPath):null;
   const plc=all(layout,'sp');
   const bg=first(slide,'bg')||first(layout,'bg'),back=fill(bg,'FFFFFF');
   const page=ctx.page(W,H);
   function rect(x,y,w,h,hex){if(w>0&&h>0)page.drawRectangle({x,y:H-y-h,width:w,height:h,color:ctx.color(hex)})}
   rect(0,0,W,H,back);
   const backdrop=first(bg,'blip');
   if(backdrop){
    const pic=await ctx.picture(archive,links.get(attr(backdrop,'embed')));
    if(pic)page.drawImage(pic,{x:0,y:0,width:W,height:H})
   }
   function renderText(box,paras,isTitle,ink,anchor){
    if(!paras.length)return;
    const inset=Math.min(6,box.w/8,box.h/10);
    const maxW=Math.max(2,box.w-inset*2),maxH=Math.max(2,box.h-inset*2);
    const base=isTitle?Math.min(32,H*.069):Math.min(19,H*.041);
    const models=paras.map(p=>{
     const pp=child(p,'pPr'),def=child(pp,'defRPr'),runs=[];
     const bullet=first(pp,'buChar');
     if(bullet)runs.push({s:'•  ',size:base,color:ink});
     for(const r of children(p)){
      if(r.localName==='br')runs.push({s:'\n',size:base,color:ink});
      if(!['r','fld'].includes(r.localName))continue;
      const rp=child(r,'rPr');
      runs.push({s:textOf(r),bold:attr(rp,'b',isTitle?'1':'0')==='1',italic:attr(rp,'i')==='1',
       size:clamp((+attr(rp,'sz')||+attr(def,'sz'))/100||base,4,125),
       color:fill(child(rp,'solidFill'),fill(child(def,'solidFill'),ink))})
     }
     return {runs,align:attr(pp,'algn',isTitle?'ctr':'l')}
    });
    let factor=1,lines=[],height=0;
    for(let n=0;n<12;n++){
     lines=[];height=0;
     for(const para of models){
      const adjusted=para.runs.map(r=>({...r,size:r.size*factor}));
      for(const line of ctx.wrap(adjusted,maxW)){
       const h=(line.sz||base*factor*.65)*1.23;lines.push({line,align:para.align,h});height+=h
      }
     }
     if(height<=maxH)break;
     factor*=Math.min(.94,Math.sqrt(maxH/height))
    }
    let y=box.y+inset+Math.max(0,maxH-height)*(anchor==='b'?1:(anchor==='ctr'||isTitle?0.5:0));
    for(const l of lines){ctx.drawLine(page,l.line,box.x+inset,y,maxW,l.align);y+=l.h}
   }
   async function shapes(tree,tx,depth){
    if(depth>10)return;
    const shapes=children(tree).filter(n=>['sp','pic','graphicFrame','grpSp','cxnSp'].includes(n.localName));
    let unknown=0;
    for(const el of shapes){
     const kind=el.localName,ph=first(el,'ph'),index=attr(ph,'idx'),type=attr(ph,'type');
     const title=['title','ctrTitle'].includes(type);
     const model=ph?plc.find(q=>{const p=first(q,'ph');return !!p&&(index?attr(p,'idx')===index:attr(p,'type')===type)}):null;
     const prop=child(el,kind==='grpSp'?'grpSpPr':'spPr');
     const transform=child(prop,'xfrm')||child(el,'xfrm')||first(model,'xfrm');
     const off=child(transform,'off'),ext=child(transform,'ext');
     const box=ext?{x:tx.x+tx.sx*+attr(off,'x'),y:tx.y+tx.sy*+attr(off,'y'),w:tx.sx*+attr(ext,'cx'),h:tx.sy*+attr(ext,'cy')}:
       {x:W*.055,y:title?H*.04:H*(.24+.12*unknown++),w:W*.89,h:title?H*.16:H*.63};
     const {x,y,w,h}=box;
     if(![x,y,w,h].every(Number.isFinite)||w<0||h<0)continue;
     if(kind==='grpSp'){
      const co=child(transform,'chOff'),ce=child(transform,'chExt');
      const sx=w/+attr(ce,'cx')||tx.sx,sy=h/+attr(ce,'cy')||tx.sy;
      await shapes(el,ce?{x:x-sx*+attr(co,'x'),y:y-sy*+attr(co,'y'),sx,sy}:tx,depth+1);
      continue
     }
     const tone=fill(child(prop,'solidFill'),null);
     if(tone){
      if(attr(child(prop,'prstGeom'),'prst')==='ellipse')page.drawEllipse({x:x+w/2,y:H-y-h/2,xScale:w/2,yScale:h/2,color:ctx.color(tone)});
      else rect(x,y,w,h,tone)
     }
     const image=first(el,'blip');
     if(image){
      const pic=await ctx.picture(archive,links.get(attr(image,'embed')));
      if(pic)page.drawImage(pic,{x,y:H-h-y,width:w,height:h})
     }
     if(first(el,'tbl')){
      const rows=all(el,'tr');
      rows.forEach((tr,ri)=>{
       const cells=children(tr,'tc');
       cells.forEach((tc,ci)=>{
        const cw=w/cells.length,rh=h/rows.length,cx=x+cw*ci,cy=y+rh*ri;
        const bg=fill(child(child(tc,'tcPr'),'solidFill'),ri?'F4F7F9':'256858');
        rect(cx,cy,cw-.7,rh-.7,bg);
        renderText({x:cx,y:cy,w:cw,h:rh},all(tc,'p'),false,readable(bg),'ctr')
       })
      });
      continue
     }
     if(kind==='graphicFrame')ctx.note('Диаграммы и сложные объекты могут отсутствовать.');
     const body=child(el,'txBody');
     if(body)renderText(box,children(body,'p'),title,readable(tone||back),attr(child(body,'bodyPr'),'anchor'))
    }
   }
   await shapes(first(slide,'spTree'),{x:0,y:0,sx:scale,sy:scale},0)
  }
  ctx.note('Оформление упрощено. Проверь слайды перед отправкой.')
 }
 async function convert(file,progress){
  const ext=suffix(file);
  if(!file.size)bad('Пустой файл.');
  if(!['docx','pptx','txt','md','markdown'].includes(ext))bad(['doc','ppt'].includes(ext)?'Сохрани файл в формате .'+ext+'x и добавь его снова.':'Поддерживаются DOCX, PPTX, TXT и MD.');
  const plain=!['docx','pptx'].includes(ext);
  if(file.size>(plain?1200000:officeLimit))bad('Файл слишком большой для локальной конвертации.');
  progress('Подготавливаю шрифты…');
  const ctx=await context(progress);await wait();
  if(plain)await plainFile(ctx,file);
  else{
   const archive=await zipReader(file);
   if(ext==='pptx')await slidesFile(ctx,archive);
   else{await wordFile(ctx,archive);ctx.note('Переносы, поля и нумерация могут отличаться от Word.')}
  }
  const pages=ctx.pdf.getPageCount();if(!pages)bad('В файле не нашлось страниц с содержимым.');
  progress('Сохраняю PDF…');await wait();
  const bytes=await ctx.pdf.save({useObjectStreams:true,addDefaultPage:false,updateFieldAppearances:false});
  return {blob:new Blob([bytes],{type:'application/pdf'}),pages,notes:[...ctx.notes].join(' ')}
 }
 return convert
})();

const docTool=(()=>{
 const list=[];let processing=false,archivingDocs=false;
 const ready=()=>list.filter(item=>item.pdf);
 function sync(){
  const n=list.length,ok=ready();
  $('docsDrop').hidden=!!n;$('docsList').hidden=!n;$('docsCount').textContent=label(n);
  $('docsBadge').hidden=!n;$('docsBadge').textContent=n;
  $('docSummary').textContent=!n?'Каждый файл станет отдельным PDF. При желании их можно объединить.':
   (processing?'Создаю PDF · ':'Готово · ')+ok.length+' из '+n+(ok.length?' · '+size(ok.reduce((s,t)=>s+t.pdf.size,0)):'');
  for(const id of ['docsSave','docsShrink','docsJoin'])$(id).disabled=processing||archivingDocs||!ok.length;
  $('docsSave').querySelector('span').textContent=archivingDocs?'Собираю архив…':ok.length>1?'Скачать ZIP':'Скачать PDF'
 }
 function files(){
  const used=new Set();
  return ready().map(item=>{
   const base=safeName(item.name.value,item.original);let title=base,num=1;
   while(used.has(title.toLowerCase()))title=base+' ('+(++num)+')';
   used.add(title.toLowerCase());title+='.pdf';
   if(item.result?.name!==title)item.result=new File([item.pdf],title,{type:'application/pdf'});
   return item.result
  })
 }
 function create(src){
  const node=$('row').content.firstElementChild.cloneNode(true),find=s=>node.querySelector(s);
  const ext=src.name.split('.').at(-1).toLowerCase(),name=find('.name'),original=safeName(src.name.replace(/\.[^.]+$/,''));
  const t={node,src,name,original,find};
  name.value=original;name.title=src.name;name.onfocus=()=>name.select();
  name.onblur=()=>{name.value=safeName(name.value,original);name.scrollLeft=0};
  name.onkeydown=e=>{if(e.key==='Enter')name.blur()};
  find('.edit').onclick=()=>{name.focus();name.select()};
  find('.info').textContent='В очереди';
  find('.mini span').textContent=ext.length>4?'MD':ext.toUpperCase();
  find('.mini').classList.add(ext.startsWith('doc')?'word':ext.startsWith('ppt')?'slide':'txt');
  for(const el of node.querySelectorAll('.peek,.save,.mini'))el.disabled=true;
  const result=()=>files()[ready().indexOf(t)];
  find('.peek').onclick=find('.mini').onclick=()=>preview({file:result()});
  find('.save').onclick=()=>{const f=result();saveBlob(f,f.name)};
  find('.save').title='Скачать PDF';
  find('.remove').onclick=()=>{list.splice(list.indexOf(t),1);node.remove();sync()};
  $('docRows').append(node);list.push(t)
 }
 async function start(){
  if(processing)return;
  processing=true;sync();
  try{
   for(let item;(item=list.find(e=>!e.seen));){
    const t=item;t.seen=true;
    const status=msg=>{t.find('.info').textContent=msg};
    const sub=t.find('.details');
    try{
     const {blob,pages,notes}=await convertOffice(t.src,status);
     t.pdf=blob;
     status(t.src.name.split('.').at(-1).toUpperCase()+' → PDF · '+pages+' стр. · '+size(blob.size));
     sub.textContent=notes;sub.hidden=!notes;t.node.classList.add('ready');
     for(const el of t.node.querySelectorAll('.peek,.save,.mini'))el.disabled=false
    }catch(err){
     status('Не удалось создать PDF');
     sub.hidden=false;sub.classList.add('warning');
     sub.textContent=/^[А-ЯЁ]/.test(err.message)?err.message:'Проверь, что документ целый и открывается без пароля.'
    }
    t.src=null;sync();await new Promise(ok=>setTimeout(ok,0))
   }
  }finally{processing=false;sync()}
 }
 function add(inputs){if(!inputs.length)return;openMode('docs');for(const src of inputs)create(src);start()}
 $('docFiles').onchange=e=>{add([...e.target.files]);e.target.value=''};
 $('docsDrop').onclick=$('moreDocs').onclick=()=>$('docFiles').click();
 $('clearDocs').onclick=()=>{list.length=0;$('docRows').replaceChildren();sync()};
 $('docsJoin').onclick=()=>mergeTool.add(files(),true);
 $('docsShrink').onclick=()=>{
  if(running||archiving){flash('Сначала дождись завершения сжатия.');return}
  openMode('pdf');addFiles(files().filter(f=>!entries.some(e=>e.file===f)))
 };
 $('docsSave').onclick=async()=>{
  const results=files();
  if(results.length===1){saveBlob(results[0],results[0].name);return}
  archivingDocs=true;sync();
  try{saveBlob(await zip(results.map(f=>({blob:f,name:f.name}))),'Документы — Лист.zip')}
  catch{flash('Скачай PDF по одному. Не получилось собрать ZIP.')}
  finally{archivingDocs=false;sync()}
 };
 sync();return {add}
})();

;(()=>{
 if(!['https:','http:'].includes(location.protocol)||!window.isSecureContext)return;
 const b=document.createElement('button');b.id='installApp';b.className='installAction';
 b.innerHTML='<svg class="icon"><use href="#i-down"/></svg><span>Установить</span>';
 b.setAttribute('aria-label','Установить приложение');b.title='Установить «Лист»';
 $('help').before(b);
 let evt=null,offline=false;
 const standalone=matchMedia('(display-mode: standalone)');
 const update=()=>{b.hidden=standalone.matches||navigator.standalone===true};
 update();standalone.addEventListener('change',update);
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();evt=e;update()});
 window.addEventListener('appinstalled',()=>{b.hidden=true;evt=null;flash('«Лист» установлен.')});
 function state(){
  $('cacheState').textContent=offline?'Приложение готово к работе без интернета.':'Офлайн-копия ещё не готова. Оставь страницу открытой с доступом к интернету.'
 }
 b.onclick=async()=>{
  if(evt){
   const current=evt;evt=null;
   try{await current.prompt();await current.userChoice;return}catch{}
  }
  $('installExplain').textContent=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1?
    'Открой сайт в Safari, нажми «Поделиться» и выбери «На экран Домой».':
    'Открой меню браузера и выбери «Установить приложение» или «Добавить на главный экран». На компьютере кнопка установки также может быть в адресной строке. Если пункта нет, открой ссылку в Chrome или Edge.';
  state();$('installHelp').showModal()
 };
 if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).then(()=>{offline=true;state()})
  .catch(()=>{flash('Не удалось сохранить приложение офлайн. Проверь соединение и настройки браузера.')})
 }
})();

function mergeEngine(){
const {PDFDocument,PDFName,degrees}=PDFLib;
const load=file=>file.arrayBuffer().then(data=>PDFDocument.load(data,{updateMetadata:false,throwOnInvalidObject:false}));
const save=doc=>doc.save({addDefaultPage:false,updateFieldAppearances:false,useObjectStreams:true,objectsPerTick:150});
const progress=(message)=>postMessage({type:'progress',message});
async function examine(files){
 const result=[];
 for(const [i,file] of files.entries()){
  progress('Проверяю файл '+(i+1)+' из '+files.length+'…');
  try{
   if(!file.size||(!/\.pdf$/i.test(file.name)&&file.type!=='application/pdf'))throw Error('not pdf');
   const doc=await load(file),count=doc.getPageCount();
   if(!count)throw Error('empty');
   const form=doc.catalog.lookup(PDFName.of('AcroForm'));
   const fields=form?.lookup?.(PDFName.of('Fields'));
   result.push({count,form:!!fields?.size?.()})
  }catch(e){
   result.push({error:/password|encrypt/i.test(e.message)?'нужен PDF без пароля':'файл пуст, повреждён или имеет другой формат'})
  }
 }
 return result
}
function rotate(page,turn){
 if(turn)page.setRotation(degrees((page.getRotation().angle+turn*90)%360))
}
async function assemble({files,plan,split}){
 const result=split?null:await PDFDocument.create();
 const output=Array(plan.length);
 const perFile=new Map();
 plan.forEach(([file,page,turn],pos)=>{
  if(!perFile.has(file))perFile.set(file,[]);
  perFile.get(file).push({pos,page,turn})
 });
 let done=0;
 for(const [file,requests] of perFile){
  const doc=await load(files[file]);
  if(split){
   for(const {pos,page,turn} of requests){
    const part=await PDFDocument.create();
    const [copy]=await part.copyPages(doc,[page]);rotate(copy,turn);part.addPage(copy);
    output[pos]=new Blob([await save(part)],{type:'application/pdf'});
    progress('Отделяю страницы · '+(++done)+' из '+plan.length)
   }
  }else{
   const pages=await result.copyPages(doc,requests.map(p=>p.page));
   requests.forEach(({pos,turn},i)=>{rotate(pages[i],turn);output[pos]=pages[i]});
   done+=requests.length;
   progress('Собираю страницы · '+done+' из '+plan.length)
  }
 }
 if(split)return output;
 for(const page of output)result.addPage(page);
 if(result.getPageCount()!==plan.length)throw Error('count');
 return new Blob([await save(result)],{type:'application/pdf'})
}
self.onmessage=async e=>{
 try{
  const result=e.data.inspect?await examine(e.data.files):await assemble(e.data);
  postMessage({type:'done',result})
 }catch(err){
  postMessage({type:'error',message:'Не получилось собрать документ. Проверь исходные PDF или попробуй выбрать меньше страниц.'})
 }
}

}
