const FAILURE_THRESHOLD = 5;
const WINDOW_MS = 30_000;
const OPEN_MS = 30_000;

export type BreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export class CircuitBreaker {
  private failures: number[] = [];
  private openedAt: number | null = null;
  private halfOpenInFlight = false;

  constructor(private readonly now: () => number = Date.now) {}

  state(): BreakerState {
    if (this.openedAt === null) return 'CLOSED';
    return this.now() - this.openedAt >= OPEN_MS ? 'HALF_OPEN' : 'OPEN';
  }

  allow(): boolean {
    const state = this.state();
    if (state === 'OPEN') return false;
    if (state === 'HALF_OPEN') {
      if (this.halfOpenInFlight) return false;
      this.halfOpenInFlight = true;
    }
    return true;
  }

  recordSuccess(): void {
    this.failures = [];
    this.openedAt = null;
    this.halfOpenInFlight = false;
  }

  release(): void {
    this.halfOpenInFlight = false;
  }

  recordFailure(): void {
    const t = this.now();
    if (this.state() === 'HALF_OPEN') {
      this.openedAt = t;
      this.halfOpenInFlight = false;
      return;
    }
    this.failures = this.failures.filter((ts) => t - ts < WINDOW_MS);
    this.failures.push(t);
    if (this.failures.length >= FAILURE_THRESHOLD) {
      this.openedAt = t;
      this.failures = [];
    }
  }
}
