# MEMSCAN

Carter Lim's personal site. A single-page descent: scroll moves a three.js camera from orbit down through a running city to the street, and three stations surface on the way down: who, what he built, how to reach him.

The city is a live simulation: instanced buildings with generated window textures, street traffic with head and tail lights, rain, rooftop neon, fog and post-processing. It never stops.

## Run

```bash
npm install
npm run fonts     # copies the Chakra Petch woff2 files into public/fonts
npm run dev       # http://127.0.0.1:4321
npm run build
npm run preview
npm run typecheck
npm run shots     # Playwright screenshots, console capture, budget checks
```

## Shape

- Astro 6 shell. Every panel is static HTML, readable with JavaScript off.
- React 19 island for the canvas, mounted only after idle or the first scroll.
- three r187 + @react-three/fiber v9 + drei. `postprocessing` for bloom and a custom effect pass (chromatic aberration, grain, scanlines, vignette, row-shift glitch).
- Lenis for smooth scrolling. The descent is a lerped scroll value, 0.06 per frame.
- Reduced motion or no WebGL: static poster plus a stacked document. No camera, no animation.

## Fonts

Chakra Petch, SIL Open Font License, via @fontsource. `public/fonts/OFL.txt` holds the license. The files are copied from the package by `npm run fonts` so they can be preloaded from a stable path.
