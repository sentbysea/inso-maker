import { run, type Job } from './engine.ts'

self.onmessage = async (e: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = e.data
  try {
    const out = await run(job)
    self.postMessage({ id, out }, { transfer: [out.data.buffer] })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
