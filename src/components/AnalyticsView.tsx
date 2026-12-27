import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Menu } from 'lucide-react';
import { formatBytes } from '../lib/api';
import type { AnalyticsSummary } from '../types';

interface AnalyticsViewProps {
  analytics: AnalyticsSummary | null;
  onOpenMobileMenu: () => void;
  isDark: boolean;
}

export function AnalyticsView({ analytics, onOpenMobileMenu, isDark }: AnalyticsViewProps) {
  const chartData = (analytics?.documentBreakdown || []).slice(0, 8).map((d) => ({
    name: d.name.length > 22 ? `${d.name.slice(0, 20)}…` : d.name,
    citations: d.count,
    chunks: d.chunks,
  }));

  return (
    <div className="flex-1 h-full flex flex-col min-w-0 bg-slate-50 dark:bg-[#0B1120]">
      <header className="h-14 px-4 sm:px-6 flex items-center gap-3 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          aria-label="Open navigation"
        >
          <Menu className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-sm font-semibold text-slate-900 dark:text-white">
            Workspace Analytics
          </h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Live metrics computed from your uploaded documents, chunks, and citation history
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* 4-column summary strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Indexed Documents', value: analytics?.totalDocuments ?? 0, sub: `${analytics?.ocrDocuments ?? 0} via OCR` },
              { label: 'Pages Indexed', value: analytics?.totalPages ?? 0, sub: `${(analytics?.totalWords ?? 0).toLocaleString()} words` },
              { label: 'Vector Chunks', value: analytics?.totalChunks ?? 0, sub: formatBytes(analytics?.totalBytes ?? 0) },
              { label: 'Verified Citations', value: analytics?.totalCitations ?? 0, sub: `${analytics?.totalQuestions ?? 0} questions asked` },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
                <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {stat.value.toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {stat.sub}
                </div>
              </div>
            ))}
          </div>

          {chartData.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 py-20 text-center">
              <BarChart3 className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No indexing activity yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Upload documents and ask questions to populate citation and chunk analytics.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                  Citations & Chunks by Document
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
                  How often each document has been cited in answers vs. total indexed chunks
                </p>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={isDark ? '#1e293b' : '#e2e8f0'}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        interval={0}
                        angle={-15}
                        textAnchor="end"
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isDark ? '#0f172a' : '#ffffff',
                          borderColor: isDark ? '#1e293b' : '#e2e8f0',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="citations" name="Citations" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                      <Bar
                        dataKey="chunks"
                        name="Chunks"
                        fill={isDark ? '#334155' : '#cbd5e1'}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 space-y-6">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
                    Collections
                  </h2>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {(analytics?.collectionBreakdown || []).map((row) => (
                      <div key={row.collection} className="py-2 flex items-center justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{row.collection}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {row.count} {row.count === 1 ? 'doc' : 'docs'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
                    Response Styles Used
                  </h2>
                  {(analytics?.styleBreakdown || []).length === 0 ? (
                    <p className="text-xs text-slate-500">No assistant responses recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {(analytics?.styleBreakdown || []).map((row) => (
                        <div key={row.style} className="py-2 flex items-center justify-between">
                          <span className="text-slate-700 dark:text-slate-300 capitalize">
                            {row.style}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {row.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">Saved Insights</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {analytics?.savedInsightsCount ?? 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Comparisons Run</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {analytics?.comparisonsCount ?? 0}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
