/** Bodies as the real Pipelines and deployments services send them. */
import { errorFromResponse } from '@/api/errors';
import { explain, explainEnvironmentChange, explainRun, NOT_ENABLED_MESSAGE, OUT_OF_MINUTES_MESSAGE, TWO_STEP_MESSAGE } from '../errors';

const from = (status: number, body: object) => errorFromResponse(status, JSON.stringify(body));
const service = (status: number, message: string, detail: string, key: string, args = {}) =>
  from(status, { error: { message, detail, data: { key, arguments: args } } });
const message = (error: unknown) => (error as Error).message;

test('enabling without two-step verification says what to do', () => {
  const error = service(403, 'Forbidden', 'Two-step verification must be set up for this user', 'account-service.user.2fa-required');
  expect(message(explain(error))).toBe(TWO_STEP_MESSAGE);
});

test('running where Pipelines was never enabled does not claim the repository is missing', () => {
  const error = service(404, 'Not found', 'Response Summary: HttpResponseSummary{…}', 'account-service.repository.not-found');
  expect(message(explainRun(error))).toBe(NOT_ENABLED_MESSAGE);
});

test('validation reasons replace "Bad request"', () => {
  const error = service(400, 'Bad request', 'The request body contains invalid properties', 'variable-service.request.validation-error', {
    'hostname-not-allowed': 'SSH for this hostname is already configured by Bitbucket',
  });
  expect(error.message).toBe('SSH for this hostname is already configured by Bitbucket');
});

test('a bare conflict shows its detail, and a service dump stays hidden', () => {
  expect(message(explain(service(409, 'Conflict', 'A variable with the key provided already exists for repository {b601fdcb-3fa2-469b-9201-d79b7bdc13ee}.', 'variable-service.variable.duplicate')))).toBe(
    'A variable with the key provided already exists.',
  );
  expect(message(explain(service(404, 'Not found', 'Response Summary: x', 'other')))).toBe('Not found');
});

test('the deployments service sends errors without a wrapper', () => {
  const error = from(400, {
    key: 'deploy-service.request.validation-error',
    message: 'The request body contains invalid properties',
    arguments: { 'environment.slug.unique': 'The slug generated from the name of the environment is not unique.' },
  });
  expect(error.message).toBe('The slug generated from the name of the environment is not unique.');
});

test.each([403, 410])('a %i when changing environments explains the admin requirement', (status) => {
  expect(message(explainEnvironmentChange(from(status, {})))).toMatch(/repository:admin or admin:pipeline/);
});

test('running out of minutes is named', () => {
  expect(message(explain(from(400, { error: { message: 'Your workspace has exceeded its build minutes limit.' } })))).toBe(OUT_OF_MINUTES_MESSAGE);
});
