---
figure: gaussians
---

# Understanding the Kalman Filter

Using the IMU, we predict 15.4 m/s. The wheel suggests 15.9 m/s. How much of that 0.5 m/s gap should change our estimate?

On [Day 01](../day-01/), we saw how integrating acceleration can make a velocity estimate drift and how wheelspin can overstate speed. Today we’ll follow one prediction and correction on a straight where the tyre rolls with negligible slip.

## Learning resources

{{resources}}

## From intuition to mathematics

Our state $x$ is the car’s **forward velocity** $v$. A hat marks an estimate. At each step, the filter carries forward the estimated velocity and the variance of its error.

| Symbol | Meaning on the car |
| :---: | --- |
| $x$ | **State.** The car’s true forward velocity, in m/s. |
| $u$ | **Control input.** Here we use measured, gravity-compensated forward acceleration $a$ in m/s² to predict motion. |
| $z$ | **Measurement.** Wheel rotation converted to forward velocity, in m/s. |
| $\hat{x}$ | **State estimate.** Our best current estimate of forward velocity, in m/s. |
| $P$ | **Estimation uncertainty.** The filter’s estimate of the variance of its velocity error. |
| $Q$ | **Process noise covariance.** Uncertainty added by predicting velocity over one time step. |
| $R$ | **Measurement noise covariance.** Uncertainty assigned to one wheel-derived velocity reading. |
| $K$ | **Kalman gain.** The fraction of the gap between wheel reading and prediction used to correct velocity. |

For a single state, each covariance $P$, $Q$ or $R$ is a variance in (m/s)². Its square root has the familiar unit m/s. The gain has no units.

## Prediction and correction

Assume straight-line motion, acceleration aligned with the forward axis after gravity compensation, and negligible wheel slip. Treat the prediction and wheel errors as unbiased and independent.

### 1. Predict from the IMU

$$
v_{\mathrm{pred}} = v_{\mathrm{previous}} + a\,\Delta t
$$

Start with the previous corrected velocity. Add the change in velocity from the average forward acceleration over $\Delta t$ seconds.

$$
P_{\mathrm{pred}} = P_{\mathrm{previous}} + Q
$$

The prediction inherits the previous uncertainty. Add the process variance for this interval.

### 2. Calculate the gain

$$
K = \frac{P_{\mathrm{pred}}}{P_{\mathrm{pred}} + R}
$$

Compare the uncertainty in the prediction with that in the wheel reading. Equal, positive variances give a gain of 0.5.

### 3. Correct with the wheel reading

$$
v_{\mathrm{est}} = v_{\mathrm{pred}} + K\,(v_{\mathrm{wheel}} - v_{\mathrm{pred}})
$$

The term in brackets is the **innovation**, the gap between the reading and the prediction. The gain tells us how far to move towards the wheel.

$$
P_{\mathrm{est}} = (1-K)\,P_{\mathrm{pred}}
$$

A useful independent reading reduces uncertainty. Carry $v_{\mathrm{est}}$ and $P_{\mathrm{est}}$ into the next prediction.

### One worked example

These values are hypothetical. Start at **15.0 m/s**, accelerate at **4.0 m/s²** for **0.10 s** and receive a wheel reading of **15.9 m/s**. Use $P_{\mathrm{previous}}=0.09$, $Q=0.01$ and $R=0.15$, all in (m/s)².

| Step | Calculation | Result |
| --- | --- | --- |
| Predict velocity | $15.0 + 4.0 \times 0.10$ | 15.4 m/s |
| Predict variance | $0.09 + 0.01$ | 0.10 (m/s)² |
| Find gain | $0.10 / (0.10 + 0.15)$ | 0.40 |
| Correct velocity | $15.4 + 0.40 \times 0.5$ | **15.6 m/s** |
| Update variance | $(1 - 0.40) \times 0.10$ | 0.06 (m/s)² |

The wheel pulls the estimate up by **0.2 m/s**, or 40% of the gap. The prediction keeps more weight because its variance is smaller.

### What changes the result?

- **Increase $R$** with the prediction unchanged. The wheel gets less weight. As $K$ approaches zero, the estimate stays close to the prediction.
- **Increase $Q$** with the other inputs fixed and $R>0$. The prediction becomes less certain. As $K$ approaches one, the estimate follows the wheel.

In the [Day 01 playground](../day-01/#why-do-we-need-sensor-fusion), select **Noisy sensors** and change one variance at a time. Watch the gain and the red trace.

## Sensor inputs

The first calculation needs **forward acceleration, wheel-derived velocity and timestamps**. The other signals below may help with later cornering studies. Check the logs to confirm which channels exist.

| Sensor | Measured quantity | Typical unit | Potential application | Main limitation |
| --- | --- | --- | --- | --- |
| IMU, forward | Longitudinal acceleration after gravity compensation | m/s² | Predict velocity | Tilt and bias cause drift |
| Wheel speed sensor | Rotation of each instrumented wheel | RPM or rad/s | Correct velocity | Slip and rolling radius errors |
| IMU, lateral | Lateral acceleration after gravity compensation | m/s² | Study cornering | Roll can mix gravity into the signal |
| IMU, gyro | Yaw rate | rad/s | Track heading changes | Bias accumulates when integrated |
| Steering angle sensor | Steering wheel or road wheel angle | ° or rad | Compare steering input with yaw response | Needs calibration and steering geometry |

Steering angle is a possible future input outside the current sensor plan. Check which wheels have recorded speeds before assuming individual channels exist.

### From RPM to velocity

$$
v_{\mathrm{wheel}} = \frac{2\pi r_{\mathrm{eff}}\,n}{60}
$$

For $n$ wheel revolutions per minute, divide by 60 to get revolutions per second. Multiply by the distance travelled per turn, $2\pi r_{\mathrm{eff}}$, using the effective rolling radius in metres. The result is in m/s under the rolling assumption.

- **Units.** Convert timestamps to seconds and speeds to m/s before combining them. Subtracting a reading in km/h from a prediction in m/s gives a meaningless correction.
- **Axes.** Day 01 uses forward, left and up. The SBG vehicle example uses forward, right and down. Check the configured outputs and mounting orientation before interpreting signs. A left turn should have a consistent yaw sign throughout the calculation.
- **Timing.** Sensor electronics and logging schedules can produce different update rates. Use acquisition timestamps on a common clock to calculate elapsed time. Predict through the IMU samples and correct only when a fresh wheel reading arrives. Reusing an old reading as new evidence makes the filter overconfident.

## Practical exercise

### Inspect a log

If a vehicle log is available, list each candidate channel, its unit, axis and positive direction. Check timestamp spacing and gaps. For a regular stream, one divided by its sample interval in seconds gives the rate in Hz. Mark which channel could drive prediction and which could supply correction. Flag any missing metadata.

### Try one braking step

Use this hypothetical sample to calculate the predicted velocity, predicted variance, gain, corrected velocity and corrected variance by hand.

| Input | Value |
| --- | --- |
| Previous estimate | 12.0 m/s |
| Elapsed time | 0.10 s |
| Forward acceleration | −4.0 m/s² |
| New wheel reading | 11.4 m/s |
| Previous variance, $Q$, $R$ | 0.03, 0.01, 0.04 (m/s)² respectively |

<details class="answer solution"><summary>Check the calculation</summary>

1. Predict $12.0 + (-4.0)\times 0.10 = 11.6$ m/s.
2. Add variance $0.03 + 0.01 = 0.04$ (m/s)².
3. Calculate $K = 0.04/(0.04+0.04) = 0.5$.
4. The wheel is 0.2 m/s below the prediction. Move halfway down to $11.6 + 0.5(-0.2) =$ **11.5 m/s**.
5. The updated variance is $(1-0.5)\times 0.04 =$ **0.02 (m/s)²**.

</details>

## Self-assessment

<details class="answer"><summary>What is the difference between a state and a measurement?</summary><p>The state is the actual forward velocity we want to know. A measurement is evidence about it, such as a speed inferred from wheel rotation.</p></details>

<details class="answer"><summary>Why do we need a prediction step?</summary><p>The car keeps accelerating or braking between wheel readings. Prediction advances the last estimate to the time of the next observation.</p></details>

<details class="answer"><summary>What does P represent?</summary><p>It is the model’s estimate of the variance of the velocity error. A small P means high confidence, which may be misplaced if a wheel is slipping.</p></details>

<details class="answer"><summary>What is the difference between Q and R?</summary><p>Q adds uncertainty during one prediction interval. R describes uncertainty in a single wheel-derived velocity measurement.</p></details>

<details class="answer"><summary>What physically determines the Kalman gain?</summary><p>The relative uncertainty of the predicted velocity and wheel reading sets the gain. Acceleration errors and wheel noise matter through the variances assigned to them. The size of the speed gap alone does not set the gain.</p></details>

<details class="answer"><summary>What happens if we underestimate measurement noise?</summary><p>R is too small, so the gain is too high. The estimate follows more wheel noise and the filter reports too much confidence.</p></details>

<details class="answer"><summary>How do we convert wheel RPM into vehicle velocity?</summary><p>Divide RPM by 60 and multiply by the effective rolling circumference in metres. This approximates forward velocity in m/s during straight rolling with negligible slip.</p></details>

<details class="answer"><summary>Why must we verify the IMU coordinate frame?</summary><p>A mounting rotation or sign mismatch can turn forward acceleration into apparent braking or mix lateral motion into the forward channel.</p></details>

<details class="answer"><summary>What happens if the time interval between measurements is incorrect?</summary><p>The predicted velocity change scales with elapsed time. Doubling the interval doubles the change for the same acceleration. Repeated timing errors accumulate.</p></details>
