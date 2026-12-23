// Core Domain & Self-Healing TypeScript Contracts for Vyaj Hishob Vahi Enterprise 360

export type Paise = bigint;
export type Ym = string;      // YYYY-MM
export type IsoDate = string; // YYYY-MM-DD
export type TxId = string;

export type RatePeriod = "monthly" | "daily" | "yearly";
export type InterestType = "reducing" | "flat";
export type LedgerStatus = "pending" | "paid" | "partial" | "closed";
export type OperatingModeId = "simple" | "pro" | "enterprise360";

export interface TermEntry {
  effectiveYm: Ym;
  principal?: number;
  flatPrincipal?: number;
  rate?: number;
  ratePeriod?: RatePeriod | string;
  interestType?: InterestType | string;
  fixedInterest?: number;
  updatedAt?: string;
}

export interface InterestLockEntry {
  interestPaise?: string | number;
  interest?: number;
  lockedAt?: string;
  waivers?: Array<{ id: string; amountPaise: string; at: string; reason: string }>;
}

export interface CompoundHistoryEntry {
  ym: Ym;
  date?: string;
  addedInterest?: number;
  addedInterestPaise?: string;
}

export interface CompoundConfig {
  enabled?: boolean;
  lastCompoundedYm?: Ym;
  history?: CompoundHistoryEntry[];
}

export interface WalletTransaction {
  id: string;
  type: "credit" | "apply";
  amountPaise: string;
  amount: number;
  ym: Ym;
  date: IsoDate;
  note?: string;
  ts: string;
}

export interface AdvanceWallet {
  balance?: number;
  balancePaise?: string;
  updatedAt?: string;
  transactions?: WalletTransaction[];
}

export interface ExtraEntry {
  amount?: number;
  kind?: string;
  note?: string;
  date?: string;
  ts?: string;
}

export interface PaymentHistoryEntry {
  id?: string;
  txId?: TxId;
  ym?: Ym;
  amount?: number;
  mode?: string;
  date?: string;
  ts?: string;
  recordedAt?: unknown;
  isReversed?: boolean;
  type?: string;
}

export interface PrincipalEventItem {
  kind: "add" | "reduce" | "compound";
  amountPaise: bigint;
  amount: number;
  date: string;
  note: string;
}

export interface Borrower {
  id?: string;
  name?: string;
  mobile?: string;
  jobType?: string;
  guarantor?: string;
  extraGuarantors?: string;
  note?: string;
  principal?: number;
  originalPrincipal?: number;
  v17OpeningPrincipal?: number;
  rate?: number;
  ratePeriod?: RatePeriod | string;
  interestType?: InterestType | string;
  fixedMonthlyInterest?: number;
  fixedInterest?: number;
  lateFeePerDay?: number;
  lateFee?: number;
  interestDay?: number;
  startYm?: Ym;
  loanDate?: IsoDate;
  accountStatus?: "active" | "closed" | string;
  isDeleted?: boolean;
  docVersion?: number;
  updatedAt?: string;
  settlement?: { date?: string; closedAt?: string; note?: string };
  paidMonths?: Record<Ym, boolean | { fromCompound?: boolean; fromExtra?: string; amount?: number; date?: string; mode?: string }>;
  partialPayments?: Record<Ym, number>;
  customPastDues?: Record<Ym, number>;
  customCashPaid?: Record<Ym, number>;
  manualDueCollected?: Record<Ym, number>;
  extraOut?: Record<Ym, ExtraEntry[]>;
  extraIn?: Record<Ym, ExtraEntry[]>;
  extraPrincipals?: Array<{ date?: string; ym?: Ym; amount?: number; isCompound?: boolean; note?: string }>;
  principalReductions?: Array<{ date?: string; ym?: Ym; amount?: number; note?: string }>;
  principalHistory?: Array<{ ym?: Ym; date?: string; ts?: string; type?: string; delta?: number; amount?: number; isCompound?: boolean; note?: string }>;
  paymentHistory?: PaymentHistoryEntry[];
  paymentIds?: Record<string, boolean>;
  processedTxIds?: string[];
  v16Terms?: TermEntry[];
  v16TermDefaults?: {
    principal?: number;
    rate?: number;
    interestType?: string;
    ratePeriod?: string;
    fixedMonthlyInterest?: number;
  };
  v16InterestLocks?: Record<Ym, number | InterestLockEntry>;
  v18Compound?: CompoundConfig;
  v16AdvanceWallet?: AdvanceWallet;
  promiseDate1?: string;
  promiseDate2?: string;
  promiseDate3?: string;
  promiseList?: Array<{ id?: string; date?: string; amount?: number; note?: string; status?: string }>;
  [key: string]: unknown;
}

export interface UdhaariPayment {
  id?: string;
  txId?: TxId;
  amount?: number;
  ym?: Ym;
  date?: string;
  ts?: string;
  mode?: string;
  isReversed?: boolean;
}

export interface UdhaariRecord {
  id?: string;
  name?: string;
  mobile?: string;
  amount?: number;
  originalAmount?: number;
  paidAmount?: number;
  givenDate?: string;
  givenYm?: Ym;
  status?: string;
  note?: string;
  convertedToBorrowerId?: string;
  isDeleted?: boolean;
  payments?: UdhaariPayment[];
  additions?: Array<{ amount?: number; date?: string; ym?: Ym; ts?: string }>;
  [key: string]: unknown;
}

export interface PastPendingMonth {
  ym: Ym;
  remainingPaise: bigint;
  remaining: number;
  isManual: boolean;
  hasManual?: boolean;
}

export interface LedgerResult {
  ym: Ym;
  isClosed: boolean;
  status: LedgerStatus;
  statusLabel: string;
  principalPaise: bigint;
  principal: number;
  openingPrincipalPaise: bigint;
  effectivePrincipalPaise: bigint;
  effectivePrincipal: number;
  effectiveRate: number;
  isFixedInterest: boolean;
  fixedInterestPaise: bigint;
  fixedInterest: number;
  monthlyInterestPaise: bigint;
  monthlyInterest: number;
  paidThisMonthPaise: bigint;
  paidThisMonth: number;
  collectedInMonthPaise: bigint;
  collectedInMonth: number;
  remainingThisMonthPaise: bigint;
  remainingThisMonth: number;
  pastDuePaise: bigint;
  pastDue: number;
  lateDays: number;
  lateFeePaise: bigint;
  lateFee: number;
  totalPayablePaise: bigint;
  totalPayable: number;
  walletBalancePaise: bigint;
  walletBalance: number;
  pastPendingMonths: PastPendingMonth[];
  pastBreakdownText: string;
  extraOutList: ExtraEntry[];
  extraInList: ExtraEntry[];
  principalEvents: {
    addedPaise: bigint;
    reducedPaise: bigint;
    compoundedPaise: bigint;
    added: number;
    reduced: number;
    compounded: number;
    items: PrincipalEventItem[];
  };
  isLocked: boolean;
  ratePeriod: string;
  interestType: string;
}

export interface AppUser {
  uid: string;
  email: string;
}

export interface AppUiState {
  hideAmounts: boolean;
  theme: string;
  isOnline: boolean;
  syncStatus: string;
  pendingOfflineCount: number;
  syncError?: string;
}

export interface AppFilters {
  search: string;
  account: "active" | "closed" | string;
  job: "all" | "govt" | "private" | "business" | string;
  status: "all" | "paid" | "partial" | "pending" | string;
}

export interface AppState {
  user: AppUser | null;
  activeYm: Ym;
  borrowers: Borrower[];
  udhaari: UdhaariRecord[];
  cashbook: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
  profile: {
    bizName?: string;
    ownerName?: string;
    upiId?: string;
    selfWaNumber?: string;
    webhookUrl?: string;
    [key: string]: any;
  };
  settings: { autoLockMs: number; defaultRate: number; [key: string]: unknown };
  filters: AppFilters;
  ui: AppUiState;
}

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitSnapshot {
  name: string;
  state: CircuitState;
  failures: number;
  successes: number;
  lastError: string;
  openedAt: number;
  nextTryAt: number;
}

export interface SelfHealingActionRecord {
  id: string;
  ts: number;
  istTime: string;
  layer: "engine" | "ui" | "network" | "storage" | "feature" | "sync";
  action: string;
  outcome: "recovered" | "fallback" | "quarantined" | "escalated";
  detail: string;
}
