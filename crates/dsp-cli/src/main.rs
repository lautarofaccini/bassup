use bassup_dsp::Settings;
use bassup_dsp_cli::{fixture, report, score};
use std::path::Path;
use std::process::ExitCode;

const USAGE: &str = "usage:
  bassup-dsp report [--update]            compare the accuracy with crates/dsp-cli/baseline.json
  bassup-dsp measure <folder>             measure the labeled recordings of a folder
  bassup-dsp listen <file.wav> [low high]   print the notes of a recording, for example B0 G4
  bassup-dsp events <low> <high> <file.wav>...  what the app hears, one JSON line per recording";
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
        ["events", low, high, ref files @ ..] => events(low, high, files),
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

fn events(low: &str, high: &str, files: &[&str]) -> Result<(), String> {
    let (low, high) = range(low, high)?;
    for file in files {
        let (sound, rate) = fixture::read_wav(Path::new(file))?;
        let (notes, attacks) =
            score::listen_all(Settings::default(), &sound, rate, low, high, 440.0);
        let seconds = |at: u64| at as f64 / f64::from(rate);
        let notes: Vec<_> = notes
            .iter()
            .map(|note| (seconds(note.attack), note.midi))
            .collect();
        let attacks: Vec<_> = attacks.into_iter().map(seconds).collect();
        println!(
            "{}",
            serde_json::json!({ "file": file, "notes": notes, "attacks": attacks })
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
