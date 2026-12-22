/**
 * Privacy-first lazy loader for Google Identity Services (GIS).
 * Never loads https://accounts.google.com/gsi/client until the user explicitly opens Sign In,
 * ensuring local/offline users make zero requests to Google.
 */

export interface GoogleCredentialResponse {
  credential: string;
  select_by?: string;
}

interface GoogleIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    ux_mode?: 'popup' | 'redirect';
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      width?: number;
      locale?: string;
    },
  ) => void;
  cancel?: () => void;
}

interface GoogleWindow extends Window {
  google?: {
    accounts?: {
      id?: GoogleIdApi;
    };
  };
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
let gisLoadPromise: Promise<GoogleIdApi> | null = null;

export function loadGoogleIdentityServices(): Promise<GoogleIdApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required.'));
  }

  const win = window as GoogleWindow;
  if (win.google?.accounts?.id) {
    return Promise.resolve(win.google.accounts.id);
  }

  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<GoogleIdApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`,
    );
    if (existing) {
      existing.addEventListener('load', () => {
        if (win.google?.accounts?.id) resolve(win.google.accounts.id);
        else reject(new Error('Google Sign-In failed to initialize.'));
      });
      existing.addEventListener('error', () => {
        gisLoadPromise = null;
        reject(new Error('Could not load Google Sign-In script.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (win.google?.accounts?.id) {
        resolve(win.google.accounts.id);
      } else {
        gisLoadPromise = null;
        reject(new Error('Google Sign-In failed to initialize.'));
      }
    };
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not reach Google Sign-In. Check your connection or ad blocker.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}
