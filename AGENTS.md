# Project conventions

## Scope and editorial approach

- Write in plain, direct language. Avoid stock phrases and em dashes, including in resource titles.
- Maintain one shared learning path on sensor fusion for Formula Student. Connect instrumentation, data acquisition, modelling, estimation and vehicle dynamics in each relevant lesson.
- The planned sensor set covers a load cell, suspension potentiometers, a wheel speed sensor and an IMU. Treat installation details as unconfirmed. Clearly identify other instruments as external examples.
- Keep the guide free of team branding. Credit Sailesh discreetly in the site footer only. Omit other personal names, assignments, internal deadlines and team designations. Credit learning sources by institution. Publish only requested days.
- Use concise engineering English and motivate ideas with track scenarios. Introduce equations gradually, define symbols and units, and state assumptions, coordinate frames and limitations. Day 01 stays conceptual and has no coding tasks.
- Distinguish theory, hypothetical examples, third-party results and verified team implementation. Never invent hardware, parameters, performance claims or experimental results. Do not publish sensitive telemetry or internal files.
- Research and verify every external resource before including it. Prefer original institutional sources. Curate a small set, distinguish essential from optional, and explain what to learn. Include difficulty and verified duration where available. Finish with conceptual self-assessment.

## Site and checks

- Follow README.md and the reusable templates. Keep numbered days in content/day-NN, in Markdown with a resources.json file. Do not commit build output, dependencies or browser screenshots.
- The site is built with Astro. Lesson rendering lives in src/lessons and must not depend on the homepage code in src/components/home, src/scripts/home or src/scenes. A new lesson needs content files, a social image and tests, and no change to the homepage or the 3D sensor.
- Keep the site static and compatible with GitHub Pages at a project subpath and with a custom domain root. Use relative links and assets, and take the site address and base path from site.config.mjs. Retain the dark default, restrained racing red, readable type, generous spacing, persistent desktop navigation and accessible mobile controls.
- Preserve lesson addresses, heading anchors and the fusion: storage keys, so that old links and saved progress keep working.
- Use KaTeX and highlighted language fences. Add diagrams and interactions only to explain a concept. Respect reduced motion and keyboard navigation. Keep shared navigation and search generated from the content.
- Keep the 3D engine and scroll animation on the homepage only. Describe the 3D sensor as a conceptual model. Compute every value shown on screen in src/sim, or label it as illustrative. Keep the still image fallback for browsers without WebGL.
- Advertising is off in src/config/ads.ts. Do not switch it on, add publisher ids, ad scripts, analytics or trackers, or write a privacy policy unless the owner asks. Follow docs/monetisation.md when they do.
- Do not change hosting, connect external accounts or deploy to a new host without the owner's explicit permission. See docs/deployment.md.
- Run npm ci when needed and npm test after changes. Preview under /sensor-fusion/, inspect desktop and phone layouts, and verify links, anchors and equations. Extend tests for new functionality. Check both directions of day navigation when a new lesson is added.

## Git

- Work on main. Check status first, preserve unrelated work and review the staged diff. Use the existing Git identity. Never override authorship or add co-author trailers, assistant attribution, signatures or generation footers to files or commits.
- The redesign is kept on the branch redesign/immersive-v1 until the owner merges it. On that branch, commit and push to that branch only, and leave main and the live site untouched.
- Make concise, meaningful commits for completed updates. Push main to the configured remote. If none is configured, provide the connection and deployment steps from README.md. Never force-push.
- The Pages workflow publishes on pushes to main. Keep manual dispatch available.
