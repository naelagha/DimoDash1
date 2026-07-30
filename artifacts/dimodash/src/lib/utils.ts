import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getStatusColor(status: string, type: 'text' | 'bg' | 'border' | 'fill' = 'text') {
  const colors: Record<string, Record<string, string>> = {
    green: {
      text: 'text-emerald-700 dark:text-emerald-400',
      bg: 'bg-emerald-50 dark:bg-emerald-950/40',
      border: 'border-emerald-200 dark:border-emerald-900',
      fill: '#10b981'
    },
    amber: {
      text: 'text-amber-700 dark:text-amber-400',
      bg: 'bg-amber-50 dark:bg-amber-950/40',
      border: 'border-amber-200 dark:border-amber-900',
      fill: '#f59e0b'
    },
    red: {
      text: 'text-rose-700 dark:text-rose-400',
      bg: 'bg-rose-50 dark:bg-rose-950/40',
      border: 'border-rose-200 dark:border-rose-900',
      fill: '#f43f5e'
    },
    blue: {
      text: 'text-blue-700 dark:text-blue-400',
      bg: 'bg-blue-50 dark:bg-blue-950/40',
      border: 'border-blue-200 dark:border-blue-900',
      fill: '#3b82f6'
    },
    none: {
      text: 'text-slate-600 dark:text-slate-400',
      bg: 'bg-slate-50 dark:bg-slate-900',
      border: 'border-slate-200 dark:border-slate-800',
      fill: '#64748b'
    }
  };
  return colors[status]?.[type] || colors.none[type];
}

export function formatNumber(val: number | null | undefined, decimals = 1) {
  if (val == null) return '-';
  return val.toFixed(decimals);
}
