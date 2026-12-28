//! Accuracy per group, and its comparison with the baseline.

use crate::fixture;
use crate::phrase::{Phrase, Touch, play};
use crate::score::{Score, listen, p95};
use crate::synth::{RATE, Source};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fmt::Write;
use std::path::Path;

/// Share of the notes that may change without being a regression, in percent.
/// Rounding differs a little between Windows, Linux and processors.
const TOLERANCE: f32 = 0.25;
/// One more estimate than the baseline, in milliseconds.
const CONFIRM_TOLERANCE: f32 = 5.4;
const ATTACK_TOLERANCE: f32 = 0.5;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stats {
    pub played: usize,
    pub right: usize,
    pub octave: usize,
    pub wrong: usize,
    pub missed: usize,
    pub extra: usize,
    /// From the pluck to the confirmed note, p95 in milliseconds.
    pub confirm_ms: Option<f32>,
    /// Error in the moment of the pluck, p95 in milliseconds.
    pub attack_ms: Option<f32>,
}

impl From<&Score> for Stats {
    fn from(score: &Score) -> Self {
        let tenths = |ms: f32| (ms * 10.0).round() / 10.0;
        Self {
            played: score.played,
            right: score.right,
            octave: score.octave,
            wrong: score.wrong,
            missed: score.missed,
            extra: score.extra,
            confirm_ms: p95(&score.confirm_ms).map(tenths),
            attack_ms: p95(&score.attack_ms).map(tenths),
        }
    }
}

pub type Report = BTreeMap<String, Stats>;

struct Scenario {
    name: &'static str,
    range: (i32, i32),
    gap: f32,
    softer: bool,
    /// Steps from the first note.
    melody: &'static [i32],
}

const REPEATED: &[i32] = &[0; 8];
const MELODY: &[i32] = &[0, 1, 7, 12, 0, 5, 2, 12];

/// Four strings in E, in C drop, and six strings.
const SCENARIOS: [Scenario; 5] = [
    Scenario {
        name: "repeated E",
        range: (28, 63),
        gap: 0.15,
        softer: false,
        melody: REPEATED,
    },
    Scenario {
        name: "repeated C drop",
        range: (22, 59),
        gap: 0.15,
        softer: false,
        melody: REPEATED,
    },
    Scenario {
        name: "repeated softer",
        range: (22, 59),
        gap: 0.15,
        softer: true,
        melody: REPEATED,
    },
    Scenario {
        name: "melody",
        range: (23, 72),
        gap: 0.25,
        softer: false,
        melody: MELODY,
    },
    Scenario {
        name: "long",
        range: (22, 59),
        gap: 3.0,
        softer: false,
        melody: &[0],
    },
];

const SOURCES: [Source; 4] = [
    Source::Direct,
    Source::SmallMic,
    Source::TinyMic,
    Source::NoFundamental,
];

fn run(scenario: &Scenario, source: Source) -> Score {
    let (low, high) = scenario.range;
    let mut score = Score::default();
    for midi in low..=high {
        let turn = |by: &i32| {
            if midi + by > high {
                midi - by
            } else {
                midi + by
            }
        };
        let midis: Vec<i32> = scenario.melody.iter().map(turn).collect();
        for touch in [Touch::Muted, Touch::Ringing] {
            for snr_db in [40.0, 20.0] {
                let phrase = Phrase {
                    source,
                    touch,
                    snr_db,
                    gap: scenario.gap,
                    softer: scenario.softer,
                };
                let (sound, played) = play(&midis, &phrase);
                score.judge(&played, &listen(&sound, RATE, low, high, 440.0), RATE);
            }
        }
    }
    score
}

/// Measures every synthetic scenario and every recording in `fixtures`.
pub fn measure(fixtures: &Path) -> Result<Report, String> {
    let mut report: Report = std::thread::scope(|scope| {
        let threads = SOURCES.map(|source| {
            scope.spawn(move || {
                let stats = |s: &Scenario| {
                    (
                        format!("synthetic / {} / {source:?}", s.name),
                        Stats::from(&run(s, source)),
                    )
                };
                SCENARIOS.iter().map(stats).collect::<Vec<_>>()
            })
        });
        threads
            .into_iter()
            .flat_map(|t| t.join().expect("no panics"))
            .collect()
    });
    report.append(&mut recordings(fixtures)?);
    Ok(report)
}

/// Measures only the recordings of a folder.
pub fn recordings(folder: &Path) -> Result<Report, String> {
    let mut report = Report::new();
    let mut recorded: BTreeMap<String, Score> = BTreeMap::new();
    for path in fixture::find(folder)? {
        let recording = fixture::read(&path)?;
        let alone = format!("{} / after a silence", recording.input);
        recorded
            .entry(alone)
            .or_default()
            .add(recording.score_alone());
        let input = recording.input.clone();
        recorded.entry(input).or_default().add(recording.score());
    }
    for (input, score) in &recorded {
        report.insert(format!("recorded / {input}"), Stats::from(score));
    }
    Ok(report)
}

/// Everything that got worse, or that cannot be compared.
pub fn regressions(baseline: &Report, now: &Report) -> Vec<String> {
    let mut found = Vec::new();
    for group in baseline.keys().filter(|group| !now.contains_key(*group)) {
        found.push(format!("{group}: no longer measured"));
    }
    for (group, new) in now {
        let Some(old) = baseline.get(group) else {
            found.push(format!("{group}: not in the baseline"));
            continue;
        };
        if old.played != new.played {
            found.push(format!(
                "{group}: played {} -> {} notes",
                old.played, new.played
            ));
            continue;
        }
        let percent = |count: usize| 100.0 * count as f32 / new.played.max(1) as f32;
        if percent(old.right) - percent(new.right) > TOLERANCE {
            found.push(format!("{group}: right {} -> {}", old.right, new.right));
        }
        let errors = [
            ("octave", old.octave, new.octave),
            ("wrong", old.wrong, new.wrong),
            ("extra", old.extra, new.extra),
        ];
        for (name, old, new) in errors {
            if percent(new) - percent(old) > TOLERANCE {
                found.push(format!("{group}: {name} {old} -> {new}"));
            }
        }
        let times = [
            ("confirm", old.confirm_ms, new.confirm_ms, CONFIRM_TOLERANCE),
            ("attack", old.attack_ms, new.attack_ms, ATTACK_TOLERANCE),
        ];
        for (name, old, new, tolerance) in times {
            if let (Some(old), Some(new)) = (old, new)
                && new - old > tolerance
            {
                found.push(format!("{group}: {name} {old} -> {new} ms"));
            }
        }
    }
    found
}

/// Markdown table, readable in a terminal and in the GitHub summary.
pub fn table(report: &Report) -> String {
    let mut out = String::from(
        "| Group | Played | Right | Octave | Wrong | Missed | Extra | Confirm p95 | Attack p95 |\n\
         | --- | --: | --: | --: | --: | --: | --: | --: | --: |\n",
    );
    let ms = |value: Option<f32>| value.map_or("-".into(), |v| format!("{v:.1} ms"));
    for (group, s) in report {
        let right = 100.0 * s.right as f32 / s.played.max(1) as f32;
        let (confirm, attack) = (ms(s.confirm_ms), ms(s.attack_ms));
        writeln!(
            out,
            "| {group} | {} | {right:.2} % | {} | {} | {} | {} | {confirm} | {attack} |",
            s.played, s.octave, s.wrong, s.missed, s.extra
        )
        .expect("writing to a string");
    }
    out
}
