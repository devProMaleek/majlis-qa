/**
 * Runs one read at a time. A request made while a read runs waits for the
 * next read, which serves every request made in the meantime, and resolves
 * with whether that read succeeded. A request never waits for reads asked
 * for after it, so a stream of new signals cannot hold up an action that is
 * waiting for its refresh.
 */
export function coalesceReads(
  read: () => Promise<boolean>,
): () => Promise<boolean> {
  let waiting: ((ok: boolean) => void)[] = [];
  let running = false;

  const run = async () => {
    running = true;
    try {
      while (waiting.length) {
        const served = waiting;
        waiting = [];
        const ok = await read().catch(() => false);
        for (const resolve of served) resolve(ok);
      }
    } finally {
      running = false;
    }
  };

  return () => {
    const result = new Promise<boolean>((resolve) => waiting.push(resolve));
    if (!running) void run();
    return result;
  };
}
