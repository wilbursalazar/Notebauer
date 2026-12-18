function edgePoint(a, b) {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
  const dx = bx - ax, dy = by - ay;
  if (!dx && !dy) return [ax, ay];
  const scale = Math.min(dx ? (a.w / 2) / Math.abs(dx) : Infinity, dy ? (a.h / 2) / Math.abs(dy) : Infinity);
  return [ax + dx * scale, ay + dy * scale];
}

const directions = { left: [-1,0], right: [1,0], top: [0,-1], bottom: [0,1] };
export function nearestSide(b, [x,y]) {
  const dx = (x-b.x)/b.w - .5, dy = (y-b.y)/b.h - .5;
  return Math.abs(dx) > Math.abs(dy) ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'top' : 'bottom';
}

function endpoint(a,b,side) {
  const dir = Object.hasOwn(directions,side) && directions[side];
  return dir ? [a.x + a.w*(1+dir[0])/2, a.y + a.h*(1+dir[1])/2] : edgePoint(a,b);
}

export function route(a,b,link) {
  const start = endpoint(a,b,link.fromSide), end = endpoint(b,a,link.toSide);
  const [x,y] = start, [u,v] = end;
  const mid = [(x+u)/2,(y+v)/2];
  let center = mid, before = start, controls = [], d = 'M'+start;
  if (Array.isArray(link.bend) && link.bend.length === 2 && link.bend.every(Number.isFinite)) {
    center = mid.map((n,i) => n + link.bend[i]);
    before = mid.map((n,i) => n + link.bend[i]*2);
    controls = [before];
    d += ' Q'+before+' '+end;
  } else if (link.route === 'curve' || link.route === 'elbow') {
    const s = directions[link.fromSide] ?? directions[nearestSide(a,end)];
    const t = directions[link.toSide] ?? directions[nearestSide(b,start)];
    let p,q;
    if (link.route === 'curve') {
      const k = Math.max(36, Math.hypot(u-x,v-y)*.45);
      p = [x+s[0]*k,y+s[1]*k];
      q = [u+t[0]*k,v+t[1]*k];
      center = mid.map((n,i) => n*.25 + .375*(p[i]+q[i]));
      d += ' C'+p+' '+q+' '+end;
    } else {
      if (!!s[0] !== !!t[0]) p = q = s[0] ? [u,y] : [x,v];
      else {
        const axis = s[0] ? 0 : 1;
        const dir = s[axis];
        const lane = dir === t[axis] ? dir*Math.max(dir*start[axis],dir*end[axis])+36*dir : mid[axis];
        p = [...start]; q = [...end];
        p[axis] = q[axis] = lane;
      }
      center = p.map((n,i) => (n+q[i])/2);
      d += ' L'+p+' L'+q+' L'+end;
    }
    controls = [p,q];
    before = q;
  } else d += ' L'+end;
  const angle = Math.atan2(v-before[1],u-before[0]);
  const wing = r => [u-10*Math.cos(angle+r),v-10*Math.sin(angle+r)];
  return { d, center, controls, mid, arrowPath: link.arrow ? 'M'+wing(.42)+' L'+end+' L'+wing(-.42)+' Z' : null };
}
