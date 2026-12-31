import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const json = (name) =>
  JSON.parse(readFileSync("checks/" + name + ".json", "utf8"));
const work = json("workday").runs;
const sets = ["meeting", "sample", "voice", "review"];
const tables = sets.map(json);
const docs = [
  // ID, name, figure, first read, human moment, discovery, voice, meeting, repeat, stress test, cost
  [
    "A1",
    "Field Notes",
    "postcard",
    "Type on the first page. Press Return to keep writing.",
    "Edit your postcard, keep it as a note or try the line in Mail.",
    "Check Sam’s deadline against his own words in the silent sample.",
    "Try Dictate here while recording. The mic indicator shows when meeting audio excludes your voice.",
    "The agenda keeps the next call and the last note together.",
    "A new notebook has no sample clutter. A familiar one opens on the day’s agenda.",
    "Can someone with two minutes to spare write before granting access?",
    "Build on today’s app. Add separate records for voice and meeting success.",
  ],
  [
    "A2",
    "Native Mac",
    "home",
    "The search box rewards people who already know the words.",
    "A key you chose is more useful here than an illustration.",
    "Filtering reveals commands. Return takes the first match.",
    "A good first lesson for a shortcut user. The short confirmation is easy to miss.",
    "The compact controls leave room for notes, but a call can sit below the command list.",
    "Fast with a keyboard. Harder if you forget the name of an action.",
    "Find the right meeting without touching the mouse or knowing its title.",
    "Add command routing, shortcut conflict checks and focus restoration.",
  ],
  [
    "A3",
    "Expressive Guide",
    "setup",
    "Pip puts the first sentence front and center.",
    "The wren gives setup a friendly face. Some people will want to skip it.",
    "Next idea exposes a second task after practice.",
    "Clear one-step prompts. Retire the large illustration after the first insertion.",
    "A prompt suggests a private question while the call is still quiet.",
    "Best for a first attempt. The large guide takes up space on a busy morning.",
    "After a week, does anyone still need Pip on Home?",
    "Add dismissal and replay per task. Let a reduced-motion still do the teaching.",
  ],
  [
    "B1",
    "Daybook",
    "home",
    "The date explains where everything goes.",
    "A morning thought stays next to that day’s call.",
    "Change the day, then return to the entry you left.",
    "A dated draft is useful for journaling. Mail is a less obvious destination.",
    "Time stamps belong beside the running notes.",
    "A good diary. Finding an old promise still needs search.",
    "Find the budget decision without knowing the date.",
    "Index work by local day. Test midnight, time zones and recurring calls.",
  ],
  [
    "B2",
    "Conversation Notebook",
    "home",
    "Faces invite a choice. A solo note is harder to spot.",
    "Sam’s face takes you to his own words.",
    "Pick a person to reveal the passage, then check another speaker.",
    "Replying to Mira gives practice a purpose. “You” needs a readable label.",
    "The speaker filter helps check a promise. Unknown speakers need a neutral label.",
    "Strong for returning teams. A name can be wrong twice if corrections spread.",
    "Correct a speaker without changing an unrelated meeting.",
    "Keep identities per meeting until the owner links them. Preserve undo.",
  ],
  [
    "B3",
    "Writing Desk",
    "note",
    "The first screen accepts writing. It also makes dictation less prominent.",
    "Your first question survives setup and becomes the meeting agenda.",
    "Leaving the desk reveals recording and a separate transcript.",
    "Excellent for composing. Switching to Mail still needs an explicit destination.",
    "The private page stays editable beside live text.",
    "A natural return to a draft. A second meeting needs a clear way back.",
    "Switch calls mid-sentence. Can you identify the document before speaking?",
    "Carry one document ID, selection and revision through setup, pause and review.",
  ],
  [
    "C1",
    "Invisible Assistant",
    "dictate",
    "A small tool beside the cursor explains where speech lands.",
    "Seeing a real reply take shape is the payoff.",
    "The popover exposes the next action. Import is one level deeper.",
    "The strongest repeat path for short replies. Keep recovery visible after focus moves.",
    "Floating controls suit a call in progress. A long transcript needs more room.",
    "Quick for a sentence. Library and repairs need a permanent entry point.",
    "Lose focus during insertion and recover the sentence without opening the wrong draft.",
    "A real version needs native window, focus and multi-display work.",
  ],
  [
    "C2",
    "Timeline",
    "review",
    "The three strips invite scrubbing. They imply audio even for text.",
    "A disputed date has a place you can point to.",
    "Move from a waveform to a turn, then check the exact wording.",
    "The audio metaphor adds weight to a two-word reply.",
    "The strongest path to evidence. Keep untimed notes outside the waveform.",
    "Excellent for checking what changed. Too much machinery for a blank page.",
    "Import captions alone. Is it clear why Play is missing?",
    "Preserve time offsets after edits. Verify real seeking and speaker overlap.",
  ],
  [
    "C3",
    "Intelligent Workspace",
    "home",
    "A specific question beats a blank inbox. Label examples clearly.",
    "Recognizing your own open question helps explain the app.",
    "Defer a question, then bring it back.",
    "Task context helps with a follow-up. A quick, unrelated thought takes more effort.",
    "A review list separates the pending budget from a firm promise.",
    "Good for a backlog. Empty and uncertain cases need an easy way to write.",
    "Correct the cited turn. Does the old answer still look settled?",
    "Track draft revisions, unresolved claims and the source of each task.",
  ],
];
const tasks = [
  ["F1", "Before the call", "site", "meeting"],
  ["F2", "Private agenda", "welcome", "meeting"],
  ["F3", "Silent sample", "sample", "sample"],
  ["F4", "First sentence", "setup", "voice"],
  ["V1", "Insert in Mail", "dictate", "voice"],
  ["V2", "Speak again", "dictate", "voice"],
  ["V3", "Recover text", "dictate", "voice"],
  ["V4", "Dictate on a call", "recording", "voice"],
  ["M1", "Recurring call", "prepared", "meeting"],
  ["M2", "Check inputs", "repair", "meeting"],
  ["M3", "Pause and return", "call", "meeting"],
  ["M4", "Finish later", "saved", "meeting"],
  ["R1", "Import audio or text", "import", "review"],
  ["R2", "Correct a turn", "review", "review"],
  ["R3", "Draft a reply", "review", "review"],
  ["R4", "Find and restore", "library", "review"],
];
const flows = [
  [
    "First launch",
    "A1",
    "B3",
    "welcome",
    "A1 now opens with a writable line. Try B3’s full sheet if your first thought is a longer one.",
    "If people choose voice just to reach a note, the hierarchy has failed.",
    "06",
  ],
  [
    "Voice setup",
    "A3",
    "A2",
    "setup",
    "Show one reason for each request. Let the person test their chosen key and finish in a real sentence.",
    "Pip helps a newcomer. The command window is quicker to scan when repairing one permission.",
    "07",
  ],
  [
    "Another sentence",
    "C1",
    "A2",
    "dictate",
    "Keep the reply open. Show “Waiting” on a second press, and offer retry beside the draft if insertion fails.",
    "A fleeting overlay can disappear too early. Keep undelivered text reachable from Home.",
    "03",
  ],
  [
    "Start a meeting",
    "B3",
    "A1",
    "prepared",
    "Let people write while the model downloads. Keep the input beside Record and show the exact call before starting.",
    "The desk is quieter. The agenda is better when two calls have similar names.",
    "06",
  ],
  [
    "During the call",
    "A1",
    "C2",
    "recording",
    "Keep a fixed Pause button, readable input names and Stop. During dictation name the excluded track.",
    "The waveform helps with timing. It cannot tell you which microphone went silent.",
    "04",
  ],
  [
    "After Stop",
    "A1",
    "B1",
    "saved",
    "Say “Audio saved” first. Put “Transcribe now” on that same note. Keep the reason if work is deferred.",
    "A daybook gives the file a natural home. It also needs a view of older unfinished work.",
    "02",
  ],
  [
    "Check a promise",
    "C2",
    "B2",
    "review",
    "Open the cited words with enough context to correct them. Offer a speaker filter for a recurring group.",
    "A speaker can be wrong. Let people correct one turn and undo it.",
    "10",
  ],
  [
    "Tomorrow",
    "C3",
    "A1",
    "home",
    "Show questions that still need an answer beside their meeting. Leave the rest in the library.",
    "A stale suggestion can look like a commitment. Withdraw it when the source changes.",
    "01",
  ],
];
const inspirations = [
  [
    "Wispr Flow",
    "https://docs.wisprflow.ai/articles/3152211871/setup-guide",
    "Practice the saved shortcut. End when words reach the field.",
  ],
  [
    "Arc",
    "https://www.inverse.com/input/design/the-browser-company-arc-design-interview",
    "Give the first result a personal finish. Use the person’s own words.",
  ],
  [
    "Granola",
    "https://docs.granola.ai/help-center/getting-started/setting-up-granola-for-the-first-time",
    "Let a sample meeting answer a real question before the first call.",
  ],
  [
    "Things 3",
    "https://culturedcode.com/things/blog/2017/05/meet-the-all-new-things/",
    "Offer an optional lesson in familiar controls. Leave the library clean.",
  ],
  [
    "Superwhisper",
    "https://superwhisper.com/models",
    "Explain what each model does and where the text goes.",
  ],
  [
    "Raycast",
    "https://manual.raycast.com/quickstart",
    "Show the next action when the person has something to act on.",
  ],
  [
    "CleanShot X",
    "https://cleanshot.com/features",
    "Keep the result close to the place it was made.",
  ],
  [
    "Apple",
    "https://developer.apple.com/design/human-interface-guidelines/onboarding",
    "Let the person skip a lesson and return to it later.",
  ],
];
const results = docs.flatMap(([id, name]) =>
  tasks.map(([task, title, step, key]) => {
    const el = tables[sets.indexOf(key)][id]?.[task] || {
      status: "untested",
      evidence: "No recorded result.",
    };
    return { id, name, task, title, step, key, ...el };
  }),
);
const success = results.filter((e) => e.status === "pass").length;
const passage = work.filter((w) => w.status === "pass");
const full = passage[0];

function page(id, step) {
  return "index.html#/" + id + "/" + step;
}
function compare(a, b, step) {
  return "index.html#/compare/" + a + "/" + b + "/" + step;
}
function frame(id, k) {
  const asset = "previews/" + id + "-" + k + ".webp";
  if (!existsSync(asset)) throw Error(asset);
  return asset;
}
const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Which SilkScribe? · Design review</title><link rel="icon" href="art/silkscribe.svg"><link rel="stylesheet" href="atelier.css"><link rel="stylesheet" href="decision.css"></head>
<body><main class="decision">
<nav><a href="index.html" class="brand"><img alt="" src="art/silkscribe.svg" width="32"> SilkScribe</a><a href="index.html">Gallery</a><a href="audit.html">Audit</a><a href="#checks">Results</a><a href="index.html#/favorites">Shortlist</a></nav>
<header class="pick-story"><section><span class="eyebrow">A1 &nbsp; / &nbsp; Second edition</span><h1>Field Notes</h1>
<p>Your call starts in two minutes. Write your first question on the opening page. Choose what to record while the question is still in front of you.</p>
<a class="primary" href="${compare("Previous", "A1", "welcome")}">Compare both editions ↗</a></section>
<figure><a href="${page("A1", "postcard")}"><img src="${frame("A1", "postcard")}" alt="A first line in the Field Notes postcard"></a><figcaption>A1 · A sentence you can edit before trying Mail.</figcaption></figure></header>
<div class="summary"><h2>Where do the words go?</h2><div><p>Keep your first sentence in a private note or try it in Mail. During a call, choose <b>Dictate here</b> to write at your cursor. The mic drops out of the meeting recording while you dictate. The call itself stays live.</p><p>Afterward, open Sam’s line at 09:05. His deadline belongs in the follow-up. Your own notes stay out by default.</p><p><a href="index.html#/A1/welcome">Try A1 ↗</a> &nbsp; <a href="evidence/a1-walkthrough.mp4">Watch the walkthrough ↗</a></p></div></div>
<section id="paths"><div class="eyebrow">01 &nbsp; / &nbsp; Compare the same task</div><h2>Which pieces would you keep?</h2>
${flows.map(([name, a, b, step, lead, risk, no]) => `<article class="match"><div><h3>${name}</h3><a href="audit.html#issue-${no}">Finding ${no} ↗</a></div><div><b>${a}</b> ${lead}<p>${risk}</p></div><a class="duel" href="${compare(a, b, step)}">${a} &nbsp; / &nbsp; ${b} ↗</a></article>`).join("")}</section>
<section id="all"><div class="eyebrow">02 &nbsp; / &nbsp; Expert assessment</div><h2>Where each idea earns its place</h2>
<p>Select a direction to see its best use and a task that could change my mind.</p>
<div class="ballot">${docs
  .map(
    (
      [
        id,
        name,
        step,
        first,
        personal,
        discovery,
        voice,
        meeting,
        repeat,
        test,
        cost,
      ],
      i,
    ) => `<details name="concept" id="${id}" ${!i ? "open" : ""}><summary><b>${id}</b> ${name}</summary>
<div class="case"><figure><a href="${page(id, step)}"><img loading="lazy" alt="${name} example" src="${frame(id, step)}"></a><figcaption><a href="${page(id, "welcome")}">Try ${name} ↗</a> &nbsp; <a href="${page(id, step)}">Open this screen ↗</a></figcaption></figure>
<dl>${["First glance", "Personal touch", "Discovery", "Voice", "Meeting", "Coming back", "Try to break it", "Cost"].map((label, j) => "<dt>" + label + "</dt><dd>" + [first, personal, discovery, voice, meeting, repeat, test, cost][j] + "</dd>").join("")}</dl></div></details>`,
  )
  .join("")}</div></section>
<section><div class="eyebrow">03 &nbsp; / &nbsp; Product decisions</div><h2>Fix these first.</h2>
<div class="plan">${[
  [
    "01",
    "Where can my words go?",
    "Replace the blanket privacy claim when external cleanup or library access is on. Show whether private notes can be read.",
    "Copy and state · Test all four switch combinations.",
    "01",
  ],
  [
    "02",
    "Did it type?",
    "Say when the mic is waiting for the last sentence. If focus moves, wait for a deliberate retry. Show the saved key everywhere.",
    "Native input · Test rapid holds, taps, cancel and focus changes in two Mac apps.",
    "03",
  ],
  [
    "03",
    "Who can hear me?",
    "Use one status for the note and orb. Show mic and computer separately. Keep keyboard focus on Pause as it becomes Resume.",
    "Controls and capture · Check quiet input, silence, loss and resume on a Mac.",
    "05",
  ],
  [
    "04",
    "Is the file safe?",
    "Store the reason transcription is pending. Show whether the user deferred it, a model is missing or capture failed.",
    "Storage · Reopen offline and verify the same audio and document.",
    "02",
  ],
]
  .map(
    ([n, title, lead, test, no]) =>
      `<article><a href="audit.html#issue-${no}">${n} ↗</a><h3>${title}</h3><p>${lead}</p><small>${test}</small></article>`,
  )
  .join("")}</div>
<details class="more"><summary>How the first week should work</summary>
<p><b>Day one.</b> Ask for access only after a choice. A typed line, a finished demo and a real insertion count separately. Let someone write even when setup fails.</p>
<p><b>Day two.</b> Reopen the last note. Keep the saved shortcut and mode. Teach meeting capture the first time it’s used, even if voice typing is familiar.</p>
<p><b>Next week.</b> Remove the lesson after success or dismissal. Keep help in Settings. Recheck silently on return and put any fix beside the blocked action.</p>
<p><b>To ship.</b> Store practice, delivered dictation, first recording write and completed transcript independently. Keep dismissed tips separate. The current Welcome flag alone can’t tell you which of these happened.</p></details>
<details class="more"><summary>Walk through the proposed combination</summary>
<p>Draft in Mail with C1. Join from A1. Open the same document in B3. Stop from the floating control, then check Sam’s promise in C2. Tomorrow, A1 opens the saved note.</p>
<p>Keep a single shortcut owner, a single recording state and one document ID. B3 edits that document. C2 reads its sources. Neither becomes a second Home. Keep private writing separate from the follow-up draft.</p>
<p>This is a design walkthrough. The nine individual prototypes were tested separately. A hybrid would need its own integration test.</p></details>
<details class="more"><summary>What I borrowed from Mac apps</summary>
<dl>${inspirations.map(([name, url, take]) => `<dt><a href="${url}">${name} ↗</a></dt><dd>${take}</dd>`).join("")}</dl>
<p>These are design references from product guides and a designer interview. The links open the sources.</p></details></section>`;

const proof = `<section id="checks"><div class="eyebrow">04 &nbsp; / &nbsp; Observed in the browser</div><h2>${success} of ${results.length} scripted tasks passed.</h2>
<p>The original review covers nine designs. See the <a href="checks/field-notes.json">second edition checks</a> for the new A1 paths.</p><p>Each row is one task across nine designs. Select a result for the exact check and a way to replay it. <a href="audit.html#tasks">See the separate 1.3.8 baseline ↗</a></p>
<div class="evidence-row">
<div class="table-box"><table><thead><tr><th>Task</th>${docs.map(([id]) => "<th>" + id + "</th>").join("")}</tr></thead><tbody>
${tasks.map(([t, title]) => `<tr><th scope="row"><small>${t}</small> ${title}</th>` + results.map((e, i) => (e.task === t ? `<td><button data-index="${i}" aria-pressed="${i === 0}" aria-label="${e.id} · ${t} ${title} · ${e.status}" title="${e.id} · ${e.status}">${e.status === "pass" ? "✓" : "?"}</button></td>` : "")).join("") + "</tr>").join("")}
</tbody></table></div>
<aside id="readout" aria-live="polite"><span class="eyebrow"></span><h3></h3><p></p>
<a class="run" href="#">Open checkpoint ↗</a><a class="proof" href="#">View checks ↗</a>
</aside></div>
<details class="more"><summary>One workday from start to finish · ${passage.length} of ${work.length} runs passed</summary>
<p>From first launch through tomorrow’s follow-up, the same scripted route took <b>${full.totals.clicks} clicks</b>, including three test controls. Two fields were filled separately. Nine simulated waits included a download that ran during the meeting. These counts show the cost of one known route. Nobody was timed.</p>
<div class="table-box"><table class="steps"><thead><tr><th>Step</th><th>Clicks</th><th>Text entries</th><th>Simulated waits</th></tr></thead>
<tbody>${full.stages.map((r) => `<tr><th>${r.name}</th><td>${r.clicks}</td><td>${r.textEntries}</td><td>${r.scriptedWaits.length}</td></tr>`).join("")}</tbody></table></div>
<p><a href="checks/workday.json">Browser runs ↗</a> &nbsp; <a href="checks/workday.mjs">Replay script ↗</a></p></details>
<details class="more"><summary>What the checks can tell us</summary>
<p><a href="checks/return.json">18 return visits ↗</a> covered the other order of setup. A regular meeting user tried voice typing for the first time. We also switched the shared window, restored a model and checked all four privacy combinations.</p>
<p>Fictional inputs in Chromium and WebKit. The main tasks used 820 × 640 and 1360 × 920, light and dark, keyboard navigation and reduced motion. The full workday used wide Chromium and compact WebKit. A pass covers the assertions in each script. It says nothing about how easy an action was to find.</p>
<p>These prototypes share a launch review. The recording clock runs in seconds. The final transcript uses selected minutes from the full example. Playback is silent. A saved draft stays inside the browser.</p>
<p>A Mac test still needs to cover a fresh install, real permissions, Fn, cross-app insertion, live input levels, computer audio, screen capture, offline restart, VoiceOver and model speed. Listen for missing words after a second press, a mic failure and a pause.</p>
<p>Earlier runs exposed a lost saved session after resetting another design, a stale shortlist filter, overlapping controls and decorative numbers in the names of buttons. These were fixed and checked again. First impressions still need a human test.</p>
<p><a href="checks/results.json">All task results ↗</a> &nbsp; <a href="checks/gallery.mjs">Gallery checks ↗</a> &nbsp; <a href="evidence/verification.txt">Baseline log ↗</a></p></details></section>
<section><div class="eyebrow">05 &nbsp; / &nbsp; Motion studies</div><h2>Two moments to watch</h2>
<div class="films">${[
  ["voice", "postcard", "From practice to Mail"],
  ["meeting", "recording", "Pause in the call, resume in the note"],
]
  .map(
    ([clip, k, desc]) =>
      `<figure><video controls playsinline muted preload="none" aria-label="${desc}" poster="${frame("A1", k)}" src="evidence/${clip}-demo.mp4"></video><figcaption>${desc} · Browser simulation</figcaption></figure>`,
  )
  .join("")}</div>
<p>Let the controls stay put. Animate the active speaker and the new line, then stop. On pause, a failed write or a hidden window, the motion should settle. With motion off, use the same labels and still portraits.</p></section>
<section class="next"><h2>One more test</h2><p>Ask a new user to dictate a private thought while recording. Can they tell what went into the transcript, what stayed private and what the other callers could still hear?</p><a class="primary" href="guide.html">Try the 16 tasks ↗</a></section>
<footer>SilkScribe &nbsp; / &nbsp; Independent design study <a href="index.html">Back to the gallery ↑</a></footer>
</main>
<script>
const data=${JSON.stringify(results).replaceAll("<", "\\u003c")}
const box=document.getElementById('readout')
function show(i,scroll){
 const hit=data[+i]
 document.querySelectorAll('button[data-index]').forEach((b,j)=>b.setAttribute('aria-pressed',String(+b.dataset.index===+i)))
 box.querySelector('span').textContent=hit.id+' · '+hit.task+' · '+hit.status
 box.querySelector('h3').textContent=hit.title
 box.querySelector('p').textContent=hit.evidence.replace('chromium · ','')
 box.querySelector('.run').href='index.html#/'+hit.id+'/'+hit.step
 box.querySelector('.proof').href='checks/'+hit.key+'.mjs'
 if(scroll&&innerWidth<941)box.scrollIntoView({block:'nearest'})
}
show(0)
document.querySelectorAll('button[data-index]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.index,true)))
function selected(){
 const id=location.hash.slice(1)
 if(/^[ABC][123]$/.test(id)){const row=document.getElementById(id);row.open=true;requestAnimationFrame(()=>row.scrollIntoView({block:'start'}))}
}
addEventListener('hashchange',selected)
selected()
</script></body></html>`;
writeFileSync(
  "checks/results.json",
  JSON.stringify(
    {
      method:
        "Scripted browser checks with fictional inputs. No hardware verification or human timing.",
      results,
    },
    null,
    2,
  ) + "\n",
);
writeFileSync("recommendation.html", head + proof);
console.log(
  success,
  "of",
  results.length,
  "scripted tasks.",
  passage.length,
  "of",
  work.length,
  "workdays.",
);
