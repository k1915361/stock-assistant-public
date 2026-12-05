// @ts-check
'use strict';
// The shop map page (app:shop-map): placed items as boxes on a floor you can turn, tilt and zoom, drawn with CSS 3D
// transforms, so it needs no library and works offline. shop-map-core.js does the layout and the view numbers.
// Gestures (docs/design/style-rules.json, G1 to G6): drag turns and tilts, two fingers zoom and twist, a tap picks a
// box, a double tap on the floor resets the view. Each one also has a button, the arrow keys work, and the items are
// listed below the map. The boxes are drawn with DOM calls: each is a 3D shape with a name, not a text button.
(function(root){
  const g=/** @type {any} */ (root);
  const FIND_CELL=56,PLAN_CELL=20,LEVEL=34,MAX_DROP_DELAY=24;
  let CELL=FIND_CELL;
  const press=(/** @type {Element} */ node,/** @type {boolean} */ on)=>node.setAttribute('aria-pressed',String(on));
  const reduced=()=>!!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const esc=(/** @type {unknown} */ value)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]||c);
  /** @param {string} tag @param {string} className @param {HTMLElement} [parent] */
  const el=(tag,className,parent)=>{const node=document.createElement(tag);node.className=className;parent?.appendChild(node);return node;};
  /** A label that always faces the viewer. @param {HTMLElement} parent @param {string} text @param {number} lift */
  function label(parent,text,lift){const node=el('span','map-label',parent);node.textContent=text;node.style.setProperty('--lift',lift+'px');return node;}

  // The plan layout (ShopMapCore.planLayout) is built from the imported plans when the phone is idle after start-up,
  // kept in memory, and saved in the browser's Cache Storage under the plans' key, so the next start reads it back
  // instead of building it again. Importing or removing a plan changes the key, so the layout is rebuilt.
  const PLAN_CACHE='stock-plan-layout';
  /** @type {{key:string,layout:any}|null} */ let planMemo=null;
  /** @type {Promise<any>|null} */ let planWarming=null;
  /** @type {{products:any[],documents:any[]}} */ let plans={products:[],documents:[]};
  const plansNow=()=>plans;
  // Fixture positions a worker corrected by hand, kept on this device only: fixture id to its cell on the floor.
  const MOVES_KEY='shop-map-moves-v1';
  /** @returns {Record<string,{x:number,y:number}>} */
  function loadMoves(){try{return JSON.parse(localStorage.getItem(MOVES_KEY)||'{}')||{};}catch{return {};}}
  /** @param {Record<string,{x:number,y:number}>} moves @returns {boolean} whether it was saved */
  function saveMoves(moves){try{localStorage.setItem(MOVES_KEY,JSON.stringify(moves));return true;}catch(error){console.warn('Shop map: the moved fixture could not be saved on this device.',error);return false;}}
  const planWithMoves=()=>g.ShopMapCore.withMoves(planLayoutNow(),loadMoves());
  /** The layout for the plans loaded now, built at once if it is not ready. */
  function planLayoutNow(){
    const {products,documents}=plansNow(),key=g.ShopMapCore.planKey(products,documents);
    if(!planMemo||planMemo.key!==key)planMemo={key,layout:g.ShopMapCore.planLayout(products,documents)};
    return planMemo.layout;
  }
  /** Builds or reads the layout in the background, so opening the map is instant. Never throws. @param {any} [loaded] the plans just loaded */
  function warm(loaded){
    if(loaded&&loaded!==plans){plans={products:loaded.products||[],documents:loaded.documents||[]};planWarming=null;}
    if(planWarming)return planWarming;
    const idle=(/** @type {() => void} */ fn)=>root.requestIdleCallback?root.requestIdleCallback(fn,{timeout:4000}):setTimeout(fn,1500);
    planWarming=new Promise(resolve=>idle(async()=>{
      const {products,documents}=plansNow(),key=g.ShopMapCore.planKey(products,documents),url=`./plan-layout.json?key=${encodeURIComponent(key)}`;
      try{
        if(!products.length){resolve(null);return;}
        const cache=root.caches?await root.caches.open(PLAN_CACHE):null,hit=cache&&await cache.match(url);
        if(hit){planMemo={key,layout:await hit.json()};console.info(`Shop map: plan layout read from cache (${planMemo.layout.fixtures.length} fixtures).`);}
        else{
          const started=performance.now();planLayoutNow();
          console.info(`Shop map: plan layout built in ${Math.round(performance.now()-started)} ms (${planMemo?.layout.fixtures.length} fixtures, ${planMemo?.layout.items} items).`);
          if(cache){for(const old of await cache.keys())await cache.delete(old);await cache.put(url,new Response(JSON.stringify(planMemo?.layout),{headers:{'Content-Type':'application/json'}}));}
        }
      }catch(error){console.warn('Shop map: plan layout cache unavailable, built in memory instead.',error);}
      resolve(planMemo?.layout);
    }));
    return planWarming;
  }
  /** The plan layout in the map's shape: each fixture is one long box, each family a coloured strip. @param {any} plan */
  function planMap(plan){
    const tones=new Map(),boxes=[],blocks=[];
    for(const f of plan.fixtures){
      if(!tones.has(f.family))tones.set(f.family,tones.size%6);
      boxes.push({barcode:f.id,name:f.name,area:f.area,department:f.family,x:f.x,y:f.y,z:0,relation:'',relativeTo:'',relativeToName:'',at:'',from:'plan',span:f.bays,fixture:f,
        px:{w:f.bays*PLAN_CELL-4,d:PLAN_CELL-6,h:18+Math.min(20,f.items.length/4)}});
    }
    for(const [family,tone] of tones){
      const mine=plan.fixtures.filter((/** @type {any} */ f)=>f.family===family),area=mine[0].area;
      for(const areaName of new Set(mine.map((/** @type {any} */ f)=>f.area))){
        const inArea=mine.filter((/** @type {any} */ f)=>f.area===areaName),x0=Math.min(...inArea.map((/** @type {any} */ f)=>f.x)),y0=Math.min(...inArea.map((/** @type {any} */ f)=>f.y));
        const x1=Math.max(...inArea.map((/** @type {any} */ f)=>f.x+f.bays)),y1=Math.max(...inArea.map((/** @type {any} */ f)=>f.y+1));
        blocks.push({name:family,area:areaName||area,x:x0,y:y0,w:x1-x0,d:y1-y0,h:1,count:inArea.length,tone});
      }
    }
    return {areas:plan.areas.map((/** @type {any} */ a)=>({name:a.name,x:0,y:a.y,w:plan.size.w,d:a.d})),blocks,boxes,size:{w:plan.size.w,d:plan.size.d,h:1}};
  }
  const shelf=(/** @type {number} */ up)=>up>=0.67?'top shelf':up>=0.34?'middle shelf':'bottom shelf';
  const side=(/** @type {number} */ across)=>across<0.34?'left':across<0.67?'middle':'right';

  /**
   * Opens the map. With a barcode, that item is picked and hops once the boxes have landed; in the plans view its
   * fixture is picked and the item is marked on the fixture's front.
   * @param {any[]} events
   * @param {string} [barcode]
   * @param {'plans'|'finds'|''} [startIn] which view opens first; by default the plans when there are no finds
   */
  function open(events,barcode='',startIn=''){
    const Core=g.ShopMapCore;
    const finds=Core.layout(events),hasPlans=plansNow().products.length>0;
    let mode=startIn||(finds.boxes.length||!hasPlans?'finds':'plans');
    if(mode==='plans'&&!hasPlans)mode='finds';
    const home=()=>mode==='plans'?{spin:0,tilt:35,zoom:1}:{...Core.VIEW};
    let showingExample=false,map=mode==='plans'?planMap(planWithMoves()):finds,view=home(),selected='',pan={x:0,y:0},marked=barcode;
    CELL=mode==='plans'?PLAN_CELL:FIND_CELL;
    g.openPage('app:shop-map',`<p class="muted shop-map-help" id="shop-map-help">Drag to turn, pinch or scroll to zoom, tap a box to see the item. Double-tap the floor to reset.</p>
<div class="shop-map-modes" role="group" aria-label="What the map shows"><button type="button" id="shop-map-plans" data-icon="list" aria-pressed="false">Plans</button><button type="button" id="shop-map-finds" data-icon="cube" aria-pressed="false">My finds</button></div>
<p id="shop-map-example" class="cue" role="status" hidden>${g.AppUI.iconMarkup('sparkle')}Example data, not your placements.</p>
<div class="shop-map-stage" id="shop-map-stage" tabindex="0" role="group" aria-roledescription="3D map" aria-label="Shop map. Arrow keys turn and tilt, plus and minus zoom, 0 resets." aria-describedby="shop-map-help"><div class="shop-map-world" id="shop-map-world"></div></div>
<div class="shop-map-controls" role="toolbar" aria-label="Map view">
<button type="button" id="shop-map-left" data-icon="turnLeft" aria-label="Turn left"></button><button type="button" id="shop-map-right" data-icon="turnRight" aria-label="Turn right"></button>
<button type="button" id="shop-map-out" data-icon="zoomOut" aria-label="Zoom out"></button><button type="button" id="shop-map-in" data-icon="zoomIn" aria-label="Zoom in"></button>
<button type="button" id="shop-map-flat" data-icon="page" aria-pressed="false">Flat</button><button type="button" id="shop-map-reset" data-icon="refresh">Reset</button></div>
<section id="shop-map-detail" class="shop-map-detail" aria-live="polite"></section>
<section class="group"><h3 class="group-title" id="shop-map-list-title">Items on the map</h3><div id="shop-map-list"></div></section>`,{title:'Shop map'});
    const stage=/** @type {HTMLElement} */ (document.getElementById('shop-map-stage')),world=/** @type {HTMLElement} */ (document.getElementById('shop-map-world'));
    const byId=(/** @type {string} */ id)=>/** @type {HTMLElement} */ (document.getElementById(id));
    /** @type {Map<string,HTMLElement>} */ let boxes=new Map();

    // The view lives in three CSS variables on the world; the labels read them to keep facing the viewer.
    const apply=(ease=false)=>{
      world.classList.toggle('is-easing',ease&&!reduced());
      world.style.setProperty('--pan-x',pan.x+'px');world.style.setProperty('--pan-y',pan.y+'px');
      world.style.setProperty('--spin',view.spin+'deg');world.style.setProperty('--tilt',view.tilt+'deg');world.style.setProperty('--zoom',String(view.zoom));
      stage.classList.toggle('is-close',view.zoom>=1.4);stage.classList.toggle('is-plans',mode==='plans');
      const flat=byId('shop-map-flat');press(flat,view.tilt===0);
      clearSoon();
    };
    // Like a street map, a label is shown only where it covers no label of more weight: the picked box first, then
    // areas, families and boxes. It is worked out once the view stops moving, from the labels' boxes on screen.
    let clearTimer=0;
    const clearSoon=()=>{clearTimeout(clearTimer);clearTimer=setTimeout(clearLabels,world.classList.contains('is-easing')?420:90);};
    function clearLabels(){
      if(!world.isConnected)return;
      const frame=stage.getBoundingClientRect();
      const labels=[...world.querySelectorAll('.map-box.is-selected .map-label'),...world.querySelectorAll('.map-area-label'),...world.querySelectorAll('.map-block-label'),...world.querySelectorAll('.map-box:not(.is-selected) .map-box-label')];
      const rects=labels.map(node=>{const r=node.getBoundingClientRect();return r.right<frame.left||r.left>frame.right||r.bottom<frame.top||r.top>frame.bottom?{left:0,top:0,right:0,bottom:0,width:0}:r;});
      Core.clearLabels(rects,4).forEach((/** @type {boolean} */ shown,/** @type {number} */ i)=>labels[i].classList.toggle('is-clear',shown));
    }
    const setView=(/** @type {any} */ next,ease=true)=>{view=Core.clampView(next);apply(ease);};

    function draw(){
      world.replaceChildren();boxes=new Map();
      press(byId('shop-map-plans'),mode==='plans');press(byId('shop-map-finds'),mode==='finds');
      byId('shop-map-plans').hidden=!hasPlans;
      byId('shop-map-help').textContent=mode==='plans'?'Fixtures from your plans, placed by their codes and bay numbers: a guess, not a survey. Tap a fixture to see its shelves.':'Drag to turn, pinch or scroll to zoom, tap a box to see the item. Double-tap the floor to reset.';
      byId('shop-map-list-title').textContent=mode==='plans'?'Fixtures from plans':'Items on the map';
      world.style.width=map.size.w*CELL+'px';world.style.height=map.size.d*CELL+'px';world.style.setProperty('--cell',CELL+'px');
      // Fit the whole floor in the stage at zoom 1, whatever way it is turned.
      world.style.setProperty('--fit',String(Math.min(1.2,(stage.clientWidth||360)*0.8/Math.hypot(map.size.w*CELL+24,map.size.d*CELL+24))));
      for(const area of map.areas){
        const node=el('div','map-area',world);Object.assign(node.style,{left:area.x*CELL-12+'px',top:area.y*CELL-12+'px',width:area.w*CELL+24+'px',height:area.d*CELL+24+'px'});
        label(node,area.name,4).classList.add('map-area-label');
      }
      for(const block of map.blocks){
        const node=el('div',`map-block map-tone-${block.tone}`,world);Object.assign(node.style,{left:block.x*CELL+'px',top:block.y*CELL+'px',width:block.w*CELL+'px',height:block.d*CELL+'px'});
        label(node,`${block.name} · ${block.count}`,block.h*LEVEL+16).classList.add('map-block-label');
      }
      const tones=new Map(map.blocks.map((/** @type {any} */ b)=>[`${b.area}\u0000${b.name}`,b.tone]));
      // Each box is drawn at its estimated size (item-size-core.js), and a stacked box rests on the ones below it.
      /** @type {Map<string,number>} */ const columnTop=new Map();
      [...map.boxes].sort((/** @type {any} */ a,/** @type {any} */ b)=>a.z-b.z).forEach((/** @type {any} */ box)=>{
        if(box.px)return;
        const px=g.ItemSizeCore.toPixels(g.ItemSizeCore.estimate(box.name,box.department),{cell:CELL,level:LEVEL}),column=`${box.x},${box.y}`;
        box.px=px;box.lift=box.z?columnTop.get(column)??box.z*LEVEL:0;columnTop.set(column,box.lift+px.h);
      });
      map.boxes.forEach((/** @type {any} */ box,/** @type {number} */ i)=>{
        const node=/** @type {HTMLButtonElement} */ (el('button',`map-box map-tone-${tones.get(`${box.area}\u0000${box.department}`)}${box.from==='history'?' is-history':''}`,world));
        node.type='button';node.dataset.barcode=box.barcode;node.setAttribute('aria-label',Core.describe(box));node.title=box.name;
        const span=(box.span||1)*CELL;box.lift=box.lift||0;
        Object.assign(node.style,{left:box.x*CELL+(span-box.px.w)/2+'px',top:box.y*CELL+(CELL-box.px.d)/2+'px'});
        for(const [name,value] of [['--z',box.lift],['--bw',box.px.w],['--bd',box.px.d],['--bh',box.px.h]])node.style.setProperty(String(name),value+'px');
        node.style.setProperty('--i',String(Math.min(i,MAX_DROP_DELAY)));
        const body=el('span','map-body',node);
        for(const face of ['top','front','back','left','right'])el('span',`map-face map-${face}`,body);
        // A fixture's bays are numbered on its top, read when close, like house numbers along a street.
        if(box.fixture&&box.span>1){const bays=el('span','map-bays',/** @type {HTMLElement} */ (body.firstChild));for(let n=1;n<=box.span;n++)el('span','',bays).textContent=String(n);}
        if(box.z===0)el('span','map-shadow',node);
        if(box.fixture?.moved)node.classList.add('is-moved');
        label(body,box.name,box.px.h+6).classList.add('map-box-label');
        node.onclick=()=>select(box.barcode,true);
        boxes.set(box.barcode,node);
      });
      byId('shop-map-list').innerHTML=mode==='plans'?planList():map.boxes.length?`<ol class="shop-map-list">${map.boxes.map((/** @type {any} */ b)=>`<li><button type="button" class="quiet" data-map-pick="${esc(b.barcode)}" data-icon="cube">${esc(b.name)} <span class="muted">· ${esc(b.department)}</span></button></li>`).join('')}</ol>`
        :'<p class="muted">No items yet. After a scan, choose where you found the item or tap Found here; it appears here.</p><button type="button" id="shop-map-try" data-icon="sparkle">Show example data</button>';
      byId('shop-map-list').querySelectorAll('[data-map-pick]').forEach(button=>{/** @type {HTMLElement} */ (button).onclick=()=>{select(/** @type {HTMLElement} */ (button).dataset.mapPick||'',true);stage.scrollIntoView?.({block:'nearest',behavior:reduced()?'auto':'smooth'});};});
      const tryButton=document.getElementById('shop-map-try');if(tryButton)tryButton.onclick=()=>showExample(true);
      byId('shop-map-example').hidden=!showingExample;
      g.AppUI.hydrateIcons?.(byId('shop-map-list'));
      if(selected&&boxes.has(selected))select(selected,false);else detail(null);
      clearSoon();
    }
    function showExample(/** @type {boolean} */ on){
      showingExample=on;map=Core.layout(on?Core.example(Date.now()):events);selected='';draw();setView(home(),true);
    }
    /** The plans list: one row per fixture, grouped by family, in the map's order. */
    function planList(){
      const fixtures=map.boxes.map((/** @type {any} */ b)=>b.fixture),families=[...new Set(fixtures.map((/** @type {any} */ f)=>f.family))];
      return families.map(family=>`<h4 class="shop-map-family">${esc(family)}</h4><ol class="shop-map-list">${fixtures.filter((/** @type {any} */ f)=>f.family===family).map((/** @type {any} */ f)=>`<li><button type="button" class="quiet" data-map-pick="${esc(f.id)}" data-icon="list">${esc(f.name)} <span class="muted">· ${f.bays} bay${f.bays===1?'':'s'} · ${f.items.length} items</span></button></li>`).join('')}</ol>`).join('');
    }
    function setMode(/** @type {'plans'|'finds'} */ next){
      if(next===mode)return;
      mode=next;showingExample=false;selected='';pan={x:0,y:0};CELL=mode==='plans'?PLAN_CELL:FIND_CELL;
      map=mode==='plans'?planMap(planWithMoves()):Core.layout(events);draw();setView(home(),true);
    }
    /** The front of a fixture: each item a dot where the plan's diagram puts it, then the items by bay and shelf. @param {any} f */
    function fixtureFront(f){
      const dots=f.items.map((/** @type {any} */ i)=>`<span class="plan-dot${i.barcode===marked?' is-marked':''}" style="left:${((i.bay-1+i.across*0.9+0.05)/f.bays*100).toFixed(1)}%;bottom:${(i.up*86+7).toFixed(1)}%"></span>`).join('');
      const bays=Array.from({length:f.bays},(_,i)=>`<span class="plan-bay" style="left:${(i/f.bays*100).toFixed(2)}%;width:${(100/f.bays).toFixed(2)}%">${i+1}</span>`).join('');
      const rows=[...f.items].sort((/** @type {any} */ a,/** @type {any} */ b)=>(b.barcode===marked?1:0)-(a.barcode===marked?1:0)).slice(0,60);
      return `<div class="plan-front" aria-hidden="true">${bays}${dots}</div>`+
        `<ol class="shop-map-list">${rows.map((/** @type {any} */ i)=>`<li><button type="button" class="quiet${i.barcode===marked?' is-marked':''}" data-map-item="${esc(i.barcode)}" data-icon="search">${esc(i.name||i.barcode)} <span class="muted">· bay ${i.bay}, ${shelf(i.up)}, ${side(i.across)}</span></button></li>`).join('')}</ol>`+
        (f.items.length>rows.length?`<p class="demoted">${f.items.length-rows.length} more; open the plan for the full list.</p>`:'');
    }
    /** The detail panel for the picked box, with the boxes it was placed against. @param {any} box */
    function detail(box){
      const panel=byId('shop-map-detail');
      if(!box){panel.innerHTML=map.boxes.length?'<p class="muted">Tap a box to see the item.</p>':'';return;}
      if(box.fixture){
        const f=box.fixture,item=f.items.find((/** @type {any} */ i)=>i.barcode===marked);
        panel.innerHTML=`<h3 class="group-title">${esc(f.name)}</h3><p>${esc([f.area,`${f.bays} bay${f.bays===1?'':'s'}`,`${f.items.length} items`].join(' · '))}</p>`+
          (item?`<p class="cue">${g.AppUI.iconMarkup('search')}${esc(item.name)}: bay ${item.bay}, ${shelf(item.up)}, ${side(item.across)}.</p>`:'')+fixtureFront(f)+
          `<p class="demoted">Shelves and sides are read from the dots on the plan's diagram; the floor position is guessed from the fixture code${f.moved?', then moved by hand on this device':''}.</p>`+
          `<div class="shop-map-move" role="group" aria-label="Move this fixture on the map"><button type="button" data-map-move="0,-1" data-icon="up" aria-label="Move up"></button><button type="button" data-map-move="-1,0" data-icon="left" aria-label="Move left"></button><button type="button" data-map-move="1,0" data-icon="right" aria-label="Move right"></button><button type="button" data-map-move="0,1" data-icon="down" aria-label="Move down"></button>${f.moved?'<button type="button" id="shop-map-unmove" data-icon="refresh">Put back</button>':''}</div>`;
        g.AppUI.hydrateIcons?.(panel);
        panel.querySelectorAll('[data-map-move]').forEach(button=>{/** @type {HTMLElement} */ (button).onclick=()=>{const [dx,dy]=String(/** @type {HTMLElement} */ (button).dataset.mapMove).split(',').map(Number);moveFixture(f,{x:f.x+dx,y:f.y+dy});};});
        const unmove=document.getElementById('shop-map-unmove');if(unmove)unmove.onclick=()=>moveFixture(f,null);
        panel.querySelectorAll('[data-map-item]').forEach(button=>{/** @type {HTMLElement} */ (button).onclick=()=>g.leaveOverlay().then(()=>g.lookup(/** @type {HTMLElement} */ (button).dataset.mapItem,false,true));});
        return;
      }
      const near=Core.links(map.boxes,box.barcode),size=g.ItemSizeCore.estimate(box.name,box.department);
      /** @type {Record<string,string>} */
      const sizeWords={name:'the size in its name',keyword:`a typical ${size.match}`,department:'a typical item in this department',default:'a typical item'};
      panel.innerHTML=`<h3 class="group-title">${esc(box.name)}</h3><p class="code">${esc(box.barcode)}</p><p>${esc(Core.describe(box))}</p>`+
        `<p class="demoted">About ${Math.round(size.w)} × ${Math.round(size.d)} × ${Math.round(size.h)} cm, guessed from ${esc(sizeWords[size.source])}.${box.from==='history'?' Placed from scan history.':''}</p>`+
        (near.length?`<ul class="shop-map-near">${near.map((/** @type {any} */ link)=>{const other=link.from.barcode===box.barcode?link.to:link.from;return `<li><button type="button" class="quiet" data-map-pick="${esc(other.barcode)}" data-icon="next">${esc(other.name)}</button></li>`;}).join('')}</ul>`:'')+
        (showingExample?'':`<div class="actions"><button type="button" id="shop-map-open" class="primary" data-icon="search">Open item</button></div>`);
      g.AppUI.hydrateIcons?.(panel);
      panel.querySelectorAll('[data-map-pick]').forEach(button=>{/** @type {HTMLElement} */ (button).onclick=()=>select(/** @type {HTMLElement} */ (button).dataset.mapPick||'',true);});
      const openButton=document.getElementById('shop-map-open');
      if(openButton)openButton.onclick=()=>g.leaveOverlay().then(()=>g.lookup(box.barcode,false,true));
    }
    /** Saves a fixture's corrected cell, or forgets it, and redraws with it still picked. @param {any} f @param {{x:number,y:number}|null} to */
    function moveFixture(f,to){
      const moves=loadMoves();if(to)moves[f.id]={x:Math.max(0,to.x),y:Math.max(0,to.y)};else delete moves[f.id];
      const saved=saveMoves(moves);map=planMap(g.ShopMapCore.withMoves(planLayoutNow(),moves));draw();
      if(!saved)byId('shop-map-detail').insertAdjacentHTML('afterbegin','<p class="cue" role="alert">This browser would not save the move, so it lasts until the map closes.</p>');
    }
    /** Picks a box: it lights up and hops, its links are drawn on the floor. @param {string} barcode @param {boolean} hop */
    function select(barcode,hop){
      const box=map.boxes.find((/** @type {any} */ b)=>b.barcode===barcode);
      if(!box)return;
      selected=barcode;
      for(const [code,node] of boxes){node.classList.toggle('is-selected',code===barcode);press(node,code===barcode);}
      world.querySelectorAll('.map-link').forEach(node=>node.remove());
      for(const link of Core.links(map.boxes,barcode)){
        const ax=(link.from.x+0.5)*CELL,ay=(link.from.y+0.5)*CELL,bx=(link.to.x+0.5)*CELL,by=(link.to.y+0.5)*CELL;
        const line=el('div','map-link',world);
        Object.assign(line.style,{left:ax+'px',top:ay+'px',width:Math.hypot(bx-ax,by-ay)+'px',transform:`rotate(${Math.atan2(by-ay,bx-ax)}rad)`});
      }
      // In the plans view the floor is large: centre the picked fixture and come closer.
      if(box.fixture){pan={x:map.size.w*CELL/2-(box.x+box.span/2)*CELL,y:map.size.d*CELL/2-(box.y+0.5)*CELL};if(view.zoom<3)view={...view,zoom:3};apply(true);}
      const node=boxes.get(barcode);
      if(node&&hop&&!reduced()){node.classList.remove('is-hopping');void node.offsetWidth;node.classList.add('is-hopping');}
      detail(box);
    }

    // Pointer gestures. A move under the tap slop is a tap; the pointer is captured only once it is a drag, so taps on
    // boxes still reach them as clicks.
    /** @type {Map<number,{x:number,y:number}>} */ const pointers=new Map();
    /** @type {any} */ let gesture=null;let dragged=false,lastTap=0,flingSpeed=0,frame=0,lastMove={t:0,spin:0};
    const stopFling=()=>{if(frame)cancelAnimationFrame(frame);frame=0;flingSpeed=0;};
    const fling=()=>{let last=performance.now();const step=(/** @type {number} */ now)=>{flingSpeed=Core.flingStep(flingSpeed);if(!flingSpeed){frame=0;return;}setView({...view,spin:view.spin+flingSpeed*(now-last)},false);last=now;frame=requestAnimationFrame(step);};frame=requestAnimationFrame(step);};
    const twoFinger=()=>{const [a,b]=[...pointers.values()];return {dist:Math.hypot(b.x-a.x,b.y-a.y)||1,angle:Math.atan2(b.y-a.y,b.x-a.x)};};
    stage.addEventListener('pointerdown',event=>{
      stopFling();pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if(pointers.size===1){gesture={kind:'drag',x:event.clientX,y:event.clientY,view:{...view}};dragged=false;}
      else if(pointers.size===2){gesture={kind:'pinch',...twoFinger(),view:{...view}};dragged=true;stage.setPointerCapture?.(event.pointerId);}
    });
    stage.addEventListener('pointermove',event=>{
      if(!pointers.has(event.pointerId)||!gesture)return;
      pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if(gesture.kind==='drag'){
        const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
        if(!dragged&&Math.hypot(dx,dy)<Core.GESTURE.tapSlopPx)return;
        if(!dragged){dragged=true;stage.setPointerCapture?.(event.pointerId);stage.classList.add('is-dragging');}
        const before={t:lastMove.t,spin:view.spin};setView(Core.drag(gesture.view,dx,dy),false);
        const now=performance.now();if(before.t)flingSpeed=(view.spin-before.spin)/Math.max(1,now-before.t);lastMove={t:now,spin:view.spin};
      }else if(pointers.size>=2){
        const now=twoFinger();setView(Core.pinch(gesture.view,now.dist/gesture.dist,(now.angle-gesture.angle)*180/Math.PI),false);
      }
    });
    const end=(/** @type {PointerEvent} */ event)=>{
      if(!pointers.delete(event.pointerId))return;
      stage.classList.remove('is-dragging');
      if(pointers.size===1){const [p]=[...pointers.values()];gesture={kind:'drag',x:p.x,y:p.y,view:{...view}};return;}
      if(pointers.size)return;
      const wasDrag=gesture?.kind==='drag'&&dragged;gesture=null;lastMove={t:0,spin:0};
      if(wasDrag&&event.type==='pointerup'&&Math.abs(flingSpeed)>Core.GESTURE.flingStopDegPerMs*4&&!reduced())fling();else flingSpeed=0;
      if(!dragged&&event.type==='pointerup'&&!(/** @type {HTMLElement} */ (event.target)).closest?.('.map-box')){
        const now=performance.now();
        if(now-lastTap<=Core.GESTURE.doubleTapMs){lastTap=0;pan={x:0,y:0};setView(home(),true);}else lastTap=now;
      }
    };
    stage.addEventListener('pointerup',end);stage.addEventListener('pointercancel',end);
    // A drag that ends on a box is not a tap on it.
    stage.addEventListener('click',event=>{if(dragged){event.stopPropagation();event.preventDefault();dragged=false;}},true);
    stage.addEventListener('wheel',event=>{event.preventDefault();stopFling();setView({...view,zoom:view.zoom*Math.exp(-event.deltaY*0.0015)},false);},{passive:false});
    stage.addEventListener('keydown',event=>{
      /** @type {Record<string,()=>any>} */
      const keys={ArrowLeft:()=>({...view,spin:view.spin-15}),ArrowRight:()=>({...view,spin:view.spin+15}),ArrowUp:()=>({...view,tilt:view.tilt+10}),ArrowDown:()=>({...view,tilt:view.tilt-10}),
        '+':()=>({...view,zoom:view.zoom*1.2}),'=':()=>({...view,zoom:view.zoom*1.2}),'-':()=>({...view,zoom:view.zoom/1.2}),'0':()=>home()};
      const next=keys[event.key];if(!next)return;event.preventDefault();stopFling();setView(next(),true);
    });
    byId('shop-map-left').onclick=()=>setView({...view,spin:view.spin-30});
    byId('shop-map-right').onclick=()=>setView({...view,spin:view.spin+30});
    byId('shop-map-in').onclick=()=>setView({...view,zoom:view.zoom*1.25});
    byId('shop-map-out').onclick=()=>setView({...view,zoom:view.zoom/1.25});
    byId('shop-map-flat').onclick=()=>setView(view.tilt===0?{...view,tilt:home().tilt}:{...view,tilt:0,spin:0});
    byId('shop-map-reset').onclick=()=>{pan={x:0,y:0};setView(home());};
    byId('shop-map-plans').onclick=()=>setMode('plans');byId('shop-map-finds').onclick=()=>setMode('finds');
    g.AppUI.hydrateIcons?.(document.querySelector('.shop-map-modes'));
    g.AppUI.hydrateIcons?.(document.querySelector('.shop-map-controls'));
    draw();apply();
    const pick=mode==='plans'?map.boxes.find((/** @type {any} */ b)=>b.fixture.items.some((/** @type {any} */ i)=>i.barcode===barcode))?.barcode:barcode;
    if(pick&&boxes.has(pick)){select(pick,false);setTimeout(()=>select(pick,true),reduced()?0:600);}
  }
  g.ShopMapUI={open,warm};
})(globalThis);
