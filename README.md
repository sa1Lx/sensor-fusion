# Sensor Fusion

A shared Formula Student learning guide for vehicle state estimation. [Day 01](content/day-01/index.md) introduces the sensors, uncertainty and Kalman filter intuition through braking and cornering examples. [Day 02](content/day-02/index.md) follows one scalar velocity update and explains how to check sensor inputs. The sensor map and example values are illustrative.

[Day 03](content/day-03/index.md) covers bench acquisition, stationary IMU statistics, integration drift and coordinate checks with the Ellipse-N. Store lab files outside this public repository.

The homepage opens with an interactive 3D inertial sensor. It is a conceptual model drawn for this guide and does not reproduce a commercial product. Every value shown beside it is computed from the orientation on screen or from a simulation that is labelled as one.

## Local preview

Use Node.js 24.2 or newer and npm. From the repository root in PowerShell run

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run dev
```

Open [the development server](http://127.0.0.1:4321/sensor-fusion/). It reloads when a file changes. Stop it with Ctrl+C. On macOS and Linux use `npm` in place of `npm.cmd`.

To see the production build, run

```powershell
npm.cmd run build
npm.cmd run preview
```

and open [the preview](http://127.0.0.1:4173/sensor-fusion/). Rebuild after editing, then refresh.

| Command | Purpose |
| --- | --- |
| `npm.cmd run dev` | Development server with live reload |
| `npm.cmd run build` | Write the static site to `dist/` |
| `npm.cmd run preview` | Serve `dist/` under `/sensor-fusion/` |
| `npm.cmd test` | Build, then run the unit tests and the browser checks |
| `npm.cmd run test:unit` | Unit tests of the simulation mathematics only |
| `npm.cmd run check` | Type check the Astro and TypeScript sources |
| `npm.cmd run assets` | Regenerate the committed stills, icons and social images |

`npm.cmd test` needs Google Chrome. It checks navigation, search, progress, equations and layout at six widths from 320 to 1920 pixels. It also checks the readouts of the 3D sensor, the drift experiment and the diffusion experiment, the particle field, reduced motion, the 404 page and the fallback without WebGL, and that the development server answers the same addresses as the build. For installed Edge set `$env:BROWSER_CHANNEL='msedge'` before running the tests. Set `$env:SCREENSHOTS='1'` to save review images in `test-results/`.

## How the site is built

[Astro](https://astro.build/) generates static HTML. Lesson text stays in Markdown under `content/`. The reading content of a lesson is plain HTML. A lesson may open with a 3D scene, which loads after the page and falls back to the plain figure.

| Path | Contents |
| --- | --- |
| `content/day-NN/` | One lesson: `index.md`, `resources.json` and a `media/` folder |
| `templates/` | Starting files for a new lesson |
| `src/lessons/` | Reads `content/` and renders Markdown, equations, code and resource cards |
| `src/pages/` | Homepage, lesson pages, lesson media, search index, sitemap, robots file and 404 page |
| `src/layouts/`, `src/components/` | Page shell, header, footer and the homepage sections |
| `src/styles/` | Styles. `tokens.css` holds the colours, type and spacing |
| `src/sim/` | Simulation mathematics: orientation, drift, signals, the scalar estimator, the random walk of integrated noise and particle diffusion with pair forces. No drawing code |
| `src/scenes/` | Drawing code for the 3D sensor (`imu/`), the 3D car (`car/`), the diffusion cloud (`diffusion/`), the opening scenes of lessons (`lessons/`) and the homepage plots (`plots/`) |
| `src/scripts/` | Browser behaviour: theme, navigation, search, progress, the homepage scroll story, the particle field, the particle headings, the page atmosphere, the animated cursor and the optional sound |
| `src/figures/` | Opening figures for lessons, drawn as SVG during the build |
| `src/config/` | Site name and metadata in `site.ts`. Advertising settings in `ads.ts`, switched off |
| `site.config.mjs` | Site address and base path, read from `SITE_URL` and `BASE_PATH` |
| `tests/` | Unit tests and browser checks |
| `tools/assets.mjs` | Regenerates the committed images |
| `docs/` | Notes on [deployment](docs/deployment.md) and [advertising](docs/monetisation.md) |

The build recreates `dist/` from source. Fonts, icons, equation styles and syntax highlighting are local. Search runs in the browser. Checklist answers, theme and completion stay in the browser's local storage under keys that start with `fusion:`. Keep those keys, the lesson addresses and the heading anchors stable so that readers keep their progress and old links keep working.

## Add a lesson

1. Copy `templates/` to the next numbered folder under `content/`. Use the form `day-NN` with a two-digit minimum. Keep unpublished drafts outside `content/`.
2. In `index.md`, start with one plain-text H1 and a short introductory paragraph. Use unique H2 titles for the sidebar and H3 for subtopics. Use English letters and digits for stable anchors. End with a self-assessment using expandable answers or a checklist.
3. Optional settings go in a block at the very top of `index.md`, before the H1.

   ```text
   ---
   figure: drift
   duration: 3 to 4 hours
   ---
   ```

   `figure` names an opening figure from `src/figures/index.ts`. The current names are `traces`, `gaussians` and `drift`. Leave it out for a lesson without one. A figure may have a 3D scene of the same name in `src/scenes/lessons/`. The lesson then opens with that scene and keeps the figure as the fallback. `duration` appears beside the day number. Without it the page shows the running time of the essential videos, when the lesson has any.
4. Follow [Day 02’s resource format](content/day-02/resources.json). Write a short Markdown `guide` and an array of `stages`, each with a title, items and a takeaway. For YouTube cards, record verified runtimes in `seconds` and save thumbnails as `media/VIDEO_ID.jpg`. Set `primary` to true to feature a resource. Keep `{{resources}}` on its own line below the learning resources heading.
5. Use `$v_x$` inline or `$$` on separate lines enclosing a display equation. KaTeX runs during the build. Use fenced code with a language such as `matlab` or `python`. Put lesson figures and public datasets in a sibling `media/` folder and reference them with `./media/filename`. Only trusted Markdown is supported because HTML is enabled.
6. Staged lessons load the shared cards, playback and progress. Add lesson-specific styles or behaviour in `media/lesson.css` or `media/lesson.js`. They are included only on their own lesson page when present.
7. Create the image that appears when the lesson is shared. Run `npm.cmd run build`, then `npm.cmd run assets og`, then build again, and commit the new `public/og/day-NN.png`. Until it exists the lesson uses the homepage image and the tests name the missing file.
8. Extend `tests/site.test.mjs` for the new day, run `npm.cmd test`, review the lesson and verify sources. Commit and push to `main`. The site discovers days numerically, builds the overview, sidebar, search index and sitemap, and links adjacent days. The first day links back to the overview. The newest day has no next link.

For references beside individual experiments, keep `{{resources}}` for the guide and progress, then place each stage separately with `{{stage:1}}`, `{{stage:2}}` and so on. Without stage markers the whole path appears together.

A line that says `{{ad}}` marks a place between major sections where an advertisement could go. It produces nothing while advertising is off. Read [docs/monetisation.md](docs/monetisation.md) before using it.

A new lesson needs no change to the homepage, the 3D sensor or the styles. A 3D opening scene is optional.

## Opening scenes, cursor and sound

- A lesson opens with a 3D scene when `src/scenes/lessons/` has a file named after the lesson's `figure`. The file exports `mount(host, { reducedMotion })` and returns an object with `dispose()`. `src/scripts/lesson-scene.ts` loads it after the page has loaded. The plain figure is in the HTML first and stays in place when WebGL is unavailable.
- A scene pauses when it is off screen or the tab is hidden. With reduced motion it shows a still and changes only when the reader moves a control.
- The animated cursor in `src/scripts/cursor.ts` is an extra layer over the system pointer, which stays visible. It shrinks and fades over running text so the words under it stay readable. It is left out on touch devices and with reduced motion.
- Sound in `src/scripts/sound.ts` is synthesised in the browser. It is off until the reader presses the sound button, and the choice is stored under `fusion:sound`.

## Particles and atmosphere

These layers are decoration. They show no values, the page is complete without them, and the text itself is always in the HTML.

- The particle field in `src/scripts/field.ts` draws atoms that diffuse, bond and break across every page. The physics is in `src/sim/particles.ts`: Brownian diffusion and a short-range pair force that attracts at a distance and repels up close. The pointer gathers a cluster, holding the button charges it and releasing sends a shockwave.
- Three constants at the top of `field.ts` set how strong the field is. `LEVEL` is the brightness of the resting field, where 1 is the full effect. `QUIET` is the share of the field that is wiped behind the reading column of a lesson. `DENSITY` is the area of viewport for each atom, so a larger number means fewer atoms. The cluster under the pointer dims when the pointer rests, and nothing gathers while the pointer is over text.
- Page titles form from particles in `src/scripts/particle-text.ts` and then give way to the real heading.
- `src/styles/atmosphere.css` and `src/scripts/atmosphere.ts` add the faint lattice, the light under the pointer, the metal fill of display headings and the border light on cards. The lattice and the light lie over the text, so keep them faint.
- With reduced motion the field and the particle headings are left out and the atmosphere stays still.

## Homepage

- The markup is in `src/components/home/`, the behaviour in `src/scripts/home/` and the 3D sensor in `src/scenes/imu/`. Every number on the page comes from `src/sim/`.
- The convention is written at the top of `src/sim/orientation.ts`. Axes are right-handed. The world frame has z up. The sensor frame has x forward, y left and z up through the lid. Orientation is a unit quaternion from the sensor frame to the world frame. Yaw ψ, pitch θ and roll φ follow `R = Rz(ψ) Ry(θ) Rx(φ)`.
- The 3D engine loads after the page has loaded, on the homepage and on lessons that open with a scene. A still image appears first and stays in place when WebGL is unavailable. With reduced motion the scenes change without travel and nothing plays on its own.
- The diffusion exhibit shows the position estimates of 2,000 simulated sensors that never move, each integrating its own noisy acceleration twice. Its numbers come from `src/sim/randomwalk.ts` with seeded random numbers, and the cloud is drawn by `src/scenes/diffusion/`. The noise level is illustrative. A top view drawn as SVG is the fallback.
- Below the learning path, the planned sensors are shown on a 3D car from `src/scenes/car/`. It is a conceptual model and the sensor positions are illustrative. The top view drawing stays as the fallback.
- After changing the model, the brand mark or a lesson title, regenerate the committed images with `npm.cmd run build`, `npm.cmd run assets` and `npm.cmd run build` again. This needs Chrome. Add `stills`, `icons` or `og` to regenerate one group.

## Publish on GitHub Pages

1. [Create a GitHub repository](https://github.com/new) named `sensor-fusion`. Select the intended owner and **Public**. Leave the README, license and ignore file options empty.
2. In the new repository go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**. The workflow is included. If GitHub requires a branch first, complete step 3, return here and then run step 4.
3. In the local repository, replace OWNER with the GitHub user or organisation name. For an unconfigured remote run

   ```powershell
   git remote add origin https://github.com/OWNER/sensor-fusion.git
   git push -u origin main
   ```

4. Open **Actions → Publish learning guide**. If needed, choose **Run workflow → main → Run workflow**. Wait for build and deploy to succeed. Follow the deployment URL or visit `https://OWNER.github.io/sensor-fusion/`.
5. Future pushes to `main` trigger [.github/workflows/pages.yml](.github/workflows/pages.yml) automatically. It uploads only the generated `dist/` directory. See [GitHub’s Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

For another owner, a custom domain or Cloudflare Pages, set `SITE_URL` and `BASE_PATH` as described in [docs/deployment.md](docs/deployment.md). The address in canonical links, the sitemap and social images comes from those two settings.

Review all tracked files for publication before pushing. Keep internal data and credentials out of the repository.
