// @ts-check
'use strict';
// Rough item sizes for the shop map, in centimetres, so a mug looks small and an ironing board looks long.
// Order of trust: sizes printed in the name ("34x75cm"), then a keyword, then the department, then a default.
// These are estimates of the item as it sits on a shelf (folded or boxed), not product facts. Pure data and rules.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ItemSizeCore=api;})(/** @type {any} */ (globalThis),()=>{
  // [keyword, width, depth, height]. Longer keywords are tried first, so "hand towel" wins over "towel".
  // The same list is in shared/item-sizes.json for the native app; tests/item-size-core.test.js keeps the two equal.
  /** @type {ReadonlyArray<readonly [string,number,number,number]>} */
  const KEYWORDS=Object.freeze([
    ['ironing board',120,38,8],['ironing board cover',30,20,5],['laundry basket',50,35,55],['laundry bag',40,10,30],['clothes airer',60,10,120],
    ['bath towel',35,25,12],['hand towel',25,20,8],['bath sheet',40,30,15],['face cloth',15,15,3],['bath mat',45,25,5],['towel',30,25,10],
    ['shower curtain',25,20,5],['toilet brush',12,12,40],['soap dispenser',8,8,18],['toothbrush holder',8,8,12],
    ['duvet cover',40,30,8],['fitted sheet',35,25,6],['flat sheet',35,25,6],['pillowcase',30,22,3],['mattress topper',50,35,30],['duvet',55,40,25],
    ['pillow',50,30,15],['blanket',45,35,15],['throw',40,30,10],['cushion cover',40,30,3],['cushion',45,45,15],['bean bag',70,70,60],
    ['curtain',35,30,8],['blind',120,8,8],['rug',150,15,15],['door mat',60,40,2],
    ['lamp shade',30,30,25],['floor lamp',35,35,150],['table lamp',25,25,45],['lamp',25,25,40],['mirror',50,4,70],['photo frame',20,3,25],['frame',25,3,30],
    ['candle',8,8,10],['diffuser',8,8,25],['vase',15,15,30],['plant pot',20,20,20],['artificial plant',25,25,60],['plant',20,20,40],['clock',30,5,30],
    ['storage box lid',40,30,3],['storage box',40,30,25],['basket',35,25,20],['drawer',40,35,20],['hanger',45,2,25],
    ['mug',9,9,10],['cup',9,9,9],['plate',27,27,3],['bowl',16,16,8],['glass',8,8,13],['jar',12,12,20],['bread bin',35,22,22],['kettle',22,16,25],['toaster',30,18,20],
    ['frying pan',30,30,6],['saucepan',20,20,12],['casserole',30,25,18],['chopping board',40,28,2],['knife block',15,12,25],['cutlery',25,8,5],['tray',45,30,4],
    ['tablecloth',30,25,4],['placemat',30,22,1],['coaster',10,10,1],['tea towel',20,15,3],['dinner set',35,30,30],
    ['chair',50,55,90],['stool',35,35,65],['side table',45,45,50],['table',120,75,75],['bookcase',80,30,180],['shelf',60,20,4],['bin',30,30,45],
  ]);
  /** Fallbacks by department, matched by a word in the department name. @type {ReadonlyArray<readonly [string,number,number,number]>} */
  const DEPARTMENTS=Object.freeze([
    ['bath',30,25,12],['kitchen',20,20,15],['cook',20,20,15],['dining',25,25,10],['bed',40,30,10],['living',40,35,20],['seasonal',35,25,25],
    ['student',35,25,25],['lighting',25,25,40],['home',30,25,20],['furniture',60,50,70],['garden',40,35,40],['storage',40,30,25],
  ]);
  const DEFAULT=Object.freeze({w:30,d:25,h:20});
  const byLength=[...KEYWORDS].sort((a,b)=>b[0].length-a[0].length);
  const lower=(/** @type {unknown} */ value)=>String(value??'').toLowerCase();
  const wholeWord=(/** @type {string} */ text,/** @type {string} */ word)=>new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}s?([^a-z]|$)`).test(text);

  /** Sizes printed in a name, such as "34x75cm", "45 x 45 cm" or "40x30x25cm". Millimetres are converted. @param {string} name */
  function fromName(name){
    const match=lower(name).match(/(\d+(?:\.\d+)?)\s*(?:cm|mm)?\s*x\s*(\d+(?:\.\d+)?)(?:\s*(?:cm|mm)?\s*x\s*(\d+(?:\.\d+)?))?\s*(cm|mm)/);
    if(!match)return null;
    const scale=match[4]==='mm'?0.1:1,[a,b,c]=[match[1],match[2],match[3]].map(v=>v===undefined?NaN:Number(v)*scale);
    if(!(a>0&&b>0))return null;
    return {w:Math.max(a,b),d:Math.min(a,b),h:c>0?c:NaN};
  }
  /** The best estimate for an item. @param {string} name @param {string} [department] */
  function estimate(name,department=''){
    const text=lower(name),printed=fromName(text);
    const keyword=byLength.find(([word])=>wholeWord(text,word));
    const dept=DEPARTMENTS.find(([word])=>lower(department).includes(word));
    const guess=keyword?{w:keyword[1],d:keyword[2],h:keyword[3]}:dept?{w:dept[1],d:dept[2],h:dept[3]}:DEFAULT;
    if(printed){
      // Two printed numbers are a footprint; the keyword gives the height, unless it is a flat item laid down.
      const h=Number.isFinite(printed.h)?printed.h:Math.min(guess.h,Math.max(printed.w,printed.d));
      return {w:printed.w,d:printed.d,h,source:'name',match:'printed size'};
    }
    if(keyword)return {...guess,source:'keyword',match:keyword[0]};
    if(dept)return {...guess,source:'department',match:dept[0]};
    return {...guess,source:'default',match:''};
  }
  /**
   * Centimetres to map pixels. A square root keeps a 150 cm rug from swamping a 9 cm mug while both stay readable.
   * @param {{w:number,d:number,h:number}} size @param {{cell:number,level:number}} grid
   */
  function toPixels(size,grid){
    const px=(/** @type {number} */ cm,/** @type {number} */ min,/** @type {number} */ max)=>Math.round(Math.min(max,Math.max(min,6+Math.sqrt(cm)*4.5)));
    return {w:px(size.w,16,grid.cell-4),d:px(size.d,16,grid.cell-4),h:px(size.h,8,grid.level*2)};
  }
  return {KEYWORDS,DEPARTMENTS,DEFAULT,fromName,estimate,toPixels};
});
