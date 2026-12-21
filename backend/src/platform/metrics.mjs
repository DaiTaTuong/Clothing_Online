const LATENCY_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 5000];
const MAX_DURATION_SAMPLES = 2000;

const round = n => Math.round(n * 1000) / 1000;

const escapePromLabel = value =>
  String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');

export function normalizeRoute(pathname) {
  if (!pathname || !pathname.startsWith('/api/')) return '/static';
  return pathname
    .replace(/^\/api\/(v[12]\/)?orders\/[^/]+\/(status|deliver|cancel|payment|confirm-payment)$/, '/api/$1orders/:id/$2')
    .replace(/^\/api\/(v[12]\/)?orders\/[^/]+$/, '/api/$1orders/:id')
    .replace(/^\/api\/media\/[^/]+$/, '/api/media/:id')
    .replace(/^\/api\/jobs\/[^/]+$/, '/api/jobs/:id')
    .replace(/^\/api\/try-ons\/[^/]+$/, '/api/try-ons/:id')
    .replace(/^\/api\/conversations\/[^/]+$/, '/api/conversations/:id')
    .replace(/^\/api\/admin\/products\/[^/]+$/, '/api/admin/products/:id')
    .replace(/^\/api\/products\/[^/]+$/, '/api/products/:id');
}

export function detectApiVersion(pathname, headerValue) {
  const h = typeof headerValue === 'string' ? headerValue.trim() : '';
  if (h.startsWith('2')) return 'v2';
  if (h.startsWith('1')) return 'v1';
  if (pathname.startsWith('/api/v2/')) return 'v2';
  if (pathname.startsWith('/api/v1/')) return 'v1';
  return null;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}

export function createMetrics({ version = '1.0.0' } = {}) {
  const startedAt = Date.now();
  const requests = new Map();
  const errorsByCode = new Map();
  const errorClasses = { '4xx': 0, '5xx': 0, '429': 0 };
  const apiVersions = { v1: 0, v2: 0 };
  const bucketCounts = new Array(LATENCY_BUCKETS_MS.length + 1).fill(0);
  const recentDurations = [];
  let durationCount = 0;
  let durationSumMs = 0;
  let durationMinMs = null;
  let durationMaxMs = 0;

  const sweep = {
    runsTotal: 0,
    lastRunAt: null,
    deletedRowsTotal: 0,
    lastDeletedRows: 0,
  };

  const tryon = {
    cacheHitTotal: 0,
    cacheMissTotal: 0,
    jobsTotal: {
      queued: 0,
      completed: 0,
      failed: 0,
    },
  };

  function recordRequest({ method, route, status, durationMs, apiVersion = null, errorCode = null }) {
    const cleanMethod = String(method || 'GET').toUpperCase();
    const cleanRoute = normalizeRoute(route);
    const statusNum = Number(status) || 500;
    const ms = Math.max(0, Number(durationMs) || 0);

    const key = `${cleanMethod}|${cleanRoute}|${statusNum}`;
    requests.set(key, (requests.get(key) || 0) + 1);

    durationCount++;
    durationSumMs += ms;
    durationMinMs = durationMinMs === null ? ms : Math.min(durationMinMs, ms);
    if (ms > durationMaxMs) durationMaxMs = ms;
    if (recentDurations.length >= MAX_DURATION_SAMPLES) recentDurations.shift();
    recentDurations.push(ms);

    for (let i = 0; i < LATENCY_BUCKETS_MS.length; i++) {
      if (ms <= LATENCY_BUCKETS_MS[i]) bucketCounts[i]++;
    }
    bucketCounts[LATENCY_BUCKETS_MS.length]++;

    if (statusNum === 429) errorClasses['429']++;
    if (statusNum >= 400 && statusNum < 500) errorClasses['4xx']++;
    if (statusNum >= 500) errorClasses['5xx']++;
    if (statusNum >= 400) {
      const code = errorCode || (statusNum >= 500 ? 'INTERNAL' : `HTTP_${statusNum}`);
      errorsByCode.set(code, (errorsByCode.get(code) || 0) + 1);
    }

    if (apiVersion === 'v1' || apiVersion === 'v2') {
      apiVersions[apiVersion]++;
    }
  }

  function recordSweep(result) {
    const deletedRows = Number(result?.deletedRows || 0);
    sweep.runsTotal++;
    sweep.lastRunAt = new Date().toISOString();
    sweep.lastDeletedRows = deletedRows;
    sweep.deletedRowsTotal += deletedRows;
  }

  function recordTryOn({ cached = false, status = null } = {}) {
    if (cached) tryon.cacheHitTotal++;
    else tryon.cacheMissTotal++;
    if (status && Object.hasOwn(tryon.jobsTotal, status)) {
      tryon.jobsTotal[status]++;
    }
  }

  function recordJobTerminal(status) {
    if (status === 'completed' || status === 'failed') {
      tryon.jobsTotal[status]++;
    }
  }

  function snapshot() {
    const sorted = [...recentDurations].sort((a, b) => a - b);
    const mem = process.memoryUsage();
    const requestRows = [...requests.entries()].map(([key, count]) => {
      const [method, route, status] = key.split('|');
      return { method, route, status: Number(status), count };
    });
    const buckets = {};
    LATENCY_BUCKETS_MS.forEach((le, idx) => {
      buckets[String(le)] = bucketCounts[idx];
    });
    buckets['+Inf'] = bucketCounts[LATENCY_BUCKETS_MS.length];

    const totalRequests = durationCount;
    const errorRate5xxPct = totalRequests ? round((100 * errorClasses['5xx']) / totalRequests) : 0;

    return {
      version,
      startedAt: new Date(startedAt).toISOString(),
      uptimeSec: round((Date.now() - startedAt) / 1000),
      memory: {
        rssMb: round(mem.rss / 1024 ** 2),
        heapUsedMb: round(mem.heapUsed / 1024 ** 2),
        heapTotalMb: round(mem.heapTotal / 1024 ** 2),
      },
      http: {
        requestsTotal: totalRequests,
        byRoute: requestRows,
        latencyMs: {
          count: durationCount,
          sum: round(durationSumMs),
          min: durationMinMs === null ? 0 : round(durationMinMs),
          avg: durationCount ? round(durationSumMs / durationCount) : 0,
          p50: round(percentile(sorted, 0.5)),
          p95: round(percentile(sorted, 0.95)),
          p99: round(percentile(sorted, 0.99)),
          max: round(durationMaxMs),
          windowSamples: sorted.length,
          buckets,
        },
        errors: {
          ...errorClasses,
          errorRate5xxPct,
          byCode: Object.fromEntries(errorsByCode),
        },
      },
      apiVersions: { ...apiVersions },
      sweep: { ...sweep },
      tryon: {
        cacheHitTotal: tryon.cacheHitTotal,
        cacheMissTotal: tryon.cacheMissTotal,
        jobsTotal: { ...tryon.jobsTotal },
      },
    };
  }

  function toPrometheus() {
    const snap = snapshot();
    const lines = [
      '# HELP forme_uptime_seconds Gateway process uptime in seconds.',
      '# TYPE forme_uptime_seconds gauge',
      `forme_uptime_seconds ${snap.uptimeSec}`,
      '# HELP forme_memory_rss_bytes Resident set size memory in bytes.',
      '# TYPE forme_memory_rss_bytes gauge',
      `forme_memory_rss_bytes ${process.memoryUsage().rss}`,
      '# HELP forme_memory_heap_used_bytes V8 heap used in bytes.',
      '# TYPE forme_memory_heap_used_bytes gauge',
      `forme_memory_heap_used_bytes ${process.memoryUsage().heapUsed}`,
      '# HELP http_requests_total Total HTTP API requests processed by gateway.',
      '# TYPE http_requests_total counter',
    ];
    for (const row of snap.http.byRoute) {
      lines.push(
        `http_requests_total{method="${escapePromLabel(row.method)}",route="${escapePromLabel(row.route)}",status="${row.status}"} ${row.count}`
      );
    }
    lines.push(
      '# HELP http_request_duration_ms HTTP API request latency histogram in milliseconds.',
      '# TYPE http_request_duration_ms histogram'
    );
    LATENCY_BUCKETS_MS.forEach((le, idx) => {
      lines.push(`http_request_duration_ms_bucket{le="${le}"} ${bucketCounts[idx]}`);
    });
    lines.push(`http_request_duration_ms_bucket{le="+Inf"} ${bucketCounts[LATENCY_BUCKETS_MS.length]}`);
    lines.push(`http_request_duration_ms_sum ${snap.http.latencyMs.sum}`);
    lines.push(`http_request_duration_ms_count ${snap.http.latencyMs.count}`);

    lines.push(
      '# HELP http_errors_total Total HTTP API error responses by error code.',
      '# TYPE http_errors_total counter'
    );
    for (const [code, count] of Object.entries(snap.http.errors.byCode)) {
      lines.push(`http_errors_total{code="${escapePromLabel(code)}"} ${count}`);
    }

    lines.push(
      '# HELP api_version_requests_total Total versioned API requests (v1 vs v2) for deprecation tracking.',
      '# TYPE api_version_requests_total counter',
      `api_version_requests_total{version="v1"} ${snap.apiVersions.v1}`,
      `api_version_requests_total{version="v2"} ${snap.apiVersions.v2}`,
      '# HELP sweep_runs_total Total Privacy TTL sweep runs executed.',
      '# TYPE sweep_runs_total counter',
      `sweep_runs_total ${snap.sweep.runsTotal}`,
      '# HELP sweep_deleted_rows_total Total expired rows deleted by Privacy TTL sweep.',
      '# TYPE sweep_deleted_rows_total counter',
      `sweep_deleted_rows_total ${snap.sweep.deletedRowsTotal}`,
      '# HELP tryon_cache_hit_total Total SHA-256 cache hits on Try-On requests.',
      '# TYPE tryon_cache_hit_total counter',
      `tryon_cache_hit_total ${snap.tryon.cacheHitTotal}`,
      '# HELP tryon_cache_miss_total Total cache misses on Try-On requests.',
      '# TYPE tryon_cache_miss_total counter',
      `tryon_cache_miss_total ${snap.tryon.cacheMissTotal}`,
      '# HELP tryon_jobs_total Total Try-On jobs recorded by status.',
      '# TYPE tryon_jobs_total counter',
      `tryon_jobs_total{status="queued"} ${snap.tryon.jobsTotal.queued}`,
      `tryon_jobs_total{status="completed"} ${snap.tryon.jobsTotal.completed}`,
      `tryon_jobs_total{status="failed"} ${snap.tryon.jobsTotal.failed}`
    );

    return lines.join('\n') + '\n';
  }

  return {
    recordRequest,
    recordSweep,
    recordTryOn,
    recordJobTerminal,
    snapshot,
    toPrometheus,
  };
}
