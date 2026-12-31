import { Meeting } from "./Meeting";
import { Sample } from "./Sample";
import { Options, Site } from "./Options";
import { Home } from "./Home";
import { type Context } from "./model";
export function Panes({ ctx }: { ctx: Context }) {
  if (ctx.s.route === "sample") return <Sample ctx={ctx} />;
  if (ctx.s.route === "settings") return <Options ctx={ctx} />;
  if (ctx.s.route === "site") return <Site ctx={ctx} />;
  if (ctx.s.route === "home") return <Home ctx={ctx} />;
  return <Meeting ctx={ctx} />;
}
