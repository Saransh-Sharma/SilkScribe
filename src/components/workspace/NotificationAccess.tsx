import { Bell } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "@/bindings";
import "./setupHints.css";

export function NotificationAccess({ home = false }: { home?: boolean }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const ticket = useRef(0);
  const update = useCallback(
    async (action: "check" | "request" | "settings") => {
      if (busy.current) return;
      const id = ++ticket.current;
      if (action !== "check") {
        busy.current = true;
        setWorking(true);
      }
      try {
        const result = await commands.calendarNotifications(action);
        if (id === ticket.current)
          setStatus(result.status === "ok" ? result.data : "error");
      } catch {
        if (id === ticket.current) setStatus("error");
      } finally {
        if (action !== "check") {
          busy.current = false;
          setWorking(false);
        }
      }
    },
    [],
  );
  useEffect(() => {
    const check = () => void update("check");
    check();
    window.addEventListener("focus", check);
    const interval = window.setInterval(() => {
      if (!document.hidden) check();
    }, 60000);
    return () => {
      ticket.current++;
      window.removeEventListener("focus", check);
      window.clearInterval(interval);
    };
  }, [update]);
  if (!status || (home && status === "granted")) return null;
  const denied = status === "denied";
  const retry = status === "error" || status === "unavailable";
  return (
    <div className="fn-hint" role="status">
      <Bell size={16} aria-hidden />
      <div>
        <strong>
          {status === "granted"
            ? t("setupFix.allowed", "Teams notifications are on")
            : t(
                "setupFix.alerts",
                "Join Teams meetings from Mac notifications",
              )}
        </strong>
        <small>
          {denied
            ? t(
                "setupFix.denied",
                "Allow alerts for SilkScribe in Notifications. In-app reminders still work.",
              )
            : retry
              ? t(
                  "setupFix.alertError",
                  "Couldn’t check notification access. In-app reminders still work.",
                )
              : t(
                  "setupFix.join",
                  "When a calendar invitation has a Teams link, choose Join Teams meeting to open the call and its note. Recording stays off.",
                )}
        </small>
      </div>
      {status !== "granted" && (
        <button
          className="ws-text-button"
          type="button"
          disabled={working}
          onClick={() =>
            void update(denied ? "settings" : retry ? "check" : "request")
          }
        >
          {denied
            ? t("setupFix.alertSettings", "Open Notifications")
            : retry
              ? t("onboarding.permissions.shared.checkAgain")
              : t("setupFix.allow", "Allow notifications")}
        </button>
      )}
    </div>
  );
}
