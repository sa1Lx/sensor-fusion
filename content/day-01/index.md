---
figure: traces
---

# Introduction to Sensor Fusion

A wheel locks under braking. The sensor reads zero, yet the car is still moving. How fast is it going?

## Introduction

[Watch the videos](#resources) or [explore the velocity traces](#why-do-we-need-sensor-fusion) to see what happens when wheel speed stops tracking ground speed.

**Sensor fusion** combines observations from different sources using what we know about their errors and how they relate to the car’s motion. At lockup, an inertial sensor can help track the change in speed while the wheel signal loses its usual meaning.

The **state** is the set of quantities we choose to describe the car at an instant. **State estimation** uses observations and a motion model to infer those quantities and how uncertain they are. A Formula Student engineer might need forward and lateral velocity to analyse a corner. An autonomous car also needs to locate itself relative to the track.

## Learning resources

{{resources}}

## Why do we need Sensor Fusion?

**Educational simulation with synthetic data.** A car accelerates from rest to 27 m/s, holds speed and brakes to a stop. This one-dimensional example illustrates a possible estimator. It uses no vehicle logs or measured specifications.

Start at **10 seconds**. Hide the wheel trace and compare the fused estimate with the dashed true velocity. Then select **Ideal sensors** to see how the traces overlap. Drag across the chart or move the time slider to inspect a sample.

<div id="velocity-lab" class="panel"><p>Enable JavaScript to explore the synthetic run.</p></div>

### What the controls mean

The run starts at known zero velocity. Every **0.02 seconds**, the filter adds measured forward acceleration times elapsed time to its last estimate. It then moves a fraction **K** of the way towards the wheel reading. The same random samples repeat on every run. Noise sliders set standard deviations. Wheelspin adds a fraction of road speed and lockup removes a fraction during braking. At 100% lockup, only measurement noise remains.

- **Q** is the velocity process variance added per step, in (m/s)². It describes how much uncertainty the prediction gains in one interval.
- **R** is the variance assigned to a wheel-derived velocity reading, also in (m/s)². The sliders let these assumptions differ from the actual sensor errors.
- **Estimated σ** is the square root of the filter’s updated velocity variance. A small value means the filter is confident. Compare it with the gap to the true trace.

With **Noisy sensors**, the wheel readings scatter while the IMU trace wanders slowly. The filter trims the scatter and gets repeated chances to correct drift. Even with well-matched variances, one short run can favour a single sensor.

### When the estimate goes wrong

Select **Hard braking with wheel lockup**. The gain barely changes when the wheel stops because this filter bases its gain on variances, even when the readings suddenly disagree. Raising R helps during slip but also weakens useful wheel corrections elsewhere. In **IMU drift**, that trade-off lets persistent acceleration bias build up.

The filter can even predict a negative velocity as the car brakes with a locked wheel. It keeps subtracting speed from an estimate that was already too low. The synthetic car never reverses.

A future design could estimate bias, increase R when slip is likely, or reject an invalid reading altogether. Those choices would need testing against independent measurements.

## Understanding our sensors

The plan covers four sensor types. Their mounting points, calibration and sampling rates are still open, so the diagram shows one possible layout.

<figure class="car-plan">
  <img src="./media/sensors.svg" width="640" height="476" alt="Top view of the car with its nose to the left. The load cell sits in a link of the right front suspension. The IMU sits on the cockpit floor just behind the steering wheel. The wheel speed sensor sits at the hub of the left front wheel. A suspension potentiometer sits beside the left rear damper, below the rear wing.">
  <figcaption>One possible layout, seen from above. The positions are illustrative and the installation details are still open. The rear spot shows what lies below the wing.</figcaption>
</figure>

### IMU

An inertial measurement unit typically measures three axes of **specific force** with accelerometers and three axes of **angular rate** with gyroscopes. Even at rest, a supported accelerometer senses gravity’s effect. Recovering motion requires orientation and gravity compensation. A small tilt error can look like forward acceleration.

A **bias** is an offset. Integrate a constant acceleration bias for twice as long and the velocity error doubles. That growing error is **drift**. Gyro bias also accumulates into orientation error, making gravity compensation harder.

### Wheel speed sensor

A pickup counts passing features to measure rotational speed. For a freely rolling wheel, effective rolling radius times angular speed approximates speed along the wheel’s heading. Wheelspin pushes this estimate high. Braking slip pulls it low. Even without slip, outer wheels travel farther in a turn.

### Load cell

A load cell converts force into an electrical signal. Calibration relates that signal to force in newtons. The mounting point and sensing direction determine which force we measure.

For example, a load cell in a suspension link could reveal how the force along that link changes under braking. Relating it to vertical force at the tyre would require the suspension geometry and a model of how forces travel through the assembly.

### Suspension potentiometers

A suspension potentiometer converts displacement into a voltage. With calibration and linkage geometry, travel can help interpret pitch under braking or roll in a turn. Inferring tyre loads also requires a suspension model and information about the road.

### Before combining signals

- **Noise** is random scatter. Smoothing it can add delay, and averaging cannot remove a persistent offset.
- **Sampling frequency** tells us how often a reading is taken. A slow stream can miss a brief lockup. **Latency** is the delay before that reading arrives. Align wheel speed and IMU readings by acquisition time so a delay during braking does not look like slip.
- **Coordinate frames** define the axes. Here the body frame points forward, left and up. Rotate IMU readings into those axes and account for mounting position. An IMU away from the centre of gravity experiences different acceleration during a turn.

## Mathematical intuition

Imagine repeating a speed measurement under identical conditions. Before each reading, its value is uncertain. We describe that possible outcome with a **random variable**.

A **Gaussian distribution** models errors clustered symmetrically around a mean. The mean is the expected value. Variance is the average squared deviation from it, and standard deviation is the square root of variance, in the original units. A narrow distribution can still be centred on the wrong value if bias remains.

**Covariance** describes how two quantities vary together. If both driven wheels spin at once, both speed errors may rise together. Treating them as independent would make us too confident. A lockup is also a poor fit for a small Gaussian error.

### Two measurements, one estimate

Suppose two independent, unbiased observations of the same forward speed at the same instant give **20 m/s** and **24 m/s**. Their standard deviations are **1 m/s** and **2 m/s**. These are illustrative values.

Weight each reading by inverse variance. The first gets four times the weight because its variance is one quarter as large.

$$
\hat v = \frac{20/1^2 + 24/2^2}{1/1^2 + 1/2^2} = 20.8\ \mathrm{m/s}
$$

The combined standard deviation is about **0.89 m/s**, smaller than either input under these assumptions. A lower expected error still leaves room for an individual estimate to miss the true speed.

The slider changes the assumed uncertainty of reading B. Watch the combined estimate move towards A as B becomes less precise.

{{weights}}

### Prediction and correction

1. **Predict.** Start from the last velocity and use motion over the elapsed time to predict the next one. Process noise represents uncertainty in how the state evolves, such as unmodelled changes in acceleration.
2. **Compare.** When a new speed reading arrives, subtract the predicted speed from it. This difference is the innovation. Measurement noise describes uncertainty in the observation.
3. **Correct.** Move the prediction by a fraction of that difference. Update the uncertainty too, then repeat.

For one speed measured directly, with independent prediction and measurement errors, the **Kalman gain** is that fraction.

$$
K = \frac{P^-}{P^- + R}
$$

Here the predicted variance is $P^-$ and the measurement variance is $R$. A precise prediction gives a small gain. A precise measurement relative to the prediction gives a gain near one. The earlier example gives the same 20.8 m/s if 20 is the prediction and 24 is the new reading.

A Kalman filter uses the uncertainties we supply and propagate. It cannot automatically recognise a locked wheel from this formula. A real estimator needs a way to detect invalid observations or change its assumptions.

## On the race car

**Corner exit.** Under acceleration, wheelspin can make wheel speed suggest an implausible jump in longitudinal velocity. Inertial data could help bridge that interval. Under braking, a locked wheel creates the opposite error. None of the four planned sensor types measures ground speed directly.

**Braking.** Front suspension compression and a change in suspension link force could help interpret a pitch motion seen by the IMU, if the load cell measures that link. A bump can also compress the suspension. Compare the timing of travel, force and longitudinal deceleration before attributing the motion to braking.

**Mid-corner.** Resolve velocity at the centre of gravity into forward and leftward components. The angle between the vehicle’s forward axis and its velocity is the vehicle sideslip angle.

$$
\beta = \operatorname{atan2}(v_y,v_x)
$$

At very low speeds the direction becomes poorly defined. Lateral velocity is particularly hard to infer from wheel rotation. It may require a tyre and vehicle model or an independent velocity reference together with heading.

**Around a lap.** Gyros track changes in roll, pitch and yaw. Sustained cornering complicates tilt estimation from accelerometers. Absolute heading needs a suitable reference or constraints. Integrating velocity into position requires a starting point, and errors accumulate. The planned sensors alone provide no absolute position fix.

Validated estimates could support **torque vectoring** by relating wheel slip to vehicle motion. For **vehicle dynamics analysis**, we could compare suspension travel with roll rate in a corner. **Autonomous control** could use estimated velocity alongside a separate localisation system to follow a path. Which states are observable depends on the sensors, manoeuvres and model.

## Self-assessment

Answer each question before opening it.

<details class="answer"><summary>Why does integrating accelerometer measurements lead to velocity drift?</summary><p>Every small acceleration error adds to the previous velocity error. A constant bias gives an error proportional to elapsed time. A small tilt can also leak gravity into the forward axis.</p></details>

<details class="answer"><summary>How can a wheel report zero while the car is still moving?</summary><p>Under hard braking, the wheel can lock and slide. Its angular speed is zero while the car still has forward velocity.</p></details>

<details class="answer"><summary>Why might all driven wheels overestimate velocity together?</summary><p>If drive torque exceeds the grip available at each driven tyre, all can spin faster than free rolling would require. The shared error survives averaging.</p></details>

<details class="answer"><summary>What does covariance physically represent?</summary><p>It measures whether deviations tend to occur together. Positive covariance means the deviations tend to have the same sign. Negative covariance means opposite signs. Near zero can still hide a nonlinear relationship.</p></details>

<details class="answer"><summary>What happens when measurement uncertainty increases?</summary><p>Holding the prediction fixed, increasing R lowers the gain. The wheel reading moves the estimate less and reduces its uncertainty less.</p></details>

<details class="answer"><summary>What happens when process uncertainty increases?</summary><p>Increasing Q makes the prediction less certain. For the same positive wheel variance, the gain rises and the update moves further towards the wheel reading.</p></details>

<details class="answer"><summary>When should we trust the IMU prediction more than wheel speed?</summary><p>During brief wheelspin or lockup, a well-aligned IMU starting from a recent reliable estimate can be a better guide. Over a longer gap, bias and drift become important.</p></details>

<details class="answer"><summary>Why can a conventional Kalman filter fail during wheelspin?</summary><p>The model assumes wheel speed measures vehicle velocity with zero-mean errors. Repeated readings biased high pull the estimate upwards. A small R makes this worse.</p></details>

<details class="answer"><summary>How do heading, yaw rate and sideslip angle differ?</summary><p>Heading is where the nose points relative to a reference. Yaw rate is rotation about the vehicle’s vertical axis. Sideslip is the angle between the forward axis and the direction of travel at the centre of gravity.</p></details>

<details class="answer"><summary>What else might we need to estimate lateral velocity reliably?</summary><p>Wheel speed alone gives little sideways information. Possible constraints include a validated tyre and vehicle model with suitable inputs, or an independent ground-velocity vector and a heading reference.</p></details>
