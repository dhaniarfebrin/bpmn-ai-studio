/** Who made the app and which build is running. Public details given by the owner for display. */
export const APP_INFO = {
  name: 'BPMN AI Studio',
  version: __APP_VERSION__,
  commit: __APP_COMMIT__,
  author: 'Dhaniar Febrin',
  license: 'MIT',
  links: {
    github: 'https://github.com/dhaniarfebrin',
    linkedin: 'https://www.linkedin.com/in/dhaniar',
    instagram: 'https://www.instagram.com/holyfebrn',
    email: 'mailto:dhaniarfebrinwahyudi@gmail.com',
  },
  // Licenses read from node_modules/*/LICENSE and package.json (bpmn-js and dmn-js: MIT terms plus the bpmn.io watermark clause).
  thirdParty: [
    { name: 'bpmn-js', license: 'bpmn.io license (MIT, keeps the watermark)' },
    { name: 'dmn-js', license: 'bpmn.io license (MIT, keeps the watermark)' },
    { name: 'Vercel AI SDK', license: 'Apache-2.0' },
    { name: 'bpmn-auto-layout (modified copy)', license: 'MIT' },
    { name: 'React', license: 'MIT' },
    { name: 'Radix UI', license: 'MIT' },
    { name: 'Tailwind CSS', license: 'MIT' },
  ],
} as const;

/** `0.20.0 (49636f3)`: the build line used in the About dialog and in reports. */
export function versionLabel(): string {
  return `${APP_INFO.version} (${APP_INFO.commit})`;
}
