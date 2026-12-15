import { ipKeyGenerator, rateLimit, type Store } from "express-rate-limit";
import { loginSchema } from "@medaxis/validation";
import { digest } from "./crypto.js";
import { HttpError } from "../http-error.js";
import { RateLimitBucket } from "./models.js";

class MongoWindowStore implements Store {
  constructor(
    readonly prefix: string,
    private readonly windowMs: number,
  ) {}

  private window(key: string) {
    const index = Math.floor(Date.now() / this.windowMs);
    return {
      id: digest(this.prefix + ":" + index + ":" + key),
      resetTime: new Date((index + 1) * this.windowMs),
    };
  }

  async increment(key: string) {
    const { id, resetTime } = this.window(key);
    const update = {
      $inc: { count: 1 },
      $setOnInsert: { expiresAt: resetTime },
    };
    const result = await RateLimitBucket.findByIdAndUpdate(id, update, {
      upsert: true,
      returnDocument: "after",
    })
      .lean()
      .catch(async (error: unknown) => {
        if (!(
          error instanceof Error &&
          "code" in error &&
          error.code === 11000
        ))
          throw error;
        return RateLimitBucket.findByIdAndUpdate(id, update, {
          returnDocument: "after",
        }).lean();
      });
    if (!result) throw new Error("Unable to increment rate limit.");
    return { totalHits: result.count, resetTime };
  }

  async decrement(key: string) {
    await RateLimitBucket.updateOne(
      { _id: this.window(key).id, count: { $gt: 0 } },
      { $inc: { count: -1 } },
    );
  }

  async resetKey(key: string) {
    await RateLimitBucket.deleteOne({ _id: this.window(key).id });
  }
}

export function authRateLimit(
  prefix: string,
  limit: number,
  perAccount = false,
) {
  const windowMs = 15 * 60 * 1000;
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: new MongoWindowStore(prefix, windowMs),
    ...(perAccount
      ? {
          keyGenerator: (req) => {
            const login = loginSchema.safeParse(req.body);
            return login.success
              ? login.data.email
              : ipKeyGenerator(req.ip ?? "unknown");
          },
        }
      : {}),
    handler: (_req, _res, next) =>
      next(
        new HttpError(
          429,
          "RATE_LIMITED",
          "Too many requests. Try again later.",
        ),
      ),
  });
}
