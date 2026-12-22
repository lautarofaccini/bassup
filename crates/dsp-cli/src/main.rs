use bassup_dsp_cli::{fixture, report, score};
use std::path::Path;
use std::process::ExitCode;

const USAGE: &str = "usage:
  bassup-dsp report [--update]            compare the accuracy with crates/dsp-cli/baseline.json
  bassup-dsp measure <folder>             measure the labeled recordings of a folder
  bassup-dsp listen <file.wav> [low high]   print the notes of a recording, for example B0 G4";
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

fn listen(file: &str, low: &str, high: &str) -> Result<(), String> {
    let midi = |name| fixture::parse_note(name).ok_or(format!("not a note: {name}"));
    let (low, high) = (midi(low)?, midi(high)?);
    if low >= high {
        return Err("the first note has to be the lowest".into());
    }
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
