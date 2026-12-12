import assert from 'node:assert/strict'
import test from 'node:test'
import { canPreviewImage, fileKind, photoMime, videoMime } from '../src/library.ts'

test('identifies images consistently without requiring browser preview support', () => {
  for (const [name, mime, expected, previewable] of [
    ['photo.JPG', 'application/octet-stream', 'image/jpeg', true],
    ['photo.avif', 'IMAGE/AVIF', 'image/avif', true],
    ['camera.HEIC', '', 'image/heic', false],
    ['scan', 'image/tiff', 'image/tiff', false],
    ['diagram.svg', 'image/svg+xml', 'image/svg+xml', false],
    ['video.mp4', 'video/mp4', undefined, false],
    ['report.jpg', 'text/plain', undefined, false],
    ['unknown.constructor', '', undefined, false],
  ]) {
    const file = { name, mime }
    assert.equal(photoMime(name, mime), expected, name)
    assert.equal(fileKind(file) === 'image', Boolean(expected), name)
    assert.equal(canPreviewImage(file), previewable, name)
  }
})

test('identifies album videos with a declared or inferred MIME type', () => {
  for (const [name, mime, expected] of [
    ['clip.MOV', 'application/octet-stream', 'video/quicktime'],
    ['clip.webm', '', 'video/webm'],
    ['clip', 'VIDEO/MP4', 'video/mp4'],
    ['notes.mp4', 'text/plain', undefined],
  ]) {
    assert.equal(videoMime(name, mime), expected, name)
    assert.equal(fileKind({ name, mime }) === 'video', Boolean(expected), name)
  }
})
