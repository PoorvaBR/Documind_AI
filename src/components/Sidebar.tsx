import React, { useState } from 'react';
import {
  BarChart3,
  Bookmark,
  FileText,
  GitCompare,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { AppView, ChatSession, User } from '../types';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (session: ChatSession) => void;
  onNewChat: () => void;
  onDeleteSession: (sessionId: string) => void;
  user: User;
  onLogout: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  documentCount: number;
  insightsCount: number;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'workspace', label: 'Workspace', icon: MessageSquare },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'compare', label: 'Compare', icon: GitCompare },
  { id: 'insights', label: 'Saved Insights', icon: Bookmark },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

export function Sidebar({
  activeView,
  onSelectView,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  user,
  onLogout,
  isDark,
  onToggleTheme,
  mobileOpen,
  onCloseMobile,
  documentCount,
  insightsCount,
}: SidebarProps) {
  const [sessionFilter, setSessionFilter] = useState('');

  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(sessionFilter.trim().toLowerCase())
  );

  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const content = (
    <aside className="h-full w-[256px] flex flex-col bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800 select-none">
      {/* Brand Header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => onSelectView('workspace')}
          className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap cursor-pointer"
        >
          DocuMind AI
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Primary Action */}
      <div className="p-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="w-full py-2 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New Research Thread
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="px-2.5 space-y-0.5 shrink-0" aria-label="Primary navigation">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeView === id;
          const count =
            id === 'documents'
              ? documentCount
              : id === 'insights'
                ? insightsCount
                : undefined;

          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectView(id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </span>
              {typeof count === 'number' && count > 0 && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Recent Threads */}
      <div className="mt-5 flex-1 flex flex-col min-h-0 border-t border-slate-100 dark:border-slate-800/80 pt-3">
        <div className="px-4 flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Recent Threads
          </span>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {sessions.length}
          </span>
        </div>

        {sessions.length > 4 && (
          <div className="px-3 mb-2">
            <input
              type="text"
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              placeholder="Filter threads…"
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-2.5 space-y-0.5 pb-3">
          {filteredSessions.length === 0 ? (
            <p className="px-2.5 py-3 text-xs text-slate-400 dark:text-slate-500">
              {sessions.length === 0
                ? 'Start a thread to save your research history.'
                : 'No matching threads.'}
            </p>
          ) : (
            filteredSessions.map((session) => {
              const selected = activeView === 'workspace' && activeSessionId === session.id;
              return (
                <div
                  key={session.id}
                  className={`group flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                    selected
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSession(session);
                      onCloseMobile();
                    }}
                    className="flex-1 text-left truncate cursor-pointer"
                    title={session.title}
                  >
                    {session.title}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(session.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity cursor-pointer"
                    title="Delete thread"
                    aria-label="Delete thread"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* User Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
            {initials || 'DM'}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
              {user.name}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {user.email}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full shrink-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
