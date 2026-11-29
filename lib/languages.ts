/**
 * Call languages (plan D4: the same 7 as anti-buy). Safe to import on the client.
 *
 * Speech pipeline per language (see lib/agent.ts):
 *   en  Deepgram nova-3 + MiniMax          (Agora-managed, no extra key)
 *   hi  Deepgram nova-3 "multi" + OpenAI tts-1 (Agora-managed; handles Hinglish)
 *   kn ta te mr bn  Sarvam STT + Sarvam TTS (needs NEXT_SARVAM_API_KEY)
 * With a Sarvam key, Hindi also uses Sarvam.
 */

export interface Language {
  code: 'en' | 'hi' | 'kn' | 'ta' | 'te' | 'mr' | 'bn';
  name: string;
  native: string;
  /** Sarvam language code. */
  sarvam: 'en-IN' | 'hi-IN' | 'kn-IN' | 'ta-IN' | 'te-IN' | 'mr-IN' | 'bn-IN';
  /** Works with Agora-managed vendors only (no extra API key). */
  keyless: boolean;
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', native: 'English', sarvam: 'en-IN', keyless: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', sarvam: 'hi-IN', keyless: true },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', sarvam: 'kn-IN', keyless: false },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', sarvam: 'ta-IN', keyless: false },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', sarvam: 'te-IN', keyless: false },
  { code: 'mr', name: 'Marathi', native: 'मराठी', sarvam: 'mr-IN', keyless: false },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', sarvam: 'bn-IN', keyless: false },
];

export type LanguageCode = Language['code'];

export function language(code: unknown): Language {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}

/** What the browser needs to draw the language picker. */
export type LanguageOption = Pick<Language, 'code' | 'name' | 'native'> & { available: boolean };

/** First thing the agent says, in the call language. {shop} is replaced with the shop name. */
export const GREETINGS: Record<LanguageCode, { customer: string; shopkeeper: string }> = {
  en: {
    customer: 'Namaskara! Thank you for calling {shop}. Please tell me your secret phrase, or just tell me what you need.',
    shopkeeper: 'Hello! I can update stock, go through your orders for packing, or tell you how today went. What would you like?',
  },
  hi: {
    customer: 'नमस्ते! {shop} में फ़ोन करने के लिए धन्यवाद। कृपया अपना सीक्रेट फ़्रेज़ बताइए, या सीधे बताइए कि आपको क्या चाहिए।',
    shopkeeper: 'नमस्ते! मैं स्टॉक अपडेट कर सकती हूँ, पैकिंग के लिए ऑर्डर बता सकती हूँ, या आज का हिसाब बता सकती हूँ। क्या करना है?',
  },
  kn: {
    customer: 'ನಮಸ್ಕಾರ! {shop}ಗೆ ಕರೆ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸೀಕ್ರೆಟ್ ಫ್ರೇಸ್ ಹೇಳಿ, ಅಥವಾ ನಿಮಗೆ ಏನು ಬೇಕು ಎಂದು ಹೇಳಿ.',
    shopkeeper: 'ನಮಸ್ಕಾರ! ನಾನು ಸ್ಟಾಕ್ ಅಪ್‌ಡೇಟ್ ಮಾಡಬಹುದು, ಪ್ಯಾಕಿಂಗ್‌ಗೆ ಆರ್ಡರ್‌ಗಳನ್ನು ಹೇಳಬಹುದು, ಅಥವಾ ಇಂದಿನ ಲೆಕ್ಕ ಹೇಳಬಹುದು. ಏನು ಮಾಡಲಿ?',
  },
  ta: {
    customer: 'வணக்கம்! {shop}-க்கு அழைத்ததற்கு நன்றி. உங்கள் ரகசிய சொற்றொடரைச் சொல்லுங்கள், அல்லது உங்களுக்கு என்ன வேண்டும் என்று சொல்லுங்கள்.',
    shopkeeper: 'வணக்கம்! நான் ஸ்டாக்கை புதுப்பிக்கலாம், பேக்கிங்கிற்கு ஆர்டர்களைச் சொல்லலாம், அல்லது இன்றைய கணக்கைச் சொல்லலாம். என்ன செய்யட்டும்?',
  },
  te: {
    customer: 'నమస్కారం! {shop}కి కాల్ చేసినందుకు ధన్యవాదాలు. దయచేసి మీ సీక్రెట్ ఫ్రేజ్ చెప్పండి, లేదా మీకు ఏమి కావాలో చెప్పండి.',
    shopkeeper: 'నమస్కారం! నేను స్టాక్ అప్‌డేట్ చేయగలను, ప్యాకింగ్ కోసం ఆర్డర్లు చెప్పగలను, లేదా ఈరోజు లెక్క చెప్పగలను. ఏం చేయాలి?',
  },
  mr: {
    customer: 'नमस्कार! {shop} ला फोन केल्याबद्दल धन्यवाद. कृपया तुमचा सीक्रेट फ्रेज सांगा, किंवा तुम्हाला काय हवे ते सांगा.',
    shopkeeper: 'नमस्कार! मी स्टॉक अपडेट करू शकते, पॅकिंगसाठी ऑर्डर सांगू शकते, किंवा आजचा हिशोब सांगू शकते. काय करायचे?',
  },
  bn: {
    customer: 'নমস্কার! {shop}-এ ফোন করার জন্য ধন্যবাদ। অনুগ্রহ করে আপনার সিক্রেট ফ্রেজ বলুন, অথবা আপনার কী দরকার বলুন।',
    shopkeeper: 'নমস্কার! আমি স্টক আপডেট করতে পারি, প্যাকিংয়ের জন্য অর্ডার বলতে পারি, বা আজকের হিসাব বলতে পারি। কী করব?',
  },
};
