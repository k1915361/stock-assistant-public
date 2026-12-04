// @ts-check
'use strict';
// The placement choice after a scan: where the worker saw the item (area, department) and where it sits next to the
// item scanned before it (above, below, left, right, behind, in front). Pure rules; placement-ui.js draws the choice.
// A choice is stored as a location event with source 'placement-choice', so history, backups and the latest-location
// line show it with no new storage. The relation links make a graph of items, each link with its GPS fix.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacementCore=api;})(/** @type {any} */ (globalThis),()=>{
  const AREAS=Object.freeze(['Shop floor','Warehouse']);
  const AREA_ICONS=Object.freeze({'Shop floor':'store',Warehouse:'archive'});
  const RELATIONS=Object.freeze([
    Object.freeze({key:'above',label:'Above',icon:'up'}),Object.freeze({key:'below',label:'Below',icon:'down'}),
    Object.freeze({key:'left',label:'Left of',icon:'left'}),Object.freeze({key:'right',label:'Right of',icon:'right'}),
    Object.freeze({key:'behind',label:'Behind',icon:'behind'}),Object.freeze({key:'front',label:'In front of',icon:'front'})]);
  // A choice made within this distance of the phone's position is taken as the same spot. Indoor GPS is rough, so this is a guess.
  const NEAR_METRES=15;
  // A phone position older than this is not used for a new scan.
  const FIX_MAX_AGE_MS=2*60*1000;
  const SOURCE='placement-choice';

  /** @param {any} fix */
  const hasFix=fix=>!!fix&&typeof fix.latitude==='number'&&typeof fix.longitude==='number';
  /** Great-circle distance in metres. @param {{latitude:number,longitude:number}} a @param {{latitude:number,longitude:number}} b */
  function distanceMetres(a,b){
    const rad=Math.PI/180,dLat=(b.latitude-a.latitude)*rad,dLon=(b.longitude-a.longitude)*rad;
    const h=Math.sin(dLat/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(dLon/2)**2;
    return 2*6371000*Math.asin(Math.min(1,Math.sqrt(h)));
  }
  const time=(/** @type {any} */ e)=>Date.parse(e.capturedAt||e.at||'')||0;
  /** Placement choices, oldest first. @param {any[]} events */
  const choices=events=>events.filter(e=>e&&e.kind==='location'&&e.source===SOURCE).sort((a,b)=>time(a)-time(b));
  /** The newest phone position with coordinates, if it is recent. @param {any[]} events @param {number} now */
  function recentFix(events,now){
    const latest=events.filter(e=>e&&e.kind==='phone-position'&&hasFix(e.fix)).sort((a,b)=>time(a)-time(b)).at(-1);
    return latest&&now-time(latest)<=FIX_MAX_AGE_MS?latest.fix:null;
  }
  /**
   * The pre-filled choice and where it came from. Order: the last choice near this GPS position, then the plan's
   * department, then the last choice made anywhere. The relation is never guessed.
   * @param {{events?:any[],fix?:any,planDepartment?:string}} input
   * @returns {{area:string,department:string,source:'gps'|'plan'|'previous'|'none'}}
   */
  function guess({events=[],fix=null,planDepartment=''}){
    const all=choices(events);
    if(hasFix(fix)){
      const near=all.filter(e=>hasFix(e.fix)&&distanceMetres(e.fix,fix)<=NEAR_METRES).at(-1);
      if(near)return {area:near.area||'',department:near.section||'',source:'gps'};
    }
    if(String(planDepartment||'').trim())return {area:AREAS[0],department:String(planDepartment).trim(),source:'plan'};
    const last=all.at(-1);
    if(last)return {area:last.area||'',department:last.section||'',source:'previous'};
    return {area:'',department:'',source:'none'};
  }
  /** @param {string} source */
  function guessLabel(source){
    return ({gps:'Guessed from your last choice near here',plan:'Guessed from the plan',previous:'Guessed from your last choice'})[source]||'Choose where you found it';
  }
  /** Departments to offer: plan names and earlier choices, without repeats, in first-seen order. @param {any[]} events @param {string[]} planNames */
  function departments(events,planNames=[]){
    const seen=new Map();
    for(const name of [...planNames,...choices(events).map(e=>e.section)]){const clean=String(name||'').trim();if(clean&&!seen.has(clean.toLowerCase()))seen.set(clean.toLowerCase(),clean);}
    return [...seen.values()];
  }
  /**
   * The location event for a confirmed choice. A relation needs a previous item that is not this item.
   * @param {{product:{barcode:string,name:string},area:string,department:string,relation?:string,previous?:{barcode:string,name:string}|null,fix?:any}} input
   */
  function choiceEvent({product,area,department,relation='',previous=null,fix=null}){
    const linked=!!previous&&!!relation&&RELATIONS.some(r=>r.key===relation)&&previous.barcode!==product.barcode;
    return {kind:'location',source:SOURCE,action:'seen',product:product.barcode,productName:product.name,
      area:String(area||''),section:String(department||'').trim(),note:'',
      relation:linked?relation:'',relativeTo:linked&&previous?previous.barcode:'',relativeToName:linked&&previous?previous.name:'',
      fix:hasFix(fix)?fix:null};
  }
  /** Plain words for a saved choice, such as "Shop floor · Dining · left of Blue towel". @param {any} e */
  function describe(e){
    const relation=RELATIONS.find(r=>r.key===e.relation);
    return [e.area,e.section,relation&&e.relativeToName?`${relation.label.toLowerCase()} ${e.relativeToName}`:''].filter(Boolean).join(' · ');
  }
  return {AREAS,AREA_ICONS,RELATIONS,NEAR_METRES,FIX_MAX_AGE_MS,SOURCE,distanceMetres,recentFix,guess,guessLabel,departments,choiceEvent,describe};
});
