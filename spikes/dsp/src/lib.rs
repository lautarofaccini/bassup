//! Spike: MPM pitch detection over a 4096-sample window, every 512 samples.
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex, num_complex::Complex32};
use std::sync::Arc;

pub const WINDOW: usize = 4096;
pub const HOP: usize = 512;
pub const BLOCK: usize = 128;
const FFT: usize = WINDOW * 2;
const MIN_HZ: f32 = 27.0;
const PEAK_RATIO: f32 = 0.9;

pub struct Dsp {
    sample_rate: f32,
    input: [f32; BLOCK],
    ring: Vec<f32>,
    pos: usize,
    since_hop: usize,
    frame: Vec<f32>,
    time: Vec<f32>,
    freq: Vec<Complex32>,
    scratch: Vec<Complex32>,
    nsdf: Vec<f32>,
    forward: Arc<dyn RealToComplex<f32>>,
    inverse: Arc<dyn ComplexToReal<f32>>,
    pub hz: f32,
    pub clarity: f32,
    pub rms: f32,
}

impl Dsp {
    pub fn new(sample_rate: f32) -> Self {
        let mut planner = RealFftPlanner::<f32>::new();
        let forward = planner.plan_fft_forward(FFT);
        let inverse = planner.plan_fft_inverse(FFT);
        let scratch = forward.get_scratch_len().max(inverse.get_scratch_len());
        Self {
            sample_rate,
            input: [0.0; BLOCK],
            ring: vec![0.0; WINDOW],
            pos: 0,
            since_hop: 0,
            frame: vec![0.0; WINDOW],
            time: vec![0.0; FFT],
            freq: forward.make_output_vec(),
            scratch: vec![Complex32::default(); scratch],
            nsdf: vec![0.0; (sample_rate / MIN_HZ) as usize + 2],
            forward,
            inverse,
            hz: 0.0,
            clarity: 0.0,
            rms: 0.0,
        }
    }

    pub fn input(&mut self) -> &mut [f32; BLOCK] {
        &mut self.input
    }

    /// Consumes the input block. Returns true when there is a new estimate.
    pub fn push(&mut self) -> bool {
        self.ring[self.pos..self.pos + BLOCK].copy_from_slice(&self.input);
        self.pos = (self.pos + BLOCK) % WINDOW;
        self.since_hop += BLOCK;
        if self.since_hop < HOP {
            return false;
        }
        self.since_hop = 0;
        self.analyze();
        true
    }

    fn analyze(&mut self) {
        let tail = WINDOW - self.pos;
        self.frame[..tail].copy_from_slice(&self.ring[self.pos..]);
        self.frame[tail..].copy_from_slice(&self.ring[..self.pos]);
        self.time[..WINDOW].copy_from_slice(&self.frame);
        self.time[WINDOW..].fill(0.0);
        self.hz = 0.0;
        self.clarity = 0.0;

        let fwd = self.forward.get_scratch_len();
        let inv = self.inverse.get_scratch_len();
        self.forward
            .process_with_scratch(&mut self.time, &mut self.freq, &mut self.scratch[..fwd])
            .expect("fft sizes");
        for bin in &mut self.freq {
            *bin = Complex32::new(bin.norm_sqr(), 0.0);
        }
        self.inverse
            .process_with_scratch(&mut self.freq, &mut self.time, &mut self.scratch[..inv])
            .expect("fft sizes");

        let energy: f32 = self.frame.iter().map(|x| x * x).sum();
        self.rms = (energy / WINDOW as f32).sqrt();
        if self.rms < 1e-4 {
            return;
        }
        let mut norm = 2.0 * energy;
        for lag in 0..self.nsdf.len() {
            if lag > 0 {
                norm -= self.frame[lag - 1].powi(2) + self.frame[WINDOW - lag].powi(2);
            }
            self.nsdf[lag] = 2.0 * self.time[lag] / FFT as f32 / norm.max(1e-12);
        }
        self.pick_peak();
    }

    fn pick_peak(&mut self) {
        let n = &self.nsdf;
        let Some(start) = n.iter().position(|v| *v <= 0.0) else {
            return;
        };
        let is_peak = |i: usize| n[i] > 0.0 && n[i] >= n[i - 1] && n[i] > n[i + 1];
        let range = start.max(1)..n.len() - 1;
        let best = range.clone().filter(|i| is_peak(*i)).map(|i| n[i]).fold(0.0, f32::max);
        if best <= 0.0 {
            return;
        }
        let Some(i) = range.clone().find(|i| is_peak(*i) && n[*i] >= PEAK_RATIO * best) else {
            return;
        };
        let (a, b, c) = (n[i - 1], n[i], n[i + 1]);
        let shift = 0.5 * (a - c) / (a - 2.0 * b + c);
        self.hz = self.sample_rate / (i as f32 + shift);
        self.clarity = b - 0.25 * (a - c) * shift;
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn dsp_new(sample_rate: f32) -> *mut Dsp {
    Box::into_raw(Box::new(Dsp::new(sample_rate)))
}

/// # Safety
/// `dsp` must come from `dsp_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dsp_input(dsp: *mut Dsp) -> *mut f32 {
    unsafe { (*dsp).input.as_mut_ptr() }
}

/// # Safety
/// `dsp` must come from `dsp_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dsp_push(dsp: *mut Dsp) -> u32 {
    unsafe { (*dsp).push() as u32 }
}

/// # Safety
/// `dsp` must come from `dsp_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dsp_hz(dsp: *const Dsp) -> f32 {
    unsafe { (*dsp).hz }
}

/// # Safety
/// `dsp` must come from `dsp_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dsp_clarity(dsp: *const Dsp) -> f32 {
    unsafe { (*dsp).clarity }
}

/// # Safety
/// `dsp` must come from `dsp_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dsp_rms(dsp: *const Dsp) -> f32 {
    unsafe { (*dsp).rms }
}
