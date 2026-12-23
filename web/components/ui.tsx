'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApi, type Overview } from '@/lib/api';

export const usd = (n: number) => `$${n.toFixed(4)}`;
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
export const percent = (passes: number, trials: number) => (trials ? `${Math.round((passes / trials) * 100)}%` : '–');

const PAGES = [['/', 'Overview'], ['/runs', 'Runs'], ['/evals', 'Tests'], ['/evolution', 'Versions']] as const;

export function Nav() {
  const path = usePathname();
  const { data } = useApi<Overview>('/api/overview');
  return (
    <header className="mb-6">
      {data?.simulated && (
        <p role="status" className="card mb-3" style={{ borderColor: 'var(--warn)' }}>
          ⚠ <strong>Simulated data.</strong> A scripted stand-in produced every run and score here. None of it says how Claude performs.
        </p>
      )}
      <nav className="flex gap-5 items-baseline">
        <strong className="text-lg">Ratchet</strong>
        {PAGES.map(([href, label]) => (
          <Link key={href} href={href} style={{ textDecoration: (href === '/' ? path === '/' : path.startsWith(href)) ? 'underline' : 'none' }}>{label}</Link>
        ))}
      </nav>
    </header>
  );
}

const STATUS: Record<string, [string, string]> = {
  active: ['●', 'var(--good)'], success: ['✓', 'var(--good)'], pass: ['✓', 'var(--good)'],
  pending: ['◔', 'var(--warn)'], candidate: ['○', 'var(--warn)'], incomplete: ['…', 'var(--warn)'],
  rejected: ['✕', 'var(--bad)'], fail: ['✕', 'var(--bad)'],
};

/** Always an icon and a word, never colour alone. */
export function Status({ value }: { value: string }) {
  const [icon, color] = STATUS[value] ?? ['•', 'var(--muted)'];
  return <span className="whitespace-nowrap"><span aria-hidden style={{ color }}>{icon}</span> {value}</span>;
}

export function Failure({ message }: { message?: string }) {
  return message ? <p role="alert" className="card mb-4" style={{ borderColor: 'var(--bad)' }}>✕ {message}</p> : null;
}
