# Venom website

**Live site: <https://venom-legged.github.io/venom-web/>**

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
| `*.html` | the pages, kept at the root so URLs stay short: overview (`index`), `journey`, `ik` (kinematics), `gait`, `terrain`, `simulation`, `simulation-results` (Sim 2 Real), `play` |
| `js/` | ES modules. `ik.js` and `constants.js` are the shared kinematics port and its **generated** constants; `rig.js`, `playsim.js`, `ui.js`, `widgets.js`, `hero.js`, `dotpad.js` are the 3D rig, kinematic walker, page chrome, gauges and hero; `pet.js` and `mascot.js` are the mini venoms; `home.js`, `main.js`, `gait.js`, ... are per-page code |
| `css/style.css` | the one stylesheet |
| `assets/` | rigged CAD (`venom.glb`), `physics.json`, photos, hardware footage and simulation clips |
| `vendor/` | three.js 0.170.0 (MIT) |

Each page declares an import map in its `<head>` that pins `js/` modules to a `?v=` cache-busting version. Bump it when you change a module.

Autoplay videos load only while on screen. Keep clips short, and give each a poster.

Videos are committed as ordinary files (no Git LFS, so deploys do not use LFS bandwidth), and nothing in `.gitignore` excludes them. Keep each clip well under 10 MB; GitHub rejects files over 100 MB. The clips that were missing are listed in `assets/MISSING.md` until they are re-added.

## Regenerating

`constants.js`, `assets/venom.glb` and `assets/physics.json` are generated from the robot code, simulation and CAD in the main Venom repository, and committed here.
The generators and the Python-vs-JS cross-check (`site-tools/` in the main repo) import its code, so they live there and write into a checkout of this repo.

## Verification

The Python-vs-JS IK cross-check (3,222 targets) runs from the main repo. The last result is in the main repo's `site-tools/verify/result.txt`.

## What is an addition

The body-pose control in section 4 is not in the original code (its `Transform3D` is unfinished). It uses the same per-leg IK and leaves failing legs unwritten, like `Leg.setLegPos`.
The servo 0–180 clamp is applied outside the IK in the original, and the page shows it the same way.

## One deliberate deviation

The original code has a radial-offset parameter between the hip axis and the femur pivot and sets it to 0, so on the real leg the foot lands about 4.5 cm further out than commanded
(the simulation shows this). For explanation, the page fills that parameter with the bracket length from the CAD model, so the foot lands exactly on the target and there is a single dot.
`ik.js` exports both link sets: `LINKS_ORIGINAL` (as in the robot code, used by `verify/`) and `LINKS` (used by the page). The cross-check still passes against the original.
