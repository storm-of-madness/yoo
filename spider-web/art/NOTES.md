# spider-web — Art Notes

Concept art references for the `spider-web` demo. Generated via Stability AI
`/v2beta/stable-image/generate/core` + `style_preset=fantasy-art`. Party
sprites are drawn on top of these backdrops at runtime — foregrounds are
kept low-contrast so the Canvas 2D figures read on top.

## Visual Pillars

1. **Moonlit silk** — every web surface catches cool silver-blue light. Silk
   is the material, moonlight is the hero light.
2. **Gem-glow as only warm light** — amber / carmine warmth is rare and
   localized (treasure, lanterns, magic, spider-lair blood-red). The wider
   world is cool.
3. **Insect anatomy, not cute** — when creatures appear, they read as actual
   arthropod anatomy (chelicerae, segmented legs, clustered eyes). No chibi,
   no friendly bug.
4. **Silhouette-first** — shapes read at 20px. Thick value contrast between
   figure and ground beats any surface detail.
5. **Paint, not photoreal** — brushy, fantasy-art handling. The game-side
   sprites are flat painted, so backdrops need the same handling to cohere.

## Palette (hex, role)

- `#0b0e1c` — void silk (deepest sky / cave shadow)
- `#1f2a44` — moonlit indigo (mid-ground web atmosphere)
- `#8fb4d8` — silk-silver highlight (strand rim light)
- `#f5d77a` — gem-glow (treasure, lanterns, magic hands — THE warm accent)
- `#d78a3a` — warm mid (campfire, shop interior)
- `#7a1420` — spider carmine (hub lair ambient, fangs, belly)
- `#2b5a3a` — distant pine green (base scene only)
- `#fffaf0` — silk-white (cocoon bodies, dewdrops)

## Shape Language

Silhouettes favor radial geometry — the web's spoke/ring pattern echoes
in every composition (spider leg fan, campfire spokes, arches in the hub).
Line weight is heavy on silhouette edges, thin on interior silk strands.
Figures are roughly isoceles-triangle bodies with round heads; creatures
are elongated horizontal masses with vertical leg-accents. Avoid symmetric
head-on compositions except for the spider lair.

## Files

| File | Pillar served | Notes |
| --- | --- | --- |
| `portrait_fighter.png` | silhouette-first, paint | Warm sword accent (gem-glow on pommel) reads well on dark team panel. |
| `portrait_magician.png` | gem-glow as only warm light | Amber orb in cupped hands is the only warm source — on-brief. |
| `portrait_healer.png` | moonlit silk, paint | Cool palette with tiny warm leaf-lights; gentle weaver vibe. |
| `portrait_spider.png` | insect anatomy | **v2 regen** — v1 returned an orc. Orange/black markings run a touch warmer than the silver brief but anatomy (8 eyes, fangs, bristles) is correct. |
| `scene_hub.png` | spider carmine, silhouette | Red-lit cavern, hanging cocoons, huge spider silhouette above. Two faint figures in mid-ground — harmless, party sprites will draw over them. |
| `scene_monster.png` | moonlit silk, insect anatomy | Giant spider-tree silhouette on a moonlit forest web. Bottom foreground is low-contrast for sprites. |
| `scene_treasure.png` | gem-glow as only warm light | Orb web node with amber gems caught in silk — warmest image in the set. |
| `scene_empty.png` | moonlit silk | Minimal, atmospheric, neutral. Tiny signature artifact at bottom-left corner (can be cropped by CSS or ignored under UI). A small distant figure silhouette exists mid-ground but is faint. |
| `scene_base.png` | gem-glow (lanterns) | Warm camp in cool forest — the narrative "safe" contrast-scene. |
| `banner_cocooned.png` | moonlit silk, hopeless mood | **v3 regen** — v1 had warriors fighting, v2 returned skeletons. v3 settled on four shrouded silk-draped hanging figures. Not tight mummy-cocoons (model resisted) but reads as captive/defeated. Acceptable for a fail-screen banner. |

## Generation Parameters (reproducible)

- Endpoint: `v2beta/stable-image/generate/core`
- `style_preset=fantasy-art`
- `output_format=png`
- Portraits & spider: `aspect_ratio=1:1`
- Scene backgrounds: `aspect_ratio=9:16`
- Banner: `aspect_ratio=3:2`
- Negative prompt (shared across all): `text, watermark, logo, ui, hud, frame, border, modern items, blurry, low-quality, anime, cute, chibi`
- Seeds used only on retries: `portrait_spider=77113`, `banner_cocooned=90821`

## Known Issues / v2 Pass Candidates

- **Spider portrait** palette skews orange — if a cooler, moonlit spider is
  wanted for roster consistency, re-roll with added `cool blue moonlight only,
  no warm colors` and negative `orange, red`.
- **Empty scene** has a ghost figure and a corner signature. Crop 8% from
  each edge if it bothers the implementer, or regen with negative `figure,
  person, silhouette, signature`.
- **Banner cocooned** never produced tight mummy-wrap cocoons; could try
  `generate/ultra` endpoint with a reference image of silk-wrapped prey.
- All portraits include non-trivial background detail (trees, arches). For
  the `#team` roster panel, consider a CSS `border-radius: 50%` + inner
  shadow mask so only the chest-up silhouette reads — backgrounds will
  disappear behind the mask.
