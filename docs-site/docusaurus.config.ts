import {execFileSync} from 'node:child_process';
import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

// The commit this build was made from. A source archive or a Docker context
// has no git checkout; the site still builds there, without the footer link.
// The prefix check skips an archive unpacked inside some other repository.
function builtFromCommit(): string | null {
  try {
    const [prefix, sha] = execFileSync(
      'git',
      ['rev-parse', '--show-prefix', 'HEAD'],
      {cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']},
    ).split('\n');
    if (prefix === 'docs-site/') {
      return sha;
    }
  } catch {
    // No git, or no checkout: handled below like a foreign repository.
  }
  console.warn('No VyManager git commit found; the footer will not show one.');
  return null;
}

const commitSha = builtFromCommit();

const config: Config = {
  title: 'VyManager',
  tagline: 'Centralized management for multi-site VyOS routers',
  favicon: 'img/vy-icon.png',

  url: 'https://docs.vyprojects.org',
  baseUrl: '/',

  organizationName: 'Community-VyProjects',
  projectName: 'VyManager',

  onBrokenLinks: 'throw',

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
          editUrl:
            'https://github.com/Community-VyProjects/VyManager/tree/beta/docs-site/',
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    [
      '@scalar/docusaurus',
      {
        label: 'API',
        route: '/api',
        showNavLink: true,
        configuration: {
          url: '/openapi/vymanager.json',
        },
      },
    ],
  ],

  themeConfig: {
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: 'VyManager',
      logo: {
        alt: 'VyManager logo',
        src: 'img/vy-icon.png',
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'docsSidebar',
          position: 'left',
          label: 'Docs',
        },
        {
          href: 'https://github.com/Community-VyProjects/VyManager',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Project',
          items: [
            {
              label: 'GitHub',
              href: 'https://github.com/Community-VyProjects/VyManager',
            },
            ...(commitSha
              ? [
                  {
                    label: `Built from ${commitSha.slice(0, 7)}`,
                    href: `https://github.com/Community-VyProjects/VyManager/commit/${commitSha}`,
                  },
                ]
              : []),
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} <a href='https://github.com/Community-VyProjects/VyManager' target='_blank' rel='noopener noreferrer'>Community-VyProjects</a>. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'json', 'yaml'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
