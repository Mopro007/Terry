/** Small pictures from the recording, for the timeline. */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'

const HEIGHT = 112 // pixels, twice the height on the screen

/** `count` pictures at even distances: [{ time, picture }]. */
export async function readFrames(file, count, signal) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) return []
    const length = await input.computeDuration()
    const times = Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * length)
    const out = []
    for await (const frame of new CanvasSink(track, { height: HEIGHT }).canvasesAtTimestamps(times)) {
      signal.throwIfAborted()
      if (frame) out.push({ time: frame.timestamp, picture: frame.canvas })
    }
    return out
  } finally {
    input.dispose()
  }
}
