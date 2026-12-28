import type { Project } from '../types.ts'
import { effective } from '../weather.ts'
import { run, type Job } from './engine.ts'
import { drawText, layoutText, photoRect, type Geometry } from './layout.ts'

let worker: Worker | null | undefined
let seq = 0
const waiting = new Map<number, { ok: (i: ImageData) => void; no: (e: Error) => void }>()

function getWorker() {
  if (worker !== undefined) return worker
  worker = null
  if (typeof OffscreenCanvas !== 'undefined' && 'convertToBlob' in OffscreenCanvas.prototype) {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<{ id: number; out?: ImageData; error?: string }>) => {
      const p = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.out) p?.ok(e.data.out)
      else p?.no(new Error(e.data.error))
    }
    w.onerror = () => {
      // 워커를 못 쓰는 환경이면 이후로는 메인 스레드에서 처리한다.
      worker = null
      for (const p of waiting.values()) p.no(new Error('worker'))
      waiting.clear()
    }
    worker = w
  }
  return worker
}

const post = (job: Job) => {
  const w = getWorker()
  if (!w) return run(job)
  return new Promise<ImageData>((ok, no) => {
    const id = ++seq
    waiting.set(id, { ok, no })
    w.postMessage({ id, job })
  })
}

const bitmaps = new WeakMap<Blob, Promise<HTMLCanvasElement>>()
/** 원본은 그대로 보관하고, 그리기용으로만 큰 사진을 줄여 둔다. */
export function decodePhoto(b: Blob): Promise<HTMLCanvasElement> {
  let p = bitmaps.get(b)
  if (!p) {
    p = (async () => {
      const bmp = await createImageBitmap(b, { imageOrientation: 'from-image' })
      const k = Math.min(1, 3000 / Math.max(bmp.width, bmp.height))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
      const x = c.getContext('2d')!
      x.imageSmoothingQuality = 'high'
      x.fillStyle = '#fff' // 투명 PNG
      x.fillRect(0, 0, c.width, c.height)
      x.drawImage(bmp, 0, 0, c.width, c.height)
      bmp.close()
      return c
    })()
    bitmaps.set(b, p)
  }
  return p
}

async function photoLayer(p: Project, h: number): Promise<ImageData | null> {
  if (!p.photo || !h) return null
  const src = await decodePhoto(p.photo)
  const W = p.layout.width
  const c = document.createElement('canvas')
  c.width = W; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  const e = p.edit, sw = Math.max(1, src.width * e.cropW), sh = Math.max(1, src.height * e.cropH)
  const r = photoRect(sw, sh, W, h, e)
  x.drawImage(src, src.width * e.cropX, src.height * e.cropY, sw, sh, r.x, r.y, r.w, r.h)
  return x.getImageData(0, 0, W, h)
}

/** 미리보기와 내려받기가 함께 쓰는 유일한 렌더링 경로. */
export async function render(p: Project, onGeometry?: (g: Geometry) => void): Promise<ImageData> {
  const make = async (): Promise<Job> => {
    const g = await layoutText(p)
    onGeometry?.({ width: g.width, photoH: g.photoH, bodyY: g.bodyY, sourceY: g.sourceY, totalH: g.totalH })
    return {
      width: g.width, photo: await photoLayer(p, g.photoH), text: drawText(p, g), edit: p.edit,
      weather: effective(p.weather), scope: p.weather.scope, outWidth: p.layout.outWidth, seed: p.weather.seed,
    }
  }
  try {
    return await post(await make())
  } catch (e) {
    if ((e as Error).message !== 'worker') throw e
    return run(await make())
  }
}

export function toCanvas(img: ImageData) {
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  c.getContext('2d')!.putImageData(img, 0, 0)
  return c
}

/** 품질 1.0 은 색 정보를 줄이지 않아(4:4:4) 미리보기와 가장 가깝다. 캔버스 출력이라 EXIF 는 남지 않는다. */
export const encode = (img: ImageData, type: 'image/png' | 'image/jpeg') =>
  new Promise<Blob>((ok, no) => toCanvas(img).toBlob((b) => (b ? ok(b) : no(new Error('이미지 변환 실패'))), type, 1))
