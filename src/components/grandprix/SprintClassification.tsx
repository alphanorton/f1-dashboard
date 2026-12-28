import { Link } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { getTeamColor2026 } from '@/lib/teamColors';
import { buildDriverProfilePath, buildTeamProfilePath } from '@/lib/profiles';
import type { SprintResultEntry } from '@/models/grandPrix';

/** The sprint's points-scoring places for one race weekend. Sprint points are separate from the Grand Prix points. */
export function SprintClassification({
  raceName,
  sprint,
  season,
}: {
  raceName: string;
  sprint: SprintResultEntry[] | undefined;
  season?: number;
}) {
  if (!sprint || sprint.length === 0) return null;
  return (
    <section className="rd-section" data-testid="sprint-classification">
      <h3 className="rd-section-title rd-section-title-sprint">
        <Zap className="h-4 w-4" aria-hidden="true" />
        Sprint classification
        <span className="rd-count">top {sprint.length}</span>
      </h3>
      <ol className="rd-table" aria-label={`${raceName} sprint classification`}>
        {sprint.map((r) => (
          <li key={r.code} className="rd-row rd-row-sprint" style={{ ['--team' as string]: getTeamColor2026(r.team) }}>
            <span className={`rd-row-pos ${r.pos === 1 ? 'rd-pos-1' : r.pos === 2 ? 'rd-pos-2' : r.pos === 3 ? 'rd-pos-3' : ''}`}>
              {r.pos}
            </span>
            <span className="rd-row-driver">
              <strong>
                <Link
                  to={buildDriverProfilePath(r.code, season)}
                  className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                >
                  {r.driver}
                </Link>
              </strong>
              <small>
                <Link
                  to={buildTeamProfilePath(r.team, season)}
                  className="hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
                >
                  {r.team}
                </Link>
              </small>
            </span>
            <span className="rd-row-gap" />
            <span className="rd-row-pts">+{r.points}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
