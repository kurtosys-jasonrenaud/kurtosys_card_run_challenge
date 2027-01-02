/** Site name and colours (Kurtosys brand palette). Change them here only. */
export const theme = {
  siteName: "Card Run",
  colours: {
    blue: "#0342E4", // Kurtosys Blue: buttons, links, card back
    night: "#071935", // Night Blue: text, top bar, today band
    green: "#31FF9C", // Highlight Green: accents on Night Blue only, done cells
    cloud: "#D9E3FB", // Cloud Blue: light fills
    white: "#FFFFFF",
    error: "#FF0000", // approved error colour, used for borders and marks
    muted: "#3E4C66", // Night Blue tint for secondary text (AA on white)
    line: "#C9D4EE", // Cloud Blue, a step darker, for dividers only
    field: "#6B7A99", // Night Blue tint for field and choice outlines (3:1 or more on white and Cloud Blue)
    cardRed: "#D7192D", // red suits on the card faces only
  },
} as const;

export function applyTheme() {
  document.title = theme.siteName;
  for (const [name, value] of Object.entries(theme.colours)) {
    document.documentElement.style.setProperty(`--${name}`, value);
  }
}
