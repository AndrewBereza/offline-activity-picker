# Contributing

The most useful contribution is a good activity. Everything lives in `data/activities.json`.

Contributions are licensed like the part they change: MIT for code, CC BY 4.0 for activity texts and translations. See [LICENSE-CONTENT.md](LICENSE-CONTENT.md).

## Add an activity

Copy an existing entry and change it:

```json
{
  "id": "paper-planes", "kind": "make", "time": [1], "who": "spgk", "where": "i", "energy": [1,2], "cost": 0, "needs": [], "only": [], "places": [],
  "en": {"title":"Fold paper planes and race them","need":"A few sheets of paper.","first":"Fold three different designs. Throw each one three times and mark where the best one lands."},
  "uk": {"title":"Склади паперові літачки й влаштуй перегони","need":"Кілька аркушів паперу.","first":"Склади три різні моделі. Запусти кожну тричі й познач, де приземлилася найкраща."}
}
```

| Field | Meaning |
| --- | --- |
| `id` | Lowercase letters, digits and hyphens. Never change the id of an existing activity: saved ratings and invite links use it. |
| `kind` | `make`, `move`, `explore`, `people`, `fix`, `calm` or `learn`. |
| `time` | Which answers fit: `1` about 30 minutes, `2` one to two hours, `3` half a day. |
| `who` | Letters for who it suits: `s` alone, `p` two people, `g` a group, `k` with kids. |
| `where` | `i` at home, `o` outside the home. |
| `energy` | `1` low, `2` medium, `3` high. |
| `cost` | `0` free, `1` a small spend, `2` costs real money. |
| `needs` | Any of `daylight`, `dry` (fair weather), `power` (mains electricity), `light` (good light, for sharp tools and fine work). |
| `only` | `dark` or `rain`, for activities that make sense only then. Usually empty. |
| `places` | City place categories to show, such as `library` or `park`. See the README for the list. |
| `tags` | Optional. `["nostalgia"]` for things people remember from childhood; these appear under «Згадати дитинство». |
| `uk` | `title`, `need` (what you need) and `first` (the first step). Required. |
| `en` | The same three fields in English. Optional: the site is Ukrainian-only for now. |

Then run `npm test`.

## What makes a good activity

- **It happens away from a screen.** No apps, videos or online lookups in the steps.
- **The first step can be done in ten minutes**, with no shopping trip. It is concrete: an amount, a place, a sentence to say.
- **It is self-contained.** If the step needs a method, the method is in the text and it is correct. Check quantities and instructions by doing them.
- **It is safe.** No open fire, foraging, open-water swimming or thin ice. In Ukraine, keep outdoor activities to streets, parks and marked routes.
- **It fits anyone.** Avoid anything that needs a particular city, season-specific gear most people lack, or a lot of money.
- **Ukrainian text** speaks to one person in the informal "ти" form: «Напиши», «Візьми». Avoid wording that depends on the reader's gender, such as past-tense verbs about them («ти ходив»); rephrase instead («незнайомою вулицею»). A step that is plainly for the whole group may stay plural («Грайте до 11 очок»). Use the typographic apostrophe (’).

## Add a hobby

A hobby in `data/hobbies.json` is a title and an ordered list of activity ids:

```json
{ "id": "drawing", "uk": {"title": "Малювання"}, "en": {"title": "Drawing"}, "steps": ["draw-object", "street-sketch", "watercolour", "plein-air", "gallery"] }
```

- Use at least three steps, and put the easiest first: something that needs nothing bought and takes half an hour.
- Each later step should ask a little more: more time, a tool, leaving the house, other people.
- An activity may belong to more than one hobby.
- Never remove or reorder steps lightly: visitors' progress is counted from the activities they have done.

## Translate or fix text

Interface text is in the `L10N` object near the end of `src/index.html`. Activity text is in `data/activities.json`. Fix it in place and open a pull request.

## Fix a place

Places come from OpenStreetMap. Fix the place there, and the weekly update brings the change in. Do not edit `data/cities/*.json` by hand: the next update overwrites it.
