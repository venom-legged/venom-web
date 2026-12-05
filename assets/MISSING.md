# Restored videos

The original clips were never committed and the local copies were lost in the split from the main repo. They have since been rebuilt:

- `assets/video/venom_*.mp4`: re-encoded from the phone originals.
- `assets/video/real/*.mp4`: cut and re-encoded from the phone originals. Each source clip was found by comparing frames with the poster `.jpg` next to it; the start of each clip is the poster frame, and lengths follow the durations on the pages. The weakest matches are `step_a` (the three cloth-slope takes look alike, so a/b/c may be swapped), `bench_a` and `plaza_b`.
- `assets/img/*.mp4`: simulation clips re-rendered from the main repo, see `SIM_CLIPS.md`.

Nothing is known to be missing. To check, compare every `.mp4` named in `*.html` and `js/*.js` with the files under `assets/`.
