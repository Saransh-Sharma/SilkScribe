/* Adapted for SilkScribe from Rare UI · Copyright (c) 2026 Swami Malode. See LICENSE. */
import type { ReactNode } from "react";
import "./DraftEnvelope.css";
export function DraftEnvelope({
  children,
  label,
  animate = true,
}: {
  children: ReactNode;
  label: string;
  animate?: boolean;
}) {
  return (
    <div className="ss-envelope" data-open={animate}>
      <div className="ss-letter">
        <div className="ss-stamp">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M2.5 10 12 3l9.5 7v10h-19z" />
            <path d="M3 10l9 6 9-6M3 20l6-6m12 6-6-6" />
          </svg>
          {label}
        </div>
        {children}
      </div>
    </div>
  );
}
