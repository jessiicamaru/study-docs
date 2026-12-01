// Reading selected text out loud with the voices installed in Windows (speechSynthesis):
// offline, nothing is sent anywhere.

let voices: SpeechSynthesisVoice[] = []
const loadVoices = (): SpeechSynthesisVoice[] => (voices = typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices())
if (typeof speechSynthesis !== 'undefined') {
  loadVoices()
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices)
}

/** An English voice: US first (the IPA shown is US English), then any English one. */
function englishVoice(): SpeechSynthesisVoice | null {
  const list = voices.length ? voices : loadVoices()
  return list.find((v) => v.lang === 'en-US' && v.default) ?? list.find((v) => v.lang === 'en-US') ?? list.find((v) => v.lang.startsWith('en')) ?? null
}

/** Reads `text` in English. `slow`: a bit slower, to hear each sound. False when there is no English voice. */
export function speakEnglish(text: string, slow = false): boolean {
  if (typeof speechSynthesis === 'undefined') return false
  const voice = englishVoice()
  if (!voice) return false
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text.slice(0, 1000))
  u.voice = voice
  u.lang = voice.lang
  u.rate = slow ? 0.6 : 0.95
  speechSynthesis.speak(u)
  return true
}

export function stopSpeaking(): void {
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
}
