interface NotepadLogoProps {
  className?: string;
}

/**
 * Stylized notepad brand mark used in header, loading screen, and mobile FAB.
 */
export function NotepadLogo({ className = 'h-6 w-6' }: NotepadLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Spiral rings / binding */}
      <rect x="6" y="4" width="20" height="25" rx="3.5" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="2" />
      <path d="M10 2.5V6.5M16 2.5V6.5M22 2.5V6.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      {/* Ruled lines & yellow highlight strip */}
      <rect x="9.5" y="10.5" width="13" height="3.2" rx="1" fill="#FACC15" />
      <path d="M10 17.5H22M10 21.5H18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      {/* Corner fold / pen accent */}
      <path d="M21 21.5L23.5 24L20 25L21 21.5Z" fill="#3B82F6" />
    </svg>
  );
}

