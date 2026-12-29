const DAY = 24 * 60 * 60 * 1000;

/** Monday of the week as a day number, so that neighbouring weeks are 7 apart. */
const mondayOf = (date) => {
  const days = Date.parse(date) / DAY;
  return days - ((new Date(date).getUTCDay() + 6) % 7);
};

/**
 * Weeks in a row in which every assigned workout was done. A week without
 * workouts neither helps nor hurts, and the current week can't break the run
 * before it is over.
 */
export function streaks(assignments, today) {
  const weeks = new Map();
  for (const { date, status } of assignments) {
    const week = mondayOf(date);
    weeks.set(week, (weeks.get(week) ?? true) && status === 'done');
  }
  const thisWeek = mondayOf(today);
  let current = 0;
  let best = 0;
  for (const week of [...weeks.keys()].sort((a, b) => a - b)) {
    if (week > thisWeek) break;
    if (weeks.get(week)) current += 1;
    else if (week < thisWeek) current = 0;
    best = Math.max(best, current);
  }
  return { current, best };
}

/** Records grouped by exercise and unit, each in time order with its best. */
export function groupRecords(rows) {
  const groups = Map.groupBy(rows, (row) => `${row.name.toLocaleLowerCase('hu')}|${row.unit}`);
  return [...groups.values()]
    .map((entries) => {
      entries.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
      const last = entries.at(-1);
      const lowerIsBetter = Boolean(last.lower_better);
      const better = (a, b) => (lowerIsBetter ? a < b : a > b);
      const best = entries.reduce((top, entry) => (better(entry.value, top.value) ? entry : top));
      return {
        name: last.name,
        unit: last.unit,
        lowerIsBetter,
        best: { value: best.value, date: best.date },
        improved: better(best.value, entries[0].value),
        entries: entries.map(({ id, value, date }) => ({ id, value, date })),
      };
    })
    .sort((a, b) => b.entries.at(-1).date.localeCompare(a.entries.at(-1).date) || a.name.localeCompare(b.name, 'hu'));
}

export function badges({ done, bestStreak, records }) {
  const steps = (kind, value, goals, label) =>
    goals.map((goal) => ({ id: `${kind}-${goal}`, label: label(goal), value: Math.min(value, goal), goal }));
  const list = [
    ...steps('done', done, [1, 10, 25, 50, 100, 250], (goal) => (goal === 1 ? 'Első edzés' : `${goal} edzés`)),
    ...steps('streak', bestStreak, [2, 4, 8, 12, 26], (goal) => `${goal} hét kihagyás nélkül`),
    ...steps('record', records.length, [1], () => 'Első csúcs'),
    ...steps('better', records.filter((record) => record.improved).length, [1, 5], (goal) =>
      goal === 1 ? 'Megjavított csúcs' : `${goal} megjavított csúcs`),
  ];
  return list.map((badge) => ({ ...badge, earned: badge.value >= badge.goal }));
}

/** Lower case without accents, so that "guggolas" finds "Guggolás". */
export const fold = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
