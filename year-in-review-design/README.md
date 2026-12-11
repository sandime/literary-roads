# Year in Review: design reference

Open `index.html` in a browser to see all 14 cards. Sample data only.

## Tokens
- Background: #0d1124 with a soft cyan glow from the lower left: radial-gradient(ellipse at 20% 90%, rgba(77,227,218,.16), transparent 60%)
- Cyan #4DE3DA, pink #F03A8E, orange #F58128, cream #F5EBD6, muted text #c8d8d8
- Fonts: Bungee for labels and numbers, Special Elite for body text (Google Fonts)
- Card size: 390 x 740, padding 22px 28px 32px, 20px gap between blocks
- Progress: a row of thin segments (4px high, 3px gap) at the top. Lit segments are cyan with a glow. Show only the cards actually present.
- Labels: Bungee 13px (11px inside boxes), letter-spacing .06em, uppercase
- Big numbers: Bungee 96-132px, tinted cyan, pink or orange with a soft text-shadow glow
- Boxes: 2px solid border in cyan, orange, pink or cream, radius 12px, padding 12-16px
- Buttons: Bungee 14px, radius 10px. Primary is a cyan fill with dark text. Secondary is a 2px cream outline.

## Rules
- Inline SVG only. No emojis. Sentence case. Spell out one through nine in sentences.
- Skip a card when it has no data. Cap the names shown on a card, then "+N more".
- The data names and numbers in the cards are placeholders. Use real data from the data layer.
