const loadConfig = require('../store.config.js');

const names = ['SITE_URL', 'LEGAL_NAME', 'REVIEW_FIRST_NAME', 'REVIEW_LAST_NAME', 'REVIEW_EMAIL', 'REVIEW_PHONE', 'DEMO_EMAIL', 'DEMO_TOKEN'];

beforeAll(() => {
  for (const name of names) process.env[`BITCUP_${name}`] = 'x';
});

test('listing fits the App Store limits', () => {
  const { apple } = loadConfig();
  const info = apple.info['en-US'];
  expect(info.title.length).toBeLessThanOrEqual(30);
  expect(info.subtitle.length).toBeLessThanOrEqual(30);
  expect(Buffer.byteLength(info.keywords.join(','))).toBeLessThanOrEqual(100);
  expect(info.promoText.length).toBeLessThanOrEqual(170);
  expect(info.description.length).toBeLessThanOrEqual(4000);
  expect(apple.review.notes.length).toBeLessThanOrEqual(4000);
});

test("other companies' names stay out of the name, subtitle and keywords", () => {
  const info = loadConfig().apple.info['en-US'];
  expect([info.title, info.subtitle, ...info.keywords].join(' ')).not.toMatch(/bitbucket|atlassian|jira/i);
});
