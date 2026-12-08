import { useState } from 'react';
import { isPickerConfigured, pickDrivePdf } from '../../drive/picker';
import type { DriveFile } from '../../drive/types';

interface AddSharedButtonProps {
  accessToken: string;
  onAdded: (file: DriveFile) => void;
  onError: (message: string) => void;
  className?: string;
}

export function AddSharedButton({
  accessToken,
  onAdded,
  onError,
  className,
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
      className={
        className ??
        'rounded-full border border-[#D9CEBC] bg-[#FDFBF7] px-3 py-1 text-[11px] font-medium text-[#5C4D40] transition-colors hover:bg-[#EAE2D3] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#C9BBAE] dark:hover:bg-[#312920]'
      }
    >
      {isPicking ? 'Opening Picker…' : 'Add shared'}
    </button>
  );
}

