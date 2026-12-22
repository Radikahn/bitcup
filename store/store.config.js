// App Store listing in EAS Metadata format. Personal details come from the environment,
// because this repository is public. See docs/release/CHECKLIST.md.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const text = (name) => readFileSync(join(__dirname, name), 'utf8').trim();

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} before pushing store metadata`);
  return value;
}

module.exports = () => {
  const site = required('BITCUP_SITE_URL').replace(/\/$/, '');
  return {
    configVersion: 0,
    apple: {
      version: '1.0.0',
      copyright: `2026 ${required('BITCUP_LEGAL_NAME')}`,
      categories: ['DEVELOPER_TOOLS', 'PRODUCTIVITY'],
      info: {
        'en-US': {
          title: 'BitCup',
          subtitle: 'Review code and watch builds',
          description: text('description.txt'),
          keywords: ['git', 'code review', 'pull request', 'pipeline', 'repository', 'diff', 'merge', 'ci', 'devops'],
          promoText: 'Review pull requests, read code and follow pipelines from your iPhone or iPad.',
          releaseNotes: 'The first release of BitCup.',
          supportUrl: `${site}/support.html`,
          privacyPolicyUrl: `${site}/privacy.html`,
        },
      },
      advisory: {
        alcoholTobaccoOrDrugUseOrReferences: 'NONE',
        contests: 'NONE',
        gambling: false,
        gamblingSimulated: 'NONE',
        horrorOrFearThemes: 'NONE',
        matureOrSuggestiveThemes: 'NONE',
        medicalOrTreatmentInformation: 'NONE',
        profanityOrCrudeHumor: 'NONE',
        sexualContentGraphicAndNudity: 'NONE',
        sexualContentOrNudity: 'NONE',
        unrestrictedWebAccess: false,
        violenceCartoonOrFantasy: 'NONE',
        violenceRealistic: 'NONE',
        violenceRealisticProlongedGraphicOrSadistic: 'NONE',
        kidsAgeBand: null,
        ageRatingOverride: 'NONE',
        koreaAgeRatingOverride: 'NONE',
      },
      release: { automaticRelease: false },
      review: {
        firstName: required('BITCUP_REVIEW_FIRST_NAME'),
        lastName: required('BITCUP_REVIEW_LAST_NAME'),
        email: required('BITCUP_REVIEW_EMAIL'),
        phone: required('BITCUP_REVIEW_PHONE'),
        // The review account is entered in App Store Connect only, never committed.
        demoRequired: true,
        demoUsername: required('BITCUP_DEMO_EMAIL'),
        demoPassword: required('BITCUP_DEMO_TOKEN'),
        notes: text('review-notes.txt'),
      },
    },
  };
};
