import { GeoapifyCredit } from '@/components/attribution';
import { ReassessButton } from '@/components/reassess-button';
import { SOURCE_CREDITS, type StatsSnapshot } from '@/lib/stats';

export function StatsPanel({ stats }: { stats: StatsSnapshot }) {
  return (
    <div className="stack">
      <section className="review-card" data-verification-today="">
        <h2>Verification today</h2>
        <p className="stat-figure">
          <span data-verification-calls={stats.verificationCallsToday}>{stats.verificationCallsToday}</span>
          {' / '}
          <span data-verification-budget={stats.verificationBudget}>{stats.verificationBudget}</span>
        </p>
        <p className="note">Geoapify calls today against the daily budget. The count resets at midnight UTC.</p>
        <GeoapifyCredit />
      </section>

      <section className="review-card" data-reassess="">
        <h2>Re-check stored results</h2>
        <p className="note">
          Applies the current building-level rules to not-found rows that already have a Geoapify response. This does
          not call Geoapify and does not count against today&apos;s budget.
        </p>
        <ReassessButton />
      </section>

      <section className="review-card">
        <h2>Review backlog</h2>
        <p className="stat-figure" data-review-backlog={stats.reviewBacklog}>
          {stats.reviewBacklog}
        </p>
        <p className="note">Pending review items.</p>
      </section>

      <section className="table-wrap">
        <table>
          <caption>Masters by city group</caption>
          <thead>
            <tr>
              <th>City group</th>
              <th>Masters</th>
            </tr>
          </thead>
          <tbody>
            {stats.mastersByCity.map((row) => (
              <tr key={row.city}>
                <td>{row.city}</td>
                <td className="code">{row.masters.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="table-wrap">
        <table>
          <caption>Masters by source</caption>
          <thead>
            <tr>
              <th>Source</th>
              <th>Origin</th>
              <th>Masters</th>
            </tr>
          </thead>
          <tbody>
            {stats.mastersBySource.map((row) => (
              <tr key={`${row.source}-${row.origin}`}>
                <td>{row.source}</td>
                <td className="origin">{row.origin}</td>
                <td className="code">{row.masters.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="table-wrap">
        <table>
          <caption>Source records by band</caption>
          <thead>
            <tr>
              <th>Band</th>
              <th>Records</th>
            </tr>
          </thead>
          <tbody>
            {stats.sourcesByBand.length === 0 ? (
              <tr>
                <td colSpan={2} className="empty">
                  No source records yet.
                </td>
              </tr>
            ) : (
              stats.sourcesByBand.map((row) => (
                <tr key={row.band}>
                  <td>{row.band}</td>
                  <td className="code">{row.records.toLocaleString('en-US')}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="table-wrap">
        <table>
          <caption>Source records by decision</caption>
          <thead>
            <tr>
              <th>Decision</th>
              <th>Records</th>
            </tr>
          </thead>
          <tbody>
            {stats.sourcesByDecision.length === 0 ? (
              <tr>
                <td colSpan={2} className="empty">
                  No source records yet.
                </td>
              </tr>
            ) : (
              stats.sourcesByDecision.map((row) => (
                <tr key={row.decision}>
                  <td>{row.decision}</td>
                  <td className="code">{row.records.toLocaleString('en-US')}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="review-card">
        <h2>Source attribution</h2>
        <ul className="credit-list">
          {SOURCE_CREDITS.map((source) => (
            <li key={source.id}>
              <strong>{source.name}</strong>
              <span>{source.detail}</span>
            </li>
          ))}
        </ul>
        <GeoapifyCredit />
      </section>
    </div>
  );
}
