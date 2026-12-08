import { getFileMetadata } from './driveClient';
import type { DriveFile } from './types';

export const GOOGLE_API_KEY = import.meta.env.VITE_GOOGLE_API_KEY?.trim() ?? '';
export const GOOGLE_APP_ID = import.meta.env.VITE_GOOGLE_APP_ID?.trim() ?? '';

interface GooglePickerDocument {
  id: string;
  name?: string;
  mimeType?: string;
}

interface GooglePickerResponse {
  action: string;
  docs?: GooglePickerDocument[];
}

interface GapiWindow extends Window {
  gapi?: {
    load: (api: string, callback: { callback: () => void; onerror?: () => void }) => void;
  };
  google?: {
    picker?: {
      Action: { PICKED: string; CANCEL: string };
      ViewId: { DOCS: string };
      DocsView: new (viewId?: string) => {
        setMimeTypes: (mimeTypes: string) => unknown;
        setIncludeFolders: (include: boolean) => unknown;
        setOwnedByMe?: (owned: boolean) => unknown;
      };
      PickerBuilder: new () => {
        addView: (view: unknown) => unknown;
        setOAuthToken: (token: string) => unknown;
        setDeveloperKey: (key: string) => unknown;
        setAppId: (appId: string) => unknown;
        setTitle: (title: string) => unknown;
        setCallback: (cb: (data: GooglePickerResponse) => void) => unknown;
        build: () => { setVisible: (visible: boolean) => void };
      };
    };
  };
}

let gapiLoadPromise: Promise<void> | null = null;

function loadGooglePickerScript(): Promise<void> {
  const win = window as GapiWindow;
  if (win.google?.picker) {
    return Promise.resolve();
  }
  if (gapiLoadPromise) {
    return gapiLoadPromise;
  }

  gapiLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.onload = () => {
      const gapi = (window as GapiWindow).gapi;
      if (!gapi) {
        reject(new Error('Google API script loaded without gapi'));
        return;
      }
      gapi.load('picker', {
        callback: () => resolve(),
        onerror: () => reject(new Error('Failed to load Google Picker library')),
      });
    };
    script.onerror = () => reject(new Error('Failed to load https://apis.google.com/js/api.js'));
    document.head.appendChild(script);
  });

  return gapiLoadPromise;
}

export function isPickerConfigured(): boolean {
  return Boolean(GOOGLE_API_KEY && GOOGLE_APP_ID);
}

/**
 * Open Google Picker so the user can grant drive.file access to a PDF
 * (including files shared with them by collaborators).
 */
export async function pickDrivePdf(
  accessToken: string,
  options: { sharedOnly?: boolean } = {},
): Promise<DriveFile | null> {
  if (!isPickerConfigured()) {
    throw new Error(
      'Google Picker requires VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID in .env.local',
    );
  }

  await loadGooglePickerScript();
  const pickerApi = (window as GapiWindow).google?.picker;
  if (!pickerApi) {
    throw new Error('Google Picker API unavailable');
  }

  const pickedDoc = await new Promise<GooglePickerDocument | null>((resolve) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS);
    view.setMimeTypes('application/pdf');
    view.setIncludeFolders(true);
    if (options.sharedOnly && view.setOwnedByMe) {
      view.setOwnedByMe(false);
    }

    const builder = new pickerApi.PickerBuilder();
    builder.addView(view);
    builder.setOAuthToken(accessToken);
    builder.setDeveloperKey(GOOGLE_API_KEY);
    builder.setAppId(GOOGLE_APP_ID);
    builder.setTitle(
      options.sharedOnly ? 'Select a shared PDF from Google Drive' : 'Open PDF from Google Drive',
    );
    builder.setCallback((data: GooglePickerResponse) => {
      if (data.action === pickerApi.Action.PICKED) {
        resolve(data.docs?.[0] ?? null);
      } else if (data.action === pickerApi.Action.CANCEL) {
        resolve(null);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });

  if (!pickedDoc) {
    return null;
  }

  return getFileMetadata(accessToken, pickedDoc.id);
}

/**
 * Open Google Picker for a JSON annotation sidecar file so the user can import
 * external or manually-uploaded annotation JSONs under drive.file.
 */
export async function pickDriveJson(accessToken: string): Promise<DriveFile | null> {
  if (!isPickerConfigured()) {
    throw new Error(
      'Google Picker requires VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID in .env.local',
    );
  }

  await loadGooglePickerScript();
  const pickerApi = (window as GapiWindow).google?.picker;
  if (!pickerApi) {
    throw new Error('Google Picker API unavailable');
  }

  const pickedDoc = await new Promise<GooglePickerDocument | null>((resolve) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS);
    view.setMimeTypes('application/json');
    view.setIncludeFolders(true);

    const builder = new pickerApi.PickerBuilder();
    builder.addView(view);
    builder.setOAuthToken(accessToken);
    builder.setDeveloperKey(GOOGLE_API_KEY);
    builder.setAppId(GOOGLE_APP_ID);
    builder.setTitle('Select annotation JSON file from Google Drive');
    builder.setCallback((data: GooglePickerResponse) => {
      if (data.action === pickerApi.Action.PICKED) {
        resolve(data.docs?.[0] ?? null);
      } else if (data.action === pickerApi.Action.CANCEL) {
        resolve(null);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });

  if (!pickedDoc) {
    return null;
  }

  return getFileMetadata(accessToken, pickedDoc.id);
}

