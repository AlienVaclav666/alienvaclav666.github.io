# 🎛️ Modular MIDI Groovebox, Looper & DJ Mixer Core
## Comprehensive Multi-File Engineering Manual & API Specification

This manual details the complete **multi-file modular audio engine** built in **Pure Data (Pd) Vanilla** using **Mutable Instruments Plaits** (`else/plaits~`) C++ DSP models. The system features multi-timbral mono synthesis, smart one-finger chords, true 4-voice polyphony, a dual-track quantized looper, and an advanced 4-channel DJ mixer with microphone and live input strips.

---

## 🏗️ System Architecture & File Matrix

For the engine to compile and execute with zero errors, keep these four files in the **exact same directory**:

1.  📄 **`main.pd`**: The central MIDI routing and synchronization hub. Handles multi-channel parsing, smart chord boot-initialization, dynamic voice distribution via `[poly]`, and houses the `[clone voice 16]` matrix.
2.  📄 **`voice.pd`**: The single-voice instrument template wrapping the `else/plaits~` engine. Instantiated 16 times inside `main.pd`.
3.  📄 **`looper_core.pd`**: The multi-track memory station. Quantizes audio sample buffers (1, 2, or 4 bars) synced directly to the project BPM and provides discrete multi-channel audio feeds.
4.  📄 **`mixer_core.pd`**: The performance production console. Features 4 independent channel strips (Track 1, Track 2, Live Synth, Mic) with individual Gain, 2-Band EQ, Level, Aux FX Send, and a master bipolar filter rack.

---

## 🎹 Voice Allocation & Keyboard Split Matrix

The 16-voice matrix inside `[clone voice 16]` is divided into three highly specialized performance zones based on incoming MIDI channels:

| Voice IDs | MIDI Channels | Playback Paradigm | Best Algorithmic Models (`CC 12`) |
| :--- | :--- | :--- | :--- |
| **0 - 7** | **Channels 1 - 8** | **Monophonic Synthesis** | Model 0 (Analog), 1 (Folding), 10 (Kick), 11 (Snare) |
| **8 - 11** | **Channels 9 - 12** | **Smart One-Finger Chords** | Model 6 (Plaits Chord Generator - Auto Scale/Inversion) |
| **12 - 15** | **Channel 16** | **True 4-Voice Polyphony** | Any melodic model (0-5, 7) played via standard poly keyboard |

---

## 🎛️ Complete Control & Parameter Mapping Specification (The API)

### 1. Synthesizer Voice Controls (Global or Channel-Specific)
| Parameter | MIDI Mapping | Value Ranges | Target Engine Action |
| :--- | :--- | :--- | :--- |
| **Pitch** | `notein` Note Number | `0 - 127` | Set oscillator frequency via `[mtof]` |
| **Trigger** | `notein` Velocity | `0 - 127` | Fire internal Low Pass Gate (LPG) decay envelope |
| **Timbre** | **CC 10** | `0 - 127` | Sweep primary wave attribute / macro modification |
| **Morph** | **CC 11** | `0 - 127` | Adjust secondary modulation / FM index / wavetable scan |
| **Model** | **CC 12** | `0 - 15` | Select active Plaits engine model |

### 2. Live Performance Looper Controls
| Parameter | MIDI Mapping | Values | Target Engine Action |
| :--- | :--- | :--- | :--- |
| **Track 1 Record** | **CC 20** | `>0` Gate Open / `0` Close | Capture master live synth audio into RAM buffer `track1` |
| **Track 2 Record** | **CC 21** | `>0` Gate Open / `0` Close | Capture master live synth audio into RAM buffer `track2` |
| **Track 1 Quantize**| **CC 30** | `0` = 1 bar, `1` = 2 bars, `2` = 4 bars | Adjust phrase sample-buffer multiplier for Track 1 |
| **Track 2 Quantize**| **CC 31** | `0` = 1 bar, `1` = 2 bars, `2` = 4 bars | Adjust phrase sample-buffer multiplier for Track 2 |

### 3. Production Mixer & Channel Strip Controls
| Parameter | CC Track 1 | CC Track 2 | CC Live Synth | CC Microphone | Value Action |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Input Gain** | **CC 50** | **CC 55** | **CC 70** | **CC 60** | `0 - 127` (Attenuates input pre-EQ) |
| **EQ Low Cut** | **CC 51** | **CC 56** | **CC 71** | **CC 61** | `0-4kHz` cutoff sweep via `[lop~]` |
| **EQ High Cut**| **CC 52** | **CC 57** | **CC 72** | **CC 62** | `0-15kHz` cutoff sweep via `[hip~]` |
| **Level Fader**| *Crossfader*| *Crossfader*| **CC 73** | **CC 63** | `0 - 127` (Linear volume scaling) |
| **Aux FX Send**| **CC 53** | **CC 58** | **CC 74** | **CC 64** | `0 - 127` (Routes post-EQ to `gbox_fx_send`) |

*   **Crossfader (CC 45):** Smoothly transitions between Track 1 (`Value 0`) and Track 2 (`Value 127`).
*   **Master Performance Filter Sweep (CC 40):** Bipolar single-knob control. Center position (`64`) is entirely bypassed. Sweeping Left (`63 - 0`) introduces an aggressive Low-Pass Filter. Sweeping Right (`65 - 127`) introduces a High-Pass Filter.

---

## ⚙️ Host System Setup & Headless Deployment

### Local Development (Windows 10 / macOS)
1. Download and install **Pure Data Vanilla** (v0.55 or higher).
2. Install low-latency audio drivers (such as **ASIO4ALL** for Windows onboarding). Select **ASIO** under **Media -> Audio Settings**.
3. Open **Help -> Find Externals**, type **`else`**, and install the comprehensive library to activate the native `else/plaits~` object.
4. Set up your hardware interface via **Media -> MIDI Settings**. Open **`main.pd`** and check the **DSP** box.

### Headless Production Deployment (Raspberry Pi OS)
To embed this multi-file audio engine inside a dedicated custom hardware groovebox without displaying a heavy window desktop environment:
1. Mount your project files into a clear path: `/home/pi/groovebox/`.
2. Install Pure Data and the skompilowane dependencies directly via terminal:
   ```bash
   sudo apt-get update && sudo apt-get install puredata pd-else -y
   ```
3. Append this execution script inside your system startup config (`/etc/rc.local` or a specialized systemd service profile) to fire up the system on power connection:
   ```bash
   pd -nogui -rt -audiobuf 5 -alsamidi /home/pi/groovebox/main.pd &
   ```

---

## 🎹 Appendix: The 16 Plaits Engine Reference

*   **0: Virtual Analog** – Classic double detuned saw/square waves for sub-basses and soaring leads.
*   **1: Waveshaping** – Asymmetric wavefolding processing driven by a triangle core oscillator.
*   **2: 2-Operator FM** – Complex feedback-modulated carrier/modulator pairs.
*   **3: Granular Formant** – Digital formant filters emulating choir and vocal vowels.
*   **4: Harmonic Additive** – Overlapping sine wave partial generation for bell and organ structures.
*   **5: Wavetable Synthesis** – Continuous interpolation scanning across a 2D wavetable canvas grid.
*   **6: Chord Generator** – Auto-building triads and intervals driven by single notes (`timbre`/`morph` shift voicings).
*   **7: Modal Resonator** – Acoustic Karplus-Strong string physical modeling.
*   **8: Granular Cloud** – High-density particle grain clouds.
*   **9: Particle Noise** – Resonant state-variable high-pass and low-pass filtered noise profiles.
*   **10: Extended Bass Drum** – Deep punchy kick emulations with fast pitch-decay envelopes.
*   **11: Extended Snare Drum** – Dual-band physical noise structures modeled around analog snare wires.
*   **12: Metallic Hi-Hat** – Metallic cybernetic multi-operator cymbal synthesis.
*   **13 - 15: Acoustic Resonators** – Physical string, woodblock, and industrial metallic strike resonators.