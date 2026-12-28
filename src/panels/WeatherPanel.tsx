import { effective, GROUPS, META, NEUTRAL, PRESETS, presetWeather, tweak } from '../weather.ts'
import type { Scope, Weather } from '../types.ts'
import { Section, Seg, Slider } from '../ui.tsx'

export function WeatherPanel({ weather: w, onChange }: { weather: Weather; onChange: (w: Weather) => void }) {
  const now = effective(w)
  return (
    <>
      <Section title="풍화 강도">
        <div className="master">
          <Slider label="강도" value={w.amount} min={0} max={100} onChange={(amount) => onChange({ ...w, amount })} />
        </div>
        <p className="note">0은 원본, 100은 심각한 풍화입니다.</p>
        <Seg<Scope> label="적용 범위" value={w.scope} onChange={(scope) => onChange({ ...w, scope })} options={[['all', '전체'], ['photo', '사진만'], ['text', '대사만']]} />
      </Section>
      <Section title="스타일">
        <div className="presets">
          {PRESETS.map((p) => (
            <button key={p.name} aria-pressed={w.preset === p.name} onClick={() => onChange(presetWeather(p.name, w))}>{p.name}</button>
          ))}
        </div>
        <div className="btns">
          <button onClick={() => onChange({ ...w, seed: Math.floor(Math.random() * 1e9) })}>노이즈 다시 뿌리기</button>
        </div>
      </Section>
      <details className="advanced">
        <summary>고급 설정</summary>
        {GROUPS.map((g) => (
        <Section key={g} title={g}>
          {META.filter((m) => m.group === g).map((m) => (
            <Slider key={m.k} label={m.label} value={now[m.k]} min={m.min} max={m.max} reset={NEUTRAL[m.k]} onChange={(v) => onChange(tweak(w, m.k, v))} />
          ))}
        </Section>
        ))}
      </details>
    </>
  )
}
