import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { LoadingState } from './components/ui/states.js';
import { AdminCorrectionsPage } from './pages/admin-corrections-page.js';
import { AdminRegisterSyncPage } from './pages/admin-register-sync-page.js';
import { DriveWorkspacePage } from './pages/drive-workspace-page.js';
import { DrivesDirectoryPage } from './pages/drives-directory-page.js';
import { LoginPage } from './pages/login-page.js';
import { NotFoundPage } from './pages/not-found-page.js';
import { StudentRecordsPage } from './pages/student-records-page.js';
import { StudentRegistrationPage } from './pages/student-registration-page.js';
import { StudentResumesPage } from './pages/student-resumes-page.js';

const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: () => <NotFoundPage />,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: LoginPage,
});

const studentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student',
  component: StudentRegistrationPage,
});

const studentRegistrationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/registration',
  component: StudentRegistrationPage,
});

const studentRecordsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/records',
  component: StudentRecordsPage,
});

const studentResumesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/student/resumes',
  component: StudentResumesPage,
});

const adminCorrectionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/corrections',
  component: AdminCorrectionsPage,
});

const adminRegisterSyncRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/register-sync',
  component: AdminRegisterSyncPage,
});

const coordinatorDrivesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/coordinator/drives',
  component: DrivesDirectoryPage,
});

const coordinatorDriveDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/coordinator/drives/$driveId',
  component: () => {
    const { driveId } = coordinatorDriveDetailRoute.useParams();
    return <DriveWorkspacePage driveId={driveId} />;
  },
});

const adminDrivesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/drives',
  component: DrivesDirectoryPage,
});

const adminDriveDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/drives/$driveId',
  component: () => {
    const { driveId } = adminDriveDetailRoute.useParams();
    return <DriveWorkspacePage driveId={driveId} />;
  },
});

// Developer-only routes — excluded completely from production builds!
const DevShowcaseLazy = import.meta.env.DEV
  ? lazy(() =>
      import('./dev/component-showcase.js').then((m) => ({
        default: m.ComponentShowcase,
      })),
    )
  : null;

const DevSigninLazy = import.meta.env.DEV
  ? lazy(() =>
      import('./dev/dev-signin-page.js').then((m) => ({
        default: m.DevSigninPage,
      })),
    )
  : null;

const devRoutes =
  import.meta.env.DEV && DevShowcaseLazy && DevSigninLazy
    ? [
        createRoute({
          getParentRoute: () => rootRoute,
          path: '/__dev/components',
          component: () => (
            <Suspense
              fallback={
                <div className="mx-auto max-w-4xl p-8">
                  <LoadingState label="Loading component preview..." />
                </div>
              }
            >
              <DevShowcaseLazy />
            </Suspense>
          ),
        }),
        createRoute({
          getParentRoute: () => rootRoute,
          path: '/__dev/signin',
          component: () => (
            <Suspense
              fallback={
                <div className="mx-auto max-w-4xl p-8">
                  <LoadingState label="Loading developer sign-in..." />
                </div>
              }
            >
              <DevSigninLazy />
            </Suspense>
          ),
        }),
      ]
    : [];

const routeTree = rootRoute.addChildren([
  loginRoute,
  studentRoute,
  studentRegistrationRoute,
  studentRecordsRoute,
  studentResumesRoute,
  adminCorrectionsRoute,
  adminRegisterSyncRoute,
  coordinatorDrivesRoute,
  coordinatorDriveDetailRoute,
  adminDrivesRoute,
  adminDriveDetailRoute,
  ...devRoutes,
]);

export const router = createRouter({
  routeTree,
  defaultNotFoundComponent: () => <NotFoundPage />,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
