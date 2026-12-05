// @ts-check
'use strict';
// Timestamped comments on one item, as the native app's Comments section has (W12). Each comment is an 'item-comment'
// event: {kind, product (the barcode), productName, note}. Saved on this device like every other event, not synced.
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.ItemComments=api;})(/** @type {any} */ (globalThis),(/** @type {any} */ root)=>{
  const KIND='item-comment',SHOWN=5;
  /** @param {unknown} value */
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]||c);
  /** The comments on one item, newest first. @param {any[]} events @param {string} barcode */
  function forItem(events,barcode){return (events||[]).filter(e=>e&&e.kind===KIND&&e.product===barcode).slice().reverse();}
  /** The event a new comment records, or null for a blank one. @param {{barcode:string,name:string}} product @param {string} text */
  function commentEvent(product,text){const note=String(text||'').trim();return note?{kind:KIND,product:product.barcode,productName:product.name,note}:null;}
  /**
   * Draws the comments and a box to add one.
   * @param {HTMLElement} host
   * @param {{product:{barcode:string,name:string},events:()=>any[],save:(event:any)=>unknown,date:(at:any)=>string}} options
   */
  function show(host,{product,events,save,date}){
    const draw=()=>{
      const comments=forItem(events(),product.barcode),shown=comments.slice(0,SHOWN);
      const safeList=shown.length?`<ol class="comment-list">${shown.map(e=>`<li class="plan-comment"><span class="comment-avatar" aria-hidden="true">${esc(String(e.worker||'W').trim().charAt(0).toUpperCase())}</span><div><p class="comment-meta"><strong>${esc(e.worker||'Worker')}</strong> · ${esc(date(e.at))}</p><p class="comment-body">${esc(e.note)}</p></div></li>`).join('')}</ol>`:'<p class="muted plan-comment-empty">No comments yet.</p>';
      const safeMore=comments.length>SHOWN?`<p class="muted">${comments.length-SHOWN} older in Item history.</p>`:'';
      host.innerHTML=`<h3 id="item-comments-title" class="group-title">Item comments</h3><p class="demoted">Saved on this device, not synced.</p><form class="comment-composer" id="item-composer"><label class="sr-only" for="item-comment-text">Comment on this item</label><textarea id="item-comment-text" maxlength="2000" placeholder="Add a comment about this item…"></textarea><div class="comment-actions"><button type="submit" class="primary" data-icon="send">Post</button></div></form>${safeList}${safeMore}`;
      root.AppUI?.hydrateIcons?.(host);
      const text=/** @type {HTMLTextAreaElement} */ (host.querySelector('#item-comment-text'));
      /** @type {HTMLFormElement} */ (host.querySelector('#item-composer')).onsubmit=e=>{e.preventDefault();const event=commentEvent(product,text.value);if(!event){text.focus();return;}if(save(event))draw();};
    };
    draw();
  }
  return {KIND,forItem,commentEvent,show};
});
