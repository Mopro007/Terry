/** The one place that plays, stops and moves the preview. `video` is a ref to the video element. */
import { useEffect, useState } from 'react'
import { fromEdited, toEdited } from './cuts.js'

export const clock = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`

export function toggle({ current: player }, keep) {
  if (!player) return
  if (!player.paused) return player.pause()
  if (keep.length && player.currentTime >= keep.at(-1).end - 0.05) player.currentTime = keep[0].start
  player.play().catch(() => {})
}

/** Go to a moment of the edited video. */
export const seek = ({ current: player }, keep, time) => {
  if (player) player.currentTime = fromEdited(time, keep)
}

/** Where the preview is now, on the clock of the edited video. */
export function useClock(video, keep) {
  const [now, setNow] = useState({ time: 0, playing: false })
  useEffect(() => {
    let frame = requestAnimationFrame(function step() {
      frame = requestAnimationFrame(step)
      const { current: player } = video
      if (!player) return
      const time = Math.round(toEdited(player.currentTime, keep) * 20) / 20
      const playing = !player.paused
      setNow((old) => (old.time === time && old.playing === playing ? old : { time, playing }))
    })
    return () => cancelAnimationFrame(frame)
  }, [video, keep])
  return now
}
