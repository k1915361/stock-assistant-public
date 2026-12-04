// @ts-check
(function(/** @type {any} */ root){
  'use strict';
  // The health check's rules: what each check finds, the summary line and the plain-text report that is copied or shared.
  // Pure, so tests can load it under Node. The page gathers the inputs; nothing here touches the page or the storage.
  /** @typedef {'ok'|'warning'|'error'} Level */
  /** @typedef {{name:string,level:Level,detail:string}} Check */
  // offline: 'app' on the phone, 'ready' or 'not-set-up' in a browser, 'unknown' when it cannot be asked.
  // persistence: 'app' on the phone, 'granted' or 'not-granted' in a browser, 'unknown' or 'unavailable' when it cannot be asked.
  /** @typedef {{version:string,native:boolean,saving:boolean,plans:number,offline:string,persistence:string,problems:number,lastProblem?:string}} HealthInput */

  /** @param {HealthInput} input @returns {Check} */
  function savingCheck(input){
    if(!input.saving)return {name:'Saving',level:'error',detail:'Changes cannot be saved right now. Free some space and reopen the app, then copy this report.'};
    return {name:'Saving',level:'ok',detail:input.native?'Changes are saved on this phone.':'Changes are saved in this browser.'};
  }

  /** @param {HealthInput} input @returns {Check} */
  function plansCheck(input){
    if(input.plans>0)return {name:'Plans',level:'ok',detail:`${input.plans} ${input.plans===1?'plan is':'plans are'} loaded.`};
    return {name:'Plans',level:'warning',detail:'No plans are loaded. Import plans from the Plans page.'};
  }

  /** @param {HealthInput} input @returns {Check} */
  function offlineCheck(input){
    const name='Offline use';
    if(input.offline==='app')return {name,level:'ok',detail:'The app runs from files on this phone.'};
    if(input.offline==='ready')return {name,level:'ok',detail:'Ready to open without a connection.'};
    if(input.offline==='not-set-up')return {name,level:'warning',detail:'Not set up for offline use yet. Open the app once with a connection.'};
    return {name,level:'warning',detail:'Offline use could not be checked in this browser.'};
  }

  /** @param {HealthInput} input @returns {Check} */
  function storageCheck(input){
    const name='Stored data';
    if(input.persistence==='app')return {name,level:'ok',detail:'Kept in the app storage on this phone.'};
    if(input.persistence==='granted')return {name,level:'ok',detail:'The browser keeps this data unless you clear it.'};
    if(input.persistence==='not-granted')return {name,level:'warning',detail:'The browser may clear this data when it needs space. Export a backup in Settings.'};
    return {name,level:'warning',detail:'Whether the browser keeps this data could not be checked. Export a backup in Settings.'};
  }

  /** @param {HealthInput} input @returns {Check} */
  function problemsCheck(input){
    if(input.problems===0)return {name:'Problems',level:'ok',detail:'None logged this session.'};
    return {name:'Problems',level:'warning',detail:`${input.problems} ${input.problems===1?'problem was':'problems were'} logged this session.${input.lastProblem?' Latest: '+input.lastProblem+'.':''} Copy the report and pass it on.`};
  }

  /** @param {HealthInput} input @returns {Check[]} */
  function buildHealthChecks(input){
    return [
      savingCheck(input),
      plansCheck(input),
      offlineCheck(input),
      storageCheck(input),
      problemsCheck(input),
      {name:'App version',level:'ok',detail:`Version ${input.version}.`},
    ];
  }

  /** @type {Record<Level,string>} */
  const LEVEL_NAMES={ok:'Ok',warning:'Warning',error:'Error'};

  // One line for the top of the page: "All checks are Ok", or the counts of problems and warnings.
  /** @param {Check[]} checks @returns {string} */
  function summarise(checks){
    const errors=checks.filter(check=>check.level==='error').length;
    const warnings=checks.filter(check=>check.level==='warning').length;
    if(!errors&&!warnings)return 'All checks are Ok.';
    const parts=[];
    if(errors)parts.push(`${errors} ${errors===1?'problem':'problems'}`);
    if(warnings)parts.push(`${warnings} ${warnings===1?'warning':'warnings'}`);
    return parts.join(', ')+'.';
  }

  // The report that is copied or shared. checkedAt is passed in, so the text can be tested.
  /** @param {HealthInput} input @param {string} checkedAt @returns {{checks:Check[],summary:string,text:string}} */
  function buildHealthReport(input,checkedAt){
    const checks=buildHealthChecks(input);
    const lines=['Stock assistant health report',`Checked ${checkedAt}`,`Version ${input.version}`,''];
    for(const check of checks)lines.push(`${LEVEL_NAMES[check.level]}: ${check.name}. ${check.detail}`);
    return {checks,summary:summarise(checks),text:lines.join('\n')};
  }

  const api={buildHealthChecks,buildHealthReport,summarise,LEVEL_NAMES};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.HealthCore=api;
})(typeof window==='object'?window:globalThis);
