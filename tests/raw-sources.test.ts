import { describe, expect, it } from 'vitest';
import { mapCookRecord, mapLaRecord, mapNarRecord, mapNycRecord } from '../src/lib/seed/raw';
import { readAbbreviations } from '../src/lib/seed/sample';
import { formatFullAddress, prepareDrafts } from '../src/lib/seed/standardize';

describe('SEED-001 and SEED-004 raw source filter', () => {
  it('keeps the 13 areas from each source shape and drops the rest', () => {
    const nar = mapNarRecord({
      ADDR_GUID: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      CIVIC_NO: '57',
      CIVIC_NO_SUFFIX: '',
      APT_NO_LABEL: '',
      MAIL_STREET_NAME: 'BELVEDERE',
      MAIL_STREET_TYPE: 'CIR',
      MAIL_STREET_DIR: '',
      MAIL_MUN_NAME: 'WESTMOUNT',
      MAIL_PROV_ABVN: 'QC',
      MAIL_POSTAL_CODE: 'H3Y 1G7',
    });
    expect(nar?.seed_source).toBe('statcan_nar_2026_06');
    expect(nar?.postal).toBe('H3Y1G7');
    expect(mapNarRecord({ MAIL_POSTAL_CODE: 'H2X1A1', CIVIC_NO: '1', MAIL_STREET_NAME: 'MAIN' })).toBeNull();

    const nyc = mapNycRecord({
      addresspointid: '121162',
      house_number: '146-27',
      street_name: '25',
      post_type: 'RD',
      zipcode: '11354',
      boroughcode: '4',
      the_geom: { coordinates: [-73.82, 40.77] },
    });
    expect(nyc?.src_id).toBe('NYC-121162');
    expect(nyc?.mun).toBe('QUEENS');
    expect(nyc?.latitude).toBe('40.77');
    expect(mapNycRecord({ zipcode: '10001', addresspointid: '1', house_number: '1', street_name: 'BROADWAY' })).toBeNull();

    const la = mapLaRecord({
      OBJECTID: 1269780,
      Number: '1611',
      StreetName: 'Cahuenga',
      PostType: 'Boulevard',
      PreDir: 'North',
      UnitName: null,
      ZipCode: '90028',
      LegalComm: 'Los Angeles',
    });
    expect(la?.src_id).toBe('LA-1269780');
    expect(la?.street_dir).toBe('North');
    expect(mapLaRecord({ ZipCode: '90028', LegalComm: 'Santa Monica', Number: '1', StreetName: 'Main', OBJECTID: 1 })).toBeNull();
    expect(mapLaRecord({ ZipCode: '90001', LegalComm: 'Los Angeles', Number: '1', StreetName: 'Main', OBJECTID: 1 })).toBeNull();

    const cook = mapCookRecord({
      objectid: '3',
      add_number: '2300',
      st_name: 'ARMITAGE',
      st_postyp: 'AVENUE',
      st_predir: 'WEST',
      post_code: '60614',
      inc_muni: 'Chicago',
      lat: '41.9',
      long: '-87.6',
    });
    expect(cook?.src_id).toBe('CHI-3');
    expect(cook?.seed_source).toBe('cook_county_address_points');
    expect(mapCookRecord({ post_code: '60614', inc_muni: 'Evanston', objectid: '9', add_number: '1', st_name: 'MAIN' })).toBeNull();
  });

  it('standardizes a US full word and a French avenue before the address is stored', async () => {
    const abbreviations = await readAbbreviations('data/seed/abbreviation.csv');
    const prepared = prepareDrafts(
      [
        {
          src_id: 'LA-1',
          unit: '',
          civic_no: '1611',
          street_name: 'Cahuenga',
          street_type: 'Boulevard',
          street_dir: 'North',
          mun: 'Los Angeles',
          prov: 'CA',
          postal: '90028',
          city_label: 'Los Angeles',
          country: 'US',
          seed_source: 'lacounty_cams',
        },
        {
          src_id: 'qc-1',
          unit: '',
          civic_no: '4383',
          street_name: 'DES ÉRABLES',
          street_type: 'AVENUE',
          street_dir: '',
          mun: 'MONTRÉAL',
          prov: 'QC',
          postal: 'H2H2C7',
          city_label: 'Montreal',
          country: 'CA',
          seed_source: 'statcan_nar_2026_06',
        },
      ],
      abbreviations,
    );
    expect(prepared.drafts[0]?.street_type).toBe('BLVD');
    expect(prepared.drafts[0]?.street_direction).toBe('N');
    expect(prepared.drafts[0]?.city).toBe('LOS ANGELES');
    expect(prepared.drafts[0]?.full_address).toBe('1611 N CAHUENGA BLVD, LOS ANGELES, CA 90028');
    expect(prepared.drafts[1]?.street_type).toBe('AV');
    expect(prepared.drafts[1]?.city).toBe('MONTRÉAL');
    expect(prepared.drafts[1]?.full_address).toContain('DES ÉRABLES AV');
    expect(formatFullAddress(prepared.drafts[1]!)).toContain('H2H 2C7');
  });
});
