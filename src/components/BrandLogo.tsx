import { useId } from 'react';

interface BrandLogoProps {
  className?: string;
}

export function BrandLogo({ className = 'w-10 h-10' }: BrandLogoProps) {
  const arcId = useId();

  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        {/* Curved arc path matching the navy ribbon sweep */}
        <path id={arcId} d="M 16 88 Q 60 108 104 88" />
      </defs>

      {/* Organic cream milk splash without any shield shape */}
      <path
        d="M21 44C17 31 27 21 39 24C45 14 60 13 68 21C76 11 91 12 95 23C104 24 108 35 100 43C105 53 102 68 95 77C86 88 73 95 60 95C47 95 34 88 25 77C18 68 15 54 21 44Z"
        fill="#F4E8CF"
        stroke="#1D4B7A"
        strokeWidth="4.2"
        strokeLinejoin="round"
      />
      {/* Splash droplet accents */}
      <ellipse
        cx="103"
        cy="16"
        rx="5"
        ry="4"
        transform="rotate(-25 103 16)"
        fill="#F4E8CF"
        stroke="#1D4B7A"
        strokeWidth="3"
      />
      <circle
        cx="23"
        cy="19"
        r="3.5"
        fill="#F4E8CF"
        stroke="#1D4B7A"
        strokeWidth="2.8"
      />
      {/* Soft cream inner highlight */}
      <path
        d="M29 36C31 28 38 26 45 29C52 22 63 22 69 27"
        stroke="#FFFBF2"
        strokeWidth="3.2"
        strokeLinecap="round"
      />

      {/* Bold K9 mark with crisp white outline */}
      <text
        x="60"
        y="68"
        textAnchor="middle"
        fontFamily="Outfit, Plus Jakarta Sans, sans-serif"
        fontWeight="800"
        fontSize="45"
        letterSpacing="-2"
        fill="#1D4B7A"
        stroke="#FFFFFF"
        strokeWidth="5"
        paintOrder="stroke fill"
      >
        K9
      </text>

      {/* Curved navy ribbon banner */}
      <path
        d="M8 75C33 88 87 88 112 75L107 96C83 108 37 108 13 96L8 75Z"
        fill="#1D4B7A"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Curved DAIRY DELIGHTS text following the ribbon arc */}
      <text
        fontFamily="Outfit, Plus Jakarta Sans, sans-serif"
        fontWeight="700"
        fontSize="10"
        letterSpacing="0.8"
        fill="#FFFFFF"
      >
        <textPath href={`#${arcId}`} startOffset="50%" textAnchor="middle">
          DAIRY DELIGHTS
        </textPath>
      </text>
    </svg>
  );
}
