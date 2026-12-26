/** The one that this browser writes, the smallest first. Undefined to let it choose. */
export const filmType = (): string | undefined =>
  ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/mp4"].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );

export interface Film {
  readonly blob: Blob;
  /** Second of the sound where it starts. */
  readonly from: number;
}

/** Enough to see the fingers: some 11 MB per minute. */
const BITS = 1_500_000;

/** Films what the camera sees, with the sound of the microphone when the browser has it. */
export function startFilm(
  picture: MediaStream,
  sound: MediaStream | null,
  now: () => number,
): () => Promise<Film | null> {
  const chunks: Blob[] = [];
  const tracks = [...picture.getVideoTracks(), ...(sound?.getAudioTracks() ?? [])];
  const mimeType = filmType();
  const recorder = new MediaRecorder(new MediaStream(tracks), {
    ...(mimeType && { mimeType }),
    videoBitsPerSecond: BITS,
  });
  let from = now();
  recorder.onstart = () => {
    from = now();
  };
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  recorder.start(1000);
  return async () => {
    if (recorder.state !== "inactive") {
      const stopped = new Promise((resolve) => recorder.addEventListener("stop", resolve));
      recorder.stop();
      await stopped;
    }
    const blob = new Blob(chunks, { type: recorder.mimeType });
    return blob.size > 0 ? { blob, from } : null;
  };
}

/** What was recorded does not say how long it is, and without that it cannot be moved. */
export async function readyToMove(video: HTMLVideoElement): Promise<void> {
  const once = (event: string) =>
    new Promise((resolve) => video.addEventListener(event, resolve, { once: true }));
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) await once("loadedmetadata");
  if (Number.isFinite(video.duration)) return;
  const measured = once("durationchange");
  video.currentTime = Number.MAX_SAFE_INTEGER;
  await measured;
  video.currentTime = 0;
}

export const filmExtension = ({ type }: Blob) => (type.startsWith("video/mp4") ? "mp4" : "webm");
