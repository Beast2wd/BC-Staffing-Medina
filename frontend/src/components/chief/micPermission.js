const GRANTED_KEY = 'chief_mic_granted';
const TIP_KEY = 'chief_mic_tip_dismissed';
export const MIC_GRANTED_EVENT = 'chief-mic-granted';

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
export const isIOSLike = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
export const isSafari = /Safari/.test(ua) && !/Chrome|CriOS|Chromium|Edg|FxiOS/.test(ua);
export const isStandalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);

// 'granted' | 'denied' | 'prompt' | 'unknown'. Falls back to a device flag when the Permissions API is missing.
export const queryMicPermission = async () => {
  try {
    if (navigator.permissions?.query) {
      const st = await navigator.permissions.query({ name: 'microphone' });
      return st;
    }
  } catch { /* unsupported name */ }
  return { state: localStorage.getItem(GRANTED_KEY) ? 'granted' : 'unknown', onchange: null };
};

// Safari reports "prompt" even after the site is set to Allow, so a past grant on this device counts too.
export const micGrantedBefore = () => !!localStorage.getItem(GRANTED_KEY);
export const resolveMicGranted = (state) => state === 'granted' || (state !== 'denied' && micGrantedBefore());

export const markMicGranted = () => {
  localStorage.setItem(GRANTED_KEY, '1');
  window.dispatchEvent(new CustomEvent(MIC_GRANTED_EVENT));
};

export const micTipDismissed = () => !!localStorage.getItem(TIP_KEY);
export const dismissMicTip = () => localStorage.setItem(TIP_KEY, '1');
