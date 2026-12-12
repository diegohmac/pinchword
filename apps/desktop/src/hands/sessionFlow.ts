// Whether the camera follows the hands. The first visit shows a card asking first; once the
// writer turns the camera on, later visits start it by themselves.
export type Camera = 'card' | 'off' | 'on'

const CONSENT_KEY = 'pinchword:camera'

export function initialCamera(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Camera {
  try {
    return storage?.getItem(CONSENT_KEY) === 'on' ? 'on' : 'card'
  } catch {
    return 'card'
  }
}

export function rememberCameraOn(storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(CONSENT_KEY, 'on')
  } catch {
    // Storage blocked: the card shows again next visit.
  }
}
