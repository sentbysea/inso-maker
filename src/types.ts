export type Align = 'left' | 'center' | 'right'

export interface TextAttrs {
  font: string
  size: number
  color: string
  spacing: number
  lineHeight: number
  align: Align
}

/** ProseMirror 문서 JSON. 문서 노드의 attrs 가 기본 글자 모양(TextAttrs)이다. */
export type DocJSON = { type: 'doc'; attrs: TextAttrs; content: unknown[] }

export interface PhotoEdit {
  /** 잘라 쓸 부분. 원본에 대한 비율(0~1) */
  cropX: number
  cropY: number
  cropW: number
  cropH: number
  fit: 'original' | 'crop' | 'stretch'
  frameH: number
  zoom: number
  panX: number
  panY: number
  scaleX: number
  scaleY: number
  lock: boolean
  brightness: number
  contrast: number
  saturation: number
  temperature: number
  blur: number
  sharpen: number
  lowres: number
  jpeg: number
}

export interface Layout {
  width: number
  outWidth: number // 0 = 최초 크기와 같게
  textAuto: boolean
  textH: number
  gap: number
  padT: number
  padR: number
  padB: number
  padL: number
  bg: string
  showSource: boolean
  sourceGap: number
  jagged: boolean
}

export type WeatherKey =
  | 'res' | 'stair' | 'jpegN' | 'jpegQ' | 'drift' | 'mosquito' | 'block'
  | 'sat' | 'green' | 'yellow' | 'magenta' | 'lift' | 'dull' | 'shift'
  | 'noiseC' | 'noiseP' | 'bleed' | 'smear' | 'sharp'
export type WeatherParams = Record<WeatherKey, number>
export type Scope = 'photo' | 'text' | 'all'

export interface Weather {
  scope: Scope
  preset: string
  /** 통합 강도 0~100 */
  amount: number
  /** base 수치가 그대로 나오는 강도 위치 */
  anchor: number
  base: WeatherParams
  seed: number
}

export interface Project {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  photo: Blob | null
  photoW: number
  photoH: number
  edit: PhotoEdit
  body: DocJSON
  source: DocJSON
  work: string
  people: string
  layout: Layout
  weather: Weather
  thumb: string
}

export interface UserFont {
  id: string
  name: string
  data: Blob
}
