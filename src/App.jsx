import { useState, useEffect, useRef, useCallback } from "react";

// ─── Physics Engine ───────────────────────────────────────────────────────────
const AIR_DENSITY = 1.225; // kg/m³ at sea level 15°C

const SCENARIOS = {
  open_road:    { label: "Carretera abierta", rho: 1.225, windSpeed: 0,  windAngle: 0,   icon: "🛣️" },
  headwind:     { label: "Viento en contra",  rho: 1.225, windSpeed: 20, windAngle: 180, icon: "💨" },
  tailwind:     { label: "Viento de cola",    rho: 1.225, windSpeed: 15, windAngle: 0,   icon: "🌬️" },
  crosswind:    { label: "Viento lateral",    rho: 1.225, windSpeed: 25, windAngle: 90,  icon: "↗️" },
  mountain:     { label: "Alta montaña",      rho: 0.905, windSpeed: 30, windAngle: 160, icon: "⛰️" },
  storm:        { label: "Tormenta",          rho: 1.200, windSpeed: 60, windAngle: 135, icon: "⛈️" },
  tunnel:       { label: "Túnel",             rho: 1.250, windSpeed: 5,  windAngle: 0,   icon: "🚇" },
};

const CARS = {
  formula1: { label: "Fórmula 1",    mass: 798,  Cd: 0.80, A: 1.5,  Cl: -3.0, Pmax: 700000, color: "#E8002D", emoji: "🏎️" },
  sedan:    { label: "Sedán",        mass: 1400, Cd: 0.30, A: 2.2,  Cl: 0.0,  Pmax: 110000, color: "#3B82F6", emoji: "🚗" },
  suv:      { label: "SUV",         mass: 2000, Cd: 0.38, A: 2.8,  Cl: 0.05, Pmax: 180000, color: "#10B981", emoji: "🚙" },
  truck:    { label: "Camión",       mass: 3500, Cd: 0.55, A: 4.0,  Cl: 0.1,  Pmax: 250000, color: "#F59E0B", emoji: "🚛" },
  hypercar: { label: "Hypercar",    mass: 1200, Cd: 0.35, A: 1.8,  Cl: -1.5, Pmax: 900000, color: "#8B5CF6", emoji: "🚀" },
};

function calcPhysics(car, scenario, carSpeed_kmh, customWind, customAngle) {
  const v = carSpeed_kmh / 3.6; // m/s
  const wSpeed = customWind ?? scenario.windSpeed;
  const wAngle = (customAngle ?? scenario.windAngle) * Math.PI / 180;
  const rho = scenario.rho;

  // Relative wind velocity components
  const windX = wSpeed * Math.cos(wAngle);
  const windY = wSpeed * Math.sin(wAngle);
  const relVx = v - windX;
  const relVy = -windY;
  const vRel = Math.sqrt(relVx ** 2 + relVy ** 2);

  // Drag force: F_D = ½ρv²·Cd·A
  const Fd = 0.5 * rho * vRel ** 2 * car.Cd * car.A;

  // Lift/Downforce: F_L = ½ρv²·Cl·A
  const Fl = 0.5 * rho * v ** 2 * car.Cl * car.A;

  // Rolling resistance: F_r = μ·m·g  (μ ≈ 0.015)
  const Froll = 0.015 * car.mass * 9.81;

  // Total resistance (drag component in car direction)
  const angleFactor = relVx / (vRel || 1);
  const Fresist = Fd * angleFactor + Froll;

  // Net force = Engine force - resistance
  const Feng = v > 0.1 ? car.Pmax / v : car.Pmax / 0.1;
  const Fnet = Math.max(0, Feng - Fresist);

  // Acceleration: a = F/m
  const a = Fnet / car.mass;

  // Max speed (equilibrium): Pmax = Fd * v  → solve numerically
  let vMax = 1;
  for (let i = 0; i < 200; i++) {
    const fd = 0.5 * rho * vMax ** 2 * car.Cd * car.A;
    const fr = 0.015 * car.mass * 9.81;
    if (car.Pmax <= (fd + fr) * vMax) break;
    vMax += 0.5;
  }

  // Normal force with downforce
  const Fn = car.mass * 9.81 - Fl;
  const grip = Math.max(0, Fn / (car.mass * 9.81));

  return {
    v, vRel, wSpeed, wAngle,
    Fd: Fd.toFixed(1),
    Fl: Fl.toFixed(1),
    Froll: Froll.toFixed(1),
    Fresist: Fresist.toFixed(1),
    Fnet: Fnet.toFixed(1),
    a: a.toFixed(2),
    vMax: vMax.toFixed(1),
    vMaxKmh: (vMax * 3.6).toFixed(0),
    grip: (grip * 100).toFixed(1),
    Fn: Fn.toFixed(0),
    rho,
    windX, windY, relVx, relVy,
    Feng: Math.min(Feng, car.Pmax).toFixed(0),
  };
}

// ─── Wind Particle System ─────────────────────────────────────────────────────
function WindCanvas({ windAngle, windSpeed, carSpeed, scenario }) {
  const canvasRef = useRef(null);
  const particlesRef = useRef([]);
  const animRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const W = canvas.width = canvas.offsetWidth;
    const H = canvas.height = canvas.offsetHeight;

    const count = 60;
    if (particlesRef.current.length === 0) {
      for (let i = 0; i < count; i++) {
        particlesRef.current.push({
          x: Math.random() * W,
          y: Math.random() * H,
          life: Math.random(),
          speed: 1 + Math.random() * 3,
          length: 20 + Math.random() * 40,
        });
      }
    }

    const angle = (windAngle * Math.PI / 180);
    const totalSpeed = Math.max(windSpeed + carSpeed / 10, 2);

    const draw = () => {
      ctx.clearRect(0, 0, W, H);

      particlesRef.current.forEach(p => {
        p.x += Math.cos(angle) * p.speed * (totalSpeed / 20);
        p.y += Math.sin(angle) * p.speed * (totalSpeed / 20);

        if (p.x < -100) p.x = W + 50;
        if (p.x > W + 100) p.x = -50;
        if (p.y < -50) p.y = H + 20;
        if (p.y > H + 50) p.y = -20;

        p.life = (p.life + 0.005) % 1;
        const alpha = Math.sin(p.life * Math.PI) * 0.6;

        const hue = scenario === "storm" ? 200 : scenario === "mountain" ? 180 : 195;
        ctx.strokeStyle = `hsla(${hue}, 80%, 70%, ${alpha})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(
          p.x - Math.cos(angle) * p.length * (totalSpeed / 30),
          p.y - Math.sin(angle) * p.length * (totalSpeed / 30)
        );
        ctx.stroke();
      });

      animRef.current = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(animRef.current);
  }, [windAngle, windSpeed, carSpeed, scenario]);

  return <canvas ref={canvasRef} style={{ width: "100%", height: "100%", position: "absolute", inset: 0 }} />;
}

// ─── Car SVG Visualizer ───────────────────────────────────────────────────────
function CarVisual({ carKey, carData, physics, scenario }) {
  const downforce = parseFloat(physics.Fl);
  const downforceStr = downforce < 0 ? "↓" : downforce > 0 ? "↑" : "";
  const arrowH = Math.min(50, Math.abs(downforce) / 30);

  const carColors = { formula1: "#E8002D", sedan: "#3B82F6", suv: "#10B981", truck: "#F59E0B", hypercar: "#8B5CF6" };
  const c = carColors[carKey];

  return (
    <div style={{ position: "relative", width: "100%", height: 180, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {/* Road */}
      <div style={{
        position: "absolute", bottom: 20, left: 0, right: 0, height: 6,
        background: "linear-gradient(90deg, transparent, #64748B 20%, #64748B 80%, transparent)",
        borderRadius: 3
      }} />
      {/* Center line */}
      <div style={{ position: "absolute", bottom: 22, left: "10%", right: "10%", height: 2, background: "repeating-linear-gradient(90deg, #F59E0B 0, #F59E0B 30px, transparent 30px, transparent 60px)" }} />

      {/* Downforce arrows */}
      {downforce < -10 && (
        <div style={{ position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
          {[...Array(3)].map((_, i) => (
            <div key={i} style={{ width: 2, height: arrowH / 3, background: `rgba(96,165,250,${0.4 + i * 0.2})` }} />
          ))}
          <div style={{ fontSize: 12, color: "#60A5FA", fontFamily: "monospace" }}>Downforce {Math.abs(downforce).toFixed(0)}N ↓</div>
        </div>
      )}

      {/* Car body */}
      <svg width="260" height="110" viewBox="0 0 260 110" style={{ position: "absolute", bottom: 24 }}>
        {carKey === "formula1" && <>
          <ellipse cx="130" cy="80" rx="110" ry="16" fill="#1a1a1a" opacity="0.5" />
          <rect x="40" y="55" width="180" height="20" rx="4" fill={c} />
          <path d="M60 55 Q80 25 130 22 Q180 25 200 55Z" fill={c} />
          <rect x="20" y="58" width="25" height="8" rx="2" fill="#222" />
          <rect x="215" y="58" width="25" height="8" rx="2" fill="#222" />
          <rect x="100" y="22" width="60" height="8" rx="2" fill="#333" />
          <circle cx="70" cy="78" r="14" fill="#111" stroke="#333" strokeWidth="3" />
          <circle cx="190" cy="78" r="14" fill="#111" stroke="#333" strokeWidth="3" />
          <circle cx="70" cy="78" r="6" fill="#222" />
          <circle cx="190" cy="78" r="6" fill="#222" />
          <rect x="50" y="43" width="160" height="5" rx="2" fill={c} opacity="0.6" />
        </>}
        {carKey === "sedan" && <>
          <ellipse cx="130" cy="92" rx="95" ry="10" fill="#1a1a1a" opacity="0.4" />
          <rect x="45" y="65" width="170" height="28" rx="6" fill={c} />
          <path d="M70 65 Q85 38 130 36 Q175 38 190 65Z" fill={c} />
          <rect x="78" y="40" width="40" height="22" rx="3" fill="#93C5FD" opacity="0.8" />
          <rect x="142" y="40" width="40" height="22" rx="3" fill="#93C5FD" opacity="0.8" />
          <circle cx="82" cy="95" r="13" fill="#111" stroke="#444" strokeWidth="3" />
          <circle cx="178" cy="95" r="13" fill="#111" stroke="#444" strokeWidth="3" />
          <circle cx="82" cy="95" r="5" fill="#333" />
          <circle cx="178" cy="95" r="5" fill="#333" />
          <rect x="45" y="68" width="10" height="8" rx="2" fill="#FEF08A" />
          <rect x="205" y="68" width="10" height="8" rx="2" fill="#FCA5A5" />
        </>}
        {(carKey === "suv" || carKey === "truck") && <>
          <ellipse cx="130" cy="95" rx="100" ry="11" fill="#1a1a1a" opacity="0.4" />
          <rect x="35" y="50" width="190" height="48" rx={carKey === "truck" ? 3 : 8} fill={c} />
          {carKey === "suv" && <rect x="60" y="32" width="140" height="20" rx="6" fill={c} />}
          {carKey === "truck" && <rect x="150" y="28" width="70" height="24" rx="4" fill={c} />}
          <rect x="65" y="36" width="50" height="22" rx="3" fill="#BAE6FD" opacity="0.7" />
          {carKey === "suv" && <rect x="145" y="36" width="50" height="22" rx="3" fill="#BAE6FD" opacity="0.7" />}
          <circle cx="80" cy="98" r="16" fill="#111" stroke="#555" strokeWidth="3" />
          <circle cx="180" cy="98" r="16" fill="#111" stroke="#555" strokeWidth="3" />
          <circle cx="80" cy="98" r="6" fill="#333" />
          <circle cx="180" cy="98" r="6" fill="#333" />
        </>}
        {carKey === "hypercar" && <>
          <ellipse cx="130" cy="88" rx="105" ry="12" fill="#1a1a1a" opacity="0.5" />
          <path d="M30 72 Q50 40 130 32 Q210 40 230 72 L220 82 L40 82Z" fill={c} />
          <path d="M60 62 Q90 40 130 38 Q170 40 200 62Z" fill="#1a1a2e" opacity="0.5" />
          <path d="M80 38 L90 28 L170 28 L180 38Z" fill={c} opacity="0.8" />
          <circle cx="78" cy="88" r="15" fill="#0f0f0f" stroke={c} strokeWidth="2" />
          <circle cx="182" cy="88" r="15" fill="#0f0f0f" stroke={c} strokeWidth="2" />
          <circle cx="78" cy="88" r="6" fill="#222" />
          <circle cx="182" cy="88" r="6" fill="#222" />
          <rect x="25" y="68" width="20" height="6" rx="2" fill="#FBBF24" />
          <rect x="215" y="68" width="20" height="6" rx="2" fill="#FBBF24" opacity="0.5" />
        </>}
        {/* Speed glow */}
        <ellipse cx="130" cy="90" rx={60 + parseFloat(physics.v) * 2} ry="5"
          fill="none" stroke={c} strokeWidth="1" opacity={Math.min(0.5, parseFloat(physics.v) / 100)} />
      </svg>

      {/* Wind angle indicator */}
      <div style={{
        position: "absolute", top: 8, right: 12,
        background: "rgba(15,20,40,0.8)", border: "1px solid rgba(100,120,180,0.3)",
        borderRadius: 8, padding: "4px 10px", fontSize: 11, color: "#94A3B8", fontFamily: "monospace"
      }}>
        Viento {SCENARIOS[scenario].windSpeed > 0 || true ? `${SCENARIOS[scenario].icon}` : "—"}
      </div>
    </div>
  );
}

// ─── Formula Display ──────────────────────────────────────────────────────────
function FormulaCard({ title, formula, value, unit, color, sub }) {
  return (
    <div style={{
      background: "rgba(15,20,40,0.6)", border: `1px solid ${color}33`,
      borderLeft: `3px solid ${color}`, borderRadius: 8, padding: "10px 14px",
      marginBottom: 8,
    }}>
      <div style={{ fontSize: 11, color: "#64748B", textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>{title}</div>
      <div style={{ fontFamily: "Georgia, serif", fontSize: 13, color: "#94A3B8", marginBottom: 4, fontStyle: "italic" }}>{formula}</div>
      {sub && <div style={{ fontSize: 11, color: "#475569", marginBottom: 4 }}>{sub}</div>}
      <div style={{ fontFamily: "monospace", fontSize: 20, color, fontWeight: "bold" }}>
        {value} <span style={{ fontSize: 13, color: "#64748B" }}>{unit}</span>
      </div>
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function AeroSim() {
  const [carKey, setCarKey] = useState("formula1");
  const [scenarioKey, setScenarioKey] = useState("open_road");
  const [carSpeed, setCarSpeed] = useState(120);
  const [customWind, setCustomWind] = useState(null);
  const [customAngle, setCustomAngle] = useState(null);
  const [tab, setTab] = useState("sim");
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [simSpeed, setSimSpeed] = useState(0);
  const intervalRef = useRef(null);

  const car = CARS[carKey];
  const scenario = SCENARIOS[scenarioKey];
  const physics = calcPhysics(car, scenario, carSpeed, customWind, customAngle);

  // Auto-run sim
  useEffect(() => {
    if (running) {
      intervalRef.current = setInterval(() => {
        setElapsed(e => {
          const newE = e + 0.1;
          setSimSpeed(s => {
            const acc = parseFloat(physics.a);
            const newS = Math.min(parseFloat(physics.vMaxKmh), s + acc * 0.1 * 3.6);
            setCarSpeed(Math.round(newS));
            return newS;
          });
          return newE;
        });
      }, 100);
    } else {
      clearInterval(intervalRef.current);
    }
    return () => clearInterval(intervalRef.current);
  }, [running, physics.a, physics.vMaxKmh]);

  const resetSim = () => {
    setRunning(false);
    setElapsed(0);
    setSimSpeed(0);
    setCarSpeed(0);
  };

  const windDisplay = customWind ?? scenario.windSpeed;
  const angleDisplay = customAngle ?? scenario.windAngle;

  return (
    <div style={{
      minHeight: "100vh", background: "#060B18",
      fontFamily: "'Courier New', monospace",
      color: "#E2E8F0",
    }}>
      {/* Header */}
      <div style={{
        background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)",
        borderBottom: "1px solid rgba(96,165,250,0.2)",
        padding: "16px 24px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
      }}>
        <div>
          <div style={{ fontSize: 11, color: "#3B82F6", letterSpacing: 3, textTransform: "uppercase" }}>◈ Simulador Aerodinámico</div>
          <div style={{ fontSize: 22, fontWeight: "bold", color: "#F1F5F9", fontFamily: "Georgia, serif" }}>
            Auto & Viento
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {["sim", "formulas", "graficas"].map(t => (
            <button key={t} onClick={() => setTab(t)} style={{
              padding: "6px 14px", borderRadius: 6, border: "none", cursor: "pointer",
              background: tab === t ? "#3B82F6" : "rgba(30,41,59,0.8)",
              color: tab === t ? "#fff" : "#94A3B8", fontSize: 12, textTransform: "uppercase", letterSpacing: 1,
            }}>
              {t === "sim" ? "Simulador" : t === "formulas" ? "Fórmulas" : "Gráficas"}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 0, height: "calc(100vh - 73px)" }}>

        {/* ─── Left Panel ─── */}
        <div style={{
          width: 260, background: "#0D1526", borderRight: "1px solid rgba(96,165,250,0.15)",
          padding: 16, overflowY: "auto", flexShrink: 0,
        }}>
          {/* Car selector */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 10, color: "#3B82F6", letterSpacing: 2, marginBottom: 10, textTransform: "uppercase" }}>Vehículo</div>
            {Object.entries(CARS).map(([k, v]) => (
              <button key={k} onClick={() => setCarKey(k)} style={{
                width: "100%", textAlign: "left", padding: "8px 12px",
                marginBottom: 4, borderRadius: 6, border: "none", cursor: "pointer",
                background: carKey === k ? `${v.color}22` : "transparent",
                borderLeft: carKey === k ? `3px solid ${v.color}` : "3px solid transparent",
                color: carKey === k ? v.color : "#64748B",
                display: "flex", alignItems: "center", gap: 8, fontSize: 13,
              }}>
                <span style={{ fontSize: 18 }}>{v.emoji}</span>
                <div>
                  <div style={{ fontWeight: "bold" }}>{v.label}</div>
                  <div style={{ fontSize: 10, color: "#475569" }}>{v.mass}kg · Cd {v.Cd}</div>
                </div>
              </button>
            ))}
          </div>

          {/* Scenario selector */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 10, color: "#3B82F6", letterSpacing: 2, marginBottom: 10, textTransform: "uppercase" }}>Escenario</div>
            {Object.entries(SCENARIOS).map(([k, v]) => (
              <button key={k} onClick={() => { setScenarioKey(k); setCustomWind(null); setCustomAngle(null); }} style={{
                width: "100%", textAlign: "left", padding: "7px 12px",
                marginBottom: 3, borderRadius: 6, border: "none", cursor: "pointer",
                background: scenarioKey === k ? "rgba(59,130,246,0.15)" : "transparent",
                color: scenarioKey === k ? "#93C5FD" : "#64748B", fontSize: 12,
                display: "flex", alignItems: "center", gap: 8,
              }}>
                <span>{v.icon}</span> {v.label}
              </button>
            ))}
          </div>

          {/* Custom wind */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 10, color: "#3B82F6", letterSpacing: 2, marginBottom: 10, textTransform: "uppercase" }}>Viento Personalizado</div>
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11, color: "#475569", marginBottom: 4 }}>Velocidad: <span style={{ color: "#93C5FD" }}>{windDisplay} km/h</span></div>
              <input type="range" min="0" max="120" value={windDisplay}
                onChange={e => setCustomWind(Number(e.target.value))}
                style={{ width: "100%", accentColor: "#3B82F6" }} />
            </div>
            <div>
              <div style={{ fontSize: 11, color: "#475569", marginBottom: 4 }}>Dirección: <span style={{ color: "#93C5FD" }}>{angleDisplay}°</span></div>
              <input type="range" min="0" max="359" value={angleDisplay}
                onChange={e => setCustomAngle(Number(e.target.value))}
                style={{ width: "100%", accentColor: "#3B82F6" }} />
              <div style={{ fontSize: 10, color: "#334155", marginTop: 2 }}>0°=frontal · 90°=lateral · 180°=cola</div>
            </div>
          </div>

          {/* Car specs */}
          <div style={{ background: "rgba(15,25,50,0.6)", borderRadius: 8, padding: 12, border: "1px solid rgba(96,165,250,0.1)" }}>
            <div style={{ fontSize: 10, color: "#3B82F6", letterSpacing: 2, marginBottom: 8, textTransform: "uppercase" }}>Especificaciones</div>
            {[
              ["Masa (m)", `${car.mass} kg`],
              ["Coef. Drag (Cd)", car.Cd],
              ["Área frontal (A)", `${car.A} m²`],
              ["Coef. Lift (Cl)", car.Cl],
              ["Potencia máx.", `${(car.Pmax/1000).toFixed(0)} kW`],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", marginBottom: 5, fontSize: 11 }}>
                <span style={{ color: "#475569" }}>{k}</span>
                <span style={{ color: "#CBD5E1", fontFamily: "monospace" }}>{v}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ─── Main Area ─── */}
        <div style={{ flex: 1, overflow: "auto", padding: 20 }}>

          {tab === "sim" && (
            <>
              {/* Car visualization */}
              <div style={{
                position: "relative", background: "linear-gradient(180deg, #0A1628 0%, #0D1F3C 100%)",
                borderRadius: 12, border: "1px solid rgba(96,165,250,0.15)", marginBottom: 20,
                overflow: "hidden", height: 200,
              }}>
                <WindCanvas
                  windAngle={angleDisplay * Math.PI / 180}
                  windSpeed={windDisplay}
                  carSpeed={carSpeed}
                  scenario={scenarioKey}
                />
                <div style={{ position: "relative", zIndex: 2 }}>
                  <CarVisual carKey={carKey} carData={car} physics={physics} scenario={scenarioKey} />
                </div>
              </div>

              {/* Speed control + stats */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 20 }}>
                {/* Speed */}
                <div style={{ gridColumn: "1/-1", background: "rgba(15,20,40,0.6)", borderRadius: 10, padding: 16, border: "1px solid rgba(96,165,250,0.15)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                    <div>
                      <div style={{ fontSize: 10, color: "#3B82F6", letterSpacing: 2, textTransform: "uppercase" }}>Velocidad del auto</div>
                      <div style={{ fontSize: 36, fontWeight: "bold", color: "#F1F5F9", fontFamily: "monospace" }}>
                        {carSpeed} <span style={{ fontSize: 16, color: "#64748B" }}>km/h</span>
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 10, color: "#64748B", marginBottom: 4 }}>Velocidad máx.</div>
                      <div style={{ fontSize: 22, color: "#F59E0B", fontFamily: "monospace" }}>{physics.vMaxKmh} km/h</div>
                    </div>
                  </div>
                  <input type="range" min="0" max={Math.min(400, parseFloat(physics.vMaxKmh) + 50)}
                    value={carSpeed}
                    onChange={e => { setCarSpeed(Number(e.target.value)); setRunning(false); }}
                    style={{ width: "100%", accentColor: car.color, height: 6 }} />
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 11, color: "#334155" }}>
                    <span>0</span><span>{Math.round(parseFloat(physics.vMaxKmh) / 2)}</span><span>{physics.vMaxKmh} km/h</span>
                  </div>
                </div>

                {/* Key metrics */}
                {[
                  { label: "Aceleración", value: physics.a, unit: "m/s²", color: "#34D399", icon: "⚡" },
                  { label: "Fuerza Drag", value: `${physics.Fd}`, unit: "N", color: "#F87171", icon: "🌬️" },
                  { label: "Downforce / Lift", value: `${Math.abs(parseFloat(physics.Fl)).toFixed(0)}`, unit: `N ${parseFloat(physics.Fl) < 0 ? "↓" : "↑"}`, color: "#818CF8", icon: "⬇️" },
                  { label: "Vel. Viento Rel.", value: (physics.vRel * 3.6).toFixed(1), unit: "km/h", color: "#38BDF8", icon: "💨" },
                  { label: "Resist. Total", value: physics.Fresist, unit: "N", color: "#FB923C", icon: "🛑" },
                  { label: "Agarre (%)", value: physics.grip, unit: "%", color: "#A3E635", icon: "🏁" },
                ].map(m => (
                  <div key={m.label} style={{
                    background: "rgba(15,20,40,0.6)", borderRadius: 10, padding: 14,
                    border: `1px solid ${m.color}22`,
                  }}>
                    <div style={{ fontSize: 16, marginBottom: 4 }}>{m.icon}</div>
                    <div style={{ fontSize: 10, color: "#475569", textTransform: "uppercase", letterSpacing: 1 }}>{m.label}</div>
                    <div style={{ fontFamily: "monospace", fontSize: 20, color: m.color, fontWeight: "bold", marginTop: 4 }}>
                      {m.value} <span style={{ fontSize: 11, color: "#64748B" }}>{m.unit}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Simulation controls */}
              <div style={{ background: "rgba(15,20,40,0.6)", borderRadius: 10, padding: 16, border: "1px solid rgba(96,165,250,0.1)", display: "flex", alignItems: "center", gap: 16 }}>
                <div style={{ fontSize: 10, color: "#3B82F6", letterSpacing: 2, textTransform: "uppercase" }}>Simulación desde 0</div>
                <button onClick={() => { resetSim(); setTimeout(() => setRunning(true), 100); }} style={{
                  padding: "8px 20px", background: "#16A34A", border: "none", borderRadius: 6,
                  color: "#fff", cursor: "pointer", fontFamily: "monospace", fontSize: 13,
                }}>▶ Iniciar</button>
                <button onClick={() => setRunning(false)} style={{
                  padding: "8px 20px", background: "#B45309", border: "none", borderRadius: 6,
                  color: "#fff", cursor: "pointer", fontFamily: "monospace", fontSize: 13,
                }}>⏸ Pausar</button>
                <button onClick={resetSim} style={{
                  padding: "8px 20px", background: "#374151", border: "none", borderRadius: 6,
                  color: "#fff", cursor: "pointer", fontFamily: "monospace", fontSize: 13,
                }}>↺ Reset</button>
                <div style={{ fontFamily: "monospace", fontSize: 14, color: "#94A3B8" }}>
                  t = {elapsed.toFixed(1)}s
                </div>
                <div style={{ marginLeft: "auto", background: "#0F172A", borderRadius: 6, padding: "4px 12px", fontFamily: "monospace", fontSize: 12, color: "#64748B" }}>
                  ρ aire = {physics.rho} kg/m³ · {scenario.label}
                </div>
              </div>
            </>
          )}

          {tab === "formulas" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <div style={{ fontSize: 11, color: "#3B82F6", letterSpacing: 2, textTransform: "uppercase", marginBottom: 12 }}>Fuerzas Aerodinámicas</div>
                <FormulaCard
                  title="Fuerza de Arrastre (Drag)"
                  formula="F_D = ½ · ρ · v_rel² · C_d · A"
                  sub={`ρ=${physics.rho}, v_rel=${(physics.vRel*3.6).toFixed(1)}km/h, Cd=${car.Cd}, A=${car.A}m²`}
                  value={physics.Fd} unit="N" color="#F87171"
                />
                <FormulaCard
                  title="Downforce / Sustentación"
                  formula="F_L = ½ · ρ · v² · C_l · A"
                  sub={`Cl=${car.Cl} (negativo=downforce)`}
                  value={physics.Fl} unit="N" color="#818CF8"
                />
                <FormulaCard
                  title="Resistencia Rodadura"
                  formula="F_r = μ · m · g"
                  sub="μ=0.015 (asfalto seco), g=9.81 m/s²"
                  value={physics.Froll} unit="N" color="#FB923C"
                />
                <FormulaCard
                  title="Resistencia Total"
                  formula="F_res = F_D · cos(θ) + F_r"
                  sub={`θ = ángulo viento relativo`}
                  value={physics.Fresist} unit="N" color="#F59E0B"
                />
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#3B82F6", letterSpacing: 2, textTransform: "uppercase", marginBottom: 12 }}>Dinámica del Vehículo</div>
                <FormulaCard
                  title="Segunda Ley de Newton"
                  formula="a = F_neta / m"
                  sub={`F_motor - F_res = ${physics.Fnet}N`}
                  value={physics.a} unit="m/s²" color="#34D399"
                />
                <FormulaCard
                  title="Fuerza Motriz"
                  formula="F_motor = P_max / v"
                  sub={`P_max = ${(car.Pmax/1000).toFixed(0)} kW`}
                  value={physics.Feng} unit="N" color="#38BDF8"
                />
                <FormulaCard
                  title="Velocidad Máxima"
                  formula="P_max = (F_D + F_r) · v_max"
                  sub="Equilibrio potencia ↔ resistencia"
                  value={physics.vMaxKmh} unit="km/h" color="#FBBF24"
                />
                <FormulaCard
                  title="Fuerza Normal (Agarre)"
                  formula="F_N = m·g - F_L"
                  sub={`Mayor downforce → más agarre en curvas`}
                  value={physics.Fn} unit="N" color="#A3E635"
                />

                {/* Environment info */}
                <div style={{ background: "rgba(15,20,40,0.6)", border: "1px solid rgba(96,165,250,0.15)", borderRadius: 8, padding: 12, marginTop: 8 }}>
                  <div style={{ fontSize: 10, color: "#3B82F6", letterSpacing: 2, textTransform: "uppercase", marginBottom: 8 }}>Condiciones Actuales</div>
                  {[
                    ["Densidad del aire (ρ)", `${physics.rho} kg/m³`],
                    ["Viento", `${windDisplay} km/h · ${angleDisplay}°`],
                    ["Vel. relativa del viento", `${(physics.vRel*3.6).toFixed(1)} km/h`],
                    ["Escenario", scenario.label],
                  ].map(([k, v]) => (
                    <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 6 }}>
                      <span style={{ color: "#475569" }}>{k}</span>
                      <span style={{ color: "#93C5FD", fontFamily: "monospace" }}>{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "graficas" && (
            <SpeedChart car={car} scenario={scenario} physics={physics} carSpeed={carSpeed} />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Charts Tab ───────────────────────────────────────────────────────────────
function SpeedChart({ car, scenario, physics, carSpeed }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const W = canvas.width = canvas.offsetWidth * window.devicePixelRatio;
    const H = canvas.height = canvas.offsetHeight * window.devicePixelRatio;
    canvas.style.width = canvas.offsetWidth + "px";
    canvas.style.height = canvas.offsetHeight + "px";
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    const w = W / window.devicePixelRatio;
    const h = H / window.devicePixelRatio;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#060B18";
    ctx.fillRect(0, 0, w, h);

    const pad = { t: 30, r: 20, b: 50, l: 70 };
    const gw = w - pad.l - pad.r;
    const gh = h - pad.t - pad.b;

    const maxV = parseFloat(physics.vMaxKmh) + 30;
    const steps = 100;

    // Grid
    ctx.strokeStyle = "rgba(96,165,250,0.1)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const y = pad.t + gh * (1 - i / 5);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + gw, y); ctx.stroke();
    }

    const series = [
      { label: "Drag (N)", color: "#F87171", getData: v => 0.5 * scenario.rho * (v/3.6)**2 * car.Cd * car.A },
      { label: "Aceleración×100", color: "#34D399", getData: v => {
        const vel = v / 3.6 || 0.1;
        const fd = 0.5 * scenario.rho * vel**2 * car.Cd * car.A;
        const fr = 0.015 * car.mass * 9.81;
        const fe = car.Pmax / vel;
        return Math.max(0, (fe - fd - fr) / car.mass * 100);
      }},
      { label: "Potencia Resistencia (W/10)", color: "#FB923C", getData: v => {
        const vel = v / 3.6 || 0.1;
        const fd = 0.5 * scenario.rho * vel**2 * car.Cd * car.A;
        const fr = 0.015 * car.mass * 9.81;
        return (fd + fr) * vel / 10;
      }},
    ];

    // Find max Y across all series
    let maxY = 0;
    for (const s of series) {
      for (let i = 0; i <= steps; i++) {
        const v = (i / steps) * maxV;
        maxY = Math.max(maxY, s.getData(v));
      }
    }
    maxY *= 1.1;

    // Draw curves
    series.forEach(s => {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      let first = true;
      for (let i = 0; i <= steps; i++) {
        const v = (i / steps) * maxV;
        const y_val = s.getData(v);
        const x = pad.l + (i / steps) * gw;
        const y = pad.t + gh * (1 - y_val / maxY);
        if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });

    // Current speed line
    const cx = pad.l + (carSpeed / maxV) * gw;
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx, pad.t); ctx.lineTo(cx, pad.t + gh); ctx.stroke();
    ctx.setLineDash([]);

    // Axes labels
    ctx.fillStyle = "#475569";
    ctx.font = "11px monospace";
    ctx.textAlign = "center";
    for (let i = 0; i <= 5; i++) {
      const v = (i / 5) * maxV;
      ctx.fillText(`${v.toFixed(0)}`, pad.l + (i / 5) * gw, pad.t + gh + 20);
    }
    ctx.fillText("Velocidad (km/h)", pad.l + gw / 2, pad.t + gh + 42);

    ctx.textAlign = "right";
    for (let i = 0; i <= 5; i++) {
      const val = (i / 5) * maxY;
      ctx.fillText(val.toFixed(0), pad.l - 8, pad.t + gh * (1 - i / 5) + 4);
    }

    // Legend
    const lx = pad.l + 20;
    series.forEach((s, i) => {
      ctx.fillStyle = s.color;
      ctx.fillRect(lx + i * 180, pad.t + 10, 20, 3);
      ctx.fillStyle = "#94A3B8";
      ctx.font = "11px monospace";
      ctx.textAlign = "left";
      ctx.fillText(s.label, lx + i * 180 + 26, pad.t + 14);
    });

  }, [car, scenario, physics, carSpeed]);

  return (
    <div>
      <div style={{ fontSize: 11, color: "#3B82F6", letterSpacing: 2, textTransform: "uppercase", marginBottom: 16 }}>
        Gráficas — Variación con la Velocidad
      </div>
      <div style={{ background: "rgba(6,11,24,0.8)", border: "1px solid rgba(96,165,250,0.15)", borderRadius: 10, padding: 8, height: 380 }}>
        <canvas ref={canvasRef} style={{ width: "100%", height: "100%" }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginTop: 16 }}>
        {[
          { label: "A esta velocidad", v: carSpeed, color: "#E2E8F0" },
          { label: "Al 50%", v: Math.round(parseFloat(physics.vMaxKmh) * 0.5), color: "#94A3B8" },
          { label: "Velocidad máx.", v: parseFloat(physics.vMaxKmh), color: "#FBBF24" },
        ].map(({ label, v, color }) => {
          const vel = v / 3.6 || 0.1;
          const fd = (0.5 * scenario.rho * vel**2 * car.Cd * car.A).toFixed(0);
          const fl = (0.5 * scenario.rho * vel**2 * car.Cl * car.A).toFixed(0);
          const fr = (0.015 * car.mass * 9.81).toFixed(0);
          return (
            <div key={label} style={{ background: "rgba(15,20,40,0.6)", borderRadius: 8, padding: 12, border: `1px solid ${color}22` }}>
              <div style={{ fontSize: 11, color, marginBottom: 6, fontWeight: "bold" }}>{label}: {v} km/h</div>
              <div style={{ fontSize: 11, color: "#F87171" }}>Drag: {fd} N</div>
              <div style={{ fontSize: 11, color: "#818CF8" }}>{parseFloat(fl)<0?"Downforce":"Lift"}: {Math.abs(parseFloat(fl))} N</div>
              <div style={{ fontSize: 11, color: "#FB923C" }}>Rodadura: {fr} N</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
