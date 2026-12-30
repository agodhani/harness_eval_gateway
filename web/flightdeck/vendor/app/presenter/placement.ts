export type Box = { top: number; left: number; width: number; height: number };

const intersects = (a: Box, b: Box) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/**
 * Places the presenter callout next to the highlighted target, preferring the
 * side that stays on screen (above the presenter bar) and covers the fewest
 * controls, so the presenter can still click what they are talking about.
 */
export function placeCallout(
  target: Box,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  obstacles: Box[] = [],
  pad = 14,
  hardObstacles: Box[] = [],
) {
  const margin = 12;
  const clampX = (x: number) =>
    Math.min(Math.max(margin, x), viewport.width - size.width - margin);
  const clampY = (y: number) =>
    Math.min(Math.max(margin, y), viewport.height - size.height - margin);
  const candidates: Box[] = [
    { top: target.top + target.height + pad, left: clampX(target.left) },
    { top: target.top - pad - size.height, left: clampX(target.left) },
    { top: clampY(target.top), left: target.left + target.width + pad },
    { top: clampY(target.top), left: target.left - pad - size.width },
    {
      top: target.top + target.height + pad,
      left: clampX(target.left + target.width - size.width),
    },
    {
      top: target.top - pad - size.height,
      left: clampX(target.left + target.width - size.width),
    },
    { top: margin, left: viewport.width - size.width - margin },
    { top: margin, left: margin },
    {
      top: viewport.height - size.height - margin,
      left: viewport.width - size.width - margin,
    },
  ].map((c) => ({ ...c, width: size.width, height: size.height }));
  for (const obstacle of [target, ...obstacles]) {
    for (const left of [
      obstacle.left + obstacle.width + pad,
      obstacle.left - size.width - pad,
    ]) {
      for (const top of [
        margin,
        clampY(target.top),
        viewport.height - size.height - margin,
      ]) {
        candidates.push({ left, top, ...size });
      }
    }
  }
  const mainLeft = Math.max(
    margin,
    ...hardObstacles.map((b) => b.left + b.width + margin),
  );
  const corners = [margin, viewport.height - size.height - margin].flatMap(
    (top) =>
      [mainLeft, viewport.width - size.width - margin].map((left) => ({
        top,
        left,
        ...size,
      })),
  );
  const distance = (c: Box) =>
    Math.hypot(
      c.left + c.width / 2 - target.left - target.width / 2,
      c.top + c.height / 2 - target.top - target.height / 2,
    );
  let best = corners.reduce((a, b) => (distance(a) > distance(b) ? a : b));
  let bestScore = Infinity;
  for (const c of candidates) {
    if ([target, ...hardObstacles].some((b) => intersects(c, b))) continue;
    const offscreen =
      Math.max(0, margin - c.top) +
      Math.max(0, margin - c.left) +
      Math.max(0, c.top + c.height - (viewport.height - margin)) +
      Math.max(0, c.left + c.width - (viewport.width - margin));
    if (offscreen) continue;
    const covered = obstacles.filter((o) => intersects(c, o)).length;
    const score = offscreen * 1e12 + covered * 1e4 + candidates.indexOf(c);
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
