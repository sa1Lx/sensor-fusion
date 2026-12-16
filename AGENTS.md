# Project conventions

## Scope and editorial approach

- Write in plain, direct language. Avoid stock phrases and em dashes, including in resource titles.
- Maintain one shared learning path on sensor fusion for Formula Student. Connect instrumentation, data acquisition, modelling, estimation and vehicle dynamics in each relevant lesson.
- The planned sensor set covers a load cell, suspension potentiometers, a wheel speed sensor and an IMU. Treat installation details as unconfirmed. Clearly identify other instruments as external examples.
- Keep the guide free of team branding. Credit Sailesh discreetly in the lesson footer only. Omit other personal names, assignments, internal deadlines and team designations. Credit learning sources by institution. Publish only requested days.
- Use concise engineering English and motivate ideas with track scenarios. Introduce equations gradually, define symbols and units, and state assumptions, coordinate frames and limitations. Day 01 stays conceptual and has no coding tasks.
- Distinguish theory, hypothetical examples, third-party results and verified team implementation. Never invent hardware, parameters, performance claims or experimental results. Do not publish sensitive telemetry or internal files.
- Research and verify every external resource before including it. Prefer original institutional sources. Curate a small set, distinguish essential from optional, and explain what to learn. Include difficulty and verified duration where available. Finish with conceptual self-assessment.

## Site and checks

- Follow README.md and the reusable templates. Keep numbered days in content/day-NN, in Markdown with a resources.json file. Do not commit build output, dependencies or browser screenshots.
- Keep the site static and compatible with GitHub Pages at a project subpath. Use relative links and assets. Retain the dark default, restrained racing red, readable type, generous spacing, persistent desktop navigation and accessible mobile controls.
- Use KaTeX and highlighted language fences. Add diagrams and interactions only to explain a concept. Respect reduced motion and keyboard navigation. Keep shared navigation and search generated from the content.
- Run npm ci when needed and npm test after changes. Preview under /sensor-fusion/, inspect desktop and phone layouts, and verify links, anchors and equations. Extend tests for new functionality. Check both directions of day navigation when a new lesson is added.

## Git

- Work on main. Check status first, preserve unrelated work and review the staged diff. Use the existing Git identity. Never override authorship or add co-author trailers, assistant attribution, signatures or generation footers to files or commits.
- Make concise, meaningful commits for completed updates. Push main to the configured remote. If none is configured, provide the connection and deployment steps from README.md. Never force-push.
- The Pages workflow publishes on pushes to main. Keep manual dispatch available.
