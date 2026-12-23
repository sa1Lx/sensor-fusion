# Design

The site has one idea. Blue light and yellow light add up to white.

The IMU is a blue lamp. Wheel speed is a yellow lamp. Each lamp shows part of the car and leaves a shadow where it cannot reach. The car is black with magenta and purple shapes. Under the blue lamp the shapes look blue. Under the yellow lamp the magenta looks red. Only where both arrive is the light white and the colour true. Each source gave a believable wrong answer, and together they give the right one. That is sensor fusion, and it is also the look of every page.

The colours come from the track. In the Formula Student Germany driverless rules, small blue cones mark the left border and small yellow cones mark the right border ([FS Driverless Specification 2026, DS 1.1](https://www.formulastudent.de/fileadmin/user_upload/all/2026/rules/FS_Driverless_Specification_2026_v1.1.pdf)). The car drives between them.

The car model carries no names, logos or numbers.

## Rules

1. Blue always means the IMU. Yellow always means wheel speed. White means the truth, or both sources agreeing. Racing red means the estimate, or the place the reader has reached. Do not use them for anything else. Axis colours (x red, y green, z blue) appear only on a drawn set of axes.
2. The stage is a dark apron at night with a concrete floor. Light comes from the two lamps. An object is bright because a lamp reaches it, not because it glows.
3. Shadows matter as much as light. Where blue is blocked the shadow is yellow, and the other way round.
4. Things that lift off the page throw two hard shadows, one blue to the left and one yellow to the right (`--lift`). Use this for the main button, the search window and one selected item. Nothing has a grey blurred shadow.
5. Controls look like a lighting desk: flat caps, faders and lamp switches.
6. Between sets the lights go down and come up again. There are no other transitions.
7. Words come first. Wherever they stand on a picture or pass over it, they bring a soft dark ground that moves with them, and the picture steps back. No text may fall below a contrast of 4.5 to 1, or 3 to 1 for large type, at any point of the scroll.

## Type

- Big Shoulders, very heavy, for headings and for the letters that stand on the stage. Sentence case in HTML. Capitals only for the standing letters of the title.
- Atkinson Hyperlegible Next for everything that is read. It was drawn so that similar characters cannot be confused, which suits a guide about readings. Changing values use its tabular figures.
- Atkinson Hyperlegible Mono in code samples only.

## Avoid

Particles, constellations, hexagons and grid floors. Gradient text. Glowing borders. Rows of equal rounded cards. Small capital labels above headings. Monospaced labels. Arrows at the end of button text. Dots between items in a line. Text that fades or slides in while it is being read.

## Code

- `src/styles/tokens.css` holds the colours, type and spacing for both themes.
- `src/scenes/rig/` is the shared stage: lamps, floor, letters, reflections, film finish and the engine that runs a set. It does not depend on the homepage.
- `src/scenes/home/` holds one file for each set of the homepage. `src/scenes/lessons/` holds the opening scenes of lessons.
