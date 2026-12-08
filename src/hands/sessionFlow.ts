type Session = 'explain' | 'write'

export function initialSession(explained: boolean): Session {
  return explained ? 'write' : 'explain'
}

export function sessionFlow(_session: Session, _action: { type: 'consent' }): Session {
  return 'write'
}
