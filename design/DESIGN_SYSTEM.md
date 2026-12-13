# EvidenceGap visual system
## Direction
Calm editorial workspace for analysts: deep navy navigation, warm off-white canvas, white evidence cards,
teal actions, amber uncertainty. Avoid election-party colours, flags, sensational alerts or generic AI glow.
Use system sans-serif, tabular numerals for metrics and monospace only for technical identifiers.

## Tokens
Use tokens.json as source of truth. Body 16px/1.5; labels 12–14px; page titles 28–32px.
Spacing 4/8/12/16/24/32/48; card radius 12px; subtle 1px borders, restrained shadows.
Sidebar 224px desktop, collapsible under 900px. Main max-width 1440px. Content grid 12 columns,
gap 24px. Review view 40% claim/controls and 60% evidence; stack on narrow screens.

## Components
AppShell, ProjectSwitcher, EnvironmentBadge, PageHeader, MetricCard, FilterBar, EvidenceTable,
StatusBadge, SourceExcerpt, ClaimCard, CoverageGrid, AssessmentPanel, ReviewDecisionForm,
VerificationTask, Timeline, UploadDropzone, EmptyState, ErrorPanel, Skeleton and Toast.
Table rows open a detail view using a link, not a click-only div. Icons must have text or accessible labels.
Use text badges: Supported by submitted evidence / Conflicting evidence / Insufficient evidence /
Outside scope / Needs review / Reviewed / Stale. Do not show a percentage truth meter.

## Interaction
Primary action one per section. Confirmation only for consequential deletion or membership changes.
Show reviewer identity/time after decision. Do not animate changing assessment labels without announcing
the new state. Source excerpts are selectable and show revision/page. Copy citation button includes context.
Forms have persistent labels, inline errors and focus on first invalid field. Disabled controls explain why.

## Accessibility
Target WCAG 2.2 AA, verify contrast rather than assuming tokens pass in every combination. Use dark text
on light status fills. Visible 3px focus ring; 44px primary touch targets; reduced-motion preference;
aria-live for jobs and status updates; meaningful heading hierarchy and skip link. Mobile tables scroll
inside labelled regions while main page remains free of horizontal overflow.
