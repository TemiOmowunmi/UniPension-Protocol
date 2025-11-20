// tests/MergerEngine.test.ts

import { describe, it, expect, beforeEach } from "vitest";

// -----------------------------------------------------------------------------
// Minimal Clarity VM Mock (only what MergerEngine needs)
// -----------------------------------------------------------------------------
type Principal = string;
type Buff65 = string; // represented as hex string for simplicity

const MERGER_INITIATED = 0n;
const MERGER_APPROVED = 1n;
const MERGER_COMPLETED = 2n;
const MERGER_CANCELLED = 3n;

const ERR_NOT_AUTHORIZED = 100n;
const ERR_MERGER_NOT_FOUND = 102n;
const ERR_INVALID_AMOUNT = 103n;
const ERR_INVALID_STATE = 105n;
const ERR_ALREADY_COMPLETED = 106n;
const ERR_TIMEOUT = 109n;

interface Merger {
  user: Principal;
  providerId: string;
  amount: bigint;
  currency: string;
  state: bigint;
  initiatedAt: bigint;
  timeoutAt: bigint;
  providerSignature: Buff65;
  completedAt: bigint | null;
}

class MergerEngineMock {
  private nonce = 0n;
  private mergers = new Map<bigint, Merger>();
  private userMergerIds = new Map<Principal, bigint[]>();
  public blockHeight = 1000n;

  // Helper to advance blocks
  advanceBlocks(n: bigint) {
    this.blockHeight += n;
  }

  // -----------------------------------------------------------------------
  // Public functions (mirror of the real contract)
  // -----------------------------------------------------------------------
  initiateMerger(
    providerId: string,
    amount: bigint,
    currency: string,
    timeoutBlocks: bigint,
    caller: Principal
  ): { ok: true; value: bigint } | { ok: false; value: bigint } {
    if (amount <= 0n) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (timeoutBlocks < 144n) return { ok: false, value: ERR_TIMEOUT };

    const id = this.nonce;
    const timeoutAt = this.blockHeight + timeoutBlocks;

    // Simulate vault lock (we just allow it)
    this.mergers.set(id, {
      user: caller,
      providerId,
      amount,
      currency,
      state: MERGER_INITIATED,
      initiatedAt: this.blockHeight,
      timeoutAt,
      providerSignature: "0x00",
      completedAt: null,
    });

    const userList = this.userMergerIds.get(caller) || [];
    userList.push(id);
    this.userMergerIds.set(caller, userList.slice(-200)); // max 200

    this.nonce += 1n;
    return { ok: true, value: id };
  }

  approveMerger(
    id: bigint,
    signature: Buff65,
    caller: Principal = "anyone"
  ): { ok: true; value: boolean } | { ok: false; value: bigint } {
    const merger = this.mergers.get(id);
    if (!merger) return { ok: false, value: ERR_MERGER_NOT_FOUND };
    if (merger.state !== MERGER_INITIATED)
      return { ok: false, value: ERR_INVALID_STATE };
    if (this.blockHeight >= merger.timeoutAt)
      return { ok: false, value: ERR_TIMEOUT };

    merger.state = MERGER_APPROVED;
    merger.providerSignature = signature;
    return { ok: true, value: true };
  }

  completeMerger(
    id: bigint,
    caller: Principal = "anyone"
  ): { ok: true; value: boolean } | { ok: false; value: bigint } {
    const merger = this.mergers.get(id);
    if (!merger) return { ok: false, value: ERR_MERGER_NOT_FOUND };
    if (merger.state !== MERGER_APPROVED)
      return { ok: false, value: ERR_INVALID_STATE };
    if (this.blockHeight >= merger.timeoutAt)
      return { ok: false, value: ERR_TIMEOUT };

    merger.state = MERGER_COMPLETED;
    merger.completedAt = this.blockHeight;
    return { ok: true, value: true };
  }

  cancelMerger(
    id: bigint,
    caller: Principal
  ): { ok: true; value: boolean } | { ok: false; value: bigint } {
    const merger = this.mergers.get(id);
    if (!merger) return { ok: false, value: ERR_MERGER_NOT_FOUND };
    if (merger.state === MERGER_COMPLETED)
      return { ok: false, value: ERR_ALREADY_COMPLETED };
    if (caller !== merger.user && this.blockHeight < merger.timeoutAt)
      return { ok: false, value: ERR_NOT_AUTHORIZED };

    merger.state = MERGER_CANCELLED;
    return { ok: true, value: true };
  }

  emergencyWithdraw(
    id: bigint,
    caller: Principal
  ): { ok: true; value: boolean } | { ok: false; value: bigint } {
    const merger = this.mergers.get(id);
    if (!merger) return { ok: false, value: ERR_MERGER_NOT_FOUND };
    if (caller !== merger.user) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.blockHeight < merger.timeoutAt) return { ok: false, value: ERR_TIMEOUT };
    if (merger.state === MERGER_COMPLETED)
      return { ok: false, value: ERR_ALREADY_COMPLETED };

    merger.state = MERGER_CANCELLED;
    return { ok: true, value: true };
  }

  getMerger(id: bigint): Merger | undefined {
    return this.mergers.get(id);
  }
}

// -----------------------------------------------------------------------------
// Vitest Tests
// -----------------------------------------------------------------------------
describe("MergerEngine - Pure Vitest Mock", () => {
  let engine: MergerEngineMock;
  let user: Principal;

  beforeEach(() => {
    engine = new MergerEngineMock();
    user = "ST1ABC.user";
  });

  it("initiates a merger successfully", () => {
    const result = engine.initiateMerger(
      "fidelity-401k",
      100_000_000n,
      "USD",
      2016n,
      user
    );
    expect(result).toEqual({ ok: true, value: 0n });

    const merger = engine.getMerger(0n)!;
    expect(merger.amount).toBe(100_000_000n);
    expect(merger.state).toBe(MERGER_INITIATED);
    expect(merger.user).toBe(user);
  });

  it("rejects zero amount", () => {
    const result = engine.initiateMerger("test", 0n, "USD", 1000n, user);
    expect(result).toEqual({ ok: false, value: ERR_INVALID_AMOUNT });
  });

  it("rejects timeout < 144 blocks", () => {
    const result = engine.initiateMerger("test", 1000n, "USD", 100n, user);
    expect(result).toEqual({ ok: false, value: ERR_TIMEOUT });
  });

  it("full flow: initiate → approve → complete", () => {
    engine.initiateMerger("vanguard", 250_000_000n, "USD", 3000n, user);
    engine.approveMerger(0n, "0x".padEnd(132, "1"));
    const complete = engine.completeMerger(0n);

    expect(complete).toEqual({ ok: true, value: true });
    expect(engine.getMerger(0n)?.state).toBe(MERGER_COMPLETED);
  });

  it("cancels merger by user", () => {
    engine.initiateMerger("schwab", 80_000_000n, "USD", 1000n, user);
    const cancel = engine.cancelMerger(0n, user);
    expect(cancel).toEqual({ ok: true, value: true });
    expect(engine.getMerger(0n)?.state).toBe(MERGER_CANCELLED);
  });
  
  it("prevents double completion", () => {
    engine.initiateMerger("empower", 60_000_000n, "USD", 1000n, user);
    engine.approveMerger(0n, "0x01");
    engine.completeMerger(0n);

    const second = engine.completeMerger(0n);
    expect(second).toEqual({ ok: false, value: ERR_INVALID_STATE });
  });

  it("rejects emergency withdraw before timeout", () => {
    engine.initiateMerger("test", 10_000_000n, "USD", 1000n, user);
    const withdraw = engine.emergencyWithdraw(0n, user);
    expect(withdraw).toEqual({ ok: false, value: ERR_TIMEOUT });
  });
});