import { useRef, type ChangeEvent } from 'react';
import clsx from 'clsx';

interface AddPdfButtonProps {
  isUploading: boolean;
  onSelectFiles: (files: File[]) => void;
}

export function AddPdfButton({
  isUploading,
  onSelectFiles,
}: AddPdfButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    if (files.length > 0) {
      onSelectFiles(files);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />
      <button
        type="button"
        disabled={isUploading}
        onClick={() => inputRef.current?.click()}
        className={clsx(
          'rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors',
          isUploading ? 'cursor-not-allowed opacity-60' : 'hover:bg-blue-700',
        )}
      >
        {isUploading ? 'Uploading…' : 'Upload PDF'}
      </button>
    </>
  );
}
