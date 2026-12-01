// IPA for selected English words, offline: the CMU Pronouncing Dictionary (US English,
// 134,000+ words, in ARPAbet) turned into IPA. Nothing is sent anywhere. Reading the text out
// loud is done in the window with Windows' own voices (speechSynthesis).
//
// No Electron imports here, so this file is unit tested directly.

import type { Pronunciation } from '../shared/types'

/** ARPAbet -> IPA. AH and ER sound different stressed and not. */
const VOWELS: Record<string, string> = {
  AA: 'ɑ', AE: 'æ', AH: 'ʌ', AO: 'ɔ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɝ', EY: 'eɪ',
  IH: 'ɪ', IY: 'i', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'u'
}
const UNSTRESSED: Record<string, string> = { AH: 'ə', ER: 'ɚ' }
const CONSONANTS: Record<string, string> = {
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm',
  N: 'n', NG: 'ŋ', P: 'p', R: 'r', S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ'
}

/**
 * Consonant groups that can start an English syllable: a stress mark goes before the longest
 * one of these in front of its vowel ("ex-TRA" -> ɛkˈstrə... no: "ɪkˈstrækt").
 */
const ONSETS = new Set([
  'P R', 'B R', 'T R', 'D R', 'K R', 'G R', 'F R', 'TH R', 'SH R',
  'P L', 'B L', 'K L', 'G L', 'F L', 'S L',
  'S P', 'S T', 'S K', 'S M', 'S N', 'S W', 'S F',
  'T W', 'D W', 'K W', 'G W', 'TH W',
  'P Y', 'B Y', 'K Y', 'G Y', 'F Y', 'V Y', 'M Y', 'HH Y', 'N Y',
  'S P R', 'S T R', 'S K R', 'S P L', 'S K W', 'S K Y', 'S P Y'
])

/** One pronunciation in ARPAbet ("R IY1 D") -> IPA ("ˈrid"). */
export function arpabetToIpa(arpabet: string): string {
  const phones = arpabet.trim().split(/\s+/).filter(Boolean)
  const out: string[] = []
  // Where each phone starts in `out`, to put a stress mark before a syllable's first consonant.
  const starts: number[] = []
  const isVowel = (p: string): boolean => /\d$/.test(p)
  const vowelCount = phones.filter(isVowel).length
  for (let i = 0; i < phones.length; i++) {
    const phone = phones[i]
    starts.push(out.length)
    const m = /^([A-Z]+)(\d)?$/.exec(phone)
    if (!m) continue
    const [, base, stress] = m
    if (stress === undefined) {
      out.push(CONSONANTS[base] ?? '')
      continue
    }
    const sound = stress === '0' ? (UNSTRESSED[base] ?? VOWELS[base] ?? '') : (VOWELS[base] ?? '')
    if (stress === '0' || vowelCount < 2) {
      out.push(sound)
      continue
    }
    // Stressed: the mark goes before the consonants that begin this syllable.
    let first = i
    while (first > 0 && !isVowel(phones[first - 1])) first--
    const before = phones.slice(first, i)
    let onset = before.length
    if (first > 0) {
      onset = 0
      for (let n = Math.min(3, before.length); n >= 1; n--) {
        const group = before.slice(before.length - n).join(' ')
        if (n === 1 || ONSETS.has(group)) {
          onset = n
          break
        }
      }
    }
    const at = starts[i - onset] ?? out.length
    out.splice(at, 0, stress === '1' ? 'ˈ' : 'ˌ')
    for (let k = i - onset; k < starts.length; k++) starts[k]++
    out.push(sound)
  }
  return out.join('')
}

type Dictionary = Record<string, string>
let dictionary: Promise<Dictionary> | null = null
/** Loaded the first time it's needed (it's big). */
const loadDictionary = (): Promise<Dictionary> =>
  (dictionary ??= import('cmu-pronouncing-dictionary').then((m) => m.dictionary as Dictionary))

const MAX_WORDS = 12

/** The words of a selection, as looked up: lower case, curly quotes made straight. */
export function wordsOf(text: string): string[] {
  return (text.replace(/[’‘]/g, "'").toLowerCase().match(/\p{L}+(?:['.-]\p{L}+)*/gu) ?? []).slice(0, MAX_WORDS + 1)
}

/**
 * IPA of the selected words. A word with two common pronunciations ("read") shows both.
 * `ipa` is null when no word is in the dictionary (not English, a name, a typo...).
 */
export function pronounceWith(dict: Dictionary, text: string): Pronunciation {
  const words = wordsOf(text)
  const cut = words.length > MAX_WORDS
  const parts = words.slice(0, MAX_WORDS).map((w) => {
    const forms = [dict[w], dict[`${w}(1)`], dict[`${w}(2)`]].filter((x): x is string => !!x)
    // "e-mail", "well-known": the parts one by one.
    if (!forms.length && /[-.]/.test(w)) {
      const pieces = w.split(/[-.]/).map((p) => dict[p])
      if (pieces.every(Boolean)) return { word: w, ipa: pieces.map((p) => arpabetToIpa(p!)).join('-'), known: true }
    }
    if (!forms.length) return { word: w, ipa: w, known: false }
    const ipa = [...new Set(forms.map(arpabetToIpa))]
    return { word: w, ipa: ipa.length > 1 && words.length === 1 ? ipa.join(' / ') : ipa[0], known: true }
  })
  if (!parts.some((p) => p.known)) return { ipa: null, unknown: parts.map((p) => p.word), cut }
  return { ipa: parts.map((p) => p.ipa).join(' '), unknown: parts.filter((p) => !p.known).map((p) => p.word), cut }
}

export async function pronounce(text: string): Promise<Pronunciation> {
  return pronounceWith(await loadDictionary(), text)
}
