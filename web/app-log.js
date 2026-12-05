// @ts-check
'use strict';
// The app log (app:log): errors, warnings and info lines, kept like a terminal so a worker can copy them into an
// email or a Claude Code chat. It wraps console.error, console.warn and console.info, keeps the last KEEP lines
// in this browser's storage, and never sends them anywhere. Load it first, so it sees every later line.
// It also keeps a trail of the last TRAIL screens (AppLog.screen), so a copied report says what led to an error.
// Storage is compact, like syslog: each line is [time in ms, level letter, text, repeats], and a line that repeats the
// one before it only raises the count ("repeated 12 times") instead of taking a new row.
// Logging never throws: a broken log must not break the app.
(function(root){
  const g=/** @type {any} */ (root);
  const KEY='stockAssistant.appLog.v2',OLD_KEY='stockAssistant.appLog',KEEP=2000,COPY_RECENT=400,TRAIL=20,MAX_BYTES=400000;
  const LEVELS=Object.freeze(['error','warn','info']);
  /** @type {Record<string,'error'|'warn'|'info'>} */ const FROM_LETTER={e:'error',w:'warn',i:'info'};
  /** A stored row: [time ms, level letter, text, repeats]. @typedef {[number,string,string,number?]} Row */
  /** @typedef {{at:string,level:'error'|'warn'|'info',text:string,count:number}} LogLine */
  /** @type {Row[]} */ let rows=[];
  /** @type {[number,string][]} */ let screens=[];
  try{
    const saved=JSON.parse(root.localStorage?.getItem(KEY)||'null'),old=saved?null:JSON.parse(root.localStorage?.getItem(OLD_KEY)||'[]');
    if(saved&&Array.isArray(saved.rows)){rows=saved.rows.slice(-KEEP);screens=Array.isArray(saved.screens)?saved.screens.slice(-TRAIL):[];}
    else{
      // The first version kept {at, level, text} objects under the old key; read them once, then drop the old key.
      if(Array.isArray(old))rows=old.map(line=>/** @type {Row} */ ([Date.parse(line.at)||0,String(line.level||'i')[0],String(line.text||'')]));
      root.localStorage?.removeItem(OLD_KEY);
    }
  }catch{rows=[];screens=[];}
  // Counts of what could not be kept, shown on the page, so a full or blocked storage is visible, not silent.
  const lost={saves:0,lines:0};
  let saveTimer=0;
  const save=()=>{if(saveTimer)return;saveTimer=Number(setTimeout(()=>{
    saveTimer=0;
    try{
      let text=JSON.stringify({v:2,rows,screens});
      // Keep within MAX_BYTES of the browser's shared storage: drop the oldest quarter until it fits.
      while(text.length>MAX_BYTES&&rows.length>COPY_RECENT){rows.splice(0,Math.ceil(rows.length/4));text=JSON.stringify({v:2,rows,screens});}
      root.localStorage?.setItem(KEY,text);
    }catch{lost.saves++;}
  },500));};

  /** One value as text: errors keep their stack's first lines, objects become short JSON. @param {unknown} value */
  function textOf(value){
    try{
      if(value instanceof Error)return [value.name+': '+value.message,...String(value.stack||'').split('\n').slice(1,4).map(s=>'    '+s.trim())].join('\n');
      if(typeof value==='string')return value;
      if(value===undefined)return 'undefined';
      if(value===null||typeof value!=='object')return String(value);
      // Only small plain objects become JSON. A frame, an image or a big array is named, not copied: the camera loop
      // logs while it reads, and turning pixels into text there would slow every read.
      if(Object.getPrototypeOf(value)!==Object.prototype)return `[${value.constructor?.name||'object'}]`;
      const keys=Object.keys(value);
      return keys.length>20?`{${keys.slice(0,20).join(', ')}, …}`:JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&v!==value?`[${v.constructor?.name||'object'}]`:v).slice(0,500);
    }catch{return String(value);}
  }
  /** Adds a line; the same line again only raises the count of the last row. @param {'error'|'warn'|'info'} level @param {unknown[]} parts */
  function add(level,parts){
    try{
      const text=parts.map(textOf).join(' ').slice(0,2000),letter=level[0],last=rows.at(-1),now=Date.now();
      if(last&&last[1]===letter&&last[2]===text){last[0]=now;last[3]=(last[3]||1)+1;}
      else{rows.push([now,letter,text]);if(rows.length>KEEP)rows.splice(0,rows.length-KEEP);}
      save();
      root.dispatchEvent?.(new CustomEvent('stock-assistant-log'));
    }catch{lost.lines++;}
  }
  /** Notes a screen the worker opened, such as "app:settings" or "item 5063003091760". The same screen twice is one entry. @param {string} name */
  function screen(name){
    try{
      const label=String(name||'').slice(0,80);
      if(!label||screens.at(-1)?.[1]===label)return;
      screens.push([Date.now(),label]);if(screens.length>TRAIL)screens.splice(0,screens.length-TRAIL);
      save();
    }catch{lost.lines++;}
  }
  if(typeof console!=='undefined')for(const level of LEVELS){
    const original=/** @type {any} */ (console)[level];
    if(typeof original!=='function')continue;
    /** @type {any} */ (console)[level]=(/** @type {unknown[]} */ ...parts)=>{add(/** @type {any} */ (level),parts);original.apply(console,parts);};
  }

  /** The lines, oldest first, as objects. @returns {LogLine[]} */
  const lines=()=>rows.map(([at,letter,text,count])=>({at:new Date(at).toISOString(),level:FROM_LETTER[letter]||'info',text,count:count||1}));
  const lineText=(/** @type {LogLine} */ line)=>`${line.at} ${line.level.toUpperCase().padEnd(5)} ${line.text}${line.count>1?` (repeated ${line.count} times)`:''}`;
  /**
   * The text to copy: a header that says which app and device, the last screens, then one line per entry, oldest first.
   * @param {string} [level] only this level @param {{all?:boolean}} [options] all lines, not only the recent COPY_RECENT
   */
  function asText(level='',options={}){
    const matching=lines().filter(line=>!level||line.level===level),shown=options.all?matching:matching.slice(-COPY_RECENT);
    const header=[`Stock Assistant log · ${g.document?.getElementById?.('nav-version')?.textContent||'version unknown'}`,
      `Copied ${new Date().toISOString()} · ${shown.length} of ${matching.length} line${matching.length===1?'':'s'}`,`${root.navigator?.userAgent||''}`,
      `Last screens: ${screens.map(([at,name])=>`${new Date(at).toISOString().slice(11,19)} ${name}`).join(' → ')||'none recorded'}`];
    return [...header,'',...shown.map(lineText)].join('\n');
  }
  const esc=(/** @type {unknown} */ value)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]||c);

  // Opt-in reports go to the Cloudflare Worker (cloudflare/src/worker.js), kept in its D1 database. Only on a tap.
  const REPORT_URL='https://stock-assistant-public.k1915361.workers.dev/api/report';
  /** Sends the shown lines to the developer. @param {string} text @returns {Promise<string>} what to tell the worker */
  async function send(text){
    try{
      const response=await fetch(REPORT_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:/ ERROR /.test(text)?'error':'log',build:g.document?.getElementById?.('nav-version')?.textContent||'',text:text.slice(-7900)})});
      const reply=await response.json().catch(()=>({}));
      return response.ok?'Sent to the developer. Thank you.':`Not sent: ${reply.error||`the server answered ${response.status}`}. Copy the lines into an email instead.`;
    }catch{return 'Not sent: no connection to the server. Copy the lines into an email instead.';}
  }
  /** Opens the log page. */
  function open(){
    let level='';
    g.openPage('app:log',`<p class="muted">Errors, warnings and notes from this app on this device, with the last ${TRAIL} screens. Nothing is sent unless you tap Send. Send or copy them when something goes wrong.</p>
<div class="app-log-tools" role="toolbar" aria-label="Log">
<button type="button" class="primary" id="app-log-copy" data-icon="copy">Copy last ${COPY_RECENT}</button>
<button type="button" id="app-log-copy-all" data-icon="copy">Copy all</button>
<button type="button" id="app-log-send" data-icon="send">Send to developer</button>
<button type="button" id="app-log-all" data-log-level="" data-icon="list" aria-pressed="true">All</button>
<button type="button" id="app-log-errors" data-log-level="error" data-icon="warning" aria-pressed="false">Errors</button>
<button type="button" id="app-log-warnings" data-log-level="warn" data-icon="warning" aria-pressed="false">Warnings</button>
<button type="button" id="app-log-clear" data-icon="trash">Clear</button></div>
<p id="app-log-status" class="demoted" role="status" aria-live="polite">${lost.saves||lost.lines?`This device could not keep ${lost.saves} save${lost.saves===1?'':'s'} and ${lost.lines} line${lost.lines===1?'':'s'}; storage may be full.`:''}</p>
<pre id="app-log" class="app-log" tabindex="0" aria-label="Log lines"></pre>
<p id="app-log-screens" class="demoted"></p>`,{title:'App log'});
    const view=/** @type {HTMLElement} */ (document.getElementById('app-log')),status=/** @type {HTMLElement} */ (document.getElementById('app-log-status'));
    const draw=()=>{
      const shown=lines().filter(line=>!level||line.level===level).slice(-COPY_RECENT);
      view.innerHTML=shown.length?shown.map(line=>`<span class="log-${line.level}">${esc(line.at.replace('T',' ').slice(0,19))} ${line.level.toUpperCase().padEnd(5)} ${esc(line.text)}${line.count>1?` <span class="muted">×${line.count}</span>`:''}</span>`).join('\n'):'No lines yet. Errors and warnings will appear here.';
      /** @type {HTMLElement} */ (document.getElementById('app-log-screens')).textContent=`${rows.length} line${rows.length===1?'':'s'} kept, up to ${KEEP}. Last screens: ${screens.map(([,name])=>name).join(' → ')||'none yet'}.`;
      document.querySelectorAll('[data-log-level]').forEach(button=>button.setAttribute('aria-pressed',String(/** @type {HTMLElement} */ (button).dataset.logLevel===level)));
      view.scrollTop=view.scrollHeight;
    };
    document.querySelectorAll('[data-log-level]').forEach(button=>{/** @type {HTMLElement} */ (button).onclick=()=>{level=/** @type {HTMLElement} */ (button).dataset.logLevel||'';draw();};});
    const copy=async(/** @type {boolean} */ all)=>{
      const text=asText(level,{all});
      try{await navigator.clipboard.writeText(text);status.textContent=`Copied ${all?'all lines':`the last ${COPY_RECENT} lines`}. Paste them into an email or a chat.`;}
      catch{
        // No clipboard (an old WebView or a blocked permission): select the lines so the worker can copy them by hand.
        const range=document.createRange();range.selectNodeContents(view);const sel=getSelection();sel?.removeAllRanges();sel?.addRange(range);
        status.textContent='Copy is blocked here. The lines are selected; use the phone’s Copy.';
      }
    };
    /** @type {HTMLElement} */ (document.getElementById('app-log-copy')).onclick=()=>copy(false);
    /** @type {HTMLElement} */ (document.getElementById('app-log-copy-all')).onclick=()=>copy(true);
    /** @type {HTMLElement} */ (document.getElementById('app-log-send')).onclick=async()=>{status.textContent='Sending the last lines, the app version, the browser name and the last screens…';status.textContent=await send(asText(level));};
    /** @type {HTMLElement} */ (document.getElementById('app-log-clear')).onclick=()=>{rows=[];save();draw();status.textContent='Log cleared.';};
    g.AppUI?.hydrateIcons?.(document.getElementById('page-content'));
    draw();
  }
  g.AppLog={add,screen,lines,lost:()=>({...lost}),asText,open,KEEP,COPY_RECENT,TRAIL};
})(globalThis);
