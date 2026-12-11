import { GEOAPIFY_CREDIT } from '@/lib/verify/attribution';

export function GeoapifyCredit() {
  return (
    <p className="attribution" data-geoapify-credit="">
      <a href={GEOAPIFY_CREDIT.poweredBy.href}>{GEOAPIFY_CREDIT.poweredBy.text}</a>
      {' · '}
      <a href={GEOAPIFY_CREDIT.osm.href}>{GEOAPIFY_CREDIT.osm.text}</a>
    </p>
  );
}
