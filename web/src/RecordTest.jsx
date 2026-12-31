import { useState } from 'react'
import { canRecord, pickFormat } from './recorder.js'
import Stage from './Stage.jsx'

const TEXT = `This is a test, and it takes about twenty seconds.

Look at the text near the top of your phone. It should be close to the camera, so your eyes look at the viewer.

Now turn your head a little to the left. Then a little to the right.

Say one long word: neuroscience.

Then press the yellow button to stop, and watch your video.`

/** A public page to find out if a phone records well. Nothing is uploaded. */
export default function RecordTest() {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState(null)
  return (
    <main className="login">
      <h1>Test recording on this phone</h1>
      <p>Terry shows a short text over your camera and records you for about twenty seconds. The video stays on your phone and is not uploaded.</p>
      <div>
        <button className="pri" onClick={() => setOpen(true)}>
          Start the test
        </button>
      </div>
      {result && (
        <div className="box stack">
          <h3>What happened</h3>
          <ul className="plain">
            <li>Camera picture: {result.camera}</li>
            <li>Saved video: {result.video}</li>
            <li>Format: {result.format}, {result.megabytes} MB</li>
            <li>Sideways repair: {result.redrawn ? 'used' : 'not needed'}</li>
          </ul>
          <p>Check three things in the video: it stands upright, your voice matches your lips, and your eyes look at the viewer.</p>
        </div>
      )}
      <p className="soft sm">{canRecord() ? `This browser records ${pickFormat().split(';')[0] || 'video'}.` : 'This browser can’t record video.'}</p>
      {open && <Stage title="Recording test" text={TEXT} onClose={() => setOpen(false)} onTake={setResult} />}
    </main>
  )
}
