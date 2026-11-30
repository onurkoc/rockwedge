# RockWedge

Analysis of rock wedges around underground excavations (tunnels, caverns,
shafts), formed by three intersecting joint sets, running entirely in the
browser.

- Cross-section as a convex polygon with straight edges and arcs; templates
  and import from DXF
- Three joint sets (dip / dip direction), excavation axis (trend / plunge)
- All joint pyramids: largest wedge per pyramid with volume, weight, joint
  areas, apex distance and position around the perimeter
- Stability: falling, sliding on one or two planes; friction, cohesion,
  water pressure, seismic coefficient
- Supports: support pressure (active or passive) and spot bolts with
  orientation efficiency; bolt optimisation
- Modes: characteristic (factor of safety) and SIA 267 (partial factors,
  design verification, required support pressure)
- Views: 2D cross-section, 3D, stereonet, result table; graphic export and
  printable result document

The engineer is responsible for checking the plausibility of the results
and for knowing the limits of the method.

## Run locally

No packages, no build step. Requires Node.js 20 or newer.

```bash
node tools/serve.js
```

Then open http://localhost:8081/app/.

## Tests

```bash
node --test
```

## Structure

- `core/` – calculation kernel (pure JavaScript, no DOM)
- `app/` – user interface
- `tests/` – unit tests and benchmarks
- `tools/` – local server and command line (`tools/run.js`)

## Licence

MIT, see [LICENSE](LICENSE). Three.js (MIT) is included unmodified in
`app/lib/three/` with its own licence.
