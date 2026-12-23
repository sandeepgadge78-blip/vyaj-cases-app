let state = {
    user: null,
    profile: { bizName: "Vyaj Cases Pro" },
    borrowers: [],
    ui: { hideAmounts: false }
};
export function getState() {
    return state;
}
export function setState(patch) {
    state = { ...state, ...patch };
    return state;
}
export function isDemoSandboxActive() {
    return false;
}
export function assertNotDemoSandbox(_label) {
}
