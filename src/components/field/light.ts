export function light(h: number) {
  const t = h < 3 ? h + 24 : h;
  const anchors = [0, 5, 6.5, 9, 12.5, 16.5, 18.5, 20.5, 24, 29];
  const first = anchors.filter((x) => x <= t).length - 1,
    i = first % 8,
    j = (i + 1) % 8;
  const n = (t - anchors[first]) / (anchors[first + 1] - anchors[first]);
  const f = n * n * (3 - 2 * n);
  return { i, j, f, k: f > 0.5 ? j : i };
}
