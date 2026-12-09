# Themes

Every theme has a **light** and a **dark** side. Themes are used by:

- the public site, in the theme and colour scheme (System, Light or Dark) chosen under
  **Admin → Appearance**; System follows each visitor's device,
- the admin area, which follows the site unless it has its own theme and scheme (same page),
- albums that use their own theme or scheme (album → Details → Appearance; the defaults for new
  albums are under Settings → Album defaults), and
- PDF invoices, which always use a theme's light side (each invoice has its own style; the default
  is under Invoices → Settings).

Fonts, corner rounding, contrast, text size and spacing are separate from themes: they're set once
under Appearance and apply whatever theme is showing.

## Making a theme

The easiest way: **Appearance → Create Theme**, or duplicate any theme with its copy button. The
editor asks for three colours per side (background, text and accent) and works out the rest, with a
live preview and contrast checks. **Advanced** sets any single colour by hand. A side you don't
design is generated from the other one and follows it.

Built-in themes can't be edited; duplicate one to change it. Deleting a built-in theme hides it
until **Restore Built-in Themes** brings it back. Themes made or imported in the app are
kept in the database, so backups include them.

## Theme files

Each theme can be exported as JSON (the download button on its card) and imported again with
**Import Theme**, on this site or another. The file name becomes the theme's id (`Plum.json` →
`plum`); importing a file with an existing theme's id replaces that theme, and one named after a
built-in theme replaces it until you delete it.

Built-in themes live in `src/lib/themes/` and need a rebuild after changes.

```json
{
	"$schema": "./theme.schema.json",
	"name": "Plum",
	"description": "Dusky plum with blush highlights.",
	"order": 7,
	"light": {
		"seeds": { "bg": "#f7f0f3", "text": "#2a2028", "accent": "#b2557c" }
	},
	"dark": {
		"seeds": { "bg": "#211820", "text": "#f1e6ec", "accent": "#e7a6c0" },
		"colors": { "border": "#3d2f3b" }
	}
}
```

| Key           | Meaning                                                                  |
| ------------- | ------------------------------------------------------------------------ |
| `name`        | Shown in the pickers.                                                    |
| `description` | Shown when hovering over the theme.                                      |
| `order`       | Position in the pickers, lowest first (built-ins use 1–6).               |
| `light`       | The light side: `seeds` and/or `colors`. Leave it out to generate it.    |
| `dark`        | The dark side, the same way.                                             |
| `invoice`     | Colour overrides for PDF invoices, on top of the light side (see below). |

A side's `seeds` are the background (`bg`), `text` and `accent` it's derived from. Its `colors` are
set by hand and win over the derived ones; a side with only `colors` takes its seeds from `bg`,
`text` and `highlight` (or `accent`). The theme needs at least one side.

The older one-scheme format (`"scheme": "dark"` with `colors` at the top level, and optionally
`extends`) is still read: it becomes that side, and the other side is generated.

### Colours

Every key becomes a CSS custom property (`"bg-elevated"` → `--bg-elevated`).

| Key                                                                                                              | Used for                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bg`                                                                                                             | Page background (and the invoice page)                                                                                                                 |
| `bg-elevated`                                                                                                    | Cards, panels, inputs, the admin sidebar                                                                                                               |
| `surface`, `surface-strong`                                                                                      | Hover fills, active navigation; the invoice “Balance due” box                                                                                          |
| `text`                                                                                                           | Primary text and the default ink                                                                                                                       |
| `text-muted`, `text-subtle`                                                                                      | Body copy and labels; hints and metadata                                                                                                               |
| `border`, `border-strong`                                                                                        | Hairlines; hovered inputs and badges                                                                                                                   |
| `overlay`, `header-bg`, `lightbox-bg`                                                                            | Scrims, the translucent header, the photo viewer                                                                                                       |
| `danger`, `success`, `warning` (+ `-soft`)                                                                       | Errors, confirmations, cautions                                                                                                                        |
| `accent`, `accent-text`                                                                                          | Selected chips and accent buttons, and the text on them                                                                                                |
| `placeholder`                                                                                                    | Behind images while they load                                                                                                                          |
| `highlight` _(optional)_                                                                                         | Replaces the ink for solid buttons, eyebrows, focus rings, the invoice title and chart colour. Derived from the accent seed unless it matches the text |
| `chart-1` … `chart-4` _(optional)_                                                                               | Analytics chart colours. By default `chart-1` is the highlight (or ink) and the others are lighter steps of it                                         |
| `stage-overdue`, `stage-deliver`, `stage-invoice`, `stage-awaiting`, `stage-upcoming`, `stage-done` _(optional)_ | The jobs list's stage stripes and icons. Keep them distinct hues. They fall back to the danger, warning, ink, success and border colours               |

Colours can be any CSS colour (`#rrggbb`, `rgba(…)`, `hsl(…)`). PDF invoices understand hex and
`rgb()`/`rgba()` only, so use those for the light side's `bg`, `text`, `text-muted`, `text-subtle`,
`border`, `border-strong`, `surface` and `highlight`.

### Invoice overrides

Invoices use the light side's colours unless `invoice` says otherwise. `"invoice": { "bg": "#ffffff" }`
gives a plain white page that prints well.

If a file has a mistake, importing it says which colour was skipped, and the rest still loads.
