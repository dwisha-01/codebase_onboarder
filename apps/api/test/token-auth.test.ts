import { MeResponseSchema, TokenAuthResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
});

function setup() {
  const ctx = createTestContext({ env: { AUTH_REQUIRED: 'true' } });
  contexts.push(ctx);
  return ctx.app;
}

const ADA = { name: 'Ada', email: 'ada@example.com', password: 'correct horse battery' };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('token sign-in for the mobile app', () => {
  it('signs up and logs in with the token in the body and no cookie', async () => {
    const app = setup();
    const signup = await request(app).post('/api/auth/token/signup').send(ADA).expect(201);
    expect(signup.headers['set-cookie']).toBeUndefined();
    const body = TokenAuthResponseSchema.parse(signup.body);
    expect(body.user.email).toBe('ada@example.com');
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const login = await request(app)
      .post('/api/auth/token/login')
      .send({ email: ADA.email, password: ADA.password })
      .expect(200);
    expect(login.headers['set-cookie']).toBeUndefined();
    expect(TokenAuthResponseSchema.parse(login.body).token).not.toBe(body.token);
  });

  it('gives the same errors as the cookie endpoints', async () => {
    const app = setup();
    await request(app).post('/api/auth/token/signup').send(ADA).expect(201);
    const taken = await request(app).post('/api/auth/token/signup').send(ADA).expect(409);
    expect(taken.body.error.code).toBe('email_taken');
    const wrong = await request(app)
      .post('/api/auth/token/login')
      .send({ email: ADA.email, password: 'not the password' })
      .expect(401);
    expect(wrong.body.error.code).toBe('invalid_credentials');
    await request(app).post('/api/auth/token/login').send({ email: 'x' }).expect(400);
  });

  it('accepts Authorization: Bearer on protected routes, and logout ends that session', async () => {
    const app = setup();
    const { token } = TokenAuthResponseSchema.parse(
      (await request(app).post('/api/auth/token/signup').send(ADA)).body,
    );
    await request(app).get('/api/repositories').expect(401);
    await request(app).get('/api/repositories').set(bearer(token)).expect(200);
    const me = MeResponseSchema.parse(
      (await request(app).get('/api/auth/me').set(bearer(token))).body,
    );
    expect(me.user?.name).toBe('Ada');

    await request(app).post('/api/auth/logout').set(bearer(token)).expect(200);
    await request(app).get('/api/repositories').set(bearer(token)).expect(401);
  });

  it('ignores malformed or unknown bearer tokens', async () => {
    const app = setup();
    for (const value of [
      'Bearer',
      'Bearer short',
      'Basic abcdefghijklmnopqrstuvwxyz',
      `Bearer ${'a'.repeat(43)}`,
    ])
      await request(app).get('/api/repositories').set({ authorization: value }).expect(401);
  });

  it('lets a phone sign out the browser sessions without ending its own', async () => {
    const app = setup();
    const browser = request.agent(app);
    await browser.post('/api/auth/signup').send(ADA).expect(201);
    const { token } = TokenAuthResponseSchema.parse(
      (await request(app).post('/api/auth/token/login').send(ADA)).body,
    );
    const ended = await request(app)
      .post('/api/account/sessions/end-others')
      .set(bearer(token))
      .expect(200);
    expect(ended.body.ended).toBe(1);
    await browser.get('/api/repositories').expect(401);
    await request(app).get('/api/repositories').set(bearer(token)).expect(200);
  });
});
