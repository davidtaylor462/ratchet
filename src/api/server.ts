import { createServer, type IncomingMessage } from 'node:http';
import { z } from 'zod';
import { InfraError } from '../core/agent.js';
import { versionDiff } from '../core/diff.js';
import { runTask, type Deps } from '../core/runner.js';
import { taskSchema } from '../core/schemas.js';
import { compileCase } from '../evolution/eval-compiler.js';
import { approve } from '../evolution/eval-gate.js';
import { visible } from '../report.js';
import { listCases, listLiveRuns, listVersions, overview, runDetail } from './queries.js';

export type ApiOptions = Deps & { modelReady: boolean; simulated: boolean };

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const isLocal = (url: string) => {
  try {
    return LOCAL.has(new URL(url).hostname);
  } catch {
    return false;
  }
};

async function readJson(req: IncomingMessage): Promise<unknown> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Send application/json.');
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 100_000) throw new HttpError(413, 'Request too large.');
  }
  return JSON.parse(text || '{}');
}

async function route(options: ApiOptions, req: IncomingMessage): Promise<unknown> {
  // This API spends money and changes the active harness, so only this machine's own pages may call it.
  if (!isLocal(`http://${req.headers.host}`)) throw new HttpError(403, 'Unknown host.');
  if (req.headers.origin && !isLocal(req.headers.origin)) throw new HttpError(403, 'Unknown origin.');

  const parts = new URL(req.url!, 'http://localhost').pathname.split('/').filter(Boolean);
  const [api, resource, id, action] = parts;
  const needModel = () => {
    if (!options.modelReady) throw new HttpError(409, 'Set ANTHROPIC_API_KEY and restart the server to do this.');
  };
  const notFound = new HttpError(404, 'Not found.');
  if (api !== 'api' || parts.length > 4) throw notFound;

  if (req.method === 'GET' && !action) {
    if (resource === 'overview' && !id) return overview(options, options.simulated);
    if (resource === 'runs') return id ? (runDetail(options, id) ?? Promise.reject(notFound)) : listLiveRuns(options);
    if (resource === 'cases' && !id) return listCases(options);
    if (resource === 'versions' && !id) return listVersions(options);
  }
  if (req.method === 'POST') {
    const body = await readJson(req);
    if (resource === 'runs' && !id) {
      needModel();
      const { events: _events, ...run } = await runTask(options, taskSchema.parse(body), { kind: 'live' });
      return run;
    }
    if (resource === 'runs' && id && action === 'fail') {
      needModel();
      const { expected } = z.strictObject({ expected: z.string().min(5) }).parse(body);
      if (!options.store.getRun(id)) throw notFound;
      return compileCase(options, id, expected);
    }
    if (resource === 'versions' && id && action === 'approve') {
      const row = options.store.getVersion(id);
      if (row?.status === 'pending') {
        const { evalRunId } = z.object({ evalRunId: z.string().optional() }).parse(body);
        if (options.store.lastComparison(id)?.id !== evalRunId) throw new HttpError(409, `${id} was checked again since this page loaded. Reload and look at the new results.`);
        versionDiff(options.root, row.parent!, id); // Nobody can have reviewed a change that cannot be shown.
      }
      approve(options, id);
      return { activeVersion: id };
    }
  }
  throw notFound;
}

export function createApi(options: ApiOptions) {
  return createServer(async (req, res) => {
    let status = 200;
    let body: unknown;
    try {
      body = await route(options, req);
    } catch (error) {
      status = error instanceof HttpError ? error.status : error instanceof InfraError ? 502 : 400;
      body = { error: (error as Error).message };
    }
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-ratchet-simulated': options.simulated ? '1' : '0' });
    // Ticket text and model output must not be able to hide or reorder what the person reads.
    res.end(JSON.stringify(body, (_key, value) => (typeof value === 'string' ? visible(value) : value)));
  });
}
