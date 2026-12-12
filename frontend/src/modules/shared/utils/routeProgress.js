// What is left of a route from the rider's or driver's position, or null when
// the position has left it. Distance is measured to the road segments, not just
// the points: on a straight road the points are far apart, and treating that as
// "off route" bought a new route from Google every few seconds.
export const trimRoutePath = (path, position, captureMeters) => {
  if (!Array.isArray(path) || path.length < 2 || !position) return null;

  const metersPerDegree = 111320;
  const lngScale = Math.cos((Number(position.lat) * Math.PI) / 180) * metersPerDegree;
  const local = (point) => [
    (Number(point.lng) - Number(position.lng)) * lngScale,
    (Number(point.lat) - Number(position.lat)) * metersPerDegree,
  ];

  let best = { distance: Infinity, index: 0, along: 0 };
  for (let index = 0; index < path.length - 1; index += 1) {
    const [ax, ay] = local(path[index]);
    const [bx, by] = local(path[index + 1]);
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const along = lengthSquared ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared)) : 0;
    const distance = Math.hypot(ax + along * dx, ay + along * dy);
    if (distance < best.distance) best = { distance, index, along };
  }

  if (!(best.distance <= captureMeters)) return null;
  if (best.index === path.length - 2 && best.along === 1) return [position];
  return [position, ...path.slice(best.index + 1)];
};
