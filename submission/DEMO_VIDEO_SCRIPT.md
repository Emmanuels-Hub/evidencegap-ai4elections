# Three-minute demo video: script

Record the screen at 1280×800 after `npm run demo`. Speak plainly. Say "synthetic data" at the start and "mock" whenever the AI provider is shown. Total about 3:00.

| Time | Show | Say |
|---|---|---|
| 0:00 | Sign-in page, then sign in as `reviewer@demo.test` | "EvidenceGap helps a reviewer see what election observation reports actually support, and what is missing. Everything here is synthetic. The AI shown is a simple mock unless I say otherwise." |
| 0:15 | Coverage: "28 of 40" and the tile grid | "28 of 40 expected reports arrived. The hatched squares are places we expected to hear from. They are unknown, not proof that anything went wrong." Click the "?" next to Coverage. |
| 0:35 | Evidence → open one report | "Every report is kept exactly as sent, with a fingerprint. The computer proposes claims; nothing counts until a person confirms." Confirm one claim. |
| 0:55 | Triage | "The AI suggests a category and how serious it is. A reviewer confirms, changes or rejects. It never acts on its own. Small counts are hidden so a few people cannot be singled out." Confirm one suggestion. |
| 1:15 | Conclusions: type "Reports for PU-001 to PU-028 state opening at 08:30. The election was free and fair." Check it | "The first sentence is supported by 28 reports. The second is refused as out of scope. We never say an election was free, fair or fraudulent." |
| 1:45 | Evidence → submit a report containing "Chief Adebayo" and a phone number, then show the Triage warning | "If a report seems to name a person, we warn before it can be shared. Phone numbers and emails are removed before text goes to any outside AI." |
| 2:05 | Language menu → Naijá (Pidgin), then Hausa; point at the draft notice | "The interface is available in Nigerian Pidgin, Hausa, Yorùbá and Igbo. These are AI-written drafts. A native speaker has not checked them yet, and the screen says so." |
| 2:25 | Phone-width window (390 px): contributor view, "?" tip, switch network off and submit | "On a phone, a reporter uses a made-up label. If there is no network, the report is saved on the device and sent once when it returns." |
| 2:45 | Admin → a report → Delete permanently | "An admin can delete a report for good, including copies. Only a minimal record stays so a backup cannot bring it back." |
| 2:55 | Title card | "Prototype only. Not approved for real elections. Limits are in the repository." |

Before recording: `npm run demo`; `node scripts/seed-demo.mjs` is run for you. For the offline step use the browser's developer tools "Offline" setting. Do not show `apps/functions/.env.local` or any key.
