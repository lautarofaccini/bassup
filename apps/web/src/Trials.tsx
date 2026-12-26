import { trialLibrary } from "@bassup/content/trials";
import { createResource, createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { Check } from "./fields.tsx";
import { type FileToSave, timestamp } from "./files.ts";
import { filmExtension, readyToMove } from "./film.ts";
import { Icon, IconButton, Segments } from "./icons.tsx";
import { type Pass, passes } from "./passes.ts";
import { BUILD, platform } from "./platform.ts";
import { profileKnown } from "./progress.ts";
import {
  isTested,
  minutesOf,
  paceName,
  pacesOf,
  pendingOf,
  QUESTIONS,
  resultText,
  sectionName,
  shortResult,
  type TestItem,
  testItems,
} from "./rounds.ts";
import { SaveFiles } from "./SaveFiles.tsx";
import { Inner } from "./Shell.tsx";
import { setSettings, settings, t } from "./settings.ts";
import { songs } from "./songs.ts";
import { zip } from "./zip.ts";

const KEY = "bassup.testAnswers";

interface Answers {
  readonly answers: Readonly<Record<string, boolean>>;
  readonly comment: string;
}

function readAnswers(): Answers {
  const none = { answers: {}, comment: "" };
  try {
    return { ...none, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return none;
  }
}
const [told, setTold] = createSignal(readAnswers());
function tell(change: Partial<Answers>) {
  setTold({ ...told(), ...change });
  try {
    localStorage.setItem(KEY, JSON.stringify(told()));
  } catch {}
}

/** Until the film follows the sound again, in seconds. */
const FILM_LATE = 0.3;

/** What was tested and what is left, by sections. */
export function Trials(props: {
  section?: string | undefined;
  item?: string | undefined;
  onOpen: (section?: string, item?: string) => void;
  onStart: (items: readonly TestItem[], section?: string) => void;
  onBack: () => void;
}) {
  const [kept, { mutate }] = createResource(async () => {
    await profileKnown;
    const [done, tabs] = await Promise.all([
      passes.of(settings.profileId).catch(() => []),
      songs.of(settings.profileId).catch(() => []),
    ]);
    return { done: done.filter((each) => each.instrument === settings.instrument), tabs };
  });
  const done = () => kept.latest?.done ?? [];
  const items = () => testItems(kept.latest?.tabs ?? []);
  const sections = () => [...new Set(items().map(({ section }) => section))];
  const inSection = (section: string) => items().filter((each) => each.section === section);
  const chosen = () => items().find(({ id }) => id === props.item);
  /** What is left. Once nothing is, all of it again. */
  const toPlay = (all: readonly TestItem[]) => {
    const pending = pendingOf(all, done());
    return pending.length > 0 ? pending : all;
  };
  const change = (next: Pass) => {
    void passes.save(next).catch(console.error);
    mutate(
      (now) => now && { ...now, done: now.done.map((each) => (each.id === next.id ? next : each)) },
    );
  };
  const forget = async () => {
    for (const { id } of done()) await passes.remove(id);
    tell({ answers: {}, comment: "" });
    mutate((now) => now && { ...now, done: [] });
  };
  return (
    <Switch>
      <Match when={!kept.latest}>
        <Inner title={t().trials} onBack={props.onBack}>
          {""}
        </Inner>
      </Match>
      <Match when={props.section === QUESTIONS}>
        <Questions onBack={props.onBack} />
      </Match>
      <Match when={chosen()} keyed>
        {(item) => (
          <ItemResults
            item={item}
            done={done().filter((pass) => pass.item === item.id)}
            onChange={change}
            onStart={() => props.onStart([item], item.section)}
            onBack={props.onBack}
          />
        )}
      </Match>
      <Match when={props.section}>
        {(section) => (
          <Inner class="trials" title={sectionName(section())} onBack={props.onBack}>
            <StartButton
              items={toPlay(inSection(section()))}
              all={inSection(section()).length}
              onStart={(all) => props.onStart(all, section())}
            />
            <ul class="tested">
              <For each={inSection(section())}>
                {(item) => (
                  <ItemRow
                    item={item}
                    done={done()}
                    onOpen={() => props.onOpen(section(), item.id)}
                    onStart={() => props.onStart([item], section())}
                  />
                )}
              </For>
            </ul>
          </Inner>
        )}
      </Match>
      <Match when={true}>
        <Inner class="trials" title={t().trials} onBack={props.onBack}>
          <p>{t().trialsHint}</p>
          <div class="row">
            <Check
              label={t().filmTests}
              checked={settings.filmsTests}
              onChange={(on) => setSettings("filmsTests", on)}
            />
          </div>
          <StartButton
            items={toPlay(items())}
            all={items().length}
            onStart={(all) => props.onStart(all)}
          />
          <ul class="test-sections">
            <For each={sections()}>
              {(section) => (
                <li>
                  <button type="button" onClick={() => props.onOpen(section)}>
                    <span>{sectionName(section)}</span>
                    <small>
                      {inSection(section).filter((item) => isTested(item, done())).length}/
                      {inSection(section).length}
                    </small>
                  </button>
                </li>
              )}
            </For>
            <li>
              <button type="button" onClick={() => props.onOpen(QUESTIONS)}>
                <span>{sectionName(QUESTIONS)}</span>
                <small>
                  {Object.keys(told().answers).length}/{trialLibrary.questions.length}
                </small>
              </button>
            </li>
          </ul>
          <Show when={done().length > 0}>
            <Results items={items()} done={done()} onForget={forget} />
          </Show>
        </Inner>
      </Match>
    </Switch>
  );
}

function StartButton(props: {
  items: readonly TestItem[];
  all: number;
  onStart: (items: readonly TestItem[]) => void;
}) {
  return (
    <button
      type="button"
      class="wide primary"
      disabled={props.items.length === 0}
      onClick={() => props.onStart(props.items)}
    >
      <Icon name="start" />
      {props.items.length < props.all ? t().testRest : t().testAll} ·{" "}
      {t().minutes(minutesOf(props.items))}
    </button>
  );
}

const ofPace = (done: readonly Pass[], item: TestItem) =>
  pacesOf(item).map((pace) => ({
    pace,
    /** The best of the two. */
    pass: done
      .filter((each) => each.item === item.id && each.pace === pace)
      .toSorted((a, b) => Number(b.clean) - Number(a.clean) || b.right - a.right)[0],
  }));

const isGood = ({ pace, clean }: Pass) => (pace === "wrong" ? !clean : clean);

function ItemRow(props: {
  item: TestItem;
  done: readonly Pass[];
  onOpen: () => void;
  onStart: () => void;
}) {
  const results = () => ofPace(props.done, props.item);
  const isEmpty = () => results().every(({ pass }) => !pass);
  return (
    <li>
      <button type="button" class="open" disabled={isEmpty()} onClick={() => props.onOpen()}>
        <span>{props.item.name}</span>
        <Show when={!isEmpty()} fallback={<small>{t().notTested}</small>}>
          <For each={results()}>
            {({ pace, pass }) => (
              <small classList={{ good: pass && isGood(pass), bad: pass && !isGood(pass) }}>
                {pace !== "once" && `${t().paces[pace]}: `}
                {pass ? shortResult(pass) : t().notTested}
              </small>
            )}
          </For>
        </Show>
      </button>
      <IconButton
        icon={isEmpty() ? "start" : "again"}
        label={`${isEmpty() ? t().start : t().testOne}: ${props.item.name}`}
        onClick={props.onStart}
      />
    </li>
  );
}

const paceOf = (pass: Pass) =>
  [paceName(pass, pass.pace, pass.bpm), pass.take > 1 ? t().secondTake : ""]
    .filter(Boolean)
    .join(" · ");

/** Each pass, with its sound and its film. */
function ItemResults(props: {
  item: TestItem;
  done: readonly Pass[];
  onChange: (pass: Pass) => void;
  onStart: () => void;
  onBack: () => void;
}) {
  const all = () => {
    const paces = pacesOf(props.item);
    return props.done.toSorted(
      (a, b) => paces.indexOf(a.pace) - paces.indexOf(b.pace) || a.take - b.take,
    );
  };
  const [open, setOpen] = createSignal<string | null>(null);
  const shown = () => all().find(({ id }) => id === open()) ?? all()[0];
  return (
    <Inner class="trials" title={props.item.name} onBack={props.onBack}>
      <ul class="tested one">
        <For each={all()}>
          {(pass) => (
            <li>
              <button
                type="button"
                class="open"
                aria-pressed={shown()?.id === pass.id}
                onClick={() => setOpen(pass.id)}
              >
                <span>{paceOf(pass) || t().testDone}</span>
                <small classList={{ good: isGood(pass), bad: !isGood(pass) }}>
                  {resultText(pass)}
                  {pass.disputed && ` · ${t().appWasWrong}`}
                </small>
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={shown()?.id} keyed>
        <Player pass={shown() as Pass} />
      </Show>
      <Show when={shown()}>
        {(pass) => (
          <Check
            label={t().appWasWrong}
            checked={pass().disputed}
            onChange={(disputed) => props.onChange({ ...pass(), disputed })}
          />
        )}
      </Show>
      <button type="button" class="wide" onClick={() => props.onStart()}>
        <Icon name="again" />
        {t().testOne}
      </button>
    </Inner>
  );
}

function Player(props: { pass: Pass }) {
  const { sound, film, filmLead } = props.pass;
  let audio: HTMLAudioElement | undefined;
  let video: HTMLVideoElement | undefined;
  const urlOf = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    onCleanup(() => URL.revokeObjectURL(url));
    return url;
  };
  /** The film goes with the sound. */
  function follow() {
    if (!audio || !video) return;
    const at = audio.currentTime + filmLead;
    if (Math.abs(video.currentTime - at) > FILM_LATE) video.currentTime = Math.max(0, at);
    if (audio.paused) video.pause();
    else if (video.paused) video.play().catch(console.warn);
  }
  return (
    <div class="pass-player">
      <Show when={film}>
        {(blob) => (
          <video
            ref={video}
            src={urlOf(blob())}
            muted
            playsinline
            onLoadedMetadata={(event) => void readyToMove(event.currentTarget).then(follow)}
          />
        )}
      </Show>
      <Show when={sound} fallback={<p>{t().noSoundKept}</p>}>
        {(blob) => (
          // biome-ignore lint/a11y/useMediaCaption: it is an instrument, without words.
          <audio
            ref={audio}
            controls
            src={urlOf(blob())}
            aria-label={t().hearPass}
            onPlay={follow}
            onPause={follow}
            onSeeked={follow}
            onTimeUpdate={follow}
          />
        )}
      </Show>
    </div>
  );
}

function Questions(props: { onBack: () => void }) {
  return (
    <Inner class="trials" title={t().testQuestions} onBack={props.onBack}>
      <div class="questions">
        <For each={trialLibrary.questions}>
          {({ id, text }) => (
            <Segments
              label={text[settings.language]}
              shown
              value={id in told().answers ? String(told().answers[id]) : ""}
              options={[
                ["true", t().yes],
                ["false", t().no],
              ]}
              onChange={(value) => tell({ answers: { ...told().answers, [id]: value === "true" } })}
            />
          )}
        </For>
      </div>
      <label class="comment">
        {t().trialComment}
        <textarea
          rows="3"
          value={told().comment}
          onInput={(event) => tell({ comment: event.currentTarget.value })}
        />
      </label>
    </Inner>
  );
}

/** Everything that was tested, to take it out of the app. */
function Results(props: {
  items: readonly TestItem[];
  done: readonly Pass[];
  onForget: () => void;
}) {
  const [copied, setCopied] = createSignal(false);
  const [deleting, setDeleting] = createSignal(false);
  const report = () => ({
    test: "round",
    platform: platform(),
    build: BUILD,
    instrument: settings.instrument,
    tuning: settings.tuningId,
    userAgent: navigator.userAgent,
    ...told(),
  });
  /** One line for each pass: short enough to paste in a chat. */
  const text = () => {
    const lines = props.done
      .toSorted((a, b) => a.at - b.at)
      .map(({ item, kind, pace, bpm, take, right, all, extra, clean, disputed, detail }) =>
        JSON.stringify({
          item: kind === "song" ? "song" : item,
          pace,
          ...(bpm !== null && { bpm }),
          ...(take > 1 && { take }),
          result: `${right}/${all}`,
          ...(extra > 0 && { extra }),
          clean,
          ...(disputed && { appWasWrong: true }),
          ...Object.fromEntries(
            ["spreadMs", "driftMs", "offsetMs", "plain", "soft", "loud", "camera", "withHand"]
              .filter((key) => detail[key])
              .map((key) => [key, detail[key]]),
          ),
        }),
      );
    return `${JSON.stringify(report())}\n${lines.join("\n")}`;
  };
  const sizeOf = () =>
    props.done.reduce((sum, { sound, film }) => sum + (sound?.size ?? 0) + (film?.size ?? 0), 0);
  /** A file for each section, with its recordings and all that was measured. */
  async function* files(): AsyncGenerator<FileToSave> {
    const name = `bassup-testeo-${platform()}-${timestamp()}`;
    yield { name: `${name}.txt`, blob: new Blob([text()], { type: "text/plain" }) };
    for (const section of new Set(props.items.map((item) => item.section))) {
      const inside = new Set(
        props.items.filter((item) => item.section === section).map(({ id }) => id),
      );
      const found = props.done
        .filter(({ item }) => inside.has(item))
        .toSorted((a, b) => a.at - b.at);
      if (found.length === 0) continue;
      const all: FileToSave[] = [];
      const listed = found.map(({ sound, film, profileId: _, id: __, ...pass }) => {
        const title = [pass.item, pass.pace, pass.take].join("-");
        if (sound) all.push({ name: `${title}.wav`, blob: sound });
        if (film) all.push({ name: `${title}.${filmExtension(film)}`, blob: film });
        return { file: title, ...pass };
      });
      const json = JSON.stringify({ ...report(), passes: listed });
      all.push({ name: "results.json", blob: new Blob([json], { type: "application/json" }) });
      yield { name: `${name}-${section}.zip`, blob: await zip(all) };
    }
  }
  return (
    <div class="actions keep-tests">
      <SaveFiles files={() => []} slow={files} />
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(text());
          setCopied(true);
        }}
      >
        {copied() ? t().copied : t().copy}
      </button>
      <button
        type="button"
        onClick={() => (deleting() ? props.onForget() : setDeleting(true))}
        onBlur={() => setDeleting(false)}
      >
        {deleting() ? t().deleteConfirm : `${t().deleteTests} · ${Math.ceil(sizeOf() / 1e6)} MB`}
      </button>
    </div>
  );
}
