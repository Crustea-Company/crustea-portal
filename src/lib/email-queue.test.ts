import { describe, expect, it } from "vitest";
import type { EmailResult } from "./email";
import { BACKOFF_MS, GAP_MS, MAX_TRIES, sendQueued } from "./email-queue";

// Jam palsu: tidur hanya memajukan waktu, tanpa menunggu sungguhan.
function harness(replies: EmailResult[][], deadline = 60_000) {
  let t = 0;
  const calls: { i: number; at: number }[] = [];
  const sleeps: number[] = [];
  const left = replies.map((r) => [...r]);
  const deps = {
    send: async (i: number) => {
      calls.push({ i, at: t });
      return left[i].shift() ?? { ok: true as const };
    },
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    now: () => t,
    deadline,
  };
  return { deps, calls, sleeps, time: () => t };
}

const ok: EmailResult = { ok: true };
const limited = (retryAfterMs?: number): EmailResult => ({ ok: false, message: "Resend 429: Too many requests", retryable: true, retryAfterMs });
const bad: EmailResult = { ok: false, message: "Resend 422: invalid to", retryable: false };

describe("sendQueued (audit P-21)", () => {
  it("satu per satu dengan jeda, tidak pernah lebih dari 2 per detik", async () => {
    const h = harness([[ok], [ok], [ok], [ok], [ok]]);
    const r = await sendQueued(5, h.deps);
    expect(r.every((x) => x.status === "sent")).toBe(true);
    expect(h.calls.map((c) => c.i)).toEqual([0, 1, 2, 3, 4]);
    for (let k = 1; k < h.calls.length; k++) expect(h.calls[k].at - h.calls[k - 1].at).toBeGreaterThanOrEqual(GAP_MS);
    expect(GAP_MS).toBeGreaterThanOrEqual(500);
  });

  it("dibatasi (429): menunggu Retry-After lalu berhasil", async () => {
    const h = harness([[limited(2000), ok]]);
    expect(await sendQueued(1, h.deps)).toEqual([{ status: "sent" }]);
    expect(h.sleeps).toEqual([2000, GAP_MS]);
  });

  it("tanpa Retry-After: menunggu makin lama; gagal setelah MAX_TRIES", async () => {
    const h = harness([[limited(), limited(), limited(), ok], [ok]]);
    const r = await sendQueued(2, h.deps);
    expect(r[0]).toEqual({ status: "failed", message: "Resend 429: Too many requests" });
    expect(r[1]).toEqual({ status: "sent" });
    expect(h.calls.filter((c) => c.i === 0)).toHaveLength(MAX_TRIES);
    expect(h.sleeps.slice(0, 4)).toEqual([BACKOFF_MS, GAP_MS, 2 * BACKOFF_MS, GAP_MS]);
  });

  it("gagal yang tidak layak diulang tidak dicoba lagi", async () => {
    const h = harness([[bad], [ok]]);
    const r = await sendQueued(2, h.deps);
    expect(r).toEqual([{ status: "failed", message: "Resend 422: invalid to" }, { status: "sent" }]);
    expect(h.calls).toHaveLength(2);
  });

  it("lewat tenggat: sisanya ditunda, tidak dicoba", async () => {
    const h = harness([[ok], [ok], [ok], [ok]], GAP_MS * 2);
    const r = await sendQueued(4, h.deps);
    expect(r.map((x) => x.status)).toEqual(["sent", "sent", "deferred", "deferred"]);
    expect(h.calls).toHaveLength(2);
  });

  it("tidak menunggu coba ulang yang melewati tenggat", async () => {
    const h = harness([[limited(30_000), ok]], 5_000);
    expect(await sendQueued(1, h.deps)).toEqual([{ status: "failed", message: "Resend 429: Too many requests" }]);
    expect(h.time()).toBe(0);
  });
});
