import { describe, expect, it } from 'vitest'
import { newestRelease, nextVersion, withVersion } from './releasePlan.ts'

describe('the next version', () => {
  it('finds the newest release among the tags', () => {
    expect(newestRelease(['v0.1.0', 'v0.10.0', 'v0.9.3', 'nope', 'v1.0', ''])).toBe('0.10.0')
    expect(newestRelease([''])).toBeNull()
  })

  it('goes one patch past the release, or at least as far as asked', () => {
    expect(nextVersion('0.3.4', '0.3.4')).toBe('0.3.5')
    expect(nextVersion('0.3.4', '0.3.4', 'patch')).toBe('0.3.5')
    expect(nextVersion('0.3.4', '0.3.4', 'minor')).toBe('0.4.0')
    expect(nextVersion('0.3.4', '0.3.4', 'major')).toBe('1.0.0')
  })

  it('keeps a version already raised past the release', () => {
    expect(nextVersion('0.5.0', '0.3.4')).toBe('0.5.0')
    expect(nextVersion('0.5.0', '0.3.4', 'minor')).toBe('0.5.0')
    expect(nextVersion('0.3.5', '0.3.4', 'minor')).toBe('0.4.0')
    // Before the first release the package's own version is the first.
    expect(nextVersion('0.1.0', null, 'major')).toBe('0.1.0')
  })

  it('changes only the version in package.json', () => {
    const text = '{\n  "name": "pinchword",\n  "version": "0.1.0",\n  "dependencies": { "x": "0.1.0" }\n}\n'
    expect(withVersion(text, '0.1.1')).toBe(text.replace('"version": "0.1.0"', '"version": "0.1.1"'))
  })
})
