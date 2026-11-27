---
name: Policy Lab
description: A pre-claim screen that posts a claim against an energy file and reconciles it line by line.
colors:
  paper: "#EDF0F2"
  slip: "#FBFCFC"
  ledger-wash: "#F4F6F7"
  ink: "#1B2430"
  ink-raised: "#2A3644"
  ink-soft: "#46525F"
  ink-reverse-soft: "#D5DBE1"
  rule-blue: "#9DB4C8"
  rule: "#C9D0D6"
  solar: "#E0A21B"
  stamp-pass: "#23704A"
  stamp-block: "#B3261E"
  stamp-missing: "#2D55A0"
  stamp-warn: "#8A5A00"
typography:
  display:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(2.3rem, 5vw, 4.2rem)"
    fontWeight: 760
    lineHeight: 0.94
    letterSpacing: "-0.015em"
    fontVariation: "'wdth' 70"
  headline:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(1.6rem, 3.6vw, 2.9rem)"
    fontWeight: 740
    lineHeight: 1
    fontVariation: "'wdth' 74"
  figure:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(2.2rem, 4.4vw, 3.4rem)"
    fontWeight: 720
    lineHeight: 1
    fontFeature: "'tnum' 1, 'lnum' 1"
    fontVariation: "'wdth' 72"
  title:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "1.2rem"
    fontWeight: 700
    lineHeight: 1.2
    fontVariation: "'wdth' 85"
  body:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
    fontFeature: "'tnum' 1"
  body-small:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.86rem"
    fontWeight: 400
    lineHeight: 1.45
  stamp:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.78rem"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "0.08em"
    fontVariation: "'wdth' 78"
  code:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.88em"
rounded:
  sheet: "2px"
  control: "3px"
spacing:
  gutter: "clamp(16px, 4vw, 40px)"
  sheet-inset: "clamp(16px, 3vw, 28px)"
  line: "12px"
  block: "22px"
  section: "clamp(56px, 8vw, 96px)"
components:
  button-door:
    backgroundColor: "{colors.slip}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "16px 20px 17px"
  button-door-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.slip}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.slip}"
    rounded: "{rounded.control}"
    padding: "11px 18px"
  button-primary-hover:
    backgroundColor: "{colors.ink-raised}"
    textColor: "{colors.slip}"
  button-quiet:
    backgroundColor: "{colors.slip}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "11px 18px"
  button-quiet-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.slip}"
  stamp-pass:
    textColor: "{colors.stamp-pass}"
    typography: "{typography.stamp}"
    rounded: "{rounded.control}"
    padding: "3px 8px 2px"
  stamp-block:
    textColor: "{colors.stamp-block}"
    typography: "{typography.stamp}"
    rounded: "{rounded.control}"
    padding: "3px 8px 2px"
  stamp-missing:
    textColor: "{colors.stamp-missing}"
    typography: "{typography.stamp}"
    rounded: "{rounded.control}"
    padding: "3px 8px 2px"
  stamp-warning:
    textColor: "{colors.stamp-warn}"
    typography: "{typography.stamp}"
    rounded: "{rounded.control}"
    padding: "3px 8px 2px"
  ledger-sheet:
    backgroundColor: "{colors.slip}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sheet}"
  segmented-on:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.slip}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
  segmented-off:
    backgroundColor: "{colors.slip}"
    textColor: "{colors.ink}"
    padding: "6px 12px"
  nav-tab:
    textColor: "{colors.ink-soft}"
    padding: "8px 10px 6px"
  nav-tab-active:
    textColor: "{colors.ink}"
    padding: "8px 10px 6px"
---

# Design System: Policy Lab

## Overview

**Creative North Star: "The Reconciliation Ledger"**

Policy Lab is set as an account book. A claim is posted against an energy file on a whiter sheet laid over cool ledger paper, the sheet is ruled in pale blue, and every check comes back as a rubber stamp in one of four inks. Dark ink carries the structure; red ink appears only where something does not balance; solar amber appears only where generation data is drawn. The page earns attention through real figures set large in fixed decimals, not through decoration.

Density is that of a working document: ruled rows, columns divided by hairlines, totals closed with a double rule. Headings are one condensed sans, the same family as the body, narrowed by its width axis rather than swapped for a display face. The interface is flat paper except for the one sheet that holds the live posting, which lifts slightly off the desk.

The public site is four pages: the #lab overview, the #check landing, and two reading pages, #research and #build. The overview and the check landing carry the lifted ledger sheet. The reading pages set prose and ruled lists on bare paper. Earlier tools sit behind #archive; they inherit the tokens through a colour remap but have not been redrawn. See Do's and Don'ts for that boundary.

**Key Characteristics:**
- Cool paper ground, whiter ruled sheets, dark ink for structure.
- Four stamp inks for results, each always paired with its word.
- One variable sans (Archivo) across every role, condensed for headings and figures; tabular numerals everywhere.
- Double rules close totals and section heads; pale blue hairlines separate rows.
- Corners almost square (2px to 3px); hover inverts to ink rather than glowing.

## Colors

A cool, low-chroma paper-and-ink palette with four saturated stamp inks and one warm data colour.

### Primary
- **Ledger Ink** (ink): text, rules that close a total, the claim bar on the scale, primary buttons, the active tab underline, the selected segment. The structural colour of the whole system.
- **Raised Ink** (ink-raised): hover state of filled ink buttons and the primary path row only.

### Secondary
- **Solar Amber** (solar): the hourly generation bars, and nothing else as a fill. It also tints the warning stamp wash (10%) and text selection (35%).

### Tertiary (stamp inks)
- **Stamp Green** (stamp-pass): passed lines and pass badges.
- **Red Ink** (stamp-block): blocked lines, the over-claim segment of the scale, struck-through figures and their corrections.
- **Missing Blue** (stamp-missing): missing-evidence stamps, and the focus ring site-wide.
- **Warn Brown** (stamp-warn): warning stamps on the deeper routes.

### Neutral
- **Ledger Paper** (paper): page background.
- **Sheet White** (slip): ruled sheets, tables, doors, quiet buttons, inactive segments.
- **Ledger Wash** (ledger-wash): row hover on sheets and the closing row of the study table.
- **Soft Ink** (ink-soft): secondary text, column heads, captions, axis labels. Holds at least 7:1 on paper and slip.
- **Reverse Soft Ink** (ink-reverse-soft): secondary text inside ink-filled rows and on door hover.
- **Pale Blue Rule** (rule-blue): row hairlines, column dividers, chart grid, link underlines at rest, scale ticks; at 22% to 35% alpha it is the unfilled scale track and study bars.
- **Grey Rule** (rule): outer border of sheets and tables.

### Named Rules
**The Red Ink Rule.** Red ink marks only what does not balance: a blocked check, a claim beyond the file, a struck figure. It is never decoration or emphasis.

**The Amber Is Data Rule.** Solar amber fills only plotted generation. It never fills a button, a heading or a brand mark on the redesigned surfaces.

**The Word Carries It Rule.** Every stamp colour is paired with its word (PASSED, BLOCKED, MISSING, NOT READY). Colour repeats the result; it never carries it alone.

## Typography

**Display Font:** Archivo variable (weight 100 to 900, width 62% to 125%), with Helvetica Neue, Arial
**Body Font:** Archivo, same file
**Label/Mono Font:** JetBrains Mono for hashes and code only

**Character:** One sans doing every job, narrowed by its width axis for headings and figures so the page reads like a printed register rather than a marketing page. Numerals are tabular throughout (set on body), so columns of kWh align without a monospace.

### Hierarchy
- **Display** (760, clamp 2.3rem to 4.2rem, line-height 0.94 to 0.96, width 70%, -0.015em): the one page question at the top of #lab and #check. Balanced wrap.
- **Headline** (720 to 740, clamp 1.5rem to 2.9rem, line-height 1 to 1.02, width 74% to 78%): section heads (the study, five questions, controlled cases).
- **Figure** (720, clamp 2.2rem to 3.4rem, line-height 1, width 72%, tabular lining numerals): posted kWh figures, always to two decimals, unit set at 1rem in soft ink.
- **Title** (700, 1.1rem to 1.4rem, width 82% to 85%): sheet heads, door and path names, limits and take-away heads.
- **Body** (400, 1rem to 1.125rem, line-height 1.55 to 1.6, 52ch to 66ch): explanatory prose, soft ink.
- **Body small** (400, 0.86rem to 0.95rem, line-height 1.45): reconciliation line explanations, captions, column heads (600 to 650).
- **Stamp** (800, 0.72rem to 0.78rem, width 78%, 0.08em, uppercase): result stamps and status badges. Large stamp 1.25rem.

### Named Rules
**The One Family Rule.** Hierarchy comes from Archivo's weight and width axes, never from a second display face. JetBrains Mono is for hashes and code, not for figures.

**The Fixed Decimals Rule.** Energy quantities are shown in tabular numerals with fixed decimal places so they align like a meter register.

**The Uppercase Belongs To Stamps Rule.** Uppercase letterspaced text is the stamp's voice. Headings and labels stay in sentence case.

## Layout

Content sits in a 1240px column with fluid gutters (clamp 16px to 40px). Openings are two-column grids: the question left (about 1.5fr) and the actions right (about 1fr), bottom-aligned on #lab. The ledger sheet spans the full column and splits 7:5 into a posting column (chart, figures, claim scale, paperwork) and a reconciliation column (five lines, overall stamp). Section heads below the fold pair a heading column with a ruled table or list (1fr : 1.4fr).

Rhythm is row-based: lines pad about 12px top and bottom, blocks inside a sheet separate by about 22px, sections by clamp 56px to 112px with a double or single ink rule on top. At 900px every two-column grid collapses to one and the reconciliation column moves below the posting, its left hairline replaced by a double rule on top. At 560px tables tighten, study bars drop under their figures, and segmented controls go full width.

## Elevation & Depth

Flat paper with one lifted sheet. Depth is carried by tone (whiter sheet on cooler paper) and by rules. The ledger sheet on #lab and the paths sheet on #check carry a soft desk shadow; the claim scale's thumb carries a small one. Nothing else casts a shadow, and panels inside the controlled-cases sheet explicitly drop theirs.

### Shadow Vocabulary
- **Sheet on desk** (`box-shadow: 0 1px 1px rgba(27, 36, 48, 0.05), 0 18px 40px -24px rgba(27, 36, 48, 0.35)`): the one sheet per page that holds the live posting or the ways in.
- **Draggable thumb** (`box-shadow: 0 2px 6px rgba(27, 36, 48, 0.25)`): the claim scale handle, so it reads as a physical slider.

### Named Rules
**The One Sheet Rule.** A page lifts one sheet off the desk. Tables, lists and panels below it stay flat and are separated by rules.

## Shapes

Corners are nearly square: 2px on sheets, slider thumbs and selects; 3px on buttons, doors, segmented controls and stamps. Borders are the form language: 1px grey rule around sheets and tables, 1px pale blue between rows and columns, 1px ink around interactive controls, 2px currentColor around every stamp, large or small, and a 3px double ink rule under every total, every sheet head and every major section.

Stamps sit level. Rotation read as clip-art in review and is not used: the word and the ink carry the result.

## Reading pages

#research and #build are Read-mode pages. A display question heads each page beside a short lead paragraph. Sections are then ruled with a 3px double ink rule: a headline column (1fr) beside a body column (1.4fr), collapsing to one column at 900px. Entries are ruled lists on sheet white: title, one line of explanation, and an underlined action on the right. Commands sit in ink blocks set in JetBrains Mono, which are keyboard-focusable when they scroll. Study files are served with the site from `research/`, so links never depend on repository access.

## Components

### Buttons
Ink outlines that fill on hover, like a rubber stamp pressed.
- **Shape:** near-square (3px).
- **Primary:** ink fill, sheet-white text, 11px 18px, weight 600; hover lifts to raised ink.
- **Quiet:** sheet-white with 1px ink border; hover inverts to ink fill.
- **Door:** full-width two-line button (title 1.3rem at width 82%, description 0.95rem in soft ink), 1px ink border on sheet white; hover inverts to ink with reverse-soft description. The two doors on #lab are equal in weight.
- **Focus:** 2px missing-blue outline, 2px offset, site-wide.
- **Motion:** background and colour over 160ms on cubic-bezier(0.16, 1, 0.3, 1); off under reduced motion.

### Stamps (result marks)
- **Style:** uppercase stamp type, 2px currentColor border, 3px radius, a 6% wash of the same ink (10% amber for warning), level, never rotated.
- **Variants:** passed (green), blocked (red), missing (blue), warning (brown); large overall stamp for the sheet verdict. Status badges across the app use the same stamp form at 0.72rem.

### Ledger Sheet
- **Corner Style:** 2px.
- **Background:** sheet white on paper, 1px grey rule outline, desk shadow.
- **Head:** title left, source line right, closed by a double ink rule.
- **Internal Padding:** clamp 16px to 28px horizontally, 22px vertically.

### Posted Figures and Claim Scale
Two ruled columns (claimed, in the file) of large figures over a double rule; an over-claim strikes the claimed figure in 3px red and writes the correction beside it. Below, a 12px scale track in pale-blue tint with blue ticks: ink fill up to the claim, red beyond the file, a 2px ink mark where the file total sits. The handle is a 16px by 32px sheet-white slab with a 2px ink border. Focus rings the whole track in missing blue.

### Reconciliation Lines
A list closed above and below by double ink rules. Each line: check name (650) left, stamp right, a soft-ink explanation under it, pale blue hairline beneath. A blocked line turns its name and explanation red. The total row carries the large stamp and the reference.

### Inputs / Fields
- **Segmented control:** 1px ink outline, 3px radius, ink dividers; selected segment ink-filled. Focus is an inset missing-blue outline.
- **Checkbox:** 18px, ink accent colour.
- **Range (controlled cases):** 8px track with ink fill over pale-blue tint, 14px by 24px sheet-white thumb with 2px ink border.
- **Select:** sheet white with a 1px ink border and an ink chevron; hover washes to ledger wash. A blue-grey filled select read as disabled in review and is no longer used. The visual check fails any select the browser still draws itself.

### Navigation
Header on 94% paper with a 1px ink rule beneath. Wordmark in Archivo 800 at width 72%. Tabs are text in soft ink with a 2px transparent underline; hover shows a pale blue underline; active is ink, weight 650, with a 2px ink underline. Four tabs: Overview, Check a file, Research, Build on it. Earlier tools are reached from #archive, linked in the footer and from the controlled cases. Secondary links are underlined in pale blue, darkening to ink on hover.

### Ruled Tables and Lists
Sheet white, 1px grey outline, pale blue row hairlines, column heads at 0.85rem in soft ink over a 2px ink rule. Study figures right-aligned in a 5.2ch tabular column beside an 8px bar (ink for the record, soft ink for the file alone). Ways-in rows on #check are one ruled sheet; the primary row is ink-filled.

## Do's and Don'ts

### Do:
- **Do** close every total, sheet head and major section with a 3px double ink rule, and separate ordinary rows with a 1px pale blue hairline.
- **Do** set every energy quantity in tabular numerals with fixed decimals, units smaller and in soft ink.
- **Do** report results as stamps carrying their word, in the ink that matches the result.
- **Do** narrow headings with Archivo's width axis (70% to 85%) rather than introducing another face.
- **Do** use hover inversion to ink for buttons and doors, and missing blue for every focus ring.
- **Do** give both audiences an equal-weight path wherever the page offers a choice of doors.

### Don't:
- **Don't** fill anything but plotted generation with solar amber on new surfaces.
- **Don't** use red ink for emphasis, branding or anything that balances.
- **Don't** signal a result by colour alone.
- **Don't** lift more than one sheet per page; tables and panels stay flat.
- **Don't** round corners beyond 3px or reintroduce pill badges; result marks are stamps.
- **Don't** set figures in JetBrains Mono; it is for hashes and code.
- **Don't** treat the Investigate, Research, Field Use, Programme, full-analysis and workbench routes as references for this system: they carry the tokens by remap but still show pre-redesign patterns (light oversized headings, small labels above headings, amber-tinted buttons, 8px-radius 12px link buttons, a grey default slider on Investigate). Redraw them to this file rather than copying them.
