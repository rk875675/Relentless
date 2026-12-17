# Relentless · Zoe Road mockups

Open `index.html` in a browser. Static HTML/CSS mockups only — not app code. Do not ship them or copy strings from them into the app.

Inter loads from Google Fonts (Segoe UI is the offline fallback). Zoe's photo is `../app-store-v2/assets/coach-zoe.png`.

## Home: one road, drawn for what you race

Same program and same day (lesson 3) for every runner; only the course changes. All three use Concept B's pins, labels, header and Today card.

Scenery is drawn in the app's own style (`mobile/lib/theme.ts`): flat charcoal masses, 1px hairlines, rounded shapes, no texture. Color comes only from the pillar hues (blue `#60a5fa`, cream `#F0E8D0`, gold `#D4AF37`), and purple stays reserved for the pins and the runner's lane. The palette lives in `parts/util.mjs` (`C`); each scene part is one file in `parts/`.

| Event group | Course | Sample race | Sample day |
| --- | --- | --- | --- |
| Marathon | Concept B's road at dusk: the painted blue line, a MILE 26 sign, a water station, bare January trees and a park lamp, a stone arch bridge, and downtown (where it finishes) across the river with its lights in the water | Riverfront Marathon · Sun, Jan 31 | Wed Jan 6, 2027 |
| Track | Semi first person in lane 3 coming off the bend: six lanes, lane numbers, inner rail, stands, banners hanging from the roof, and the lap counter showing 16 (3200 m on a 200 m oval) with its bell at the finish | Northside Indoor Invite · 3200 m · Sat, Jan 30 | Wed Jan 6, 2027 |
| Cross country | Trail over three ridges (it drops out of sight between crests), course flags on stakes, team tents in front of the woods, hardwoods turning gold for October, 2 MI marker, finish line | Lakeside Invitational · 5K · Sat, Oct 3 | Wed Sep 9, 2026 |

Each is shown twice: lesson 3 not started, and today done.

The home screens and course drawings are generated. Edit `build-road.mjs`, then run `node build-road.mjs` from this folder; it rewrites only the `gen:` blocks in `index.html`.

## Travel models (the app's travelling Road)

`node export-travel.mjs` writes `mobile/components/road/travel/models/{marathon,track,xc}.ts` (static art as SVG, road geometry sampled per row, the day -> row mapping of `travel-prototype.html`, repeating paint/props, the finish band) and renders the static backgrounds to `png-travel/bg-*.png`. `node verify-travel.mjs [course] [--days 0,3,12,25] [--no-meet] [--sweep]` runs the app's TypeScript engine against a mock Skia that writes SVG and renders full frames to `png-travel/frame-*.png` (no device needed). `parts-travel/*-travel.mjs` hold the per-course split into static and moving art.

## More screens

1. What do you run?
2. Meet Zoe
3. Meets & races
4. Practice — Later · Jan 19
5. Toolkit — unlocked tools only (lessons 1–2)

Bracketed text is Human Input Needed: `[Degree]`, `[Running background]`, `[Personal detail]`, `[Zoe's practice prompt]`.
