import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 외부 전송을 브라우저 차원에서 막는다. 개발 서버(HMR)에는 적용하지 않는다.
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; " +
  "font-src 'self' data: blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'none'"

export default defineConfig({
  base: './', // 루트 도메인(Vercel)과 하위 경로(GitHub Pages /inso-maker/) 양쪽에서 동작
  build: { assetsInlineLimit: 0 },
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ],
    },
  ],
})
