import type { PixieApi } from '../shared/protocol.ts'

declare global {
  interface Window {
    pixie: PixieApi
  }
}
