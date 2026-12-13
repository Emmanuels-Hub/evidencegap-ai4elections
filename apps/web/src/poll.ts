/**
 * Calls `fn` every `ms` milliseconds, but ONLY while the page is visible. When the tab is hidden polling stops completely; when it
 * becomes visible again `fn` runs once immediately and polling resumes. Returns a cleanup function for `useEffect`.
 * This keeps a forgotten background tab from hammering the API (each open panel used to poll every 2-6 seconds all the time).
 */
export function poll(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const start = () => { if (timer === undefined && !document.hidden) timer = setInterval(fn, ms); };
  const stop = () => { if (timer !== undefined) { clearInterval(timer); timer = undefined; } };
  const onVisibility = () => { if (document.hidden) stop(); else { fn(); start(); } };
  document.addEventListener("visibilitychange", onVisibility);
  start();
  return () => { stop(); document.removeEventListener("visibilitychange", onVisibility); };
}
