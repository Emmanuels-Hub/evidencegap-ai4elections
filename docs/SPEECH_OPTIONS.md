# Read-aloud (text to speech) for Nigerian languages

Written 2026-12-01. Goal: people who read less easily can listen to the interface and to reports, in Nigerian Pidgin, Hausa, Yorùbá and Igbo. This page says what is built, what was found about the options, and what only the team can decide.

## Built and tested: voices already on the person's device
- A **Listen** button appears next to the one-sentence purpose of each screen, the welcome guide, every help tip, every glossary entry on the Help page, and a report's text.
- It uses the browser's speech engine with **only voices that run on the device**. Network voices (which many browsers list, and which send the text to a company's servers) are never chosen, so reading a report aloud does not send it anywhere.
- A language shows a button only if the device has a voice for it. **Pidgin has no voice of its own**, so it is read with a Nigerian English voice and the button says "approximate voice" (words understandable, accent not matching). If a language has no suitable local voice, no button appears and the Help page shows, per language, what the device has and why.
- Tested with a stubbed speech engine (a local Hausa voice, a local Nigerian English voice, and a network Yorùbá voice that must be ignored): the right voice and language are used, Pidgin is labelled approximate, Yorùbá gets no button, and Help tells the truth. `tests/unit/tts-voices.test.ts` (6 tests) and one browser test.
- **Not tested on a real phone or a real Nigerian-language voice.** How many devices actually have Hausa, Yorùbá or Igbo voices is unknown; many probably do not, in which case people will see approximate or no read-aloud.

## Options for real Nigerian-language voices (found by web search, not tried)
| Option | What was found | Concerns |
|---|---|---|
| **Spitch** (Nigerian speech company) | Reported to offer text-to-speech in Yorùbá, Hausa, Igbo and Nigerian English, as a paid pay-as-you-go API ([Connecting Africa](https://www.connectingafrica.com/ai/cencori-spitch-build-speech-ai-models-for-african-languages), [TechCabal](https://techcabal.com/2025/07/17/african-ai-startups/)) | Only secondhand sources found; official documentation and voice list not checked; costs money; text would go to a third party |
| **Azure AI Speech** | **Checked on Microsoft's official language-support page, 2026-12-01:** the only Nigerian text-to-speech voices are English (Nigeria), `en-NG-EzinneNeural` (female) and `en-NG-AbeoNeural` (male). Hausa (`ha-NG`), Igbo (`ig-NG`) and Yorùbá (`yo-NG`) are listed for **speech-to-text only**, with no voice ([Microsoft language support](https://learn.microsoft.com/azure/ai-services/speech-service/language-support)) | Cannot voice Hausa, Yorùbá or Igbo. Needs an Azure Speech resource key and region (credits form) |
| **Meta MMS voices** (open models) | Models exist for Yorùbá and Hausa on Hugging Face under a **non-commercial** licence (CC-BY-NC 4.0); a source says no separate Igbo TTS checkpoint exists ([model page](https://huggingface.co/facebook/mms-tts-yor)) | Licence blocks commercial use; needs a Python and GPU or slow CPU setup; Igbo unconfirmed; quality unknown |
| **Community Nigerian multi-language voices** on Hugging Face (for example [NG-Multi-lang](https://huggingface.co/yusasif/NG-Multi-lang)) | Claims English (Nigerian accent), Yorùbá, Hausa and Igbo | Licence, quality and provenance unchecked |
| **Other commercial services** (for example ElevenLabs lists Hausa, Yorùbá and Igbo text-to-speech pages) | Exist | Paid; text goes to a third party; quality for these languages unverified |

## Decisions that are the team's (and why they matter)
1. **Never send report text to a cloud voice.** Reports can name people. If a cloud service is used at all, it should only voice **fixed interface sentences**, pre-generated once and shipped as audio files. That keeps personal data out, works offline and on weak connections, and costs a fixed small amount.
2. **Do not voice text nobody has checked.** The four Nigerian-language translations are AI drafts. Turning them into confident-sounding audio would make errors and mispronunciations more persuasive. Generate audio only for strings a native speaker has approved, and have a native speaker approve the voice too.
3. **Pick a service and accept its terms:** cost, licence (non-commercial models are a problem beyond the hackathon), where the text is processed, and whether it satisfies the organisers' Azure expectation.
4. **Test with real listeners** on the phones observers actually use, including people with low literacy.

## Built (R9b): recorded English and Pidgin clips with Azure AI Speech, nothing recorded yet
- `scripts/generate-speech.mjs` (`npm run speech-audio`) records fixed interface sentences **at build time** with Azure AI Speech and stores them under `apps/web/public/audio/` with a `manifest.json`. No runtime call to Azure; report text is never voiced this way.
- Only sentences listed in `fixtures/speech/approved.json` are considered. Each entry names the reviewer, the date and a fingerprint of the exact text, so editing a sentence cancels its approval. The list is **empty**, so a default run records nothing.
- Only English and Pidgin can be recorded (Pidgin with the Nigerian English voice, still labelled approximate). Hausa, Yorùbá and Igbo are refused with a reason because Azure has no voice for them.
- The key is read from `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` in the environment (build time only, never in the functions or the browser) and can only be sent to `https://<region>.tts.speech.microsoft.com`. The default run is a dry run; `--write` is required to send anything.
- In the browser, **Listen** plays the recorded clip when the manifest has one for that exact sentence and language, even if the device has no voice; otherwise it falls back to the device voice, and shows no button if there is neither.
- Tested: 9 unit tests with a fake Azure server (approval gates, refusal for ha/yo/ig, changed-text refusal, SSML escaping, region guard, key only in the key header, manifest, tiny-audio refusal) and one browser test with a routed manifest and a stubbed `Audio`. **Never run against real Azure; no clip has been recorded or listened to.**

## What is still needed from the team
1. A native or fluent reviewer to approve specific sentences (add entries to `fixtures/speech/approved.json`) and to listen to the Nigerian English voice.
2. An Azure Speech resource key and region.
3. A decision for Hausa, Yorùbá and Igbo voices: another service (for example Spitch, after checking its terms), device voices only (current behaviour), or none.
4. Speech-to-text (Azure supports `ha-NG`, `ig-NG`, `yo-NG`) would allow voice reporting, but an observer's recording is personal data; not built, needs a privacy and consent decision.
