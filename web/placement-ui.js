// @ts-check
'use strict';
// The placement choice on the item page after a camera scan: area, department, and the place next to the item scanned
// before it. The values start as a guess (placement-core.js) and show "Guessed" until the worker saves them.
(function(root){
  /** @type {{barcode:string,name:string}|null} The item scanned before the current one, in this session. */
  let previous=null;
  /** @type {{barcode:string,name:string}|null} */
  let current=null;
  /** @param {unknown} value */
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>(/** @type {Record<string,string>} */ ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}))[c]);
  /**
   * Draws the choice into host. Call once per scan: the item shown becomes the "previous" item for the next scan.
   * @param {HTMLElement} host
   * @param {{product:{barcode:string,name:string},events:()=>any[],planDepartment:string,planNames:string[],save:(event:any)=>boolean,saved?:()=>void,now?:()=>number}} options
   */
  function show(host,{product,events,planDepartment,planNames,save,saved=()=>{},now=()=>Date.now()}){
    const core=root.PlacementCore;
    // Showing the same item again (a refresh) keeps its "item before".
    if(current?.barcode!==product.barcode){previous=current;current={barcode:product.barcode,name:product.name};}
    const before=previous;
    const guessed=core.guess({events:events(),fix:core.recentFix(events(),now()),planDepartment});
    const choice={area:guessed.area,department:guessed.department,relation:''};
    let status=core.guessLabel(guessed.source);
    const iconMarkup=(/** @type {string} */ name)=>root.AppUI?.iconMarkup?.(name)||'';
    const pressed=(/** @type {boolean} */ on)=>`aria-pressed="${on}"`;
    function draw(){
      const safeRelations=before?`<p class="placement-prompt">Next to the item before, <strong>${esc(before.name)}</strong>:</p><div class="choice-row" role="group" aria-label="Place next to ${esc(before.name)}">${core.RELATIONS.map((/** @type {any} */ r)=>`<button type="button" class="choice" data-relation="${esc(r.key)}" ${pressed(choice.relation===r.key)}>${iconMarkup(r.icon)}${esc(r.label)}</button>`).join('')}</div>`:'';
      host.innerHTML=`<h2 id="placement-tags-title" class="placement-tags-title">Where did you find it?</h2><p id="placement-status" class="muted" role="status">${esc(status)}</p><div class="choice-row" role="group" aria-label="Area">${core.AREAS.map((/** @type {string} */ area)=>`<button type="button" class="choice" data-area="${esc(area)}" ${pressed(choice.area===area)}>${iconMarkup(core.AREA_ICONS[area])}${esc(area)}</button>`).join('')}</div><label for="placement-department">Department</label><input id="placement-department" list="placement-departments" autocomplete="off" placeholder="e.g. Dining" value="${esc(choice.department)}"><datalist id="placement-departments">${core.departments(events(),planNames).map((/** @type {string} */ name)=>`<option value="${esc(name)}"></option>`).join('')}</datalist>${safeRelations}<button id="placement-save" type="button" class="primary" data-icon="check">Save placement</button>`;
      root.AppUI?.hydrateIcons?.(host);
    }
    host.onclick=event=>{
      const button=/** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (event.target).closest('button'));if(!button||!host.contains(button))return;
      const department=/** @type {HTMLInputElement|null} */ (host.querySelector('#placement-department'));
      if(department)choice.department=department.value;
      if(button.dataset.area!==undefined){choice.area=choice.area===button.dataset.area?'':button.dataset.area;}
      else if(button.dataset.relation!==undefined){choice.relation=choice.relation===button.dataset.relation?'':button.dataset.relation;}
      else if(button.id==='placement-save'){
        if(!choice.area&&!choice.department.trim()){status='Choose an area or a department first.';draw();return;}
        const event=core.choiceEvent({product,...choice,previous:before,fix:core.recentFix(events(),now())});
        if(!save(event))return;
        status='Saved: '+core.describe(event);draw();saved();return;
      } else return;
      draw();
      host.querySelector(button.id?`#${button.id}`:`[data-area="${button.dataset.area??''}"],[data-relation="${button.dataset.relation??''}"]`)?.closest('button')?.focus();
    };
    draw();
  }
  root.PlacementUI={show,reset:()=>{previous=null;current=null;}};
})(/** @type {any} */ (globalThis));
