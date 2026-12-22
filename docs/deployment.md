# Deployment

The live site is on GitHub Pages at `https://sa1lx.github.io/sensor-fusion/`. The workflow in `.github/workflows/pages.yml` publishes it on every push to `main`.

This document describes how to move the site to Cloudflare Pages and a custom domain. None of it has been carried out. No Cloudflare account is connected, nothing has been published there and no hosting setting has been changed.

The Cloudflare and GitHub behaviour described here was checked against their documentation on 22 December 2026. Dashboard labels change, so follow the linked pages if a step looks different.

## What a host needs

| Setting | Value |
| --- | --- |
| Node.js | 24. The file `.node-version` pins it. 24.2 is the minimum |
| Install command | `npm ci --ignore-scripts` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Development server | `npm run dev`, at `http://127.0.0.1:4321/sensor-fusion/` |
| Preview of the build | `npm run preview`, at `http://127.0.0.1:4173/sensor-fusion/` |

The output is plain files. There is no server code and no database. Fonts, icons and equation styles are bundled, so the build needs no outside service. Astro's anonymous usage reporting is switched off in `astro.config.mjs`.

The stills of the 3D model, the icons and the social images are committed files. A host does not regenerate them, because that needs Chrome. Run `npm run assets` locally when they have to change.

## The two settings

`site.config.mjs` reads two environment variables. With neither set, the build matches the current GitHub Pages address.

| Variable | Meaning | Default | Custom domain |
| --- | --- | --- | --- |
| `SITE_URL` | Origin of the published site, without a path | `https://sa1lx.github.io` | `https://example.org` |
| `BASE_PATH` | Path the site is served from | `/sensor-fusion/` | `/` |

They set the address used in canonical links, Open Graph tags, structured data, `sitemap.xml` and `robots.txt`, and the prefix of script, style and font files. Links between pages are relative, so the same content works under either path. Lesson addresses and anchors keep their form: `day-01/`, `day-02/#the-kalman-gain` and so on.

To try a root build locally in PowerShell:

```powershell
$env:SITE_URL='https://example.org'; $env:BASE_PATH='/'
npm.cmd run build
npm.cmd run preview
Remove-Item Env:SITE_URL, Env:BASE_PATH
```

The preview then serves at `http://127.0.0.1:4173/`.

## GitHub Pages

Nothing to set. The workflow installs with `npm ci --ignore-scripts`, runs `npm run build` and uploads `dist`. Manual dispatch stays available under **Actions → Publish learning guide**.

The workflow publishes `main` only. A push to another branch, such as `redesign/immersive-v1`, does not change the live site.

If the repository moves to another owner, the default `SITE_URL` no longer matches. Add `SITE_URL` to the build step of the workflow, or change the default in `site.config.mjs`.

## Cloudflare Pages

Steps as given in Cloudflare's [Git integration guide](https://developers.cloudflare.com/pages/get-started/git-integration/):

1. In the Cloudflare dashboard, open **Workers & Pages** and select **Create application**.
2. Continue to Pages and select **Import an existing Git repository**.
3. Select **GitHub**, authorise Cloudflare for the `sensor-fusion` repository, select it and choose **Begin setup**.
4. Fill in the build settings below and select **Save and Deploy**.

| Field | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | Astro |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | Leave empty |
| Environment variable `SITE_URL` | The address the site will have, for example `https://example.org`. Before a domain is attached, use `https://PROJECT.pages.dev` |
| Environment variable `BASE_PATH` | `/` |

Notes:

- The default Node.js version of the Pages build image is 22. The build image reads `.node-version`, so this repository builds with 24. Setting `NODE_VERSION` to `24` does the same thing. See [the build image page](https://developers.cloudflare.com/pages/configuration/build-image/).
- Every branch other than the production branch gets a preview deployment. The address is the branch name with non-alphanumeric characters replaced by hyphens, so `redesign/immersive-v1` appears at `redesign-immersive-v1.PROJECT.pages.dev`. Previews are served with a header that keeps them out of search engines. Choose which branches build under **Settings → Build → Branch control**. See [preview deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/) and [branch build controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/).
- A preview is built with the same `SITE_URL` as production, so its canonical links point at the production address. That is the intended result for a preview.
- `public/_headers` gives the fingerprinted files under `/_astro/` a one-year cache lifetime and adds two security headers. Cloudflare reads it. GitHub Pages ignores it. See [headers](https://developers.cloudflare.com/pages/configuration/headers/).
- The build writes `dist/404.html`. Without a top-level `404.html`, Cloudflare Pages treats a project as a single-page application and answers every unknown address with the homepage and status 200. With the file, an unknown address gets the 404 page. See [serving pages](https://developers.cloudflare.com/pages/configuration/serving-pages/).
- Cloudflare's guide now points new Git-connected projects to Workers Builds. The `dist` folder also works there as static assets, but that route needs a Wrangler configuration file which this repository does not have. Cloudflare's [migration guide](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/) describes it. In that file, set `not_found_handling` to `404-page` so that the 404 page is used.

## Custom domain

Cloudflare's steps are on the [custom domains page](https://developers.cloudflare.com/pages/configuration/custom-domains/).

1. Deploy the project once, so that a production deployment exists.
2. In the Pages project, open **Custom domains**, select **Set up a custom domain**, enter the domain and continue.
3. For an apex domain such as `example.org`, the domain has to be a Cloudflare zone that uses Cloudflare's nameservers. Cloudflare then creates the record. For a subdomain such as `learn.example.org`, a CNAME record to `PROJECT.pages.dev` at the current DNS provider is enough. Add the domain in the dashboard before creating the record.
4. Set `SITE_URL` to the new address, keep `BASE_PATH` at `/`, and redeploy.

## Moving from GitHub Pages

Addresses change from `https://sa1lx.github.io/sensor-fusion/day-01/` to `https://example.org/day-01/`. The path after the base stays the same.

1. Build and check the Cloudflare deployment first. Leave GitHub Pages running.
2. Open the new site and check the homepage, each lesson, a deep link with an anchor, the search, `sitemap.xml`, `robots.txt` and an unknown address.
3. View the page source and confirm that the canonical link and the `og:image` address use the new domain.
4. Decide what happens to the old address. GitHub Pages cannot send a server redirect from a project site. The options are to leave the old copy in place, to turn GitHub Pages off under **Settings → Pages**, which breaks old links, or to replace the old site with pages that point to the new address. While both copies are public, each names itself as canonical and search engines may treat them as duplicates.
5. Reader progress is stored per origin by the browser. It does not follow readers to a new domain.

Two things work at a domain root that do not work under a project path on `github.io`. Crawlers read `robots.txt` only from the root of a host, so the generated file takes effect only there. Advertising networks read `ads.txt` from the root as well. See [monetisation.md](monetisation.md).

## Checks before and after a deployment

```powershell
npm.cmd ci --ignore-scripts
npm.cmd test
```

The tests build the site and check it in headless Chrome under the configured base path. After a deployment, open the site on a phone and on a desktop browser and repeat step 2 of the migration list.
