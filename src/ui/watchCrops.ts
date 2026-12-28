// Only thumbnail painting follows page/viewport visibility. Analysis and audio
// keep their own schedules, even if every thumbnail is off screen.
export function watchCrops(canvases: HTMLCanvasElement[], paint: (canvas: HTMLCanvasElement) => void) {
  const visible = new Set<HTMLCanvasElement>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  const draw = () => {
    if (!document.hidden) visible.forEach(paint);
  };
  function update() {
    if (document.hidden || !visible.size) {
      clearInterval(timer);
      timer = undefined;
    } else {
      draw();
      timer ??= setInterval(draw, 250);
    }
  }
  const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
    if (stopped) return;
    for (const entry of entries) {
      const canvas = entry.target as HTMLCanvasElement;
      if (entry.isIntersecting) visible.add(canvas);
      else visible.delete(canvas);
    }
    update();
  });
  for (const canvas of canvases) {
    if (observer) observer.observe(canvas);
    else visible.add(canvas);
  }
  document.addEventListener('visibilitychange', update);
  update();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', update);
    observer?.disconnect();
    clearInterval(timer);
  };
}
