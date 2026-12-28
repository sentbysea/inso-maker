/**
 * 사이버 풍화 엔진. 워커와 메인 스레드 양쪽에서 돌아간다.
 * 노이즈 막을 덧씌우지 않고, 합성이 끝난 픽셀을 리샘플링하고 진짜 JPEG 로 되풀이해 굽는다.
 */
import type { PhotoEdit, Scope, WeatherParams } from '../types.ts'

export interface Job {
  width: number
  photo: ImageData | null
  text: ImageData
  edit: PhotoEdit
  weather: WeatherParams
  scope: Scope
  outWidth: number
  seed: number
}

type Canvas = OffscreenCanvas | HTMLCanvasElement
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

function mk(w: number, h: number): [Canvas, Ctx] {
  let c: Canvas
  if (typeof document === 'undefined') c = new OffscreenCanvas(w, h)
  else { c = document.createElement('canvas'); c.width = w; c.height = h }
  const x = (c as HTMLCanvasElement).getContext('2d', { willReadFrequently: true }) as Ctx
  x.imageSmoothingQuality = 'high'
  return [c, x]
}
const toCanvas = (img: ImageData) => { const r = mk(img.width, img.height); r[1].putImageData(img, 0, 0); return r }
const read = (x: Ctx, w: number, h: number) => x.getImageData(0, 0, w, h)

/** 실제 JPEG 인코딩 → 디코딩 */
async function jpeg(c: Canvas, q: number): Promise<ImageBitmap> {
  const quality = Math.min(0.99, Math.max(0.01, q / 100))
  const blob = 'convertToBlob' in c
    ? await c.convertToBlob({ type: 'image/jpeg', quality })
    : await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('JPEG 변환 실패'))), 'image/jpeg', quality))
  return createImageBitmap(blob)
}

function rng(seed: number) {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** JPEG 한 번을 거친 픽셀 */
async function jpegPixels(img: ImageData, q: number): Promise<ImageData> {
  const { width: w, height: h } = img
  const [c, x] = toCanvas(img)
  const bmp = await jpeg(c, q)
  x.drawImage(bmp, 0, 0)
  bmp.close()
  return read(x, w, h)
}

/** 분리형 가우시안. RGB 3채널 Float 배열을 돌려준다. */
function gauss(src: Uint8ClampedArray, w: number, h: number, sx: number, sy = sx): Float32Array {
  const kernel = (s: number) => {
    const r = Math.max(1, Math.ceil(s * 2.5))
    const k = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s)))
    const sum = k.reduce((a, b) => a + b)
    return { r, k: k.map((v) => v / sum) }
  }
  const pass = (a: ArrayLike<number>, s: number, horizontal: boolean) => {
    const out = new Float32Array(w * h * 4)
    if (s < 0.05) { out.set(a); return out }
    const { r, k } = kernel(s)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let R = 0, G = 0, B = 0
        for (let j = -r; j <= r; j++) {
          const xx = horizontal ? Math.min(w - 1, Math.max(0, x + j)) : x
          const yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + j))
          const i = (yy * w + xx) * 4, m = k[j + r]
          R += a[i] * m; G += a[i + 1] * m; B += a[i + 2] * m
        }
        const o = (y * w + x) * 4
        out[o] = R; out[o + 1] = G; out[o + 2] = B
      }
    return out
  }
  return pass(pass(src, sx, true), sy, false)
}

function blur(img: ImageData, s: number) {
  const b = gauss(img.data, img.width, img.height, s)
  for (let i = 0; i < b.length; i += 4) for (let c = 0; c < 3; c++) img.data[i + c] = b[i + c]
}
function sharpen(img: ImageData, amt: number, s: number) {
  const b = gauss(img.data, img.width, img.height, s), d = img.data
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] += (d[i + c] - b[i + c]) * amt
}

/** 색차만 번지게 한다. 휘도는 남고 색 경계가 뭉개진다. */
function chromaBleed(img: ImageData, s: number) {
  const b = gauss(img.data, img.width, img.height, s * 1.3, s), d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const y0 = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    const y1 = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2]
    for (let c = 0; c < 3; c++) d[i + c] = y0 + b[i + c] - y1
  }
}

/** 내부 해상도를 낮췄다가 되돌린다. stair 가 클수록 최근접 확대(계단)에 가깝다. */
function resample(img: ImageData, scale: number, stair: number): ImageData {
  const { width: w, height: h } = img
  const [src] = toCanvas(img)
  const sw = Math.max(1, Math.round(w * scale)), sh = Math.max(1, Math.round(h * scale))
  const [small, sx] = mk(sw, sh)
  sx.imageSmoothingEnabled = stair < 0.95
  sx.drawImage(src, 0, 0, sw, sh)
  const [, ox] = mk(w, h)
  ox.drawImage(small, 0, 0, w, h)
  if (stair > 0) {
    ox.imageSmoothingEnabled = false
    ox.globalAlpha = stair
    ox.drawImage(small, 0, 0, w, h)
  }
  return read(ox, w, h)
}

export async function adjustPhoto(img: ImageData, e: PhotoEdit): Promise<ImageData> {
  const d = img.data
  const br = e.brightness * 1.2
  const ct = e.contrast >= 0 ? 1 + e.contrast / 60 : 1 + e.contrast / 120
  const st = 1 + e.saturation / 100
  const tp = e.temperature * 0.45
  if (br || ct !== 1 || st !== 1 || tp)
    for (let i = 0; i < d.length; i += 4) {
      let r = (d[i] - 128) * ct + 128 + br + tp
      let g = (d[i + 1] - 128) * ct + 128 + br + tp * 0.15
      let b = (d[i + 2] - 128) * ct + 128 + br - tp
      const y = 0.299 * r + 0.587 * g + 0.114 * b
      r = y + (r - y) * st; g = y + (g - y) * st; b = y + (b - y) * st
      d[i] = r; d[i + 1] = g; d[i + 2] = b
    }
  if (e.blur > 0) blur(img, e.blur / 12)
  if (e.lowres < 100) img = resample(img, e.lowres / 100, 0)
  if (e.sharpen > 0) sharpen(img, e.sharpen / 40, 1)
  if (e.jpeg < 100) img = await jpegPixels(img, e.jpeg)
  return img
}

function colorDecay(img: ImageData, p: WeatherParams) {
  const d = img.data, { width: w, height: h } = img
  const sat = 1 - p.sat / 100
  const g = p.green / 100, ye = p.yellow / 100, m = p.magenta / 100
  const kr = (1 - 0.12 * g), kg = (1 - 0.14 * m) * (1 - 0.015 * ye), kb = (1 - 0.1 * g) * (1 - 0.26 * ye) * (1 - 0.03 * m)
  const lift = p.lift * 0.85
  const du = p.dull / 100
  const top = [255 - 34 * du, 255 - 38 * du, 255 - 62 * du]
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    const v = [(y + (d[i] - y) * sat) * kr, (y + (d[i + 1] - y) * sat) * kg, (y + (d[i + 2] - y) * sat) * kb]
    for (let c = 0; c < 3; c++) d[i + c] = lift + (v[c] * (top[c] - lift)) / 255
  }
  if (p.shift > 0) {
    const s = (p.shift / 100) * 3, src = d.slice()
    const at = (x: number, y: number, c: number) => {
      const xx = Math.min(w - 1, Math.max(0, x)), a = Math.floor(xx), b = Math.min(w - 1, a + 1), f = xx - a
      return src[(y * w + a) * 4 + c] * (1 - f) + src[(y * w + b) * 4 + c] * f
    }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        d[o] = at(x - s, y, 0)
        d[o + 2] = at(x + s, y, 2)
      }
  }
}

function noise(img: ImageData, p: WeatherParams, rnd: () => number) {
  const d = img.data, { width: w, height: h } = img
  if (p.noiseC > 0) {
    // 1~3px 크기의 얼룩진 색 노이즈. 자리마다 세기가 다르다.
    const gw = Math.ceil(w / 2) + 1, gh = Math.ceil(h / 2) + 1
    const f = Float32Array.from({ length: gw * gh * 3 }, () => rnd() - 0.5)
    const pw = Math.ceil(w / 24) + 1, ph = Math.ceil(h / 24) + 1
    const patch = Float32Array.from({ length: pw * ph }, () => 0.4 + rnd() * 1.1)
    const a = p.noiseC * 0.75
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        const n = ((y >> 1) * gw + (x >> 1)) * 3
        const k = a * patch[((y / 24) | 0) * pw + ((x / 24) | 0)]
        const mean = (f[n] + f[n + 1] + f[n + 2]) / 3
        for (let c = 0; c < 3; c++) d[o + c] += (f[n + c] - mean * 0.7 + (rnd() - 0.5) * 0.5) * k
      }
  }
  if (p.noiseP > 0) {
    const a = p.noiseP * 0.8
    for (let i = 0; i < d.length; i += 4) {
      const v = (rnd() - 0.5) * a
      d[i] += v; d[i + 1] += v; d[i + 2] += v
    }
  }
}

/** 저품질 JPEG 이 만든 링잉을 뽑아 증폭한다. 글자와 윤곽 주변에만 생긴다. */
async function mosquito(img: ImageData, amt: number): Promise<void> {
  const j = (await jpegPixels(img, 22)).data, d = img.data
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] += (j[i + k] - d[i + k]) * amt
}

/** 8x8 블록 평균을 거칠게 양자화하고 밋밋한 블록은 단색으로 눌러 버린다. */
function blockiness(img: ImageData, amt: number) {
  const d = img.data, { width: w, height: h } = img
  const step = 4 + amt * 8
  for (let by = 0; by < h; by += 8)
    for (let bx = 0; bx < w; bx += 8) {
      const ex = Math.min(w, bx + 8), ey = Math.min(h, by + 8), n = (ex - bx) * (ey - by)
      for (let c = 0; c < 3; c++) {
        let s = 0, q = 0
        for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const v = d[(y * w + x) * 4 + c]; s += v; q += v * v }
        const mean = s / n, dev = Math.sqrt(Math.max(0, q / n - mean * mean))
        // 흰 바탕까지 얼룩지지 않도록 완전히 균일한 블록은 그대로 둔다.
        if (dev < 0.4) continue
        const dc = (Math.round(mean / step) * step - mean) * amt * 0.6
        const flat = amt * Math.max(0, 1 - dev / 22)
        for (let y = by; y < ey; y++)
          for (let x = bx; x < ex; x++) {
            const o = (y * w + x) * 4 + c
            d[o] += (mean - d[o]) * flat + dc
          }
      }
    }
}

async function resave(img: ImageData, p: WeatherParams, rnd: () => number): Promise<ImageData> {
  const { width: w, height: h } = img
  let [cur] = toCanvas(img)
  const drift = p.drift / 100
  let resizes = Math.round(drift * 5) // 크기까지 바뀌는 재업로드는 몇 번뿐이다
  for (let i = 0; i < p.jpegN; i++) {
    // 저장할 때마다 블록 격자와 크기가 조금씩 달라져야 열화가 멈추지 않고 쌓인다.
    const ox = drift ? Math.floor(rnd() * 8 * Math.min(1, drift * 2)) : 0
    const oy = drift ? Math.floor(rnd() * 8 * Math.min(1, drift * 2)) : 0
    const k = resizes > 0 && rnd() < 0.4 ? (resizes--, 1 - rnd() * 0.12 * drift) : 1
    const sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k))
    const [pad, px] = mk(sw + ox, sh + oy)
    if (ox || oy) px.drawImage(cur, 0, 0, sw + ox, sh + oy)
    px.drawImage(cur, ox, oy, sw, sh)
    const q = p.jpegQ + (rnd() - 0.5) * 16 * drift
    const bmp = await jpeg(pad, q)
    const [next, nx] = mk(w, h)
    nx.drawImage(bmp, ox, oy, sw, sh, 0, 0, w, h)
    bmp.close()
    cur = next
  }
  return read(cur.getContext('2d') as Ctx, w, h)
}

export async function weather(img: ImageData, p: WeatherParams, seed: number): Promise<ImageData> {
  const rnd = rng(seed)
  colorDecay(img, p)
  noise(img, p, rnd)
  if (p.res < 100 || p.stair > 0) img = resample(img, p.res / 100, p.stair / 100)
  if (p.smear > 0) blur(img, p.smear / 45)
  if (p.bleed > 0) chromaBleed(img, p.bleed / 22)
  if (p.sharp > 0) sharpen(img, p.sharp / 60, 0.9)
  if (p.mosquito > 0) await mosquito(img, p.mosquito / 70)
  if (p.block > 0) blockiness(img, p.block / 100)
  if (p.jpegN > 0) img = await resave(img, p, rnd)
  // 마지막으로 올린 사이트가 한 번 더 샤프닝한 흔적. 압축 얼룩까지 도드라진다.
  if (p.sharp > 0 && p.jpegN > 0) sharpen(img, p.sharp / 75, 1.1)
  return img
}

export async function run(j: Job): Promise<ImageData> {
  const photoH = j.photo?.height ?? 0
  const H = photoH + j.text.height
  let photo = j.photo && (await adjustPhoto(j.photo, j.edit))
  let text = j.text
  if (j.scope === 'photo' && photo) photo = await weather(photo, j.weather, j.seed)
  if (j.scope === 'text') text = await weather(text, j.weather, j.seed)
  const [, x] = mk(j.width, H)
  if (photo) x.putImageData(photo, 0, 0)
  x.putImageData(text, 0, photoH)
  let out = read(x, j.width, H)
  if (j.scope === 'all') out = await weather(out, j.weather, j.seed)
  const ow = j.outWidth || j.width
  if (ow !== j.width) {
    const oh = Math.max(1, Math.round((H * ow) / j.width))
    const [c] = toCanvas(out)
    const [, rx] = mk(ow, oh)
    rx.drawImage(c, 0, 0, ow, oh)
    out = read(rx, ow, oh)
  }
  // 투명도는 쓰지 않는다.
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = 255
  return out
}
