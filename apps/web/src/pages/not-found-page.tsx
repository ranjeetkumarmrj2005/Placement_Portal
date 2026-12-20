import { InstitutionalCrest } from '../components/layout/portal-shell.js';
import { Button } from '../components/ui/button.js';

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-civic-canvas px-5 py-12 text-center">
      <InstitutionalCrest size="compact" className="h-12 w-12 p-1" />
      <h1 className="mt-4 text-2xl font-bold tracking-tight text-civic-ink">
        Page not found
      </h1>
      <p className="mt-2 max-w-sm text-sm text-civic-muted">
        The page you requested does not exist or is not available in this portal
        environment.
      </p>
      <Button asChild variant="primary" className="mt-6">
        <a href="/">Return to Placement Portal</a>
      </Button>
    </div>
  );
}
