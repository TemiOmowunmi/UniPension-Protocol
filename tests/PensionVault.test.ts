// PensionVault.test.ts

import { describe, it, expect, beforeEach } from "vitest";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_AMOUNT = 101;
const ERR_INSUFFICIENT_BALANCE = 102;
const ERR_INVALID_RECIPIENT = 103;
const ERR_VAULT_LOCKED = 104;
const ERR_ALREADY_LOCKED = 107;
const ERR_INVALID_LOCK_PERIOD = 108;
const ERR_INVALID_SIGNER = 109;
const ERR_SIGNATURE_EXPIRED = 110;
const ERR_PROPOSAL_NOT_FOUND = 112;
const ERR_INVALID_THRESHOLD = 113;
const ERR_MAX_SIGNERS_EXCEEDED = 114;

interface Proposal {
  amount: number;
  recipient: string;
  expiry: number;
  signers: string[];
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class PensionVaultMock {
  state: {
    tokenName: string;
    tokenSymbol: string;
    tokenDecimals: number;
    tokenUri: string | null;
    totalSupply: number;
    multisigThreshold: number;
    maxSigners: number;
    admin: string;
    balances: Map<string, number>;
    lockedBalances: Map<string, number>;
    lockPeriods: Map<string, number>;
    proposals: Map<number, Proposal>;
  } = {
    tokenName: "PensionVault",
    tokenSymbol: "PVT",
    tokenDecimals: 6,
    tokenUri: null,
    totalSupply: 0,
    multisigThreshold: 2,
    maxSigners: 5,
    admin: "ST1ADMIN",
    balances: new Map(),
    lockedBalances: new Map(),
    lockPeriods: new Map(),
    proposals: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  ftBalances: Map<string, number> = new Map();

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      tokenName: "PensionVault",
      tokenSymbol: "PVT",
      tokenDecimals: 6,
      tokenUri: null,
      totalSupply: 0,
      multisigThreshold: 2,
      maxSigners: 5,
      admin: "ST1ADMIN",
      balances: new Map(),
      lockedBalances: new Map(),
      lockPeriods: new Map(),
      proposals: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.ftBalances = new Map();
  }

  getName(): Result<string> {
    return { ok: true, value: this.state.tokenName };
  }

  getSymbol(): Result<string> {
    return { ok: true, value: this.state.tokenSymbol };
  }

  getDecimals(): Result<number> {
    return { ok: true, value: this.state.tokenDecimals };
  }

  getBalance(account: string): Result<number> {
    const balance = (this.state.balances.get(account) || 0) + (this.state.lockedBalances.get(account) || 0);
    return { ok: true, value: balance };
  }

  getTotalSupply(): Result<number> {
    return { ok: true, value: this.state.totalSupply };
  }

  getTokenUri(): Result<string | null> {
    return { ok: true, value: this.state.tokenUri };
  }

  getLockedBalance(account: string): Result<number> {
    return { ok: true, value: this.state.lockedBalances.get(account) || 0 };
  }

  getLockPeriod(account: string): Result<number> {
    return { ok: true, value: this.state.lockPeriods.get(account) || 0 };
  }

  getProposal(proposalId: number): Proposal | null {
    return this.state.proposals.get(proposalId) || null;
  }

  setTokenUri(newUri: string | null): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.tokenUri = newUri;
    return { ok: true, value: true };
  }

  setMultisigThreshold(newThreshold: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newThreshold <= 0 || newThreshold > this.state.maxSigners) return { ok: false, value: ERR_INVALID_THRESHOLD };
    this.state.multisigThreshold = newThreshold;
    return { ok: true, value: true };
  }

  deposit(amount: number): Result<number> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    const current = this.state.balances.get(this.caller) || 0;
    this.state.balances.set(this.caller, current + amount);
    this.state.totalSupply += amount;
    this.ftBalances.set(this.caller, (this.ftBalances.get(this.caller) || 0) + amount);
    return { ok: true, value: amount };
  }

  withdraw(amount: number, recipient: string): Result<number> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (recipient === this.caller) return { ok: false, value: ERR_INVALID_RECIPIENT };
    const current = this.state.balances.get(this.caller) || 0;
    if (current < amount) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    this.state.balances.set(this.caller, current - amount);
    const recipBal = this.state.balances.get(recipient) || 0;
    this.state.balances.set(recipient, recipBal + amount);
    this.state.totalSupply -= amount;
    this.ftBalances.set(this.caller, (this.ftBalances.get(this.caller) || 0) - amount);
    return { ok: true, value: amount };
  }

  lockBalance(amount: number, period: number): Result<boolean> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (period <= 0 || period > 365) return { ok: false, value: ERR_INVALID_LOCK_PERIOD };
    const current = this.state.balances.get(this.caller) || 0;
    if (current < amount) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    if (this.state.lockPeriods.has(this.caller)) return { ok: false, value: ERR_ALREADY_LOCKED };
    this.state.balances.set(this.caller, current - amount);
    this.state.lockedBalances.set(this.caller, amount);
    this.state.lockPeriods.set(this.caller, this.blockHeight + period);
    return { ok: true, value: true };
  }

  unlockBalance(): Result<number> {
    const lockEnd = this.state.lockPeriods.get(this.caller) || 0;
    if (this.blockHeight <= lockEnd) return { ok: false, value: ERR_VAULT_LOCKED };
    const locked = this.state.lockedBalances.get(this.caller) || 0;
    this.state.lockedBalances.delete(this.caller);
    this.state.lockPeriods.delete(this.caller);
    const current = this.state.balances.get(this.caller) || 0;
    this.state.balances.set(this.caller, current + locked);
    return { ok: true, value: locked };
  }

  createWithdrawalProposal(proposalId: number, amount: number, recipient: string, expiry: number): Result<number> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (recipient === this.caller) return { ok: false, value: ERR_INVALID_RECIPIENT };
    if (expiry <= this.blockHeight) return { ok: false, value: ERR_SIGNATURE_EXPIRED };
    this.state.proposals.set(proposalId, { amount, recipient, expiry, signers: [] });
    return { ok: true, value: proposalId };
  }

  signProposal(proposalId: number): Result<boolean> {
    const proposal = this.state.proposals.get(proposalId);
    if (!proposal) return { ok: false, value: ERR_PROPOSAL_NOT_FOUND };
    if (this.blockHeight >= proposal.expiry) return { ok: false, value: ERR_SIGNATURE_EXPIRED };
    if (proposal.signers.includes(this.caller)) return { ok: false, value: ERR_INVALID_SIGNER };
    if (proposal.signers.length >= this.state.maxSigners) return { ok: false, value: ERR_MAX_SIGNERS_EXCEEDED };
    proposal.signers.push(this.caller);
    if (proposal.signers.length >= this.state.multisigThreshold) {
      const adminBal = this.state.balances.get(this.state.admin) || 0;
      if (adminBal < proposal.amount) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
      this.state.balances.set(this.state.admin, adminBal - proposal.amount);
      const recipBal = this.state.balances.get(proposal.recipient) || 0;
      this.state.balances.set(proposal.recipient, recipBal + proposal.amount);
      this.state.proposals.delete(proposalId);
      return { ok: true, value: true };
    }
    return { ok: true, value: false };
  }

  transfer(amount: number, sender: string, recipient: string, memo: Uint8Array | null): Result<boolean> {
    if (this.caller !== sender) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (recipient === sender) return { ok: false, value: ERR_INVALID_RECIPIENT };
    const senderBal = this.state.balances.get(sender) || 0;
    if (senderBal < amount) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };
    this.state.balances.set(sender, senderBal - amount);
    const recipBal = this.state.balances.get(recipient) || 0;
    this.state.balances.set(recipient, recipBal + amount);
    return { ok: true, value: true };
  }
}

describe("PensionVault", () => {
  let contract: PensionVaultMock;

  beforeEach(() => {
    contract = new PensionVaultMock();
    contract.reset();
  });

  it("gets name successfully", () => {
    const result = contract.getName();
    expect(result.ok).toBe(true);
    expect(result.value).toBe("PensionVault");
  });

  it("gets symbol successfully", () => {
    const result = contract.getSymbol();
    expect(result.ok).toBe(true);
    expect(result.value).toBe("PVT");
  });

  it("gets decimals successfully", () => {
    const result = contract.getDecimals();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(6);
  });

  it("deposits successfully", () => {
    const result = contract.deposit(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1000);
    const balance = contract.getBalance("ST1TEST");
    expect(balance.value).toBe(1000);
    expect(contract.state.totalSupply).toBe(1000);
  });

  it("rejects invalid deposit amount", () => {
    const result = contract.deposit(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AMOUNT);
  });

  it("withdraws successfully", () => {
    contract.deposit(1000);
    const result = contract.withdraw(500, "ST2RECIP");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(500);
    const senderBal = contract.getBalance("ST1TEST");
    expect(senderBal.value).toBe(500);
    const recipBal = contract.getBalance("ST2RECIP");
    expect(recipBal.value).toBe(500);
    expect(contract.state.totalSupply).toBe(500);
  });

  it("rejects withdraw with insufficient balance", () => {
    contract.deposit(1000);
    const result = contract.withdraw(2000, "ST2RECIP");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_BALANCE);
  });

  it("locks balance successfully", () => {
    contract.deposit(1000);
    const result = contract.lockBalance(500, 30);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const balance = contract.getBalance("ST1TEST");
    expect(balance.value).toBe(1000);
    const locked = contract.getLockedBalance("ST1TEST");
    expect(locked.value).toBe(500);
    const period = contract.getLockPeriod("ST1TEST");
    expect(period.value).toBe(30);
  });

  it("rejects lock when already locked", () => {
    contract.deposit(1000);
    contract.lockBalance(500, 30);
    const result = contract.lockBalance(200, 60);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_LOCKED);
  });

  it("unlocks balance successfully", () => {
    contract.deposit(1000);
    contract.lockBalance(500, 30);
    contract.blockHeight = 31;
    const result = contract.unlockBalance();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(500);
    const balance = contract.getBalance("ST1TEST");
    expect(balance.value).toBe(1000);
    const locked = contract.getLockedBalance("ST1TEST");
    expect(locked.value).toBe(0);
  });

  it("rejects unlock when vault locked", () => {
    contract.deposit(1000);
    contract.lockBalance(500, 30);
    contract.blockHeight = 29;
    const result = contract.unlockBalance();
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_VAULT_LOCKED);
  });

  it("creates proposal successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.createWithdrawalProposal(1, 1000, "ST2RECIP", 100);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    const proposal = contract.getProposal(1);
    expect(proposal?.amount).toBe(1000);
    expect(proposal?.recipient).toBe("ST2RECIP");
    expect(proposal?.expiry).toBe(100);
    expect(proposal?.signers.length).toBe(0);
  });

  it("signs and executes proposal successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.deposit(2000);
    contract.createWithdrawalProposal(1, 1000, "ST2RECIP", 100);
    contract.caller = "ST3SIGNER1";
    contract.signProposal(1);
    contract.caller = "ST4SIGNER2";
    const execResult = contract.signProposal(1);
    expect(execResult.ok).toBe(true);
    expect(execResult.value).toBe(true);
    const proposal = contract.getProposal(1);
    expect(proposal).toBeNull();
    const adminBal = contract.getBalance("ST1ADMIN");
    expect(adminBal.value).toBe(1000);
    const recipBal = contract.getBalance("ST2RECIP");
    expect(recipBal.value).toBe(1000);
  });

  it("rejects sign on expired proposal", () => {
    contract.caller = "ST1ADMIN";
    contract.createWithdrawalProposal(1, 1000, "ST2RECIP", 50);
    contract.blockHeight = 51;
    contract.caller = "ST3SIGNER1";
    const result = contract.signProposal(1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SIGNATURE_EXPIRED);
  });

  it("transfers successfully", () => {
    contract.deposit(1000);
    const result = contract.transfer(500, "ST1TEST", "ST2RECIP", null);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const senderBal = contract.getBalance("ST1TEST");
    expect(senderBal.value).toBe(500);
    const recipBal = contract.getBalance("ST2RECIP");
    expect(recipBal.value).toBe(500);
  });

  it("rejects transfer from unauthorized", () => {
    contract.deposit(1000);
    contract.caller = "ST5UNAUTH";
    const result = contract.transfer(500, "ST1TEST", "ST2RECIP", null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });
});