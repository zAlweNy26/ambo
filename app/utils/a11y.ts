type Translate = (key: string, params?: Record<string, string | number>) => string

// A filled cell keeps its number as the name; a blank cell gets a spoken label
export function cellLabel(value: number, t: Translate) {
  return value === 0
    ? t('cards.emptyCell')
    : String(value)
}

// One short sentence for the polite live region each time a number is drawn
export function drawAnnouncement(number: number, t: Translate) {
  return t('board.drawnAnnouncement', { n: number })
}
