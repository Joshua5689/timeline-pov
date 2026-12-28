'use strict';
// Extracts drivable roads from a decoded tile, clipped to the tile edges.
exports.CLASSES=['service','minor','tertiary','secondary','primary','trunk','motorway'];
const OK=/^(motorway|trunk|primary|secondary|tertiary|minor|service)$/;
exports.roadsOf=(geo,tx,ty,L)=>{const roads=[];for(const w of L.transportation||[]){if(w.ty!=2||!OK.test(w.T.class))continue;for(const g of w.G){let run=[];const fl=()=>{if(run.length>1)roads.push({c:w.T.class,ramp:w.T.ramp?1:0,ow:w.T.oneway||0,br:w.T.brunnel||'',la:w.T.layer||0,g:run.map(p=>geo.fromTile(tx,ty,p[0],p[1]))});run=[]};
 for(let i=1;i<g.length;i++){const a=g[i-1],b=g[i];let t0=0,t1=1,ok=1;for(const k of[0,1]){const d=b[k]-a[k];for(const[lim,s]of[[0,1],[1,-1]]){const q=s*(lim-a[k]),r=s*d;if(r==0){if(q>0)ok=0}else{const t=q/r;if(r>0)t0=Math.max(t0,t);else t1=Math.min(t1,t)}}}if(!ok||t0>=t1){fl();continue}const at=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];if(!run.length||t0>0){fl();run.push(at(t0))}run.push(at(t1));if(t1<1)fl()}fl()}}return roads};
