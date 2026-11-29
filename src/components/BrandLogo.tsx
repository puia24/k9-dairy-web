interface BrandLogoProps {
  className?: string;
}

export const OFFICIAL_LOGO_SRC = '/assets/aistudio/image_efa00e05_008eba53.svg';

export function BrandLogo({ className = 'w-10 h-10' }: BrandLogoProps) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-xl overflow-hidden bg-[#FEFFFF] ring-1 ring-[#132B45]/10 shadow-xs p-[4%] ${className}`}
      aria-hidden="true"
    >
      <img
        src={OFFICIAL_LOGO_SRC}
        alt=""
        draggable={false}
        className="w-full h-full object-contain block select-none"
      />
    </span>
  );
}
