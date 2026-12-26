import type { CourtCase } from "../data/cases-repo.js";
import { diffDaysFromToday } from "../data/cases-repo.js";
import { esc } from "../ui/dom-utils.js";

const COMPACT_LS_KEY = "vcp_court_compact_mode_v3";

export function isCourtCompactMode(): boolean {
  try { return localStorage.getItem(COMPACT_LS_KEY) === "1"; } catch { return false; }
}

export function toggleCourtCompactMode(): boolean {
  const next = !isCourtCompactMode();
  try { localStorage.setItem(COMPACT_LS_KEY, next ? "1" : "0"); } catch { /* ignore */ }
  document.getElementById("courtCasesWorkspace")?.classList.toggle("vcp-court-compact", next);
  return next;
}

export function injectLawFirmProCss(): void {
  const _ex = document.getElementById("vcp-law-firm-pro-v3-css"); if (_ex) { document.head.appendChild(_ex); ensureLawFirmV302PolishCss(); return; }
  const st = document.createElement("style");
  st.id = "vcp-law-firm-pro-v3-css";
  st.textContent = `
#courtCasesWorkspace { background: #09101d !important; font-variant-numeric: tabular-nums !important; }
#courtCasesWorkspace .cases-os-header { background: rgba(11,18,32,.96) !important; border-bottom: 1px solid rgba(212,175,55,.18) !important; padding: 8px 12px !important; min-height: 52px !important; align-items: center !important; }
#courtCasesWorkspace .cos-back-btn, #courtCasesWorkspace #cosVaultLockBtn, #courtCasesWorkspace #cosNewBtn { height: 34px !important; min-height: 34px !important; max-height: 34px !important; border-radius: 10px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; box-sizing: border-box !important; }
#courtCasesWorkspace #cosVaultLockBtn { width: 36px !important; padding: 0 !important; border: 1px solid rgba(212,175,55,.45) !important; background: rgba(212,175,55,.12) !important; color: #f5c542 !important; }
#courtCasesWorkspace #cosNewBtn { padding: 0 12px !important; font-size: .8rem !important; font-weight: 700 !important; background: linear-gradient(135deg,#10b981,#059669) !important; border: 1px solid rgba(52,211,153,.45) !important; }
#courtCasesWorkspace .lf-hearing-strip { display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 8px !important; padding: 7px 10px !important; margin: 0 0 8px 0 !important; border-radius: 11px !important; background: linear-gradient(90deg,rgba(20,32,56,.95),rgba(15,23,42,.95)) !important; border: 1px solid rgba(212,175,55,.28) !important; font-size: .75rem !important; color: #e2e8f0 !important; }
#courtCasesWorkspace .lf-hearing-left { display: flex !important; align-items: center !important; gap: 6px !important; min-width: 0 !important; flex: 1 !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; cursor: pointer !important; }
#courtCasesWorkspace .lf-compact-btn { flex: 0 0 auto !important; height: 26px !important; padding: 0 9px !important; border-radius: 999px !important; border: 1px solid rgba(212,175,55,.45) !important; background: rgba(212,175,55,.14) !important; color: #f5c542 !important; font-size: .7rem !important; font-weight: 700 !important; cursor: pointer !important; }
#courtCasesWorkspace .lf-kpi-row3 { display: grid !important; grid-template-columns: repeat(3,minmax(0,1fr)) !important; gap: 7px !important; margin-bottom: 7px !important; }
#courtCasesWorkspace .lf-kpi-pill { background: #111a2e !important; border: 1px solid rgba(148,163,184,.18) !important; border-radius: 12px !important; padding: 8px 10px !important; min-height: 54px !important; display: flex !important; flex-direction: column !important; justify-content: center !important; cursor: pointer !important; }
#courtCasesWorkspace .lf-kpi-pill.is-sel { border-color: rgba(212,175,55,.65) !important; box-shadow: inset 0 0 0 1px rgba(212,175,55,.25) !important; }
#courtCasesWorkspace .lf-kpi-lbl { font-size: .68rem !important; color: #94a3b8 !important; font-weight: 600 !important; margin-bottom: 2px !important; white-space: nowrap !important; }
#courtCasesWorkspace .lf-kpi-num { font-size: 1.15rem !important; font-weight: 800 !important; color: #f8fafc !important; line-height: 1.15 !important; }
#courtCasesWorkspace .lf-kpi-row2 { display: grid !important; grid-template-columns: repeat(2,minmax(0,1fr)) !important; gap: 7px !important; margin-bottom: 8px !important; }
#courtCasesWorkspace .lf-hero-card { background: #111a2e !important; border: 1px solid rgba(148,163,184,.2) !important; border-radius: 12px !important; padding: 10px 11px !important; min-height: 76px !important; display: flex !important; flex-direction: column !important; justify-content: space-between !important; cursor: pointer !important; }
#courtCasesWorkspace .lf-hero-amt { font-size: 1.14rem !important; font-weight: 800 !important; letter-spacing: -.01em !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }
#courtCasesWorkspace .lf-prog-track { height: 5px !important; border-radius: 99px !important; background: rgba(148,163,184,.18) !important; overflow: hidden !important; margin-top: 5px !important; }
#courtCasesWorkspace .lf-prog-fill { height: 100% !important; background: linear-gradient(90deg,#10b981,#34d399) !important; border-radius: 99px !important; }
#courtCasesWorkspace .cases-action-row { display: grid !important; grid-template-columns: repeat(3,minmax(0,1fr)) !important; gap: 7px !important; margin: 8px 0 !important; padding: 0 !important; }
#courtCasesWorkspace .cases-action-row > button { flex: none !important; width: 100% !important; min-width: 0 !important; height: 38px !important; min-height: 38px !important; padding: 0 6px !important; border-radius: 10px !important; font-size: .74rem !important; font-weight: 700 !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 4px !important; background: #111a2e !important; border: 1px solid rgba(148,163,184,.22) !important; color: #e2e8f0 !important; }
#courtCasesWorkspace .cases-action-row > button#ccFiles { background: linear-gradient(135deg,rgba(16,185,129,.22),rgba(5,150,105,.14)) !important; border-color: rgba(52,211,153,.4) !important; color: #6ee7b7 !important; }
#courtCasesWorkspace .cases-action-row > button#ccProHubBtn { background: rgba(212,175,55,.12) !important; border-color: rgba(212,175,55,.42) !important; color: #f5c542 !important; }
#courtCasesWorkspace .lf-card-qbar { display: grid !important; grid-template-columns: repeat(4,minmax(0,1fr)) !important; gap: 5px !important; margin-top: 8px !important; padding-top: 8px !important; border-top: 1px solid rgba(148,163,184,.12) !important; }
#courtCasesWorkspace .lf-card-qbtn { height: 30px !important; padding: 0 4px !important; border-radius: 8px !important; border: 1px solid rgba(148,163,184,.2) !important; background: rgba(15,23,42,.85) !important; color: #cbd5e1 !important; font-size: .68rem !important; font-weight: 700 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 3px !important; white-space: nowrap !important; cursor: pointer !important; }
#courtCasesWorkspace.vcp-court-compact .lf-collapsible-dash { display: none !important; }
`;
  document.head.appendChild(st);
  ensureLawFirmV302PolishCss();
}

export function renderNextHearingStripHtml(cases: CourtCase[]): string {
  const upcoming = cases
    .filter((c) => !c.duplicateOf && !c.userClosed && c.status !== "closed")
    .map((c) => ({ c, d: c.nextHearingDate ? diffDaysFromToday(c.nextHearingDate) : null }))
    .filter((x) => x.d !== null && x.d >= 0)
    .sort((a, b) => (a.d! - b.d!));
  let summary = "आगामी सुनावणी तारीख नोंदवलेली नाही";
  if (upcoming.length) {
    const minD = upcoming[0].d!;
    const iso = upcoming[0].c.nextHearingDate || "";
    const parts = iso.split("-");
    const ddmmyyyy = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
    const sameDayCount = upcoming.filter((x) => x.d === minD).length;
    const dayTxt = minD === 0 ? "आजच!" : minD === 1 ? "उद्या" : `${minD} दिवस बाकी`;
    summary = `पुढची सुनावणी: <b>${esc(ddmmyyyy)}</b> • <span style="color:#f5c542">${dayTxt}</span> (${sameDayCount} केसेस)`;
  }
  const compact = isCourtCompactMode();
  return `<div class="lf-hearing-strip"><div class="lf-hearing-left" id="lfNextHearingTap" title="पुढील सुनावणी यादी पहा"><span>📅</span><span>${summary}</span></div><button type="button" class="lf-compact-btn" id="lfCompactToggleBtn">${compact ? "▴ पूर्ण" : "▾ संक्षिप्त"}</button></div>`;
}

export function renderExecutiveKpiGridHtml(opts: { totalCount: number; activeCount: number; closedAccountsCount: number; claimText: string; recoveredText: string; claimPaise: bigint; recoveredPaise: bigint; activeFilter: string; }): string {
  const pct = opts.claimPaise > 0n ? Math.min(100, Math.round(Number((opts.recoveredPaise * 100n) / opts.claimPaise))) : 0;
  const sel = (f: string) => (opts.activeFilter === f ? " is-sel" : "");
  return `
    <div class="lf-kpi-row3">
      <div class="lf-kpi-pill${sel("all")}" data-cf="all"><div class="lf-kpi-lbl">⚖️ डॅशबोर्ड</div><div class="lf-kpi-num">${opts.totalCount}</div></div>
      <div class="lf-kpi-pill${sel("active")}" data-cf="active"><div class="lf-kpi-lbl">🟢 चालू केसेस</div><div class="lf-kpi-num" style="color:#34d399">${opts.activeCount}</div></div>
      <div class="lf-kpi-pill${sel("userClosed")}" data-cf="userClosed" id="ccClosedAccountsTile"><div class="lf-kpi-lbl">🔒 बंद खाते</div><div class="lf-kpi-num" style="color:#f5c542">${opts.closedAccountsCount}</div></div>
    </div>
    <div class="lf-kpi-row2">
      <div class="lf-hero-card${sel("claim")}" data-cf="claim"><div class="lf-kpi-lbl">⚖️ एकूण दावा रक्कम</div><div class="lf-hero-amt" style="color:#f8fafc">${esc(opts.claimText)}</div><div style="font-size:.66rem;color:#64748b;margin-top:3px">सर्व केसेस (सक्रिय + डिक्री + बंद)</div></div>
      <div class="lf-hero-card${sel("recovered")}" data-cf="recovered"><div style="display:flex;justify-content:space-between;align-items:center"><span class="lf-kpi-lbl" style="margin:0">💰 एकूण वसुली</span><span style="font-size:.66rem;color:#34d399;font-weight:700">${pct}% वसूल</span></div><div class="lf-hero-amt" style="color:#34d399">${esc(opts.recoveredText)}</div><div class="lf-prog-track"><div class="lf-prog-fill" style="width:${pct}%"></div></div></div>
    </div>`;
}

export function renderCaseCardQuickActionsHtml(c: CourtCase): string {
  const advMob = String(c.advocateMobile || "").replace(/\D/g, "");
  return `<div class="lf-card-qbar" data-stop-open="1"><button type="button" class="lf-card-qbtn" data-stop-open="1" data-lf-qact="date" data-lf-cid="${esc(c.id)}">📅 तारीख</button><button type="button" class="lf-card-qbtn" data-stop-open="1" data-lf-qact="vasuli" data-lf-cid="${esc(c.id)}" style="color:#6ee7b7;border-color:rgba(52,211,153,.3)">💰 वसुली</button><button type="button" class="lf-card-qbtn" data-stop-open="1" data-lf-qact="decree" data-lf-cid="${esc(c.id)}" style="color:#fcd34d;border-color:rgba(251,191,36,.3)">⚖️ व्याज</button><button type="button" class="lf-card-qbtn" data-stop-open="1" data-lf-qact="adv" data-lf-cid="${esc(c.id)}" data-lf-mob="${esc(advMob)}" style="color:#93c5fd;border-color:rgba(96,165,250,.3)">📞 वकील</button></div>`;
}


function ensureLawFirmV302PolishCss(): void {
  const id = 'vcp-lf-v302-css';
  let st = document.getElementById(id) as HTMLStyleElement | null;
  if (!st) {
    st = document.createElement('style');
    st.id = id;
    st.textContent = `
      #courtCasesWorkspace .lf-hearing-strip {
        padding: 8px 11px !important;
        min-height: 44px !important;
      }
      #courtCasesWorkspace button.lf-compact-btn,
      .lf-compact-btn {
        min-height: 28px !important;
        height: 28px !important;
        max-height: 28px !important;
        width: auto !important;
        min-width: 0 !important;
        aspect-ratio: auto !important;
        padding: 0 11px !important;
        border-radius: 999px !important;
        line-height: 1 !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 4px !important;
        font-size: 0.70rem !important;
        font-weight: 700 !important;
        white-space: nowrap !important;
        flex-shrink: 0 !important;
      }
      #courtCasesWorkspace .cases-action-row {
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
        gap: 7px !important;
        margin: 0 0 8px 0 !important;
        padding: 0 !important;
      }
      #courtCasesWorkspace .cases-action-row > button {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        flex: none !important;
        height: 36px !important;
        min-height: 36px !important;
        max-height: 36px !important;
        padding: 0 6px !important;
        font-size: 0.72rem !important;
        font-weight: 700 !important;
        border-radius: 10px !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 4px !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }
    `;
  }
  document.head.appendChild(st);
}
