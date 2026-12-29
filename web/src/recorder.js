/** Camera and recording. No React here, so every browser quirk stays in one place. */

// MP4 first: Instagram and the iPhone need it. WebM is only for browsers without MP4.
const FORMATS = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
const VIDEO_BITS = 10_000_000
const AUDIO_BITS = 160_000
// Safari loses the picture of an MP4 after about 15 seconds, while the sound goes on, unless it hands
// over the video in small parts: https://bugs.webkit.org/show_bug.cgi?id=315091
const PART = 1000 // milliseconds

export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)
export const pickFormat = () => FORMATS.find((f) => MediaRecorder.isTypeSupported(f)) ?? ''

export function cameraProblem(error) {
  if (!window.isSecureContext) return 'The camera works only on a secure address that starts with https.'
  if (!canRecord()) return 'This browser can’t record video. The teleprompter still works.'
  switch (error?.name) {
    case 'NotAllowedError':
      return 'Terry has no permission for the camera or the microphone. On an iPhone, open Settings, Apps, Safari, then Camera and Microphone. Then try again.'
    case 'NotFoundError':
      return 'No camera or microphone was found.'
    case 'NotReadableError':
      return 'Another app is using the camera. Close it and try again.'
    default:
      return 'The camera did not start. Please try again.'
  }
}

export const openCamera = () =>
  navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } },
    audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
  })

export const stopStream = (stream) => stream?.getTracks().forEach((track) => track.stop())

/** Record a stream. `stop()` gives the finished video. */
export function record(stream) {
  const type = pickFormat()
  const recorder = new MediaRecorder(stream, { ...(type && { mimeType: type }), videoBitsPerSecond: VIDEO_BITS, audioBitsPerSecond: AUDIO_BITS })
  const chunks = []
  let failure
  recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data)
  recorder.onerror = (event) => (failure = event.error)
  const ended = new Promise((resolve) => (recorder.onstop = resolve))
  recorder.start(PART)
  return {
    ended,
    async stop() {
      if (recorder.state !== 'inactive') recorder.stop()
      await ended
      if (!chunks.length) throw failure ?? new Error('The recording is empty.')
      return new Blob(chunks, { type: (recorder.mimeType || type || 'video/mp4').split(';')[0] })
    },
  }
}

/** The size a finished video really has when it plays. */
export function videoSize(blob, limit = 4000) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(blob)
    const done = (size) => {
      clearTimeout(timer)
      video.removeAttribute('src')
      URL.revokeObjectURL(url)
      resolve(size)
    }
    const timer = setTimeout(() => done(null), limit)
    video.muted = true
    video.playsInline = true
    video.preload = 'metadata'
    video.onloadedmetadata = () => done({ width: video.videoWidth, height: video.videoHeight })
    video.onerror = () => done(null)
    video.src = url
  })
}

const tall = ({ width, height }) => height > width

/**
 * Some iPhones save front camera videos sideways. Record a moment, look at the result,
 * and report if it is turned compared with the live picture.
 */
export async function isSideways(stream, live) {
  const probe = record(stream)
  await new Promise((resolve) => setTimeout(resolve, 700))
  const size = await videoSize(await probe.stop())
  return Boolean(size?.width && size.width !== size.height && tall(size) !== tall(live))
}

/**
 * Draw each camera frame on a canvas and record that. It fixes sideways videos,
 * and cuts a vertical video out of a wide laptop picture.
 */
export function redraw(video, stream, vertical) {
  const canvas = document.createElement('canvas')
  const pen = canvas.getContext('2d', { alpha: false })
  const { videoWidth: w, videoHeight: h } = video
  const cut = vertical && w > h ? Math.round((h * 9) / 32) * 2 : w // an even number, as H.264 needs
  canvas.width = cut
  canvas.height = h
  let running = true
  const draw = () => {
    if (!running) return
    pen.drawImage(video, (video.videoWidth - cut) / 2, 0, cut, h, 0, 0, cut, h)
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(draw)
    else requestAnimationFrame(draw)
  }
  draw()
  const output = canvas.captureStream(30)
  stream.getAudioTracks().forEach((track) => output.addTrack(track))
  return {
    stream: output,
    stop() {
      running = false
      output.getVideoTracks().forEach((track) => track.stop())
    },
  }
}

/** Keep the screen on. Browsers drop the lock when you leave the page, so ask again on return. */
export function keepAwake() {
  let lock
  let wanted = true
  const ask = async () => {
    if (!wanted || document.visibilityState !== 'visible') return
    try {
      const got = await navigator.wakeLock?.request('screen')
      if (wanted) lock = got
      else got?.release()
    } catch {
      /* low battery mode can refuse it */
    }
  }
  ask()
  document.addEventListener('visibilitychange', ask)
  return () => {
    wanted = false
    document.removeEventListener('visibilitychange', ask)
    lock?.release().catch(() => {})
  }
}

export function toFile(blob, title) {
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50).replace(/^-|-$/g, '') || 'video'
  return new File([blob], `${name}.${blob.type.includes('webm') ? 'webm' : 'mp4'}`, { type: blob.type })
}

/** On a phone the share sheet has "Save Video". On a laptop, download the file. Returns false if the person cancelled. */
export async function saveVideo(file) {
  const phone = matchMedia('(pointer: coarse)').matches
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (error) {
      if (error.name === 'AbortError') return false
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return true
}
