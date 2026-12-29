import { useState, type PropsWithChildren } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { links } from "./content";

export function SiteFrame({
  page,
  children,
}: PropsWithChildren<{ page: "marketing" | "privacy" | "support" }>) {
  const [open, setOpen] = useState(false);
  const home = page === "marketing" ? "./" : "../";
  const section = page === "marketing" ? "" : home;
  const brand = (
    <a href={home} className="brand" aria-label="SilkScribe home">
      <img src={home + "apple-touch-icon.png"} width="42" height="42" alt="" />
      SilkScribe
    </a>
  );
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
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
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          aria-controls="nav"
          onClick={() => setOpen(!open)}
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
          <a href={section + "#recipes"}>Recipes</a>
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
        <a className="button compact" href={section + "#get"}>
          Get SilkScribe <ArrowUpRight size={16} />
        </a>
      </header>
      <main id="main">{children}</main>
      <footer className="wrap">
        {brand}
        <span>Personal meeting notes for Mac</span>
        <nav aria-label="Footer">
          <a href={links.github}>GitHub</a>
          <a href={home + "support/"}>Support</a>
          <a href={home + "privacy/"}>Privacy</a>
          <a href={links.email}>Contact</a>
        </nav>
      </footer>
    </>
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
  return (
    <SiteFrame page={page}>
      <article className="guide wrap">
        <div className="label">
          SilkScribe / {page === "privacy" ? "Privacy policy" : "Support"}
        </div>
        <h1>{title}</h1>
        <p className="lede">{intro}</p>
        <div className="guide-grid">
          <aside>
            <nav aria-label="On this page">
              {sections.map((s) => (
                <a key={s.id} href={"#" + s.id}>
                  {s.title}
                </a>
              ))}
              <a href="#support-channels">Contact</a>
            </nav>
          </aside>
          <div>
            {sections.map((s) => (
              <section key={s.id} id={s.id}>
                <h2>{s.title}</h2>
                {s.paragraphs.map((text) => (
                  <p key={text}>{text}</p>
                ))}
              </section>
            ))}
            <section id="support-channels">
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
