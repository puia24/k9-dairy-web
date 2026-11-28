interface BrandLogoProps {
  className?: string;
}

export function BrandLogo({ className = 'w-10 h-10' }: BrandLogoProps) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Cream splash shield with deep dairy navy border */}
      <path
        d="M20 26C20 19 26 15 34 15C44 15 54 19 64 17C73 15 80 8 88 10C93 11 94 17 89 20C95 19 102 18 104 23C105 27 100 30 96 31C101 34 103 40 102 48L99 78C97 96 76 108 60 113C44 108 23 96 21 78L18 48C17 39 20 32 20 26Z"
        fill="#F4E8CF"
        stroke="#1D4B7A"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      {/* Splash droplet accent */}
      <ellipse
        cx="104"
        cy="11"
        rx="5"
        ry="4"
        transform="rotate(-25 104 11)"
        fill="#F4E8CF"
        stroke="#1D4B7A"
        strokeWidth="3"
      />
      {/* Soft cream inner highlight */}
      <path
        d="M27 30C27 25 32 22 38 22C47 22 57 26 67 24C74 23 82 22 88 26"
        stroke="#FFFBF2"
        strokeWidth="3.5"
        strokeLinecap="round"
      />

      {/* Bold K9 mark with crisp white outline */}
      <text
        x="60"
        y="69"
        textAnchor="middle"
        fontFamily="Outfit, Plus Jakarta Sans, sans-serif"
        fontWeight="800"
        fontSize="46"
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
        d="M10 75C34 86 86 86 110 75L106 96C82 106 38 106 14 96L10 75Z"
        fill="#1D4B7A"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <text
        x="60"
        y="93"
        textAnchor="middle"
        fontFamily="Outfit, Plus Jakarta Sans, sans-serif"
        fontWeight="700"
        fontSize="11.5"
        letterSpacing="0.8"
        fill="#FFFFFF"
      >
        DAIRY DELIGHTS
      </text>
    </svg>
  );
}
