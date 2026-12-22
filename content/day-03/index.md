---
figure: drift
duration: 3 to 4 hours
---

# IMU Characterisation and Data Acquisition

A stationary IMU gives us a useful reference. We know its velocity is zero. How far will the estimated position move in five minutes?

<div class="lab-meta"><span>Bench lab</span><span>3–4 hours</span><span>No vehicle testing</span></div>

Connect the Ellipse-N, identify its outputs and export two timestamped recordings. Use them to measure noise and offsets, observe integration drift and verify axis signs. Keep the datasets for later estimator development.

Write your own offline analysis scripts. We suggest **Python** with **pandas** for import, **NumPy** for calculations and **Matplotlib** for plots.

{{resources}}

## Meet the Ellipse-N

**SBG Systems Ellipse-N · G4A3-B2**. Confirm whether the hardware revision is **3.3 or 3.4**. Read the installed firmware version separately. The hardware label cannot tell you which firmware guide to use.

The accelerometers sense specific force and the gyroscopes sense angular rate. The device can process these readings internally, including calibration and filtering. The exported inertial data may already reflect that processing.

The built-in GNSS receiver provides satellite-based measurements when conditions permit. The onboard estimator combines inertial data with available aiding to estimate attitude, velocity and position. We can compare its velocity with our own estimate later. Shared IMU errors mean this comparison cannot establish independent ground truth. No satellite fix is needed today.

### Which channels to record

| Signal | Unit | Physical meaning | Potential application |
| --- | --- | --- | --- |
| Ax, Ay, Az | m/s² | Specific force along the reported axes | Stationary scatter, tilt and drift |
| Gx, Gy, Gz | rad/s | Angular rate about each axis | Zero-rate offsets and turn signs |
| Roll, pitch, yaw | rad or ° | Estimated orientation | Check tilt and rotation conventions |
| North, East, Down velocity | m/s | Estimated motion in the navigation frame | Later comparison after frame alignment |
| Temperature | °C | Reported internal temperature | Check for warm-up trends |
| Sensor timestamp | s after conversion | Measurement time on the sensor clock | Sampling intervals and integration |

**Required** · Record sensor time, all six inertial axes and temperature. Include IMU status when available. For the axis test, also log roll, pitch and yaw where available. Navigation velocity is optional. Check the actual exported units before converting.

## Data acquisition

### Before recording

1. **Connect.** Use the existing compatible power and data interface. In sbgCenter, connect to the detected Ellipse and check that live measurements and device status update.
2. **Identify.** Check the unit label and device information. Note model, variant, hardware revision, firmware and sbgCenter version privately. Mark any unconfirmed fields as unknown.
3. **Back up.** Export the current device configuration to a private folder before any change. Keep the original intact. No reset, firmware update or permanent change is required.
4. **Inspect outputs.** In the configuration view, check Data Output for the active interface. Note enabled messages, rates, reference frame and alignment. Match message definitions to the installed firmware.

### Rates or increments?

- `SBG_ECOM_LOG_IMU_DATA` is the legacy inertial message, deprecated in SBG’s v3.x guidance. Where supported, it includes separate filtered acceleration and angular rate fields as well as delta fields.
- `SBG_ECOM_LOG_IMU_SHORT` is the compact inertial message intended for post-processing. Its delta velocity and delta angle fields use scaled representations. Check the matching decoder and export definition before interpreting the numbers.

> **Check units before integrating.** Acceleration (m/s²) and angular rate (rad/s) need an interval to produce increments. True delta velocity (m/s) and delta angle (rad) already cover an interval. Some SBG fields named “delta” are expressed in rate units. Never decide from the name alone or multiply an increment by time twice.

### Capture and export

1. **Select channels.** Use an available inertial stream that lets you export calibrated specific force and angular rate with sensor time, temperature and status. Use temporary settings only if needed. Keep attitude outputs separate from inertial channels.
2. **Check capacity.** Try **100 Hz** for the inertial stream only if the configuration and interface support it. Account for every enabled message and check Device Status → Interfaces for saturation. Otherwise keep a supported rate and document it.
3. **Test a short capture.** Start and stop with the recording control. Save the project immediately and reopen it to check the channels. The v3.x guide describes in-memory buffering before saving the .sbgz project. Keep the original recording.
4. **Export.** In the v3.x workflow, open the saved project or use **File → Import log** for a binary recording. Choose **File → Export recording** and create a text preset with headers, a delimiter and enough timestamp precision. Select comma for CSV. Retain original sample timing and check the output period.
5. **Validate.** Compare the export with the original timestamps and sample count. Flag any resampling. A fixed-period export can hide gaps. Repeat this workflow for each experiment and restore any temporary changes after the lab.

<details class="answer references"><summary>Official setup guides · 4 essential references</summary>

{{stage:1}}

</details>

## 01 · Stationary IMU

**Objective** · Measure how much each channel fluctuates and where it settles without intentional motion.

1. Let the unit reach a stable operating condition. Watch temperature and the inertial traces for a settling trend.
2. Place it on a rigid, approximately level surface away from vibration. Sketch the positive axes, note the mounting angle and keep the cable slack.
3. Start a fresh recording with the required channels. Leave the IMU untouched for **10–15 minutes**. Save and export the run as **stationary**.
4. Work on a copy. Check status, headings and units. Convert sensor time to elapsed seconds while preserving the original rows. For a timestamp in microseconds, divide elapsed ticks by one million.

### Check time first

$$
\Delta t_i=t_i-t_{i-1}
$$

Plot consecutive intervals against time. The first row has no preceding interval. Zero suggests a repeat, a negative step needs a clock or ordering check, and a long gap may indicate missing data.

$$
f_{\mathrm{nom}}=\frac{1}{\operatorname{median}(\Delta t_i)}
$$

Use valid positive intervals within one uninterrupted time segment. With seconds, the result is in Hz. Report gaps and repeats separately. A median can hide them.

### Plot and inspect

| Plot | Look for |
| --- | --- |
| Ax, Ay, Az vs time | Stable gravity projection, small offsets, vibration or bumps |
| Gx, Gy, Gz vs time | Scatter near zero, persistent offsets or unexpected turns |
| Temperature vs time | Warm-up and shifts that coincide with changing channel means |
| Sampling interval vs time | A typical spacing, isolated gaps or repeated timestamps |
| Histogram per inertial channel | Centre, spread, outliers and multiple clusters |

An accelerometer resting on a table senses specific force opposite gravity. Its three-axis magnitude should be about **9.81 m/s²**. A gravity-compensated acceleration channel should instead sit near zero. A slight inclination projects gravity onto a nominally horizontal axis.

Gyro noise produces fluctuations even without a turn. A systematic offset shifts the centre of a signal. One static pose cannot separate accelerometer bias from tilt and gravity projection on every axis.

### Summarise each channel

Use $N>1$ valid observations of one channel at a time. The sample mean estimates its centre over this recording.

$$
\bar{x}=\frac{1}{N}\sum_{i=1}^{N}x_i
$$

Estimate the underlying mean $\mu$ with $\bar{x}$. Sample variance measures squared scatter about that centre. Standard deviation returns the spread to the channel’s original unit.

$$
s^2=\frac{1}{N-1}\sum_{i=1}^{N}(x_i-\bar{x})^2
$$

$$
s=\sqrt{s^2}
$$

Use **ddof=1** for sample variance and standard deviation in NumPy. Its default divides by $N$. Record the signal unit below and square it for variance. Copy the blank table into your private lab notes.

<div class="sheet" tabindex="0" role="region" aria-label="Stationary results template, scroll horizontally for all columns">

| Channel | Mean | Standard deviation | Variance | Minimum | Maximum | Unit |
| --- | --- | --- | --- | --- | --- | --- |
| Ax | | | | | | m/s² |
| Ay | | | | | | m/s² |
| Az | | | | | | m/s² |
| Gx | | | | | | rad/s |
| Gy | | | | | | rad/s |
| Gz | | | | | | rad/s |
| Temperature | | | | | | °C |

</div>

<details class="answer references"><summary>IMU fundamentals and Python references · 6 readings</summary>

{{stage:2}}

</details>

- [ ] Experiment 01 complete. I saved the stationary run and checked its timing, plots and statistics.

## 02 · Integration drift

**Objective** · Find how fast a stationary sensor appears to move when you integrate its acceleration. Use the **stationary** recording from Experiment 01. The true velocity and displacement relative to the start should stay at zero throughout.

### Integrate a horizontal channel

1. Choose a fixed, nearly horizontal axis. Use its gravity-compensated acceleration or remove the expected stationary specific-force projection using a known orientation. If tilt is uncertain, document the residual as a possible source of drift. Keep the same treatment for both runs.
2. Select a continuous interval with valid timestamps. Do not integrate across a clock reset or a missing block. Start with $v_0=0$ and $x_0=0$.
3. For each interval $\Delta t_k=t_k-t_{k-1}$ in seconds, assume the preceding acceleration is constant. Compute both new values from the **previous** state.

$$
v_k=v_{k-1}+a_{k-1}\Delta t_k
$$

$$
x_k=x_{k-1}+v_{k-1}\Delta t_k
+\tfrac{1}{2}a_{k-1}\Delta t_k^2
$$

Plot velocity and displacement against elapsed time with a zero reference. Inspect when the traces first depart from rest.

> **Common mistake** · Using the newly updated velocity in the position equation counts part of the acceleration twice. Keep the old velocity until both calculations are finished.

### How Far Can a Stationary IMU Travel?

**Hypothetical calculation** · These curves use an invented constant error, not measured Ellipse-N performance. An acceleration error $b$ adds $b\,\Delta t$ to velocity each interval. Starting at rest gives a straight line. The area under that line is a triangle, so displacement grows with time squared.

$$
e_v(t)=bt \qquad e_x(t)=\tfrac{1}{2}bt^2
$$

<div id="drift-demo" class="panel">
  <div class="demo-head"><span>Constant bias · idealised</span><button type="button" id="drift-reset">Reset</button></div>
  <div class="controls">
    <label for="bias">Acceleration bias <output for="bias" id="bias-label"></output>
      <input id="bias" type="range" min="-0.05" max="0.05" step="0.001" value="0.01">
    </label>
    <label for="duration">Duration <output for="duration" id="duration-label"></output>
      <input id="duration" type="range" min="10" max="600" step="10" value="300">
    </label>
  </div>
  <button type="button" id="zero-bias">Set zero bias</button>
  <div class="curves">
    <figure><figcaption>Final velocity error <output id="final-v" for="bias duration"></output></figcaption><svg role="img" id="velocity-plot" aria-label="Velocity error versus time"></svg></figure>
    <figure><figcaption>Final displacement error <output id="final-x" for="bias duration"></output></figcaption><svg role="img" id="position-plot" aria-label="Displacement error versus time"></svg></figure>
  </div>
  <small>Time in seconds. Change the sign of the bias, then set it to zero. The scales adjust to the selected run.</small>
</div>

For a fixed hypothetical bias of **+0.01 m/s²**, compare these checkpoints with the graphs.

| Time | Velocity error | Position error |
| --- | --- | --- |
| 10 s | 0.1 m/s | 0.5 m |
| 30 s | 0.3 m/s | 4.5 m |
| 60 s | 0.6 m/s | 18 m |
| 120 s | 1.2 m/s | 72 m |
| 300 s | 3.0 m/s | 450 m |

### Test a stationary offset correction

1. Use only the **first 60 seconds** to estimate the mean horizontal acceleration offset.
2. Reserve all samples from 60 seconds onwards for evaluation. Keep one copy unchanged. Subtract the estimated offset from the other copy.
3. Restart both integrations at zero at the first evaluation sample. Use identical timestamps and the same integration method. Plot both velocity traces together, then both displacement traces together.
4. Compare the metrics below against rest. For velocity RMSE, square each velocity error, average the squares and take the square root.

| Metric | Uncorrected | Offset-corrected |
| --- | --- | --- |
| Final velocity error (m/s) | To be measured | To be measured |
| Final displacement error (m) | To be measured | To be measured |
| Maximum absolute velocity error (m/s) | To be measured | To be measured |
| Velocity RMSE (m/s) | To be measured | To be measured |

**What to expect** · Removing a stable offset may flatten the velocity trend. Using the same samples to fit and test the offset can make the correction look better than it is. A different tilt, temperature change, residual noise or changing bias can leave significant drift or even worsen it.

<details class="answer references"><summary>Supporting reading · Error propagation</summary>

{{stage:3}}

</details>

- [ ] Experiment 02 complete. I compared both integrations on the same held-out interval.

## 03 · Coordinate frames

**Objective** · Map deliberate movements to the logged axes and signs. Keep the sensor and vehicle frames separate until you have verified the mapping.

<figure class="frames">
  <img src="./media/sensor.svg" width="340" height="326" alt="A rotated sensor. X points towards the upper right, Y towards the lower right and Z into the page.">
  <img src="./media/vehicle.svg" width="340" height="326" alt="Example vehicle. X points forward, Y left and Z out of the page.">
  <figcaption>Example orientations viewed from above. The two frames are deliberately misaligned.</figcaption>
</figure>

The sensor sketch uses a right-handed, Z-down example. The vehicle follows the forward, left, up convention from [Day 02](../day-02/#sensor-inputs). Both are illustrative. Check the case markings and configured output frame, including any alignment already applied.

1. Start a separate **axis verification** recording. Mark the start time of each movement. Support the unit, leave cable slack and return to rest between actions.
2. Perform each motion gently in isolation. For the turns, view the unit from above. Compare all six channels with the suggested signals below.
3. Save and export the run. Check the direction of each change against your sketch using the right-hand rule. Do not apply a mounting rotation twice.

| Physical movement | Signals to observe |
| --- | --- |
| Tilt forward and backward | Ax and pitch. Hold each tilt to see the changed gravity projection. |
| Tilt sideways | Ay and roll. Compare the two held positions. |
| Rotate clockwise on a horizontal surface | Gz during the turn. Expect positive for a downward positive Z axis. |
| Rotate anticlockwise | Gz should reverse sign with the same mounting. |
| Translate briefly along X | Ax during the start and stop. Keep the tilt fixed. |

**Record** · Draw positive X, Y and Z. Mark positive roll, pitch and yaw, the units in the export, sensor orientation relative to the vehicle and any rotation or sign changes needed before fusion. If the installation is unknown, mark the vehicle mapping as pending.

<details class="answer references"><summary>Supporting reading · SBG frame conventions</summary>

{{stage:4}}

</details>

- [ ] Experiment 03 complete. I saved the motion log and documented verified axes and unresolved mappings.

## From noise to prediction

In [Day 02’s prediction](../day-02/#prediction-and-correction), a larger prediction variance means less confidence in the predicted velocity. For the step $v_k=v_{k-1}+a_{k-1}\Delta t$, an acceleration error is multiplied by $\Delta t$.

For independent, zero-mean discrete acceleration errors of variance $\sigma_a^2$, their contribution to velocity process variance for one step is

$$
Q_a=\sigma_a^2\,\Delta t^2
$$

Acceleration variance has units m²/s⁴. Multiplying by seconds squared gives velocity variance in m²/s². This is one contribution to $Q$. A stationary recording alone cannot capture all errors in motion. Later, wheel speed data will help us investigate measurement variance $R$.

## Lab deliverables

Keep these outputs **outside the public repository**. Use a private folder per session. Keep original recordings, device identifiers and configuration backups private.

<div class="folders"><code>session/</code><span>raw/</span><span>exports/</span><span>config/</span><span>scripts/</span><span>plots/</span><span>notes/</span></div>

### Data

- [ ] Stationary recording and timestamped export
- [ ] Axis verification recording and export
- [ ] Units, orientation and recorded settings, including separate hardware and firmware entries

### Your scripts

- [ ] Import, parsing and timestamp checks
- [ ] Channel statistics
- [ ] Numerical integration and drift comparison
- [ ] Plot generation

### Plots

- [ ] Three-axis acceleration and angular velocity against time
- [ ] Temperature and sampling intervals against time
- [ ] Measurement histograms for each inertial axis
- [ ] Corrected and uncorrected velocity and displacement

### Observations

- [ ] Measured sampling rate, gaps and repeated timestamps
- [ ] Stationary offsets, standard deviations and variances
- [ ] Observed drift and effectiveness of offset correction
- [ ] Verified coordinate conventions and pending checks

## Self-assessment

<details class="answer"><summary>Why does a stationary accelerometer measure gravity?</summary><p>It senses specific force. The supporting surface prevents free fall, producing a reading roughly equal in magnitude and opposite in direction to gravity.</p></details>

<details class="answer"><summary>What is the difference between bias and noise?</summary><p>Bias is a systematic offset. Noise makes readings scatter around their centre. Averaging may reduce random scatter while leaving an offset.</p></details>

<details class="answer"><summary>Why can an inclined IMU report longitudinal acceleration at rest?</summary><p>Tilting the forward axis gives the support force a component along it. A small orientation error can also leave residual gravity after compensation.</p></details>

<details class="answer"><summary>Why does constant acceleration bias cause quadratic displacement error?</summary><p>Velocity error grows linearly. The area under that line grows with both its height and its width, so doubling the time quadruples the displacement error.</p></details>

<details class="answer"><summary>Why can drift remain after subtracting the mean?</summary><p>A fixed correction only removes the offset estimated during calibration. Noise and changes in tilt, temperature or bias still accumulate.</p></details>

<details class="answer"><summary>Why use measured timestamps instead of a constant interval?</summary><p>Actual spacing can vary. Timestamps expose jitter, repeats and gaps so you can use valid intervals and flag missing motion information.</p></details>

<details class="answer"><summary>How do standard deviation and variance differ?</summary><p>Variance measures squared spread in squared units. Its square root is standard deviation, expressed in the same unit as the signal.</p></details>

<details class="answer"><summary>How does accelerometer uncertainty affect velocity prediction?</summary><p>Under the independent sample assumption, acceleration error variance contributes its value times the squared interval to velocity prediction variance.</p></details>

<details class="answer"><summary>Why verify coordinate conventions before fusion?</summary><p>A sign or axis mismatch can make forward acceleration look like braking or make two correct sensors appear to disagree.</p></details>

<details class="answer"><summary>How can an external velocity measurement help constrain drift?</summary><p>A reliable speed observation gives a fresh reference. It can reveal accumulated velocity error that the acceleration history alone cannot identify.</p></details>
