import type { Borrower } from "../types/domain.js";

export interface CasesAppState {
  user: { uid: string; email?: string | null; displayName?: string | null } | null;
  profile: { bizName: string; name?: string };
  borrowers: Borrower[];
  ui: { hideAmounts: boolean };
}

let state: CasesAppState = {
  user: null,
  profile: { bizName: "Vyaj Cases Pro" },
  borrowers: [],
  ui: { hideAmounts: false }
};

export function getState(): CasesAppState {
  return state;
}

export function setState(patch: Partial<CasesAppState>): CasesAppState {
  state = { ...state, ...patch };
  return state;
}

export function isDemoSandboxActive(): boolean {
  return false;
}

export function assertNotDemoSandbox(_label?: string): void {
  // Independent production app
}
