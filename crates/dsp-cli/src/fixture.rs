//! Labeled recordings: `name.wav` next to `name.json`. See `fixtures/README.md`.

use crate::score::{Heard, Played, Score, listen_with};
use bassup_dsp::Settings;
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Label {
    pub schema: u32,
    /// What the recording came through, such as "mic" or "interface".
    pub input: String,
    /// Open strings from the lowest, spelled: "Eb1".
    pub tuning: Vec<String>,
    pub a4_hz: f32,
    pub frets: i32,
    /// Level that a pluck has to pass, as calibrated. Omitted for the default.
    pub gate: Option<f32>,
    pub notes: Vec<LabeledNote>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LabeledNote {
    /// 0 is the lowest string.
    pub string: usize,
    pub fret: i32,
    /// Seconds from the start, when it is known.
    pub attack: Option<f64>,
}

/// Midi number of a spelled note: "Bb0" is 22.
pub fn parse_note(name: &str) -> Option<i32> {
    let mut chars = name.chars();
    let step = match chars.next()? {
        'C' => 0,
        'D' => 2,
        'E' => 4,
        'F' => 5,
        'G' => 7,
        'A' => 9,
        'B' => 11,
        _ => return None,
    };
    let rest = chars.as_str();
    let octave = rest.trim_start_matches(['#', 'b']);
    let accidentals: i32 = rest[..rest.len() - octave.len()]
        .chars()
        .map(|c| if c == '#' { 1 } else { -1 })
        .sum();
    Some(12 * (octave.parse::<i32>().ok()? + 1) + step + accidentals)
}

/// Mono samples (the first channel) and sample rate.
pub fn read_wav(path: &Path) -> Result<(Vec<f32>, f32), String> {
    let error = |e: hound::Error| format!("{}: {e}", path.display());
    let mut reader = hound::WavReader::open(path).map_err(error)?;
    let spec = reader.spec();
    let channels = spec.channels as usize;
    let samples: Result<Vec<f32>, _> = match spec.sample_format {
        hound::SampleFormat::Float => reader.samples::<f32>().step_by(channels).collect(),
        hound::SampleFormat::Int => {
            let scale = 1.0 / (1u64 << (spec.bits_per_sample - 1)) as f32;
            let samples = reader.samples::<i32>().step_by(channels);
            samples.map(|s| s.map(|s| s as f32 * scale)).collect()
        }
    };
    Ok((samples.map_err(error)?, spec.sample_rate as f32))
}

/// The rate at which the app listens, in most computers and phones.
const APP_RATE: f32 = 48_000.0;
/// Samples of the recording that make each new one, at each side.
const REACH: isize = 24;

/// The recordings are small, but the detector has to hear them as the app does.
fn at_app_rate(sound: Vec<f32>, rate: f32) -> (Vec<f32>, f32) {
    let times = (APP_RATE / rate).round() as usize;
    if times < 2 || times as f32 * rate != APP_RATE {
        return (sound, rate);
    }
    // The ideal low-pass filter, with a window that ends it softly.
    let weight = |x: f32| {
        let turn = std::f32::consts::PI * x;
        let window = 0.5 + 0.5 * (turn / (REACH + 1) as f32).cos();
        if x == 0.0 {
            1.0
        } else {
            window * turn.sin() / turn
        }
    };
    let raised = (0..sound.len() * times).map(|i| {
        let from = (i / times) as isize;
        let part = (i % times) as f32 / times as f32;
        (-REACH..=REACH)
            .filter_map(|k| {
                let sample = sound.get(usize::try_from(from + k).ok()?)?;
                Some(sample * weight(part - k as f32))
            })
            .sum()
    });
    (raised.collect(), APP_RATE)
}

/// Path of every label in a folder, in a fixed order.
pub fn find(folder: &Path) -> Result<Vec<PathBuf>, String> {
    let entries = std::fs::read_dir(folder).map_err(|e| format!("{}: {e}", folder.display()))?;
    let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort();
    // A recording that nobody measures would go unnoticed.
    for wav in paths
        .iter()
        .filter(|p| p.extension().is_some_and(|e| e == "wav"))
    {
        if !wav.with_extension("json").exists() {
            return Err(format!("{}: missing label", wav.display()));
        }
    }
    paths.retain(|p| p.extension().is_some_and(|e| e == "json"));
    Ok(paths)
}

/// A labeled recording, ready to be heard.
pub struct Recording {
    pub input: String,
    settings: Settings,
    sound: Vec<f32>,
    rate: f32,
    /// Lowest and highest note of the instrument.
    range: (i32, i32),
    a4_hz: f32,
    played: Vec<Played>,
}

pub fn read(path: &Path) -> Result<Recording, String> {
    let error = |e: String| format!("{}: {e}", path.display());
    let text = std::fs::read_to_string(path).map_err(|e| error(e.to_string()))?;
    let label: Label = serde_json::from_str(&text).map_err(|e| error(e.to_string()))?;
    if label.schema != 1 {
        return Err(error(format!("unknown schema {}", label.schema)));
    }
    let open: Option<Vec<i32>> = label.tuning.iter().map(|name| parse_note(name)).collect();
    let open = open.ok_or_else(|| error("invalid tuning".into()))?;
    let (Some(low), Some(high)) = (open.iter().min(), open.iter().max()) else {
        return Err(error("empty tuning".into()));
    };
    if label.notes.len() > 1 && label.notes.iter().any(|note| note.attack.is_none()) {
        return Err(error("several notes need the time of each attack".into()));
    }
    let (sound, rate) = read_wav(&path.with_extension("wav"))?;
    let (sound, rate) = at_app_rate(sound, rate);
    let mut played = Vec::new();
    for note in &label.notes {
        let valid = (0..=label.frets).contains(&note.fret);
        let open = open.get(note.string).filter(|_| valid);
        let open = open.ok_or_else(|| error(format!("not on the neck: {note:?}")))?;
        let at = note.attack.map(|seconds| (seconds * rate as f64) as u64);
        played.push(Played {
            at,
            midi: open + note.fret,
        });
    }
    let mut settings = Settings::default();
    settings.gate = label.gate.unwrap_or(settings.gate);
    Ok(Recording {
        input: label.input,
        settings,
        sound,
        rate,
        range: (*low, high + label.frets),
        a4_hz: label.a4_hz,
        played,
    })
}

/// What sounds before a note that is heard alone, in seconds.
const SILENCE: f32 = 1.0;
/// Kept of the sound before its pluck, and left out before the next one, in seconds.
const EDGE: f32 = 0.004;

impl Recording {
    fn listen(&self, sound: &[f32]) -> Vec<Heard> {
        let (low, high) = self.range;
        listen_with(self.settings, sound, self.rate, low, high, self.a4_hz)
    }

    /// As it was played.
    pub fn score(&self) -> Score {
        let mut score = Score::default();
        score.judge(&self.played, &self.listen(&self.sound), self.rate);
        score
    }

    /// Each note by itself, after a silence: how who waits for each question plays.
    pub fn score_alone(&self) -> Score {
        let samples = |seconds: f32| (seconds * self.rate) as usize;
        let mut score = Score::default();
        for (i, note) in self.played.iter().enumerate() {
            let Some(at) = note.at else { continue };
            let next = self.played.get(i + 1).and_then(|next| next.at);
            let end = next.map_or(self.sound.len(), |next| next as usize - samples(EDGE));
            let from = (at as usize).saturating_sub(samples(EDGE));
            let mut sound = vec![0.0; samples(SILENCE)];
            let at = (sound.len() + at as usize - from) as u64;
            sound.extend(&self.sound[from..end.min(self.sound.len())]);
            sound.extend(vec![0.0; samples(SILENCE)]);
            let played = Played {
                at: Some(at),
                midi: note.midi,
            };
            score.judge(&[played], &self.listen(&sound), self.rate);
        }
        score
    }
}
