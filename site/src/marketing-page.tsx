import {
  Download,
  ArrowRight,
  ArrowUpRight,
  ArrowDown,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { Examples, LocalDiagram, DesktopPreview } from "./examples";
import { links, macVersion } from "./content";
import { useExample, Meeting, Recipes } from "./walkthrough";
import { SiteFrame } from "./shared";

import { Story, Languages, Questions } from "./story";
import { Scenery } from "./scenery";
import { Cast } from "./cast";
function MacDownload() {
  return (
    <a className="button" href={links.installer}>
      <Download size={18} /> Download for Mac
    </a>
  );
}

export function MarketingPage() {
  const demo = useExample();

  return (
    <SiteFrame page="marketing">
      <section className="hero">
        <Scenery />
        <div className="hero-copy wrap">
          <h1>
            What did we <em>actually decide?</em>
          </h1>
          <p>
            SilkScribe turns conversations into private meeting notes on your
            Mac. Trace every decision back to the words behind it.
          </p>
          <div className="actions">
            <MacDownload />
            <a href="#story" className="text-link">
              Follow a meeting <ArrowDown size={18} />
            </a>
          </div>
          <div className="release-line">
            <span>Apple silicon · macOS 15+</span>
            <a href={links.releaseNotes}>
              What’s new in {macVersion} <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      </section>
      <Story demo={demo} />
      <section className="notebook" aria-label="Try SilkScribe">
        <Scenery kind="flock" />
        <div className="wrap">
          <div className="label">Inside SilkScribe</div>
          <h2>
            Read the note. <em>Check the source.</em>
          </h2>
          <p className="lede">
            Select a line to see who said it and when. Replay the meeting to try
            a private reminder, a recording and a draft.
          </p>
        </div>
        <Meeting demo={demo} />
        <div className="demo-caption">
          <a href="./launch-review.vtt" download>
            Download the sample transcript
          </a>
        </div>
      </section>
      <Examples />
      <Languages />
      <Questions demo={demo} />
      <Recipes demo={demo} />
      <section className="privacy wrap section" id="privacy">
        <div className="label">
          <LockKeyhole size={16} /> Local by design
        </div>
        <h2>
          Your meetings are <em>yours.</em>
        </h2>
        <LocalDiagram />
        <a className="text-link" href="privacy/">
          See what stays on your device <ArrowRight size={16} />
        </a>
      </section>
      <section className="get" id="get">
        <div className="wrap section install">
          <div>
            <div className="label" id="open-source">
              SilkScribe {macVersion} · Open source
            </div>
            <h2>
              Bring your next <em>meeting.</em>
            </h2>
            <p>
              For Apple silicon Macs running macOS 15 or later. Open the 30.57 MB DMG
              and drag SilkScribe into Applications.
            </p>
            <p>
              Try a sample meeting without an account. Open Voice typing to
              practice your shortcut and watch your portrait come to life.
              Join Teams from a Mac reminder and decide when to record.
            </p>
            <div className="actions">
              <MacDownload />
              <a className="text-link" href="support/#install">
                Install help <ArrowRight size={16} />
              </a>
              {links.store && (
                <a className="text-link" href={links.store}>
                  Mac App Store edition <ArrowUpRight size={17} />
                </a>
              )}
            </div>
            <div className="release-line">
              <span>
                <ShieldCheck size={16} /> Signed and notarized
              </span>
              <a href={links.releaseNotes}>
                Release notes <ArrowUpRight size={14} />
              </a>
            </div>
          </div>
          <DesktopPreview />
        </div>
        <a className="return-cast" href="#story">
          <Cast size={44} /> Revisit the launch review <ArrowRight size={16} />
        </a>
        <Scenery kind="dusk" />
      </section>
    </SiteFrame>
  );
}
