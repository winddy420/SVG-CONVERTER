# SVG Batch Converter

Local-first batch raster-to-vector playground inspired by Vector Magic. Drop a folder full of JPG/PNG/WebP files, tune the conversion knobs, and edit the resulting SVG layers directly in the browser—no installs, no uploads.

## Highlights

- **Batch everything** – enqueue dozens of images at once and process them sequentially with a single click.
- **Tunable pipeline** – adjust palette size, blur radius, minimum detail, smoothing, and max point count per job or per batch.
- **Inline editor** – click any shape inside the generated SVG to change fill/stroke/opacity, duplicate layers, or delete noise before exporting.
- **Live tuning sliders** – open a job’s tuner and drag the knobs; the SVG re-renders immediately with the new settings.
- **Zoom-friendly preview** – dedicated vector pane plus a zoom slider so you can inspect traces without hiding the controls.
- **Dual engines** – switch between ImageTracer (multi-color) and Potrace WASM (mono, high-contrast) per image.
- **ZIP export** – pick multiple formats (SVG/EPS/DXF/PNG/JPG) and download a structured ZIP in one click.
- **One-click export** – download individual SVGs or trigger batched downloads (one file per 150&nbsp;ms to play nicely with the browser).
- **No build step** – everything lives in vanilla HTML/CSS/JS so you can open `index.html` directly.

## Getting Started

1. Open `index.html` in your preferred browser (Chrome/Edge/Safari). No dev server required.
2. Drop/choose multiple raster images inside **Batch Input**; jobs start automatically (use **Convert Selected** later if you tweak settings and want to rerun).
3. Inspect each finished job in **Queue & Results**:
   - The vector preview fills the panel; use **View Original** to overlay the source image for quick comparisons.
   - Hit **Show Tuner** to reveal per-image sliders; drag any knob and the vector result updates instantly while the zoom slider lets you inspect details.
   - Flip between **ImageTracer** and **Potrace** to compare color-aware vs. mono tracing styles.
   - Use the editor drawer to tweak fills/strokes or prune shapes (click a path to select it).
   - Download the cleaned-up SVG via the job button or **Export All** for the whole batch.

## Editing Tips

- Selection outline stays screen-sized thanks to `vector-effect: non-scaling-stroke`, so you can zoom without losing the highlight.
- Deleting a shape immediately updates the underlying SVG string, meaning downloads always reflect your edits.
- Duplicating a shape selects the clone automatically so you can recolor it quickly.

## Implementation Notes

- Vectorization uses a lightweight pipeline: canvas blur ➜ k-means color quantization ➜ small-region merging ➜ marching-squares contour tracing ➜ RDP simplification.
- For high-fidelity needs, flip the **Trace Engine** to ImageTracer.js (MIT) which performs its own palette reduction and path fitting—ideal for line art and engravings.
- For mono engravings, select **Potrace** (WASM build, GPLv2) for classic bitmap-to-path tracing results.
- Same color regions merge into single SVG paths so recoloring entire layers is easier downstream.
- Images now downscale according to the adjustable *Max Dimension* knob (defaults to 1024px on the long edge).

## Testing / Validation

When you open `index.html`, walk through the following quick checks:

- Queue two or more JPG/PNG files and ensure each job flips from *Queued → Processing → Ready*.
- Override a single job via **Tune & Re-Vector** and confirm only that item reruns.
- Click a path, adjust fill/stroke/opacity, and verify downloads capture the edits.
- Use **Export All** and confirm the browser starts a burst of staggered SVG downloads.

## Next Ideas

- Optional Web Worker offload for heavier jobs.
- More advanced editors (boolean ops, drag handles, path smoothing previews).
- Packaging as an Electron desktop app for drag-drop folders + filesystem watching.
