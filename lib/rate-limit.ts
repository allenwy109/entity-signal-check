export interface RateLimitResult { allowed: boolean; remaining: number; retryAfterSeconds: number }

export class SlidingWindowRateLimiter {
  private readonly requests = new Map<string, number[]>();
  constructor(private readonly max = 10, private readonly windowMs = 60_000, private readonly now = () => Date.now()) {}

  check(key: string): RateLimitResult {
    const current = this.now();
    const recent = (this.requests.get(key) ?? []).filter((time) => time > current - this.windowMs);
    if (recent.length >= this.max) {
      this.requests.set(key, recent);
      return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((recent[0]! + this.windowMs - current) / 1000)) };
    }
    recent.push(current);
    this.requests.set(key, recent);
    return { allowed: true, remaining: this.max - recent.length, retryAfterSeconds: 0 };
  }
}
