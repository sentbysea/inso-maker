import type { Weather, WeatherKey, WeatherParams } from './types.ts'

interface Meta {
  k: WeatherKey
  label: string
  group: string
  min: number
  max: number
  step?: number
  neutral: number
  severe: number
}

export const META: Meta[] = [
  { k: 'res', label: '내부 해상도', group: '해상도 손실', min: 15, max: 100, neutral: 100, severe: 62 },
  { k: 'stair', label: '계단 현상', group: '해상도 손실', min: 0, max: 100, neutral: 0, severe: 30 },
  { k: 'smear', label: '흐릿한 보간', group: '해상도 손실', min: 0, max: 100, neutral: 0, severe: 8 },
  { k: 'jpegN', label: '반복 저장 횟수', group: '반복 압축', min: 0, max: 50, neutral: 0, severe: 30 },
  { k: 'jpegQ', label: '압축 품질', group: '반복 압축', min: 1, max: 100, neutral: 100, severe: 26 },
  { k: 'drift', label: '저장할 때마다 어긋남', group: '반복 압축', min: 0, max: 100, neutral: 0, severe: 60 },
  { k: 'mosquito', label: '글자 주변 얼룩', group: '반복 압축', min: 0, max: 100, neutral: 0, severe: 50 },
  { k: 'block', label: '네모 블록', group: '반복 압축', min: 0, max: 100, neutral: 0, severe: 42 },
  { k: 'bleed', label: '색상 경계 뭉개짐', group: '반복 압축', min: 0, max: 100, neutral: 0, severe: 50 },
  { k: 'sat', label: '채도 손실', group: '색상 열화', min: 0, max: 100, neutral: 0, severe: 42 },
  { k: 'green', label: '녹색으로 치우침', group: '색상 열화', min: 0, max: 100, neutral: 0, severe: 45 },
  { k: 'yellow', label: '노란색으로 치우침', group: '색상 열화', min: 0, max: 100, neutral: 0, severe: 22 },
  { k: 'magenta', label: '자주색으로 치우침', group: '색상 열화', min: 0, max: 100, neutral: 0, severe: 0 },
  { k: 'lift', label: '검은색이 회색으로 뜸', group: '색상 열화', min: 0, max: 100, neutral: 0, severe: 42 },
  { k: 'dull', label: '흰 배경이 탁해짐', group: '색상 열화', min: 0, max: 100, neutral: 0, severe: 35 },
  { k: 'shift', label: '색상 채널 어긋남', group: '색상 열화', min: 0, max: 100, neutral: 0, severe: 25 },
  { k: 'noiseC', label: '컬러 노이즈', group: '디지털 노이즈', min: 0, max: 100, neutral: 0, severe: 28 },
  { k: 'noiseP', label: '픽셀 노이즈', group: '디지털 노이즈', min: 0, max: 100, neutral: 0, severe: 22 },
  { k: 'sharp', label: '과도한 샤프닝', group: '디지털 노이즈', min: 0, max: 100, neutral: 0, severe: 62 },
]
export const GROUPS = [...new Set(META.map((m) => m.group))]

export const NEUTRAL = Object.fromEntries(META.map((m) => [m.k, m.neutral])) as WeatherParams
const SEVERE = Object.fromEntries(META.map((m) => [m.k, m.severe])) as WeatherParams

/** amount: p 수치가 그대로 나오는 강도. start: 골랐을 때 처음 놓이는 강도(없으면 amount) */
export const PRESETS: { name: string; amount: number; start?: number; p: Partial<WeatherParams> }[] = [
  { name: '원본', amount: 0, p: {} },
  { name: '2004년 디카', amount: 15, p: { jpegN: 1, jpegQ: 72, sharp: 22, noiseC: 14, noiseP: 8, lift: 6, magenta: 6, sat: 5 } },
  { name: '싸이월드 저장본', amount: 28, p: { res: 88, jpegN: 3, jpegQ: 62, drift: 15, bleed: 12, sat: 8, magenta: 12, lift: 10, sharp: 12, mosquito: 8 } },
  { name: '다음 카페 스크랩', amount: 40, start: 22, p: { res: 80, jpegN: 6, jpegQ: 50, drift: 30, bleed: 20, sat: 14, yellow: 18, lift: 14, dull: 12, sharp: 22, mosquito: 16, block: 10 } },
  { name: '네이버 블로그 재업로드', amount: 52, start: 23, p: { res: 72, smear: 10, jpegN: 9, jpegQ: 44, drift: 40, bleed: 28, sat: 16, green: 22, lift: 16, dull: 10, sharp: 38, mosquito: 22, block: 15 } },
  { name: '출처 불명 저화질 짤', amount: 66, start: 24, p: { res: 72, stair: 25, smear: 4, jpegN: 10, jpegQ: 38, drift: 45, bleed: 34, sat: 24, green: 18, yellow: 14, lift: 22, dull: 18, shift: 10, noiseC: 14, noiseP: 10, sharp: 42, mosquito: 32, block: 26 } },
  { name: '20년간 인터넷을 떠돈 짤', amount: 82, start: 25, p: { res: 66, stair: 28, smear: 6, jpegN: 20, jpegQ: 31, drift: 55, bleed: 42, sat: 32, green: 36, yellow: 12, lift: 32, dull: 26, shift: 15, noiseC: 20, noiseP: 16, sharp: 52, mosquito: 42, block: 36 } },
  { name: '심각한 사이버 풍화', amount: 100, start: 35, p: SEVERE },
]

export const presetWeather = (name: string, w: Pick<Weather, 'scope' | 'seed'>): Weather => {
  const p = PRESETS.find((x) => x.name === name) ?? PRESETS[0]
  return { scope: w.scope, seed: w.seed, preset: p.name, amount: p.start ?? p.amount, anchor: p.amount, base: { ...NEUTRAL, ...p.p } }
}

/** 통합 강도를 반영한 실제 수치. 0 = 원본, anchor = base 그대로, 100 = 심각 단계 이상 */
export function effective(w: Weather): WeatherParams {
  const out = {} as WeatherParams
  for (const m of META) {
    const b = w.base[m.k]
    let v = b
    if (w.amount < w.anchor) v = m.neutral + ((b - m.neutral) * w.amount) / w.anchor
    else if (w.amount > w.anchor) {
      const worst = m.neutral > m.min ? Math.min(b, m.severe) : Math.max(b, m.severe)
      v = b + ((worst - b) * (w.amount - w.anchor)) / (100 - w.anchor)
    }
    out[m.k] = Math.round(v)
  }
  return out
}

/** 세부 수치를 손대면 지금 보이는 값을 새 기준으로 삼는다. */
export const tweak = (w: Weather, k: WeatherKey, v: number): Weather => ({
  ...w,
  anchor: w.amount,
  base: { ...effective(w), [k]: v },
})
