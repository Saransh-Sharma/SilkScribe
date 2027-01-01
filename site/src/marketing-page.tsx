import {
  ArrowRight,
  ArrowUpRight,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { Examples, LocalDiagram, DesktopPreview } from "./examples";
import { installerBytes, links, macVersion } from "./content";
import { useExample, Meeting, Recipes } from "./walkthrough";
import { SiteFrame } from "./shared";

import { Story, Languages, Questions } from "./story";
import { Scenery } from "./scenery";
import { Cast } from "./cast";
import { Welcome, MacDownload } from "./Welcome";
import { ModelGuide } from "./ModelGuide";
import { VoiceTryout } from "./VoiceTryout";
import "./first-light.css";

export function MarketingPage() {
  const demo = useExample();

  return (
    <SiteFrame page="marketing">
      <Welcome demo={demo} />
      <Story demo={demo} />
      <section className="notebook" aria-label="Try SilkScribe">
        <Scenery kind="flock" />
        <div className="wrap">
          <h2>
            Was it Friday <em>or Monday?</em>
          </h2>
          <p className="lede">Pick a note to see who said it and when.</p>
        </div>
        <Meeting demo={demo} />
        <div className="demo-caption">
          <a href="./launch-review.vtt" download>
            Download the sample transcript
          </a>
        </div>
      </section>
      <VoiceTryout />
      <Examples />
      <Languages />
      <ModelGuide />
      <Questions demo={demo} />
      <Recipes demo={demo} />
      <section className="privacy wrap section" id="privacy">
        <div className="label">
          <LockKeyhole size={16} /> Privacy
        </div>
        <h2>
          What stays <em>on my Mac?</em>
        </h2>
        <LocalDiagram />
        <a className="text-link" href="privacy/">
          Privacy, sharing and MCP access <ArrowRight size={16} />
        </a>
      </section>
      <section className="get" id="get">
        <div className="wrap section install">
          <div>
            <div className="label" id="open-source">
              SilkScribe {macVersion} · Open source
            </div>
            <h2>
              What’s on <em>your mind?</em>
            </h2>
            <p>
              Write your first note as soon as you open the app. No account
              needed.
            </p>
            <p className="install-requirements">
              Apple silicon · macOS 15+
              {installerBytes &&
                ` · ${(installerBytes / 1_000_000).toFixed(2)} MB`}
              <br />
              <a href={links.models}>Compare models and Mac test results</a>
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
          <Cast size={44} /> Back to Mira, Dev and Sam <ArrowRight size={16} />
        </a>
        <img
          className="homeward"
          loading="lazy"
          src="./a1-dusk.webp"
          alt=""
          width="1774"
          height="887"
        />
      </section>
    </SiteFrame>
  );
}
