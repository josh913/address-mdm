import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parse } from 'csv-parse';
import { APPROVED_AREAS } from '../src/lib/seed/areas';
import { mapCookRecord, mapLaRecord, mapNarRecord, mapNycRecord } from '../src/lib/seed/raw';
import type { SampleRow } from '../src/lib/seed/types';

const NAR_URL = 'https://www150.statcan.gc.ca/n1/pub/46-26-0002/2022001/202606.zip';
const NAR_FILES = [/Address_35/i, /Address_24/i, /Address_59/i];
const NYC_URL = 'https://data.cityofnewyork.us/resource/uf93-f8nk.json';
const COOK_URL = 'https://datacatalog.cookcountyil.gov/resource/78yw-iddh.json';
const LA_URL = 'https://arcgis.gis.lacounty.gov/arcgis/rest/services/LACounty_Dynamic/CAMS/MapServer/1/query';

export async function fetchRawSample(workDir: string): Promise<SampleRow[]> {
  await mkdir(workDir, { recursive: true });
  const nar = await fetchNar(path.join(workDir, 'nar-202606.zip'));
  const usAreas = APPROVED_AREAS.filter((area) => area.country === 'US');
  const nyc = (
    await Promise.all(
      usAreas
        .filter((area) => area.city === 'NEW YORK CITY')
        .map((area) => fetchSocrata(NYC_URL, { zipcode: area.postalArea }, mapNycRecord)),
    )
  ).flat();
  const cook = (
    await Promise.all(
      usAreas
        .filter((area) => area.city === 'CHICAGO')
        .map((area) =>
          fetchSocrata(COOK_URL, { post_code: area.postalArea, $where: "upper(inc_muni)='CHICAGO'" }, mapCookRecord),
        ),
    )
  ).flat();
  const la = (
    await Promise.all(
      usAreas
        .filter((area) => area.city === 'LOS ANGELES')
        .map((area) => fetchLa(area.postalArea)),
    )
  ).flat();
  return [...nar, ...nyc, ...la, ...cook];
}

async function fetchNar(destZip: string): Promise<SampleRow[]> {
  console.log('Downloading StatCan NAR');
  await download(NAR_URL, destZip);
  const unzipper = await import('unzipper');
  const directory = await unzipper.Open.file(destZip);
  const rows: SampleRow[] = [];
  for (const entry of directory.files) {
    if (entry.type === 'Directory') continue;
    if (!entry.path.toLowerCase().endsWith('.csv')) continue;
    if (!NAR_FILES.some((pattern) => pattern.test(entry.path))) continue;
    console.log(`Filtering ${entry.path}`);
    const parser = entry.stream().pipe(
      parse({ columns: true, bom: true, relax_column_count: true, skip_empty_lines: true }),
    );
    for await (const record of parser as AsyncIterable<Record<string, string>>) {
      const row = mapNarRecord(record);
      if (row) rows.push(row);
    }
  }
  return rows;
}

async function fetchSocrata(
  base: string,
  params: Record<string, string>,
  map: (record: Record<string, unknown>) => SampleRow | null,
): Promise<SampleRow[]> {
  const rows: SampleRow[] = [];
  const pageSize = 50000;
  for (let offset = 0; ; offset += pageSize) {
    const url = new URL(base);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set('$limit', String(pageSize));
    url.searchParams.set('$offset', String(offset));
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Source download failed (${response.status})`);
    const records = (await response.json()) as Record<string, unknown>[];
    for (const record of records) {
      const row = map(record);
      if (row) rows.push(row);
    }
    if (records.length < pageSize) break;
  }
  return rows;
}

async function fetchLa(postalArea: string): Promise<SampleRow[]> {
  if (!/^\d{5}$/.test(postalArea)) throw new Error('Unexpected ZIP for LA County');
  const rows: SampleRow[] = [];
  for (let offset = 0; ; offset += 1000) {
    const url = new URL(LA_URL);
    url.searchParams.set('where', `ZipCode='${postalArea}' AND LegalComm='Los Angeles'`);
    url.searchParams.set(
      'outFields',
      'OBJECTID,Number,StreetName,PostType,PreDir,PostDir,UnitName,ZipCode,LegalComm',
    );
    url.searchParams.set('returnGeometry', 'true');
    url.searchParams.set('outSR', '4326');
    url.searchParams.set('resultRecordCount', '1000');
    url.searchParams.set('resultOffset', String(offset));
    url.searchParams.set('f', 'json');
    const response = await fetch(url);
    if (!response.ok) throw new Error(`LA County download failed (${response.status})`);
    const body = (await response.json()) as {
      error?: { message?: string };
      features?: { attributes: Record<string, unknown>; geometry?: { x?: number; y?: number } }[];
    };
    if (body.error) throw new Error('LA County query failed');
    const features = body.features ?? [];
    for (const feature of features) {
      const row = mapLaRecord(feature.attributes);
      if (!row) continue;
      if (feature.geometry?.y !== undefined) row.latitude = String(feature.geometry.y);
      if (feature.geometry?.x !== undefined) row.longitude = String(feature.geometry.x);
      rows.push(row);
    }
    if (!body.features || features.length < 1000) break;
  }
  return rows;
}

async function download(url: string, destination: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(destination));
}
