// Browser & Third-Party CDN Global Declarations for Vyaj Hishob Vahi

interface Window {
  firebase?: any;
  Tesseract?: any;
  webkitSpeechRecognition?: new () => any;
  SpeechRecognition?: new () => any;
  lucide?: { createIcons?: () => void };
  appActions?: Record<string, (...args: any[]) => any>;
  google?: any;
}
