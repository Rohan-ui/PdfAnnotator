import { useState } from 'react';
import { isPickerConfigured, pickDrivePdf } from '../../drive/picker';
import type { DriveFile } from '../../drive/types';

interface AddSharedButtonProps {
  accessToken: string;
  onAdded: (file: DriveFile) => void;
  onError: (message: string) => void;
}

export function AddSharedButton({
  accessToken,
  onAdded,
  onError,
}: AddSharedButtonProps) {
  const [isPicking, setIsPicking] = useState(false);
  const configured = isPickerConfigured();

  const handlePickShared = async () => {
    setIsPicking(true);
    try {
      const picked = await pickDrivePdf(accessToken, { sharedOnly: true });
      if (picked) {
        onAdded(picked);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Google Picker failed');
    } finally {
      setIsPicking(false);
    }
  };

  return (
    <button
      type="button"
      disabled={!configured || isPicking}
      title={
        configured
          ? 'Open a PDF shared with you via Google Drive Picker'
          : 'Set VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID in .env.local to enable Picker'
      }
      onClick={() => void handlePickShared()}
      className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300"
    >
      {isPicking ? 'Opening Picker…' : 'Add shared file'}
    </button>
  );
}

