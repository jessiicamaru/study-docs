import { describe, expect, it } from 'vitest'
import { arpabetToIpa, pronounce, pronounceWith, wordsOf } from '../src/main/pronounce'

describe('ARPAbet to IPA', () => {
  it('turns sounds into IPA, with the stress mark before the stressed syllable', () => {
    expect(arpabetToIpa('K AE1 T')).toBe('kæt') // one syllable: no mark
    expect(arpabetToIpa('S IH1 T IY0')).toBe('ˈsɪti')
    expect(arpabetToIpa('AH0 B AW1 T')).toBe('əˈbaʊt')
    expect(arpabetToIpa('D EY1 T AH0')).toBe('ˈdeɪtə')
    expect(arpabetToIpa('IH2 N T ER0 N AE1 SH AH0 N AH0 L')).toBe('ˌɪntɚˈnæʃənəl')
  })
  it('keeps consonant groups that start a syllable together after the mark', () => {
    expect(arpabetToIpa('IH0 K S T R AE1 K T')).toBe('ɪkˈstrækt')
    expect(arpabetToIpa('K AH0 M P L IY1 T')).toBe('kəmˈplit')
    expect(arpabetToIpa('IH0 N T EH1 N S')).toBe('ɪnˈtɛns')
  })
})

describe('pronouncing a selection', () => {
  const dict = { read: 'R EH1 D', 'read(2)': 'R IY1 D', the: 'DH AH0', book: 'B UH1 K', e: 'IY1', mail: 'M EY1 L' }
  it('looks up each word; a word read two ways shows both', () => {
    expect(pronounceWith(dict, 'Read')).toEqual({ ipa: 'rɛd / rid', unknown: [], cut: false })
    expect(pronounceWith(dict, 'Read the book.')).toEqual({ ipa: 'rɛd ðə bʊk', unknown: [], cut: false })
  })
  it('words not in the dictionary are shown as written; none known: no IPA', () => {
    expect(pronounceWith(dict, 'the Kubernetes book')).toEqual({ ipa: 'ðə kubernetes bʊk', unknown: ['kubernetes'], cut: false })
    expect(pronounceWith(dict, 'xin chào')).toEqual({ ipa: null, unknown: ['xin', 'chào'], cut: false })
    expect(pronounceWith(dict, 'e-mail').ipa).toBe('i-meɪl')
  })
  it('curly apostrophes and long selections', () => {
    expect(wordsOf('Don’t STOP')).toEqual(["don't", 'stop'])
    expect(pronounceWith(dict, 'the '.repeat(20)).cut).toBe(true)
  })
  it('the real dictionary', async () => {
    expect((await pronounce('throughput')).ipa).toBe('ˈθruˌpʊt')
    expect((await pronounce('Database')).ipa).toBe('ˈdeɪtəˌbeɪs / ˈdætəˌbeɪs')
  })
})
