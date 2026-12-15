import Image from "next/image";

interface BrandLogoProps {
  className?: string;
  markClassName?: string;
  nameClassName?: string;
  showName?: boolean;
}

export function BrandLogo({
  className = "",
  markClassName = "brand-mark",
  nameClassName = "",
  showName = true,
}: BrandLogoProps) {
  return (
    <span className={className}>
      <span className={markClassName}>
        <Image
          src="/images/syllabai-logo.svg"
          alt=""
          width={64}
          height={64}
          priority
        />
      </span>
      {showName && <span className={nameClassName}>SyllabAI</span>}
    </span>
  );
}
