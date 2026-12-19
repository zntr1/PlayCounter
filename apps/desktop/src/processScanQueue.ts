/** At most one native scan runs. An explicit request made while busy waits
 * for one fresh snapshot, never for a chain of later requests. */
export class ProcessScanQueue {
  private active?: Promise<void>;
  private waiting?: {
    reason: string;
    promise: Promise<void>;
    finish: (value: Promise<void>) => void;
  };
  private yielding = false;
  private resume?: ReturnType<typeof setTimeout>;

  constructor(private readonly scan: (reason: string) => Promise<void>) {}

  request(reason: string): Promise<void> {
    if (!this.active && !this.yielding) return this.start(reason);
    if (reason === "polling") return Promise.resolve();
    if (!this.waiting) {
      let finish!: (value: Promise<void>) => void;
      const promise = new Promise<void>((resolve) => {
        finish = resolve;
      });
      this.waiting = { reason, promise, finish };
    } else if (reason !== "enrichment") {
      this.waiting.reason = reason;
    }
    return this.waiting.promise;
  }

  /** Account sync applies its changes synchronously after this await. Give
   * it the turn between scans even when another scan is already requested. */
  whenIdle() {
    if (this.active) this.yielding = true;
    return this.active ?? Promise.resolve();
  }

  cancelWaiting() {
    clearTimeout(this.resume);
    this.yielding = false;
    this.waiting?.finish(Promise.resolve());
    this.waiting = undefined;
    return this.active;
  }

  private start(reason: string) {
    this.active = this.scan(reason).finally(() => {
      this.active = undefined;
      if (this.yielding) {
        this.resume = setTimeout(() => {
          this.yielding = false;
          this.next();
        }, 0);
      } else {
        this.next();
      }
    });
    return this.active;
  }

  private next() {
    const waiting = this.waiting;
    this.waiting = undefined;
    if (waiting) waiting.finish(this.start(waiting.reason));
  }
}
