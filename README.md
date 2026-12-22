# Sensor Fusion

A shared Formula Student learning guide for vehicle state estimation. [Day 01](content/day-01/index.md) introduces the sensors, uncertainty and Kalman filter intuition through braking and cornering examples. [Day 02](content/day-02/index.md) follows one scalar velocity update and explains how to check sensor inputs. The sensor map and example values are illustrative.

[Day 03](content/day-03/index.md) covers bench acquisition, stationary IMU statistics, integration drift and coordinate checks with the Ellipse-N. Store lab files outside this public repository.

## Local preview

Use Node.js 24.2 or newer and npm. From the repository root in PowerShell run

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run build
npm.cmd run preview
```

Open [the preview](http://127.0.0.1:4173/sensor-fusion/). Stop it with Ctrl+C. Rebuild after editing, then refresh. On macOS and Linux use `npm` in place of `npm.cmd`.

Run `npm.cmd test` to rebuild and check navigation, search, progress, equations and responsive layout in headless Chrome. For installed Edge set `$env:BROWSER_CHANNEL='msedge'` before running the tests. Set `$env:SCREENSHOTS='1'` to save review images in `test-results/`.

## Add a lesson

1. Copy `templates/` to the next numbered folder under `content/`. Use the form `day-NN` with a two-digit minimum. Keep unpublished drafts outside `content/`.
2. In `index.md`, start with one plain-text H1 and a short introductory paragraph. Use unique H2 titles for the sidebar and H3 for subtopics. Use English letters and digits for stable anchors. End with a self-assessment using expandable answers or a checklist.
3. Follow [Day 02’s resource format](content/day-02/resources.json). Write a short Markdown `guide` and an array of `stages`, each with a title, items and a takeaway. For YouTube cards, record verified runtimes in `seconds` and save thumbnails as `media/VIDEO_ID.jpg`. Set `primary` to true to feature a resource. Keep `{{resources}}` on its own line below the learning resources heading.
4. Use `$v_x$` inline or `$$` on separate lines enclosing a display equation. KaTeX runs at build time. Use fenced code with a language such as `matlab` or `python`. Put lesson figures and public datasets in a sibling `media/` folder and reference them with `./media/filename`. Only trusted Markdown is supported because HTML is enabled.
5. The builder loads shared cards, playback and progress for staged lessons. Add lesson-specific styles or behaviour in `media/lesson.css` or `media/lesson.js`. The builder includes these files only on their own lesson page when present.
6. Run the browser checks, review the new lesson and verify sources. Commit and push to `main`. The builder discovers days numerically, builds the overview, sidebar and search index and links adjacent days. The first day links back to the overview. The newest day has no next link.

For references beside individual experiments, keep `{{resources}}` for the guide and progress, then place each stage separately with `{{stage:1}}`, `{{stage:2}}` and so on. Without stage markers the whole path appears together.

The build recreates `dist/` from source. Edit the Markdown, generator and assets directly. Fonts, icons, equation styles and syntax highlighting are local. Search runs in the browser. Checklist answers, theme and completion stay in the browser's local storage.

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

Review all tracked files for publication before pushing. Keep internal data and credentials out of the repository.
