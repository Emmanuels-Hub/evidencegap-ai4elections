# Premium redesign: design brief (milestone R1)

Status: plan only, written 2026-11-28 before any new design code. It will be revised once the organisers' judging criteria have been read.

## What judges will see
Judging weights published in the organisers' general rules: functionality and innovation 25%, electoral relevance and usefulness 20%, cybersecurity/privacy/responsible AI 20%, inclusion and multilingual 15%, scalability and feasibility 15%, demonstration and documentation 5%. A 3-minute video and a running prototype are the first impression, so the interface must read as a finished product in the first ten seconds, in a language the viewer chooses, without hiding the safety limits (those score under the 20% bucket).

## Subject and audience
Subject: election observation evidence in Nigeria. Audience: coordinators and reviewers at a desk (large screen, long sessions), observers on phones with weak networks, and judges watching a recording. Primary job: tell at a glance what the reports support, what is missing, and what needs a person.

## Design idea: "the tally room"
The product is a tally sheet made visible. Source text is typeset like a document (serif, paper tone, ruled edge) and everything the system says is clean sans-serif. The memorable element is **the tally field**: the expected list shown as a field of cells that fill in as people confirm reports, with unknown cells staying open (hatched), never red. In R1 it becomes a **Nigeria state tile map** (a cartogram of the 36 states and FCT, one equal tile each, so no geography implies size or partisanship) showing coverage per state with small-number suppression. Everything else stays quiet so this one thing carries the identity.

## Plan (tokens)
- **Colour** (no party colours; no warm cream plus terracotta; no black plus acid green):
  - Ink `#0B1620` (navigation, headings on light)
  - Paper `#FBFAF7` (source documents only)
  - Canvas `#EEF2F5` (page)
  - Tally blue `#2F43D9` (confirmed, primary actions)
  - Open amber `#B26A00` on `#FFF1D6` (unknown / needs a person)
  - Signal red `#B3261E` on `#FDE7E5` (conflicts and warnings only, never for "missing")
  - Support green `#1E6B52` on `#DFF3EA`
  All pairs are checked by `tests/unit/contrast.test.ts`.
- **Type:** Instrument Sans (interface) and Source Serif 4 (source text), already self-hosted. Add a tabular figure style for numbers. Type scale 12/14/16/20/28/44, headings tight, body 1.55.
- **Layout:** a narrow left rail (icons with labels on wide screens, a bottom tab bar on phones), a page header with the one number that matters, and a two-column work area on desktop (list on the left, detail and evidence on the right) so a reviewer never loses their place. Cards only where something is a separate object (a claim, a report); sections elsewhere use spacing and rules, not boxes.
- **Motion** (one orchestrated moment plus responses to actions): the tally field fills in once on first load of Coverage; a confirm action plays a short check animation; skeletons while loading; page transitions are a quick fade. **Lottie** for four small illustrations (confirm check, loading pulse, empty state, offline), authored as small JSON files and loaded on demand. Everything respects reduced motion and no animation carries meaning alone.
- **Icons:** one line-icon set (Lucide, already used) at two sizes; icons support text and never replace it.

## Review of the plan against the brief
- It avoids the common defaults: not cream and clay, not near-black with one acid accent, not a newspaper layout, not identical rounded cards with the same shadow, not tracked all-caps eyebrows above every heading.
- Where it risks being generic: the SaaS dashboard shell. Fix: the tally field and state map carry the identity, the rail replaces the heavy sidebar, and cards are used only for real objects.
- Colour risk: a Nigeria green/white/green palette would be a natural choice but is close to party branding, which conflicts with the nonpartisan rule, so it is deliberately avoided.
- Accessibility floor: 44 px targets, visible focus, 4.5:1 text contrast, works at 390 px and 1440 px, reduced motion honoured, translations never hidden behind animation.

## Not decided yet
Azure: the organisers say Azure is the provisioned cloud and that judges will expect a deployed demo with the Azure services documented. Whether Firebase may remain depends on the official technical guidelines, which have not been published. The redesign does not depend on this.
