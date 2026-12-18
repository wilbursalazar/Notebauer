import test from 'node:test';
import assert from 'node:assert/strict';
import { route, nearestSide } from './map-route.js';

test('branches share a port and terminate on the chosen sides', () => {
  const a = { x:0,y:0,w:80,h:40 }, b = { ...a,x:200,y:120 };
  for (const [side,point] of Object.entries({top:[40,0],bottom:[40,40],left:[0,20],right:[80,20]})) {
    assert.equal(nearestSide(a,point),side);
    for (const style of ['straight','curve','elbow']) {
      const line = route(a,b,{ fromSide:side,toSide:'left',route:style,arrow:true });
      assert.ok(line.d.startsWith('M'+point+' ') && line.d.endsWith('200,140'));
      assert.match(line.arrowPath,/L200,140/);
    }
  }
  assert.deepEqual(route(a,b,{ bend:[20,30] }).center,[160,110]);
});
