# Sensor Fusion

A shared Formula Student learning guide for vehicle state estimation. [Day 01](content/day-01/index.md) introduces the sensors, uncertainty and Kalman filter intuition through braking and cornering examples. [Day 02](content/day-02/index.md) follows one scalar velocity update and explains how to check sensor inputs. The sensor map and example values are illustrative.

[Day 03](content/day-03/index.md) covers bench acquisition, stationary IMU statistics, integration drift and coordinate checks with the Ellipse-N. Store lab files outside this public repository.

The homepage is played on one 3D stage. Two lamps light it: blue stands for the IMU and yellow for wheel speed. Each one alone gives a believable but wrong picture, and together they make white. The car, the sensor and every other object are conceptual models drawn for this guide and do not reproduce a commercial product. Every value on screen is computed from the picture or from a simulation that is labelled as one. [docs/design.md](docs/design.md) explains the idea and the rules that follow from it.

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
| `node tests/run.mjs home` | Only the checks whose name contains the word, against the last build |
| `npm.cmd run check` | Type check the Astro and TypeScript sources |
| `npm.cmd run assets` | Regenerate the committed stills, icons and social images |

`npm.cmd test` needs Google Chrome. It checks navigation, search, progress, equations and layout at six widths from 320 to 1920 pixels. It also checks the picture and the readouts of every part of the homepage, where its links land, the opening scenes of the lessons, reduced motion, the 404 page, the fallback without WebGL, the names of links and controls, and that the development server answers the same addresses as the build. The parts are independent and several run at the same time. For installed Edge set `$env:BROWSER_CHANNEL='msedge'` before running the tests. Set `$env:SCREENSHOTS='1'` to save review images in `test-results/`.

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
| `src/sim/` | Simulation mathematics: orientation, drift, signals, the scalar estimator, the random walk of integrated noise, the mass on springs, the axes of a phone and the motion of the cursor. No drawing code |
| `src/scenes/rig/` | The shared 3D stage: lamps, floor, standing letters, reflections, film finish and the engine that runs a set |
| `src/scenes/home/` | One file for each set of the homepage |
| `src/scenes/lessons/` | The opening scenes of lessons. The parts of a large one are in a folder of the same name |
| `src/scenes/car/`, `src/scenes/imu/` | The two models that appear in several sets |
| `src/scripts/` | Browser behaviour: theme, navigation, search, progress, the homepage director, the animated cursor and the optional sound |
| `src/figures/` | Opening figures for lessons, drawn as SVG during the build |
| `src/config/` | Site name and metadata in `site.ts`. Advertising settings in `ads.ts`, switched off |
| `site.config.mjs` | Site address and base path, read from `SITE_URL` and `BASE_PATH` |
| `tests/` | Unit tests and browser checks |
| `tools/assets.mjs` | Regenerates the committed images |
| `docs/` | Notes on the [design](docs/design.md), [deployment](docs/deployment.md) and [advertising](docs/monetisation.md) |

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
8. Extend `tests/browser/lessons.mjs` for the new day, run `npm.cmd test`, review the lesson and verify sources. Commit and push to `main`. The site discovers days numerically, builds the overview, sidebar, search index and sitemap, and links adjacent days. The first day links back to the overview. The newest day has no next link.

For references beside individual experiments, keep `{{resources}}` for the guide and progress, then place each stage separately with `{{stage:1}}`, `{{stage:2}}` and so on. Without stage markers the whole path appears together.

A line that says `{{ad}}` marks a place between major sections where an advertisement could go. It produces nothing while advertising is off. Read [docs/monetisation.md](docs/monetisation.md) before using it.

A new lesson needs no change to the homepage or the styles. The learning path on the homepage picks up its number and title. A 3D opening scene is optional.

## Opening scenes, cursor and sound

- A lesson opens with a 3D scene when `src/scenes/lessons/` has a file named after the lesson's `figure`. The file exports `mount(host, { reducedMotion })` and returns an object with `dispose()`. `src/scripts/lesson-scene.ts` loads it after the page has loaded. The plain figure is in the HTML first and stays in place when WebGL is unavailable. Give the element that holds the controls and notes a class that ends in `-desk`, so that the social image can leave them out.
- A scene pauses when it is off screen or the tab is hidden. With reduced motion it shows a still and changes only when the reader moves a control.
- The animated cursor in `src/scripts/cursor.ts` is an extra layer over the system pointer, which stays visible: a blue and a yellow light that part when the pointer moves and meet where it rests. It shrinks and fades over running text so the words under it stay readable. It is left out on touch devices and with reduced motion.
- On a phone the light follows how far the phone leans, where the browser shares that without asking. In the sensor act of the homepage the reader can go further and let the sensor inside the phone take over the model and its six numbers. `src/scripts/phone.ts` reads it after a tap and `src/sim/phone.ts` turns its axes into those of this guide. The readings stay in the page. They are not stored or sent.
- Sound in `src/scripts/sound.ts` is synthesised in the browser from the numbers on the page. A reading that is right sings at its own pitch and an error pulls it away, with the IMU on the left and wheel speed on the right. The mathematics is in `src/sim/tones.ts`. It is off until the reader presses the sound button, and the choice is stored under `fusion:sound`.

## Homepage

The page is a column of acts over one fixed picture. Scrolling is native.

- An act is a component in `src/components/home/`. Its `data-set` names a set in `src/scenes/home/`, and every element with `data-beat` inside it is one screen of text. Its behaviour, if it has any, is a file in `src/scripts/home/` and its own styles are in `src/styles/home/`.
- `src/scripts/home/director.ts` reads where the page is and tells the stage which set to show and how far it has come. Progress is counted in beats: at 0.5 the first beat fills the window, at 1.5 the second. Between two sets the lights go down and come up again.
- `src/scenes/rig/stage.ts` draws one set at a time, on one canvas. It loads after the page has loaded, sleeps when nothing moves, and trades sharpness for speed when frames stay slow. A phone gets a lighter version of each set.
- Every number on the page comes from `src/sim/`, apart from the readings of the reader's own phone in the sensor act. The convention for orientation is written at the top of `src/sim/orientation.ts`. Axes are right-handed. The world frame has z up. The sensor frame has x forward, y left and z up through the lid. Orientation is a unit quaternion from the sensor frame to the world frame. Yaw ψ, pitch θ and roll φ follow `R = Rz(ψ) Ry(θ) Rx(φ)`.
- The text, the links and the final figures are in the HTML. Without WebGL or without scripts, a still of each set takes the place of the picture. With reduced motion every beat is a composed still and nothing plays on its own.
- After changing a set, the brand mark or a lesson title, regenerate the committed images with `npm.cmd run build`, `npm.cmd run assets` and `npm.cmd run build` again. This needs Chrome and a computer with a graphics card. Add `stills`, `icons` or `og` to regenerate one group.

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
