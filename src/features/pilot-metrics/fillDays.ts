/** CORECROW lists only days with sign-ups; a time axis needs the empty days too (as 0), or gaps read as continuity. */
export function fillDays(rows: Array<{ date: string; count: number }>, until: string, days = 60) {
  const counts = new Map(rows.map((row) => [row.date, row.count]));
  const end = Date.parse(`${until.slice(0, 10)}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(end - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { date, count: counts.get(date) ?? 0 };
  });
}
