import { World } from '../game/src/world.js';
const w = new World(20261128);
console.log('spawn', w.spawn, 'camp', w.camp, 'beacon', w.beacon);
for (const s of w.shards) console.log('shard', s.isle, Math.round(s.x), s.y.toFixed(1), Math.round(s.z));
console.log('pads', w.pads.length);
for (const [x,z] of [[40,40],[35,45],[30,40],[50,40],[40,30],[40,50],[20,20],[60,60]]) {
  console.log('col', x, z, 'top', w.columnTop(x,z), 'ceil', w.ceilingAt(x,z));
}
let minS=99,maxS=0,minC=99,maxC=0,minT=99,maxT=0;
for (let x=5;x<75;x++) for (let z=5;z<75;z++){ const t=w.columnTop(x,z); if(t>0){minS=Math.min(minS,t);maxS=Math.max(maxS,t);} const c=w.ceilingAt(x,z); if(c>0){minC=Math.min(minC,c);maxC=Math.max(maxC,c); const top=w.columnTop(x,z); minT=Math.min(minT,top); maxT=Math.max(maxT,top);} }
console.log('lower top range', minS, maxS, 'upper floor range', minC, maxC, 'upper crown', minT, maxT);
