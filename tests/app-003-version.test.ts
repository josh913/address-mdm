import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Footer } from '../src/components/footer';
import { APP_VERSION } from '../src/lib/version';

describe('APP-003 version label', () => {
  it('shows APP_VERSION from src/lib/version.ts in the footer', () => {
    expect(APP_VERSION).toBe('v0.1.3');
    const html = renderToStaticMarkup(Footer());
    expect(html).toContain('Address MDM');
    expect(html).toContain('v0.1.3');
    expect(html).toContain('data-app-version="v0.1.3"');
  });
});
