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
| terr_bumps | `--gait creep --terrain bumps --rough 3` |
| terr_blocks | `--gait creep_dyn --terrain blocks --rough 2 --seconds 90` |
| terr_hill | `--gait creep_dyn --terrain hill --rough 2 --seconds 90` |
| terr_gravel | `--gait creep --terrain gravel --rough 8 --stance -19 --seconds 90` |
| terr_slope_stock | `--gait creep --slope 15 --on-slope` |
| terr_slope_fix | `--gait creep --slope 15 --on-slope --level` |
| terr_stairs_stock | `--gait creep --terrain stairs --rough 4` (stalls at the first step: that is the point) |
| terr_stairs_fix | `--gait creep --terrain stairs --rough 4 --stance -19` |

The hill, blocks and gravel runs do not reach their goals within 90 s.
