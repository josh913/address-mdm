import { APP_VERSION } from '@/lib/version';

export function Footer() {
  return (
    <footer className="site-footer">
      <p>
        Address MDM <span data-app-version={APP_VERSION}>{APP_VERSION}</span>
      </p>
    </footer>
  );
}
