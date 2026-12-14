interface SeasonPanelProps {
  season: number;
  total: number;
  completed: number;
  upcoming: number;
  sprint: number;
  cancelled: number;
}

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function SeasonPanel({ season, total, completed, upcoming, sprint, cancelled }: SeasonPanelProps) {
  const ratio = total > 0 ? Math.min(1, completed / total) : 0;
  const legend = [
    { label: 'Completed', value: completed, dot: 'bg-emerald-400' },
    { label: 'Upcoming', value: upcoming, dot: 'bg-sky-400' },
    { label: 'Sprint weekends', value: sprint, dot: 'bg-amber-400' },
    ...(cancelled > 0 ? [{ label: 'Cancelled', value: cancelled, dot: 'bg-rose-400' }] : []),
  ];

  return (
    <section className="gp-season-panel" aria-label={`${season} season progress`}>
      <span className="gp-control-kicker">Season progress</span>
      <div
        className="gp-ring"
        role="progressbar"
        aria-label="Completed Grand Prix"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={completed}
      >
        <svg viewBox="0 0 128 128" aria-hidden="true">
          <circle cx="64" cy="64" r={RADIUS} className="gp-ring-track" />
          <circle
            cx="64"
            cy="64"
            r={RADIUS}
            className="gp-ring-value"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - ratio)}
            transform="rotate(-90 64 64)"
          />
        </svg>
        <div className="gp-ring-label">
          <strong>{completed}</strong>
          <span>of {total} rounds</span>
        </div>
      </div>
      <ul className="gp-season-legend">
        {legend.map((item) => (
          <li key={item.label}>
            <i className={item.dot} aria-hidden="true" />
            <span>{item.label}</span>
            <b>{item.value}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
