/** Keep the source mask intact so both connectivity passes can share it. */
export function* components(mask: Uint8Array, width: number, height: number, connectivity: 8 | 4) {
  const visited = new Uint8Array(mask.length);
  for (let i = mask.indexOf(1); i >= 0; i = mask.indexOf(1, i + 1)) {
    if (visited[i]) continue;
    const queue = [i]; visited[i] = 1;
    let left = width, right = 0, top = height, bottom = 0;
    for (let n = 0; n < queue.length; n++) {
      const p = queue[n], x = p % width, y = Math.floor(p / width);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (connectivity === 4 && dx !== 0 && dy !== 0) continue;
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || visited[next] || !mask[next]) continue;
        visited[next] = 1; queue.push(next);
      }
    }
    yield { left, top, w: right - left + 1, h: bottom - top + 1, queue };
  }
}
