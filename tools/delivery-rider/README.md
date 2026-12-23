# Delivery rider

`scene.mjs` models the rider and his motorbike in 3D and animates every movement. The app does not load it: it plays
`src/assets/images/delivery-rider.webp`, a sheet of 240 x 208 px frames rendered from it, ten to a row.

To change him, edit `scene.mjs` and render the sheet again, in a copy of this folder outside the repo:

```bash
npm install three esbuild
npx esbuild scene.mjs --bundle --format=iife --outfile=scene.js
echo '<!doctype html><script src="scene.js"></script>' > scene.html
# open scene.html in Chrome started with --headless=new --remote-debugging-port=9378 --user-data-dir=<temporary folder>
node render.mjs
```

Save `sheet.png` as WebP (quality 80) over the image above. `PLAN` in `scene.mjs` and `RIDER_FRAMES` in
`src/app/layouts/admin-layout/components/delivery-rider/rider-motion.ts` must list the same movements and frame counts.
`rider-lamp.ts` beside it holds what `lampPoints()` returns in the page's console: where the headlight is on each frame.
