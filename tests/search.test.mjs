import assert from 'node:assert/strict'
import test from 'node:test'
import { excerpt, match, pieces, words } from '../src/scripts/search.ts'

const entries = [
  { day: 'Day 01', label: 'IMU', body: 'A bias is an offset. Gyro bias also accumulates into orientation error.', href: 'day-01/#imu' },
  { day: 'Day 03', label: 'Bias and drift', body: 'Integrate a constant error twice.', href: 'day-03/#bias' },
  { day: 'Day 02', label: 'Gain', body: 'The gain weighs two readings.', href: 'day-02/#gain' }
]

test('a search needs every word and puts titles first', () => {
  assert.deepEqual(match(entries, words('  BIAS ')).map(entry => entry.label), ['Bias and drift', 'IMU'])
  assert.deepEqual(match(entries, words('gyro bias')).map(entry => entry.label), ['IMU'])
  assert.deepEqual(match(entries, words('day 02 gain')).map(entry => entry.label), ['Gain'])
  assert.deepEqual(match(entries, words('bias (')), [])
  assert.deepEqual(match(entries, words('   ')), [])
})

test('an excerpt starts with the sentence that holds the word', () => {
  assert.equal(excerpt(entries[0].body, ['orientation']), 'Gyro bias also accumulates into orientation error.')
  assert.equal(excerpt(entries[1].body, ['drift']), entries[1].body, 'the word is only in the title')
  assert.equal(excerpt('', ['bias']), '')
})

test('a long passage is cut between words and keeps the match', () => {
  const body = 'Before this sentence there is another one. ' + 'filling words stand here '.repeat(8) + 'then the needle arrives ' + 'and more words follow '.repeat(12) + 'to the end.'
  const text = excerpt(body, ['needle'])
  assert(text.includes('needle'))
  assert(text.startsWith('… ') && text.endsWith(' …'))
  assert(text.length < 150)
  assert(body.includes(text.slice(2, -2)), 'the passage is a piece of the text')
  assert.equal(excerpt('x'.repeat(400), ['y']).length, 132, 'one endless word is cut')
})

test('the typed words are marked and nothing else changes', () => {
  const text = 'Bias grows. A bias (constant) stays.'
  const parts = pieces(text, ['bias', '(constant)'])
  assert.equal(parts.join(''), text)
  assert.deepEqual(parts.filter((_, i) => i % 2), ['Bias', 'bias', '(constant)'])
  assert.deepEqual(pieces(text, []), [text])
})
