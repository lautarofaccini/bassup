use bassup_dsp::Settings;
use bassup_dsp_cli::{fixture, report, score};
use std::path::Path;
use std::process::ExitCode;

const USAGE: &str = "usage:
  bassup-dsp report [--update]            compare the accuracy with crates/dsp-cli/baseline.json
  bassup-dsp measure <folder>             measure the labeled recordings of a folder
  bassup-dsp listen <file.wav> [low high]   print the notes of a recording, for example B0 G4
  bassup-dsp events <low> <high> <gate> <file.wav>...  what the app hears, one JSON line per recording
  bassup-dsp readings <low> <high> <file.wav>  what the tuner sees: second, pitch and clarity";
const FIXTURES: &str = "fixtures";
const BASELINE: &str = "crates/dsp-cli/baseline.json";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args[..] {
        ["report"] => compare(),
        ["report", "--update"] => update(),
        ["measure", folder] => report::recordings(Path::new(folder))
            .map(|measured| print!("{}", report::table(&measured))),
        ["listen", file] => listen(file, "B0", "C5"),
        ["listen", file, low, high] => listen(file, low, high),
        ["events", low, high, gate, ref files @ ..] => events(low, high, gate, files),
        ["readings", low, high, file] => readings(low, high, file),
        ["features", out, gate, ref files @ ..] => features(out, gate, files),
        _ => Err(USAGE.into()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn compare() -> Result<(), String> {
    let baseline = std::fs::read_to_string(BASELINE).map_err(|e| format!("{BASELINE}: {e}"))?;
    let baseline = serde_json::from_str(&baseline).map_err(|e| format!("{BASELINE}: {e}"))?;
    let now = report::measure(Path::new(FIXTURES))?;
    print!("{}", report::table(&now));
    let found = report::regressions(&baseline, &now);
    if found.is_empty() {
        println!("\nNot worse than the baseline.");
        return Ok(());
    }
    println!("\nWorse than the baseline:\n");
    found.iter().for_each(|line| println!("- {line}"));
    Err("The accuracy got worse. Only if it is on purpose: pnpm accuracy --update".into())
}

fn update() -> Result<(), String> {
    let now = report::measure(Path::new(FIXTURES))?;
    print!("{}", report::table(&now));
    let json = serde_json::to_string_pretty(&now).expect("plain data");
    std::fs::write(BASELINE, json + "\n").map_err(|e| format!("{BASELINE}: {e}"))
}

fn range(low: &str, high: &str) -> Result<(i32, i32), String> {
    let midi = |name| fixture::parse_note(name).ok_or(format!("not a note: {name}"));
    let (low, high) = (midi(low)?, midi(high)?);
    if low >= high {
        return Err("the first note has to be the lowest".into());
    }
    Ok((low, high))
}

fn events(low: &str, high: &str, gate: &str, files: &[&str]) -> Result<(), String> {
    let (low, high) = range(low, high)?;
    let settings = Settings {
        gate: gate.parse().map_err(|_| format!("not a level: {gate}"))?,
        ..Settings::default()
    };
    for file in files {
        let (sound, rate) = fixture::read_wav(Path::new(file))?;
        let (notes, attacks) = score::listen_all(settings, &sound, rate, low, high, 440.0);
        let seconds = |at: u64| at as f64 / f64::from(rate);
        let notes: Vec<_> = notes
            .iter()
            .map(|note| {
                (
                    seconds(note.attack),
                    note.midi,
                    seconds(note.confirmed),
                    note.clarity,
                    note.certain.map(|(at, midi)| (seconds(at), midi)),
                )
            })
            .collect();
        let attacks: Vec<_> = attacks.into_iter().map(seconds).collect();
        println!(
            "{}",
            serde_json::json!({ "file": file, "notes": notes, "attacks": attacks })
        );
    }
    Ok(())
}

/// The pitch as often as the app reports it.
fn readings(low: &str, high: &str, file: &str) -> Result<(), String> {
    use bassup_dsp::{BLOCK, Stream};
    const REPORT: u64 = 16 * BLOCK as u64;
    let (low, high) = range(low, high)?;
    let (sound, rate) = fixture::read_wav(Path::new(file))?;
    let hz = |midi: i32| 440.0 * 2f32.powf((midi - 69) as f32 / 12.0);
    let mut stream = Stream::new(rate, hz(low), hz(high), true);
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
        if !stream.time().is_multiple_of(REPORT) {
            continue;
        }
        if let Some(pitch) = stream.pitch() {
            println!(
                "{:.3} {:.2} {:.3}",
                stream.time() as f32 / rate,
                69.0 + 12.0 * (pitch.hz / 440.0).log2(),
                pitch.clarity
            );
        }
    }
    Ok(())
}

/// What the network of `notes.rs` learns from: one row of features by note, some
/// moments after each pluck.
fn features(out: &str, gate: &str, files: &[&str]) -> Result<(), String> {
    use bassup_dsp::notes::{FEATURES, NOTES};
    use bassup_dsp::{BLOCK, Stream};
    use std::io::Write;
    let error = |e: std::io::Error| format!("{out}: {e}");
    let gate: f32 = gate.parse().map_err(|_| "not a level".to_string())?;
    let mut rows = std::io::BufWriter::new(std::fs::File::create(out).map_err(error)?);
    for file in files {
        let (sound, rate) = fixture::read_wav(Path::new(file))?;
        let loudest = sound.iter().fold(0.0f32, |max, x| max.max(x.abs()));
        let mut stream = Stream::new(rate, 28.0, 700.0, true);
        stream.configure(Settings {
            gate: gate * loudest,
            ..Settings::default()
        });
        let (mut attack, mut moments) = (None, Vec::new());
        for block in sound.as_chunks::<BLOCK>().0 {
            stream.input().copy_from_slice(block);
            stream.push();
            attack = stream.attack().or(attack);
            let Some(at) = attack else { continue };
            let time = stream.time();
            let since = (time - at) as f32 / rate;
            if !(0.03..0.6).contains(&since) || !(time / BLOCK as u64).is_multiple_of(23) {
                continue;
            }
            let Some(reader) = stream.sound() else {
                continue;
            };
            let mut row = [0.0; FEATURES];
            for note in 0..NOTES {
                reader.features(note, since, &mut row);
                for x in row {
                    rows.write_all(&((x * 8192.0) as i16).to_le_bytes())
                        .map_err(error)?;
                }
            }
            moments.push((at as f64 / f64::from(rate), since));
        }
        println!(
            "{}",
            serde_json::json!({ "file": file, "moments": moments })
        );
    }
    Ok(())
}

fn listen(file: &str, low: &str, high: &str) -> Result<(), String> {
    let (low, high) = range(low, high)?;
    let (sound, rate) = fixture::read_wav(Path::new(file))?;
    println!("seconds  midi    clarity");
    for note in score::listen(&sound, rate, low, high, 440.0) {
        println!(
            "{:7.3}  {:6.2}  {:.2}",
            note.attack as f32 / rate,
            note.midi,
            note.clarity
        );
    }
    Ok(())
}
