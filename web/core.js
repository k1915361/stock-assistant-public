// @ts-check
(function (/** @type {any} */ root) {
  'use strict';
  /** @typedef {Record<string, any>} Product */
  /** @typedef {Record<string, any>} Event */
  /** @typedef {{events?: Event[]} & Record<string, any>} State */
  /** @typedef {{matches: Product[], similar: boolean}} SearchResult */
  /** @param {unknown} value @returns {string} */
  function canonical(value) {
    const trimmed=String(value).trim(),code=/^[\d\s-]+$/.test(trimmed)?trimmed.replace(/[\s-]/g,''):trimmed;
    return /^0\d{12}$/.test(code) ? code.slice(1) : code;
  }
  /** @param {unknown} value @returns {string[]} */
  function tokens(value) {
    return String(value).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  }
  /** @param {string} a @param {string} b @returns {number} */
  function wordDistance(a,b) {
    const rows=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0));
    for(let i=0;i<=a.length;i++)rows[i][0]=i;for(let j=0;j<=b.length;j++)rows[0][j]=j;
    for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){
      rows[i][j]=Math.min(rows[i-1][j]+1,rows[i][j-1]+1,rows[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])rows[i][j]=Math.min(rows[i][j],rows[i-2][j-2]+1);
    }return rows[a.length][b.length];
  }
  // Matching chooses identities; display uses every record for those identities.
  // Keep match ranking between items and original metadata precedence within each item.
  /** @param {Product[]} products @param {Product[]} matches @returns {Product[]} */
  function completeMatches(products,matches) {
    if(!matches.length)return [];
    /** @param {Product} p */
    const key=p=>p.barcode==null||!String(p.barcode).trim()?null:canonical(p.barcode);
    const buckets=new Map();
    for(const match of matches){const id=key(match);if(id!==null&&!buckets.has(id))buckets.set(id,[]);}
    for(const product of products){const bucket=buckets.get(key(product));if(bucket)bucket.push(product);}
    const emitted=new Set(),result=[];
    for(const match of matches){
      const id=key(match);
      if(id===null){result.push(match);continue;}
      if(emitted.has(id))continue;
      emitted.add(id);for(const product of buckets.get(id))result.push(product);
    }
    return result;
  }
  /** @param {Product[]} products @param {unknown} query @returns {SearchResult} */
  function searchDetailed(products,query) {
    const exact=searchExact(products,query);if(exact.length)return {matches:completeMatches(products,exact),similar:false};
    const trimmed=String(query).trim(),wanted=tokens(trimmed);
    // Never guess a barcode, URL identity, short word, size or capacity.
    if(!wanted.length||/^https?:/i.test(trimmed)||/^[\d\s-]+$/.test(trimmed)||wanted.length>12||wanted.some(t=>t.length>40))return {matches:[],similar:false};
    const ranked=[];
    for(const product of products){
      const words=tokens(product.name+' '+(product.aliases||''));let score=0,changed=false;
      for(const term of wanted){
        let best=Infinity;
        for(const word of words){
          if(term===word){best=0;break;}
          if(term.length>=3&&word.startsWith(term)){best=Math.min(best,.2);continue;}
          if(term.length<4||/\d/.test(term)||/\d/.test(word)||word.length>40)continue;
          const limit=term.length>=8?2:1;if(Math.abs(term.length-word.length)>limit)continue;
          const distance=wordDistance(term,word);if(distance<=limit)best=Math.min(best,distance);
        }
        if(!Number.isFinite(best)){score=Infinity;break;}score+=best;changed ||= best>0;
      }
      if(Number.isFinite(score)&&changed)ranked.push({product,score});
    }
    ranked.sort((a,b)=>a.score-b.score||String(a.product.name).localeCompare(String(b.product.name)));
    return {matches:completeMatches(products,ranked.map(r=>r.product)),similar:ranked.length>0};
  }
  /** @param {Product[]} products @param {unknown} query @returns {Product[]} */
  function search(products,query){return searchDetailed(products,query).matches;}
  /** @param {Product[]} products @param {unknown} query @returns {Product[]} */
  function searchExact(products, query) {
    const trimmed = String(query).trim();
    if (!trimmed) return [];
    const code = canonical(trimmed);
    const exact=products.filter(p=>canonical(p.barcode)===code);if(exact.length)return exact;
    // Explicit source aliases are exact identities, never substring matches.
    // A saved primary identifier wins over another record's alias.
    const aliased=/^\d{11,14}$/.test(code)?products.filter(p=>typeof p.barcode==='string'&&p.barcode.trim()&&Array.isArray(p.barcodeAliases)&&p.barcodeAliases.some(alias=>typeof alias==='string'&&canonical(alias)===code)):[];
    if(aliased.length){const identities=new Set(aliased.map(p=>canonical(p.barcode)));return products.filter(p=>identities.has(canonical(p.barcode)));}
    if (/^\d{11,14}$/.test(code)) return [];
    // A URL is a reference, not a product-code mapping. Only a standalone GTIN
    // in its text can be matched; retailer product IDs must never become GTINs.
    if (/^https?:\/\//i.test(trimmed)) {
      const codes = trimmed.match(/(?<!\d)\d{12,13}(?!\d)/g) || [];
      return products.filter(p => codes.some(c => canonical(c) === canonical(p.barcode)));
    }
    const wanted = tokens(trimmed);
    return products.filter(p => {
      const haystack = tokens(p.name + ' ' + (p.aliases || '')+' '+(p.description||'')+' '+(p.rawText||'')).join(' ');
      return wanted.every(t => haystack.includes(t));
    });
  }
  /** @param {Product[]} matches @returns {Record<string, any>[]} */
  function group(matches) {
    const groups = new Map();
    for (const match of matches) {
      const key = canonical(match.barcode);
      if (!groups.has(key)) groups.set(key, {barcode: match.barcode, name: match.name,price:match.price,currency:match.currency,description:match.description,rawText:match.rawText,placements: []});
      if(match.doc)groups.get(key).placements.push(match);
    }
    return [...groups.values()];
  }
  /** Puts the groups whose saved price equals a label's price first, keeping the order otherwise. @param {Record<string, any>[]} groups @param {string} label like '£12.00' @returns {Record<string, any>[]} */
  function byLabelPrice(groups, label) {
    const want = Number(String(label || '').replace(/[^\d.]/g, ''));
    if (!want) return groups;
    const same = (/** @type {Record<string, any>} */ g) => Math.abs(Number(g.price) - want) < 0.005;
    return [...groups.filter(same), ...groups.filter(g => !same(g))];
  }
  /** @param {State} state @param {Event} event @returns {State} */
  function appendEvent(state, event) {
    const next = {...state, events: [...(state.events || [])]};
    if (!next.events.some(e => e.id === event.id)) next.events.push({...event});
    return next;
  }
  /** @param {State} state @param {string} doc @returns {string} */
  function markFor(state, doc) {
    const events = (state.events || []).filter(e => e.kind === 'plan-mark' && e.doc === doc);
    return events.length ? events[events.length - 1].mark : 'unverified';
  }
  const api = {canonical, tokens, search, searchDetailed, group, byLabelPrice, appendEvent, markFor};
  if (typeof module !== 'undefined') module.exports = api;
  root.StockCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
