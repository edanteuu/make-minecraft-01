// Development tool: prints what one seed generates — spawn, camp, every shard, the pads and the prop
// counts — so v2's trees, pond, boulders and ceiling dressing can be checked without opening the game.
// v3 also prints the glowfruit each tree carries, the finite fuel the storm clock runs on.
import { World } from '../game/src/world.js';
const w = new World(20261128);
console.log('spawn', w.spawn, 'camp', w.camp, 'beacon', w.beacon);
for (const s of w.shards) console.log('shard', s.isle, Math.round(s.x), s.y.toFixed(1), Math.round(s.z));
console.log('pads', w.pads.length);
console.log('props: trees', w.treeCount, 'shrubs', w.shrubCount, 'flowers', w.flowerCount,
  'boulders', w.boulderCount, 'pond', w.pond, 'bridge', w.bridge);
console.log('fruit:', w.fruitCount, 'on', w.trees.length, 'trees', w.fruits.slice(0, 3).map((f) => `@${Math.round(f.x)},${Math.round(f.y)},${Math.round(f.z)}`).join(' '));
console.log('ceiling:', w.ceilingCounts);
for (const [x,z] of [[40,40],[35,45],[30,40],[50,40],[40,30],[40,50],[20,20],[60,60]]) {
  console.log('col', x, z, 'top', w.columnTop(x,z), 'lower', w.lowerTop(x,z), 'ceil', w.ceilingAt(x,z));
}
let minS=99,maxS=0,minC=99,maxC=0,minT=99,maxT=0;
for (let x=5;x<75;x++) for (let z=5;z<75;z++){ const t=w.columnTop(x,z); if(t>0){minS=Math.min(minS,t);maxS=Math.max(maxS,t);} const c=w.ceilingAt(x,z); if(c>0){minC=Math.min(minC,c);maxC=Math.max(maxC,c); const top=w.columnTop(x,z); minT=Math.min(minT,top); maxT=Math.max(maxT,top);} }
console.log('lower top range', minS, maxS, 'upper floor range', minC, maxC, 'upper crown', minT, maxT);

// The sky gap has to stay flyable. Measure it between the terrain itself (moss, soil, slate, chalk)
// and the base rock of the inverted underside, so props and the camp canopy never skew it.
const terrain = (id) => id === 1 || id === 2 || id === 3 || id === 4;
const rockCeiling = (x, z) => { for (let y = 29; y < w.sy; y++) if (terrain(w.get(x, y, z))) return y; return -1; };
const soilTop = (x, z) => { for (let y = 26; y >= 0; y--) if (terrain(w.get(x, y, z))) return y; return -1; };
let thinnest = 99, at = null;
for (let x=8;x<72;x++) for (let z=8;z<72;z++){ const lo=soilTop(x,z), ce=rockCeiling(x,z); if(lo>0 && ce>0 && ce-lo < thinnest){ thinnest = ce-lo; at = {x,z,lo,ce}; } }
console.log('thinnest sky gap', thinnest, at);
