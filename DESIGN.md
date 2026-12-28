# Caption the Pointer Design Direction

## Product identity

Caption the Pointer is a calm, capable academic workspace. It helps lecturers connect an explanation to the slide and pointer action that gave it context. The visual identity should feel considered and modern, with a warmer, more human character than a generic software dashboard.

## Design personality

- Calm, precise, and welcoming.
- Light-first, with forest and sage tones that feel connected to campus spaces.
- Editorial character comes from readable serif headings, not decorative graphics.
- The presentation remains the visual focus in lecture setup and the recording studio. Transcript text will receive the same reading care when that feature is built.
- Design dials: energy 2, rhythm 3, motion 1.

## Color palette

| Token | Hex | Purpose |
|---|---|---|
| Page | `#F4F7F5` | Quiet green-gray canvas behind the work |
| Surface | `#FFFFFF` | Forms, panels, and focused controls |
| Primary text | `#183A35` | Headings and essential content |
| Secondary text | `#52645F` | Supporting copy with readable contrast |
| Primary accent | `#2F6F64` | Main actions, links, focus, and selected states |
| Accent wash | `#E5F0EB` | Soft selected and informational backgrounds |
| Border | `#D7E2DC` | Dividers and control boundaries |
| Warm accent | `#8F4E3D` | Limited emphasis for secondary details |
| Recording | `#A4362E` | Active capture and stop actions |
| Success | `#286B4F` | Successful save and microphone-ready states |
| Warning | `#805B1C` | Paused and caution states |

Use the primary accent for actions and navigation state. Use warm accent and status colors only where their meaning helps the user. Do not rely on color alone to communicate status. Normal text and control labels must meet WCAG AA contrast against their background.

## Typography

- **Manrope Variable** is the interface family for navigation, forms, body copy, controls, and metadata labels. Use weights 400, 500, 600, and 700.
- **Source Serif 4 Variable** gives page and lecture headings an editorial identity. Use it for transcript reading text when transcription is implemented.
- **IBM Plex Mono** is reserved for timestamps and timing metadata.
- Serve the font files locally. Do not request fonts from a third-party host at runtime.

### Type scale

| Role | Size and line height | Weight |
|---|---:|---:|
| Page heading | 36–42px / 1.15 | Source Serif 4, 600 |
| Section heading | 24–28px / 1.25 | Source Serif 4, 600 |
| Panel heading | 18–20px / 1.35 | Manrope, 600 |
| Body copy | 16px / 1.55 | Manrope, 400 |
| Secondary copy | 14px / 1.5 | Manrope, 400 or 500 |
| Labels and metadata | 13px / 1.4 | Manrope, 500 or 600 |
| Timestamp | 13px / 1.4 | IBM Plex Mono, 500 |

Use sentence case and restrained letter spacing. Avoid shrinking ordinary labels or helper copy to make a layout fit.

## Layout and navigation

- Use a slim top bar with the product name and current workspace context.
- Keep the existing top navigation and back links. Do not add navigation links to features that have not been implemented.
- Give dashboard and form pages generous, consistent page gutters. Keep related fields and actions together.
- Make the slide canvas the largest element in the PDF viewer and recording studio.
- On narrow screens, convert the PDF thumbnail rail into a horizontal strip so the slide retains useful width.
- Let studio controls wrap into readable groups instead of compressing their labels.

## Components

### Buttons and controls

- Primary buttons use the forest teal accent with white text.
- Secondary buttons use a white surface, a clear border, and dark text.
- Quiet buttons remain text actions and gain a subtle sage hover background.
- Use an 8px corner radius and a minimum 44px target height.
- Show a 3px visible focus outline for keyboard users. Inputs have visible labels, clear borders, and the same focus treatment.

### Panels and lecture rows

- Use a white surface and a single subtle border to distinguish panels from the page canvas.
- Use shadows only for overlays such as confirmation dialogs.
- Prefer open lecture rows with separators over a grid of identical cards.
- Give empty, loading, success, and error states clear text and consistent placement.

### PDF presentation

- Use a muted sage rail and stage around the white slide. This makes the original slide stand out without framing it with heavy decoration.
- Give the current thumbnail a clear accent outline and text state.
- Keep slide controls readable and large enough for keyboard and touch use.

### Recording studio

- Keep title, recording status, timer, and stop action in a stable top toolbar.
- Group microphone selection, permission state, and consent as setup controls.
- Place recording actions beside the slide workflow and make the active state unmistakable.
- Use the recording red only for capture and stop status. Keep paused state amber and saved state green.
- Keep local storage and synchronization limitations visible where they affect user decisions.

## Accessibility and interaction

- Meet WCAG AA contrast for normal text and essential control states.
- Keep keyboard focus visible, use native controls where possible, and provide names for icon-only buttons.
- Use at least 44px targets for primary touch controls.
- Respect `prefers-reduced-motion`. Use short transitions only when they clarify hover, focus, or state changes.
- Preserve the document language, title, viewport scaling, and semantic page landmarks.

## Visual restraint

- No default gradients, glass effects, glow, decorative charts, or generic illustrations.
- Avoid nested bordered panels and unnecessary shadows.
- Use Lucide icons only when their meaning is direct. Do not use icons as decoration when text is clearer.
- Do not invent statistics, testimonials, people, or destinations for unimplemented features.

## Future transcript and student player

The transcript and original slide must remain the main reading surfaces. Keep timestamps visually distinct but secondary. The player should reserve accent color for the active transcript segment and the current slide context. Pointer movement must come from recorded events only; visual treatment must not imply events that were not captured.
