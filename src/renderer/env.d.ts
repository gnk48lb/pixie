import type { PincersApi } from '../shared/protocol.ts'

declare global {
  interface Window {
    pincers: PincersApi
  }
}
