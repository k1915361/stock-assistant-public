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
  // The plans view zooms much further, and shows more the closer it is, like a street map: families, then fixtures,
  // then bays, then the shelves of a bay with their items.
  const PLAN_ZOOM=Object.freeze({max:24,fixtures:1.6,bays:3,shelves:8});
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
  /** A view inside its limits, with spin kept within -180 to 180 degrees. @param {View} view @param {number} [zoomMax] @returns {View} */
  function clampView(view,zoomMax=LIMITS.zoomMax){
    const spin=((view.spin%360)+540)%360-180;
    return {spin,tilt:clamp(view.tilt,LIMITS.tiltMin,LIMITS.tiltMax),zoom:clamp(view.zoom,LIMITS.zoomMin,zoomMax)};
  }
  /** One finger drags the floor like a turntable seen from the front: a drag to the right carries the near side right, so the floor turns anticlockwise. Up and down tilts it. @param {View} view @param {number} dx @param {number} dy */
  function drag(view,dx,dy){return clampView({...view,spin:view.spin-dx*GESTURE.dragSpinPerPx,tilt:view.tilt-dy*GESTURE.dragTiltPerPx});}
  /**
   * Which labels to show, like a street map: each label in priority order is kept unless it would cover one already kept.
   * @param {{left:number,top:number,right:number,bottom:number,width:number}[]} rects screen boxes, most important first
   * @param {number} [gap] the space kept between labels, in pixels
   * @returns {boolean[]} whether each label is shown
   */
  function clearLabels(rects,gap=2){
    /** @type {typeof rects} */ const kept=[];
    return rects.map(r=>{
      if(!r.width||kept.some(k=>r.left<k.right+gap&&r.right>k.left-gap&&r.top<k.bottom+gap&&r.bottom>k.top-gap))return false;
      kept.push(r);return true;
    });
  }
  /**
   * The plan layout with the fixtures a worker moved by hand, the floor grown to hold them.
   * @param {{fixtures:PlanFixture[],areas:any[],size:{w:number,d:number},items:number}} plan
   * @param {Record<string,{x:number,y:number}>} moves fixture id to its corrected cell
   */
  function withMoves(plan,moves){
    const fixtures=plan.fixtures.map(f=>moves[f.id]?{...f,x:Math.max(0,moves[f.id].x),y:Math.max(0,moves[f.id].y),moved:true}:f);
    const w=Math.max(plan.size.w,...fixtures.map(f=>f.x+f.bays)),d=Math.max(plan.size.d,...fixtures.map(f=>f.y+1));
    return {...plan,fixtures,size:{w,d}};
  }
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
  // The plan layout: fixtures read from the imported plans, laid out with no worker input. A fixture code such as
  // "UTL 18" gives its family (UTL) and its number; "Bay 3 of 12" gives the bay; the marker on the plan's diagram gives
  // where the item sits in the bay (across) and on which shelf (down the page is lower). A plan with no fixture code
  // becomes one fixture named after its file. Words in brackets in a file name, such as "(front of store)", name the area.
  // Families are rows, fixtures run along the row in number order, and a jump in numbers leaves a gap, since numbers
  // that are far apart are usually far apart on the floor. All of this is a guess from the plans, shown as one.
  const PLAN_ROW_CELLS=40,NUMBER_JUMP=5;
  /** @typedef {{barcode:string,name:string,bay:number,across:number,up:number}} PlanItem */
  /** @typedef {{id:string,name:string,family:string,number:number[],area:string,bays:number,items:PlanItem[],x:number,y:number}} PlanFixture */
  const natural=(/** @type {string} */ code)=>(code.match(/\d+/g)||[]).map(Number);
  const byNumber=(/** @type {number[]} */ a,/** @type {number[]} */ b)=>{for(let i=0;i<Math.max(a.length,b.length);i++){const d=(a[i]??-1)-(b[i]??-1);if(d)return d;}return 0;};
  /** "Seasonal Cube Set (front of store).pdf" to {title:"Seasonal Cube Set",area:"Front of store"}. @param {string} file */
  function planName(file){
    const base=clean(file).replace(/\.pdf$/i,''),bracket=base.match(/\(([^)]+)\)/);
    const area=bracket?bracket[1].trim():'';
    // Downloaded names often keep URL spaces as "+": "Shop+-+Pets" reads "Shop - Pets".
    const title=base.replace(/\s*\([^)]*\)\s*/g,' ').replace(/\+/g,' ').replace(/\s+/g,' ').trim();
    return {title:title||'Plan',area:area?area[0].toUpperCase()+area.slice(1):AREAS[0]};
  }
  // Marker positions are page coordinates; each bay is scaled to its own markers, so across and up run 0 to 1.
  /** @param {Map<string,PlanFixture>} fixtures @param {Map<string,{x0:number,x1:number,y0:number,y1:number}>} spread */
  function placeItems(fixtures,spread){
    const norm=(/** @type {number} */ v,/** @type {number} */ lo,/** @type {number} */ hi)=>hi-lo>1e-6?(v-lo)/(hi-lo):0.5;
    for(const f of fixtures.values()){
      f.items.forEach((item,i)=>{
        const s=spread.get(`${f.id}\u0000${item.bay}`);
        if(s&&Number.isFinite(item.across)){item.across=norm(item.across,s.x0,s.x1);item.up=1-norm(item.up,s.y0,s.y1);}
        else{item.across=(i%10)/10+0.05;item.up=0.5;}
        item.across=Math.round(item.across*100)/100;item.up=Math.round(item.up*100)/100;
      });
      f.items.sort((a,b)=>a.bay-b.bay||b.up-a.up||a.across-b.across);
    }
  }
  // One family's fixtures in number order from row y: a gap where the number jumps, a new row at PLAN_ROW_CELLS.
  /** @param {PlanFixture[]} family @param {number} y */
  function placeFamily(family,y){
    let x=0,width=1,previous=/** @type {number[]|null} */ (null);
    for(const f of family.sort((a,b)=>byNumber(a.number,b.number)||a.name.localeCompare(b.name))){
      if(previous&&f.number.length&&previous.length&&f.number[0]-previous[0]>NUMBER_JUMP)x+=1;
      if(x>0&&x+f.bays>PLAN_ROW_CELLS){x=0;y+=2;}
      f.x=x;f.y=y;x+=f.bays;width=Math.max(width,x);previous=f.number;
    }
    return {y,width};
  }
  // Areas top to bottom (the shop floor last), each family a row inside its area.
  /** @param {PlanFixture[]} all */
  function placeAreas(all){
    const areaNames=[...new Set(all.map(f=>f.area))].sort((a,b)=>(a===AREAS[0]?1:0)-(b===AREAS[0]?1:0)||a.localeCompare(b));
    /** @type {{name:string,y:number,d:number}[]} */ const areas=[];let y=0,width=1;
    for(const area of areaNames){
      const inArea=all.filter(f=>f.area===area),families=[...new Set(inArea.map(f=>f.family))].sort((a,b)=>(a==='Plans'?1:0)-(b==='Plans'?1:0)||a.localeCompare(b));
      const top=y;
      for(const family of families){const row=placeFamily(inArea.filter(f=>f.family===family),y);y=row.y+2;width=Math.max(width,row.width);}
      areas.push({name:area,y:top,d:Math.max(1,y-top-1)});y+=1;
    }
    return {areas,width,y};
  }
  /** A fixture named by its code, or by its plan when the plan has none. @param {string} id @param {string} code @param {{title:string,area:string}} plan @returns {PlanFixture} */
  function newFixture(id,code,plan){
    return {id,name:code||plan.title,family:code?code.replace(/[\d\s-]+$/,'').trim()||code:'Plans',number:code?natural(code):[],area:plan.area,bays:1,items:[],x:0,y:0};
  }
  /** Adds one plan record to its fixture at its marker's centre, and widens that bay's marker spread. @param {PlanFixture} f @param {any} p @param {number} bayNo @param {Map<string,{x0:number,x1:number,y0:number,y1:number}>} spread */
  function addItem(f,p,bayNo,spread){
    const m=Array.isArray(p.markers)&&p.markers[0];
    const cx=m?(m[0]+m[2])/2:NaN,cy=m?(m[1]+m[3])/2:NaN;
    f.items.push({barcode:String(p.barcode),name:clean(p.name),bay:bayNo,across:cx,up:cy});
    if(m){const key=`${f.id}\u0000${bayNo}`,s=spread.get(key)||{x0:cx,x1:cx,y0:cy,y1:cy};spread.set(key,{x0:Math.min(s.x0,cx),x1:Math.max(s.x1,cx),y0:Math.min(s.y0,cy),y1:Math.max(s.y1,cy)});}
  }
  /**
   * Fixtures from plan records (catalogue products). Pure and fast: about 13,000 records take a few milliseconds.
   * @param {any[]} products @param {any[]} documents
   * @returns {{fixtures:PlanFixture[],areas:{name:string,y:number,d:number}[],size:{w:number,d:number},items:number}}
   */
  function planLayout(products,documents){
    const docs=new Map((documents||[]).map(d=>[d.id,d]));
    /** @type {Map<string,PlanFixture>} */ const fixtures=new Map();
    /** @type {Map<string,{x0:number,x1:number,y0:number,y1:number}>} */ const spread=new Map();
    const seen=new Set(),names=new Map();
    for(const p of products||[]){
      if(!p||!p.barcode)continue;
      if(!names.has(p.doc))names.set(p.doc,planName(docs.get(p.doc)?.name||p.title||p.doc||''));
      const plan=names.get(p.doc),code=clean(p.fixture).toUpperCase();
      const id=code||`plan:${p.doc}`,bay=String(p.bay||'').match(/bay\s+(\d+)\s+of\s+(\d+)/i);
      let f=fixtures.get(id);
      if(!f){f=newFixture(id,code,plan);fixtures.set(id,f);}
      if(bay)f.bays=Math.max(f.bays,Number(bay[2])||1,Number(bay[1])||1);
      if(seen.has(`${id}\u0000${p.barcode}`))continue;
      seen.add(`${id}\u0000${p.barcode}`);
      addItem(f,p,bay?Number(bay[1]):1,spread);
    }
    placeItems(fixtures,spread);
    const all=[...fixtures.values()],{areas,width,y}=placeAreas(all);
    return {fixtures:all,areas,size:{w:width,d:Math.max(1,y-2)},items:all.reduce((n,f)=>n+f.items.length,0)};
  }
  /** A short key for a set of plans, so a cached layout is used only for the same plans. @param {any[]} products @param {any[]} documents */
  function planKey(products,documents){return `plan-layout-1:${(documents||[]).map(d=>d.id||d.sha256||d.name).sort().join(',')}:${(products||[]).length}`;}
  /** How much the plans view shows at this zoom. @param {number} zoom @returns {'families'|'fixtures'|'bays'|'shelves'} */
  function detailLevel(zoom){return zoom>=PLAN_ZOOM.shelves?'shelves':zoom>=PLAN_ZOOM.bays?'bays':zoom>=PLAN_ZOOM.fixtures?'fixtures':'families';}
  /** The bay under a tap, from how far across the fixture it is (0 to 1). @param {number} fraction @param {number} bays */
  function bayAt(fraction,bays){return Number.isFinite(fraction)?clamp(Math.floor(fraction*bays)+1,1,bays):1;}
  /** A bay's items, top shelf first, then left to right. @param {{items:{bay:number,up:number,across:number}[]}} fixture @param {number} bay */
  function bayItems(fixture,bay){const n=(/** @type {number} */ v)=>Number.isFinite(v)?v:0;return fixture.items.filter(i=>i.bay===bay).sort((a,b)=>n(b.up)-n(a.up)||n(a.across)-n(b.across));}
  /**
   * The view that snaps to one bay: its front centred and facing the viewer, close enough to read its shelves.
   * @param {{w:number,d:number}} size the floor in cells @param {{x:number,y:number}} fixture @param {number} bay
   * @param {{cell:number,fit:number,stage:number}} screen cell size in px, the fit scale, and the stage width in px
   */
  function bayFocus(size,fixture,bay,screen){
    const zoom=clamp(screen.stage*0.6/(screen.cell*screen.fit),PLAN_ZOOM.shelves,PLAN_ZOOM.max);
    // The bay's front stands up from the floor, so the floor moves a little toward the viewer to centre the front, not its foot.
    return {pan:{x:size.w*screen.cell/2-(fixture.x+bay-0.5)*screen.cell,y:size.d*screen.cell/2-(fixture.y+1)*screen.cell+screen.cell*1.2},view:{spin:0,tilt:LIMITS.tiltMax,zoom}};
  }
  return {VIEW,LIMITS,PLAN_ZOOM,detailLevel,bayAt,bayItems,bayFocus,GESTURE,STEP,HISTORY_AREA,latestChoices,historyPlaces,layout,links,clampView,drag,clearLabels,withMoves,pinch,flingStep,describe,example,planName,planLayout,planKey};
});
