use bassup_dsp_cli::fixture::{self, parse_note};
use bassup_dsp_cli::phrase::{Phrase, Touch, play};
use bassup_dsp_cli::report::{Report, Stats, regressions};
use bassup_dsp_cli::synth::{RATE, Source};
use std::path::PathBuf;

const GOOD: Stats = Stats {
    played: 1000,
    right: 990,
    octave: 1,
    wrong: 1,
    missed: 8,
    extra: 2,
    confirm_ms: Some(60.0),
    attack_ms: Some(2.0),
};

fn report(stats: Stats) -> Report {
    Report::from([("mic".to_string(), stats)])
}

#[test]
fn equal_or_better_passes() {
    let better = Stats {
        right: 1000,
        octave: 0,
        wrong: 0,
        missed: 0,
        extra: 0,
        ..GOOD
    };
    for now in [
        GOOD,
        better,
        Stats {
            confirm_ms: Some(40.0),
            ..GOOD
        },
    ] {
        assert_eq!(regressions(&report(GOOD), &report(now)), [""; 0]);
    }
}

#[test]
fn every_way_of_getting_worse_is_reported() {
    let worse = [
        Stats {
            right: 985,
            missed: 13,
            ..GOOD
        },
        Stats { octave: 5, ..GOOD },
        Stats { wrong: 5, ..GOOD },
        Stats { extra: 6, ..GOOD },
        Stats {
            confirm_ms: Some(66.0),
            ..GOOD
        },
        Stats {
            attack_ms: Some(3.0),
            ..GOOD
        },
        Stats {
            played: 900,
            ..GOOD
        },
    ];
    for now in worse {
        assert_eq!(
            regressions(&report(GOOD), &report(now.clone())).len(),
            1,
            "{now:?}"
        );
    }
}

#[test]
fn groups_cannot_appear_or_disappear_unnoticed() {
    assert_eq!(regressions(&report(GOOD), &Report::new()).len(), 1);
    assert_eq!(regressions(&Report::new(), &report(GOOD)).len(), 1);
}

#[test]
fn one_lost_recording_out_of_168_is_a_regression() {
    let old = Stats {
        played: 168,
        right: 168,
        octave: 0,
        wrong: 0,
        missed: 0,
        extra: 0,
        ..GOOD
    };
    let new = Stats {
        right: 167,
        missed: 1,
        ..old.clone()
    };
    assert_eq!(regressions(&report(old), &report(new)).len(), 1);
}

#[test]
fn spelled_notes() {
    for (name, midi) in [
        ("Bb0", Some(22)),
        ("E1", Some(28)),
        ("A#0", Some(22)),
        ("C5", Some(72)),
    ] {
        assert_eq!(parse_note(name), midi, "{name}");
    }
    for name in ["", "H1", "E", "Eb", "e1"] {
        assert_eq!(parse_note(name), None, "{name}");
    }
}

/// Writes a recording of E1 and G1 with its label and returns the label path.
fn recording(test: &str, notes: &str) -> PathBuf {
    let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(test);
    std::fs::create_dir_all(&folder).unwrap();
    let phrase = Phrase {
        source: Source::SmallMic,
        touch: Touch::Muted,
        snr_db: 40.0,
        gap: 0.5,
        softer: false,
    };
    let (sound, _) = play(&[28, 31], &phrase);
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: RATE as u32,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut wav = hound::WavWriter::create(folder.join("take.wav"), spec).unwrap();
    for x in sound {
        wav.write_sample((x * 32767.0) as i16).unwrap();
        wav.write_sample(0i16).unwrap();
    }
    wav.finalize().unwrap();
    let label = format!(
        r#"{{"schema":1,"input":"mic","tuning":["E1","A1","D2","G2"],"a4Hz":440,"frets":20,"notes":{notes}}}"#
    );
    std::fs::write(folder.join("take.json"), label).unwrap();
    folder.join("take.json")
}

#[test]
fn measures_a_recording() {
    let notes = r#"[{"string":0,"fret":0,"attack":0.5},{"string":0,"fret":3,"attack":1.0}]"#;
    let path = recording("right", notes);
    assert_eq!(
        fixture::find(path.parent().unwrap()).unwrap(),
        std::slice::from_ref(&path)
    );
    let heard = fixture::read(&path).unwrap();
    let (input, score) = (&heard.input, heard.score());
    assert_eq!(
        (input.as_str(), score.played, score.right, score.extra),
        ("mic", 2, 2, 0)
    );
}

#[test]
fn a_wrong_label_is_not_right() {
    let notes = r#"[{"string":0,"fret":1,"attack":0.5},{"string":2,"fret":5,"attack":1.0}]"#;
    let score = fixture::read(&recording("wrong", notes)).unwrap().score();
    assert_eq!((score.right, score.wrong, score.octave), (0, 1, 1));
}

#[test]
fn rejects_labels_that_cannot_be_judged() {
    let cases = [
        (
            "no-time",
            r#"[{"string":0,"fret":0},{"string":0,"fret":3}]"#,
        ),
        ("no-string", r#"[{"string":4,"fret":0}]"#),
        ("no-fret", r#"[{"string":0,"fret":21}]"#),
    ];
    for (name, notes) in cases {
        assert!(fixture::read(&recording(name, notes)).is_err(), "{name}");
    }
}
