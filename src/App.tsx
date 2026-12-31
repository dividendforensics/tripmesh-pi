import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Compass,
  Cpu,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Wallet
} from "lucide-react";
import {
  evaluateMerchantCharge,
  formatPi,
  issueConsentCard,
  optimizeItinerary,
  piToMicroPi,
  PrivateSlyData,
  PublicConsentCard,
  SEOUL_CATALOG,
  verifySlyCommitment
} from "./core/trip-engine";
import { authenticateWithPi, detectPiBrowser, executePiPayment, PiUser } from "./core/pi-sdk";
import {
  isAudioMuted,
  playDisputeAlert,
  playPaymentApproved,
  playReceiptVerified,
  setAudioMuted
} from "./core/audio";

type TabKey = "plan" | "checkout" | "privacy" | "proof";

export default function App() {
  const isLivePiBrowser = useMemo(() => detectPiBrowser(), []);
  const [tab, setTab] = useState<TabKey>("plan");
  const [user, setUser] = useState<PiUser | null>(null);
  const [muted, setMuted] = useState(isAudioMuted());
  const [notice, setNotice] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const paymentBusy = useRef(false);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<AbortController | null>(null);
  const startPayment = () => {
    paymentBusy.current = true;
    setNotice(null);
    setPayStep(null);
    setBusy(true);
    cancel.current = new AbortController();
    return cancel.current.signal;
  };
  const endPayment = () => {
    paymentBusy.current = false;
    setBusy(false);
    cancel.current = null;
  };
  const [payStep, setPayStep] = useState<{ step: string; detail: string } | null>(null);

  const [budgetPi, setBudgetPi] = useState(18);
  const [maxMinutes, setMaxMinutes] = useState(240);
  const [requiredTag, setRequiredTag] = useState("");
  const [dietaryNote, setDietaryNote] = useState("Peanut allergy + vegetarian preference");
  const [mobilityNote, setMobilityNote] = useState("Step-free access preferred");

  const [consentCard, setConsentCard] = useState<PublicConsentCard | null>(null);
  const [spentMicroPi, setSpentMicroPi] = useState(0);
  const [verifyMsg, setVerifyMsg] = useState<{ valid: boolean; text: string } | null>(null);

  const slyData: PrivateSlyData = useMemo(
    () => ({
      maxBudgetMicroPi: piToMicroPi(budgetPi),
      dietaryNote,
      mobilityNote,
      seatPreference: "Quiet window seat"
    }),
    [budgetPi, dietaryNote, mobilityNote]
  );

  const plan = useMemo(
    () => optimizeItinerary(SEOUL_CATALOG, piToMicroPi(budgetPi), maxMinutes, requiredTag || undefined),
    [budgetPi, maxMinutes, requiredTag]
  );

  useEffect(() => {
    let current = true;
    setConsentCard(null);
    setVerifyMsg(null);
    issueConsentCard({
      cardId: "tmc-seoul-2027",
      travelerHandle: user?.username || "@seoul_traveler",
      merchantHandle: "@harbor_stay",
      approvedCapMicroPi: piToMicroPi(budgetPi),
      selectedStopIds: plan.stops.map((s) => s.id),
      slyData
    }).then((card) => {
      if (!current) return;
      setConsentCard(card);
      setVerifyMsg(null);
    }).catch(() => {
      if (current) setNotice({kind:"err",text:"Unable to build the local simulation card."});
    });
    return () => { current = false; };
  }, [plan, budgetPi, slyData, user]);

  const toggleMute = () => {
    const n = !muted;
    setMuted(n);
    setAudioMuted(n);
  };

  const handleSignIn = async () => {
    try {
      const signed = await authenticateWithPi(true);
      setUser(signed);
      setNotice({ kind: "ok", text: "Local demo profile ready. No Pi account connected." });
    } catch (err) {
      setPayStep(null);
      setNotice({kind:"err",text:err instanceof Error ? err.message : "Demo profile unavailable."});
    }
  };

  const handlePayPlan = async () => {
    if (paymentBusy.current) return;
    const signal = startPayment();
    try {
      if (!consentCard || plan.totalCostMicroPi <= 0 ||
          consentCard.approvedCapMicroPi !== slyData.maxBudgetMicroPi ||
          consentCard.selectedStopIds.join(",") !== plan.stops.map(s=>s.id).join(",") ||
          !(await verifySlyCommitment(slyData,consentCard)).valid) {
        setNotice({kind:"err",text:"A current, valid plan and consent card are required."});
        return;
      }
      const check = evaluateMerchantCharge(consentCard, spentMicroPi, plan.totalCostMicroPi);
      if (!check.allowed) {
        playDisputeAlert();
        setNotice({ kind: "err", text: check.reason });
        return;
      }
      if (!user) {
        const signed = await authenticateWithPi(true);
        setUser(signed);
      }
      const res = await executePiPayment(
        {
          amountPi: plan.totalCostMicroPi / 1_000_000,
          expectedMicroPi: plan.totalCostMicroPi,
          memo: `TripMesh Pi: ${plan.stops.length} curated stops`,
          metadata: { cardId: consentCard.cardId, slyCommitmentHash: consentCard.slyCommitmentHash },
          signal, sandbox: true
        },
        { onStep: (step, detail) => setPayStep({ step, detail }) }
      );
      setSpentMicroPi((prev) => prev + plan.totalCostMicroPi);
      playPaymentApproved();
      setNotice({ kind: "ok", text: `Simulated ${formatPi(plan.totalCostMicroPi)} π within Consent Card cap (${res.txid.slice(0, 14)}…).` });
    } catch (err) {
      setPayStep(null);
      setNotice({kind:"err",text:err instanceof Error ? err.message : "Payment failed."});
    } finally {
      endPayment();
    }
  };

  const handleOverCapAttack = () => {
    if (!consentCard) return;
    const attackAmt = consentCard.approvedCapMicroPi - spentMicroPi + piToMicroPi(15);
    const check = evaluateMerchantCharge(consentCard, spentMicroPi, attackAmt);
    playDisputeAlert();
    setNotice({ kind: "err", text: `BLOCKED · ${check.reason}` });
  };

  const handleVerifyPrivacy = async (tamper: boolean) => {
    if (!consentCard) return;
    const probe = tamper ? { ...slyData, dietaryNote: "No restrictions (tampered!)" } : slyData;
    const res = await verifySlyCommitment(probe, consentCard);
    setVerifyMsg({ valid: res.valid, text: res.reason });
    if (res.valid) playReceiptVerified();
    else playDisputeAlert();
  };

  const handleRecover = () => {
    setPayStep(null);
    setNotice({kind:"err",text:"Incomplete simulation. No transaction recorded."});
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img src="./assets/tripmesh-emblem.png" alt="TripMesh Pi emblem" />
          <div>
            <div className="brand-name">TripMesh Pi</div>
            <div className="brand-sub">Privacy-First Travel Concierge</div>
          </div>
        </div>
        <div className="topbar-actions">
          <span className={`mode-pill ${isLivePiBrowser ? "live" : "sim"}`}>
            <Sparkles size={12} /> {isLivePiBrowser ? "PI BROWSER · PAYMENTS OFF" : "SIMULATION · NO REAL PI"}
          </span>
          <button className="btn btn-sm" onClick={toggleMute} aria-label="Toggle audio">
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button className="btn btn-primary btn-sm" onClick={handleSignIn} disabled={busy}>
            <Wallet size={15} /> {user ? user.username : "Use demo profile"}
          </button>
        </div>
      </header>

      <section className="hero" style={{ backgroundImage: `url('./assets/tripmesh-hero.png')` }}>
        <div className="hero-content">
          <div className="hero-eyebrow"><ShieldCheck size={14} /> OFF-CHAIN SLY_DATA · EXACT DP OPTIMIZER</div>
          <h1>Curate Your Trip. Keep <span>Private Data</span> Off-Chain.</h1>
          <p>
            Branch-and-bound optimal Seoul day-trip planning under hard Pi budget and time caps,
            with local Consent Cards and per-card HMAC checks in an offline simulation.
          </p>
          <div className="hero-stats">
            <div className="stat-chip">Stops Selected: <strong>{plan.stops.length}</strong></div>
            <div className="stat-chip">Optimal Joy: <strong>{plan.totalJoy} pts</strong></div>
            <div className="stat-chip">Z3 Proofs: <strong>MODEL ONLY</strong></div>
          </div>
        </div>
      </section>

      <nav className="tabs">
        <button className={`tab-btn ${tab === "plan" ? "active" : ""}`} onClick={() => setTab("plan")}><Compass size={16} /> Plan & Optimize</button>
        <button className={`tab-btn ${tab === "checkout" ? "active" : ""}`} onClick={() => setTab("checkout")}><Wallet size={16} /> Consent Checkout</button>
        <button className={`tab-btn ${tab === "privacy" ? "active" : ""}`} onClick={() => setTab("privacy")}><Lock size={16} /> Privacy Proof</button>
        <button className={`tab-btn ${tab === "proof" ? "active" : ""}`} onClick={() => setTab("proof")}><Cpu size={16} /> Z3 & Pi Spec</button>
      </nav>

      {notice && (
        <div className={`banner ${notice.kind}`}>
          {notice.kind === "ok" ? <CheckCircle2 size={17} /> : <ShieldAlert size={17} />}
          <span>{notice.text}</span>
        </div>
      )}
      {busy && cancel.current && (
        <button className="btn btn-danger" onClick={() => cancel.current?.abort()}>Cancel simulation</button>
      )}
      {payStep && (
        <div className="stepper"><strong style={{ color: "var(--cream)" }}>Simulation · {payStep.step}:</strong> <span className="mono">{payStep.detail}</span></div>
      )}

      {tab === "plan" && (
        <div className="grid-2">
          <div className="card accent-edge">
            <div className="card-header">
              <div>
                <h2>Optimal Seoul Itinerary</h2>
                <div className="muted">Exact integer micro-Pi optimization maximizing joy under hard budget and time limits.</div>
              </div>
              <span className="badge mint">{formatPi(plan.totalCostMicroPi)} π · {plan.totalMinutes}m</span>
            </div>
            <div className="list">
              {plan.stops.length === 0 ? (
                <div className="muted">Increase budget or time to fit stops.</div>
              ) : (
                plan.stops.map((s) => (
                  <div key={s.id} className="row-card good">
                    <div>
                      <strong>{s.name}</strong>
                      <div className="muted">{s.district} · {s.minutes} min · Joy +{s.joyScore}</div>
                    </div>
                    <span className="badge cream">{formatPi(s.costMicroPi)} π</span>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="card">
            <h2 style={{ marginBottom: 12 }}>Constraints & Private Notes</h2>
            <div className="field">
              <label>Max Pi Budget: {budgetPi.toFixed(1)} π</label>
              <input disabled={busy} type="range" min="5" max="40" step="0.5" value={budgetPi} onChange={(e) => setBudgetPi(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Max Trip Time: {maxMinutes} minutes</label>
              <input disabled={busy} type="range" min="60" max="420" step="15" value={maxMinutes} onChange={(e) => setMaxMinutes(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Accessibility / Filter Tag</label>
              <select disabled={busy} value={requiredTag} onChange={(e) => setRequiredTag(e.target.value)}>
                <option value="">All stops</option>
                <option value="step-free">Step-free accessible</option>
                <option value="indoor">Indoor only</option>
                <option value="scenic">Scenic views</option>
              </select>
            </div>
            <div className="field">
              <label>Private Off-Chain Dietary Note (Never Sent to Merchants)</label>
              <input disabled={busy} value={dietaryNote} onChange={(e) => setDietaryNote(e.target.value)} />
            </div>
            <div className="field">
              <label>Private Mobility Note</label>
              <input disabled={busy} value={mobilityNote} onChange={(e) => setMobilityNote(e.target.value)} />
            </div>
          </div>
        </div>
      )}

      {tab === "checkout" && (
        <div className="grid-2">
          <div className="card accent-edge">
            <div className="card-header">
              <div>
                <h2>Consent-Gated Pi Checkout</h2>
                <div className="muted">The simulator checks each amount against the remaining local cap.</div>
              </div>
              <span className="badge cream">Cap {consentCard ? formatPi(consentCard.approvedCapMicroPi) : "0.00"} π</span>
            </div>
            <div className="hero-stats" style={{ marginBottom: 16 }}>
              <div className="stat-chip">Trip Total: <strong>{formatPi(plan.totalCostMicroPi)} π</strong></div>
              <div className="stat-chip">Already Spent: <strong>{formatPi(spentMicroPi)} π</strong></div>
              <div className="stat-chip">Remaining Cap: <strong>{consentCard ? formatPi(Math.max(0, consentCard.approvedCapMicroPi - spentMicroPi)) : "0.00"} π</strong></div>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="btn btn-primary" onClick={handlePayPlan} disabled={busy || isLivePiBrowser || !consentCard || plan.totalCostMicroPi <= 0}><Wallet size={15} /> Simulate trip payment ({formatPi(plan.totalCostMicroPi)} π)</button>
              <button className="btn btn-danger" onClick={handleOverCapAttack} disabled={busy}><ShieldAlert size={15} /> Simulate Over-Cap Attack (+15 π)</button>
            </div>
          </div>
          <div className="card">
            <h2 style={{ marginBottom: 10 }}>Public Consent Card (Merchant View)</h2>
            <pre className="hash-box" style={{ maxHeight: 300, overflow: "auto", color: "#e5ece8" }}>
              {consentCard ? JSON.stringify(consentCard, null, 2) : "Loading…"}
            </pre>
          </div>
        </div>
      )}

      {tab === "privacy" && (
        <div className="grid-2">
          <div className="card accent-edge">
            <h2 style={{ marginBottom: 8 }}>Local HMAC-SHA-256 <code>sly_data</code> check</h2>
            <div className="muted" style={{ marginBottom: 12 }}>
              Your dietary allergies and mobility notes never appear in the public Consent Card — this checksum stays in the local preview. It cannot authorize a payment.
            </div>
            <div className="hash-box" style={{ marginBottom: 14 }}>{consentCard?.slyCommitmentHash}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
              <button className="btn btn-mint" onClick={() => handleVerifyPrivacy(false)}><ShieldCheck size={15} /> Verify Commitment</button>
              <button className="btn btn-danger" onClick={() => handleVerifyPrivacy(true)}><ShieldAlert size={15} /> Tamper Private Note</button>
              <button className="btn" onClick={handleRecover} disabled={busy}><RefreshCw size={15} /> Check incomplete event</button>
            </div>
            {verifyMsg && (
              <div className={`banner ${verifyMsg.valid ? "ok" : "err"}`}>
                {verifyMsg.valid ? <CheckCircle2 size={17} /> : <ShieldAlert size={17} />}
                <span>{verifyMsg.text}</span>
              </div>
            )}
          </div>
          <div className="card">
            <h2 style={{ marginBottom: 8 }}>What Stays Private On-Device</h2>
            <pre className="hash-box" style={{ color: "#ffe8c7" }}>{JSON.stringify(slyData, null, 2)}</pre>
          </div>
        </div>
      )}

      {tab === "proof" && (
        <div className="card accent-edge">
          <div className="card-header">
            <div>
              <h2>Local scheduling and spending checks</h2>
              <div className="muted">The Z3 scripts check a simplified model. Live payment safety remains untested.</div>
            </div>
            <span className="badge mint">MODEL ONLY</span>
          </div>
          <div className="proof-grid" style={{ marginBottom: 14 }}>
            {[
              ["Budget Cap Guarantee", "Optimal itinerary cost never exceeds Consent Card micro-Pi cap."],
              ["Time Budget Guarantee", "Total stop duration never exceeds traveler's max minutes."],
              ["Over-Cap Charge Rejection", "Any merchant charge exceeding remaining cap is blocked."],
              ["Zero Private-Field Leakage", "Raw sly_data strings never enter public Consent Card payloads."]
            ].map(([t, d]) => (
              <div key={t} className="row-card" style={{ alignItems: "flex-start", flexDirection: "column" }}>
                <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{t}</strong>
                  <span className="badge mint">MODEL</span>
                </div>
                <div className="muted">{d}</div>
              </div>
            ))}
          </div>
          <div className="row-card" style={{ flexWrap: "nowrap" }}>
            <div>
              <strong>Honest Reused Concept vs. New Build</strong>
              <div className="muted">Adapts the <code>sly_data</code> & Consent Card concept from our original TripMesh project. The current candidate uses a local checkout simulation.</div>
            </div>
            <span className="badge terra">LOCAL</span>
          </div>
        </div>
      )}

      <footer className="footer">
        <strong>TripMesh Pi</strong> · App #2 of 3 for <strong>Pi Next Hackathon</strong> (MIT Open Source)
      </footer>
    </div>
  );
}
