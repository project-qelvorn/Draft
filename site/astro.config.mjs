// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// https://astro.build/config
export default defineConfig({
	site: 'https://draft.qelvorn.xyz',
	integrations: [
		starlight({
			title: 'Draft',
			logo: { src: './src/assets/logo.svg', alt: 'Draft' },
			description: 'TypeScript 製の軽量な Discord Bot フレームワーク',
			social: [
				{ icon: 'github', label: 'GitHub', href: 'https://github.com/project-qelvorn/draft' },
			],
			locales: {
				root: { label: '日本語', lang: 'ja' },
				en: { label: 'English', lang: 'en' },
			},
			sidebar: [
				{
					label: 'スタート',
					translations: { en: 'Getting Started' },
					items: [
						{ label: 'クイックスタート', translations: { en: 'Quick Start' }, slug: 'quickstart' },
						{ label: 'サンプル', translations: { en: 'Examples' }, slug: 'examples' },
					],
				},
				{
					label: 'ガイド',
					translations: { en: 'Guides' },
					items: [
						{ label: 'ミドルウェアとコンテキスト', translations: { en: 'Middleware & Context' }, slug: 'guides/middleware' },
						{ label: '宣言的ガード', translations: { en: 'Declarative Guards' }, slug: 'guides/guards' },
						{ label: 'コンポーネント', translations: { en: 'Components' }, slug: 'guides/components' },
						{ label: 'サブコマンドと autocomplete', translations: { en: 'Subcommands & Autocomplete' }, slug: 'guides/interactions' },
						{ label: 'Bot 役職（roles）', translations: { en: 'Bot Roles' }, slug: 'guides/roles' },
						{ label: '標準文面の多言語対応', translations: { en: 'Standard Messages (i18n)' }, slug: 'guides/messages' },
						{ label: 'タスクとライフサイクル', translations: { en: 'Tasks & Lifecycle' }, slug: 'guides/tasks' },
					],
				},
				{
					label: 'リファレンス',
					translations: { en: 'Reference' },
					items: [
						{ label: '主なオプションと API', translations: { en: 'Options & API' }, slug: 'reference/api' },
					],
				},
			],
		}),
	],
});
