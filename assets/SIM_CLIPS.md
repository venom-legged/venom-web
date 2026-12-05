# Simulation clips

The original clips were lost, so these were re-rendered from the main Venom repo
(960x540, 30 fps, no CoM trail, no audio, cut at 60 s, encoded with ffmpeg x264 crf 27).
The original run settings were not recorded, so the terrain heights, gaits and stance for
the terrain clips are best guesses. They are not the exact runs the clips came from.

Run from the main repo as `.venv/bin/python sim/run_gait.py <args> --no-trail --video <name>.mp4`:

| Clip | Args |
| --- | --- |
| sim_creep | `--gait creep` |
| sim_payload | `--gait creep --payload 0.44` |
| sim_spot | `--gait spot_rotate_left` |
| sim_tall | `--gait creep --stance -24` |
| sim_trot | `--gait trot` |
| sim_turn | `--gait creep_turn_left` |
| terr_bumps | `--gait creep --rough 5 --seconds 60` (same settings as `sim/terrain_sweep.py`; sped up 3x) |
| terr_blocks | `--gait creep --terrain blocks --rough 4 --stance -19 --seconds 60` (as in `sim/terrain_sweep.py`; sped up 3x) |
| terr_hill | `--gait creep --terrain hill --rough 5 --hill-slope 10 --seconds 60` (as in `sim/terrain_sweep.py`; sped up 3x) |
| terr_gravel | `--gait creep --terrain gravel --rough 8 --stance -19 --seconds 90` |
| terr_slope_stock | `--gait creep --slope 15 --on-slope` |
| terr_slope_fix | `--gait creep --slope 15 --on-slope --level` |
| terr_stairs_stock | `--gait creep --terrain stairs --rough 4` (stalls at the first step: that is the point) |
| terr_stairs_fix | `--gait creep --terrain stairs --rough 4 --stance -19` |

The tilted top-view clips used on the Sim 2 Real page (`terr_gravel_top`, `terr_hill_top`, `terr_blocks_top`)
add `--top` to the same run (`sim/demo.py --top` for gravel); that camera sits above the start and the goal, tilted so the bumps show.
The hill, blocks and gravel top-view runs do not reach their goals.
