/* games/flight-physics.js — Real-Life 6-DOF Rigid-Body Aerodynamics & Powerplant Engine
 *
 * Adapted & combined from open-source aviation physics references:
 *   - erendikmenn/gokyuzu (Apache-2.0): ISA Standard Atmosphere, Mach/AoA lift-drag polars,
 *     Oswald induced drag, Korn/Lock wave drag, leading-edge suction loss, ground effect,
 *     2D Altitude×Mach turbofan/afterburner spool powerplant, 3-point spring-damper gear.
 *   - harfang3d/dogfight-sandbox-hg2: 3-axis dynamic-pressure flight dynamics, combat energy
 *     bleed, proportional-navigation missile guidance, carrier catapult & arrestor wires.
 *
 * Units: Strict SI (meters, kg, seconds, Newtons, radians, Kelvin, Pascals).
 * Body Frame (Three.js convention):
 *   +X = Right wingtip, +Y = Up (dorsal), -Z = Forward (nose).
 *   p = roll rate (+ right wing down), q = pitch rate (+ nose up), r = yaw rate (+ nose right).
 */
(function (root) {
  'use strict';

  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;
  const KT = 0.514444;
  const FT = 0.3048;
  const G0 = 9.80665;
  const R_AIR = 287.053;
  const GAMMA = 1.4;
  const P0 = 101325;
  const T0 = 288.15;
  const RHO0 = 1.225;
  const A0 = Math.sqrt(GAMMA * R_AIR * T0); // 340.29 m/s

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const moveToward = (cur, tgt, maxDelta) => {
    const d = tgt - cur;
    return Math.abs(d) <= maxDelta ? tgt : cur + Math.sign(d) * maxDelta;
  };
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function interp1(table, x) {
    if (typeof table === 'number') return table;
    const xs = table.x, ys = table.y;
    if (x <= xs[0]) return ys[0];
    const n = xs.length - 1;
    if (x >= xs[n]) return ys[n];
    let i = 0;
    while (xs[i + 1] < x) i++;
    return lerp(ys[i], ys[i + 1], (x - xs[i]) / (xs[i + 1] - xs[i]));
  }

  function interp2(tab, alt, mach) {
    const A = tab.alt, M = tab.mach, V = tab.v;
    let i = 0, ta = 0;
    if (alt <= A[0]) { i = 0; ta = 0; }
    else if (alt >= A[A.length - 1]) { i = A.length - 2; ta = 1; }
    else {
      while (A[i + 1] < alt) i++;
      ta = (alt - A[i]) / (A[i + 1] - A[i]);
    }
    let j = 0, tm = 0;
    if (mach <= M[0]) { j = 0; tm = 0; }
    else if (mach >= M[M.length - 1]) { j = M.length - 2; tm = 1; }
    else {
      while (M[j + 1] < mach) j++;
      tm = (mach - M[j]) / (M[j + 1] - M[j]);
    }
    if (A.length === 1) { const r = V[0]; return r[j] + (r[j + 1] - r[j]) * tm; }
    const r0 = V[i], r1 = V[i + 1];
    const a = r0[j] + (r0[j + 1] - r0[j]) * tm;
    const b = r1[j] + (r1[j + 1] - r1[j]) * tm;
    return a + (b - a) * ta;
  }

  /* ==========================================================================
     1. INTERNATIONAL STANDARD ATMOSPHERE (ISA, ICAO DOC 7488)
     ========================================================================== */
  function isa(h, out = {}) {
    h = clamp(h, -500, 30000);
    let T, p;
    if (h < 11000) {
      T = T0 - 0.0065 * h;
      p = P0 * Math.pow(T / T0, 5.255877);
    } else if (h < 20000) {
      T = 216.65;
      p = 22632.06 * Math.exp((-G0 * (h - 11000)) / (R_AIR * T));
    } else {
      T = 216.65 + 0.001 * (h - 20000);
      p = 5474.889 * Math.pow(T / 216.65, -34.1632);
    }
    out.T = T;
    out.p = p;
    out.rho = p / (R_AIR * T);
    out.a = Math.sqrt(GAMMA * R_AIR * T);
    out.sigma = out.rho / RHO0;
    out.theta = T / T0;
    out.delta = p / P0;
    return out;
  }

  function impactPressure(M, p) {
    if (M <= 1) return p * (Math.pow(1 + 0.2 * M * M, 3.5) - 1);
    return p * ((166.92158 * Math.pow(M, 7)) / Math.pow(7 * M * M - 1, 2.5) - 1);
  }

  function machFromImpact(qc, p) {
    const r = qc / p;
    if (r <= Math.pow(1.2, 3.5) - 1) return Math.sqrt(Math.max(0, 5 * (Math.pow(r + 1, 2 / 7) - 1)));
    let M = 1.2;
    for (let i = 0; i < 10; i++) M = 0.881285 * Math.sqrt((r + 1) * Math.pow(1 - 1 / (7 * M * M), 2.5));
    return M;
  }

  const _airTmp = {};
  function casFromTas(tas, h) {
    const s = isa(h, _airTmp);
    const M = Math.max(0, tas) / s.a;
    const qc = impactPressure(M, s.p);
    return A0 * machFromImpact(qc, P0);
  }

  /* ==========================================================================
     2. REAL AEROSPACE AIRCRAFT SPECIFICATIONS (SI UNITS)
     ========================================================================== */
  const AIRLINER_THRUST = {
    alt: [0, 1500, 3000, 6000, 9000, 11000, 12500],
    mach: [0, 0.2, 0.4, 0.6, 0.8, 0.9],
    v: [
      [1.00, 0.87, 0.77, 0.70, 0.64, 0.61],
      [0.90, 0.79, 0.70, 0.64, 0.59, 0.57],
      [0.78, 0.69, 0.62, 0.57, 0.53, 0.51],
      [0.60, 0.535, 0.485, 0.45, 0.42, 0.41],
      [0.40, 0.355, 0.325, 0.30, 0.28, 0.27],
      [0.31, 0.275, 0.25, 0.228, 0.215, 0.207],
      [0.25, 0.22, 0.20, 0.185, 0.172, 0.168],
    ]
  };

  const F22_DRY = {
    alt: [0, 3000, 6000, 9000, 11000, 15000],
    mach: [0, 0.4, 0.8, 1.0, 1.2, 1.5, 1.8, 2.2],
    v: [
      [1.00, 0.97, 1.02, 1.06, 1.05, 0.98, 0.88, 0.66],
      [0.80, 0.79, 0.86, 0.91, 0.94, 0.93, 0.87, 0.69],
      [0.61, 0.62, 0.69, 0.74, 0.78, 0.81, 0.79, 0.66],
      [0.45, 0.46, 0.52, 0.57, 0.61, 0.66, 0.67, 0.59],
      [0.35, 0.36, 0.42, 0.46, 0.50, 0.55, 0.57, 0.51],
      [0.19, 0.20, 0.23, 0.25, 0.28, 0.31, 0.32, 0.29],
    ]
  };
  const F22_WET = {
    alt: [0, 3000, 6000, 9000, 11000, 15000],
    mach: [0, 0.4, 0.8, 1.0, 1.2, 1.5, 1.8, 2.2],
    v: [
      [1.00, 1.04, 1.17, 1.20, 1.10, 0.92, 0.78, 0.56],
      [0.80, 0.84, 0.98, 1.05, 1.10, 1.10, 1.02, 0.78],
      [0.62, 0.66, 0.79, 0.86, 0.92, 0.97, 0.94, 0.76],
      [0.46, 0.50, 0.61, 0.67, 0.73, 0.80, 0.81, 0.69],
      [0.36, 0.39, 0.48, 0.54, 0.59, 0.66, 0.68, 0.60],
      [0.20, 0.21, 0.26, 0.30, 0.33, 0.37, 0.39, 0.35],
    ]
  };

  const F16_DRY = {
    alt: [0, 3000, 6000, 9000, 11000, 15000],
    mach: [0, 0.4, 0.8, 1.0, 1.2, 1.5, 2.0],
    v: [
      [1.00, 0.96, 1.00, 1.03, 1.00, 0.90, 0.68],
      [0.79, 0.77, 0.83, 0.88, 0.89, 0.85, 0.69],
      [0.60, 0.60, 0.66, 0.62, 0.65, 0.66, 0.58],
      [0.44, 0.45, 0.50, 0.48, 0.51, 0.54, 0.50],
      [0.34, 0.35, 0.40, 0.39, 0.41, 0.44, 0.42],
      [0.18, 0.19, 0.22, 0.21, 0.23, 0.25, 0.25],
    ]
  };
  const F16_WET = {
    alt: [0, 3000, 6000, 9000, 11000, 15000],
    mach: [0, 0.4, 0.8, 1.0, 1.2, 1.5, 2.0],
    v: [
      [1.00, 1.04, 1.16, 1.20, 1.08, 0.95, 0.70],
      [0.80, 0.84, 0.97, 1.04, 1.06, 1.00, 0.78],
      [0.62, 0.66, 0.78, 0.85, 0.90, 0.92, 0.79],
      [0.46, 0.50, 0.60, 0.66, 0.72, 0.77, 0.72],
      [0.36, 0.39, 0.47, 0.53, 0.58, 0.63, 0.61],
      [0.19, 0.21, 0.26, 0.29, 0.32, 0.36, 0.37],
    ]
  };

  const PROP_THRUST = {
    alt: [0, 1500, 3000, 4500],
    mach: [0, 0.08, 0.16, 0.24, 0.32],
    v: [
      [1.00, 0.86, 0.68, 0.52, 0.34],
      [0.85, 0.74, 0.59, 0.45, 0.29],
      [0.71, 0.62, 0.50, 0.38, 0.24],
      [0.57, 0.50, 0.40, 0.30, 0.19],
    ]
  };

  const AIRCRAFT_SPECS = {
    f22: {
      id: 'f22', name: 'F-22A Raptor', role: 'Tarnkappen-Kampfjet (2x F119)', category: 'fighter',
      desc: 'Echte 6-DOF Aerodynamik: 29.3 t, 2x 156 kN Nachbrenner, Supercruise M1.6, +9G Fly-By-Wire, Schubvektorsteuerung bis 55° AoA.',
      model: './assets/flight/jet-f22.glb', targetLen: 18.92,
      engines: 2, abDetent: 0.85,
      length: 18.92, span: 13.56, height: 5.08, wingArea: 78.04, chord: 6.4,
      mass: { empty: 19700, typical: 27500, fuelCapacity: 8200, fuelTypical: 6800 },
      inertia: { roll: 60000, pitch: 245000, yaw: 290000 },
      aero: {
        CLalpha: 4.0, alpha0: -1.5,
        CLalphaMach: { x: [0, 0.8, 1.0, 1.2, 1.5, 2.0], y: [1, 1.08, 1.05, 0.92, 0.78, 0.62] },
        CLmax: 1.9, CLmaxMach: { x: [0.3, 0.6, 0.9, 1.2, 2.0], y: [1, 0.96, 0.88, 0.78, 0.62] },
        stallRound: 12, stallRoundNeg: 5, postStallDrop: 0.75, CLmin: -1.0, CD90: 2.0,
        CD0Mach: { x: [0, 0.8, 0.9, 1.0, 1.1, 1.2, 1.5, 1.8, 2.2], y: [0.0145, 0.0148, 0.017, 0.030, 0.034, 0.034, 0.032, 0.030, 0.029] },
        oswald: 0.80, KMach: { x: [0, 0.8, 1.0, 1.2, 1.5, 2.0], y: [1, 1.05, 1.2, 1.45, 1.85, 2.4] },
        suction: [14, 40], gearCD: 0.022, speedbrakeCD: 0.042, groundEffectLift: 0.09,
        Cm0: 0, CmalphaMach: { x: [0, 0.9, 1.1, 1.5, 2.0], y: [-0.05, -0.07, -0.35, -0.45, -0.40] }, Cmalpha: -0.05,
        Cmq: -4.8, CmdeMach: { x: [0, 1.0, 1.3, 2.0], y: [0.42, 0.44, 0.30, 0.24] }, Cmde: 0.42,
        CmStall: -0.15, CmHighAlpha: { alpha: 52, k: -0.8 },
        Clb: -0.05, Clp: -0.32, Clr: 0.08, Clda: 0.078, CldaMach: { x: [0, 1.0, 1.5, 2.0], y: [1, 0.85, 0.6, 0.45] },
        Cldr: 0.01, ClpStallLoss: 0.35, Cnb: 0.14, CnbAlpha: 30, CnbHighAlphaLoss: 0.55,
        Cnr: -0.32, Cnp: -0.02, Cndr: 0.065, Cnda: -0.003, CYb: -0.9, CYdr: 0.12
      },
      flapDetents: [
        { label: 'AUTO', value: 0, dCL: 0, dCLmax: 0, dCD: 0, dCm: 0 },
        { label: 'LAND', value: 1, dCL: 0.16, dCLmax: 0.12, dCD: 0.018, dCm: -0.02 }
      ],
      engine: {
        thrust: 116000, thrustAB: 156000, dry: F22_DRY, wet: F22_WET,
        idle: 0.06, idleMach: 0.4, idleFloor: 0.10, thrustExp: 1.55,
        n1Idle: 0.66, n1Max: 1.0, accel: [0.22, 0.65], decel: [0.28, 0.6],
        abDelay: 0.35, abRate: 0.9, tsfc: 2.0e-5, tsfcMach: 0.35, tsfcAB: 5.0e-5, ffIdle: 0.12
      },
      fcs: { law: 'fighter', gMax: 9.0, gMin: -3.0, aoaLimit: 50 * DEG, rollRateMax: 210 * DEG, tvc: true },
      gear: { stroke: 0.45, damping: 0.78, rollingFriction: 0.02, brakeFriction: 0.52, lateralFriction: 0.85, maxSink: 5.8 },
      contacts: [
        { kind: 'nose', x: 0, y: 0.0, z: -5.2 },
        { kind: 'main', x: -1.8, y: 0.0, z: 1.1 },
        { kind: 'main', x: 1.8, y: 0.0, z: 1.1 }
      ],
      limits: { vmo: 760 * KT, mmo: 2.25, vapp: 145 * KT, vr: 138 * KT, cruiseTas: 255 },
      ammo: 600, missiles: 8, flares: 16, maxHp: 125,
      engineVisuals: [[-1.15, 0.95, 7.6], [1.15, 0.95, 7.6]],
      wingTips: [[-6.7, 0.85, 2.5], [6.7, 0.85, 2.5]],
      cockpitPos: [0, 2.15, -3.5], chaseDist: 25, chaseHeight: 5.8,
      hasProp: false, hasAfterburner: true, cockpitStyle: 'fighter'
    },

    f16: {
      id: 'f16', name: 'F-16C Viper', role: 'Mehrzweck-Kampfjet (F110-GE)', category: 'fighter',
      desc: 'NASA TP-1538 kalibrierte Aerodynamik: 12 t, 129 kN Nachbrenner, extrem enge Kurvenrate, 26° AoA-Limiter, Fanghaken.',
      model: './assets/flight/jet-f16.glb', targetLen: 15.06,
      engines: 1, abDetent: 0.85,
      length: 15.06, span: 9.96, height: 4.88, wingArea: 27.87, chord: 3.45,
      mass: { empty: 8570, typical: 12000, fuelCapacity: 3200, fuelTypical: 2800 },
      inertia: { roll: 12875, pitch: 75674, yaw: 85552 },
      aero: {
        CLalpha: 4.3, alpha0: -1.2,
        CLalphaMach: { x: [0, 0.8, 1.0, 1.2, 1.5, 2.0], y: [1, 1.06, 1.02, 0.90, 0.76, 0.60] },
        CLmax: 1.74, CLmaxMach: { x: [0.3, 0.6, 0.9, 1.2, 2.0], y: [1, 0.96, 0.88, 0.78, 0.62] },
        stallRound: 10, stallRoundNeg: 5, postStallDrop: 0.9, CLmin: -1.0, CD90: 1.9,
        CD0Mach: { x: [0, 0.6, 0.8, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.5, 2.0], y: [0.0185, 0.0185, 0.019, 0.022, 0.030, 0.043, 0.049, 0.050, 0.049, 0.045, 0.038] },
        oswald: 0.75, KMach: { x: [0, 0.8, 1.0, 1.2, 1.5, 2.0], y: [1, 1.05, 1.25, 1.6, 2.1, 2.8] },
        suction: [12, 35], gearCD: 0.03, speedbrakeCD: 0.055, groundEffectLift: 0.08,
        Cm0: 0, CmalphaMach: { x: [0, 0.8, 0.95, 1.1, 1.4, 2.0], y: [-0.08, -0.1, -0.22, -0.55, -0.65, -0.55] }, Cmalpha: -0.08,
        Cmq: -5.5, CmdeMach: { x: [0, 0.9, 1.2, 2.0], y: [0.55, 0.60, 0.45, 0.32] }, Cmde: 0.55,
        CmStall: -0.3, CmHighAlpha: { alpha: 38, k: -0.6 },
        Clb: -0.06, Clp: -0.35, Clr: 0.10, Clda: 0.085, CldaMach: { x: [0, 1.0, 1.5, 2.0], y: [1, 0.85, 0.6, 0.45] },
        Cldr: 0.012, ClpStallLoss: 0.5, Cnb: 0.20, CnbAlpha: 25, CnbHighAlphaLoss: 0.7,
        Cnr: -0.35, Cnp: -0.03, Cndr: 0.075, Cnda: -0.004, CYb: -1.0, CYdr: 0.15
      },
      flapDetents: [
        { label: 'AUTO', value: 0, dCL: 0, dCLmax: 0, dCD: 0, dCm: 0 },
        { label: 'LAND', value: 1, dCL: 0.18, dCLmax: 0.12, dCD: 0.022, dCm: -0.03 }
      ],
      engine: {
        thrust: 76300, thrustAB: 129000, dry: F16_DRY, wet: F16_WET,
        idle: 0.06, idleMach: 0.4, idleFloor: 0.08, thrustExp: 1.5,
        n1Idle: 0.65, n1Max: 1.0, accel: [0.24, 0.70], decel: [0.30, 0.65],
        abDelay: 0.30, abRate: 1.0, tsfc: 2.1e-5, tsfcMach: 0.35, tsfcAB: 5.2e-5, ffIdle: 0.09
      },
      fcs: { law: 'fighter', gMax: 9.0, gMin: -3.0, aoaLimit: 26 * DEG, rollRateMax: 240 * DEG, tvc: false },
      gear: { stroke: 0.42, damping: 0.75, rollingFriction: 0.02, brakeFriction: 0.50, lateralFriction: 0.85, maxSink: 5.5 },
      contacts: [
        { kind: 'nose', x: 0, y: 0.0, z: -4.2 },
        { kind: 'main', x: -1.3, y: 0.0, z: 0.9 },
        { kind: 'main', x: 1.3, y: 0.0, z: 0.9 }
      ],
      limits: { vmo: 740 * KT, mmo: 2.02, vapp: 142 * KT, vr: 135 * KT, cruiseTas: 235 },
      ammo: 500, missiles: 6, flares: 12, maxHp: 110,
      engineVisuals: [[0, 1.05, 6.85]],
      wingTips: [[-4.85, 0.88, 1.9], [4.85, 0.88, 1.9]],
      cockpitPos: [0, 2.05, -2.5], chaseDist: 22, chaseHeight: 5.2,
      hasProp: false, hasAfterburner: true, cockpitStyle: 'fighter'
    },

    widebody: {
      id: 'widebody', name: 'Skyline A320 / 789', role: 'Passagier-Airliner (2x LEAP-1A)', category: 'airliner',
      desc: 'Echte Airbus FCOM Aerodynamik: 65 t, 2x 120.6 kN Turbofans, 6 Klappenstufen, Umkehrschub (REV), Spoiler & Normal-Law.',
      model: './assets/flight/plane-widebody.glb', targetLen: 37.57,
      engines: 2, abDetent: null,
      length: 37.57, span: 35.80, height: 11.76, wingArea: 122.6, chord: 4.29,
      mass: { empty: 44300, typical: 65000, fuelCapacity: 19000, fuelTypical: 9000 },
      inertia: { roll: 1.35e6, pitch: 3.2e6, yaw: 4.4e6 },
      aero: {
        CLalpha: 5.8, alpha0: -2.1,
        CLalphaMach: { x: [0, 0.4, 0.6, 0.7, 0.78, 0.85, 0.9], y: [1, 1.04, 1.1, 1.15, 1.2, 1.18, 1.1] },
        CLmax: 1.52, CLmaxMach: { x: [0.25, 0.4, 0.55, 0.7, 0.8, 0.9], y: [1, 0.93, 0.8, 0.64, 0.55, 0.46] },
        stallRound: 2.5, stallRoundNeg: 2.5, postStallDrop: 2.3, CLmin: -0.75, CD90: 1.7,
        CD0: 0.019, oswald: 0.82, KMach: { x: [0.6, 0.78, 0.9], y: [1, 1.05, 1.15] }, mdd: 0.80,
        gearCD: 0.020, spoilerCD: 0.095, spoilerCL: 0.65, speedbrakeCD: 0.032, groundEffectLift: 0.11,
        Cm0: 0.05, Cmalpha: -1.1, Cmq: -22, Cmde: 0.55, CmStall: -0.6,
        Clb: -0.12, Clp: -0.45, Clr: 0.12, Clda: 0.075, rollQref: 9000, Cldr: 0.008,
        Cnb: 0.13, Cnr: -0.22, Cnp: -0.04, Cndr: 0.07, Cnda: -0.005, CYb: -0.9, CYdr: 0.18
      },
      flapDetents: [
        { label: '0', value: 0, dCL: 0, dCLmax: 0, dCD: 0, dCm: 0 },
        { label: '1+F', value: 0.29, dCL: 0.30, dCLmax: 0.53, dCD: 0.012, dCm: -0.05 },
        { label: '2', value: 0.48, dCL: 0.48, dCLmax: 0.75, dCD: 0.024, dCm: -0.08 },
        { label: '3', value: 0.72, dCL: 0.64, dCLmax: 0.92, dCD: 0.038, dCm: -0.11 },
        { label: 'FULL', value: 1.0, dCL: 0.82, dCLmax: 1.10, dCD: 0.072, dCm: -0.16 }
      ],
      engine: {
        thrust: 120600, dry: AIRLINER_THRUST,
        idle: 0.05, idleMach: 0.6, idleFloor: 0.02, thrustExp: 1.5,
        n1Idle: 0.21, n1Max: 0.98, accel: [0.12, 0.34], decel: [0.16, 0.40],
        reverseEff: 0.38, reverseMax: 0.78, reverseTime: 1.6,
        tsfc: 1.45e-5, tsfcMach: 0.45, ffIdle: 0.11
      },
      fcs: { law: 'airbus', gMax: 2.5, gMin: -1.0, aoaLimit: 14.5 * DEG, bankProtect: 33 * DEG, bankMax: 65 * DEG, rollRateMax: 28 * DEG },
      gear: { stroke: 0.65, damping: 0.82, rollingFriction: 0.018, brakeFriction: 0.46, lateralFriction: 0.90, maxSink: 4.5 },
      contacts: [
        { kind: 'nose', x: 0, y: 0.0, z: -13.0 },
        { kind: 'main', x: -3.8, y: 0.0, z: 1.4 },
        { kind: 'main', x: 3.8, y: 0.0, z: 1.4 }
      ],
      limits: { vmo: 350 * KT, mmo: 0.82, vapp: 136 * KT, vr: 134 * KT, cruiseTas: 195 },
      ammo: 0, missiles: 0, flares: 0, maxHp: 170,
      engineVisuals: [[-5.8, 1.55, -1.0], [5.8, 1.55, -1.0]],
      wingTips: [[-19.2, 3.35, 4.6], [19.2, 3.35, 4.6]],
      cockpitPos: [0, 3.85, -13.6], chaseDist: 54, chaseHeight: 13.0,
      hasProp: false, hasAfterburner: false, cockpitStyle: 'airliner'
    },

    bizjet: {
      id: 'bizjet', name: 'Citation Xpress', role: 'Business-Twin-Jet (Mach 0.90)', category: 'airliner',
      desc: 'Schneller Kurzstrecken- & Alpen-Jet: 15.8 t, 2x 32 kN, hohe Steigleistung, Umkehrschub und wendiges Handling.',
      model: './assets/flight/plane-jet.glb', targetLen: 21.5,
      engines: 2, abDetent: null,
      length: 21.5, span: 20.8, height: 5.8, wingArea: 48.9, chord: 2.5,
      mass: { empty: 10100, typical: 15800, fuelCapacity: 5600, fuelTypical: 3800 },
      inertia: { roll: 145000, pitch: 380000, yaw: 490000 },
      aero: {
        CLalpha: 5.4, alpha0: -1.8,
        CLalphaMach: { x: [0, 0.5, 0.75, 0.88, 0.95], y: [1, 1.05, 1.14, 1.18, 1.08] },
        CLmax: 1.55, CLmaxMach: { x: [0.25, 0.5, 0.75, 0.9], y: [1, 0.92, 0.75, 0.55] },
        stallRound: 3.0, stallRoundNeg: 3.0, postStallDrop: 2.0, CLmin: -0.8, CD90: 1.65,
        CD0: 0.0175, oswald: 0.83, KMach: { x: [0.65, 0.84, 0.95], y: [1, 1.08, 1.25] }, mdd: 0.86,
        gearCD: 0.022, spoilerCD: 0.085, spoilerCL: 0.55, speedbrakeCD: 0.038, groundEffectLift: 0.10,
        Cm0: 0.04, Cmalpha: -0.95, Cmq: -16, Cmde: 0.52, CmStall: -0.5,
        Clb: -0.10, Clp: -0.42, Clr: 0.11, Clda: 0.082, rollQref: 10000, Cldr: 0.010,
        Cnb: 0.14, Cnr: -0.22, Cnp: -0.03, Cndr: 0.072, Cnda: -0.004, CYb: -0.85, CYdr: 0.16
      },
      flapDetents: [
        { label: '0', value: 0, dCL: 0, dCLmax: 0, dCD: 0, dCm: 0 },
        { label: '15°', value: 0.45, dCL: 0.36, dCLmax: 0.52, dCD: 0.018, dCm: -0.06 },
        { label: '35°', value: 1.0, dCL: 0.72, dCLmax: 0.92, dCD: 0.055, dCm: -0.12 }
      ],
      engine: {
        thrust: 34500, dry: AIRLINER_THRUST,
        idle: 0.05, idleMach: 0.6, idleFloor: 0.02, thrustExp: 1.45,
        n1Idle: 0.24, n1Max: 0.99, accel: [0.18, 0.45], decel: [0.22, 0.48],
        reverseEff: 0.36, reverseMax: 0.75, reverseTime: 1.4,
        tsfc: 1.65e-5, tsfcMach: 0.45, ffIdle: 0.045
      },
      fcs: { law: 'airbus', gMax: 3.2, gMin: -1.2, aoaLimit: 16 * DEG, bankProtect: 40 * DEG, bankMax: 70 * DEG, rollRateMax: 52 * DEG },
      gear: { stroke: 0.48, damping: 0.80, rollingFriction: 0.018, brakeFriction: 0.48, lateralFriction: 0.88, maxSink: 4.8 },
      contacts: [
        { kind: 'nose', x: 0, y: 0.0, z: -7.5 },
        { kind: 'main', x: -2.2, y: 0.0, z: 0.9 },
        { kind: 'main', x: 2.2, y: 0.0, z: 0.9 }
      ],
      limits: { vmo: 365 * KT, mmo: 0.90, vapp: 118 * KT, vr: 114 * KT, cruiseTas: 210 },
      ammo: 0, missiles: 0, flares: 0, maxHp: 135,
      engineVisuals: [[-2.0, 2.0, 5.2], [2.0, 2.0, 5.2]],
      wingTips: [[-10.4, 1.55, 2.5], [10.4, 1.55, 2.5]],
      cockpitPos: [0, 2.45, -7.2], chaseDist: 33, chaseHeight: 7.8,
      hasProp: false, hasAfterburner: false, cockpitStyle: 'airliner'
    },

    prop: {
      id: 'prop', name: 'Skyhawk 172', role: 'Propeller-Schulflugzeug (180 PS)', category: 'prop',
      desc: 'Direkte mechanische Steuerung ohne Fly-By-Wire: 1.1 t, echte Propellerschub-Kurve, spuerbarer Stall & sanfter Bodeneffekt.',
      model: './assets/flight/plane-prop.glb', targetLen: 10.6,
      engines: 1, abDetent: null,
      length: 8.28, span: 11.0, height: 2.72, wingArea: 16.2, chord: 1.49,
      mass: { empty: 767, typical: 1090, fuelCapacity: 152, fuelTypical: 110 },
      inertia: { roll: 1285, pitch: 1825, yaw: 2667 },
      aero: {
        CLalpha: 5.14, alpha0: -2.2,
        CLmax: 1.48, stallRound: 3.0, stallRoundNeg: 3.0, postStallDrop: 1.8, CLmin: -0.7, CD90: 1.55,
        CD0: 0.031, oswald: 0.78, gearCD: 0.0, speedbrakeCD: 0.025, groundEffectLift: 0.14,
        Cm0: 0.04, Cmalpha: -0.89, Cmq: -12.4, Cmde: 0.95, CmStall: -0.55,
        Clb: -0.092, Clp: -0.48, Clr: 0.096, Clda: 0.165, Cldr: 0.015, ClpStallLoss: 0.65, wingDrop: 0.03,
        Cnb: 0.065, Cnr: -0.099, Cnp: -0.03, Cndr: 0.068, Cnda: -0.008, CYb: -0.39, CYdr: 0.18
      },
      flapDetents: [
        { label: '0°', value: 0, dCL: 0, dCLmax: 0, dCD: 0, dCm: 0 },
        { label: '10°', value: 0.33, dCL: 0.24, dCLmax: 0.22, dCD: 0.012, dCm: -0.04 },
        { label: '20°', value: 0.67, dCL: 0.44, dCLmax: 0.38, dCD: 0.030, dCm: -0.07 },
        { label: '30°', value: 1.0, dCL: 0.62, dCLmax: 0.50, dCD: 0.056, dCm: -0.10 }
      ],
      engine: {
        thrust: 3250, dry: PROP_THRUST,
        idle: 0.05, idleMach: 0.3, idleFloor: 0.01, thrustExp: 1.15,
        n1Idle: 0.28, n1Max: 1.0, accel: [0.85, 1.4], decel: [0.95, 1.4],
        tsfc: 4.5e-5, tsfcMach: 0.1, ffIdle: 0.004
      },
      fcs: { law: 'direct', gMax: 3.8, gMin: -1.5, aoaLimit: 16 * DEG, rollRateMax: 80 * DEG },
      gear: { stroke: 0.32, damping: 0.72, rollingFriction: 0.025, brakeFriction: 0.48, lateralFriction: 0.90, maxSink: 4.2 },
      contacts: [
        { kind: 'nose', x: 0, y: 0.0, z: -2.4 },
        { kind: 'main', x: -1.25, y: 0.0, z: 0.45 },
        { kind: 'main', x: 1.25, y: 0.0, z: 0.45 }
      ],
      limits: { vmo: 160 * KT, mmo: 0.32, vapp: 64 * KT, vr: 55 * KT, cruiseTas: 62 },
      ammo: 0, missiles: 0, flares: 0, maxHp: 95,
      engineVisuals: [[0, 1.3, -4.9]],
      wingTips: [[-6.8, 2.3, -0.3], [6.8, 2.3, -0.3]],
      cockpitPos: [0, 2.05, -0.9], chaseDist: 17.5, chaseHeight: 4.5,
      hasProp: true, hasAfterburner: false, cockpitStyle: 'prop'
    }
  };

  /* ==========================================================================
     3. AERODYNAMICS & POWERPLANT MODELS (APACHE-2.0 GOKYUZU ENGINE)
     ========================================================================== */
  function flapConfig(detents, c, out) {
    const n = detents.length;
    c = clamp(c, 0, n - 1);
    const i = Math.min(Math.floor(c), Math.max(0, n - 2));
    const t = n > 1 ? c - i : 0;
    const a = detents[i], b = detents[Math.min(i + 1, n - 1)];
    out.dCL = lerp(a.dCL || 0, b.dCL || 0, t);
    out.dCLmax = lerp(a.dCLmax || 0, b.dCLmax || 0, t);
    out.dCD = lerp(a.dCD || 0, b.dCD || 0, t);
    out.dCm = lerp(a.dCm || 0, b.dCm || 0, t);
    out.flap = lerp(a.value || 0, b.value || 0, t);
    return out;
  }

  function createAero(spec) {
    const A = spec.aero;
    const S = spec.wingArea, b = spec.span, c = spec.chord;
    const AR = (b * b) / S;
    const K0 = A.K || (1 / (Math.PI * AR * (A.oswald || 0.8)));
    const round = (A.stallRound || 2) * DEG;
    const roundNeg = (A.stallRoundNeg || A.stallRound || 2) * DEG;
    const drop = A.postStallDrop || 2.0;
    const CD90 = A.CD90 || 1.6;
    const alpha0 = (A.alpha0 || 0) * DEG;

    return {
      AR, S, b, c,
      liftParams(M, cfg, out) {
        out.CLa = A.CLalpha * interp1(A.CLalphaMach || 1, M);
        out.dCL = cfg.dCL;
        out.CLmax = (A.CLmax + cfg.dCLmax) * interp1(A.CLmaxMach || 1, M);
        out.CLmin = A.CLmin || -0.8;
        const aLin = alpha0 + (out.CLmax - out.dCL) / out.CLa;
        out.alphaStall = aLin + round;
        out.alphaKnee = aLin - round;
        const aNeg = alpha0 + (out.CLmin - out.dCL) / out.CLa;
        out.alphaStallNeg = aNeg - roundNeg;
        out.alphaKneeNeg = aNeg + roundNeg;
        return out;
      },
      CL(alpha, lp) {
        const plate = CD90 * Math.sin(alpha) * Math.cos(alpha);
        if (alpha > lp.alphaKnee) {
          if (alpha < lp.alphaStall) {
            const d = lp.alphaStall - alpha;
            return lp.CLmax - (lp.CLa * d * d) / (4 * round);
          }
          const post = lp.CLmax - drop * (alpha - lp.alphaStall);
          const w = smoothstep(lp.alphaStall, lp.alphaStall + 50 * DEG, alpha);
          return Math.max(post, plate) * (1 - w) + plate * w;
        }
        if (alpha < lp.alphaKneeNeg) {
          if (alpha > lp.alphaStallNeg) {
            const d = alpha - lp.alphaStallNeg;
            return lp.CLmin + (lp.CLa * d * d) / (4 * roundNeg);
          }
          const post = lp.CLmin + drop * (lp.alphaStallNeg - alpha);
          const w = smoothstep(-lp.alphaStallNeg, -lp.alphaStallNeg + 50 * DEG, -alpha);
          return Math.min(post, plate) * (1 - w) + plate * w;
        }
        return lp.CLa * (alpha - alpha0) + lp.dCL;
      },
      groundEffect(h) {
        const hb = Math.max(h, 0.15) / b;
        if (hb > 1.5) return 1;
        const k = 16 * hb * hb;
        return k / (1 + k);
      },
      drag(st) {
        const { alpha, M, cfg, lp, CL } = st;
        const K = K0 * interp1(A.KMach || 1, M);
        let CD0 = (A.CD0Mach ? interp1(A.CD0Mach, M) : A.CD0) + cfg.dCD
          + st.gear * (A.gearCD || 0.015)
          + st.spoilers * (A.spoilerCD || 0.05)
          + st.speedbrake * (A.speedbrakeCD || 0.045);
        if (A.mdd) {
          const mcrit = A.mdd - 0.108 - 0.1 * (CL - 0.5);
          if (M > mcrit) CD0 += Math.min(0.1, 20 * Math.pow(M - mcrit, 4));
        }
        let CDi = K * CL * CL * st.phiGE;
        if (A.suction && alpha > 0) {
          const loss = smoothstep(A.suction[0] * DEG, A.suction[1] * DEG, alpha);
          const full = CL * Math.tan(Math.min(alpha, 78 * DEG));
          if (full > CDi) CDi += (full - CDi) * loss;
        }
        let CD = CD0 + CDi;
        const aAbs = Math.abs(alpha);
        const aS = alpha >= 0 ? lp.alphaStall : -lp.alphaStallNeg;
        const sep = smoothstep(aS - round, aS + 12 * DEG, aAbs);
        if (sep > 0) {
          const sa = Math.sin(aAbs);
          const plate = CD0 + CD90 * sa * sa;
          if (plate > CD) CD += (plate - CD) * sep;
        }
        CD += 0.5 * Math.abs(Math.sin(st.beta)) * Math.abs(A.CYb || 0.8) * 0.3;
        return CD;
      },
      moments(st, out) {
        const { alpha, beta, M, lp } = st;
        const aAbs = Math.abs(alpha);
        const sa = Math.sin(alpha);
        const Cma = interp1(A.CmalphaMach || A.Cmalpha, M);
        let Cm = (A.Cm0 || 0) + st.cfg.dCm + Cma * sa + (A.Cmq || -10) * st.qhat;
        const over = Math.max(0, alpha - lp.alphaStall);
        Cm += (A.CmStall || -0.5) * Math.min(over, 30 * DEG);
        if (A.CmHighAlpha) Cm += A.CmHighAlpha.k * Math.max(0, alpha - A.CmHighAlpha.alpha * DEG);
        const under = Math.max(0, lp.alphaStallNeg - alpha);
        Cm += -(A.CmStall || -0.5) * Math.min(under, 30 * DEG);
        out.Cm = Cm;
        out.Cmde = interp1(A.CmdeMach || A.Cmde, M) * (1 - 0.45 * smoothstep(25 * DEG, 70 * DEG, aAbs));

        const post = smoothstep(lp.alphaStall - 1 * DEG, lp.alphaStall + 8 * DEG, alpha);
        const Clp = (A.Clp || -0.4) * (1 - (A.ClpStallLoss || 0.6) * post);
        const Cnb = (A.Cnb || 0.1) * (1 - (A.CnbHighAlphaLoss || 0.6) * smoothstep((A.CnbAlpha || 25) * DEG, ((A.CnbAlpha || 25) + 25) * DEG, aAbs));
        out.Cl = (A.Clb || -0.08) * Math.sin(beta) + Clp * st.phat + (A.Clr || 0.1) * st.rhat;
        if (post > 0) out.Cl += (A.wingDrop || 0.02) * post * clamp(Math.sin(beta) * 8 + st.phat * 25, -1, 1);
        out.Cn = Cnb * Math.sin(beta) + (A.Cnr || -0.15) * st.rhat + (A.Cnp || -0.03) * st.phat;
        out.CY = (A.CYb || -0.8) * Math.sin(beta);
        out.CYdr = A.CYdr || 0.1;
        const ae = A.rollQref ? 1 / (1 + st.qbar / A.rollQref) : 1;
        out.Clda = (A.Clda || 0.06) * ae * (1 - 0.6 * post) * interp1(A.CldaMach || 1, M);
        out.Cndr = (A.Cndr || 0.05) * (1 - 0.5 * smoothstep(30 * DEG, 70 * DEG, aAbs));
        out.Cnda = A.Cnda || 0;
        out.Cldr = A.Cldr || 0;
        return out;
      }
    };
  }

  function createPowerplant(spec) {
    const E = spec.engine;
    const count = spec.engines || 1;
    const exp = E.thrustExp || 1.5;
    const accel = E.accel || [0.12, 0.35];
    const decel = E.decel || [0.16, 0.40];
    const hasAB = !!(E.thrustAB && E.wet);
    const hasRev = !!E.reverseEff;

    const st = { x: 0, ab: 0, abTimer: 0, rev: 0, thrust: 0, fuelFlow: 0, n1: E.n1Idle || 0.2, tmil: E.thrust, twet: E.thrustAB || E.thrust, tidle: 0 };

    return {
      st, hasAB, hasRev,
      setSpool(x, ab = 0) {
        st.x = clamp(x, 0, 1);
        st.ab = hasAB ? clamp(ab, 0, 1) : 0;
        st.abTimer = st.ab > 0 ? 1 : 0;
        st.rev = 0;
        st.n1 = (E.n1Idle || 0.2) + ((E.n1Max || 1) - (E.n1Idle || 0.2)) * st.x;
      },
      update(dt, lever, reverseCmd, fuelKg, air) {
        const fuelOk = fuelKg > 0.1;
        st.tmil = E.thrust * interp2(E.dry, air.h, air.M);
        st.twet = hasAB ? E.thrustAB * interp2(E.wet, air.h, air.M) : st.tmil;
        const idleFrac = (E.idle || 0.05) * Math.pow(air.sigma, 0.7) * (1 - air.M / (E.idleMach || 0.6));
        st.tidle = E.thrust * Math.max(idleFrac, -(E.idleFloor || 0.02) * air.sigma);

        if (hasRev) {
          st.rev = moveToward(st.rev, reverseCmd ? 1 : 0, dt / (E.reverseTime || 1.6));
        }

        // Map throttle lever 0..1 -> dry power + afterburner above abDetent
        let power = lever, abCmd = 0;
        if (hasAB && spec.abDetent) {
          if (lever <= spec.abDetent) {
            power = lever / spec.abDetent;
            abCmd = 0;
          } else {
            power = 1;
            abCmd = (lever - spec.abDetent) / (1 - spec.abDetent);
          }
        }
        let xCmd = fuelOk ? Math.pow(clamp(power, 0, 1), 1 / exp) : 0;
        if (st.rev > 0.05 && st.rev < 0.95) xCmd = 0;
        else if (st.rev >= 0.95) xCmd = clamp(Math.max(0.55, power), 0, 1) * (E.reverseMax || 0.78);

        const dx = xCmd - st.x;
        const rate = dx > 0 ? Math.min(dx * 3.5, accel[0] + accel[1] * st.x) : Math.max(dx * 3.5, -(decel[0] + decel[1] * st.x));
        st.x = clamp(st.x + rate * dt, 0, 1);

        if (hasAB && fuelOk && abCmd > 0 && st.x > 0.91 && st.rev === 0) {
          st.abTimer += dt;
          if (st.abTimer < (E.abDelay || 0.35)) abCmd = 0;
        } else if (abCmd <= 0) {
          st.abTimer = 0;
        } else {
          abCmd = 0;
        }
        st.ab = abCmd > st.ab ? Math.min(abCmd, st.ab + dt * (E.abRate || 0.9)) : Math.max(abCmd, st.ab - dt * 2.5);

        const dry = st.tidle + (st.tmil - st.tidle) * Math.pow(st.x, exp);
        let tEach = dry + st.ab * (st.twet - st.tmil);
        if (st.rev > 0) tEach = tEach * (1 - st.rev) - st.rev * (E.reverseEff || 0.36) * Math.max(dry, 0);
        if (!fuelOk) tEach = Math.min(0, st.tidle * 0.4);
        st.thrust = tEach * count;

        const ffDry = (E.ffIdle || 0.08) * Math.sqrt(Math.max(air.delta, 0.05)) + (E.tsfc || 1.6e-5) * Math.max(0, dry) * (1 + (E.tsfcMach || 0.4) * air.M) * Math.sqrt(air.theta);
        const ffAB = st.ab > 0 ? (E.tsfcAB || 5e-5) * st.ab * Math.max(0, st.twet - st.tmil) : 0;
        st.fuelFlow = fuelOk ? (ffDry + ffAB) * count : 0;
        st.n1 = fuelOk ? (E.n1Idle || 0.2) + ((E.n1Max || 1) - (E.n1Idle || 0.2)) * st.x : Math.max(0, st.n1 - dt * 0.2);
        return st.thrust;
      }
    };
  }

  /* ==========================================================================
     4. FULL 6-DOF RIGID-BODY FLIGHT SIMULATOR CLASS (120 HZ SUBSTEPPED)
     ========================================================================== */
  // Reusable scratch vectors/quaternions (zero GC pressure in 120 Hz loop!)
  const _qInv = new THREE.Quaternion();
  const _dq = new THREE.Quaternion();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _vb = new THREE.Vector3();
  const _vw = new THREE.Vector3();
  const _Fb = new THREE.Vector3();
  const _Tb = new THREE.Vector3();
  const _Fw = new THREE.Vector3();
  const _pw = new THREE.Vector3();
  const _rw = new THREE.Vector3();
  const _vc = new THREE.Vector3();
  const _omegaW = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3();

  class FlightBody {
    constructor(specId) {
      this.setAircraft(specId || 'f22');
    }

    setAircraft(specId) {
      const spec = AIRCRAFT_SPECS[specId] || AIRCRAFT_SPECS.f22;
      this.spec = spec;
      this.aero = createAero(spec);
      this.pp = createPowerplant(spec);

      this.pos = new THREE.Vector3(0, 14, 0);
      this.quat = new THREE.Quaternion();
      this.vel = new THREE.Vector3();
      this.omega = new THREE.Vector3(); // body-frame (q=pitch X, r=yaw Y, p=roll Z? NO: Three.js X=pitch, Y=yaw, Z=roll!)
      // NOTE: In Three.js right-handed coords (+X right, +Y up, -Z forward):
      //   +rotation around +X = Nose UP (q > 0)
      //   +rotation around +Y = Nose LEFT (-r, so yaw right = -Y!)
      //   +rotation around +Z = Left wing DOWN (-p, so roll right = -Z!)

      this.mass = spec.mass.typical;
      this.fuel = spec.mass.fuelTypical;
      this.throttle = 0;
      this.gear = 1;
      this.gearDown = true;
      this.flapIndex = 0;
      this.flapPos = 0;
      this.speedbrake = 0;
      this.speedbrakeOn = false;
      this.spoilers = 0;
      this.reverseCmd = false;
      this.brake = false;
      this.autopilot = false;
      this.fbwEnabled = spec.fcs.law !== 'direct';

      this.elevator = 0;
      this.aileron = 0;
      this.rudder = 0;
      this.trim = 0;

      // Telemetry readouts
      this.tas = 0;
      this.ias = 0;
      this.mach = 0;
      this.aoa = 0;      // rad
      this.sideslip = 0; // rad
      this.gForce = 1.0;
      this.vsi = 0;      // ft/min
      this.agl = 0;      // m
      this.heading = 0;  // deg 0..360
      this.pitch = 0;    // rad
      this.roll = 0;     // rad
      this.onGround = true;
      this.stalled = false;
      this.overspeed = false;
      this.gpws = false;
      this.lastTouchdownFpm = 0;
      this.justTouchedDown = false;
      this.justTrappedCarrier = false;
      this.catapultTimer = 0;
      this.gearCompression = [0, 0, 0];
      this.crashed = false;
      this.crashReason = '';
      this.comfort = 100;
      this.invuln = 2.0;

      // Precompute 3-point landing gear spring stiffness & damping for aircraft weight
      const G = spec.gear;
      const W = spec.mass.typical * G0;
      this._wheels = spec.contacts.map((c) => {
        const share = c.kind === 'nose' ? 0.16 : 0.42;
        const k = (W * share) / Math.max(0.12, G.stroke * 0.45);
        const damp = 2 * G.damping * Math.sqrt(k * (spec.mass.typical * share));
        return { kind: c.kind, x: c.x, y: c.y, z: c.z, k, damp, comp: 0, onGround: false };
      });

      this._air = isa(0, {});
      this._cfg = {};
      this._lp = {};
      this._mom = {};
      this._acc = 0;
    }

    resetState(pos, headingRad, airborne, airspeedTas = 0) {
      this.pos.copy(pos);
      this.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -headingRad);
      this.omega.set(0, 0, 0);
      this.crashed = false;
      this.crashReason = '';
      this.comfort = 100;
      this.invuln = 2.5;
      this.catapultTimer = 0;
      this.reverseCmd = false;
      this.speedbrakeOn = false;
      this.speedbrake = 0;
      this.spoilers = 0;
      this.brake = false;
      this.autopilot = false;
      this.trim = 0;
      this.fuel = this.spec.mass.fuelTypical;
      this.justTouchedDown = false;
      this.justTrappedCarrier = false;

      if (airborne) {
        const tas = airspeedTas || this.spec.limits.cruiseTas;
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat);
        this.vel.copy(fwd).multiplyScalar(tas);
        this.onGround = false;
        this.gearDown = false;
        this.gear = 0;
        this.throttle = this.spec.category === 'fighter' ? 0.68 : 0.62;
        this.pp.setSpool(0.75, 0);
        // Set small positive trim AoA (~2 deg) so aircraft starts smoothly trimmed in level flight!
        const trimPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 2.0 * DEG);
        this.quat.multiply(trimPitch);
      } else {
        this.vel.set(0, 0, 0);
        this.onGround = true;
        this.gearDown = true;
        this.gear = 1;
        this.throttle = 0;
        this.pp.setSpool(0, 0);
      }
      this.tas = this.vel.length();
      this.ias = casFromTas(this.tas, this.pos.y);
      this.mach = this.tas / isa(this.pos.y, this._air).a;
    }

    /**
     * Advance real 6-DOF physics by frame dt using fixed 120 Hz substeps.
     * input: { pitch (-1..1, + nose up), roll (-1..1, + roll right), yaw (-1..1, + yaw right),
     *          wind (Vector3), target (optional {x,y,z} for AP) }
     * surfaceFn(x, z) -> { y, onRunway, airport, isWater, isCarrier }
     */
    step(frameDt, input, surfaceFn) {
      if (this.crashed) return;
      this.justTouchedDown = false;
      this.justTrappedCarrier = false;
      this.invuln = Math.max(0, this.invuln - frameDt);

      const H = 1 / 120;
      this._acc = Math.min(this._acc + Math.min(frameDt, 0.05), 0.06);
      while (this._acc >= H) {
        this._substep(H, input, surfaceFn);
        this._acc -= H;
        if (this.crashed) break;
      }
    }

    _substep(dt, input, surfaceFn) {
      const spec = this.spec;
      const aero = this.aero;
      const A = spec.aero;

      // 1. Update slow mechanical actuators (flaps, gear, speedbrake)
      this.flapPos = moveToward(this.flapPos, this.flapIndex, dt * 0.45);
      this.gear = moveToward(this.gear, this.gearDown ? 1 : 0, dt * 0.35);
      this.speedbrake = moveToward(this.speedbrake, this.speedbrakeOn ? 1 : 0, dt * 0.85);
      const groundSpoilersTarget = (this.onGround && (this.brake || this.reverseCmd) && this.tas > 22 && spec.category === 'airliner') ? 1 : 0;
      this.spoilers = moveToward(this.spoilers, Math.max(groundSpoilersTarget, this.speedbrake * (spec.category === 'airliner' ? 0.35 : 0)), dt * 2.2);

      // 2. Atmosphere & Body-Frame Airspeed
      const air = isa(this.pos.y, this._air);
      air.h = Math.max(0, this.pos.y);

      const wind = input.wind;
      _vw.copy(this.vel);
      if (wind) _vw.sub(wind);

      _qInv.copy(this.quat).invert();
      _vb.copy(_vw).applyQuaternion(_qInv); // body velocity: forward = -_vb.z, right = _vb.x, up = _vb.y

      const uFwd = -_vb.z; // + forward
      const vRight = _vb.x; // + right
      const wDown = -_vb.y; // + downward (standard aero convention: alpha = atan2(wDown, uFwd)!)
      const V = _vb.length();
      const M = V / air.a;
      air.M = M;
      const qbar = 0.5 * air.rho * V * V;

      const alpha = V > 4 ? Math.atan2(wDown, Math.max(Math.abs(uFwd), 0.5) * (uFwd >= 0 ? 1 : -1)) : 0;
      const beta = V > 4 ? Math.asin(clamp(vRight / V, -1, 1)) : 0;

      // Attitude angles
      _euler.setFromQuaternion(this.quat, 'YXZ');
      this.pitch = _euler.x;
      this.roll = -_euler.z; // + roll right!
      this.heading = ((-_euler.y * RAD) % 360 + 360) % 360;

      // Surface info & ground height
      const surf = surfaceFn(this.pos.x, this.pos.z);
      const agl = Math.max(0, this.pos.y - surf.y);
      this.agl = agl;

      // 3. Powerplant & Fuel
      const thrustN = this.pp.update(dt, this.throttle, this.reverseCmd && this.onGround, this.fuel, air);
      this.fuel = Math.max(0, this.fuel - this.pp.st.fuelFlow * dt);
      this.mass = spec.mass.empty + Math.max(0, this.spec.mass.typical - spec.mass.empty - spec.mass.fuelTypical) + this.fuel;

      // 4. Aerodynamic Coefficients (Lift, Drag, Moments)
      const cfg = flapConfig(spec.flapDetents, this.flapPos, this._cfg);
      const lp = aero.liftParams(M, cfg, this._lp);
      const phiGE = aero.groundEffect(agl + 1.5);
      let CL = aero.CL(alpha, lp);
      CL *= 1 + (A.groundEffectLift || 0.08) * (1 - phiGE);
      if (this.spoilers > 0 && A.spoilerCL) CL -= this.spoilers * A.spoilerCL * 0.4;

      const aeroSt = {
        alpha, beta, M, CL, phiGE, gear: this.gear, spoilers: this.spoilers, speedbrake: this.speedbrake,
        cfg, lp, qbar,
        // Non-dimensional body angular rates: p = roll right (-omega.z), q = pitch up (+omega.x), r = yaw right (-omega.y)
        phat: V > 8 ? (-this.omega.z * aero.b) / (2 * V) : 0,
        qhat: V > 8 ? (this.omega.x * aero.c) / (2 * V) : 0,
        rhat: V > 8 ? (-this.omega.y * aero.b) / (2 * V) : 0
      };
      const CD = aero.drag(aeroSt);
      const mom = aero.moments(aeroSt, this._mom);

      // 5. Fly-By-Wire (FCS) / Autopilot / Direct Control Allocation
      let pitchStick = input.pitch || 0;
      let rollStick = input.roll || 0;
      let yawStick = input.yaw || 0;

      if (this.autopilot && !this.onGround) {
        if (Math.abs(pitchStick) > 0.35 || Math.abs(rollStick) > 0.35) {
          this.autopilot = false;
        } else {
          // Autopilot: hold wings level / steer toward active target & hold target altitude
          let targetRoll = 0, targetPitch = 0;
          if (input.target) {
            const dx = input.target.x - this.pos.x;
            const dz = input.target.z - this.pos.z;
            const desiredHdg = (Math.atan2(dx, -dz) * RAD + 360) % 360;
            let hdgErr = desiredHdg - this.heading;
            if (hdgErr > 180) hdgErr -= 360;
            if (hdgErr < -180) hdgErr += 360;
            const maxBank = spec.category === 'fighter' ? 42 * DEG : 24 * DEG;
            targetRoll = clamp(hdgErr * DEG * 1.1, -maxBank, maxBank);
            const altErr = input.target.y - this.pos.y;
            targetPitch = clamp(altErr * 0.0025, -10 * DEG, 12 * DEG);
          }
          rollStick = clamp((targetRoll - this.roll) * 2.0, -0.75, 0.75);
          pitchStick = clamp((targetPitch - this.pitch) * 2.5, -0.65, 0.65);
        }
      }

      // Compute elevator / aileron / rudder deflections (-1..+1)
      let deCmd = pitchStick;
      let daCmd = rollStick;
      let drCmd = yawStick;

      if (this.fbwEnabled && !this.onGround && V > 18) {
        const fcs = spec.fcs;
        const pCur = -this.omega.z; // + roll right
        const qCur = this.omega.x;  // + pitch up
        const rCur = -this.omega.y; // + yaw right

        if (fcs.law === 'fighter') {
          // F-16 / F-22 G-Command + Hard +9G/-3G Limiter + AoA Limiter + Auto-Trim 1G!
          const gTarget = pitchStick >= 0 ? (1.0 + pitchStick * (fcs.gMax - 1.0)) : (1.0 + pitchStick * (1.0 - fcs.gMin));
          const gErr = gTarget - this.gForce;
          const speedBlend = smoothstep(35, 95, V);
          const qTarget = pitchStick * 1.15;
          let pitchLaw = lerp((qTarget - qCur) * 0.9, gErr * 0.16 - qCur * 0.52, speedBlend);
          if (this.gForce > fcs.gMax * 0.92) pitchLaw -= (this.gForce - fcs.gMax * 0.92) * 0.72;
          if (this.gForce < fcs.gMin * 0.92) pitchLaw += (fcs.gMin * 0.92 - this.gForce) * 0.72;
          // AoA Limiter protection
          let aoaPush = 0;
          if (alpha > fcs.aoaLimit * 0.82) {
            aoaPush = -clamp((alpha - fcs.aoaLimit * 0.82) / (fcs.aoaLimit * 0.25), 0, 1.4);
          }
          // Auto-trim integrator when stick near center
          if (Math.abs(pitchStick) < 0.06 && Math.abs(this.roll) < 1.2) {
            this.trim = clamp(this.trim + (1.0 / Math.max(0.45, Math.cos(this.roll)) - this.gForce) * dt * 0.14 - qCur * dt * 0.25, -0.45, 0.45);
          }
          deCmd = clamp(this.trim + pitchLaw + aoaPush, -1, 1);

          // Roll-rate command
          const pTarget = rollStick * fcs.rollRateMax;
          daCmd = clamp((pTarget - pCur) * 0.55, -1, 1);

          // Automatic turn coordination + Yaw Damper
          drCmd = clamp(yawStick - beta * 1.8 - rCur * 0.9, -1, 1);
        } else if (fcs.law === 'airbus') {
          // Airbus C* Normal Law: smooth pitch-rate/G hold, bank protection (33 deg), yaw damper
          const qTarget = pitchStick * 0.42;
          let pitchLaw = (qTarget - qCur) * 1.45;
          if (Math.abs(pitchStick) < 0.06) {
            // Auto-trim 1G flight path hold
            this.trim = clamp(this.trim + (1.0 - this.gForce) * dt * 0.22 - qCur * dt * 0.4, -0.5, 0.5);
            pitchLaw = -qCur * 1.8;
          }
          if (alpha > fcs.aoaLimit) pitchLaw -= (alpha - fcs.aoaLimit) * 4.5;
          deCmd = clamp(this.trim + pitchLaw, -1, 1);

          // Bank-angle protection: return gently to 33° if released beyond 33°
          let pTarget = rollStick * fcs.rollRateMax;
          if (Math.abs(rollStick) < 0.06 && Math.abs(this.roll) > fcs.bankProtect) {
            pTarget = -Math.sign(this.roll) * (Math.abs(this.roll) - fcs.bankProtect) * 0.9;
          } else if (Math.abs(this.roll) > fcs.bankMax && Math.sign(rollStick) === Math.sign(this.roll)) {
            pTarget = 0;
          }
          daCmd = clamp((pTarget - pCur) * 1.15, -1, 1);
          drCmd = clamp(yawStick - beta * 2.4 - rCur * 1.35, -1, 1);
        }
      } else {
        // Direct mechanical control (Skyhawk 172 or FBW off!) + gentle yaw damping
        deCmd = clamp(pitchStick + this.trim, -1, 1);
        daCmd = clamp(rollStick, -1, 1);
        drCmd = clamp(yawStick - beta * 0.35, -1, 1);
      }

      // Actuator lag (control surfaces don't teleport!)
      this.elevator = moveToward(this.elevator, deCmd, dt * 8.5);
      this.aileron = moveToward(this.aileron, daCmd, dt * 10.0);
      this.rudder = moveToward(this.rudder, drCmd, dt * 7.5);

      // 6. Aerodynamic Forces in Body Frame (+X right, +Y up, -Z forward)
      const qS = qbar * aero.S;
      const liftN = qS * CL;
      const dragN = qS * CD;
      const sideN = qS * (mom.CY + mom.CYdr * this.rudder);

      const ca = Math.cos(alpha), sa = Math.sin(alpha);
      // Convert wind-axis Lift (+up perpendicular to airflow) & Drag (-along airflow) to Body Frame:
      // Forward force (-Z body) = Thrust + Lift*sin(alpha) - Drag*cos(alpha)
      // Upward force (+Y body)  = Lift*cos(alpha) + Drag*sin(alpha)
      const fForward = thrustN + liftN * sa - dragN * ca;
      const fUp = liftN * ca + dragN * sa;
      const fRight = sideN;

      _Fb.set(fRight, fUp, -fForward);

      // Compute G-Force (load factor along aircraft +Y dorsal axis)
      this.gForce = clamp(fUp / (this.mass * G0), -4.5, 11.5);

      // 7. Aerodynamic Moments in Body Frame (Three.js right-handed axes!)
      //   Pitch (+X): +Cm -> nose UP
      //   Yaw   (+Y): +Cn is yaw right -> Three.js +Y is yaw LEFT, so Ty = -N!
      //   Roll  (+Z): +Cl is roll right -> Three.js +Z is roll LEFT, so Tz = -L!
      const CmTot = mom.Cm + mom.Cmde * this.elevator;
      const ClTot = mom.Cl + mom.Clda * this.aileron + mom.Cldr * this.rudder;
      const CnTot = mom.Cn + mom.Cndr * this.rudder + mom.Cnda * this.aileron;

      let Tx = qS * aero.c * CmTot;
      let Ty = -qS * aero.b * CnTot;
      let Tz = -qS * aero.b * ClTot;

      // F-22 Thrust Vectoring (gives real post-stall pitch & yaw authority from engine thrust!)
      if (spec.fcs.tvc && thrustN > 2000) {
        Tx += thrustN * 0.24 * this.elevator * 6.5;
        Ty -= thrustN * 0.12 * this.rudder * 6.0;
      }
      // Propwash over tail for Skyhawk 172 (allows elevator/rudder authority at low takeoff speed!)
      if (spec.hasProp && thrustN > 100) {
        const pwQ = thrustN * 0.28;
        Tx += pwQ * this.elevator * 1.4;
        Ty -= pwQ * this.rudder * 1.1;
      }

      _Tb.set(Tx, Ty, Tz);

      // Transform aero forces to World Frame and add Gravity
      _Fw.copy(_Fb).applyQuaternion(this.quat);
      _Fw.y -= this.mass * G0;

      // 8. 3-Point Spring-Damper Landing Gear Physics (Ground / Runway / Carrier Deck!)
      let wheelsOnGround = 0;
      const wasOnGround = this.onGround;
      const G = spec.gear;
      _omegaW.copy(this.omega).applyQuaternion(this.quat);

      if (this.gear > 0.65 && agl < 6.5) {
        for (let i = 0; i < this._wheels.length; i++) {
          const w = this._wheels[i];
          // Local contact position relative to CG
          _rw.set(w.x, w.y - 0.15, w.z).applyQuaternion(this.quat);
          _pw.copy(this.pos).add(_rw);
          const wSurf = surfaceFn(_pw.x, _pw.z);
          const pen = (wSurf.y + 0.18) - _pw.y;

          if (pen > 0) {
            if (wSurf.isWater) {
              this._crash('WASSERUNG GESCHEITERT — Flugzeug ist im Meer abgestuerzt.');
              return;
            }
            wheelsOnGround++;
            w.onGround = true;
            w.comp = clamp(pen / G.stroke, 0, 1.4);
            this.gearCompression[i] = w.comp;

            // Point velocity at wheel contact: v_c = v + omega x r
            _vc.crossVectors(_omegaW, _rw).add(this.vel);
            // Check hard touchdown impact
            if (!wasOnGround && this.invuln <= 0 && -_vc.y > G.maxSink * 1.35) {
              this._crash(`HARTER AUFSCHLAG — Sinkrate ${Math.round(-_vc.y * 196.85)} ft/min ueberschreitet Fahrwerkslimit!`);
              return;
            }
            // Spring + Damper normal force
            let Fn = Math.max(0, w.k * pen - w.damp * _vc.y);
            if (pen > G.stroke) Fn += w.k * (pen - G.stroke) * 4.5; // bump stop

            // Tire friction (longitudinal rolling/braking + lateral cornering)
            _fwd.set(0, 0, -1).applyQuaternion(this.quat);
            _fwd.y = 0;
            if (_fwd.lengthSq() > 1e-4) _fwd.normalize();
            else _fwd.set(0, 0, -1);

            // Nosewheel steering
            if (w.kind === 'nose') {
              const steerAng = -clamp((input.yaw || 0) + (input.roll || 0) * 0.6, -1, 1) * 32 * DEG * clamp(1 - this.tas / 45, 0.18, 1);
              _fwd.applyAxisAngle(new THREE.Vector3(0, 1, 0), steerAng);
            }
            _right.set(-_fwd.z, 0, _fwd.x);

            const vLong = _vc.dot(_fwd);
            const vLat = _vc.dot(_right);
            const muRoll = (wSurf.onRunway ? G.rollingFriction : G.rollingFriction * 3.2) + (this.brake ? G.brakeFriction : 0);
            const fLong = -clamp(vLong * 2.5, -1, 1) * muRoll * Fn;
            const fLat = -clamp(vLat * 0.85, -1, 1) * G.lateralFriction * Fn;

            // Total wheel force in world frame
            const wx = _fwd.x * fLong + _right.x * fLat;
            const wy = Fn;
            const wz = _fwd.z * fLong + _right.z * fLat;
            _Fw.x += wx; _Fw.y += wy; _Fw.z += wz;

            // Torque from wheel force r x F (converted to body frame)
            const txW = _rw.y * wz - _rw.z * wy;
            const tyW = _rw.z * wx - _rw.x * wz;
            const tzW = _rw.x * wy - _rw.y * wx;
            _pw.set(txW, tyW, tzW).applyQuaternion(_qInv);
            _Tb.add(_pw);
          } else {
            w.onGround = false;
            w.comp = 0;
            this.gearCompression[i] = 0;
          }
        }
      } else {
        for (let i = 0; i < this._wheels.length; i++) {
          this._wheels[i].onGround = false;
          this._wheels[i].comp = 0;
          this.gearCompression[i] = 0;
        }
      }

      // Belly / Gear-up Crash Check!
      if (this.pos.y < surf.y - 0.35 && this.invuln <= 0) {
        if (surf.isWater) {
          this._crash('ABSTURZ INS MEER — Halte im Anflug genug Hoehe.');
        } else if (this.gear < 0.65) {
          this._crash('BAUCHLANDUNG — Fahrwerk war nicht ausgefahren [G]!');
        } else {
          this._crash('GELAENDEKOLLISION — Zu steiler oder zu harter Aufschlag.');
        }
        return;
      }

      this.onGround = wheelsOnGround > 0;

      // Detect fresh Touchdown & Carrier Arrestor Wire Trap!
      if (this.onGround && !wasOnGround) {
        this.lastTouchdownFpm = Math.round(Math.abs(Math.min(0, this.vel.y * 196.85)));
        this.justTouchedDown = true;
        if (surf.isCarrier && this.tas > 22) {
          this.justTrappedCarrier = true;
        }
      }

      // Carrier Catapult Launch & Arrestor Wire Deceleration!
      if (this.onGround && surf.isCarrier) {
        if (this.throttle > 0.82 && this.catapultTimer <= 0 && this.tas < 35 && !this.brake) {
          this.catapultTimer = 1.85;
        }
        if (this.catapultTimer > 0) {
          this.catapultTimer -= dt;
          _fwd.set(0, 0, -1).applyQuaternion(this.quat);
          _Fw.addScaledVector(_fwd, this.mass * 46.0); // ~4.6 G steam catapult impulse!
        }
        if (this.justTrappedCarrier || (this.brake && this.tas > 8 && this.throttle < 0.3)) {
          // Arrestor cable smoothly halts fighter in ~90m on deck
          _Fw.addScaledVector(this.vel, -this.mass * 2.2);
        }
      }

      // 9. Integrate Linear & Angular Momentum (Symplectic Euler at 120 Hz)
      this.vel.addScaledVector(_Fw, dt / this.mass);
      this.pos.addScaledVector(this.vel, dt);

      // Floor clamp when on gear to prevent ground tunneling
      if (this.onGround && this.pos.y < surf.y - 0.15) {
        this.pos.y = surf.y - 0.15;
        if (this.vel.y < 0) this.vel.y = 0;
      }

      // Rotational integration: alpha_body = I^-1 * (T - omega x (I * omega))
      const Ix = spec.inertia.pitch;
      const Iy = spec.inertia.yaw;
      const Iz = spec.inertia.roll;
      const wx = this.omega.x, wy = this.omega.y, wz = this.omega.z;
      const ax = (_Tb.x - (wy * Iz * wz - wz * Iy * wy)) / Ix;
      const ay = (_Tb.y - (wz * Ix * wx - wx * Iz * wz)) / Iy;
      const az = (_Tb.z - (wx * Iy * wy - wy * Ix * wx)) / Iz;

      this.omega.x = clamp(this.omega.x + ax * dt, -4.5, 4.5);
      this.omega.y = clamp(this.omega.y + ay * dt, -3.5, 3.5);
      this.omega.z = clamp(this.omega.z + az * dt, -6.5, 6.5);

      // Extra ground rotational damping so aircraft settles stably on wheels
      if (this.onGround) {
        this.omega.multiplyScalar(Math.max(0, 1 - dt * 5.0));
      }

      // Quaternion derivative: q' = 0.5 * q * (wx, wy, wz, 0)
      const q = this.quat;
      const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      const hdt = 0.5 * dt;
      q.x += ( qw * wx + qy * wz - qz * wy) * hdt;
      q.y += ( qw * wy + qz * wx - qx * wz) * hdt;
      q.z += ( qw * wz + qx * wy - qy * wx) * hdt;
      q.w += (-qx * wx - qy * wy - qz * wz) * hdt;
      q.normalize();

      // 10. Update Telemetry & Aviation Warnings
      this.tas = this.vel.length();
      this.ias = casFromTas(this.tas, this.pos.y);
      this.mach = this.tas / air.a;
      this.aoa = alpha;
      this.sideslip = beta;
      this.vsi = this.vel.y * 196.8504; // m/s -> ft/min
      this.stalled = !this.onGround && V > 10 && (alpha > lp.alphaStall * 0.92);
      this.overspeed = this.ias > spec.limits.vmo * 1.04 || this.mach > spec.limits.mmo * 1.03;
      this.gpws = !this.onGround && agl < 110 && this.vsi < -1100 && !this.gearDown;

      if (spec.category !== 'fighter' && !this.onGround) {
        const bankDeg = Math.abs(this.roll * RAD);
        if (bankDeg > 38 || Math.abs(this.gForce - 1) > 0.85) {
          this.comfort = Math.max(0, this.comfort - dt * 4.5);
        } else {
          this.comfort = Math.min(100, this.comfort + dt * 0.6);
        }
      }
    }

    _crash(reason) {
      this.crashed = true;
      this.crashReason = reason;
      this.vel.set(0, 0, 0);
      this.omega.set(0, 0, 0);
    }
  }

  /* ==========================================================================
     5. PROPORTIONAL NAVIGATION (PN) MISSILE GUIDANCE (DOGFIGHT-SANDBOX STYLE)
     ========================================================================== */
  const _relPos = new THREE.Vector3();
  const _relVel = new THREE.Vector3();
  const _omegaLOS = new THREE.Vector3();
  const _aCmd = new THREE.Vector3();
  const _vDir = new THREE.Vector3();

  function stepProportionalNavMissile(ms, dt) {
    // Burn phase (first 3.5s rocket motor) + coast phase with aerodynamic drag
    ms.age = (ms.age || 0) + dt;
    const burning = ms.age < 3.8;
    const speed = ms.vel.length();
    const air = isa(ms.pos.y, _airTmp);
    const qbar = 0.5 * air.rho * speed * speed;

    _vDir.copy(ms.vel).normalize();
    const thrust = burning ? (ms.thrustAccel || 195) : 0;
    const drag = (0.00028 * qbar); // scaled Cd*S/m for slim AIM-9X/AIM-120
    const nextSpeed = clamp(speed + (thrust - drag) * dt, 90, ms.maxSpeed || 780);

    if (ms.target && ms.target.alive !== false) {
      _relPos.subVectors(ms.target.pos, ms.pos);
      const R2 = Math.max(_relPos.lengthSq(), 25);
      const tVel = ms.target.vel || new THREE.Vector3();
      _relVel.subVectors(tVel, ms.vel);
      // LOS angular rate: omega_LOS = (R x V_rel) / |R|^2
      _omegaLOS.crossVectors(_relPos, _relVel).divideScalar(R2);
      // Proportional navigation lateral acceleration: a_c = N * (omega_LOS x v_missile)
      const N = ms.navGain || 4.2;
      _aCmd.crossVectors(_omegaLOS, ms.vel).multiplyScalar(N);
      // Clamp max lateral G (AIM-9X ~ 32G, enemy missile ~ 16G)
      const maxAccel = (ms.maxG || 28) * G0;
      const aLen = _aCmd.length();
      if (aLen > maxAccel) _aCmd.multiplyScalar(maxAccel / aLen);
      ms.vel.addScaledVector(_aCmd, dt);
    }
    // Gravity pull on missile + maintain airspeed along velocity direction
    ms.vel.y -= G0 * 0.5 * dt;
    ms.vel.normalize().multiplyScalar(nextSpeed);
    ms.pos.addScaledVector(ms.vel, dt);
    return burning;
  }

  root.WolkenbrecherPhysics = {
    DEG, RAD, KT, FT, G0, RHO0, A0,
    isa, casFromTas,
    AIRCRAFT_SPECS,
    FlightBody,
    stepProportionalNavMissile
  };
})(window);
