// Records approved interface sentences with Azure AI Speech and writes them under apps/web/public/audio/.
// Usage: npm run speech-audio                (dry run: shows what WOULD be recorded and why anything is refused; sends nothing)
//        npm run speech-audio -- --write      (needs AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in the environment)
// Only sentences listed in fixtures/speech/approved.json are considered. Never put report text here.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { planAudio, recordClips } from "../apps/web/src/audioPlan.ts";
import { translate } from "../apps/web/src/i18n/core.ts";

const write = process.argv.includes("--write");
const approvals = JSON.parse(readFileSync(new URL("../fixtures/speech/approved.json", import.meta.url), "utf8")).approved ?? [];
const plan = planAudio(approvals, (lang, key) => { const t = translate(lang, key); return t === key ? null : t; });

console.log(`${approvals.length} approval(s): ${plan.clips.length} sentence(s) can be recorded (${plan.characters} characters), ${plan.refused.length} refused.`);
for (const r of plan.refused) console.log(`  refused ${r.lang}:${r.key}: ${r.reason}`);
for (const c of plan.clips) console.log(`  would record ${c.lang}:${c.key} with ${c.voice}`);
if (!write) { console.log("Dry run only: nothing was sent. Add --write (with the Azure key and region in the environment) to record."); process.exit(0); }
if (plan.clips.length === 0) { console.log("Nothing approved to record."); process.exit(0); }

const out = new URL("../apps/web/public/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const manifest = await recordClips(plan, { key: process.env.AZURE_SPEECH_KEY ?? "", region: process.env.AZURE_SPEECH_REGION ?? "" }, async (path, bytes) => {
  mkdirSync(dirname(out + path), { recursive: true });
  writeFileSync(out + path, bytes);
});
mkdirSync(out + "audio", { recursive: true });
writeFileSync(out + "audio/manifest.json", JSON.stringify(manifest, null, 2));
console.log(`Recorded ${Object.keys(manifest.entries).length} clip(s) and wrote apps/web/public/audio/manifest.json`);
