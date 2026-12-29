/* eslint-disable i18next/no-literal-string -- Product name is invariant. */
import SilkScribeMark from "./SilkScribeMark";

const SilkScribeWordmark = ({
  width,
  height,
  className,
  imageClassName,
}: {
  width?: number;
  height?: number;
  className?: string;
  imageClassName?: string;
  imageScale?: number;
  fit?: "contain" | "cover";
}) => {
  const resolvedHeight = height ?? 44;
  const resolvedWidth = width ?? Math.round(resolvedHeight * 4.8);

  return (
    <div
      className={`flex items-center text-ss-text-primary ${className ?? ""}`}
      style={{
        width: resolvedWidth,
        height: resolvedHeight,
        maxWidth: "100%",
        gap: resolvedHeight * 0.2,
        font: `italic 500 ${resolvedHeight * 0.75}px/1 Georgia, ui-serif, serif`,
        letterSpacing: "-0.05em",
      }}
      role="img"
      aria-label="SilkScribe"
    >
      <span className={`shrink-0 ${imageClassName ?? ""}`} aria-hidden="true">
        <SilkScribeMark width={resolvedHeight} height={resolvedHeight} />
      </span>
      <span className="whitespace-nowrap">SilkScribe</span>
    </div>
  );
};

export default SilkScribeWordmark;
