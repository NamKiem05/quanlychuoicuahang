/**
 * Geometry of the dashboard donuts (order states, cash vs transfer): arc length proportional to the
 * value, 2.4-unit surface gaps between segments, and a leader line from each segment to a label left
 * or right of the ring, labels on one side pushed apart to at least 34 units.
 * Works in a 380 × 250 SVG box; pure function, so the node test runner loads it directly.
 */

export const donutCenter = { x: 190, y: 120 };
export const donutRadius = 62;
export const donutCircumference = 2 * Math.PI * donutRadius;

export function donutLayout<T extends { value: number }>(items: T[]) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const visible = items.filter((item) => item.value > 0);
  const gap = visible.length > 1 ? 2.4 : 0;
  const fixed = (value: number) => value.toFixed(2);
  const polar = (distance: number, degrees: number) => {
    const angle = degrees * Math.PI / 180;
    return { x: donutCenter.x + distance * Math.sin(angle), y: donutCenter.y - distance * Math.cos(angle) };
  };
  let offset = 0;
  const segments = visible.map((item) => {
    const length = item.value / Math.max(1, total) * donutCircumference;
    const middle = (offset + length / 2) / donutCircumference * 360;
    const segment = { ...item, dash: Math.max(0.5, length - gap), offset, middle, right: middle < 180 };
    offset += length;
    return segment;
  });
  const callouts = segments.map((segment) => ({ ...segment, edge: polar(donutRadius + 11, segment.middle), elbow: polar(donutRadius + 26, segment.middle) }));
  for (const right of [true, false]) {
    const side = callouts.filter((callout) => callout.right === right).sort((a, b) => a.elbow.y - b.elbow.y);
    for (let index = 1; index < side.length; index += 1) {
      side[index].elbow.y = Math.max(side[index].elbow.y, side[index - 1].elbow.y + 34);
    }
  }
  const labels = callouts.map((callout) => {
    const end = { x: callout.elbow.x + (callout.right ? 16 : -16), y: callout.elbow.y };
    return {
      ...callout,
      leader: `M ${fixed(callout.edge.x)} ${fixed(callout.edge.y)} L ${fixed(callout.elbow.x)} ${fixed(callout.elbow.y)} L ${fixed(end.x)} ${fixed(end.y)}`,
      end,
      textX: end.x + (callout.right ? 6 : -6),
    };
  });
  return { total, segments, labels };
}
