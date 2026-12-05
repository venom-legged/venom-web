# Venom website

A static, no-backend site for the 12-DOF quadruped Venom: kinematics, gaits, terrain, the MuJoCo model and a sim-to-real comparison, driven by the real CAD model.
Plain HTML, CSS and ES modules; three.js 0.170.0 is vendored in `vendor/` (MIT, licence included).

**Credit.** The inverse kinematics and the robot code are from the Venom project (2018). The site explains that work and does not claim the original derivation. The site and the simulation model were built with AI assistance (Claude).
Licence: MIT. The robot code, simulation and CAD live in the main Venom repository; this repo is only the site.

## Run locally

ES modules and the GLB need an HTTP server (not `file://`):

```bash
python3 -m http.server 8077
```

Then open <http://localhost:8077/>.

## Layout

| Path | What |
| --- | --- |
| `index.html`, `home.js` | overview: stats, real vs simulated, 2D explore tiles |
| `journey.html`, `journey.js` | the build story, 2018 to now |
| `ik.html`, `main.js` | inverse kinematics: one leg, two solutions, reach and limits, the maths |
| `gait.html`, `terrain.html` | gait generation (creep, trot, turning, spot rotate, dynamic creep) and terrain limits |
| `simulation.html`, `simulation.js` | what the physics model contains: loop, actuator, contact, sensor, purpose and known estimates |
| `simulation-results.html`, `simulation-results.js`, `reality.js` | Sim 2 Real: verdict scorecard, footage side by side, calibration bars, robustness table |
| `play.html` | drive the robot yourself |
| `pet.js`, `mascot.js` | mini venoms (overview only, they roam the edges) and the per-page mascot |
| `ik.js`, `constants.js` | shared kinematics port; **generated** constants |
| `rig.js`, `playsim.js`, `ui.js`, `widgets.js`, `hero.js`, `dotpad.js` | 3D rig, kinematic walker, page chrome, gauges, hero |
| `assets/` | rigged CAD (`venom.glb`), photos, hardware footage and simulation clips |
| `tools/`, `verify/` | generator scripts and cross-check, kept for reference; run from the main repo |

Autoplay videos load only while on screen. Keep clips short, and give each a poster.

## Regenerating

`constants.js`, `assets/venom.glb` and `assets/physics.json` are generated from the robot code, simulation and CAD in the main Venom repository, and committed here.
The generators (`tools/`) and the Python-vs-JS cross-check (`verify/`) still live in the main repo, since they import its code. Run them from there, pointing at a checkout of this repo.
See the main repo's README for the exact commands.

## Verification

`verify/crosscheck.py` runs the real Python `getInverse` and `ik.js` on 3,222 targets (uniform, near the reach boundaries, near each servo clamp, special values, gait set-points).
Targets with a discriminant under 1e-6 cm² are ill-conditioned, because the angles scale with its square root. They are reported separately.
See `verify/result.txt` for the numbers.

## What is an addition

The body-pose control in section 4 is not in the original code (its `Transform3D` is unfinished). It uses the same per-leg IK and leaves failing legs unwritten, like `Leg.setLegPos`.
The servo 0–180 clamp is applied outside the IK in the original, and the page shows it the same way.

## One deliberate deviation

The original code has a radial-offset parameter between the hip axis and the femur pivot and sets it to 0, so on the real leg the foot lands about 4.5 cm further out than commanded
(the simulation shows this). For explanation, the page fills that parameter with the bracket length from the CAD model, so the foot lands exactly on the target and there is a single dot.
`ik.js` exports both link sets: `LINKS_ORIGINAL` (as in the robot code, used by `verify/`) and `LINKS` (used by the page). The cross-check still passes against the original.
