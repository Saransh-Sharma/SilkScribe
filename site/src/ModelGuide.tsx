import { ArrowUpRight, ChevronDown } from "lucide-react";
import { links, macVersion } from "./content";
import "./model-guide.css";

const choices = [
  {
    task: "Hindi and English in one call",
    model: "Trelis",
    detail: "For English notes, try Trelis with local translation. Maya is a good second choice in a noisy room. Flex is the smaller download.",
    result: "On 11 mixed-language clips and seven noisy copies, 308 of 416 English terms matched after translation with Trelis. Matching a word can’t verify a promise or a deadline.",
  },
  {
    task: "Voice typing around other voices",
    model: "Parakeet v3",
    detail: "Use a close microphone. Keep the bundled Silero detector. If the room is quiet and you can check the result, try Whisper Turbo.",
    result: "In one 115-second café, office and TV replay through the Mac speakers, Parakeet made 119 word edits against 205 reference words. The app held back 123 words from a separate background-only replay. Whispers can still go missing.",
  },
  {
    task: "English meeting transcripts",
    model: "Parakeet v3",
    detail: "For detailed word timing, choose Qwen3 ASR and install its aligner. Voice typing supplies the live preview. The meeting engine creates the final transcript.",
    result: "For quick notes, use Qwen3.5 2B. Choose 9B for a detailed follow-up with owners and dates. Check the source before sharing.",
  },
  {
    task: "Who said what?",
    model: "Nemotron 3 Fast128",
    detail: "Use separate audio sources when possible. In the 1.6 candidate, Offline is another speaker model and you can inspect the timing behind a suggested name.",
    result: "Across 16 AMI meetings, Fast128 had 9.53% speaker-time error on headset mixes and 11.56% on distant audio. This measures separation of voices. It doesn’t check anyone’s name.",
  },
];

export function ModelGuide(){
  return <section className="model-guide wrap section" id="models" aria-labelledby="models-heading">
    <header>
      <div className="label">Local models · Mac</div>
      <h2 id="models-heading">What do you <em>hear?</em></h2>
      <p>Choose for the room and the language. These findings come from one M4 Pro with 48 GB of memory.</p>
      <a className="text-link" href={links.models}>Read the test methods <ArrowUpRight size={16} aria-hidden/></a>
    </header>
    <div className="model-choices">
      {choices.map(({task,model,detail,result},index)=><details key={task} open={index===0}>
        <summary>
          <span>{task}<strong>{model}</strong></span>
          <ChevronDown size={19} aria-hidden/>
        </summary>
        <p>{detail}</p>
        <p>{result}</p>
      </details>)}
      <aside>
        <strong>1.6 candidate</strong>
        <p>Automatic backups and saving a selected slide on your Mac are in testing. The public download is still {macVersion}. Only the voice typing replay above used the app’s microphone. The meeting scores come from recorded files.</p>
      </aside>
    </div>
  </section>;
}
