// @ts-check
'use strict';
// Reading a barcode held at an angle, in the browser. Pure rules; local-platform.mjs runs the camera.
// Where the browser has BarcodeDetector (Chrome on Android), it reads at any angle and gives the corner points.
// Elsewhere ZXing reads near 0 and 90 degrees only, so after STALL_MS with no read, every EVERY-th attempt also tries
// the frame turned by 30 or 60 degrees. With ZXing's own 90-degree turn that covers 0, 30, 60, 90, 120 and 150 degrees.
// Only every other attempt is turned, to keep the battery cost down. A missed ZXing attempt takes about 0.7 s on a
// 1280x720 frame, so a slower rate would take more than 5 s to reach the 60 degree turn.
// An angle that reads the code is tried again every CHASE_MS until it misses: the steady-read rule needs three reads
// within two seconds, and waiting for ZXing's next straight attempt each time would space them over a second apart.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AngleScanCore=api;})(/** @type {any} */ (globalThis),()=>{
  const STALL_MS=1000,EVERY=2,ANGLES=Object.freeze([30,60]),CHASE_MS=150;
  // The retail formats the app looks up. BarcodeDetector names them in snake case.
  const DETECTOR_FORMATS=Object.freeze(['ean_13','ean_8','upc_a','upc_e','code_128']);
  /**
   * The angle to turn this attempt's frame by: 0 (do not turn) until a read has stalled, then 30 or 60 on every EVERY-th attempt.
   * @param {number} attempt the attempt number since the camera opened, from 1
   * @param {number} sinceReadMs time since the camera opened or since the last read
   */
  function angleFor(attempt,sinceReadMs){
    if(sinceReadMs<STALL_MS||attempt<1||attempt%EVERY!==0)return 0;
    return ANGLES[(attempt/EVERY-1)%ANGLES.length];
  }
  /** The canvas size that holds a width x height frame turned by degrees. @param {number} width @param {number} height @param {number} degrees */
  function turnedSize(width,height,degrees){
    const r=degrees*Math.PI/180,c=Math.abs(Math.cos(r)),s=Math.abs(Math.sin(r));
    const fit=(/** @type {number} */ size)=>Math.ceil(size-1e-9);
    return {width:fit(width*c+height*s),height:fit(width*s+height*c)};
  }
  /** The formats to ask BarcodeDetector for, or null when it reads none of the app's formats. @param {string[]} supported */
  function detectorFormats(supported){
    const formats=DETECTOR_FORMATS.filter(format=>supported.includes(format));
    return formats.length?formats:null;
  }
  return {STALL_MS,EVERY,ANGLES,CHASE_MS,DETECTOR_FORMATS,angleFor,turnedSize,detectorFormats};
});
