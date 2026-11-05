const listeners = new Set<() => void>();
let generation = 0;
let lastResume = 0;

export function subscribePageResume(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function pageResumeGeneration(): number {
  return generation;
}

export function notePageResume(): void {
  const now = Date.now();
  if (now - lastResume < 1000) return;
  lastResume = now;
  generation += 1;
  for (const listener of listeners) listener();
}
