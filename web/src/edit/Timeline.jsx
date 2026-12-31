import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../ui.jsx'
import { total } from './cuts.js'
import { clock, seek, toggle, useClock } from './player.js'

const GAP = 3 // pixels between two parts, so that each cut is visible

/**
 * The edited video from left to right: its pictures, a gap at each cut, and a mark where something lies on top.
 * `marks`: [{ start, end, kind }]. Pictures of the paper are outlined, animations are filled. `music`: a line along the whole video.
 */
export default function Timeline({ video, keep, frames, marks, joints, music }) {
  const { time, playing } = useClock(video, keep)
  const length = total(keep)
  const share = (t) => `${(Math.min(t, length) / length) * 100}%`
  return (
    <div className="line">
      <button className="play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => toggle(video, keep)}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <div className="track">
        <Strip frames={frames} keep={keep} />
        {joints.map((j) => (
          <i key={j.at} className="joint" style={{ left: share(j.at) }} />
        ))}
        <div className="marks" aria-hidden="true">
          {marks.map((m) => (
            <i key={`${m.kind}${m.start}`} className={m.kind === 'paper' ? 'paper-mark' : ''} style={{ left: share(m.start), width: share(m.end - m.start) }} />
          ))}
        </div>
        {music && <div className="music-mark" aria-hidden="true" />}
        <input
          type="range" min="0" max={length} step="0.05" value={Math.min(time, length)} aria-label="Position in the video" aria-valuetext={clock(time)}
          onChange={(e) => seek(video, keep, Number(e.target.value))}
        />
        <i className="now" style={{ left: share(time) }} />
      </div>
    </div>
  )
}

function Strip({ frames, keep }) {
  const canvas = useRef()
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [])
  const parts = useMemo(() => {
    const scale = width / total(keep)
    let x = 0
    return keep.map(({ start, end }) => {
      const part = { start, x, w: (end - start) * scale }
      x += part.w
      return part
    })
  }, [keep, width])

  useEffect(() => {
    const { current: sheet } = canvas
    if (!width) return
    const high = sheet.clientHeight
    Object.assign(sheet, { width: width * 2, height: high * 2 })
    const pen = sheet.getContext('2d')
    pen.scale(2, 2)
    const seconds = total(keep) / width // in one pixel
    for (const { start, x, w } of parts) {
      pen.save()
      pen.beginPath()
      pen.roundRect(x + (x > 0 ? GAP / 2 : 0), 0, Math.max(1, w - GAP / 2), high, 4)
      pen.clip()
      pen.fillStyle = 'rgb(255 255 255 / .16)'
      pen.fillRect(x, 0, w, high)
      if (frames.length) {
        const [{ picture }] = frames
        const wide = (picture.width / picture.height) * high
        for (let at = 0; at < w; at += wide) {
          const time = start + (at + wide / 2) * seconds
          const near = frames.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a))
          pen.drawImage(near.picture, x + at, 0, wide, high)
        }
      }
      pen.restore()
    }
  }, [parts, frames, keep, width])
  return <canvas ref={canvas} className={frames.length ? 'strip full' : 'strip'} aria-hidden="true" />
}
