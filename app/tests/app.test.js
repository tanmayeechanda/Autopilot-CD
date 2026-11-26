/**
 * Integration tests for the Express app.
 *
 * supertest calls the real app in-process (no mocks, no open port), so these
 * tests exercise the actual routing, validation and middleware.
 */
const request = require('supertest');
const app = require('../index');
const itemsRouter = require('../routes/items');

// Reset the in-memory store before each test so tests don't depend on each other.
beforeEach(() => {
  itemsRouter.reset();
});

describe('GET /health', () => {
  it('returns status ok with uptime and timestamp', async () => {
    const res = await request(app).get('/health');

    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.uptime).toBe('number');
    expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
  });
});

describe('/api/items', () => {
  it('GET returns an empty list initially', async () => {
    const res = await request(app).get('/api/items');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('POST creates an item and GET lists it', async () => {
    const created = await request(app).post('/api/items').send({ name: 'Learn Kubernetes' });

    expect(created.statusCode).toBe(201);
    expect(created.body).toMatchObject({ id: 1, name: 'Learn Kubernetes' });

    const list = await request(app).get('/api/items');
    expect(list.body).toHaveLength(1);
    expect(list.body[0].name).toBe('Learn Kubernetes');
  });

  it('GET /:id returns a single item', async () => {
    await request(app).post('/api/items').send({ name: 'Docker' });

    const res = await request(app).get('/api/items/1');
    expect(res.statusCode).toBe(200);
    expect(res.body.name).toBe('Docker');
  });

  it('POST rejects a missing or empty name with 400', async () => {
    const missing = await request(app).post('/api/items').send({});
    const empty = await request(app).post('/api/items').send({ name: '   ' });

    expect(missing.statusCode).toBe(400);
    expect(empty.statusCode).toBe(400);
  });

  it('POST rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/items')
      .set('Content-Type', 'application/json')
      .send('{"name": ');

    expect(res.statusCode).toBe(400);
  });

  it('DELETE removes an item', async () => {
    await request(app).post('/api/items').send({ name: 'ArgoCD' });

    const del = await request(app).delete('/api/items/1');
    expect(del.statusCode).toBe(200);
    expect(del.body.name).toBe('ArgoCD');

    const list = await request(app).get('/api/items');
    expect(list.body).toEqual([]);
  });

  it('DELETE and GET return 404 for an unknown id', async () => {
    expect((await request(app).delete('/api/items/999')).statusCode).toBe(404);
    expect((await request(app).get('/api/items/999')).statusCode).toBe(404);
  });
});

describe('GET /metrics', () => {
  it('exposes Prometheus metrics including custom HTTP counters', async () => {
    // Make a request first so the counter has at least one sample.
    await request(app).get('/health');

    const res = await request(app).get('/metrics');

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toContain('http_requests_total');
    expect(res.text).toContain('http_request_duration_seconds');
    expect(res.text).toContain('process_cpu_seconds_total');
    expect(res.text).toMatch(/http_requests_total\{[^}]*route="\/health"/);
  });
});

describe('Unknown routes', () => {
  it('return 404', async () => {
    const res = await request(app).get('/does-not-exist');
    expect(res.statusCode).toBe(404);
  });
});
