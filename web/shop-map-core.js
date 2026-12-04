// @ts-check
'use strict';
// The shop map: where items were placed, as boxes on a floor. Pure rules; shop-map-ui.js draws them in 2.5D.
// The data is the placement choices (placement-core.js): each item's latest choice gives its area and department,
// and its relation (left of, above, behind...) puts it next to the item scanned before it. Items with no choice but a
// "Found here" or photo record in the scan history are added too: their spot's fixture is the department, and each
// one sits right of the item found before it in that fixture. "Not here" records are left out. Nothing new is stored.
// Units are cells: x runs left to right, y runs back to front, z is the shelf height.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ShopMapCore=api;})(/** @type {any} */ (globalThis),()=>{
  const SOURCE='placement-choice',HISTORY_AREA='From scan history',AREAS=Object.freeze(['Shop floor','Warehouse',HISTORY_AREA]);
  // A department row wraps after this many cells, and blocks keep a one-cell aisle between them.
  const ROW_CELLS=9,AISLE=1,AREA_GAP=2;
  /** @type {Readonly<Record<string,{x:number,y:number,z:number}>>} */
  const STEP=Object.freeze({left:{x:-1,y:0,z:0},right:{x:1,y:0,z:0},above:{x:0,y:0,z:1},below:{x:0,y:0,z:-1},behind:{x:0,y:-1,z:0},front:{x:0,y:1,z:0}});
  // The view: spin turns the floor, tilt leans it back (0 is a flat plan), zoom scales it. Gesture numbers are in
  // docs/design/style-rules.json (gesture.*); tests/shop-map-core.test.js checks the two agree.
  const VIEW=Object.freeze({spin:-30,tilt:55,zoom:1});
  const LIMITS=Object.freeze({tiltMin:0,tiltMax:70,zoomMin:0.5,zoomMax:2.5});
  const GESTURE=Object.freeze({tapSlopPx:8,doubleTapMs:300,dragSpinPerPx:0.4,dragTiltPerPx:0.3,flingStopDegPerMs:0.02,flingDecayPerFrame:0.92});

  /** @typedef {{spin:number,tilt:number,zoom:number}} View */
  /** @typedef {{barcode:string,name:string,area:string,department:string,x:number,y:number,z:number,relation:string,relativeTo:string,relativeToName:string,at:string,from:'placed'|'history'}} Box */
  /** @typedef {{name:string,area:string,x:number,y:number,w:number,d:number,h:number,count:number,tone:number}} Block */

  const time=(/** @type {any} */ e)=>Date.parse(e.capturedAt||e.at||'')||0;
  const clean=(/** @type {unknown} */ value)=>String(value??'').trim();
  /** Each item's latest placement choice, oldest first. @param {any[]} events */
  function latestChoices(events){
    const latest=new Map();
    for(const e of (events||[]).filter(e=>e&&e.kind==='location'&&e.source===SOURCE&&e.product).sort((a,b)=>time(a)-time(b)))latest.set(e.product,e);
    return [...latest.values()];
  }
  /**
   * Items found in the scan history that have no placement choice, shaped like choices: the fixture of the spot is the
   * department, and each item sits right of the one found before it in the same fixture, so the order of finding shows.
   * @param {any[]} events
   */
  function historyPlaces(events){
    const chosen=new Set(latestChoices(events).map(e=>String(e.product)));
    const latest=new Map();
    for(const e of (events||[]).filter(e=>e&&e.kind==='location'&&e.source!==SOURCE&&e.product&&e.action!=='not-here'&&e.action!=='proposed').sort((a,b)=>time(a)-time(b)))
      if(!chosen.has(String(e.product)))latest.set(String(e.product),e);
    /** @type {Map<string,any>} */ const lastInFixture=new Map();
    return [...latest.values()].map(e=>{
      const fixture=clean(String(e.section||'').split(' · ')[0])||'No spot recorded',before=lastInFixture.get(fixture);
      lastInFixture.set(fixture,e);
      return {...e,source:'history',area:clean(e.area)||HISTORY_AREA,section:fixture,relation:before?'right':'',relativeTo:before?String(before.product):'',relativeToName:before?clean(before.productName):''};
    });
  }
  /** A spot already taken: a stacked item goes higher (or lower), anything else moves one cell right until free.
   * @param {{x:number,y:number,z:number}} spot @param {string} relation @param {Set<string>} taken @param {(p:{x:number,y:number,z:number})=>string} key */
  function freeSpot(spot,relation,taken,key){
    const stacked=relation==='above'||relation==='below',dz=relation==='below'?-1:1;
    while(taken.has(key(spot)))spot=stacked?{...spot,z:spot.z+dz}:{...spot,x:spot.x+1};
    return spot;
  }
  /** Places one department's items in cells: a related item goes next to its neighbour, the rest along the front row. @param {any[]} choices */
  function placeDepartment(choices){
    /** @type {Map<string,{x:number,y:number,z:number}>} */
    const at=new Map();const taken=new Set();const key=(/** @type {{x:number,y:number,z:number}} */ p)=>`${p.x},${p.y},${p.z}`;
    let nextFloor=0;
    for(const e of choices){
      const anchor=e.relativeTo&&at.get(e.relativeTo),step=STEP[e.relation];
      let spot;
      if(anchor&&step)spot=freeSpot({x:anchor.x+step.x,y:anchor.y+step.y,z:anchor.z+step.z},e.relation,taken,key);
      else{while(taken.has(key({x:nextFloor,y:0,z:0})))nextFloor++;spot={x:nextFloor,y:0,z:0};}
      at.set(e.product,spot);taken.add(key(spot));
    }
    const all=[...at.values()],min=(/** @type {'x'|'y'|'z'} */ axis)=>Math.min(0,...all.map(p=>p[axis]));
    const shift={x:min('x'),y:min('y'),z:min('z')};
    for(const [code,p] of at)at.set(code,{x:p.x-shift.x,y:p.y-shift.y,z:p.z-shift.z});
    const max=(/** @type {'x'|'y'|'z'} */ axis)=>Math.max(0,...[...at.values()].map(p=>p[axis]));
    return {at,w:max('x')+1,d:max('y')+1,h:max('z')+1};
  }
  /**
   * The whole map: areas one behind the other, departments packed in rows inside each area, boxes inside each department.
   * @param {any[]} events
   * @returns {{areas:{name:string,x:number,y:number,w:number,d:number}[],blocks:Block[],boxes:Box[],size:{w:number,d:number,h:number}}}
   */
  function layout(events){
    const choices=[...latestChoices(events),...historyPlaces(events)];
    const areaNames=[...new Set([...AREAS.filter(a=>choices.some(e=>clean(e.area)===a)),...choices.map(e=>clean(e.area)||'Unsorted')])];
    /** @type {{name:string,x:number,y:number,w:number,d:number}[]} */ const areas=[];
    /** @type {Block[]} */ const blocks=[];/** @type {Box[]} */ const boxes=[];
    let areaY=0,size={w:1,d:1,h:1};const tones=new Map();
    for(const area of areaNames){
      const inArea=choices.filter(e=>(clean(e.area)||'Unsorted')===area);
      const departments=[...new Set(inArea.map(e=>clean(e.section)||'No department'))];
      let x=0,y=0,rowDepth=0,width=0;
      for(const name of departments){
        const placed=placeDepartment(inArea.filter(e=>(clean(e.section)||'No department')===name));
        if(x>0&&x+placed.w>ROW_CELLS){x=0;y+=rowDepth+AISLE;rowDepth=0;}
        if(!tones.has(name.toLowerCase()))tones.set(name.toLowerCase(),tones.size%6);
        blocks.push({name,area,x,y:areaY+y,w:placed.w,d:placed.d,h:placed.h,count:placed.at.size,tone:tones.get(name.toLowerCase())});
        for(const e of inArea.filter(e=>(clean(e.section)||'No department')===name)){
          const p=/** @type {{x:number,y:number,z:number}} */ (placed.at.get(e.product));
          boxes.push({barcode:String(e.product),name:clean(e.productName)||String(e.product),area,department:name,x:x+p.x,y:areaY+y+p.y,z:p.z,
            relation:clean(e.relation),relativeTo:clean(e.relativeTo),relativeToName:clean(e.relativeToName),at:String(e.capturedAt||e.at||''),from:/** @type {'history'|'placed'} */ (e.source==='history'?'history':'placed')});
        }
        x+=placed.w+AISLE;rowDepth=Math.max(rowDepth,placed.d);width=Math.max(width,x-AISLE);size.h=Math.max(size.h,placed.h);
      }
      const depth=y+rowDepth;areas.push({name:area,x:0,y:areaY,w:Math.max(1,width),d:Math.max(1,depth)});
      size.w=Math.max(size.w,width);areaY+=depth+AREA_GAP;
    }
    size.d=Math.max(1,areaY-AREA_GAP);
    return {areas,blocks,boxes,size};
  }
  /** The links to draw for a selected box: to the item it was placed against, and from items placed against it. @param {Box[]} boxes @param {string} barcode */
  function links(boxes,barcode){
    const byCode=new Map(boxes.map(b=>[b.barcode,b])),self=byCode.get(barcode);
    if(!self)return [];
    const out=[];
    if(self.relativeTo&&byCode.has(self.relativeTo))out.push({from:self,to:/** @type {Box} */ (byCode.get(self.relativeTo)),relation:self.relation});
    for(const b of boxes)if(b.relativeTo===barcode&&b.barcode!==barcode)out.push({from:b,to:self,relation:b.relation});
    return out;
  }
  const clamp=(/** @type {number} */ v,/** @type {number} */ lo,/** @type {number} */ hi)=>Math.min(hi,Math.max(lo,v));
  /** A view inside its limits, with spin kept within -180 to 180 degrees. @param {View} view @returns {View} */
  function clampView(view){
    const spin=((view.spin%360)+540)%360-180;
    return {spin,tilt:clamp(view.tilt,LIMITS.tiltMin,LIMITS.tiltMax),zoom:clamp(view.zoom,LIMITS.zoomMin,LIMITS.zoomMax)};
  }
  /** One finger drags: sideways turns the floor, up and down tilts it. @param {View} view @param {number} dx @param {number} dy */
  function drag(view,dx,dy){return clampView({...view,spin:view.spin+dx*GESTURE.dragSpinPerPx,tilt:view.tilt-dy*GESTURE.dragTiltPerPx});}
  /** Two fingers: spread to zoom, twist to turn. @param {View} start @param {number} ratio distance now / at start @param {number} twistDeg */
  function pinch(start,ratio,twistDeg){return clampView({...start,zoom:start.zoom*(ratio>0?ratio:1),spin:start.spin+twistDeg});}
  /** One frame of a fling: the turn speed decays until it is too slow to see. @param {number} degPerMs */
  function flingStep(degPerMs){const next=degPerMs*GESTURE.flingDecayPerFrame;return Math.abs(next)<GESTURE.flingStopDegPerMs?0:next;}
  /** Words for a box, such as "Blue towel · Bathroom · left of Grey towel". @param {Box} b */
  function describe(b){
    const words={above:'above',below:'below',left:'left of',right:'right of',behind:'behind',front:'in front of'};
    const relation=/** @type {Record<string,string>} */ (words)[b.relation];
    const where=b.from==='history'?(relation&&b.relativeToName?`found after ${b.relativeToName}`:'found here'):relation&&b.relativeToName?`${relation} ${b.relativeToName}`:'';
    return [b.name,b.area,b.department,where].filter(Boolean).join(' · ');
  }
  /** Example placements for an empty map, clearly marked as examples. @param {number} now */
  function example(now){
    const at=(/** @type {number} */ i)=>new Date(now-(20-i)*60000).toISOString();
    const [FLOOR,STORE]=AREAS;
    const rows=[
      ['0000000000017','Blue bath towel',FLOOR,'Bathroom','',''],['0000000000024','Grey bath towel',FLOOR,'Bathroom','right','0000000000017'],
      ['0000000000031','Hand towel',FLOOR,'Bathroom','above','0000000000017'],['0000000000048','Bath mat',FLOOR,'Bathroom','front','0000000000024'],
      ['0000000000055','Mug set',FLOOR,'Kitchen','',''],['0000000000062','Plate set',FLOOR,'Kitchen','right','0000000000055'],
      ['0000000000079','Glass jar',FLOOR,'Kitchen','above','0000000000062'],['0000000000086','Bread bin',FLOOR,'Kitchen','behind','0000000000055'],
      ['0000000000093','Cushion',FLOOR,'Living room','',''],['0000000000109','Throw',FLOOR,'Living room','above','0000000000093'],
      ['0000000000116','Storage box',STORE,'Bay A','',''],['0000000000123','Storage box lid',STORE,'Bay A','above','0000000000116'],['0000000000130','Spare mugs',STORE,'Bay A','right','0000000000116'],
    ];
    const names=new Map(rows.map(r=>[r[0],r[1]]));
    return rows.map((r,i)=>({kind:'location',source:SOURCE,action:'seen',example:true,product:r[0],productName:r[1],area:r[2],section:r[3],relation:r[4],relativeTo:r[5],relativeToName:names.get(r[5])||'',at:at(i)}));
  }
  return {VIEW,LIMITS,GESTURE,STEP,HISTORY_AREA,latestChoices,historyPlaces,layout,links,clampView,drag,pinch,flingStep,describe,example};
});
