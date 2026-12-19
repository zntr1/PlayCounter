import { isVisiting } from "@playcounter/core/account/visitFlag";

type Result = string | null;
type Job = {
  make: () => Promise<Result>;
  listeners: Set<(preview: Result) => void>;
};

// Shared across the grid, strip and session thumbnails. Unsubscribing drops
// queued work immediately. A running native call can still serve a remount.
const running = new Map<string, Job>();
const queued = new Map<string, Job>();
const completed = new Map<string, string>();
const workers = 3;

export function requestPreview(
  key: string,
  make: Job["make"],
  receive: (preview: Result) => void,
) {
  if (isVisiting()) return;
  const cached = completed.get(key);
  if (cached) {
    receive(cached);
    return;
  }
  let job = running.get(key) ?? queued.get(key);
  if (!job) {
    job = { make, listeners: new Set() };
    queued.set(key, job);
  }
  job.listeners.add(receive);
  pump();
  return () => {
    job.listeners.delete(receive);
    if (!job.listeners.size && queued.get(key) === job) queued.delete(key);
  };
}

function pump() {
  if (isVisiting()) {
    queued.clear();
    completed.clear();
    return;
  }
  for (const [key, job] of queued) {
    if (running.size >= workers) return;
    queued.delete(key);
    running.set(key, job);
    void run(key, job);
  }
}

async function run(key: string, job: Job) {
  try {
    const result = await job.make().catch(() => null);
    if (isVisiting() || !job.listeners.size) return;
    if (result) {
      completed.set(key, result);
      if (completed.size > 256)
        completed.delete(completed.keys().next().value!);
    }
    for (const receive of job.listeners) receive(result);
  } finally {
    running.delete(key);
    pump();
  }
}
