// Paper silhouettes adapted from Rare UI Folder component.
// Copyright (c) 2026 Swami Malode · https://rareui.com · src/ui/rare/LICENSE
export function FolderStack({
  empty = false,
  size = 25,
}: {
  empty?: boolean;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      className="ss-folder-stack"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
    >
      <path
        d="M2 9Q2 6 5 6H13L16 9H27Q30 9 30 12V24Q30 27 27 27H5Q2 27 2 24Z"
        fill="#b37e40"
      />
      {!empty && (
        <>
          <rect
            x="5"
            y="10"
            width="21"
            height="13"
            rx="2"
            fill="#f5e3c7"
            transform="rotate(-6 15 15)"
          />
          <rect
            x="7"
            y="12"
            width="21"
            height="12"
            rx="2"
            fill="#fffaf0"
            transform="rotate(4 15 15)"
          />
        </>
      )}
      <path
        d="M2 15Q2 13 5 13H27Q30 13 30 15V24Q30 27 27 27H5Q2 27 2 24Z"
        fill="#e7b771"
        stroke="#a7713b"
        strokeWidth=".6"
      />
    </svg>
  );
}
