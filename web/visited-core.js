// @ts-check
(function(/** @type {any} */ root){
  'use strict';
  // The visited pages: the screens this browser tab has shown, one step per history entry, newest first, as a browser lists its
  // history. Pure, so tests can load it under Node. The page keeps the list; app-routes.js records each step and moves between them.
  /** @typedef {{index:number,title:string,route:string,at:number}} VisitStep */
  const LIMIT=50;

  // A new step drops the steps at or after its history index, as a browser drops the forward entries when a page is opened.
  /** @param {VisitStep[]} steps @param {VisitStep} step @returns {VisitStep[]} */
  function recordVisit(steps,step){
    const kept=steps.filter(saved=>saved.index<step.index);
    kept.push(step);
    return kept.slice(-LIMIT);
  }

  // The rows for the page, newest first. The step that is showing now is marked.
  /** @param {VisitStep[]} steps @param {number} current @returns {{index:number,title:string,current:boolean}[]} */
  function visitRows(steps,current){
    return steps.slice().sort((a,b)=>b.index-a.index).map(step=>({index:step.index,title:step.title,current:step.index===current}));
  }

  /** @param {any} value @returns {value is VisitStep} */
  function isStep(value){
    return !!value&&typeof value==='object'&&Number.isInteger(value.index)&&typeof value.title==='string'&&typeof value.route==='string'&&typeof value.at==='number';
  }

  // The saved list read back. Anything unreadable gives an empty list, so a damaged value never stops the app.
  /** @param {string|null} text @returns {VisitStep[]} */
  function decodeVisits(text){
    if(!text)return [];
    try{
      const parsed=JSON.parse(text);
      return Array.isArray(parsed)?parsed.filter(isStep).slice(-LIMIT):[];
    }catch{
      return [];
    }
  }

  /** @param {VisitStep[]} steps @returns {string} */
  function encodeVisits(steps){
    return JSON.stringify(steps.slice(-LIMIT));
  }

  const api={LIMIT,recordVisit,visitRows,decodeVisits,encodeVisits};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.VisitedCore=api;
})(typeof window==='object'?window:globalThis);
