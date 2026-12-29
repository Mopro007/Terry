/** A small speech model (Whisper tiny, English) that runs on this device. The sound is not uploaded. */
import { env, pipeline } from '@huggingface/transformers'
import engine from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import engineCode from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

const MODEL = 'onnx-community/whisper-tiny.en_timestamped'
const REVISION = 'aeaa13760958b03fac5062f457d317d3319c3168'

env.allowLocalModels = false
env.useWasmCache = false // it would load the engine from a blob address, which the page does not allow
env.backends.onnx.wasm.wasmPaths = { mjs: new URL(engine, self.location.href).href, wasm: new URL(engineCode, self.location.href).href }
env.backends.onnx.wasm.numThreads = 1

/** `parts`: [{ samples, start }], sound at 16 kHz. Answers with the words and their times in the recording. */
self.onmessage = async ({ data: { parts } }) => {
  try {
    const files = {}
    const listen = await pipeline('automatic-speech-recognition', MODEL, {
      revision: REVISION, device: 'wasm', dtype: 'q8',
      progress_callback({ status, file, loaded, total }) {
        if (status !== 'progress' || !file.endsWith('.onnx')) return
        files[file] = [loaded, total]
        const sum = (i) => Object.values(files).reduce((n, f) => n + f[i], 0)
        // Two files make up the model. Until both have started, the total is not known.
        if (Object.keys(files).length > 1) self.postMessage({ step: 'download', share: sum(0) / sum(1) })
      },
    })
    const words = []
    for (const [i, { samples, start }] of parts.entries()) {
      self.postMessage({ step: 'listen', share: i / parts.length })
      const { chunks } = await listen(samples, { return_timestamps: 'word' })
      const length = samples.length / 16000
      for (const { text, timestamp: [from, to] } of chunks) {
        const begin = Math.min(from ?? 0, length)
        words.push({ text: text.trim(), start: start + begin, end: start + Math.max(begin, Math.min(to ?? length, length)) })
      }
    }
    self.postMessage({ words })
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
