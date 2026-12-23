/** Night, for the little vehicles' headlights: the dark theme is on, or it is between 7 pm and 6 am. */
export function isNight(now = new Date(), theme = document.documentElement.getAttribute('data-theme')): boolean {
  return theme === 'dark' || now.getHours() >= 19 || now.getHours() < 6;
}
