/**
 * Daily Reporter V3 — App Shell
 *
 * Bottom tab navigation + top header layout.
 * Maximizes content area on all screen sizes.
 * NO modals for data entry — everything is a page.
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { WorkbenchShell } from '@/components/chassis/WorkbenchShell';
import { AppDashboardPage } from '@/pages/AppDashboardPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { NewReportPage } from '@/pages/NewReportPage';
import { ConversationPage } from '@/pages/ConversationPage';
import { ScanPage } from '@/pages/ScanPage';
import { TrackersPage } from '@/pages/TrackersPage';
import { ReportHistoryPage } from '@/pages/ReportHistoryPage';
import { ToolsPage, PdfSearchPage } from '@/pages/ToolsPage';
import { TasksPage } from '@/pages/TasksPage';
import { EmailPage } from '@/pages/EmailPage';
import { BackfillPage } from '@/pages/BackfillPage';
import { ExtensionHubPage } from '@/pages/ExtensionHubPage';
import { AppGuidePage } from '@/pages/AppGuidePage';
import { SettingsPage } from '@/pages/SettingsPage';
import { UsersPage } from '@/pages/UsersPage';
import { SignInPage } from '@/pages/SignInPage';
import { AuthProvider } from '@/lib/AuthProvider';
import { useAuth } from '@/lib/authContext';
import { UIProvider } from '@/components/ui/ConfirmProvider';
import './index.css';

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-bg)',
        }}
      >
        <div className="spinner spinner-lg" />
      </div>
    );
  }

  if (!user) return <SignInPage />;
  return <>{children}</>;
}

function AppShell() {
  return (
    <WorkbenchShell>
      <Routes>
        <Route path="/" element={<AppDashboardPage />} />
        <Route path="/reporting" element={<DashboardPage />} />
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/email" element={<EmailPage />} />
        <Route path="/pdf-search" element={<PdfSearchPage />} />
        <Route path="/calculators" element={<ToolsPage />} />
        <Route path="/report/new" element={<NewReportPage />} />
        <Route path="/report/talk" element={<ConversationPage />} />
        <Route path="/report/:id" element={<NewReportPage />} />
        <Route path="/scan" element={<ScanPage />} />
        <Route path="/trackers" element={<TrackersPage />} />
        <Route path="/history" element={<ReportHistoryPage />} />
        <Route path="/tools" element={<ToolsPage />} />
        <Route path="/backfill" element={<BackfillPage />} />
        <Route path="/extension" element={<ExtensionHubPage />} />
        <Route path="/guide" element={<AppGuidePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/users" element={<UsersPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </WorkbenchShell>
  );
}

function App() {
  return (
    <BrowserRouter>
      <UIProvider>
        <AuthProvider>
          <AuthGate>
            <AppShell />
          </AuthGate>
        </AuthProvider>
      </UIProvider>
    </BrowserRouter>
  );
}

export default App;
