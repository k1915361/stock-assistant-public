// @ts-check
'use strict';
// The app log (app:log): errors, warnings and info lines, kept like a terminal so a worker can copy them into an
// email or a Claude Code chat. It wraps console.error, console.warn and console.info, keeps the last LIMIT lines
// in this browser's storage, and never sends them anywhere. Load it first, so it sees every later line.
// Logging never throws: a broken log must not break the app.
(function(root){
  const g=/** @type {any} */ (root);
  const KEY='stockAssistant.appLog',LIMIT=400,LEVELS=Object.freeze(['error','warn','info']);
  /** @typedef {{at:string,level:'error'|'warn'|'info',text:string}} LogLine */
  /** @type {LogLine[]} */
  let lines=[];
  try{const saved=JSON.parse(root.localStorage?.getItem(KEY)||'[]');if(Array.isArray(saved))lines=saved.slice(-LIMIT);}catch{lines=[];}
  // Counts of what could not be kept, shown on the page, so a full or blocked storage is visible, not silent.
  const lost={saves:0,lines:0};
  let saveTimer=0;
  const save=()=>{if(saveTimer)return;saveTimer=Number(setTimeout(()=>{saveTimer=0;try{root.localStorage?.setItem(KEY,JSON.stringify(lines));}catch{lost.saves++;}},500));};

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
  /** Adds a line. @param {'error'|'warn'|'info'} level @param {unknown[]} parts */
  function add(level,parts){
    try{
      lines.push({at:new Date().toISOString(),level,text:parts.map(textOf).join(' ').slice(0,2000)});
      if(lines.length>LIMIT)lines.splice(0,lines.length-LIMIT);
      save();
      root.dispatchEvent?.(new CustomEvent('stock-assistant-log'));
    }catch{lost.lines++;}
  }
  if(typeof console!=='undefined')for(const level of LEVELS){
    const original=/** @type {any} */ (console)[level];
    if(typeof original!=='function')continue;
    /** @type {any} */ (console)[level]=(/** @type {unknown[]} */ ...parts)=>{add(/** @type {any} */ (level),parts);original.apply(console,parts);};
  }

  /** The text to copy: a header that says which app and device, then one line per entry, oldest first. @param {string} [level] */
  function asText(level=''){
    const shown=lines.filter(line=>!level||line.level===level);
    const header=[`Stock Assistant log · ${g.document?.getElementById?.('nav-version')?.textContent||'version unknown'}`,`Copied ${new Date().toISOString()} · ${shown.length} line${shown.length===1?'':'s'}`,`${root.navigator?.userAgent||''}`];
    return [...header,'',...shown.map(line=>`${line.at} ${line.level.toUpperCase().padEnd(5)} ${line.text}`)].join('\n');
  }
  const esc=(/** @type {unknown} */ value)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]||c);

  /** Opens the log page. */
  function open(){
    let level='';
    g.openPage('app:log',`<p class="muted">Errors, warnings and notes from this app on this device. Nothing is sent. Copy them into an email or a chat when something goes wrong.</p>
<div class="app-log-tools" role="toolbar" aria-label="Log">
<button type="button" class="primary" id="app-log-copy" data-icon="copy">Copy log</button>
<button type="button" id="app-log-all" data-log-level="" data-icon="list" aria-pressed="true">All</button>
<button type="button" id="app-log-errors" data-log-level="error" data-icon="warning" aria-pressed="false">Errors</button>
<button type="button" id="app-log-warnings" data-log-level="warn" data-icon="warning" aria-pressed="false">Warnings</button>
<button type="button" id="app-log-clear" data-icon="trash">Clear</button></div>
<p id="app-log-status" class="demoted" role="status" aria-live="polite">${lost.saves||lost.lines?`This device could not keep ${lost.saves} save${lost.saves===1?'':'s'} and ${lost.lines} line${lost.lines===1?'':'s'}; storage may be full.`:''}</p>
<pre id="app-log" class="app-log" tabindex="0" aria-label="Log lines"></pre>`,{title:'App log'});
    const view=/** @type {HTMLElement} */ (document.getElementById('app-log')),status=/** @type {HTMLElement} */ (document.getElementById('app-log-status'));
    const draw=()=>{
      const shown=lines.filter(line=>!level||line.level===level);
      view.innerHTML=shown.length?shown.map(line=>`<span class="log-${line.level}">${esc(line.at.replace('T',' ').slice(0,19))} ${line.level.toUpperCase().padEnd(5)} ${esc(line.text)}</span>`).join('\n'):'No lines yet. Errors and warnings will appear here.';
      document.querySelectorAll('[data-log-level]').forEach(button=>button.setAttribute('aria-pressed',String(/** @type {HTMLElement} */ (button).dataset.logLevel===level)));
      view.scrollTop=view.scrollHeight;
    };
    document.querySelectorAll('[data-log-level]').forEach(button=>{/** @type {HTMLElement} */ (button).onclick=()=>{level=/** @type {HTMLElement} */ (button).dataset.logLevel||'';draw();};});
    /** @type {HTMLElement} */ (document.getElementById('app-log-copy')).onclick=async()=>{
      const text=asText(level);
      try{await navigator.clipboard.writeText(text);status.textContent='Copied. Paste it into an email or a chat.';}
      catch{
        // No clipboard (an old WebView or a blocked permission): select the lines so the worker can copy them by hand.
        const range=document.createRange();range.selectNodeContents(view);const sel=getSelection();sel?.removeAllRanges();sel?.addRange(range);
        status.textContent='Copy is blocked here. The lines are selected; use the phone’s Copy.';
      }
    };
    /** @type {HTMLElement} */ (document.getElementById('app-log-clear')).onclick=()=>{lines=[];save();draw();status.textContent='Log cleared.';};
    g.AppUI?.hydrateIcons?.(document.getElementById('page-content'));
    draw();
  }
  g.AppLog={add,lines:()=>lines.slice(),lost:()=>({...lost}),asText,open,LIMIT};
})(globalThis);
