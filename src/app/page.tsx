import { MasterList } from '@/components/master-list';
import { listCities, listPostalAreas, searchMasters } from '@/lib/masters';
import { redactSecrets } from '@/lib/pg-client';

export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const q = first(params.q);
  const city = first(params.city);
  const postalArea = first(params.postal_area);
  const origin = first(params.origin);
  const page = Number(first(params.page) || '1');

  let result: Awaited<ReturnType<typeof searchMasters>> | null = null;
  let cities: string[] = [];
  let postalAreas: string[] = [];
  try {
    [result, cities, postalAreas] = await Promise.all([
      searchMasters({ q, city, postalArea, origin, page }),
      listCities(),
      listPostalAreas(),
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`master list failed: ${redactSecrets(message)}`);
  }

  if (!result) {
    return (
      <main className="error-panel">
        <h1>The master list could not be loaded</h1>
        <p>The address database is unavailable. Apply the migrations and run the seed, then try again.</p>
      </main>
    );
  }

  return (
    <MasterList
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      q={q}
      city={city}
      postalArea={postalArea}
      origin={origin}
      cities={cities}
      postalAreas={postalAreas}
    />
  );
}

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}
