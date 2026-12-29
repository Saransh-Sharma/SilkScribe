import mark from "../../assets/silkscribe.svg";

const SilkScribeMark = ({
  width,
  height,
  className,
}: {
  width?: number | string;
  height?: number | string;
  className?: string;
}) => (
  <img
    src={mark}
    alt="SilkScribe"
    draggable={false}
    className={className}
    style={{
      width: width ?? height ?? 126,
      height: height ?? width ?? 126,
      objectFit: "contain",
    }}
  />
);

export default SilkScribeMark;
