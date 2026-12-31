/** Put one frame together: the video, a transition, the animation and the caption. The preview and the finished video both use it. */
import { drawBack, drawScene, ease } from './draw.js'
import { drawPaper } from './paper.js'

export const LAYOUTS = { split: 'Split screen', full: 'Full screen', over: 'Over the video' }
const MOVE = 0.45 // seconds for a scene to come or go
const sheet = (width, height) => Object.assign(document.createElement('canvas'), { width, height })

const sceneAt = (scenes, time) => scenes.find((s) => time >= s.start && time < s.end)
const jointAt = (joints, time, part) => joints.find((j) => j.part === part && time >= j.at - 0.001 && time < j.at + j.time)

/** Does this moment need more than the plain video with a caption? */
export const isBusy = ({ scenes, joints }, time, part) => Boolean(sceneAt(scenes, time) || jointAt(joints, time, part))

export class Composer {
  constructor(width, height) {
    Object.assign(this, { width, height, now: sheet(width, height), before: sheet(width, height), shot: sheet(width, height), part: -1, joined: false })
  }
  /** Take in the next picture. `paint(pen, width, height)` draws it. `part`: which kept piece of the recording it is from. */
  see(paint, part) {
    if (part !== this.part) {
      // Jumping around in the preview is not a cut, so it gets no transition.
      this.joined = part === this.part + 1 && this.part >= 0
      ;[this.now, this.before] = [this.before, this.now]
      this.part = part
    }
    paint(this.now.getContext('2d', { alpha: false }), this.width, this.height)
  }
  /** Draw the finished frame, without the caption. */
  draw(pen, { scenes, joints, style, layout }, time) {
    const { width: w, height: h } = this
    const joint = this.joined && jointAt(joints, time, this.part)
    const picture = joint ? this.join(joint, (time - joint.at) / joint.time) : this.now
    const scene = sceneAt(scenes, time)
    if (!scene) return pen.drawImage(picture, 0, 0)

    const coming = scene.follows ? 1 : ease((time - scene.start) / MOVE)
    const going = scene.next ? 1 : ease((scene.end - time) / MOVE)
    const open = Math.min(coming, going)
    const show = (area) => {
      pen.save()
      // Between two scenes only the drawing changes. The sheet stays.
      if (scene.follows) pen.globalAlpha *= ease((time - scene.start) / 0.3)
      if (scene.kind === 'paper') drawPaper(pen, scene, time - scene.start, area)
      else drawScene(pen, style, scene, time - scene.start, area)
      pen.restore()
    }
    if (layout === 'split') {
      const upright = h >= w
      const panel = upright ? { x: 0, y: 0, w, h: Math.round(h * 0.46) } : { x: 0, y: 0, w: Math.round(w * 0.5), h }
      // The speaker moves aside, and stays at the same size with the face in view.
      const [px, py] = upright ? [0, panel.h * open] : [panel.w * open, 0]
      const [vw, vh] = [w - px, h - py]
      const [sx, sy] = [(w - vw) / 2, Math.max(0, Math.min(h - vh, h * 0.38 - vh / 2))]
      pen.drawImage(picture, sx, sy, vw, vh, px, py, vw, vh)
      pen.save()
      pen.beginPath()
      pen.rect(0, 0, upright ? w : px, upright ? py : h)
      pen.clip()
      pen.translate(upright ? 0 : px - panel.w, upright ? py - panel.h : 0)
      drawBack(pen, style, panel)
      show(panel)
      pen.restore()
      return
    }
    pen.drawImage(picture, 0, 0)
    pen.save()
    pen.globalAlpha = open
    const all = { x: 0, y: 0, w, h }
    drawBack(pen, style, all, layout === 'over' ? 0.72 : 1)
    // The caption keeps its place under the drawing.
    show({ x: 0, y: h * 0.07, w, h: h * 0.54 })
    pen.restore()
  }
  /** Mix the last picture before a cut with the first ones after it. `share` goes from 0 to 1. */
  join({ kind }, share) {
    const { shot, now, before, width: w, height: h } = this
    const pen = shot.getContext('2d', { alpha: false })
    const put = (picture, { alpha = 1, zoom = 1, x = 0 } = {}) => {
      pen.globalAlpha = Math.max(0, Math.min(1, alpha))
      pen.drawImage(picture, (w - w * zoom) / 2 + x, (h - h * zoom) / 2, w * zoom, h * zoom)
      pen.globalAlpha = 1
    }
    const p = ease(share)
    if (kind === 'slide') {
      put(before, { x: -w * p })
      // Two echoes behind the moving picture look like motion blur.
      const lag = w * 0.05 * (1 - p)
      put(now, { x: w * (1 - p) })
      put(now, { x: w * (1 - p) + lag, alpha: 0.35 })
      put(now, { x: w * (1 - p) + 2 * lag, alpha: 0.2 })
    } else if (kind === 'zoom') {
      put(now, { zoom: 1.3 - 0.3 * p })
      put(before, { zoom: 1 + 0.5 * p, alpha: 1 - share * 2 })
    } else {
      put(now)
      if (kind === 'smooth') put(before, { alpha: 1 - p })
      if (kind === 'flash') {
        pen.globalAlpha = (1 - share) ** 2
        pen.fillStyle = '#fff'
        pen.fillRect(0, 0, w, h)
        pen.globalAlpha = 1
      }
    }
    return shot
  }
}
