/**
 * Daily Reporter V3 — Bottom Navigation Bar
 *
 * Fixed bottom tab bar for primary navigation.
 * Thumb-reachable on phones, familiar on tablets, works on desktop.
 * 5 tabs max — App Dashboard, Reporting, New Report, Tasks/Notes, Settings.
 */

import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FileText,
  FilePlus,
  CheckSquare,
  Settings,
} from 'lucide-react';

interface TabItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  matchPrefixes?: string[];
}

const TABS: TabItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/reporting', label: 'Reporting', icon: FileText, matchPrefixes: ['/reporting', '/history', '/backfill'] },
  { path: '/report/new', label: 'New', icon: FilePlus, matchPrefixes: ['/report/'] },
  { path: '/tasks', label: 'Tasks', icon: CheckSquare, matchPrefixes: ['/tasks'] },
  { path: '/settings', label: 'Settings', icon: Settings, matchPrefixes: ['/settings', '/users'] },
];

export function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();

  function isActive(tab: TabItem): boolean {
    if (tab.matchPrefixes) {
      return tab.matchPrefixes.some(p => location.pathname === p || location.pathname.startsWith(p));
    }
    return location.pathname === tab.path;
  }

  return (
    <nav className="bottom-nav">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const active = isActive(tab);
        const isCenter = tab.path === '/report/new';

        return (
          <button
            key={tab.path}
            className={`bottom-nav-item ${active ? 'active' : ''} ${isCenter ? 'center' : ''}`}
            onClick={() => navigate(tab.path)}
            aria-label={tab.label}
          >
            {isCenter ? (
              <div className="bottom-nav-fab">
                <Icon size={22} />
              </div>
            ) : (
              <>
                <Icon size={20} />
                <span className="bottom-nav-label">{tab.label}</span>
              </>
            )}
          </button>
        );
      })}
    </nav>
  );
}
