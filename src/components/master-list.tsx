import Link from 'next/link';
import type { MasterHit } from '@/lib/masters';

export type MasterListProps = {
  rows: MasterHit[];
  total: number;
  page: number;
  pageSize: number;
  q: string;
  city: string;
  postalArea: string;
  origin: string;
  cities: string[];
  postalAreas: string[];
};

export function MasterList({
  rows,
  total,
  page,
  pageSize,
  q,
  city,
  postalArea,
  origin,
  cities,
  postalAreas,
}: MasterListProps) {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <main className="register">
      <section className="intro">
        <p className="eyebrow">v0.1 master list</p>
        <h1>Find a standardized address</h1>
        <p className="lede">
          Search the unit-level register. Matching uses the trigram index on the normalized address, and the filters
          narrow by city group, postal area, and origin.
        </p>
      </section>

      <form className="filters" method="get" action="/">
        <label>
          Search
          <input name="q" defaultValue={q} placeholder="12261 Yonge, or L4E" autoComplete="off" />
        </label>
        <label>
          City group
          <select name="city" defaultValue={city}>
            <option value="">All cities</option>
            {cities.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          Postal area
          <select name="postal_area" defaultValue={postalArea}>
            <option value="">All areas</option>
            {postalAreas.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          Origin
          <select name="origin" defaultValue={origin}>
            <option value="">All origins</option>
            <option value="seed">Seed</option>
            <option value="verification">Verification</option>
          </select>
        </label>
        <button type="submit">Search</button>
      </form>

      <p className="result-count" aria-live="polite">
        {total === 0 ? 'No masters matched.' : `Showing ${start.toLocaleString('en-CA')}–${end.toLocaleString('en-CA')} of ${total.toLocaleString('en-CA')}`}
      </p>

      <div className="table-wrap">
        <table>
          <caption>Master addresses</caption>
          <thead>
            <tr>
              <th scope="col">Address</th>
              <th scope="col">City group</th>
              <th scope="col">Municipality</th>
              <th scope="col">Area</th>
              <th scope="col">Origin</th>
              <th scope="col">Sources</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty">
                  Nothing in this slice of the register.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.master_id}>
                  <td>{row.full_address}</td>
                  <td>{row.city}</td>
                  <td>{row.municipality_raw}</td>
                  <td className="code">{row.postal_area}</td>
                  <td className="origin">{row.origin}</td>
                  <td className="count">{row.source_count.toLocaleString('en-CA')}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? (
            <Link href={masterHref({ q, city, postalArea, origin, page: page - 1 })}>Previous</Link>
          ) : (
            <span>Previous</span>
          )}
          <span>
            Page {page.toLocaleString('en-CA')} of {pages.toLocaleString('en-CA')}
          </span>
          {page < pages ? (
            <Link href={masterHref({ q, city, postalArea, origin, page: page + 1 })}>Next</Link>
          ) : (
            <span>Next</span>
          )}
        </nav>
      ) : null}
    </main>
  );
}

function masterHref(input: { q: string; city: string; postalArea: string; origin: string; page: number }): string {
  const params = new URLSearchParams();
  if (input.q) params.set('q', input.q);
  if (input.city) params.set('city', input.city);
  if (input.postalArea) params.set('postal_area', input.postalArea);
  if (input.origin) params.set('origin', input.origin);
  if (input.page > 1) params.set('page', String(input.page));
  const text = params.toString();
  return text ? `/?${text}` : '/';
}
