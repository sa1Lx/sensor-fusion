# Introduction to Sensor Fusion

A wheel can stop turning while the car is still moving. How can we estimate ground speed when a sensor is working perfectly and still gives the wrong answer to our question?

## Introduction

A wheel sensor reports rotation. To turn that into speed, we assume the tyre rolls without slipping. Lock the wheel under braking and the assumption fails, even if every pulse was counted correctly.

**Sensor fusion** combines observations from different sources using what we know about their errors and how they relate to the car’s motion. At lockup, an inertial sensor can help track the change in speed while the wheel signal loses its usual meaning.

The **state** is the set of quantities we choose to describe the car at an instant. **State estimation** uses observations and a motion model to infer those quantities and how uncertain they are. A Formula Student engineer might need forward and lateral velocity to analyse a corner. An autonomous car also needs to locate itself relative to the track.

> **Reading guide** · Start with the [two short videos](#resources), then follow the wheel through a braking event below. The examples illustrate how an estimator could work.

## Understanding our sensors

The plan covers four sensor types. Their mounting points, calibration and sampling rates are still open, so the diagram shows one possible layout.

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

## Learning resources

Start with essential viewing and reading. Use the mathematical foundations as needed, then see how another Formula Student team approaches the problem.

{{resources}}

## Self-assessment

Check each question when you can explain your answer to a teammate.

- [ ] Why does a small accelerometer bias or tilt error cause velocity drift?
- [ ] How do wheelspin and lockup affect wheel-based speed in opposite directions?
- [ ] Why would two slipping wheels give less independent information than we might expect?
- [ ] What happens to the weighted estimate if the second reading becomes less certain?
- [ ] How does process noise differ from measurement noise?
- [ ] When should the Kalman gain for a direct speed reading be close to one?
- [ ] Which states matter for cornering, and what extra information might sideslip and position require?
- [ ] What do a load cell and a suspension potentiometer each measure, and why does the mounting point matter?
