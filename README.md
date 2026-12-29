# Ashif Saheer — Interactive 3D Drift Circuit Portfolio

A cyberpunk night-drive 3D portfolio built with **Three.js**, **TypeScript**, and **Vite**, powered by real portfolio data from [ashiftk423.github.io/ashifportfolio](https://ashiftk423.github.io/ashifportfolio/).

## Highlights
- **True Free-Drive Car Physics:** Forward torque, strong brakes, Reverse gear (`R`), handbrake drifting (`Space`), nitro boost (`Shift`), rolling resistance (stops cleanly at `0 KM/H` when idle), wet-road hydroplane grip, and sliding guardrail collisions.
- **Two Playable Vehicles (`C`):** `INTERCEPTOR-X` coupe (5-twin-spoke alloy wheels, red brake calipers, steering front axle, ground contact shadow, reactive brake light flare) and `AMY-DRONE` quad-rotor (Project Amy tribute).
- **Grounded Wet Cyberpunk City:** Solid curved elevated highway on 46 viaduct pillars, 205 instanced skyscrapers grounded on a wet city floor, animated GLSL raindrop puddles, selective HDR emissive bloom, volumetric light arches, and 4 live LUT color grades (`NOIR`, `BLADE`, `MATRIX`, `CLEAN`).
- **6 Double-Sided Portfolio Billboards:** `IDENTITY`, `SUPERPOWERS` (11 skills), `MASTERPIECES I & II` (12 projects), `CAREER LOG` (6 roles + 3 degrees), and `CERTS & UPLINK` (4 verified certificates + contact & CV PDF).
- **Mobile Optimized:** Multi-touch pedals & steering, optional **Gyroscope tilt steering (`GYRO`)**, smart **Rotate to Landscape** prompt during driving, and a one-tap **Easy Read Full Portfolio** mode for portrait or landscape browsing.
- **Procedural Web Audio:** Multi-gear engine RPM synth, turbo whine, tire screech, reverse beeper, rainfall bed, and speed-scaled wet tire water hiss.

## Local Development
```bash
npm install
npm run dev
```

## Production Build
```bash
npm run build
```

## Controls
- `W` / `↑` — Gas
- `S` / `↓` — Brake / Reverse (`R`)
- `A` / `D` (`←` / `→`) — Steer
- `Space` — Handbrake Drift
- `Shift` — Nitro Boost
- `E` — Read nearby Billboard
- `V` — Switch Camera (`CHASE` / `DRIFT` / `SHOWROOM`)
- `C` — Switch Vehicle (`CAR` / `DRONE`)
- `M` — Toggle Audio
- `Esc` / `P` — Menu, Color Grades & Portfolio Index
