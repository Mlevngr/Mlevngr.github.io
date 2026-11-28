# mlevngr.github.io

Personal homepage of Zhanbo Shen: <https://mlevngr.github.io>

A data-driven Jekyll site with an event-driven, neuromorphic look:
Catppuccin Mocha / Latte themes, a live leaky-integrate-and-fire spiking
network in the background (Poisson inputs, AER packets on 45° PCB traces,
no global clock), and a spike raster in the hero. It builds on GitHub Pages
as is, with no custom plugins and no extra build step.

## Updating the CV

All content is in YAML files. Edit a file, push, and GitHub Pages rebuilds.

| What                         | File                       |
| ---------------------------- | -------------------------- |
| Name, photo, role, buttons   | `_data/profile.yml`        |
| "About me" paragraph         | `_pages/about.md` (Markdown) |
| News                         | `_data/news.yml`           |
| Publications                 | `_data/publications.yml`   |
| Positions, internships, TA   | `_data/experience.yml`     |
| Projects                     | `_data/projects.yml`       |
| Degrees                      | `_data/education.yml`      |
| Skills                       | `_data/skills.yml`         |
| Section order / visibility   | `_data/sections.yml`       |
| PDFs (CV, grade lists, ...)  | `files/`                   |

Every data file starts with a comment that lists its fields. Lists are
**newest first**. Text fields accept inline Markdown (`**bold**`,
`[link](https://...)`, `*italic*`).

Typical edits:

- **New news item:** add an entry at the top of `_data/news.yml`. Only the
  newest `news_visible` items (see `_config.yml`) are shown; older ones fold
  behind a "show older events" toggle.
- **First paper:** replace the `[]` in `_data/publications.yml` with an entry
  (a template is in the file). The Publications section and its menu link
  appear automatically.
- **New position:** add it to `_data/experience.yml`. `kind` (`research`,
  `teaching`, `industry`, `exchange`) sets the colour; `end: Present` makes
  its marker pulse.
- **New CV PDF:** overwrite `files/CV.pdf`.

The page also prints cleanly: *Print → Save as PDF* gives a one-column CV in
the Latte palette without the animation and navigation.

## Adding a new kind of section

1. Create `_data/<name>.yml` with the entries.
2. Create `_includes/sections/<layout>.html`. It receives the entries as
   `include.items`; copy `skills.html` or `education.html` as a start.
3. Add a line to `_data/sections.yml`:
   `- { id: talks, title: "Talks", tag: "broadcast", data: talks, layout: talks, show: true }`

The navigation bar and section numbering update by themselves.

## Look and behaviour

- Colours: `assets/css/site.css`, top of the file. Both Catppuccin palettes are
  defined as CSS variables; components use only the variables.
- Default theme and the background animation: `default_theme` and
  `snn_background` in `_config.yml`.
- Network parameters (leak, threshold, input rate, packet speed, ...):
  the `P` object in `assets/js/site.js`.
- Visitors who ask for reduced motion get the static wiring only.
- Tab icon: `images/favicon.svg` is the source. After editing it, regenerate
  the PNG/ICO fallbacks (ImageMagick with librsvg) and bump `?v=` in
  `_includes/head.html`:

  ```sh
  cd images
  for s in 32 192 512; do
    n=$([ $s = 32 ] && echo favicon-32x32.png || echo android-chrome-${s}x${s}.png)
    magick -background none -density $((s*6)) favicon.svg -resize ${s}x${s} -strip $n
  done
  magick -size 180x180 xc:'#1e1e2e' \( -background none -density 1080 favicon.svg -resize 150x150 \) \
         -gravity center -composite -strip apple-touch-icon.png
  ```

  `favicon-16x16.png` and `favicon.ico` use a simplified drawing (no pins,
  thicker stroke) so they stay legible at 16 px.

## Local preview

```sh
bundle install
./run_server.sh        # http://localhost:4000
```

## Layout

```
_config.yml            site settings
_data/                 content (see above)
_pages/about.md        homepage + About text
_layouts/default.html  page shell: background canvas, nav, footer
_layouts/home.html     hero + loop over _data/sections.yml
_includes/             head, nav, hero, footer, sections/*.html
assets/css/site.css    all styling
assets/css/icons.scss  Font Awesome 5 (compiled by Jekyll)
assets/js/site.js      theme, nav, project filter, spiking network
```

Originally forked from [AcadHomepage](https://github.com/RayeRen/acad-homepage.github.io) (MIT); the theme and layout have since been rewritten.
