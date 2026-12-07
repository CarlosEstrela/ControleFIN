export function invoiceCycle(card: { closingDay: number; dueDay: number }, year: number, month: number) {
  const monthIndex = month - 1;
  const closeInMonth = (yearValue: number, monthValue: number) => {
    const lastDay = new Date(Date.UTC(yearValue, monthValue + 1, 0)).getUTCDate();
    return new Date(Date.UTC(yearValue, monthValue, Math.min(card.closingDay, lastDay)));
  };
  const periodEnd = closeInMonth(year, monthIndex);
  const previousClose = closeInMonth(year, monthIndex - 1);
  const periodStart = new Date(previousClose);
  periodStart.setUTCDate(periodStart.getUTCDate() + 1);

  let dueDate = new Date(Date.UTC(year, monthIndex, 1));
  for (let offset = 0; offset < 3; offset += 1) {
    const candidate = new Date(Date.UTC(year, monthIndex + offset, 1));
    const lastDay = new Date(Date.UTC(candidate.getUTCFullYear(), candidate.getUTCMonth() + 1, 0)).getUTCDate();
    candidate.setUTCDate(Math.min(card.dueDay, lastDay));
    if (candidate > periodEnd) {
      dueDate = candidate;
      break;
    }
  }
  return { periodStart, periodEnd, dueDate };
}

export function isValidCardId(cardId: string) {
  return /^[a-f\d]{24}$/i.test(cardId);
}
