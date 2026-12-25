import { handleLock } from '../../../gate.js'

export function onRequest() {
  return handleLock()
}
