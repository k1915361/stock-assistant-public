// @ts-check
'use strict';
// The shop map page (app:shop-map): placed items as boxes on a floor you can turn, tilt and zoom, drawn with CSS 3D
// transforms, so it needs no library and works offline. shop-map-core.js does the layout and the view numbers.
// Gestures (docs/design/style-rules.json, G1 to G6): drag turns and tilts, two fingers zoom and twist, a tap picks a
// box, a double tap on the floor resets the view. Each one also has a button, the arrow keys work, and the items are
// listed below the map. The boxes are drawn with DOM calls: each is a 3D shape with a name, not a text button.
(function(root){
  const g=/** @type {any} */ (root);
  const CELL=56,LEVEL=34,MAX_DROP_DELAY=24;
  const reduced=()=>!!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const esc=(/** @type {unknown} */ value)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]||c);
  /** @param {string} tag @param {string} className @param {HTMLElement} [parent] */
  const el=(tag,className,parent)=>{const node=document.createElement(tag);node.className=className;parent?.appendChild(node);return node;};
  /** A label that always faces the viewer. @param {HTMLElement} parent @param {string} text @param {number} lift */
  function label(parent,text,lift){const node=el('span','map-label',parent);node.textContent=text;node.style.setProperty('--lift',lift+'px');return node;}

  /**
   * Opens the map. With a barcode, that item is picked and hops once the boxes have landed.
   * @param {any[]} events
   * @param {string} [barcode]
   */
  function open(events,barcode=''){
    const Core=g.ShopMapCore;
    let showingExample=false,map=Core.layout(events),view={...Core.VIEW},selected='';
    g.openPage('app:shop-map',`<p class="muted shop-map-help" id="shop-map-help">Drag to turn, pinch or scroll to zoom, tap a box to see the item. Double-tap the floor to reset.</p>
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
      world.style.setProperty('--spin',view.spin+'deg');world.style.setProperty('--tilt',view.tilt+'deg');world.style.setProperty('--zoom',String(view.zoom));
      stage.classList.toggle('is-close',view.zoom>=1.4);
      const flat=byId('shop-map-flat');flat.setAttribute('aria-pressed',String(view.tilt===0));
    };
    const setView=(/** @type {any} */ next,ease=true)=>{view=Core.clampView(next);apply(ease);};

    function draw(){
      world.replaceChildren();boxes=new Map();
      world.style.width=map.size.w*CELL+'px';world.style.height=map.size.d*CELL+'px';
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
        const px=g.ItemSizeCore.toPixels(g.ItemSizeCore.estimate(box.name,box.department),{cell:CELL,level:LEVEL}),column=`${box.x},${box.y}`;
        box.px=px;box.lift=box.z?columnTop.get(column)??box.z*LEVEL:0;columnTop.set(column,box.lift+px.h);
      });
      map.boxes.forEach((/** @type {any} */ box,/** @type {number} */ i)=>{
        const node=/** @type {HTMLButtonElement} */ (el('button',`map-box map-tone-${tones.get(`${box.area}\u0000${box.department}`)}${box.from==='history'?' is-history':''}`,world));
        node.type='button';node.dataset.barcode=box.barcode;node.setAttribute('aria-label',Core.describe(box));node.title=box.name;
        Object.assign(node.style,{left:box.x*CELL+(CELL-box.px.w)/2+'px',top:box.y*CELL+(CELL-box.px.d)/2+'px'});
        for(const [name,value] of [['--z',box.lift],['--bw',box.px.w],['--bd',box.px.d],['--bh',box.px.h]])node.style.setProperty(String(name),value+'px');
        node.style.setProperty('--i',String(Math.min(i,MAX_DROP_DELAY)));
        const body=el('span','map-body',node);
        for(const face of ['top','front','back','left','right'])el('span',`map-face map-${face}`,body);
        if(box.z===0)el('span','map-shadow',node);
        label(body,box.name,box.px.h+6).classList.add('map-box-label');
        node.onclick=()=>select(box.barcode,true);
        boxes.set(box.barcode,node);
      });
      byId('shop-map-list').innerHTML=map.boxes.length?`<ol class="shop-map-list">${map.boxes.map((/** @type {any} */ b)=>`<li><button type="button" class="quiet" data-map-pick="${esc(b.barcode)}" data-icon="cube">${esc(b.name)} <span class="muted">· ${esc(b.department)}</span></button></li>`).join('')}</ol>`
        :'<p class="muted">No items yet. After a scan, choose where you found the item or tap Found here; it appears here.</p><button type="button" id="shop-map-try" data-icon="sparkle">Show example data</button>';
      byId('shop-map-list').querySelectorAll('[data-map-pick]').forEach(button=>{/** @type {HTMLElement} */ (button).onclick=()=>{select(/** @type {HTMLElement} */ (button).dataset.mapPick||'',true);stage.scrollIntoView?.({block:'nearest',behavior:reduced()?'auto':'smooth'});};});
      const tryButton=document.getElementById('shop-map-try');if(tryButton)tryButton.onclick=()=>showExample(true);
      byId('shop-map-example').hidden=!showingExample;
      g.AppUI.hydrateIcons?.(byId('shop-map-list'));
      if(selected&&boxes.has(selected))select(selected,false);else detail(null);
    }
    function showExample(/** @type {boolean} */ on){
      showingExample=on;map=Core.layout(on?Core.example(Date.now()):events);selected='';draw();setView({...Core.VIEW},true);
    }
    /** The detail panel for the picked box, with the boxes it was placed against. @param {any} box */
    function detail(box){
      const panel=byId('shop-map-detail');
      if(!box){panel.innerHTML=map.boxes.length?'<p class="muted">Tap a box to see the item.</p>':'';return;}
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
    /** Picks a box: it lights up and hops, its links are drawn on the floor. @param {string} barcode @param {boolean} hop */
    function select(barcode,hop){
      const box=map.boxes.find((/** @type {any} */ b)=>b.barcode===barcode);
      if(!box)return;
      selected=barcode;
      for(const [code,node] of boxes){node.classList.toggle('is-selected',code===barcode);node.setAttribute('aria-pressed',String(code===barcode));}
      world.querySelectorAll('.map-link').forEach(node=>node.remove());
      for(const link of Core.links(map.boxes,barcode)){
        const ax=(link.from.x+0.5)*CELL,ay=(link.from.y+0.5)*CELL,bx=(link.to.x+0.5)*CELL,by=(link.to.y+0.5)*CELL;
        const line=el('div','map-link',world);
        Object.assign(line.style,{left:ax+'px',top:ay+'px',width:Math.hypot(bx-ax,by-ay)+'px',transform:`rotate(${Math.atan2(by-ay,bx-ax)}rad)`});
      }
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
        if(now-lastTap<=Core.GESTURE.doubleTapMs){lastTap=0;setView({...Core.VIEW},true);}else lastTap=now;
      }
    };
    stage.addEventListener('pointerup',end);stage.addEventListener('pointercancel',end);
    // A drag that ends on a box is not a tap on it.
    stage.addEventListener('click',event=>{if(dragged){event.stopPropagation();event.preventDefault();dragged=false;}},true);
    stage.addEventListener('wheel',event=>{event.preventDefault();stopFling();setView({...view,zoom:view.zoom*Math.exp(-event.deltaY*0.0015)},false);},{passive:false});
    stage.addEventListener('keydown',event=>{
      /** @type {Record<string,()=>any>} */
      const keys={ArrowLeft:()=>({...view,spin:view.spin-15}),ArrowRight:()=>({...view,spin:view.spin+15}),ArrowUp:()=>({...view,tilt:view.tilt+10}),ArrowDown:()=>({...view,tilt:view.tilt-10}),
        '+':()=>({...view,zoom:view.zoom*1.2}),'=':()=>({...view,zoom:view.zoom*1.2}),'-':()=>({...view,zoom:view.zoom/1.2}),'0':()=>({...Core.VIEW})};
      const next=keys[event.key];if(!next)return;event.preventDefault();stopFling();setView(next(),true);
    });
    byId('shop-map-left').onclick=()=>setView({...view,spin:view.spin-30});
    byId('shop-map-right').onclick=()=>setView({...view,spin:view.spin+30});
    byId('shop-map-in').onclick=()=>setView({...view,zoom:view.zoom*1.25});
    byId('shop-map-out').onclick=()=>setView({...view,zoom:view.zoom/1.25});
    byId('shop-map-flat').onclick=()=>setView(view.tilt===0?{...view,tilt:Core.VIEW.tilt}:{...view,tilt:0,spin:0});
    byId('shop-map-reset').onclick=()=>setView({...Core.VIEW});
    g.AppUI.hydrateIcons?.(document.querySelector('.shop-map-controls'));
    draw();apply();
    if(barcode&&boxes.has(barcode)){select(barcode,false);setTimeout(()=>select(barcode,true),reduced()?0:600);}
  }
  g.ShopMapUI={open};
})(globalThis);
