import * as pdfjs from './vendor/pdf.mjs';
import {PlanCache} from './plan-cache.mjs';
import {zipOffThread} from './zip-export.mjs';
import {unzipOffThread} from './unzip-import.mjs';
import {createWorkspaceJournal,JOURNAL_KIND} from './workspace-journal.mjs';
import {createPhotoHandoff} from './photo-handoff.mjs';
import {REVIEW_KIND,needsReview,prepareReview,reviewSummary} from './restore-review.mjs';
import {previewRecovery,selectedRecovery,recoveredRoot,fileToken,canonical} from './restore-recovery.mjs';
import {nativeTickets,nativePhotos} from './native-restore-evidence.mjs';
import {readNativeRecoveryRoot} from './native-recovery-preview.mjs';
import {planLibraryRows,searchablePlanRecords,transitionImportedPlan} from './plan-library-core.mjs';
import {BrowserMultiFormatReader,DecodeHintType,strToU8} from './vendor/tools.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
const database=new Promise((resolve,reject)=>{const request=indexedDB.open('stock-assistant-local',1);request.onupgradeneeded=()=>request.result.createObjectStore('files',{keyPath:'id'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const workspaceJournal=window.Native?null:createWorkspaceJournal({database,readMirror:()=>localStorage.getItem('stock-pilot-v1'),owned:()=>window.workspaceRootAccess?.owned(),pause:()=>window.workspaceRootAccess.pause(),pauseRecovery:()=>window.workspaceRootAccess.pause(true),apply:(encoded,before)=>window.workspaceRootAccess.apply(encoded,before)});
const photoHandoff=window.Native?null:createPhotoHandoff({database,context:(target,purpose)=>CaptureCore.context(target,purpose),deliver:(ticket,live)=>window.onCaptureTicket(ticket,live),readCommitted:async ticket=>{
 const encoded=ticket.captureScope?.mode==='shared'?await workspaceJournal.readRoot():localStorage.getItem('stock-pilot-v1');return CaptureCore.committed(ticket,encoded===null?null:JSON.parse(encoded));
}});
let recoveryPreview=null,recoveryPreviewEpoch=0;
const recoveryIdentity=()=>{const value=window.currentWorkspaceContext?.();return value==null?null:CaptureCore.identity(value);};
const digestText=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
async function recoveryMedia(candidate){
 const files=new Map(),hash=async blob=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(['plan-mark','plan-comment'].includes(candidate.event.kind)){
  const id=candidate.event.doc;if(blocked({id}))throw Error('These plans remain disabled by your saved preference.');
  const record=await store('get',id);
  if(record?.kind==='pdf'&&record.blob instanceof Blob)files.set(id,{id,token:fileToken(record),tokenize:fileToken});
  else if(!window.BundlePlans?.enabled()||!BundlePlans.isKnown({id}))throw Error('The original plan is missing. Import it before recovering this mark.');
 }
 const pair=async(event,expected=null)=>{
  const ids=[event.photo,event.thumbnail,event.labelPhoto].filter(Boolean).map(reference=>{if(typeof reference!=='string'||!/^local-(photo|thumb):[a-zA-Z0-9_-]+$/.test(reference))throw Error('The original image needs repair before recovery.');return reference.split(':')[1];});
  const hashes=[];for(const id of [...new Set(ids)]){
   const row=await store('get',id);if(row?.kind!=='photo'||!(row.blob instanceof Blob)||!(row.thumbnail instanceof Blob)||!row.blob.size||!row.thumbnail.size)throw Error('An original photo pair is missing.');
   const preview=await createImageBitmap(row.thumbnail);preview.close();
   const main=await hash(row.blob),thumb=await hash(row.thumbnail);
   if(row.photoSHA256&&row.photoSHA256!==main||row.thumbnailSHA256&&row.thumbnailSHA256!==thumb)throw Error('Photo bytes changed. Keep the original backup.');
   if(expected&&(main!==expected.main||thumb!==expected.thumb))throw Error('The saved capture has different image bytes. Both versions are retained.');
   if(candidate.ticket&&!expected){const image=await createImageBitmap(row.blob);const same=image.width===candidate.ticket.width&&image.height===candidate.ticket.height&&row.blob.size===candidate.ticket.bytes;image.close();if(!same)throw Error('The original capture dimensions or size differ.');}
   files.set(id,{id,token:fileToken(row),tokenize:fileToken});hashes.push({main,thumb});
  }return hashes;
 };
 const incoming=await pair(candidate.event);if(candidate.status==='existing'&&candidate.existing&&candidate.ticket){if(incoming.length!==1)throw Error('The original photo pair needs review.');await pair(candidate.existing,incoming[0]);}
 return [...files.values()];
}
async function previewRestoreRecovery(id,offset=0){
 if(!Number.isInteger(offset)||offset<0)throw Error('Invalid recovery page.');
 const epoch=++recoveryPreviewEpoch;recoveryPreview=null;
 const row=await store('get',id),encoded=window.Native?readNativeRecoveryRoot(window.Native).encoded:await workspaceJournal.readRoot(),root=encoded===null?{events:[],recent:[],settings:{}}:JSON.parse(encoded),plan=previewRecovery(row,root,recoveryIdentity(),CaptureCore);
 const page=plan.candidates.slice(offset,offset+25);
 for(const candidate of page)if(['ready','existing'].includes(candidate.status))try{await recoveryMedia(candidate);if(candidate.event.doc){const file=await store('get',candidate.event.doc);if(typeof file?.document?.name==='string')candidate.documentName=file.document.name;}}catch(error){candidate.status='held';candidate.reason=error.message;delete candidate.event;delete candidate.existing;delete candidate.ticket;}
 if(epoch!==recoveryPreviewEpoch||!CaptureCore.sameIdentity(plan.identity,recoveryIdentity()))throw Error('Recovery preview was closed or changed. Reopen it before saving.');
 if(window.Native&&readNativeRecoveryRoot(window.Native).encoded!==encoded)throw Error('Saved history changed while preparing inspection. Reopen it to compare current records.');
 const token=crypto.randomUUID();recoveryPreview={token,row,encoded,root,plan};
 return {token,reviewId:id,offset,total:plan.candidates.length,identity:plan.identity,readOnly:!!window.Native,candidates:page.map(candidate=>JSON.parse(JSON.stringify(candidate)))};
}
async function recoverSelectedRestore(token,keys){
 if(window.Native)throw Error('Native recovery approval is not ready. Inspection has not changed saved history; keep a private export.');
 const preview=recoveryPreview;if(!preview||preview.token!==token)throw Error('Reopen the recovery preview before saving.');
 const selected=selectedRecovery(preview.plan,keys),records=[{id:preview.row.id,token:canonical(preview.row),tokenize:canonical}];
 for(const candidate of selected)records.push(...await recoveryMedia(candidate));
 const next=await recoveredRoot(preview.root,preview.plan,selected,{digest:digestText,at:new Date().toISOString()});
 const accept=()=>recoveryPreview?.token===token&&CaptureCore.sameIdentity(preview.plan.identity,recoveryIdentity())&&!selected.some(candidate=>candidate.event.doc&&blocked({id:candidate.event.doc}));
 if(!accept())throw Error('Worker or workspace changed. Review the original evidence again.');
 const saved=await workspaceJournal.compareRoot(preview.encoded,JSON.stringify(next),true,{accept,records});
 if(!saved)throw Error('Saved history changed. Reopen the preview before recovering anything.');
 return {recovered:selected.filter(candidate=>candidate.status==='ready').length,existing:selected.filter(candidate=>candidate.status==='existing').length};
}
async function store(action,value){const db=await database;return new Promise((resolve,reject)=>{const tx=db.transaction('files',['put','delete'].includes(action)?'readwrite':'readonly');const table=tx.objectStore('files');const request=action==='put'?table.put(value):action==='delete'?table.delete(value):action==='all'?table.getAll():table.get(value);let result;request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
async function storeBatch(records){
 const db=await database;
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('files','readwrite'),table=tx.objectStore('files');let failure;
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(failure||tx.error||Error('Workspace write aborted.'));tx.onerror=()=>{failure=failure||tx.error;};
  // No async work inside an active transaction: validate/build records first.
  const put=record=>{try{table.put(record);}catch(error){failure=error;tx.abort();}};
  try{for(const record of records){if(record.kind==='workspace-recovery')put(record);else{const request=table.get(record.id);request.onsuccess=()=>{if(!request.result)put(record);else if(record.kind==='photo'&&record.photoSHA256&&(request.result.kind!=='photo'||record.photoSHA256!==request.result.photoSHA256||record.thumbnailSHA256!==request.result.thumbnailSHA256)){failure=Error('Photo identity changed during import. Keep the original ZIP; this import was not committed.');tx.abort();}};}}}catch(error){failure=error;tx.abort();}
 });
}
let recoveryJob=null;
async function recoverWorkspace(id){
 const previous=recoveryJob;
 const job=(async()=>{
  // A prior job may have read its snapshot before this caller's commit.
  if(previous)await previous;
  const records=id?[await store('get',id)]:await store('all');
  for(const record of records)if(record?.kind==='workspace-recovery'){
   await window.onWorkspaceRestored(record.state);
   await store('delete',record.id);
  }
 })();
 recoveryJob=job;
 try{await job;}finally{if(recoveryJob===job)recoveryJob=null;}
}
const urls=new Map();let cameraSession=null;
// Camera messages go to the camera panel, which covers the page, as well as to the page status line.
const status=message=>{window.onCameraMessage?.(message);const note=document.getElementById('camera-note');if(note)note.textContent=message;};
function stop(session=cameraSession){
 if(!session||session.stopped)return;
 session.stopped=true;session.scanner?.stop();session.scanner=null;
 session.stream?.getTracks().forEach(track=>track.stop());session.stream=null;
 session.video.pause();session.video.srcObject=null;session.panel.remove();
 if(cameraSession===session){cameraSession=null;window.onCameraClosed?.();}
}
// A steady read stops the decoder but keeps the stream for a short time. A retry after a miss reuses that stream, so the page does not ask for the camera again; anything else releases it. The decoder gets a clone of the stream, because ZXing stops the tracks it is given when it stops.
const HOLD_MILLIS=5000;let heldCamera=null;
function releaseHeldCamera(){if(!heldCamera)return;clearTimeout(heldCamera.timer);heldCamera.stream.getTracks().forEach(track=>track.stop());heldCamera=null;}
function holdCamera(session){
 const stream=session.stream;session.scanner?.stop();session.scanner=null;session.stream=null;
 stop(session);releaseHeldCamera();
 if(stream?.getVideoTracks().some(track=>track.readyState==='live'))heldCamera={stream,timer:setTimeout(releaseHeldCamera,HOLD_MILLIS)};
 else stream?.getTracks().forEach(track=>track.stop());
}
let ocrWorker=null,ocrEpoch=0;
function cancelOCR(){ocrEpoch++;ocrWorker?.terminate();ocrWorker=null;}
async function recognizePhoto(reference,regions=null){
  cancelOCR();const epoch=ocrEpoch;let deadline;
  try{
    const {createWorker}=await import('./vendor/ocr.mjs');
    const pending=createWorker('eng',1,{workerPath:new URL('./vendor/ocr/worker.min.js',import.meta.url).href,corePath:new URL('./vendor/ocr/',import.meta.url).href,langPath:new URL('./vendor/ocr/',import.meta.url).href,workerBlobURL:false,cacheMethod:'none',logger:m=>window.onOCRProgress?.(`${m.status} · ${Math.round((m.progress||0)*100)}%`)});
    pending.then(worker=>{if(epoch!==ocrEpoch)worker.terminate();}).catch(error=>reportFailure('OCR worker start',error));
    const expiry=new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('Recognition timed out')),regions?90000:45000);});
    const worker=await Promise.race([pending,expiry]);
    if(epoch!==ocrEpoch){await worker.terminate();throw Error('Recognition cancelled');}ocrWorker=worker;
    let source=reference;if(!(source instanceof Blob)){const response=await fetch(await photoUrl(reference));if(!response.ok)throw Error('Photo unavailable');source=await response.blob();}
    if(regions==='labels'){
      const {shelfText}=await import('./shelf-ocr.mjs');return await shelfText(worker,source,expiry);
    }
    if(regions){
      const image=await createImageBitmap(source,{imageOrientation:'from-image'}),rows=[];let warning='';
      try{for(const [i,label] of regions.entries()){
        if(i>=24||warning){rows.push({...label,...ShelfCore.details('',label.barcode)});continue;}
        const b=ShelfCore.crop(label,regions,image.width,image.height),canvas=document.createElement('canvas'),scale=Math.min(3,1000/((b[2]-b[0])*image.width));
        canvas.width=Math.max(1,Math.round((b[2]-b[0])*image.width*scale));canvas.height=Math.max(1,Math.round((b[3]-b[1])*image.height*scale));
        canvas.getContext('2d').drawImage(image,b[0]*image.width,b[1]*image.height,(b[2]-b[0])*image.width,(b[3]-b[1])*image.height,0,0,canvas.width,canvas.height);
        window.onShelfMessage?.(`Reading label ${i+1} of ${Math.min(regions.length,24)}…`);
        try{const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png')),result=await Promise.race([worker.recognize(blob),expiry]);rows.push({...label,...ShelfCore.details(result.data.text,label.barcode),ocrConfidence:result.data.confidence,crop:b});}
        catch(error){warning=error.message||'Text reading stopped';rows.push({...label,...ShelfCore.details('',label.barcode)});}
      }}finally{image.close();}
      return {rows,warning:warning||(regions.length>24?'Names/prices read for the first 24 labels; remaining barcodes are retained.':'')};
    }
    const result=await Promise.race([worker.recognize(source),expiry]);
    return {text:result.data.text,confidence:result.data.confidence};
  }finally{clearTimeout(deadline);if(epoch===ocrEpoch)cancelOCR();}
}
function pictureBounds(operators,viewport){
  const images=[],stack=[];let matrix=[1,0,0,1,0,0];
  const multiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
  for(let i=0;i<operators.fnArray.length;i++){
    const op=operators.fnArray[i],args=operators.argsArray[i];if(op===pdfjs.OPS.save)stack.push([...matrix]);else if(op===pdfjs.OPS.restore)matrix=stack.pop()||[1,0,0,1,0,0];else if(op===pdfjs.OPS.transform)matrix=multiply(matrix,args);
    else if([pdfjs.OPS.paintImageXObject,pdfjs.OPS.paintInlineImageXObject].includes(op)){
      const points=[[0,0],[1,0],[0,1],[1,1]].map(([x,y])=>viewport.convertToViewportPoint(matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]));
      const box=[Math.min(...points.map(p=>p[0]))/viewport.width,Math.min(...points.map(p=>p[1]))/viewport.height,Math.max(...points.map(p=>p[0]))/viewport.width,Math.max(...points.map(p=>p[1]))/viewport.height];
      if(box[1]>.1&&box[3]<.9&&box[2]<.65)images.push(box);
    }
  }return images;
}
function cameraPanel(note=''){
 stop();const panel=document.createElement('div');panel.id='browser-camera';panel.innerHTML='<p id="camera-note" role="status" aria-live="polite"></p><video autoplay playsinline muted></video><div><button type="button" id="camera-cancel" data-icon="close">Cancel</button><button type="button" id="camera-shutter" data-icon="capture" hidden>Use photo</button></div>';document.body.append(panel);window.AppUI?.hydrateIcons?.(panel);panel.querySelector('#camera-note').textContent=typeof note==='string'&&note?note:'Point at one barcode';
 const session={panel,video:panel.querySelector('video'),stream:null,scanner:null,stopped:false};cameraSession=session;
 panel.querySelector('#camera-cancel').onclick=()=>stop(session);return session;
}
async function camera(photo=false,label=false,captureTarget=null,note=''){
 const target=photo?(captureTarget||window.photoCaptureContext?.(label?'label':'location')||{}):{};
 if(!isSecureContext||!navigator.mediaDevices){window.onCameraClosed?.();status('Camera needs HTTPS and a supported browser. You can still type a barcode.');return;}
 const session=cameraPanel(note),{panel,video}=session,current=()=>cameraSession===session&&!session.stopped;window.onCameraOpened?.();
 try {
   if(photo){session.ticket=await photoHandoff.begin(target,label?'label':'location',label?'detail':window.photoQuality?.()||'balanced');panel.dataset.captureId=session.ticket.captureId;}
   if(!current())return;
   // Own the stream before decoder startup, so cancellation can release it even
   // while permission or video playback promises are still pending.
   const held=!photo&&heldCamera?.stream.getVideoTracks().some(track=>track.readyState==='live')?heldCamera:null;
   if(held){clearTimeout(held.timer);heldCamera=null;}else releaseHeldCamera();
   const stream=held?held.stream:await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:photo?2048:1920}},audio:false});
   if(!current()){stream.getTracks().forEach(track=>track.stop());return;}session.stream=stream;
   stream.getVideoTracks().forEach(track=>track.addEventListener('ended',()=>{if(current()){stop(session);status('Camera interrupted. Scan again, or search by barcode or product name.');}},{once:true}));
   if(photo){video.srcObject=stream;await video.play();if(!current())return;const shutter=panel.querySelector('#camera-shutter');shutter.hidden=false;panel.querySelector('p').textContent='Include the item and surrounding shelf or landmarks.';shutter.onclick=async()=>{if(!current())return;shutter.disabled=true;const capturedAt=Date.now();try{const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);const source=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));if(current())stop(session);await addPhoto(source,capturedAt,session.ticket,!cameraSession);}catch{if(current())shutter.disabled=false;if(current()||!cameraSession)status('Photo could not be saved. Its original capture ticket is retained; retry or export a backup.');}};
   }else{
    const steady=new SteadyReadCore.SteadyRead(),announcer=new SteadyReadCore.AttemptAnnouncer();let lastRead=Date.now(),attempt=0,chasing=false;
    // One read from either reader. A steady read ends the scan; a single read only shows progress.
    const offer=(text,controls)=>{if(!current())return;lastRead=Date.now();const step=steady.offer(text,lastRead),message=announcer.next(step);if(step.kind==='steady'){session.scanner=controls;holdCamera(session);window.onBarcode(step.code,'camera',Date.now());}else if(message)status(message);};
    // No barcode for TEXT_AFTER_MS: read the label's words and price at once, and search by them.
    const textTimer=setInterval(()=>{if(!current()){clearInterval(textTimer);return;}if(Date.now()-lastRead>TEXT_AFTER_MS){clearInterval(textTimer);readLabelText(session,video);}},1000);
    const formats=await detectorFormats();if(!current())return;
    if(formats){
     // BarcodeDetector reads at any angle. The held stream is not cloned: stopping this loop does not stop its tracks.
     const detector=new window.BarcodeDetector({formats});video.srcObject=stream;await video.play();if(!current())return;
     let timer=0,failures=0;const controls={stop(){clearTimeout(timer);timer=-1;}};session.scanner=controls;
     // A frame that is not ready fails now and then. Many failures in a row mean the reader is broken, so the camera closes with a message.
     const tick=async()=>{if(timer<0||!current())return;try{const codes=await detector.detect(video);failures=0;if(codes[0])offer(codes[0].rawValue,controls);}catch(error){if(++failures>20){stop(session);status('The barcode reader stopped ('+(error?.name||'error')+'). Scan again, or search by barcode or product name.');return;}}if(timer>=0&&current())timer=setTimeout(tick,150);};
     void tick();
    }else{
     const reader=new BrowserMultiFormatReader(new Map([[DecodeHintType.TRY_HARDER,true]]),{delayBetweenScanAttempts:150}),turned=document.createElement('canvas');
     // Reads the frame turned by angle, and again every CHASE_MS while that angle keeps reading the code.
     const chase=(angle,controls)=>{if(!current()){chasing=false;return;}const text=readTurned(reader,video,turned,angle);chasing=!!text;if(!text)return;offer(text,controls);if(current())setTimeout(()=>chase(angle,controls),AngleScanCore.CHASE_MS);else chasing=false;};
     const controls=await reader.decodeFromStream(stream.clone(),video,(result,error,controls)=>{if(!current())return;if(result){offer(result.getText(),controls);return;}const angle=chasing?0:AngleScanCore.angleFor(++attempt,Date.now()-lastRead);if(angle)chase(angle,controls);});
     if(!current())controls.stop();else session.scanner=controls;
    }
   }
 }catch(error){if(current()){stop(session);status(photo&&!session.ticket?'Photo could not start safely. '+(error.name==='QuotaExceededError'?'Storage is full; export a backup.':error.message||'Capture storage unavailable.'):'Camera unavailable or permission denied. Type a barcode or product name instead.');}}
}
const TEXT_AFTER_MS=5000;
// Reads the words on the current frame with OCR, then searches a printed GTIN or the label's name line. The price, when read, is shown to confirm the match.
async function readLabelText(session,video){
 const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));stop(session);status('Reading the label text…');
 try{
  const {text}=await recognizePhoto(blob),found=ShelfCore.cameraText(text);
  console.info('Camera text fallback',{barcode:found.barcode,query:found.query,price:found.price});
  if(found.barcode){window.onBarcode(found.barcode,'camera-text');status(`No barcode read in ${TEXT_AFTER_MS/1000} seconds, so the number ${found.barcode} printed on the label was searched.`);return;}
  if(!found.query){status('No barcode or words could be read. Try again closer to the label, or type the name.');return;}
  window.lookup(found.query,false,false,false,found.price);status(`No barcode read in ${TEXT_AFTER_MS/1000} seconds, so the label words “${found.query}” were searched${found.price?`. Items at the label price ${found.price} are listed first`:''}.`);
 }catch(error){status('The label text could not be read ('+(error?.message||'error')+'). Type the barcode or name.');}
}
// The retail formats this browser's BarcodeDetector reads, or null to use ZXing.
async function detectorFormats(){try{return window.BarcodeDetector?AngleScanCore.detectorFormats(await window.BarcodeDetector.getSupportedFormats()):null;}catch{return null;}}
// Reads the current video frame turned by degrees, at most 1280 px across, for a code held at an angle. Returns '' when none is read.
function readTurned(reader,video,canvas,degrees){
 const scale=Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight)),w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);if(!w||!h)return '';
 const size=AngleScanCore.turnedSize(w,h,degrees);canvas.width=size.width;canvas.height=size.height;
 const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,size.width,size.height);context.translate(size.width/2,size.height/2);context.rotate(degrees*Math.PI/180);context.drawImage(video,-w/2,-h/2,w,h);
 try{return reader.decodeFromCanvas(canvas).getText();}catch{return '';}
}
async function scanImage(blob){
 if(!blob||!blob.type.startsWith('image/'))throw Error('Choose an image file.');
 if(blob.size>20*1024*1024)throw Error('Choose an image smaller than 20 MB.');
 const image=await createImageBitmap(blob,{imageOrientation:'from-image'});
 let url;
 try{
  if(image.width*image.height>50000000)throw Error('Choose a photo smaller than 50 megapixels.');
  const factor=Math.min(1,2400/Math.max(image.width,image.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*factor));canvas.height=Math.max(1,Math.round(image.height*factor));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  const data=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!data)throw Error('This image could not be read.');url=URL.createObjectURL(data);
  const reader=new BrowserMultiFormatReader(new Map([[DecodeHintType.TRY_HARDER,true]]));
  const result=await reader.decodeFromImageUrl(url);window.onImageBarcode(result.getText());return result.getText();
 }catch(error){if(error.message?.startsWith('Choose')||error.message==='This image could not be read.')throw error;throw Error('No readable barcode found. Try a closer photo with one complete barcode, or search by the item name.',{cause:error});}
 finally{image.close();if(url)URL.revokeObjectURL(url);}
}
async function compress(blob,profile='balanced'){
 const image=await createImageBitmap(blob,{imageOrientation:'from-image'}),edge=profile==='detail'?2048:profile==='compact'?1280:1600,target=profile==='detail'?600*1024:profile==='compact'?200*1024:320*1024;
 const scale=Math.min(1,edge/Math.max(image.width,image.height)),canvas=document.createElement('canvas');canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);image.close();
 const encode=(c,q)=>new Promise((resolve,reject)=>c.toBlob(result=>result?resolve(result):reject(Error('Photo encode failed')),'image/jpeg',q));
 let quality=profile==='detail'?.88:profile==='compact'?.74:.82,photo=await encode(canvas,quality);while(photo.size>target&&quality>.60){quality=Math.max(.60,quality-.07);photo=await encode(canvas,quality);}
 if(photo.size>target&&Math.max(canvas.width,canvas.height)>1280){const reduced=document.createElement('canvas'),factor=1280/Math.max(canvas.width,canvas.height);reduced.width=Math.round(canvas.width*factor);reduced.height=Math.round(canvas.height*factor);reduced.getContext('2d').drawImage(canvas,0,0,reduced.width,reduced.height);canvas.width=reduced.width;canvas.height=reduced.height;canvas.getContext('2d').drawImage(reduced,0,0);photo=await encode(canvas,quality);}
 const thumb=document.createElement('canvas'),factor=Math.min(1,360/Math.max(canvas.width,canvas.height));thumb.width=Math.round(canvas.width*factor);thumb.height=Math.round(canvas.height*factor);thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);
 return {blob:photo,thumbnail:await encode(thumb,.70),width:canvas.width,height:canvas.height,bytes:photo.size,originalBytes:blob.size};
}
async function addPhoto(blob,capturedAt,ticket,live){const saved=await compress(blob,ticket.quality);await photoHandoff.completed(ticket.captureId,saved,capturedAt);if(!cameraSession){const result=await photoHandoff.recover(live?ticket.captureId:'');if(result.records.length>result.recovered)status('Photo retained for its original item. It is waiting to save; retry in Settings or export a backup.');}}
async function photoUrl(reference){if(!/^local-(photo|thumb):/.test(reference))return reference;if(urls.has(reference))return urls.get(reference);const record=await store('get',reference.split(':')[1]);if(!record)return '';const url=URL.createObjectURL(reference.startsWith('local-thumb:')?record.thumbnail:record.blob);urls.set(reference,url);return url;}
async function saveShelfPhoto(blob,workspaceContext,sourceBytes=blob.size){
 const saved=await compress(blob,'detail'),id=crypto.randomUUID(),record={id,kind:'photo',...saved,originalBytes:sourceBytes,shelfDraft:{id,workspaceContext,addedAt:new Date().toISOString(),labels:[],width:saved.width,height:saved.height,status:'pending'}};
 await store('put',record);return {draft:record.shelfDraft,photo:'local-photo:'+id,thumbnail:'local-thumb:'+id};
}
async function saveShelfDraft(draft){const row=await store('get',draft.id);if(row?.kind!=='photo'||!row.shelfDraft)throw Error('Shelf photo is unavailable.');await store('put',{...row,shelfDraft:draft});}
async function shelfDrafts(){return (await store('all')).filter(row=>row.kind==='photo'&&row.shelfDraft).map(row=>({...row.shelfDraft,photo:'local-photo:'+row.id,thumbnail:'local-thumb:'+row.id})).sort((a,b)=>String(a.addedAt).localeCompare(String(b.addedAt)));}
async function backupParts(state,binary=true){
  const entries={},records=[],stored=await store('all');
  // Export pending recovery too, even when localStorage cannot accept its merge.
  const snapshot=window.workspaceBackupSnapshot?.(stored.filter(r=>r.kind==='workspace-recovery').map(r=>r.state))||{state};
  // Retain raw committed roots even if a corrupt/missing mirror prevents replay.
  const rootJournals=stored.filter(r=>r.kind===JOURNAL_KIND);if(rootJournals.length)snapshot.recoveryRootJournals=rootJournals;
  const tickets=stored.filter(r=>r.kind==='photo-capture');if(tickets.length)snapshot.pendingPhotoTickets=tickets;
  const reviews=stored.filter(r=>r.kind===REVIEW_KIND);if(reviews.length)snapshot.restoreReviews=reviews;
  for(const record of stored){
    if(blocked(record))continue;
    const {blob,thumbnail,...metadata}=record;
    if(record.kind==='pdf'){metadata.file='files/'+record.id+'.pdf';entries[metadata.file]=binary?new Uint8Array(await blob.arrayBuffer()):blob;}
    else if(record.kind==='photo'){metadata.file='files/'+record.id+'.jpg';metadata.thumbnailFile='files/'+record.id+'-thumb.jpg';entries[metadata.file]=binary?new Uint8Array(await blob.arrayBuffer()):blob;entries[metadata.thumbnailFile]=binary?new Uint8Array(await thumbnail.arrayBuffer()):thumbnail;}else continue;
    records.push(metadata);
  }const pack={schema:1,...snapshot,records};entries['workspace.json']=binary?strToU8(JSON.stringify(pack)):pack;return {entries,pack};
}
async function nativeBackup(state){
  const {entries,pack}=await backupParts(state);if(!window.Native.resetBackup())throw Error('Backup staging unavailable');
  for(const [path,bytes] of Object.entries(entries))if(path!=='workspace.json'){
    for(let offset=0;offset<bytes.length;offset+=196608){const chunk=bytes.subarray(offset,offset+196608);let binary='';for(let i=0;i<chunk.length;i+=8192)binary+=String.fromCharCode(...chunk.subarray(i,i+8192));if(!Native.stageBackupFile(path.split('/').at(-1),btoa(binary),offset>0))throw Error('Backup could not be staged');}
  }Native.exportBackup(JSON.stringify(pack));
}
let backupJob=null;
function backupBlob(state){
 if(backupJob)return backupJob;
 backupJob=(async()=>{try{const {entries}=await backupParts(state,false);return await zipOffThread(entries);}finally{backupJob=null;}})();
 return backupJob;
}
async function restoreWorkspace(entries){
  const decode=name=>JSON.parse(new TextDecoder().decode(entries[name]),(key,value)=>{if(typeof value==='number'&&!Number.isFinite(value))throw Error('Backup contains an unreadable number. Keep the original ZIP; no restored files were saved.');return value;});
  const pack=entries['workspace.json']?decode('workspace.json'):{schema:1,state:decode('observations.json'),records:[]};
  RestoreCore.checkPack(pack);
  const rawNative=nativeTickets(entries,pack.recoveryNativePhotoTickets);if(rawNative!==undefined)pack.recoveryNativePhotoTickets=rawNative;
  const nativePhotoRecords=nativePhotos(entries);
  const oldCatalogue=entries['catalogue.json']?decode('catalogue.json'):{documents:[],products:[]},mapping=new Map(),prepared=[];
  const sources=[...pack.records.filter(r=>r.kind==='pdf'),...(oldCatalogue.documents||[]).map(document=>({id:document.id,document,products:(oldCatalogue.products||[]).filter(p=>p.doc===document.id),file:'plans/'+document.id+'.pdf'}))];
  for(const record of sources){
    const bytes=entries[record.file];if(!bytes||bytes.length>100*1024*1024||!record.document||!Array.isArray(record.products))throw Error('Backup PDF missing or too large.');
    const digest=await crypto.subtle.digest('SHA-256',bytes),id='i'+[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('').slice(0,24);mapping.set(record.id,id);
    const products=record.products.filter(p=>p&&typeof p.barcode==='string'&&typeof p.name==='string'&&Number.isInteger(p.page)&&p.page>0).map(p=>({...p,doc:id,diagramPage:Number.isInteger(p.diagramPage)&&p.diagramPage>0?p.diagramPage:p.page,markers:Array.isArray(p.markers)?p.markers:[],codeBoxes:Array.isArray(p.codeBoxes)?p.codeBoxes:[],id:p.id?String(p.id).replace(record.id,id):undefined}));
    if(blocked({document:{...record.document,id}}))continue;
    if(!await store('get',id))prepared.push({id,kind:'pdf',blob:new Blob([bytes],{type:'application/pdf'}),document:{...record.document,id},products,importerVersion:2});
  }
  const photos=new Map();
  const hashBytes=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
  for(const record of [...pack.records.filter(r=>r.kind==='photo'),...nativePhotoRecords]){
    if(!entries[record.file]||!entries[record.thumbnailFile])throw Error('Backup photo or thumbnail missing. No restored files were saved.');
    const photoSHA256=await hashBytes(entries[record.file]),thumbnailSHA256=await hashBytes(entries[record.thumbnailFile]);let revision='';if(record.shelfDraft){const {id,batchId,photo,thumbnail,...fields}=record.shelfDraft;revision=canonical(fields);}
    let id=record.shelfDraft?'shelf-'+await hashBytes(new TextEncoder().encode(String(record.shelfDraft.batchId||record.shelfDraft.id)+photoSHA256+thumbnailSHA256+revision)):'photo-'+photoSHA256,existing=prepared.find(row=>row.id===id)||await store('get',id);
    const equal=async saved=>saved?.kind==='photo'&&saved.blob instanceof Blob&&saved.thumbnail instanceof Blob&&await hashBytes(await saved.blob.arrayBuffer())===photoSHA256&&await hashBytes(await saved.thumbnail.arrayBuffer())===thumbnailSHA256;
    if(existing&&!await equal(existing)){id='photo-pair-'+await hashBytes(new TextEncoder().encode(photoSHA256+thumbnailSHA256));existing=prepared.find(row=>row.id===id)||await store('get',id);if(existing&&!await equal(existing))throw Error('Existing photo evidence differs. Keep the original ZIP; no restored files were saved.');}
    if(!existing)prepared.push({...record,id,...(record.shelfDraft?{shelfDraft:{...record.shelfDraft,id,batchId:record.shelfDraft.batchId||record.shelfDraft.id}}:{}),photoSHA256,thumbnailSHA256,blob:new Blob([entries[record.file]],{type:'image/jpeg'}),thumbnail:new Blob([entries[record.thumbnailFile]],{type:'image/jpeg'})});photos.set('local-photo:'+record.id,'local-photo:'+id);photos.set('local-thumb:'+record.id,'local-thumb:'+id);
    if(record.nativeFilename){photos.set(record.nativeFilename,'local-photo:'+id);photos.set(record.nativeFilename.replace('.jpg','-thumb.jpg'),'local-thumb:'+id);}
  }
  const reference=value=>{if(!value)return '';return photos.get(value)||photos.get(String(value).split('/').at(-1))||(/^local-(photo|thumb):/.test(value)?value:'');};
  const events=RestoreCore.mapEvents(pack.state.events,mapping,reference);
  // Files and replayable state commit together. localStorage is a separate store;
  // keep this journal until that merge succeeds, including across app closure.
  const restoredState={...pack.state,events},held=needsReview(pack);
  const digest=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
  const reviewRows=await prepareReview({pack,restoredState,photoMapping:photos,documentMapping:mapping,existing:(await store('all')).filter(row=>row.kind===REVIEW_KIND),digest});prepared.push(...reviewRows);
  const journal=held?null:{id:'restore-'+crypto.randomUUID(),kind:'workspace-recovery',state:restoredState};if(journal)prepared.push(journal);
  await storeBatch(prepared.filter(record=>record.kind!=='pdf'||!blocked(record)));
  if(journal)try{await recoverWorkspace(journal.id);}catch{throw Error('Restored files and history are retained for recovery. Free storage, then retry import or reopen the app.');}
  status(held||pack.restoreReviews?.length?'Imported files and original ownership are retained for review in Settings. Pending updates have not been activated.':'Workspace restored locally. Existing history was kept.');
}
const blocked=record=>window.BundlePlans?.available()&&!BundlePlans.enabled()&&BundlePlans.isKnown(record.document||{id:record.id});
async function removeBundledPlans(){window.LocalPlatform?.clearPlanCache?.();const pdfs=(await store('all')).filter(record=>record.kind==='pdf');if(pdfs.length)await window.BundlePlans?.loadKnown?.().catch(()=>{});for(const record of pdfs)if(window.BundlePlans?.isKnown(record.document||{id:record.id}))await store('delete',record.id);}
async function listStoredPlans(){return planLibraryRows(await store('all'),record=>!!window.BundlePlans?.isKnown(record.document));}
async function mutateImportedPlan(id,operation){
 const db=await database;
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('files','readwrite'),table=tx.objectStore('files');let failure=null;
  tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||Error('Plan change was not saved.'));
  const request=table.get(id);
  request.onerror=()=>{failure=request.error||Error('Plan could not be read.');};
  request.onsuccess=()=>{
   try{
    const record=request.result;
    if(!record||record.kind!=='pdf'||!record.document)throw Error('This imported PDF is no longer available. Refresh Stored plans.');
    const next=transitionImportedPlan(record,operation,candidate=>!!window.BundlePlans?.isKnown(candidate.document));
    if(next===null)table.delete(id);else table.put(next);
   }catch(error){failure=error;tx.abort();}
  };
 });
 window.LocalPlatform?.clearPlanCache?.();
 await window.onLocalCatalogue?.(await catalogue());
}
async function archiveImportedPlan(id){return mutateImportedPlan(id,'archive');}
async function restoreImportedPlan(id){return mutateImportedPlan(id,'restore');}
async function deleteImportedPlan(id){return mutateImportedPlan(id,'delete');}
async function catalogue(){const records=searchablePlanRecords(await store('all'),blocked);return {documents:records.map(r=>r.document),products:records.flatMap(r=>r.products||[])};}
async function importPDF(blob,name){
 if(blob.size>100*1024*1024)throw Error('PDF exceeds 100 MB; split it before importing.');
 const bytes=new Uint8Array(await blob.arrayBuffer());const digest=await crypto.subtle.digest('SHA-256',bytes);const id='i'+[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('').slice(0,24);
 if(blocked({document:{id}}))throw Error(window.PlanPack.text.importDisabled);
 const existing=await store('get',id);if(existing?.importerVersion===3){status(name+' is already imported.');return;}
 const loading=pdfjs.getDocument({data:bytes,isEvalSupported:false}),pdf=await loading.promise,products=[],pageCount=pdf.numPages;
 try{for(let page=1;page<=pageCount;page++){
   status('Importing '+name+' · page '+page+'/'+pdf.numPages);const source=await pdf.getPage(page),viewport=source.getViewport({scale:1}),content=await source.getTextContent();
   const items=pageItems(content,viewport);
   const pictures=pictureBounds(await source.getOperatorList(),viewport);const found=window.ImportCore.extract(items,id,page);found.forEach(p=>{p.title=p.title||name.replace(/\.pdf$/i,'');p.images=pictures;});products.push(...found);source.cleanup();
 }}finally{await loading.destroy();}
 if(blocked({document:{id}}))throw Error(window.PlanPack.text.importCancelled);
 const document={id,name,pages:pageCount,added:existing?.document.added||new Date().toISOString().slice(0,10),sourceUpdated:null};await store('put',{id,kind:'pdf',blob,document,products,importerVersion:3});status(name+': '+products.length+' barcode placements saved locally.'+(products.length?'':' This may need OCR; image-only plans are not indexed yet.'));
}
async function importFiles(files){await recoverWorkspace();for(const file of files){
  if(/\.zip$/i.test(file.name)){
    if(file.size>200*1024*1024)throw Error('ZIP exceeds 200 MB. Import PDFs individually.');
    const entries=await unzipOffThread(file);
    if(entries['workspace.json']||entries['observations.json'])await restoreWorkspace(entries);
    else for(const [name,data] of Object.entries(entries))if(/\.pdf$/i.test(name))await importPDF(new Blob([data],{type:'application/pdf'}),name.split('/').at(-1));
  }else if(/\.pdf$/i.test(file.name))await importPDF(file,file.name);
}await window.onLocalCatalogue?.(await catalogue());}
const planCache=new PlanCache({
 allowed:id=>!blocked({id}),
 load:async id=>{
  let record=await store('get',id);if(blocked(record||{id}))throw Error(window.PlanPack.text.openDisabled);
  if(!record&&window.BundlePlans?.available()&&BundlePlans.isKnown({id}))record={id,blob:await BundlePlans.pdf(id),products:[],bundled:true};
  if(!record)throw Error('PDF unavailable');
  const loading=pdfjs.getDocument({data:new Uint8Array(await record.blob.arrayBuffer()),isEvalSupported:false});
  try{return {pdf:await loading.promise,loading,record};}catch(error){await loading.destroy();throw error;}
 },
 dispose:document=>document.loading.destroy(),
 draw:async({pdf},number)=>{
  const page=await pdf.getPage(number),original=page.getViewport({scale:1}),viewport=page.getViewport({scale:1800/Math.max(original.width,original.height)});
  const canvas=document.createElement('canvas');canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
  try{await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Plan image could not be created');
   return {blob,width:canvas.width,height:canvas.height};
  }finally{canvas.width=canvas.height=0;page.cleanup();}
 }
});
async function render(job){
 const epoch=planCache.epoch;let markers=job.markers||[];
 // Existing catalogue markers need no PDF text extraction. Repair only missing positions.
 if(!markers.length&&job.positions?.some(Boolean))await planCache.withDocument(job.doc,async document=>{
  const {pdf}=document,record=document.record.bundled?document.record:await store('get',job.doc);if(!record||blocked(record))throw Error('Plan unavailable');
  const page=await pdf.getPage(job.page),items=pageItems(await page.getTextContent(),page.getViewport({scale:1}));
  markers=job.positions.flatMap(position=>window.ImportCore.diagramMarkers(items,position));
  if(!record.bundled){
   let changed=false;record.products=record.products.map(p=>{if(p.diagramPage!==job.page||p.markers?.length)return p;const repaired=window.ImportCore.diagramMarkers(items,p.position);if(!repaired.length)return p;changed=true;return {...p,markers:repaired};});
   if(changed){record.markerRepairedPages=[...new Set([...(record.markerRepairedPages||[]),job.page])];planCache.check(job.doc,epoch);
    await store('put',record);if(blocked(record)){await store('delete',record.id);throw Error('Plan rendering cancelled');}
    setTimeout(()=>catalogue().then(data=>window.onLocalCatalogue?.(data)).catch(error=>reportFailure('local catalogue refresh',error)),0);
   }
  }
 });
 const image=await planCache.page(job);planCache.check(job.doc,epoch);
 return {...image,markers,codeBoxes:job.codeBoxes||[],positions:job.positions||[]};
}
function pageItems(content,viewport){
 return content.items.filter(i=>i.str).map(i=>{
  const x=i.transform[4],y=i.transform[5],height=Math.hypot(i.transform[2],i.transform[3]);
  const points=[[x,y],[x+i.width,y],[x,y+height],[x+i.width,y+height]].map(p=>viewport.convertToViewportPoint(...p)),xs=points.map(p=>p[0]/viewport.width),ys=points.map(p=>p[1]/viewport.height);
  return {text:i.str,box:[Math.max(0,Math.min(...xs)),Math.max(0,Math.min(...ys)),Math.min(1,Math.max(...xs)),Math.min(1,Math.max(...ys))]};
 });
}

async function backup(state){const blob=await backupBlob(state),a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download='stock-assistant-workspace.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
// Storage protection and the offline app worker are browser checks. bundled-plans.js asks for them through LocalPlatform, so its policy makes no browser calls.
async function requestPersistence(){try{return navigator.storage?.persist?(await navigator.storage.persist()?'granted':'not-granted'):'unavailable';}catch{return 'unknown';}}
async function persistenceStatus(){try{if(!navigator.storage?.persisted)return 'unavailable';return await navigator.storage.persisted()?'granted':'not-granted';}catch{return 'unknown';}}
async function appStatus(save=false){
  const worker=navigator.serviceWorker?.controller;if(!worker)return {ready:false,status:'not-installed'};
  return new Promise(resolve=>{
    const channel=new MessageChannel();let done=false;
    const finish=result=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();channel.port2.close();resolve(result);};
    const timer=setTimeout(()=>finish({ready:false,status:'unknown'}),save?60000:4000);
    channel.port1.onmessage=e=>finish(navigator.serviceWorker.controller===worker?e.data:{ready:false,status:'unknown'});
    try{worker.postMessage({type:save?'SAVE_OFFLINE_APP':'OFFLINE_STATUS'},[channel.port2]);}catch{finish({ready:false,status:'unknown'});}
  });
}
window.LocalPlatform={requestPersistence,persistenceStatus,appStatus,saveShelfPhoto,saveShelfDraft,shelfDrafts,previewRestoreRecovery,recoverSelectedRestore,restorePreviewCurrent:token=>recoveryPreview?.token===token,cancelRestoreRecovery:()=>{recoveryPreviewEpoch++;recoveryPreview=null;},restoreReviews:async()=>(await store('all')).filter(row=>row.kind===REVIEW_KIND).map(reviewSummary),recoverWorkspace,pendingPhotos:()=>photoHandoff?.pending(),recoverPhotos:liveId=>cameraSession?Promise.resolve({records:[],invalid:0,recovered:0}):photoHandoff?.recover(liveId),readWorkspaceRoot:()=>workspaceJournal?.readRoot(),recoverWorkspaceRoot:()=>workspaceJournal?.recover(),compareWorkspaceRoot:(expected,encoded,optIn)=>workspaceJournal?.compareRoot(expected,encoded,optIn),removeBundledPlans,catalogue,listStoredPlans,archiveImportedPlan,restoreImportedPlan,deleteImportedPlan,importFiles,render,clearPlanCache:()=>planCache.clear(),planCacheStats:()=>planCache.stats(),scan:note=>camera(false,false,null,note),releaseCamera:()=>releaseHeldCamera(),scanImage,takePhoto:target=>camera(true,false,target),takeLabelPhoto:target=>camera(true,true,target),stop,photoUrl,compress,backup,backupBlob,nativeBackup,recognizePhoto,cancelOCR};
window.dispatchEvent(new Event('local-platform-ready'));
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
window.addEventListener('pagehide',()=>stop());
