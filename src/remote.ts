/** 이미지 주소로 사진 받기. 먼저 직접 받고, 그 사이트가 막아 둔 경우에만 공개 중계(wsrv.nl)를 거친다. */
export function toImageUrl(text: string): URL | null {
  const t = text.trim()
  if (!t || /\s/.test(t)) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : 'https://' + t)
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u : null
  } catch { return null }
}

async function get(url: string): Promise<Blob> {
  const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw new Error(String(r.status))
  const b = await r.blob()
  if (!b.type.startsWith('image/') || b.size > 40e6) throw new Error('not an image')
  return b
}

export async function fetchImage(u: URL): Promise<Blob> {
  // https 페이지에서는 http 주소를 직접 열 수 없다.
  if (u.protocol === 'https:') try { return await get(u.href) } catch { /* 중계로 다시 */ }
  return get('https://wsrv.nl/?url=' + encodeURIComponent(u.href))
}
