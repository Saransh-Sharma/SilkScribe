import { Motion, useMotionSettings, MotionControl, Cast } from "./cast";
import { Scenery } from "./scenery";
import { useEffect, useState, type PropsWithChildren } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { SectionRail } from "../../src/ui/rare/SectionRail";
import { links } from "./content";

export function SiteFrame({
  page,
  children,
}: PropsWithChildren<{ page: "marketing" | "privacy" | "support" }>) {
  const motion = useMotionSettings();
  const [open, setOpen] = useState(false);
  // Prerendered navigation is visible before React can handle an activation.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const home = page === "marketing" ? "./" : "../";
  const section = page === "marketing" ? "" : home;
  const brand = (
    <a href={home} className="brand" aria-label="SilkScribe home">
      <img
        src={home + "apple-touch-icon.png?v=2"}
        width="42"
        height="42"
        alt=""
      />
      SilkScribe
    </a>
  );
  return (
    <Motion.Provider value={motion}>
      <div className={"site " + page} data-paused={motion.paused}>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <a className="skip" href={section + "#get"}>
          Skip to download
        </a>
        <header
          className="mast wrap"
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              setOpen(false);
              document.getElementById("menu-toggle")?.focus();
            }
          }}
        >
          {brand}
          <button
            id="menu-toggle"
            disabled={!ready}
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="nav"
            onClick={(event) => {
              // Safari leaves pointer-activated buttons unfocused by default.
              event.currentTarget.focus({ preventScroll: true });
              setOpen(!open);
            }}
          >
            {open ? <X /> : <Menu />}
          </button>
          <nav
            id="nav"
            aria-label="Primary"
            className={open ? "visible" : ""}
            onClick={() => setOpen(false)}
          >
            <a href={section + "#meeting"}>Meetings</a>
            <a href={section + "#voice"}>Voice typing</a>
            <a href={section + "#use-cases"}>Languages</a>
            <a
              href={home + "privacy/"}
              aria-current={page === "privacy" ? "page" : undefined}
            >
              Privacy
            </a>
            <a
              href={home + "support/"}
              aria-current={page === "support" ? "page" : undefined}
            >
              Support
            </a>
          </nav>
          <MotionControl />
          <a className="button compact" href={section + "#get"}>
            Download <ArrowUpRight size={16} />
          </a>
        </header>
        <main id="main">{children}</main>
        {page !== "marketing" && <Scenery base="../" kind="dusk" />}
        <footer className="wrap">
          {brand}
          <span>Made for Mac</span>
          <nav aria-label="Footer">
            <a href={section + "#recipes"}>Recipes</a>
            <a href="https://rareui.com">Rare UI</a>
            <a href="https://github.com/zamarrowski/botijo">Botijo</a>
            <a href={links.releaseNotes}>Release notes</a>
            <a href={links.github}>GitHub</a>
            <a href={home + "support/"}>Support</a>
            <a href={home + "privacy/"}>Privacy</a>
            <a href={links.email}>Contact</a>
          </nav>
        </footer>
      </div>
    </Motion.Provider>
  );
}

export function Guide({
  page,
  title,
  intro,
  sections,
}: {
  page: "support" | "privacy";
  title: string;
  intro: string;
  sections: { id: string; title: string; paragraphs: string[] }[];
}) {
  const [expanded, setExpanded] = useState(false);
  function faqKeys(event: React.KeyboardEvent<HTMLElement>) {
    const keys = ["ArrowUp", "ArrowDown", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const questions = Array.from(
      document.querySelectorAll<HTMLElement>(".guide-faq summary"),
    );
    const index = questions.indexOf(event.currentTarget);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? questions.length - 1
          : index + (event.key === "ArrowUp" ? -1 : 1);
    event.preventDefault();
    questions[(next + questions.length) % questions.length]?.focus();
  }
  useEffect(() => {
    // Honor links from the main page and history, including a second click on the current hash.
    function visit(hash: string) {
      const target = document.getElementById(hash.slice(1));
      if (!target?.closest(".guide-grid section")) return;
      const disclosure = target.querySelector("details");
      if (disclosure) disclosure.open = true;
      setExpanded(false);
      const focus = target.querySelector<HTMLElement>("summary") ?? target;
      focus.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start", behavior: "instant" });
    }
    const jump = () => visit(location.hash);
    jump();
    let folded: HTMLDetailsElement[] = [];
    function beforePrint() {
      folded = Array.from(
        document.querySelectorAll<HTMLDetailsElement>(".guide-faq:not([open])"),
      );
      folded.forEach((el) => (el.open = true));
    }
    const afterPrint = () => folded.forEach((el) => (el.open = false));
    window.addEventListener("hashchange", jump);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener("hashchange", jump);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);
  return (
    <SiteFrame page={page}>
      <article className="guide wrap">
        <div className="label">
          SilkScribe / {page === "privacy" ? "Privacy policy" : "Support"}
        </div>
        <h1>{title}</h1>
        <p className="lede">{intro}</p>
        <div className="guide-grid">
          <aside className={expanded ? "expanded" : undefined}>
            <button
              type="button"
              aria-controls="guide-nav"
              aria-expanded={expanded}
              className="contents-button"
              onClick={() => setExpanded((x) => !x)}
            >
              On this page <span aria-hidden>{expanded ? "−" : "+"}</span>
            </button>
            <div
              id="guide-nav"
              onClick={(e) => {
                const anchor = (e.target as HTMLElement).closest("a");
                if (!anchor || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
                  return;
                const target = document.getElementById(anchor.hash.slice(1));
                const disclosure = target?.querySelector("details");
                if (disclosure) disclosure.open = true;
                setExpanded(false);
                (
                  target?.querySelector<HTMLElement>("summary") ?? target
                )?.focus({ preventScroll: true });
              }}
            >
              <SectionRail
                items={[
                  ...sections,
                  { id: "support-channels", title: "Contact" },
                ]}
                label="On this page"
              >
                <span className="guide-progress" aria-hidden="true" />
              </SectionRail>
            </div>
          </aside>
          <div>
            {sections.map((s, i) => {
              const copy = s.paragraphs.map((text) => <p key={text}>{text}</p>);
              return (
                <section key={s.id} id={s.id} tabIndex={-1}>
                  {page === "support" && i > 0 ? (
                    <details className="guide-faq">
                      <summary onKeyDown={faqKeys}>
                        <h2>{s.title}</h2>
                      </summary>
                      {s.id === "start" && (
                        <a className="return-cast" href="../#meeting">
                          <Cast /> Try the sample meeting
                        </a>
                      )}
                      {copy}
                    </details>
                  ) : (
                    <>
                      <h2>{s.title}</h2>
                      {copy}
                    </>
                  )}
                </section>
              );
            })}
            <section id="support-channels" tabIndex={-1}>
              <h2>Contact</h2>
              <p>
                Email <a href={links.email}>contact@silkscribe.app</a> for help
                or a privacy request. For a reproducible issue, use{" "}
                <a href={links.issues}>GitHub Issues</a>. Include the build,
                chip, operating system and steps using a fictional example.
                Leave out recordings, personal notes, invitations, private feed
                links and credentials.
              </p>
              <a className="text-link" href={links.guide}>
                Local testing guide <ArrowUpRight size={17} />
              </a>
            </section>
          </div>
        </div>
      </article>
    </SiteFrame>
  );
}
